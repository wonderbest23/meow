import { PROPOSAL_SECTORS, type ProposalSector } from "../plan-builder/proposal-blueprint";
import { STARTUP_REGIONS, type StartupNotice } from "./domain";
import { applicantOf, recruitsOperator, unionWho, type WhoKind } from "./keypoint";
export { recruitsOperator };

/*
 * 창업 정보 '내 조건에 맞는 공고' — 손님이 직접 넣은 조건과 공고 하나를 견주는 순수 함수(바깥 호출 · 저장 없음). 화면 · 시험이 같이 쓴다.
 * 조건은 손님이 넣은 것만 쓴다(짐작하지 않는다) · 이 기기(localStorage)에만 둔다 — 화면(StartupInfoSection.tsx)이 STARTUP_PROFILE_STORAGE_KEY 칸 하나에.
 * 판정(2026-12-18 사장님 "내 조건에 맞는 공고")
 *   out   공고가 칸으로 가진 사실과 어긋날 때만 — 지역(K-Startup 지역 칸이 다른 시 · 도 하나이고 전국이 아님 · 기업마당 지역은 글에서 읽은 값이라 달라도 check) · 창업 기간(공고의 연수 모두가 손님 연차를 받지 않음)
 *   check 글(대상 · 제목)에서 읽은 조건(청년 · 여성 · 소상공인 · 나이 · 업종 …)이 있거나, 손님이 넣은 칸 조건을 공고가 갖고 있지 않을 때 — 글은 맞다 · 아니다를 정하지 않는다
 *   fit   손님이 넣은 칸 조건(지역 · 창업 기간)이 하나 이상 공고와 맞고, 어긋나거나 모르는 것이 없을 때. 글 조건이 손님 조건과 같으면 막지 않을 뿐 근거가 되지 않는다
 *   빈 조건이면 판정하지 않는다(null) — 화면은 받은 목록을 그대로 그린다.
 * 창업 기간: K-Startup 업력 글(예비창업자 · 1 · 2 · 3 · 5 · 7 · 10년미만)은 '그 구간만'으로도 '그 연수 미만 모두'로도 읽힐 수 있다.
 *   둘 중 어느 쪽으로 읽어도 맞을 때만 fit(손님 연차 구간이 적힌 구간들 안에 다 든다), 어느 쪽으로 읽어도 안 될 때만 out(손님 연차 시작이 가장 긴 연수 이상), 그 사이는 check.
 * 대표 나이: 공고에 나이 칸이 없다(K-Startup · 기업마당 모두 저장소가 아는 칸 가운데) — 대상 글의 '만 39세 이하' 같은 글로만 보고, 그래서 늘 check 쪽이다.
 * 공고가 말하지 않은 조건은 확인할 까닭이 아니다(2026-12-19 운영 실측: 500건 가운데 맞아요 6 · 확인 필요 452 — 가르지 못함)
 *   창업 기간이 빈 공고(기업마당 전부)는 중립 — 이유도 막음도 없다
 *   대상 칸(keypoint.ts applicantOf)
 *     K-Startup 신청자 종류의 합 — 손님이 될 수 있는 종류가 하나라도 있으면 중립(사업 상태를 안 넣었으면 될 수 있다고 본다) · 기관(대학 · 연구기관)만이면 out(칸) '기관 대상 공고'
 *       될 수 있는 종류가 없으면 check — 예비 창업자 × 기업만 '사업자가 있어야', 그 밖은 '누가 대상인지 확인'
 *     기업마당 이름 하나 — 중소기업 · 창업벤처: 사업자 있는 손님에게 중립, 예비 창업자 × 중소기업 · 소상공인은 check('사업자가 있어야') · 소상공인은 손님이 소상공인이면 ok, 아니면 check
 *       여성기업 · 장애인기업 · 제조업은 손님이 그 사항 · 업종이면 ok, 아니면 check · 사회적기업 · 마을기업은 check
 *     글이면 예전대로 조건 낱말(청년 · 여성 · 나이 · 업종 …)을 찾는다. 대상 칸이 종류 목록 · 이름이면 제목만 본다
 *   기관을 뽑는 공고(제목: 주관 · 운영 · 수행 · 전문 · 위탁 기관 … 모집 · 선정 · 공모 · 용역 · 입찰) — check '기관을 뽑는 공고'(맞아요가 될 수 없다). '참여기업 모집'은 보통 공고
 * 규칙 시험: scripts/rule-startup-match.test.ts · scripts/rule-startup-useful.test.ts
 */
