/*
 * 창업 정보(찾아보기의 세 번째 보기) — 정부 창업 지원사업 공고를 우리 모양 하나로 고쳐 읽는 순수 함수. 서버 · 화면 · 시험이 같이 쓴다(바깥 호출 없음).
 * 출처 둘(공식 문서 기준 — 실제 응답으로는 아직 확인하지 못해 모든 칸을 믿지 않고 읽는다)
 *   K-Startup(창업진흥원)  { data: [...] } 또는 { data: { item: [...] } } · 날짜 yyyyMMdd
 *   기업마당(중소벤처기업부) { jsonArray: { item: [...] } } 또는 { jsonArray: [...] } · 기간은 "20220727 ~ 20220930" 이나 "예산 소진시까지" 같은 글
 * 규칙
 *   모르는 모양은 null(빈 목록 [] 과 다르다) — 부르는 쪽이 실패로 쳐서 지난 성공본을 지킨다
 *   바깥 글은 평문으로만(태그 · 스크립트 · 엔티티 · 꺾쇠를 지운다) · 길이를 자른다
 *   원문 주소는 https + 공공 사이트(*.go.kr · 이름으로 연 공공기관 .or.kr)일 때만 내보낸다 — 아니면 출처 사이트의 공고 목록 주소
 *   자격은 판정하지 않는다 — 대상 · 창업 기간은 공고에 적힌 글을 옮길 뿐
 * 기존 정적 카탈로그(lib/grants)와는 다른 기능이다. 규칙 시험: scripts/startup-info.test.ts
 */
export type StartupSource = "kstartup" | "bizinfo";
export type StartupNotice = {
  id: string; source: StartupSource; title: string; org: string; region: string; field: string; target: string;
  /** 창업 단계(공고에 적힌 창업 기간을 묶은 것) — 여러 단계를 함께 받는 공고가 많아 목록이다 */
  stages: string[];
  startDate: string | null; endDate: string | null; summary: string;
  /** 혜택 한 줄("최대 1억 원") — 공고 본문에서 금액을 확실히 찾았을 때만(benefitOf). 없으면 null(지어내지 않는다) */
  benefit: string | null;
  url: string;
};

export const STARTUP_SOURCES: readonly StartupSource[] = ["kstartup", "bizinfo"];
/** 원문 주소를 믿을 수 없을 때 대신 여는 곳 — 출처 사이트의 공고 목록 */
export const STARTUP_SOURCE_LIST_URL: Record<StartupSource, string> = {
  kstartup: "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do",
  bizinfo: "https://www.bizinfo.go.kr/",
};
export const STARTUP_SUMMARY_MAX = 160;
/** 혜택(금액)을 찾아볼 본문 길이 — 요약(160자)보다 길게 본다 */
const BENEFIT_SCAN_MAX = 2000;
const TITLE_MAX = 120, ORG_MAX = 40, LABEL_MAX = 24, TARGET_MAX = 60;
const BIZINFO_ORIGIN = "https://www.bizinfo.go.kr";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const scalar = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", middot: "·", hellip: "…", lsquo: "'", rsquo: "'", ldquo: "\"", rdquo: "\"" };
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? " ";
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 31 && code < 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : " ";
  });
}
/** 바깥 글 → 평문(태그 · 스크립트 안 글 · 엔티티 · 남은 꺾쇠 · 제어 문자를 지우고 빈칸을 하나로) · max 자를 넘으면 … */
export function plainText(value: unknown, max: number): string {
  const raw = scalar(value);
  if (!raw) return "";
  // 줄을 나누는 태그는 빈칸으로, 글 안 태그(<b> · <a>)는 그냥 지운다 — "멘토링</a>을" 이 "멘토링 을" 로 벌어지지 않게
  const text = decodeEntities(raw.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<\/?(?:p|br|div|li|ul|ol|tr|td|th|table|h[1-6]|hr|section|article)\b[^>]*>/gi, " ").replace(/<[^>]*>/g, ""))
    .replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202f\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/*
 * 혜택 한 줄 — 글에서 "얼마까지 준다"는 금액을 찾아 "최대 1억 원" 모양으로 고쳐 적는다. 확실할 때만(아니면 null — 지어내지 않는다).
 *   잡는 것    만 · 억 단위 금액 + 원, 그리고 상한이라는 표시가 있을 때만: 앞에 "최대" 또는 뒤에 "이내 · 까지 · 한도"
 *              "최대 1억 원" · "최대 5,000만원" · "3천만 원 이내" · "1,500만 원까지" · "최대 1억 5천만 원"
 *   안 잡는 것  단위가 없는 숫자("최대 5000") · 원이 없는 것("최대 100만") · 상한 표시가 없는 금액("총 100억 원 규모")
 *              같은 마디에 규모 · 조건 · 융자/보증 · 상금 낱말이 있는 금액("총 5억 원 이내" · "매출 10억 원 이하" · "융자 최대 1억 원"), 범위("5,000만원~1억원")
 */
