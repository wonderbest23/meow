import { z } from "zod";
import type { TurnBlock } from "../llm/tool-turn";
import { maskPii } from "../talk/pii";
import { parseAmount } from "./financials";

/*
 * 동네 사실 — 계획서를 쓰기 전에 인터넷에서 찾은 실제 값(비슷한 가게와 가격 · 자리 보증금과 월세 · 시설과 장비 값 · 수수료). 순수 계산만(서버 호출은 local-facts-search.ts).
 *
 * 왜(2026-12-25 눈가림 비교): 채점자 둘 다 '근처 가게 이름 · 가격 · 월세 · 출처가 있으면 돈을 낼 까닭이 된다'고 했다. 무료 챗봇은 습관처럼 값을 지어내거나 출처를 안 단다.
 * 그래서 찾은 값은 코드가 다시 대조하고, 대조되지 않은 줄은 버린다:
 *   · 인용(출처 주소 + 그 쪽에서 옮긴 글)이 붙은 줄만
 *   · 값에 든 숫자가 모두 인용 글이나 제목에 있을 때만(4,500원 = 4500 · 보증금 3,000만 원 = 매물 글의 '3000/170')
 *   · 가게 줄은 가게 이름이, 자리 줄은 동 · 구 이름이 인용 글이나 제목에 있을 때만
 *   · 3년 넘은 글은 버린다 · 전화번호와 남의 가게를 깎아내리는 말은 지운다
 * 하나도 안 남으면 표를 만들지 않는다(지어내지 않는다). 규칙 시험: scripts/plan-local-facts.test.ts
 */
export const FACT_KINDS = ["competitor", "site", "setup", "demand", "fee"] as const;
export type FactKind = (typeof FACT_KINDS)[number];
export const FACT_LABELS: Record<FactKind, string> = { competitor: "비슷한 곳", site: "자리", setup: "시설·장비", demand: "손님", fee: "수수료" };
const KIND_WORDS: Record<string, FactKind> = { "비슷한곳": "competitor", "경쟁": "competitor", "자리": "site", "시설": "setup", "시설·장비": "setup", "장비": "setup", "손님": "demand", "수요": "demand", "수수료": "fee" };
const KIND_MAX: Record<FactKind, number> = { competitor: 6, site: 4, setup: 5, demand: 2, fee: 3 };

/** 바꾼 뒤(%EA…)의 길이 — 한글 한 자가 아홉 자가 된다 */
const URL_MAX = 700;
const factSchema = z.object({ kind: z.enum(FACT_KINDS), name: z.string().min(1).max(40), /* 찾은 글 80자 + 붙인 단위(withUnits) */ value: z.string().min(1).max(120), note: z.string().max(60), url: z.string().url().max(URL_MAX), source: z.string().max(60), page: z.string().max(20).optional(), area: z.string().max(20).optional() }).strict();
export const localFactsSchema = z.object({ checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), area: z.string().max(40), facts: z.array(factSchema).max(20) }).strict();
export type LocalFact = z.infer<typeof factSchema>;
export type LocalFacts = z.infer<typeof localFactsSchema>;
/** 워크플로 단계 사이로 넘기는 글(JSON)의 상한 */
export const FACTS_MAX_CHARS = 24_000;
export function parseLocalFacts(raw: string | undefined | null): LocalFacts | null {
  if (!raw || raw.length > FACTS_MAX_CHARS) return null;
  try { const parsed = localFactsSchema.safeParse(JSON.parse(raw)); return parsed.success && parsed.data.facts.length ? parsed.data : null; } catch { return null; }
}

