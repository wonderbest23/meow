import { STATUS_WORDS } from "../agent/status-words";
import { translator } from "../i18n";
import { compareCard, COMPARE_LIMITS } from "../talk/compare";
import type { TalkTool, TalkToolContext } from "../talk/tools";
import { BENEFIT_KINDS, type BenefitKind } from "./benefits";
import { dDay, kstToday, regionOf, type StartupNotice } from "./domain";
import { stageRange, whoOf, type StageRange, type WhoKind } from "./keypoint";
import {
  MATCH_ENTITIES, MATCH_INDUSTRIES, MATCH_REGIONS, MATCH_STAGES, MATCH_TRAITS, MATCH_AGE_MAX, MATCH_AGE_MIN, localOrgRegion, orderByMatch, parseStartupProfile, profileIsEmpty, savedConditions,
  type MatchReason, type MatchResult, type MatchTrait, type StartupProfile,
} from "./match";
import type { StartupInfoResult } from "./service";

/*
 * 대화 도구 find_support_programs — "내가 받을 수 있는 지원사업 찾아 줘"를 웹 검색이 아니라 이미 받고 있는 공공 공고 자료(K-Startup · 기업마당 — service.ts)로 답한다(2026-12-19 사장님 "한 번 설정하면 알아서").
 *   조건   손님이 말한 것만 — 입력은 정해 둔 값(StartupProfile 칸 + 혜택 종류)뿐, 모르는 값은 parseStartupProfile 이 버린다. 지역 · 나이는 손님 말에 그 낱말 · 숫자가 있어야 받는다(AI 짐작을 코드가 막는 두 칸).
 *          지역은 저장된 사업 정보의 지역 칸(plan_states business.region)이 시 · 도 하나로 읽힐 때만 코드가 이번에 채운다(저장하지 않는다)
 *          지역 · 나이 · 해당 사항(청년 · 여성 · 장애인 …)은 손님 말에 그 낱말 · 숫자가 있어야 받는다(AI 짐작을 코드가 막는다)
 *   한 번  넘긴 사업 조건(지역 · 창업 단계 · 업종 · 사업자 형태 · 소상공인)은 저장된 조건에 합쳐(바꾼 칸은 덮는다) 손님의 사업 저장 줄에 둔다(plan_states 칸 supportProfile — 마이그레이션 없음 · plan-server-store.ts saveSupportProfile).
 *          다음 대화에는 상태 덩어리에 조건 줄이 실리고(supportProfileState — app/api/talk/route.ts) 조건 없이 불러도 저장된 조건으로 찾는다
 *          사람 조건(나이 · 해당 사항)은 그 차례에만 쓰고 저장하지 않는다(match.ts savedConditions — 장애 여부 같은 민감한 정보를 서버에 두지 않는다). 무엇을 적어 뒀는지는 손님 글에 그대로 말한다
 *   지우기 손님이 조건을 지워 달라고 하면(forget — 이번 말에 지우라는 낱말이 있을 때만) 저장된 조건을 지우고 한 줄로 알린다
 *   빈 조건 공고를 늘어놓지 않는다 — AI 에게 가벼운 질문 둘(지역 · 사업 상태)을 한 번에 하라는 결과만
 *   결과   판정은 match.ts 그대로. 맞는 공고(fit)를 마감 가까운 순으로 SUPPORT_SHOW_MAX 건, 없으면 확인할 공고(check)를 SUPPORT_CHECK_SHOW 건 그 이유와 함께. 조건이 다른 공고(out)는 보이지 않는다.
 *          기관을 뽑는 공고(주관기관 모집 …)는 손님이 받을 공고가 아니라 확인 목록 · 건수에서 뺀다.
 *          카드는 이미 있는 비교 카드(lib/talk/compare.ts — 제목 · 마감과 누구 · 주관 기관 · 공고 원문 주소), 글(첫 줄 · 건수 한 줄 · 원문 확인)도 코드가 쓰고 narrated 로 차례를 닫는다(가격 찾기와 같은 길)
 *   실패   꺼짐 · 열쇠 없음이면 도구가 AI 에게 가지 않는다(available). 못 받으면 쉬운 한 줄 — 주소 · 열쇠 · 오류 글은 어디에도 싣지 않는다(열쇠가 주소 쿼리로 가기 때문 — service.ts)
 *   예시   가짜 엔진(sample)이면 첫 줄이 '예시 공고예요'(찾아보기 화면과 같은 문구) · 카드 제목에도 예시
 *   읽기만 일 시작 · 신청 · 제출 없음. 손님 글에 도구 이름 · 영문 낱말 없음
 * 문구는 찾아보기 화면과 같은 문구 표(explore.startup.*)에서. 규칙 시험: scripts/rule-support-finder.test.ts
 */