const WON_NUM = "(?:\\d{1,3}(?:,\\d{3})+|\\d{1,4})(?:\\.\\d)?";
const WON_AMOUNT = new RegExp(`(최대\\s*)?(?:(${WON_NUM})\\s*억(?:\\s*(${WON_NUM})\\s*(천|백)?\\s*만)?|(${WON_NUM})\\s*(천|백)?\\s*만)\\s*원(\\s*(?:이내|까지|한도))?`, "g");
/* 이 낱말이 같은 마디에 있으면 "받는 돈"이 아닐 수 있다 — 사업 전체 규모 · 자격 조건 · 빌리는 돈(융자 · 보증) · 상금. 틀린 금액을 적느니 비운다. */
const WON_BLOCK = /총|규모|매출|자본|자산|자부담|부담금|참가비|보증|임대료|수수료|소득|연봉|실적|대출|융자|잔액|제외|평균|상금|투자|출자|과태료|벌금|환수|상환|정책\s*자금|금리|이자|이차보전|세액|공제|감면|크레딧|바우처|상당|포인트|월|매달|연간|년간|\d\s*차|회당|비율|%/;
/* 막을 낱말을 아무리 늘려도 빠지는 것이 생긴다 — 그래서 "준다"는 말이 같은 마디에 있을 때만 적는다 */
const WON_GIVE = /지원|지급|보조/;
const WON_COMPARE_AFTER = /^\s*(?:이하|미만|이상|초과)/;
const WON_RANGE = /[~∼～\-–—]/;
/** 금액이 든 마디 — 문장 부호(. , ; · 줄바꿈 괄호)까지. 숫자 사이의 쉼표 · 점은 마디를 나누지 않는다 */
function clauseBounds(text: string, start: number, end: number): [number, number] {
  const cut = (at: number) => /[;·\n()]/.test(text[at]) || (/[.,]/.test(text[at]) && !(/\d/.test(text[at - 1] ?? "") && /\d/.test(text[at + 1] ?? "")));
  let from = start, to = end;
  while (from > 0 && !cut(from - 1)) from--;
  while (to < text.length && !cut(to)) to++;
  return [from, to];
}
export function benefitOf(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const matches = [...value.matchAll(WON_AMOUNT)];
  const found = new Set<string>();
  for (const [index, match] of matches.entries()) {
    const start = match.index, end = start + match[0].length;
    // 이 금액에 딸린 글 — 같은 마디 안에서, 앞 금액이 끝난 곳부터 다음 금액이 시작하기 전까지
    const [from, to] = clauseBounds(value, start, end);
    const prev = matches[index - 1], next = matches[index + 1];
    const own = value.slice(Math.max(from, prev ? prev.index + prev[0].length : 0), Math.min(to, next ? next.index : value.length));
    if (!match[1] && !match[7]) continue; // 상한이라는 표시가 없다
    if (start > 0 && /[\d,.]/.test(value[start - 1]) && !match[1]) continue; // 더 긴 숫자의 꼬리
    if (WON_RANGE.test(value.slice(end).trimStart()[0] ?? "") || WON_RANGE.test(value.slice(0, start).trimEnd().slice(-1))) continue; // "5,000만원~1억원" 같은 범위
    // 금액 마디 바로 뒤에 붙은 괄호 설명("(자부담 30% 포함)")도 이 금액에 딸린 글이다
    const paren = value.slice(to).match(/^\s*\(([^)]*)\)/)?.[1] ?? "";
    if (WON_COMPARE_AFTER.test(value.slice(end)) || WON_BLOCK.test(own) || WON_BLOCK.test(paren) || !WON_GIVE.test(own)) continue;
    const [eok, man, manUnit, soloMan, soloUnit] = [match[2], match[3], match[4], match[5], match[6]];
    if ([eok, man, soloMan].every((part) => !part || Number(part.replaceAll(",", "")) === 0)) continue;
    const parts = eok ? [`${eok}억`, man && Number(man.replaceAll(",", "")) > 0 ? `${man}${manUnit ?? ""}만` : ""] : [`${soloMan}${soloUnit ?? ""}만`];
    found.add(`최대 ${parts.filter(Boolean).join(" ")} 원`);
  }
  // 서로 다른 상한이 둘 이상이면 어느 것이 내 것인지 알 수 없다 — 비운다
  return found.size === 1 ? [...found][0] : null;
}