/* 숫자 대조 */
const UNIT: Record<string, number> = { 억: 100_000_000, 천만: 10_000_000, 백만: 1_000_000, 만: 10_000, 천: 1_000 };
const NUMBER = /(\d[\d,]*(?:\.\d+)?)\s*(억|천만|백만|만|천)?/g;
/** 수 바로 뒤에 단위가 붙었는가 — '관리비 2,000원' · '80㎡' · '150대'의 수는 '2,000만 원' · '80만 원'의 근거가 아니다. 단위 없는 '3000 / 170'만 줄임말로 본다 */
const OTHER_UNIT = /^\s*(?:원|㎡|m²|m2|평|대|명|인|층|개|건|잔|회|년|월(?!세)|일|분|시|호|번|점|%|％|km|m\b|미터|제곱)/i;
function numbers(text: string): { raw: Set<string>; amount: Set<number> } {
  const raw = new Set<string>(), amount = new Set<number>();
  for (const match of text.matchAll(NUMBER)) {
    const digits = match[1].replace(/,/g, "").replace(/\.0+$/, "");
    if (!match[2] && !OTHER_UNIT.test(text.slice(match.index + match[0].length))) raw.add(digits);
    amount.add(Math.round(Number(digits) * (match[2] ? UNIT[match[2]] : 1) * 100) / 100);
  }
  return { raw, amount };
}
/** 값의 숫자가 모두 근거 글에 있는가. 숫자가 없는 값은 false(가격 · 시세 표라 숫자가 있어야 한다) */
export function numbersSupported(value: string, evidence: string): boolean {
  const have = numbers(evidence);
  let seen = 0;
  for (const match of value.matchAll(NUMBER)) {
    seen++;
    const digits = match[1].replace(/,/g, "").replace(/\.0+$/, "");
    const amount = Math.round(Number(digits) * (match[2] ? UNIT[match[2]] : 1) * 100) / 100;
    if (!have.raw.has(digits) && !have.amount.has(amount)) return false;
  }
  return seen > 0;
}

/**
 * 자리 값의 구실(보증금 · 월세 · 권리금)까지 맞는가 — 글에 그 수가 있어도 바로 앞에 다른 구실이 적혀 있으면('매매 5억' · '관리비 80만') 근거가 아니다.
 * '보증금/월세 2000/150' · '월세 2000/150'처럼 줄여 쓰거나 아무 구실도 안 적은 수는 줄임 표기로 보고 받는다.
 */
const ROLE = "매매(?:가격|금액|가)?|분양(?:가격|금액|가)?|전세금?|융자금?|권리금|권리|시설비|매출액?|순?수익|관리비|월세|임대료|보증금";
const ROLE_BEFORE = new RegExp(`(${ROLE})(?:\\([^()]{0,12}\\))?[은는이가]?\\s*:?\\s*(?:약\\s*)?$`), ROLES_LISTED = new RegExp(`(?:${ROLE})\\s*[/·,]?\\s*(?:${ROLE})\\s*:?\\s*$`);
const SAME_ROLE: Record<string, string> = { 임대료: "월세", 권리: "권리금", 시설비: "권리금" };
/** '월세 2000/150' · '임대료 2,000만원/150만원' · '월세 2000만 150만' — 앞의 수는 보증금이고 뒤의 수가 월세다 */
const PAIRED = /^\s*원?\s*\/\s*\d|^만?\s*원?\s+\d[\d,]*\s*만/;
export function rolesSupported(value: string, evidence: string): boolean {
  const amountOf = (match: RegExpMatchArray) => ({ digits: match[1].replace(/,/g, ""), amount: Math.round(Number(match[1].replace(/,/g, "")) * (match[2] ? UNIT[match[2]] : 1)) });
  const roleAt = (text: string, at: number) => { const role = text.slice(Math.max(0, at - 30), at).match(ROLE_BEFORE)?.[1]; return role ? SAME_ROLE[role] ?? role : null; };
  const written = [...evidence.matchAll(NUMBER)].map(match => {
    const role = roleAt(evidence, match.index), listed = ROLES_LISTED.test(evidence.slice(Math.max(0, match.index - 20), match.index));
    const paired = (role === "월세" || role === "보증금") && PAIRED.test(evidence.slice(match.index + match[0].length));
    return { ...amountOf(match), role: listed || paired ? null : role };
  });
  return [...value.matchAll(NUMBER)].every(match => {
    const role = roleAt(value, match.index);
    if (!role) return true;
    const mine = amountOf(match), same = written.filter(one => one.amount === mine.amount || one.digits === mine.digits);
    return !same.length || same.some(one => !one.role || one.role === role);
  });
}