export const FIND_SUPPORT = "find_support_programs";
/** 카드에 담는 맞는 공고 수(비교 카드 줄 상한 안) */
export const SUPPORT_SHOW_MAX = Math.min(5, COMPARE_LIMITS.items);
/** 맞는 공고가 없을 때 담는 확인할 공고 수 */
export const SUPPORT_CHECK_SHOW = 3;
export const SUPPORT_SAY = {
  failed: "지원사업 공고를 지금은 불러오지 못했어요. 잠시 뒤에 다시 물어봐 주세요.",
  cleared: "적어 둔 지원사업 조건을 지웠어요.",
  clearFailed: "조건을 지금은 지우지 못했어요. 잠시 뒤에 다시 말씀해 주세요.",
  none: "맞는 공고도, 확인이 필요한 공고도 지금은 없어요.",
  confirm: "자격은 공고 원문에서 꼭 확인해 주세요.",
  askRegion: "사업할 시·도를 알려 주시면 그 지역 공고까지 맞는지 가려 드릴게요.",
} as const;
/** 저장했다는 한 줄 — 무엇을 적어 뒀는지 그대로(사람 조건은 적어 두지 않으므로 이름에 없다) */
export const savedSay = (words: string) => `사업 조건(${words})은 적어 뒀어요. 다음에는 다시 묻지 않을게요.`;
/** 손님이 조건을 지워 달라고 했는가 — 이번 말에 그 낱말이 있을 때만 지운다(AI 짐작으로 지우지 않는다) */
const FORGET_SAID = /지워|지우|삭제|잊어|초기화|없애/;
/** 해당 사항은 손님 말에 그 낱말이 있어야 받는다(AI 가 지어낸 '청년' · '장애인' 조건으로 가리지 않는다) */
const TRAIT_SAID: Record<MatchTrait, RegExp> = {
  youth: /청년/, women: /여성|여자/, disabled: /장애/, student: /대학생|대학원생|재학생|휴학생|학생/, senior: /중장년|신중년|시니어|은퇴|퇴직/, solo: /1인|일인|혼자/, restart: /재창업|재도전|폐업|다시\s?창업/,
};

/** 저장소 — 기본은 손님의 사업 저장 줄(lib/startup-info/talk-store.ts). businessRegion: 저장된 사업 정보의 지역 칸 글 그대로 */
export type SupportProfileStore = {
  load(ownerHash: string): Promise<{ profile: StartupProfile; businessRegion: string }>;
  save(ownerHash: string, profile: StartupProfile): Promise<boolean>;
};
export type SupportFinderDeps = { available: () => boolean; snapshot: () => Promise<StartupInfoResult | null>; profiles: SupportProfileStore };

const t = translator("ko");
/* 문구 표의 이름 가운데 대화 글에 그대로 못 쓰는 것만 — 영문이 든 것(손님 글에 영문 낱말 없음) · 고르는 목록에서만 읽히는 것('아직 없음' · '그 밖' — 조건 한 마디에서는 혼자 읽혀야 한다 · 규칙 시험 6b) */
const INDUSTRY_WORD: Partial<Record<string, string>> = { software: "정보통신 · 소프트웨어", general: "그 밖의 업종" };
const ENTITY_WORD: Partial<Record<string, string>> = { none: "사업자등록 전" };
const BENEFIT_WORD: Partial<Record<BenefitKind, string>> = { rnd: "기술 개발" };
const SMALL_WORD = { yes: "소상공인", no: "소상공인 아님" } as const;
const benefitLabel = (id: BenefitKind) => BENEFIT_WORD[id] ?? t(`explore.startup.benefit.${id}` as never);