/** 날짜 글 → "yyyy-MM-dd"(달력에 없는 날 · 모르는 모양은 null). 받는 모양: 20261231(글 · 숫자) · 2026-12-31 · 2026.12.31 · 뒤에 시각이 붙은 것 */
export function parseDay(value: unknown): string | null {
  const text = scalar(value);
  const match = text.trim().match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})(?:$|[\sT])/);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 2000 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}
/** 기간 글("20220727 ~ 20220930") → 시작 · 끝. 글("예산 소진시까지")이면 그 칸은 null */
export function parsePeriod(value: unknown): { start: string | null; end: string | null } {
  if (typeof value !== "string") return { start: null, end: null };
  const parts = value.split("~");
  if (parts.length !== 2) return { start: null, end: null };
  return { start: parseDay(parts[0].trim()), end: parseDay(parts[1].trim()) };
}

/** 공공 사이트인가 — k-startup.go.kr · bizinfo.go.kr 을 포함해 *.go.kr · *.or.kr */
const PUBLIC_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+go\.kr$/;
/* .or.kr 은 누구나 등록할 수 있어 통째로 믿지 않는다 — 창업 지원 공공기관만 이름으로 연다 */
const PUBLIC_OR_HOSTS = ["kised.or.kr", "semas.or.kr", "kosmes.or.kr", "kibo.or.kr", "kodit.or.kr", "creativekorea.or.kr"];
const isPublicHost = (host: string) => PUBLIC_HOST.test(host) || PUBLIC_OR_HOSTS.some((known) => host === known || host.endsWith(`.${known}`));
/** 원문 주소 — https + 공공 사이트 + 기본 포트 + 계정 정보 없음일 때만. http · 앞이 빠진 주소는 https 로 바꿔 보고, 그 밖에는 출처의 공고 목록 주소 */
export function safeNoticeUrl(value: unknown, source: StartupSource): string {
  const fallback = STARTUP_SOURCE_LIST_URL[source];
  if (typeof value !== "string") return fallback;
  let text = value.trim();
  if (!text || text.length > 600 || /[\s\u0000-\u001f\\]/.test(text)) return fallback;
  if (text.startsWith("//")) return fallback;
  if (text.startsWith("/")) { if (source !== "bizinfo") return fallback; text = `${BIZINFO_ORIGIN}${text}`; }
  else if (/^http:\/\//i.test(text)) text = `https://${text.slice(7)}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text}`;
  let url: URL;
  try { url = new URL(text); } catch { return fallback; }
  if (url.protocol !== "https:" || url.username || url.password || url.port || !isPublicHost(url.hostname)) return fallback;
  return url.href;
}

/** 지역 — 시 · 도 짧은 이름으로(화면의 고르기 칩). 긴 이름 · 옛 이름도 받는다 */
export const STARTUP_REGIONS = ["전국", "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"] as const;
const REGION_ALIASES: ReadonlyArray<[string, string]> = [["충청북", "충북"], ["충청남", "충남"], ["전라북", "전북"], ["전라남", "전남"], ["경상북", "경북"], ["경상남", "경남"]];
export function regionOf(value: unknown): string {
  const text = scalar(value);
  if (!text) return "";
  if (text.includes("전국")) return "전국";
  let best = "", at = Infinity;
  for (const [name, short] of [...REGION_ALIASES, ...STARTUP_REGIONS.map((region) => [region, region] as [string, string])]) {
    const index = text.indexOf(name);
    if (index >= 0 && index < at) { best = short; at = index; }
  }
  return best;
}

/** 창업 단계 — 공고의 창업 기간 글(예비창업자 · 1년미만 · … · 10년미만)을 네 묶음으로 */
export const STARTUP_STAGES = ["예비 창업", "창업 3년 이내", "창업 7년 이내", "창업 10년 이내"] as const;
export function stagesOf(value: unknown): string[] {
  const text = scalar(value).replace(/\s+/g, "");
  if (!text) return [];
  const hit = new Set<string>();
  if (text.includes("예비")) hit.add(STARTUP_STAGES[0]);
  for (const match of text.matchAll(/(\d{1,2})년(?:미만|이내|이하)/g)) {
    const years = Number(match[1]);
    hit.add(years <= 3 ? STARTUP_STAGES[1] : years <= 7 ? STARTUP_STAGES[2] : STARTUP_STAGES[3]);
  }
  return STARTUP_STAGES.filter((stage) => hit.has(stage));
}

/** 제목 견주기용 — 앞머리 묶음([서울] · (재공고))과 빈칸 · 기호를 뺀 글 */
export function titleKey(title: string): string {
  const bare = (text: string) => text.toLowerCase().replace(/[^0-9a-zㄱ-ㆎ가-힣]/g, "");
  return bare(title.replace(/[\[(【<][^\])】>]{0,20}[\])】>]/g, " ")) || bare(title);
}
/** 번호가 없을 때 제목으로 만드는 번호(같은 제목이면 같은 번호) */
function titleId(title: string): string {
  let hash = 2166136261;
  for (const char of titleKey(title) || title) { hash ^= char.codePointAt(0)!; hash = Math.imul(hash, 16777619) >>> 0; }
  return `t${hash.toString(36)}`;
}
const idPart = (value: unknown): string => scalar(value).trim().replace(/[^0-9A-Za-z_-]/g, "").slice(0, 40);
const list = (value: unknown) => plainText(value, 200).split(/\s*[,，;]\s*/).filter(Boolean).join(", ");
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** 목록 자리 — 배열이거나 { item: 배열 } 이거나 { item: 한 줄 }. 그 밖에는 null(모르는 모양) */
function rowsOf(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (!isRow(value) || !("item" in value)) return null;
  return Array.isArray(value.item) ? value.item : isRow(value.item) ? [value.item] : null;
}