export const STARTUP_PROFILE_STORAGE_KEY = "oneul.startup-profile.v1";

/** 사업 상태 — 예비 창업 · 창업 후 연차 구간([시작, 끝) 년) */
export const MATCH_STAGES = ["pre", "y0", "y1", "y3", "y5", "y7", "y10"] as const;
export type MatchStage = (typeof MATCH_STAGES)[number];
const STAGE_SPAN: Record<Exclude<MatchStage, "pre">, [number, number]> = { y0: [0, 1], y1: [1, 3], y3: [3, 5], y5: [5, 7], y7: [7, 10], y10: [10, Infinity] };
/** K-Startup 업력 사다리 — "N년미만" 하나가 [앞 칸, N) 구간 */
const YEAR_LADDER = [0, 1, 2, 3, 5, 7, 10];

export const MATCH_REGIONS = STARTUP_REGIONS.filter((region) => region !== "전국");
export const MATCH_INDUSTRIES = PROPOSAL_SECTORS;
export const MATCH_ENTITIES = ["personal", "corp", "none"] as const;
export type MatchEntity = (typeof MATCH_ENTITIES)[number];
export const MATCH_TRAITS = ["youth", "women", "disabled", "student", "senior", "solo", "restart"] as const;
export type MatchTrait = (typeof MATCH_TRAITS)[number];

export type StartupProfile = {
  stage?: MatchStage; region?: string; age?: number; industry?: ProposalSector; entity?: MatchEntity; small?: "yes" | "no"; traits?: MatchTrait[];
};
export const MATCH_AGE_MIN = 14, MATCH_AGE_MAX = 100;

const pick = <T extends string>(list: readonly T[], value: unknown): T | undefined => (typeof value === "string" && (list as readonly string[]).includes(value) ? value as T : undefined);
/** 저장된 값(믿지 않는다) → 조건. 모르는 값은 버리고, 해당 사항은 겹치지 않게 정해 둔 순서로 */
export function parseStartupProfile(value: unknown): StartupProfile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: StartupProfile = {};
  const stage = pick(MATCH_STAGES, raw.stage); if (stage) out.stage = stage;
  const region = pick(MATCH_REGIONS, raw.region); if (region) out.region = region;
  if (typeof raw.age === "number" && Number.isFinite(raw.age) && raw.age >= MATCH_AGE_MIN && raw.age <= MATCH_AGE_MAX) out.age = Math.floor(raw.age);
  const industry = pick(MATCH_INDUSTRIES, raw.industry); if (industry) out.industry = industry;
  const entity = pick(MATCH_ENTITIES, raw.entity); if (entity) out.entity = entity;
  const small = pick(["yes", "no"] as const, raw.small); if (small) out.small = small;
  if (Array.isArray(raw.traits)) { const traits = MATCH_TRAITS.filter((trait) => (raw.traits as unknown[]).includes(trait)); if (traits.length) out.traits = traits; }
  return out;
}
/*
 * 서버에 적어 두는 조건은 사업 조건뿐(지역 · 창업 단계 · 업종 · 사업자 형태 · 소상공인) — 사람 조건(나이 · 청년 · 여성 · 장애인 같은 해당 사항)은 그 차례에만 쓰고 저장하지 않는다.
 * 장애 여부 같은 민감한 정보를 서버에 두지 않게(개인정보 처리방침은 건강 정보를 넣지 말라고 한다 — lib/platform-legal/domain.ts). 저장 길(plan-server-store.ts saveSupportProfile)과 도구(talk.ts)가 같이 쓴다.
 */
export function savedConditions(profile: StartupProfile): StartupProfile {
  const { stage, region, industry, entity, small } = parseStartupProfile(profile);
  return { ...(stage ? { stage } : {}), ...(region ? { region } : {}), ...(industry ? { industry } : {}), ...(entity ? { entity } : {}), ...(small ? { small } : {}) };
}
export function profileIsEmpty(profile: StartupProfile): boolean {
  return !profile.stage && !profile.region && profile.age === undefined && !profile.industry && !profile.entity && !profile.small && !(profile.traits?.length);
}