/** 조건 한 마디(고른 것만) — 찾아보기 화면의 조건 요약과 같은 순서 */
export function profileWords(profile: StartupProfile): string {
  return [
    profile.region ?? "", profile.stage ? t(`explore.startup.match.stage.${profile.stage}` as never) : "", profile.age !== undefined ? t("explore.startup.match.age", { n: profile.age }) : "",
    profile.industry ? INDUSTRY_WORD[profile.industry] ?? t(`explore.startup.match.industry.${profile.industry}` as never) : "", profile.entity ? ENTITY_WORD[profile.entity] ?? t(`explore.startup.match.entity.${profile.entity}` as never) : "",
    profile.small ? SMALL_WORD[profile.small] : "", ...(profile.traits ?? []).map((trait) => t(`explore.startup.match.trait.${trait}` as never)),
  ].filter(Boolean).join(" · ");
}

/** 상태 덩어리 한 줄 — 저장된 조건이 있을 때만(없으면 빈 글 · AI 를 조건 묻기로 끌지 않는다) */
export function supportProfileState(profile: StartupProfile, businessRegion: string): string {
  const region = profile.region ? "" : businessRegionOf(businessRegion);
  if (profileIsEmpty(profile) && !region) return "";
  const words = profileWords(region ? { region, ...profile } : profile);
  return `[지원사업 찾기 조건 — 손님이 앞서 말해 저장해 둔 것${region ? " · 지역은 사업 정보의 지역 칸" : ""}] ${words} — ${FIND_SUPPORT} uses these saved conditions by itself: never ask for them again and do not pass them again; pass only a condition the founder states anew or changes. The founder's age and personal traits (청년 · 여성 …) are never saved: pass them on each call when the founder stated them in this conversation.`;
}

/** 사업 정보의 지역 칸 → 시 · 도 하나(읽히지 않으면 빈 글) */
function businessRegionOf(text: string): string {
  const region = regionOf(text);
  return (MATCH_REGIONS as readonly string[]).includes(region) ? region : "";
}

/** 입력 → 조건 — 모르는 값은 버리고, 손님 말에 없는 지역 · 나이 · 해당 사항은 버린다(버린 칸 이름을 돌려준다) */
export function profileFromInput(input: Record<string, unknown>, said: readonly string[]): { profile: StartupProfile; dropped: string[] } {
  const age = typeof input.age === "string" && /^\d{1,3}$/.test(input.age.trim()) ? Number(input.age.trim()) : input.age;
  const profile = parseStartupProfile({ stage: input.stage, region: input.region, age, industry: input.industry, entity: input.entity, small: input.small, traits: input.traits });
  const dropped: string[] = [];
  if (profile.region && !said.some((line) => line.includes(profile.region!) || regionOf(line) === profile.region)) { delete profile.region; dropped.push("region"); }
  if (profile.age !== undefined && !said.some((line) => ageSaid(line, profile.age!))) { delete profile.age; dropped.push("age"); }
  if (profile.traits) {
    const kept = profile.traits.filter((trait) => said.some((line) => TRAIT_SAID[trait].test(line)));
    if (kept.length !== profile.traits.length) dropped.push("traits");
    if (kept.length) profile.traits = kept; else delete profile.traits;
  }
  return { profile, dropped };
}
/** 손님 말에 이 나이가 나이로 적혔는가 — '34살 · 34세 · 나이(는 · 가) 34 · 만 34'. 금액의 '만'(5만 20개 · 3천만 30평) · 세대 수(34세대) · 단위가 붙은 숫자(개월 · 년 · 명 · 개 · 평 · 원 · 회 …)는 나이가 아니다(규칙 시험 1c) */
function ageSaid(line: string, age: number): boolean {
  return new RegExp(`(?<!\\d)${age}\\s*(?:세(?!대)|살)`).test(line)
    || new RegExp(`(?:나이|(?<![\\d가-힣])만)\\s*(?:는|은|가|:)?\\s*${age}(?!\\d|\\s*(?:개월|년|주|일|명|개|평|원|회|번|만|천|억|%))`).test(line);
}
/** 저장된 조건(사업 조건) + 이번 조건 — 이번에 말한 칸이 덮는다. 사람 조건(나이 · 해당 사항)은 이번에 말한 것만(저장된 것이 없다) */
export const mergeProfile = (saved: StartupProfile, said: StartupProfile): StartupProfile => parseStartupProfile({ ...savedConditions(saved), ...said });
const sameProfile = (a: StartupProfile, b: StartupProfile) => JSON.stringify(parseStartupProfile(a)) === JSON.stringify(parseStartupProfile(b));