/** K-Startup 응답 → 공고 목록. 모르는 모양은 null */
export function parseKStartup(body: unknown): StartupNotice[] | null {
  if (!isRow(body)) return null;
  const rows = rowsOf(body.data);
  if (!rows) return null;
  const out: StartupNotice[] = [];
  for (const raw of rows) {
    if (!isRow(raw)) continue;
    const title = plainText(raw.biz_pbanc_nm, TITLE_MAX);
    if (!title || scalar(raw.rcrt_prgs_yn).trim().toUpperCase() === "N") continue;
    const fallback = STARTUP_SOURCE_LIST_URL.kstartup;
    // 문서에서 링크 칸 이름과 설명이 엇갈린다 — 상세 주소를 먼저, 없으면 허용되는 다른 칸
    const url = [raw.detl_pg_url, raw.biz_gdnc_url, raw.biz_aply_url].map((value) => safeNoticeUrl(value, "kstartup")).find((value) => value !== fallback) ?? fallback;
    out.push({
      id: `kstartup:${idPart(raw.pbanc_sn) || titleId(title)}`, source: "kstartup", title,
      org: plainText(raw.pbanc_ntrp_nm, ORG_MAX) || plainText(raw.sprv_inst, ORG_MAX),
      region: regionOf(raw.supt_regin), field: plainText(raw.supt_biz_clsfc, LABEL_MAX), target: clip(list(raw.aply_trgt), TARGET_MAX), stages: stagesOf(raw.biz_enyy),
      startDate: parseDay(raw.pbanc_rcpt_bgng_dt), endDate: parseDay(raw.pbanc_rcpt_end_dt), summary: plainText(raw.pbanc_ctnt, STARTUP_SUMMARY_MAX), benefit: benefitOf(plainText(raw.pbanc_ctnt, BENEFIT_SCAN_MAX)), url,
    });
  }
  return out;
}