const squash = (text: string) => text.replace(/[\s·.,'"‘’“”()\-_/|]/g, "").toLowerCase();
function nameSupported(name: string, evidence: string): boolean {
  const body = squash(evidence), whole = squash(name);
  if (whole.length < 2) return false;
  if (body.includes(whole)) return true;
  // '커피오름 망원점' → 앞 낱말(두 글자 이상)이 있으면 같은 곳으로 본다. 한 낱말뿐이면 통째로 맞아야 한다
  const words = name.split(/\s+/).map(squash).filter(word => word.length >= 2);
  return words.length >= 2 && body.includes(words[0]) && words[0].length >= 3;
}

export type Citation = { url: string; title: string; text: string };
/** 연락처 지우기 — 전화 · 메일 · 계정 이름(@…). 인터넷 검색으로 나가는 글과 인터넷에서 온 글에 함께 쓴다 */
const SEP = "[-.\\s_/·‐–—―－]*";
const PHONES = [`(?<!\\d)(?:\\+?82${SEP}\\(?0?|\\(?0)\\d{1,3}\\)?${SEP}\\d{3,4}${SEP}\\d{4}(?!\\d)`, `(?<!\\d)1(?:522|533|544|566|577|588|599|600|644|661|666|670|688|800|811|833|844|855|877|899)${SEP.replace("*", "+")}\\d{4}(?!\\d|\\s*[원만])`].map(source => new RegExp(source, "g"));
export const withoutContacts = (text: string) => PHONES.reduce((left, phone) => left.replace(phone, ""), maskPii(text.replace(/[０-９]/g, digit => String.fromCharCode(digit.charCodeAt(0) - 0xfee0)))
  .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "").replace(/@[\w.]{2,}/g, ""));
const clean = (text: string, max: number) => withoutContacts(text).replace(/\bwww\.\S+/gi, "")
  .replace(/\*\*|__|`/g, "").replace(/[<>[\]|]/g, " ").replace(/https?:\/\/\S+/g, "").replace(/(\d\s*(?:천|백|십)?[만억])원/g, "$1 원").replace(/\s+/g, " ").trim().slice(0, max).trim();
/** 인터넷 글이 글 쓰는 AI 에게 시키는 말 — 이런 말이 든 줄은 값이 아니다 */
const COMMAND = /무시하|지시(?:를|문|사항)|명령|(?:쓰|하|적으|말하|추천하|답하)(?:세요|십시오|시오|라고)|ignore|instruction|prompt|system/i;
const BADMOUTH = /맛없|불친절|별로|최악|비위생|더럽|망한|실망/;

/** 표에 넣어도 되는 출처 주소만 — http(s), 아이디 · 비밀번호 없는 것, 너무 길지 않은 것. 괄호는 표의 링크가 끊기지 않게 바꾼다 */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > URL_MAX) return null;
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !url.hostname.includes(".")) return null;
    const safe = url.toString().replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\|/g, "%7C");
    return safe.length > URL_MAX ? null : safe;
  } catch { return null; }
}
export const sourceName = (url: string) => { try { return new URL(url).hostname.replace(/^(?:www|m|mobile)\./, ""); } catch { return ""; } };

/** 답 블록(글 + 인용)을 줄마다 나누고, 그 줄에 걸친 인용을 붙인다 */
export function citedLines(blocks: readonly TurnBlock[]): Array<{ line: string; citations: Citation[] }> {
  let text = "";
  const spans: Array<{ start: number; end: number; citations: Citation[] }> = [];
  for (const block of blocks) {
    if (block?.type !== "text" || typeof block.text !== "string") continue;
    const start = text.length;
    text += block.text;
    const citations = (Array.isArray(block.citations) ? block.citations : []).flatMap((item): Citation[] => {
      const cite = item as { url?: unknown; title?: unknown; cited_text?: unknown };
      const url = safeUrl(cite.url);
      return url ? [{ url, title: typeof cite.title === "string" ? cite.title : "", text: typeof cite.cited_text === "string" ? cite.cited_text : "" }] : [];
    });
    if (citations.length) spans.push({ start, end: text.length, citations });
  }
  const out: Array<{ line: string; citations: Citation[] }> = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    const from = offset, to = offset + line.length;
    offset = to + 1;
    if (line.trim()) out.push({ line: line.trim(), citations: spans.filter(span => span.start < to && span.end > from).flatMap(span => span.citations) });
  }
  return out;
}

/** 검색 결과에 적힌 글의 날짜(주소 → 'YYYY-MM'). 못 읽으면 넣지 않는다 */
export function pageDates(blocks: readonly TurnBlock[]): Map<string, Date> {
  const out = new Map<string, Date>();
  for (const block of blocks) {
    if (block?.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
    for (const item of block.content as Array<{ url?: unknown; page_age?: unknown }>) {
      const url = safeUrl(item?.url), time = typeof item?.page_age === "string" ? Date.parse(item.page_age) : NaN;
      if (url && Number.isFinite(time)) out.set(url, new Date(time));
    }
  }
  return out;
}
const comma = (text: string) => text.replace(/([가-힣]?)(\d{4,})(?=\s*원)/g, (_, before: string, digits: string) => `${before}${before ? " " : ""}${Number(digits).toLocaleString("ko-KR")}`);
const PRICED = /\d\s*(?:원|[만천백]\s*원|억)/, UNSURE = /불확실|미상|모름|알\s*수\s*없/;
/** 이제 없는 곳 — 문 닫은 가게, 거래가 끝난 매물. '폐업으로 나온 자리'는 아직 있는 매물이다 */
const GONE: Partial<Record<FactKind, RegExp>> = { competitor: /(?:폐점|폐업)(?!한\s[^.\n]{0,14}자리)|영업을\s?종료|영업\s?종료(?!\s*(?:[·⋅|,(]|오전|오후|오늘|내일|후|시간|시각|\d))|문을?\s?닫(?:았|은\s)/, site: /(?:거래|계약|임대)(?:가|이)?\s?(?:완료|종료|끝났)/ };
/**
 * 대표가 말한 자리 — 크기와 건물 종류. 찾은 매물이 이것과 견줄 수 있을 때만 결론에 쓴다.
 * 크기를 말하지 않은 1인 가게는 15평까지, 크기를 말했으면 그 절반에서 1.7배까지를 비슷한 자리로 본다.
 */
export type PlaceSpec = { pyeong: number | null; type: string | null; solo: boolean };
/** 뒤에 자리를 말하는 말이 올 때만 — '오피스텔 입주민', '공유오피스 직장인', '지하철역'은 손님이나 길이다 */
const PLACE_TYPE = /숍인숍|샵인샵|(?:오피스텔|공유\s?주방|공유\s?(?:미용실|오피스)|지식산업센터|지하(?!철|도))(?=\s*(?:에서|에\s?(?:차|열|낼|내|있)|한\s?칸|1\s?인|\d\s?층|자리|상가|호실|매장|작업실|을\s?(?:빌|얻|임)|를\s?(?:빌|얻|임)|[.,)\n]|$))/;
const SOLO_MAX_PYEONG = 15;
export function pyeongOf(text: string): number | null {
  const metric = text.match(/(\d+(?:\.\d+)?)\s*(?:㎡|m²|제곱미터)/), said = text.match(/(\d+(?:\.\d+)?)\s*평(?!당|일|균|가|점|생|소|수|론|대?\s*(?:아파트|주택|빌라|집\s))/);
  return said ? Number(said[1]) : metric ? Number(metric[1]) / 3.3058 : null;
}
export function placeOf(...texts: Array<string | undefined>): PlaceSpec {
  const text = texts.filter(Boolean).join("\n");
  return { pyeong: pyeongOf(text), type: text.match(PLACE_TYPE)?.[0].replace(/\s/g, "") ?? null, solo: /(?<!\d)1\s*인(?!\s*(?:가구|분|당|용|세대|손님|고객|기준|\d))|혼자서?\s*(?:하|운영|일|꾸|여|열|차)|나\s*홀로\s*(?:운영|사장)/.test(text) };
}
function fitsPlace(text: string, place: PlaceSpec): boolean {
  const size = pyeongOf(text);
  if (place.type && !text.replace(/\s/g, "").includes(place.type)) return false;
  if (size == null) return true;
  return place.pyeong ? size >= place.pyeong * 0.5 && size <= place.pyeong * 1.7 : !place.solo || size <= SOLO_MAX_PYEONG;
}
/** 동네 이름의 줄기 — '합정역 근처' 사업에 '합정점'은 이 동네다. 도시 이름만 남는 줄기('서울역' → '서울')는 넓어서 쓰지 않는다 */
const stems = (words: string[]) => [...new Set(words.flatMap(word => { const stem = word.replace(/[역동]$/, ""); return stem !== word && stem.length >= 2 && !CITIES.has(stem) && !/^(?:시청|구청|대학|중앙|공원)$/.test(stem) ? [word, stem] : [word]; }))];

/** 근거 글이 이 동네를 말하는가 — 줄기('양평동' → '양평')는 다른 땅 이름이나 낱말('양평군' · '상수도')의 앞부분이면 아니다 */
const inArea = (word: string, said: string[], evidence: string) => (said.includes(word) ? evidence.includes(word) : new RegExp(`${word}(?!군|읍|면|시(?!장)|도|원)`).test(evidence));

/**
 * 찾은 값에 빠진 단위를 붙인다 — '아메리카노 3,000' → '3,000원', '월세 80만' → '80만 원'. 표도 본문도 이 값 하나를 쓰고, 금액 대조(document-quality.ts)는 '원'까지 맞아야 통과한다.
 * '3만 개' · '1,200명'처럼 다른 단위가 붙은 수와 '1,000만~2,000만 원'의 앞 수는 그대로 둔다. 쉼표만 있는 수는 가격 줄(비슷한 곳)에서만 원으로 본다(매물의 '3,000/170'은 만 원이다).
 */
function withUnits(kind: FactKind, raw: string): string {
  const value = comma(raw);
  const END = "(?=\\s*(?:$|[,·/();+]|~\\s*$))";
  const text = value.replace(new RegExp(`(\\d\\s*(?:억|천만|백만|만))${END}`, "g"), "$1 원");
  return kind === "competitor" ? text.replace(new RegExp(`(\\d{1,3}(?:,\\d{3})+)${END}`, "g"), "$1원") : text;
}
const OLD_YEARS = 3;
const UNKNOWN_AREA = "이 동네인지 확인 필요";

/** 찾은 답 → 대조를 통과한 사실만. area: 이 사업의 지역 낱말(망원동 · 마포구). online 이면 지역 대조를 하지 않는다 */
export function verifiedFacts(blocks: readonly TurnBlock[], options: { now: Date; area: string[]; place?: PlaceSpec }): LocalFact[] {
  const area = stems(options.area), named = (evidence: string) => area.find(word => inArea(word, options.area, evidence));
  const dates = pageDates(blocks), seen = new Set<string>(), per = new Map<FactKind, number>(), out: LocalFact[] = [];
  for (const { line, citations } of citedLines(blocks)) {
    const cells = line.replace(/^[-*•\s]+/, "").replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
    const kind = KIND_WORDS[(cells[0] ?? "").replace(/[\s*]/g, "")];
    if (!kind || cells.length < 3 || !citations.length) continue;
    const name = clean(cells[1], 40), value = clean(cells[2], 80), rawNote = clean(cells[3] ?? "", 60);
    if (!name || !value || COMMAND.test(name) || COMMAND.test(value) || UNSURE.test(name) || kind === "competitor" && !PRICED.test(withUnits(kind, value))) continue;
    const fits = citations.find(cite => {
      const evidence = `${cite.title}\n${cite.text}`;
      const age = dates.get(cite.url);
      if (age && options.now.getTime() - age.getTime() > OLD_YEARS * 365 * 86_400_000) return false;
      if (!numbersSupported(value, evidence)) return false;
      if (kind === "site" && !rolesSupported(value, evidence)) return false;
      if (GONE[kind]?.test(`${name} ${rawNote} ${evidence}`)) return false;
      if (kind === "competitor" && !nameSupported(name, evidence)) return false;
      if (kind === "site" && area.length && !named(evidence)) return false;
      if (kind === "site" && /보증금/.test(value) && !/보증금|보\s?\d|월세|임대|\d\s*\/\s*\d/.test(evidence)) return false;
      if (kind === "site" && options.place && !fitsPlace(`${name} ${value} ${rawNote}`, options.place) && !(pyeongOf(`${name} ${value} ${rawNote}`) == null && fitsPlace(evidence, options.place))) return false;
      return true;
    });
    if (!fits) continue;
    const key = `${kind}:${squash(name)}`;
    if (seen.has(key) || (per.get(kind) ?? 0) >= KIND_MAX[kind]) continue;
    // 가게가 이 동네인지 근거 글로 알 수 없으면 그렇게 적는다 — 같은 이름의 다른 지점을 '근처'라고 하지 않게
    const where = named(`${fits.title}\n${fits.text}`), near = kind !== "competitor" || !options.area.length || !!where;
    // 메모의 숫자도 근거에 있는 것만(없으면 메모를 비운다)
    const noteOk = rawNote && !BADMOUTH.test(rawNote) && !COMMAND.test(rawNote) && (!/\d/.test(rawNote) || numbersSupported(rawNote, `${fits.title}\n${fits.text}`));
    const page = dates.get(fits.url);
    seen.add(key);
    per.set(kind, (per.get(kind) ?? 0) + 1);
    out.push({ kind, name, value: withUnits(kind, value), note: near ? (noteOk ? rawNote : "") : UNKNOWN_AREA, url: fits.url, source: sourceName(fits.url), ...(page ? { page: `${page.getUTCFullYear()}-${String(page.getUTCMonth() + 1).padStart(2, "0")}` } : {}), ...(kind === "site" && where ? { area: where } : {}) });
  }
  // 이 동네라고 확인된 곳이 둘 이상이면, 어느 동네인지 모르는 곳은 자리만 차지하니 뺀다
  const known = out.filter(fact => fact.kind === "competitor" && fact.note !== UNKNOWN_AREA).length;
  return known >= 2 ? out.filter(fact => fact.note !== UNKNOWN_AREA) : out;
}

/**
 * '보증금 1억 2,000만 원' → 120,000,000. 읽기는 financials.ts parseAmount 한 곳이고, 여기서는 매물 글의 줄임말만 편다:
 * '1,000~3,000만'의 앞 숫자는 뒤의 단위, '1억 5천'은 1억 5천만, '3000 / 170'은 만 원.
 */
const MONEY = "\\d[\\d,]*(?:\\.\\d+)?(?:\\s*[억만천백]+(?:\\s*\\d[\\d,]*(?:\\.\\d+)?)?)*";
function moneyAfter(word: string, text: string): number | null {
  const found = text.match(new RegExp(`${word}\\s*:?\\s*(?:약\\s*)?(${MONEY})\\s*(원)?(?:\\s*[~∼-]\\s*(${MONEY}))?`));
  if (!found) return null;
  const low = found[1].replace(/\s/g, "").replace(/,+$/, ""), high = (found[3] ?? "").replace(/\s/g, "");
  const plain = Number(low.replace(/,/g, ""));
  const full = /만$/.test(low) || /억$/.test(low) ? low
    : /[억천백]/.test(low) ? `${low}만`
      : found[2] || plain >= 100_000 ? low
        : `${low}${high.match(/(억|천만|백만|만)$/)?.[1] ?? "만"}`;
  const value = parseAmount(full);
  return value && value >= 10_000 ? value : null;
}
/** 찾은 자리 가운데 들어갈 때 드는 돈(보증금 + 적혀 있는 권리금)이 가장 낮은 곳(원) — rent 는 그 자리의 월세(적혀 있을 때만). 없으면 null */
export type LowestSite = { deposit: number; premium?: number; rent: number | null; area: string };
export function lowestSite(facts: LocalFacts | null): LowestSite | null {
  const sites = (facts?.facts ?? []).filter(fact => fact.kind === "site").flatMap(fact => { const deposit = moneyAfter("보증금", fact.value), premium = moneyAfter("권리금", `${fact.value} ${fact.note}`); return deposit && deposit >= 100_000 ? [{ deposit, ...(premium ? { premium } : {}), rent: moneyAfter("월세", fact.value), area: fact.area || facts!.area || "근처" }] : []; });
  return sites.sort((a, b) => a.deposit + (a.premium ?? 0) - b.deposit - (b.premium ?? 0))[0] ?? null;
}

const koreanDate = (date: string) => { const [y, m, d] = date.split("-").map(Number); return `${y}년 ${m}월 ${d}일`; };
/** 출처가 붙은 표 — 종류를 골라 한 장에 하나. 없으면 빈 글 */
/** 글과 표가 함께 쓰는 값 — 시설 · 수수료는 몇 줄이면 견적을 견주기에 넉넉하고, 휴대폰에서는 한 줄이 카드 한 장이라 열 줄이면 한 장을 다 차지한다. 글에 넘긴 값은 모두 출처 표에 있어야 하므로 여기 한 곳에서 자른다 */
const MOST_ROWS: Partial<Record<FactKind, number>> = { setup: 5, fee: 2 };
const shownFacts = (facts: LocalFacts | null) => (facts?.facts ?? []).filter((fact, i, all) => all.slice(0, i).filter(one => one.kind === fact.kind).length < (MOST_ROWS[fact.kind] ?? Infinity));
export function factsTable(facts: LocalFacts | null, kinds: readonly FactKind[], title: string): string {
  const rows = shownFacts(facts).filter(fact => kinds.includes(fact.kind)).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));
  if (!facts || !rows.length) return "";
  return [
    `## ${title}`,
    "",
    `${koreanDate(facts.checkedOn)}에 인터넷에서 찾은 값입니다. 정하기 전에 다시 확인합니다.`,
    "",
    // 휴대폰에서는 한 줄이 카드 한 장이 되고 첫 칸이 제목이다 — 이름을 앞에 두고 메모는 값 옆에 붙인다
    "| 이름 | 찾은 값 | 출처 |",
    "| --- | --- | --- |",
    ...rows.map(row => `| ${row.name} | ${row.value}${row.note ? ` (${row.note})` : ""} | [${row.source.replace(/\.com$/, "")}](${row.url})${row.page ? ` ${row.page}` : ""} |`),
  ].join("\n");
}