/** 마감 한 마디 — '12월 31일 마감(3일 남음)' · '오늘 마감' · '마감일은 원문 확인' */
export function deadlineText(endDate: string | null, today: string): string {
  const days = dDay(endDate, today);
  if (days === null || !endDate) return t("explore.startup.noEnd");
  if (days < 0) return "마감됐어요";
  if (days === 0) return t("explore.startup.today");
  const [, month, date] = endDate.split("-").map(Number);
  return `${month}월 ${date}일 마감(${days}일 남음)`;
}
/** 창업 기간 범위 한 마디(찾아보기 화면과 같은 문구) */
function rangeText(range: StageRange): string {
  if (range.years === null) return t("explore.startup.stageRange.pre");
  return range.pre ? t(`explore.startup.stageRange.pre${range.inclusive ? "Within" : "Under"}` as never, { n: range.years }) : t(`explore.startup.stageRange.${range.inclusive ? "within" : "under"}` as never, { n: range.years });
}
/** 확인 이유 한 문장(찾아보기 화면의 이유 문구 그대로) */
export function reasonText(reason: MatchReason, notice: StartupNotice): string {
  const two = reason.tone === "ok" ? "Ok" : "Check";
  const range = stageRange(notice);
  switch (reason.code) {
    // 확인 쪽이라도 어느 지역 공고인지 알면 그 이름을(지역을 모르는 손님 · 지자체가 주관하는 전국 공고 — 규칙 시험 4d)
    case "region": return t(`explore.startup.match.why.region${reason.tone === "ok" ? "Ok" : reason.tone === "out" || reason.value ? "Out" : "Check"}` as never, { region: reason.value ?? "" });
    case "stage": return reason.tone === "out" && range ? t("explore.startup.match.why.stageOut", { range: rangeText(range) }) : t(`explore.startup.match.why.stage${two}` as never);
    case "trait": return t(`explore.startup.match.why.trait${two}` as never, { trait: t(`explore.startup.match.trait.${reason.value as MatchTrait}` as never) });
    case "small": case "corp": case "age": case "industry": return t(`explore.startup.match.why.${reason.code}${two}` as never);
    case "who": return t("explore.startup.match.why.whoCheck", { who: t(`explore.startup.who.${reason.value as WhoKind}` as never) });
    case "business": case "institution": case "operator": return t(`explore.startup.match.why.${reason.code}` as never);
    default: return t("explore.startup.match.why.none");
  }
}
/** 누구 한 마디 — 대상 칸에서(짧은 글이 아니면 빈 글) */
function whoText(notice: StartupNotice): string {
  const who = whoOf(notice.target);
  if (!who) return "";
  return "id" in who ? t(`explore.startup.who.${who.id}` as never) : who.text;
}
const benefitHit = (notice: StartupNotice, benefit: BenefitKind) => new RegExp(BENEFIT_KINDS.find((kind) => kind.id === benefit)!.words).test(`${notice.title} ${notice.field} ${notice.summary}`);
const byDeadline = (today: string) => (a: StartupNotice, b: StartupNotice) => {
  const x = dDay(a.endDate, today), y = dDay(b.endDate, today);
  return x === y ? 0 : x === null ? 1 : y === null ? -1 : x - y;
};