/** 기업마당 응답 → 공고 목록. 모르는 모양은 null */
export function parseBizinfo(body: unknown): StartupNotice[] | null {
  if (!isRow(body)) return null;
  const rows = rowsOf(body.jsonArray);
  if (!rows) return null;
  const out: StartupNotice[] = [];
  for (const raw of rows) {
    if (!isRow(raw)) continue;
    const title = plainText(raw.pblancNm, TITLE_MAX);
    if (!title) continue;
    const period = parsePeriod(raw.reqstBeginEndDe);
    out.push({
      id: `bizinfo:${idPart(raw.pblancId) || titleId(title)}`, source: "bizinfo", title,
      org: plainText(raw.jrsdInsttNm, ORG_MAX) || plainText(raw.excInsttNm, ORG_MAX),
      // 지역 칸이 따로 없다 — 해시태그에 든 시 · 도 이름
      region: regionOf(raw.hashTags), field: plainText(raw.pldirSportRealmLclasCodeNm, LABEL_MAX), target: clip(list(raw.trgetNm), TARGET_MAX), stages: [],
      startDate: period.start, endDate: period.end, summary: plainText(raw.bsnsSumryCn, STARTUP_SUMMARY_MAX), benefit: benefitOf(plainText(raw.bsnsSumryCn, BENEFIT_SCAN_MAX)), url: safeNoticeUrl(raw.pblancUrl, "bizinfo"),
    });
  }
  return out;
}