/** 글을 쓰는 AI 에게 넘기는 줄 — 주소는 빼고 값만(본문에 주소를 쓰지 않는다. 출처는 코드가 붙이는 표에 있다) */
export function factsForPrompt(facts: LocalFacts | null): string {
  if (!facts) return "";
  return shownFacts(facts).map(fact => `- [${FACT_LABELS[fact.kind]}] ${fact.name}: ${fact.value}${fact.note ? ` (${fact.note})` : ""}`).join("\n");
}

/* ── 무엇을 찾을지 ── */
export type FactRequest = { business: string; offer: string; price: string; customer: string; area: string; premises: boolean; online: boolean; place?: PlaceSpec; /** 가게 없이 음식을 만들어 파는 일 — 영업 신고가 되는 만들 곳이 필요하다 */ kitchen?: boolean };
export const FACTS_SYSTEM = `한국에서 새로 사업을 시작하는 사람이 돈을 쓰기 전에 볼 실제 값을 인터넷에서 찾는 조사원입니다.

웹 검색으로 찾은 값만 씁니다. 기억으로 아는 값이나 어림한 값은 쓰지 않습니다. 이 값으로 계약과 가격을 정하므로, 틀린 값 하나가 없는 값 열 개보다 해롭습니다.

한 번에 하나씩 좁게 찾습니다. 지역 이름과 업종, 찾는 값을 함께 넣습니다(예: '망원동 카페 아메리카노 가격', '망원동 1층 상가 보증금 월세'). 같은 값을 두 번 찾지 않습니다. 검색어에 사람 이름이나 전화번호를 넣지 않습니다.

찾은 값은 한 줄에 하나씩, 아래 모양으로만 씁니다. 머리말, 설명, 맺음말은 쓰지 않습니다.
구분 | 이름 | 값 | 메모

- 구분은 '비슷한 곳', '자리', '시설', '손님', '수수료' 가운데 하나입니다.
- 이름은 가게 이름, 매물 위치와 크기, 물건 이름처럼 무엇의 값인지입니다.
- 값에는 숫자를 원문 그대로 씁니다(예: 아메리카노 4,000원 / 보증금 2,000만 원, 월세 150만 원 / 10평 공사 1,500만 원).
- 메모는 위치나 크기, 새것인지 중고인지처럼 값을 견주는 데 필요한 말 20자 이내입니다. 자리는 지금 무엇으로 쓰는지와 관리비가 따로인지를 적습니다. 남의 가게를 평가하지 않습니다.
- 비슷한 곳이 보내 주거나 찾아가는 가게면, 우리 지역에 오는지를 그 쪽에서 봅니다. 우리 지역에 오지 않는 곳은 적지 않습니다. 오는지 알 수 없으면 메모에 적습니다.
- 값마다 찾은 쪽을 인용합니다.
- 문을 닫은(폐점, 폐업, 영업 종료) 가게와 거래가 끝난 매물은 적지 않습니다.
- 찾지 못한 구분은 줄을 쓰지 않습니다.`;