export type SupportPick = { mode: "fit" | "check" | "none"; fit: number; check: number; shown: Array<{ notice: StartupNotice; result: MatchResult }> };
/** 코드가 고르는 목록 — 맞는 공고 먼저(마감 가까운 순 · 상한), 없으면 확인할 공고. 조건이 다른 공고 · 기관을 뽑는 공고는 없다 */
export function pickSupport(notices: readonly StartupNotice[], profile: StartupProfile, today: string, benefit?: BenefitKind): SupportPick {
  // 카드에 담을 수 없는 공고(주소가 비교 카드 한도보다 길다)는 처음부터 뺀다 — 글의 건수 · '담았어요'와 카드 줄 수가 어긋나지 않게
  // 마감이 지난 공고도 뺀다 — 공고 목록은 받아 둔 것(받을 때만 지난 공고를 덜어 낸다)이라 자정을 넘기면 어제 마감이 남는다(2026-12-20 독립 대조 2차 · 규칙 시험 4e). 오늘 마감 · 마감일 없음은 둔다
  const showable = notices.filter((notice) => notice.url.length <= COMPARE_LIMITS.url && (dDay(notice.endDate, today) ?? 0) >= 0);
  const pool = benefit ? showable.filter((notice) => benefitHit(notice, benefit)) : showable;
  const ordered = orderByMatch(pool, profile);
  if (!ordered) return { mode: "none", fit: 0, check: 0, shown: [] };
  // 지역을 모르면(손님이 말하지 않았고 사업 정보로도 못 읽었다) 지역 공고는 '맞는 공고'가 아니다 — 확인할 공고로, 그 공고의 지역을 이유로(2026-12-20 독립 대조 · 규칙 시험 4d)
  //   맞는 공고로 남는 것은 지자체가 주관하지 않는 전국 공고뿐(지역 칸이 빈 공고는 어느 지역인지 모르니 확인)
  const results = new Map(ordered.results);
  const fitAll: StartupNotice[] = [], moved: StartupNotice[] = [];
  for (const notice of ordered.fit) {
    const where = profile.region ? null : regionalOf(notice);
    if (where === null) { fitAll.push(notice); continue; }
    moved.push(notice);
    const result = results.get(notice.id)!;
    results.set(notice.id, { ...result, verdict: "check", reasons: [{ tone: "check", code: "region", ...(where ? { value: where } : {}) }, ...result.reasons] });
  }
  const fit = fitAll.sort(byDeadline(today));
  const check = [...ordered.check, ...moved].filter((notice) => !results.get(notice.id)!.reasons.some((reason) => reason.code === "operator")).sort(byDeadline(today));
  const list = fit.length ? fit.slice(0, SUPPORT_SHOW_MAX) : check.slice(0, SUPPORT_CHECK_SHOW);
  return { mode: fit.length ? "fit" : check.length ? "check" : "none", fit: fit.length, check: check.length, shown: list.map((notice) => ({ notice, result: results.get(notice.id)! })) };
}
/** 손님 지역을 모를 때 — 이 공고는 어느 지역 공고인가. 전국(지자체 주관이 아님)이면 null, 아니면 그 지역 이름(모르면 "") */
function regionalOf(notice: StartupNotice): string | null {
  if (notice.region === "전국") return localOrgRegion(notice.org);
  return notice.region;
}

/** 이 차례의 글 — 첫 줄(카드가 놓일 말풍선 머리) · 나머지. 예시면 맨 앞에 예시 문장 */
function supportLines(pick: SupportPick, words: string, input: { sample: boolean; saved: string; benefit?: BenefitKind; regionless?: boolean }): { intro: string; text: string } {
  const what = input.benefit ? `${benefitLabel(input.benefit)} 공고` : "지원사업 공고";
  const intro = `${input.sample ? `${t("explore.startup.sample")} ` : ""}${words} 조건으로 지금 열려 있는 ${what}를 가려 봤어요.`;
  const counts = `맞는 공고 ${pick.fit}건 · 확인이 필요한 공고 ${pick.check}건이에요.`;
  const body = pick.mode === "fit"
    ? `${counts} ${pick.fit > pick.shown.length ? `맞는 공고 가운데 마감이 가까운 ${pick.shown.length}건을 담았어요.` : "맞는 공고를 마감이 가까운 순으로 담았어요."} ${SUPPORT_SAY.confirm}`
    : pick.mode === "check"
      ? `${counts} 조건에 딱 맞는 공고는 지금 없어서, 확인이 필요한 공고 가운데 마감이 가까운 ${pick.shown.length}건을 확인할 점과 함께 담았어요. ${SUPPORT_SAY.confirm}`
      : SUPPORT_SAY.none;
  return { intro, text: [intro, input.saved ? savedSay(input.saved) : "", body, input.regionless ? SUPPORT_SAY.askRegion : ""].filter(Boolean).join(" ") };
}

function supportCard(pick: SupportPick, words: string, today: string, id: string, after: string, sample: boolean) {
  const title = `${sample ? "[예시] " : ""}${pick.mode === "fit" ? "내 조건에 맞는 지원사업" : "조건 확인이 필요한 지원사업"}`;
  return compareCard({
    title, line: `${words} 조건으로 가렸어요. 마감이 가까운 순이에요.`, columns: ["", ""], rows: [], after,
    items: pick.shown.map(({ notice, result }) => {
      const first = pick.mode === "fit" ? whoText(notice) : reasonText(result.reasons.find((reason) => reason.tone === "check") ?? { tone: "check", code: "none" }, notice);
      return { name: notice.title, sub: [deadlineText(notice.endDate, today), first].filter(Boolean).join(" · "), url: notice.url, ...(notice.org ? { source: notice.org } : {}) };
    }),
  }, id);
}