/** 한국 날짜("yyyy-MM-dd") — 마감은 한국 날짜로 센다 */
export function kstToday(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
/** 마감까지 남은 날(오늘 마감 = 0 · 지났으면 음수 · 마감일이 없거나 이상하면 null) */
export function dDay(endDate: string | null, today: string): number | null {
  const end = parseDay(endDate), from = parseDay(today);
  if (!end || !from) return null;
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * 출처별 목록을 하나로 — 같은 제목은 앞 출처 것 하나만 · 마감이 지난 것은 뺀다 · 마감 임박순(마감일 없는 것은 뒤 · 같으면 제목순).
 * 번호(id)가 겹치면 뒤의 것에 꼬리를 붙인다(화면 key 가 겹치지 않게).
 */
export function mergeNotices(lists: readonly (readonly StartupNotice[])[], today: string): StartupNotice[] {
  const titles = new Set<string>(), ids = new Set<string>();
  const out: StartupNotice[] = [];
  for (const notice of lists.flat()) {
    if (notice.endDate !== null && notice.endDate < today) continue;
    if (notice.startDate !== null && notice.startDate > today) continue; // 아직 접수 전
    const key = titleKey(notice.title);
    if (titles.has(key)) continue;
    titles.add(key);
    let id = notice.id;
    for (let n = 2; ids.has(id); n++) id = `${notice.id}-${n}`;
    ids.add(id);
    out.push(id === notice.id ? notice : { ...notice, id });
  }
  return out.sort((a, b) => {
    if (a.endDate !== b.endDate) return a.endDate === null ? 1 : b.endDate === null ? -1 : a.endDate < b.endDate ? -1 : 1;
    return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
  });
}

export type StartupFacets = { regions: string[]; fields: string[]; stages: string[] };
export type StartupPick = { region?: string; field?: string; group?: StartupGroup; stage?: string };

/*
 * 분야 큰 묶음 — 출처마다 다른 분야 이름(사업화 · 금융 · 시설ㆍ공간ㆍ보육 · 기술개발(R&D) …)을 화면의 바로가기 여섯으로 묶는다.
 *   funding 자금 · space 공간 · learn 교육/멘토링 · tech 기술/R&D · market 판로/글로벌 · etc 그 밖(분야가 비었거나 모르는 글 포함)
 * 이름은 화면이 문구 표로 붙인다(explore.startup.group.*). 기술을 자금보다 먼저 본다("기술개발 사업화" 는 기술).
 */
export const STARTUP_GROUPS = ["funding", "space", "learn", "tech", "market", "etc"] as const;
export type StartupGroup = (typeof STARTUP_GROUPS)[number];
const GROUP_RULES: ReadonlyArray<[StartupGroup, RegExp]> = [
  ["tech", /기술|R&D|연구|개발/i],
  ["space", /시설|공간|보육|입주/],
  ["learn", /멘토|컨설팅|교육|상담/],
  ["market", /판로|글로벌|수출|해외|내수|마케팅/],
  ["funding", /자금|금융|융자|사업화|보증|바우처/],
];
export function groupOf(field: unknown): StartupGroup {
  const text = scalar(field).replace(/\s+/g, "");
  return GROUP_RULES.find(([, rule]) => rule.test(text))?.[0] ?? "etc";
}
/** 바로가기 타일에 올릴 묶음 — 받은 공고에 실제 있는 것만 · 정해 둔 순서 */
export function noticeGroups(notices: readonly StartupNotice[]): StartupGroup[] {
  const have = new Set(notices.map((notice) => groupOf(notice.field)));
  return STARTUP_GROUPS.filter((group) => have.has(group));
}

/** 임박 묶음("곧 마감돼요") — 오늘부터 D-7 까지 가운데 가장 급한 3건. 나머지(rest)는 받은 순서 그대로, 임박 묶음과 겹치지 않는다 */
export const STARTUP_SOON_DAYS = 7;
export const STARTUP_SOON_MAX = 3;
export function soonNotices(notices: readonly StartupNotice[], today: string): { soon: StartupNotice[]; rest: StartupNotice[] } {
  const soon = notices.map((notice, index) => ({ notice, index, days: dDay(notice.endDate, today) }))
    .filter((item): item is { notice: StartupNotice; index: number; days: number } => item.days !== null && item.days >= 0 && item.days <= STARTUP_SOON_DAYS)
    .sort((a, b) => a.days - b.days || a.index - b.index).slice(0, STARTUP_SOON_MAX).map((item) => item.notice);
  const picked = new Set(soon);
  return { soon, rest: notices.filter((notice) => !picked.has(notice)) };
}
/** 고르기 칩에 올릴 값 — 받은 공고에 실제 있는 값만(지역 · 단계는 정해 둔 순서, 분야는 많은 순) */
export function noticeFacets(notices: readonly StartupNotice[]): StartupFacets {
  const regions = new Set(notices.map((notice) => notice.region)), stages = new Set(notices.flatMap((notice) => notice.stages));
  const fields = new Map<string, number>();
  for (const notice of notices) if (notice.field) fields.set(notice.field, (fields.get(notice.field) ?? 0) + 1);
  return {
    regions: STARTUP_REGIONS.filter((region) => regions.has(region)),
    fields: [...fields].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([field]) => field),
    stages: STARTUP_STAGES.filter((stage) => stages.has(stage)),
  };
}
/** 고른 값으로 거르기 — 지역을 고르면 그 지역 공고와 전국 공고를 함께 보여 준다(전국을 고르면 전국만) */
export function filterNotices(notices: readonly StartupNotice[], pick: StartupPick): StartupNotice[] {
  return notices.filter((notice) => (!pick.region || notice.region === pick.region || notice.region === "전국")
    && (!pick.field || notice.field === pick.field)
    && (!pick.group || groupOf(notice.field) === pick.group)
    && (!pick.stage || notice.stages.includes(pick.stage)));
}