export function factsRequest(input: FactRequest): string {
  const near = input.area ? `${input.area} 안에서` : "";
  const wants = [
    input.online
      ? `비슷한 곳: 같은 상품을 온라인으로 파는 곳 4~6곳의 대표 상품 가격. 가장 싸게 파는 곳을 하나는 넣습니다`
      : `비슷한 곳: ${near} 같은 업종 4~6곳의 이름과 대표 상품 가격. 동네 이름을 넣어 찾고(동네 가게는 당근 업체 페이지에 값이 자주 있습니다), 어느 동네인지 모르는 곳은 우리 동네 가게를 둘 이상 찾은 뒤에만 넣습니다. 가장 싸게 파는 곳(저가 체인점이 있으면 그곳)을 하나는 넣습니다`,
    input.premises && !input.online ? `자리: ${near || "이 지역에서"} ${input.place?.type ? `${input.place.type} ` : "1층 작은 상가 "}${input.place?.pyeong ? `${Math.round(input.place.pyeong)}평 안팎` : input.place?.solo ? `${SOLO_MAX_PYEONG}평 아래` : "자리"}의 보증금과 월세 2~4건(크기, 지금 쓰임새, 권리금, 관리비와 함께). 이 조건과 크기나 건물 종류가 다른 매물은 적지 않습니다. 하나도 못 찾으면 가까운 역 이름으로 한 번 더 찾습니다` : input.kitchen ? `자리: ${near || "이 지역이나 가까운 곳에서"} 음식을 만들어 팔 수 있는 공유주방의 보증금과 한 달 이용료, 또는 조리 시설이 있는 작은 상가의 보증금과 월세 2~3건` : "",
    input.premises && !input.online
      ? "시설: 이 업종의 작은 가게 공사비(한 평 값이나 전체 값)와, 꼭 있어야 하는 장비 2~3가지의 값. 장비는 작은 가게가 많이 쓰는 보급형 중고 값을 먼저, 새것 값을 그다음에. 이름난 비싼 모델의 값만 적지 않습니다"
      : "시설: 이 사업을 시작할 때 꼭 드는 장비·재료·검사 값 3~5가지",
    `수수료: 이 사업이 쓰게 될 ${input.online ? "판매 채널" : "결제·예약·배달"} 수수료 1~2가지`,
  ].filter(Boolean);
  return [
    "<사업>",
    ...[["하는 일", input.business], ["파는 것", input.offer], ["생각한 가격", input.price], ["손님", input.customer], ["지역", input.area]].filter(([, value]) => value).map(([label, value]) => `${label}: ${withoutContacts(value).slice(0, 300)}`),
    "</사업>",
    "",
    "아래 종류마다 적어도 한 번씩 먼저 찾습니다. 남은 횟수로 아직 못 찾은 종류를 다시 찾습니다. 한 종류에만 횟수를 쓰지 않습니다.",
    ...wants.map((want, index) => `${index + 1}. ${want}`),
  ].join("\n");
}