/** 이유 하나 — 화면이 문구 표(explore.startup.match.why.*)로 몇 낱말로 그린다 */
export type MatchReasonCode = "region" | "stage" | "trait" | "small" | "corp" | "age" | "industry" | "who" | "business" | "institution" | "operator" | "none";
export type MatchReason = { tone: "ok" | "check" | "out"; code: MatchReasonCode; value?: string };
export const MATCH_VERDICTS = ["fit", "check", "out"] as const;
export type MatchVerdict = (typeof MATCH_VERDICTS)[number];
export type MatchResult = { verdict: MatchVerdict; reasons: MatchReason[] };

/* 글 조건 — 대상 · 제목 글에서 찾는 낱말(글이라 check 쪽만 만든다) */
const TRAIT_WORDS: Record<MatchTrait, RegExp> = {
  youth: /청년/, women: /여성/, disabled: /장애인/, student: /대학생|대학원생|재학생/, senior: /중장년|신중년|시니어/, solo: /1인\s?(?:창조)?기업/, restart: /재창업|재도전/,
};
const SMALL_WORD = /소상공인/;
const CORP_WORD = /법인/, PERSONAL_WORD = /개인/;
/* 업종 낱말 — 업종 표(PROPOSAL_SECTORS)마다 + 표에 없는 업종(농 · 바이오 · 에너지). 손님 업종이 아닌 낱말이 있으면 확인 */
const INDUSTRY_WORDS: Partial<Record<ProposalSector, RegExp>> = {
  food_beverage: /식품|외식|음식|먹거리|요식/, manufacturing: /제조|뿌리기업|뿌리산업|소부장/, software: /ICT|정보통신|소프트웨어|인공지능|\bSW\b|\bAI\b/,
  content_media: /콘텐츠|웹툰|게임|영상|미디어/, retail_commerce: /유통|커머스|쇼핑몰|전통시장|상점가/, space_hospitality: /관광|숙박|여행/, logistics: /물류|운송|배송/,
};
const OTHER_INDUSTRY_WORDS = /농업|농식품|농산|축산|수산|어업|임업|귀농|바이오|의료기기|제약|에너지|수소|이차전지|반도체/;
const AGE_MAX_WORD = /만?\s?(\d{2})\s?세\s?(이하|미만)/, AGE_MIN_WORD = /만?\s?(\d{2})\s?세\s?이상/;
/** 청소년으로 보는 나이 상한(K-Startup 신청자 종류 '청소년') */
const TEEN_AGE_MAX = 24;

/** 창업 기간 — 공고 연수 글("<1" · "<=3")과 손님 연차 구간 견주기 */
function stageVerdict(notice: StartupNotice, stage: MatchStage): MatchReason["tone"] {
  const takesPre = notice.stages.includes("예비 창업");
  if (stage === "pre") return takesPre ? "ok" : "out";
  if (notice.stageYears.length === 0) return notice.stages.length > 0 && notice.stages.every((item) => item === "예비 창업") ? "out" : "check";
  const [lo, hi] = STAGE_SPAN[stage];
  const codes = notice.stageYears.map((code) => ({ inclusive: code.startsWith("<="), n: Number(code.replace(/[<=]/g, "")) })).filter((code) => Number.isFinite(code.n));
  if (!codes.length) return "check";
  // 어느 쪽으로 읽어도 안 됨 — 손님 연차의 시작이 적힌 모든 연수 이상(이내 · 이하는 그 해까지 받으니 초과일 때만)
  if (codes.every((code) => (code.inclusive ? lo > code.n : lo >= code.n))) return "out";
  // 어느 쪽으로 읽어도 됨 — 손님 구간 [lo, hi) 가 적힌 구간들([앞 칸, N))의 합 안에 다 든다
  const spans = codes.map((code) => [Math.max(...YEAR_LADDER.filter((step) => step < code.n), 0), code.n] as [number, number]).sort((a, b) => a[0] - b[0]);
  let reach = lo;
  for (const [from, to] of spans) if (from <= reach && to > reach) reach = to;
  return reach >= hi ? "ok" : "check";
}

