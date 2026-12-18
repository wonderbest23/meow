import { BENEFIT_KINDS, type BenefitKind } from "./benefits";
import type { StartupNotice } from "./domain";

/*
 * 창업 정보 카드의 '핵심' 줄 — 제목 바로 아래 노란 칩(2026-12-19 사장님 "아, 이게 핵심이구나 · 카테고리는 이거구나").
 *   누가(대상 칸에서 짧은 이름 하나)만 — 글에서 짐작한 혜택 · 금액은 칩이 아니다(혜택 낱말 표 benefits.ts 는 요약 칠하기에만)
 * 대상 칸 읽기(applicantOf) — 조건 가르기(match.ts)도 같은 것을 쓴다
 *   K-Startup 대상 칸은 '받는 신청자 종류의 합'이다(청소년, 대학생, 일반인, 대학, 연구기관, 일반기업, 1인 창조기업 …) — 낱말마다 조건이 아니다
 *   기업마당 대상 칸은 넓은 이름 하나다(중소기업 · 창업벤처 · 소상공인 · 여성기업 · 장애인기업 · 사회적기업 · 마을기업 · 제조업)
 *   그 밖의 글은 글(조건 낱말을 찾는다)
 * 규칙 시험: scripts/rule-startup-useful.test.ts
 */
export { BENEFIT_KINDS, type BenefitKind };

/** K-Startup 신청자 종류 — 사람(일반인 · 대학생 · 청소년) · 기업(일반기업 · 1인 창조기업) · 기관(대학 · 연구기관 · 공공기관) */
export type ApplicantType = "person" | "student" | "teen" | "biz" | "solo" | "inst";
const KSTARTUP_TYPES: Record<string, ApplicantType> = { 일반인: "person", 대학생: "student", 청소년: "teen", 일반기업: "biz", "1인창조기업": "solo", 대학: "inst", 연구기관: "inst", 공공기관: "inst" };
/** 기업마당 대상 이름 하나 */
export type ApplicantLabel = "sme" | "venture" | "small" | "women" | "disabled" | "social" | "village" | "maker";
const BIZINFO_LABELS: Record<string, ApplicantLabel> = { 중소기업: "sme", 창업벤처: "venture", 소상공인: "small", 여성기업: "women", 장애인기업: "disabled", 사회적기업: "social", 마을기업: "village", 제조업: "maker" };

export type Applicant = { kind: "union"; types: ReadonlySet<ApplicantType> } | { kind: "label"; label: ApplicantLabel } | { kind: "text" } | { kind: "none" };
export function applicantOf(target: string): Applicant {
  const items = (target ?? "").split(/\s*[,，;·]\s*/).map((item) => item.replace(/\s+/g, "")).filter(Boolean);
  if (!items.length) return { kind: "none" };
  if (items.every((item) => item in KSTARTUP_TYPES)) return { kind: "union", types: new Set(items.map((item) => KSTARTUP_TYPES[item])) };
  if (items.length === 1 && items[0] in BIZINFO_LABELS) return { kind: "label", label: BIZINFO_LABELS[items[0]] };
  return { kind: "text" };
}

/** '누가' 칩 이름 — 문구 표 explore.startup.who.<id> */
export const WHO_KINDS = ["anyone", "business", "individual", "student", "teen", "institution", "sme", "venture", "small", "women", "disabled", "social", "village", "maker"] as const;
export type WhoKind = (typeof WHO_KINDS)[number];
/** 대상 글을 그대로 칩으로 쓸 때의 길이 상한(목록 · 긴 글은 칩으로 만들지 않는다) */
const WHO_TEXT_MAX = 14;
export function unionWho(types: ReadonlySet<ApplicantType>): WhoKind {
  const business = types.has("biz") || types.has("solo");
  if (business && types.has("person")) return "anyone";
  if (business) return "business";
  if (types.has("person")) return "individual";
  if (types.has("student")) return "student";
  if (types.has("teen")) return "teen";
  return "institution";
}
export function whoOf(target: string): { id: WhoKind } | { text: string } | null {
  const applicant = applicantOf(target);
  if (applicant.kind === "union") return { id: unionWho(applicant.types) };
  if (applicant.kind === "label") return { id: applicant.label };
  const text = (target ?? "").trim();
  if (applicant.kind === "text" && text.length <= WHO_TEXT_MAX && !/[,，;]/.test(text)) return { text };
  return null;
}

/** 창업 기간 범위 하나 — 예비 창업을 받는지 + 가장 긴 연수(연수 글이 없으면 단계 묶음의 연수 · 이내). 둘 다 없으면 null(카드에 적지 않는다) */
export type StageRange = { pre: boolean; years: number | null; inclusive: boolean };
export function stageRange(notice: Pick<StartupNotice, "stages" | "stageYears">): StageRange | null {
  const pre = notice.stages.includes("예비 창업");
  let years: number | null = null, inclusive = false;
  for (const code of notice.stageYears) {
    const n = Number(code.replace(/[<=]/g, ""));
    if (!Number.isFinite(n)) continue;
    if (years === null || n > years) { years = n; inclusive = code.startsWith("<="); }
    else if (n === years && code.startsWith("<=")) inclusive = true;
  }
  if (years === null) for (const stage of notice.stages) {
    const n = Number(/(\d+)년/.exec(stage)?.[1]);
    if (Number.isFinite(n) && (years === null || n > years)) { years = n; inclusive = true; }
  }
  return pre || years !== null ? { pre, years, inclusive } : null;
}

/* 기관을 뽑는 공고 — '○○기관'(주관 · 운영 · 전담 · 지원기관 …) · 운영사 · 운영 업체 · 운영 파트너 낱말 바로 뒤에 모집 · 선정 · 공모 · 지정이 온다('주관기관 및 참여기업 모집'도). 용역 · 입찰도.
 * 수혜 기업 · 사람을 모으는 공고('운영기관 입주기업 모집' · '액셀러레이터 연계 프로그램 참여기업 모집')는 기관 낱말과 모집 사이에 다른 말이 있어 걸리지 않는다. */
const OPERATOR_WHO = "(?:기관|운영사|운용사|대행사|수행사|(?:운영|위탁|수행|대행|협력)\\s?(?:업체|파트너|사업자)|액셀러레이터|엑셀러레이터|창업기획자)";
const OPERATOR_TITLE = new RegExp(`${OPERATOR_WHO}(?:\\s?\\([^)]{0,12}\\))?(?:\\s?(?:및|·|,|\\/)\\s?[가-힣A-Za-z]{1,10})?\\s?(?:신규|추가|재)?\\s?(?:모집|선정|공모|지정)|용역|입찰`);
export const recruitsOperator = (title: string): boolean => OPERATOR_TITLE.test(title);
/** 핵심 칩 — 공고의 정해진 칸(대상)에서 나온 '누가' 하나. 제목 · 요약 글에서 짐작한 혜택 · 금액은 칩으로 만들지 않는다(기관 이름 · 다른 뜻 낱말 · 부정문에서 틀린 말이 나온다).
 *  분야는 카드 맨 앞 분야 표(공고의 분야 칸)가 말한다. 기관을 뽑는 공고(operator)에는 붙이지 않는다. */
export type KeyChip = { kind: "who"; id: WhoKind } | { kind: "who"; text: string };
export function noticeKeyChips(notice: Pick<StartupNotice, "title" | "target">, operator: boolean = recruitsOperator(notice.title)): KeyChip[] {
  if (operator) return [];
  const who = whoOf(notice.target);
  return who ? [{ kind: "who", ...who }] : [];
}