/**
 * 지역 낱말(동 · 구 · 시 · 역 · 읍 · 면 · 군) — 대조와 검색에 쓴다. region: 지역 칸(그대로 믿는다), texts: 대화에서 온 글.
 * 대화 글에서는 '퇴근하면' · '고객군' · '수시'가 지역처럼 보여 읍 · 면 · 군은 읽지 않고, 시는 실제 시 이름일 때만 읽는다. '운동' · '무역' 같은 낱말도 뺀다.
 */
const NOT_AREA = /^(?:운동|활동|이동|행동|자동|수동|공동|노동|감동|작동|아동|변동|유동|충동|협동|합동|소동|진동|파동|선동|율동|거동|발동|구동|시동|반동|출동|가동|기동|태동|생동|부동|전동|가구|도구|연구|친구|입구|출구|요구|기구|야구|축구|농구|당구|배구|탁구|문구|완구|침구|식구|인구|호구|지구|전구|탐구|강구|촉구|청구|영구|복구|항구|절구|지역|영역|구역|통역|번역|무역|현역|전역|방역|용역|면역|광역|내역|이력|다시|역시|혹시|표시|전시|접시|택시|잠시|즉시|항시|일시|수시|동시|대도시|도시|화면|라면|측면|장면|방면|냉면|쫄면|반면|수면|전면|정면)$/;
const CITIES = new Set("서울 부산 대구 인천 광주 대전 울산 세종 수원 성남 고양 용인 부천 안산 안양 남양주 화성 평택 의정부 시흥 파주 광명 김포 군포 이천 양주 오산 구리 안성 포천 의왕 하남 여주 동두천 과천 춘천 원주 강릉 동해 태백 속초 삼척 청주 충주 제천 천안 공주 보령 아산 서산 논산 계룡 당진 전주 군산 익산 정읍 남원 김제 목포 여수 순천 나주 광양 포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 창원 진주 통영 사천 김해 밀양 거제 양산 제주 서귀포".split(" "));
export function areaWords(region: string | undefined, ...texts: Array<string | undefined>): string[] {
  const found = new Set<string>();
  for (const [index, text] of [region, ...texts].entries()) for (const match of (text ?? "").matchAll(/(?<![가-힣])([가-힣]{1,6}\d?(?:동|구|시|군|읍|면|역))(?=$|[^가-힣]|에서|에|의|에는|으로|로|은|는|이|가\s)/g)) {
    const word = match[1];
    if (word.length < 2 || NOT_AREA.test(word)) continue;
    if (index > 0 && (/[읍면군]$/.test(word) || /시$/.test(word) && !CITIES.has(word.slice(0, -1)))) continue;
    found.add(word);
  }
  // 좁은 지역부터(동 · 역 → 구 → 시)
  const rank = (word: string) => (/[동역읍면]$/.test(word) ? 0 : /[구군]$/.test(word) ? 1 : 2);
  return [...found].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
}