/** 시 · 도 정식 이름 → 짧은 이름. 주관 기관 칸에서만 읽는다(제목 · 요약 글에서 짐작하지 않는다) */
const SIDO_ORG: ReadonlyArray<[RegExp, string]> = [
  [/서울특별시/, "서울"], [/부산광역시/, "부산"], [/대구광역시/, "대구"], [/인천광역시/, "인천"], [/광주광역시/, "광주"], [/대전광역시/, "대전"], [/울산광역시/, "울산"], [/세종특별자치시/, "세종"],
  [/경기도/, "경기"], [/강원(?:특별자치)?도/, "강원"], [/충청북도/, "충북"], [/충청남도/, "충남"], [/전북특별자치도|전라북도/, "전북"], [/전라남도/, "전남"], [/경상북도/, "경북"], [/경상남도/, "경남"], [/제주(?:특별자치)?도/, "제주"],
];
/** 시 · 군 · 구청, 또는 이름이 통째로 '○○시 · 군 · 구'인 기초 지자체 */
const LOCAL_GOV = /(?:^|\s)[가-힣]{1,4}(?:구청|군청|시청)(?:\s|$)|^[가-힣]{2,4}[시군구]$/;
/** 주관 기관이 지자체인가 — 시 · 도를 알면 그 이름, 기초 지자체인데 시 · 도를 모르면 "", 지자체가 아니면 null */
export function localOrgRegion(org: string): string | null {
  const text = org.trim();
  for (const [pattern, short] of SIDO_ORG) if (pattern.test(text)) return short;
  return LOCAL_GOV.test(text) ? "" : null;
}

/** 공고 하나 × 조건 → 판정과 이유. 빈 조건이면 null */
export function matchNotice(notice: StartupNotice, profile: StartupProfile): MatchResult | null {
  if (profileIsEmpty(profile)) return null;
  const reasons: MatchReason[] = [];
  // 칸 — 지역
  if (profile.region) {
    if (!notice.region) reasons.push({ tone: "check", code: "region" });
    else if (notice.region === profile.region) reasons.push({ tone: "ok", code: "region", value: notice.region });
    else if (notice.region === "전국") {
      // 출처가 '전국'이라 적어도 주관이 지자체면 그 지역 공고일 수 있다 — 같은 지역이면 맞음, 다르거나 모르면 확인
      const org = localOrgRegion(notice.org);
      if (org === null) reasons.push({ tone: "ok", code: "region", value: notice.region });
      else if (org === profile.region) reasons.push({ tone: "ok", code: "region", value: org });
      else reasons.push({ tone: "check", code: "region", value: org || undefined });
    }
    // 다른 지역 — 지역 칸이 있는 출처(K-Startup)만 '다르다'. 기업마당은 지역 칸이 없어 해시태그 · 제목 · 소관 기관 글에서 읽은 값이라 확인 쪽(여러 지역 공고가 첫 지역 하나로 읽힐 수 있다)
    else reasons.push({ tone: notice.source === "kstartup" ? "out" : "check", code: "region", value: notice.region });
  }
  // 칸 — 창업 기간(공고에 없으면 중립)
  if (profile.stage && (notice.stages.length || notice.stageYears.length)) reasons.push({ tone: stageVerdict(notice, profile.stage), code: "stage" });
  // 대상 칸
  const applicant = applicantOf(notice.target);
  const stage = profile.stage, preOrUnknown = !stage || stage === "pre", businessOrUnknown = stage !== "pre";
  const trait = (value: MatchTrait) => reasons.push({ tone: profile.traits?.includes(value) ? "ok" : "check", code: "trait", value });
  if (applicant.kind === "union") {
    const types = applicant.types;
    const can = (businessOrUnknown && (types.has("biz") || types.has("solo"))) || (preOrUnknown && types.has("person"))
      || (preOrUnknown && types.has("student") && Boolean(profile.traits?.includes("student")))
      || (preOrUnknown && types.has("teen") && profile.age !== undefined && profile.age <= TEEN_AGE_MAX);
    const people = types.has("person") || types.has("student") || types.has("teen");
    if ([...types].every((type) => type === "inst")) reasons.push({ tone: "out", code: "institution" });
    else if (!can) reasons.push(stage === "pre" && !people ? { tone: "check", code: "business" } : { tone: "check", code: "who", value: unionWho(types) });
  } else if (applicant.kind === "label") {
    const label = applicant.label;
    // 예비 창업자 × 이미 기업이어야 하는 대상 — 창업벤처만 빼고(예비 창업을 품는 분류)
    if (stage === "pre" && label !== "venture") reasons.push({ tone: "check", code: "business" });
    if (label === "small") reasons.push({ tone: profile.small === "yes" ? "ok" : "check", code: "small" });
    if (label === "women") trait("women");
    if (label === "disabled") trait("disabled");
    if (label === "maker") reasons.push({ tone: profile.industry === "manufacturing" ? "ok" : "check", code: "industry" });
    if (label === "social" || label === "village") reasons.push({ tone: "check", code: "who", value: label satisfies WhoKind });
  }
  // 기관을 뽑는 공고
  if (recruitsOperator(notice.title)) reasons.push({ tone: "check", code: "operator" });
  // 글 — 제목(대상 칸이 글이면 대상도)
  const text = applicant.kind === "text" ? `${notice.title} ${notice.target}` : notice.title;
  for (const value of MATCH_TRAITS) if (TRAIT_WORDS[value].test(text)) trait(value);
  if (SMALL_WORD.test(text)) reasons.push({ tone: profile.small === "yes" ? "ok" : "check", code: "small" });
  if (CORP_WORD.test(text) && !PERSONAL_WORD.test(text)) reasons.push({ tone: profile.entity === "corp" ? "ok" : "check", code: "corp" });
  const ageMax = AGE_MAX_WORD.exec(text), ageMin = AGE_MIN_WORD.exec(text);
  if (ageMax || ageMin) {
    const age = profile.age;
    const inside = age !== undefined && (!ageMax || (ageMax[2] === "미만" ? age < Number(ageMax[1]) : age <= Number(ageMax[1]))) && (!ageMin || age >= Number(ageMin[1]));
    reasons.push({ tone: inside ? "ok" : "check", code: "age" });
  }
  const sectors = (Object.keys(INDUSTRY_WORDS) as ProposalSector[]).filter((sector) => INDUSTRY_WORDS[sector]!.test(text));
  if (sectors.length || OTHER_INDUSTRY_WORDS.test(text)) reasons.push({ tone: profile.industry && sectors.includes(profile.industry) ? "ok" : "check", code: "industry" });
  // 같은 이유는 하나만(대상 칸과 제목이 같은 조건을 말할 때)
  const seen = new Set<string>();
  const unique = reasons.filter((reason) => { const key = `${reason.code}:${reason.value ?? ""}`; if (seen.has(key)) return false; seen.add(key); return true; });
  reasons.length = 0; reasons.push(...unique);

  const structured = reasons.filter((reason) => reason.code === "region" || reason.code === "stage" || reason.code === "institution");
  if (structured.some((reason) => reason.tone === "out")) return { verdict: "out", reasons: reasons.filter((reason) => reason.tone === "out") };
  if (reasons.some((reason) => reason.tone === "check")) return { verdict: "check", reasons: [...reasons.filter((reason) => reason.tone === "check"), ...reasons.filter((reason) => reason.tone === "ok")] };
  if (structured.some((reason) => reason.tone === "ok")) return { verdict: "fit", reasons };
  // 칸으로 확인한 것이 없다(손님이 지역 · 사업 상태를 넣지 않았거나 공고에 없다) — 맞다고 하지 않는다
  return { verdict: "check", reasons: [{ tone: "check", code: "none" }, ...reasons] };
}