const ENUMS = {
  stage: { type: "string", enum: [...MATCH_STAGES], description: "pre = 예비 창업 (no business registered yet); y0 = under 1 year since founding; y1 = 1-3 years; y3 = 3-5; y5 = 5-7; y7 = 7-10; y10 = 10 years or more." },
  region: { type: "string", enum: [...MATCH_REGIONS], description: "The 시·도 the founder said their business is (or will be) in. Only if their own words name it." },
  age: { type: "integer", minimum: MATCH_AGE_MIN, maximum: MATCH_AGE_MAX, description: "The representative's age (만 나이) as the founder wrote it. Used for this search only (never saved) - pass it again on later calls." },
  industry: { type: "string", enum: [...MATCH_INDUSTRIES] },
  entity: { type: "string", enum: [...MATCH_ENTITIES], description: "personal = 개인사업자, corp = 법인, none = not registered yet." },
  small: { type: "string", enum: ["yes", "no"], description: "Whether the founder said they are a 소상공인." },
  traits: { type: "array", items: { type: "string", enum: [...MATCH_TRAITS] }, description: "Only what the founder said about themselves: youth = 청년, women = 여성, disabled = 장애인, student = 대학생, senior = 중장년, solo = 1인 기업, restart = 재창업. Used for this search only (never saved) - pass them again on later calls." },
  forget: { type: "boolean", description: "true only when the founder asks in this message to delete or forget their saved support conditions (조건 지워 줘 · 처음부터 다시)." },
  benefit: { type: "string", enum: BENEFIT_KINDS.map((kind) => kind.id), description: "Only when the founder asks for one kind of help (cash = 지원금, loan = 융자 · 정책자금 대출, space = 입주 공간, mentor = 멘토링, class = 교육 …)." },
} as const;

/** 지원사업 찾기 도구 — deps 를 주면 시험이 가짜 공고 · 가짜 저장소로 돈다 */
export function supportFinderTool(deps: SupportFinderDeps): TalkTool {
  return {
    name: FIND_SUPPORT, status: "ready", activity: STATUS_WORDS.command,
    available: () => deps.available(),
    // 공고를 보였거나(카드 · 글을 코드가 다 썼다) 못 받았으면 차례가 끝난다 — 조건을 물어야 할 때만 AI 가 이어 쓴다
    ends: (result) => ["shown", "none", "unavailable", "cleared"].includes(String((result as { status?: unknown } | null)?.status)),
    // 조건을 물어야 할 때만 조회 도구(lib/talk/tools.ts informs) — 그 차례의 답은 도구 뒤에 AI 가 쓴 물음이다. 도구 앞 약속 글('찾아볼게요.')만 남고 닫히면 엔진이 거두고 한 번 더 부른다
    //   나머지 갈래는 코드가 글을 다 쓴다(narrated — 엔진이 보지 않는다). 규칙 시험: scripts/rule-support-finder.test.ts 3b · scripts/rule-no-silent-answer.test.ts 타
    informs: (result) => (result as { status?: unknown } | null)?.status === "need_conditions",
    when: "the founder asks which government support programmes, 지원사업, 지원금, 보조금, 정책자금 or 창업 지원 공고 they can get or apply for now (\"내가 받을 수 있는 지원사업 찾아 줘\") - use this instead of a web search; also when the founder gives or changes a support condition after a search or answers your condition question (\"서울이에요\", \"아직 사업자등록 전이에요\", \"경기로 바꿔 줘\") - call it again right away with that condition and never ask whether to search again",
    description: `Find open government support notices (지원사업 · 지원금 · 정책자금 · 창업 지원 공고, from the public K-Startup and 기업마당 lists) that fit the founder, matched by the service against their conditions. Pass a condition only when the founder's own words in this conversation state it - never guess or infer one (no 시·도 from a city or shop name, no stage from the kind of business, no age or traits from how they sound). Conditions already saved are listed in the state block [지원사업 찾기 조건] and are used automatically: do not ask for them again and do not pass them again; pass a field only when the founder states it now or changes it (the new value replaces the saved one and is kept for next time). If nothing is known yet, the result tells you what to ask. When notices are shown, the service writes the whole answer itself (a card with each notice's title, deadline, who it is for and its official link, plus the counts) and your turn ends: write nothing before or after it, and never retype titles, dates or links. It only reads public notices.`,
    input_schema: { type: "object", properties: { ...ENUMS } },
    async run(context: TalkToolContext, input, callId) {
      const { profile: said, dropped } = profileFromInput(input, context.said);
      const benefit = (BENEFIT_KINDS.map((kind) => kind.id) as string[]).includes(String(input.benefit)) ? input.benefit as BenefitKind : undefined;
      // 조건 지우기 — 손님의 이번 말에 지우라는 낱말이 있을 때만(코드가 한 줄을 쓰고 차례를 닫는다)
      if (input.forget === true && FORGET_SAID.test(context.turn?.message ?? context.said.at(-1) ?? "")) {
        const cleared = await deps.profiles.save(context.ownerHash, {}).catch(() => false);
        context.turn?.tail?.push(cleared ? SUPPORT_SAY.cleared : SUPPORT_SAY.clearFailed);
        return { status: "cleared", narrated: true, cleared, note: "The service already told the founder in one plain line. Write nothing more in this turn." };
      }
      const loaded = await deps.profiles.load(context.ownerHash).catch(() => null);
      const stored = savedConditions(loaded?.profile ?? {});
      const merged = mergeProfile(stored, said);
      // 바뀐 사업 조건만 저장한다(사람 조건 — 나이 · 해당 사항 — 과 사업 정보에서 읽은 지역은 저장하지 않는다)
      const keep = savedConditions(merged);
      const changed = !profileIsEmpty(savedConditions(said)) && !sameProfile(stored, keep);
      const saved = changed && loaded ? await deps.profiles.save(context.ownerHash, keep).catch(() => false) : false;
      const region = merged.region ? "" : businessRegionOf(loaded?.businessRegion ?? "");
      const profile: StartupProfile = region ? { region, ...merged } : merged;
      const notFromFounder = dropped.length ? { not_from_founder: dropped, dropped_note: "These conditions were dropped because the founder's own words do not state them. Ask for them only if needed." } : {};
      if (profileIsEmpty(profile)) {
        return { status: "need_conditions", ...notFromFounder,
          note: "No conditions are saved and none were given, so nothing is listed. In one short message ask at most two light questions together: the 시·도 where the business is or will be (region), and the stage (예비 창업 - not registered yet - or how many years since founding). Do not list programmes or links from memory. When they answer, call this tool again with what they said." };
      }
      const data = await deps.snapshot().catch(() => null);
      if (!data || !data.ok) {
        context.turn?.tail?.push(SUPPORT_SAY.failed);
        return { status: "unavailable", narrated: true, saved, note: "The notice lists could not be loaded right now. The service already told the founder in one plain line. Write nothing more in this turn and do not search the web for it." };
      }
      const today = kstToday(context.now()), words = profileWords(profile);
      const pick = pickSupport(data.notices, profile, today, benefit);
      const lines = supportLines(pick, words, { sample: data.sample, saved: saved ? profileWords(keep) : "", regionless: !profile.region, ...(benefit ? { benefit } : {}) });
      const card = pick.shown.length ? supportCard(pick, words, today, `${callId}-sup`.slice(-120), lines.intro, data.sample) : null;
      if (card) context.emit({ type: "card", card });
      context.turn?.tail?.push(lines.text);
      // narrated: 이 차례의 글은 이 도구가 모두 썼다 — 엔진이 AI 가 앞서 쓴 글을 거둔다(lib/talk/engine.ts)
      return {
        status: card ? "shown" : "none", narrated: true, saved, sample: data.sample, conditions: words, fit: pick.fit, check: pick.check, shown: pick.shown.length, shown_text: lines.text, ...notFromFounder,
        note: "The card and the lines with it are shown to the founder by the service. Your turn ends here - do not repeat titles, deadlines or links. If the founder later gives or changes a condition (region, stage, industry, kind of help), call this tool again right away with it - never ask whether to search again.",
      };
    },
  };
}