/** 목록 가르기 — fit · check(각자 받은 순서) · out(화면은 접어 둔다). 빈 조건이면 null(화면은 받은 목록을 그대로) */
export function orderByMatch(notices: readonly StartupNotice[], profile: StartupProfile): { fit: StartupNotice[]; check: StartupNotice[]; out: StartupNotice[]; results: Map<string, MatchResult> } | null {
  if (profileIsEmpty(profile)) return null;
  const fit: StartupNotice[] = [], check: StartupNotice[] = [], out: StartupNotice[] = [];
  const results = new Map<string, MatchResult>();
  for (const notice of notices) {
    const result = matchNotice(notice, profile)!;
    results.set(notice.id, result);
    (result.verdict === "fit" ? fit : result.verdict === "check" ? check : out).push(notice);
  }
  return { fit, check, out, results };
}

/** 판정 단추 셋(맞아요 · 확인 필요 · 조건 다름)이 보여 줄 목록 — 아무것도 안 눌렀으면 맞아요 → 확인 필요(조건 다름은 빠진다),
 *  누른 판정이 있으면 그것만. 누른 판정이 0건이 되면(조건을 바꿔서) 누르지 않은 것으로 돌아간다. */
export function matchView(ordered: { fit: StartupNotice[]; check: StartupNotice[]; out: StartupNotice[] }, only: MatchVerdict | null): { active: MatchVerdict | null; notices: StartupNotice[] } {
  if (only && ordered[only].length) return { active: only, notices: ordered[only] };
  return { active: null, notices: [...ordered.fit, ...ordered.check] };
}
