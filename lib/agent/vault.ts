import { readCoach } from "../plan-builder/coach";
import { coachAmount } from "../plan-builder/coach-feasibility";
import { documentIndustryLabel, LAUNCH_KEY, launchSchema, readLaunch } from "../plan-builder/business-launch";
import { salesRoute } from "../plan-builder/industry-playbooks";
import { effectiveStructure, readIntake } from "../plan-builder/intake-core";
import { periodMonths } from "../plan-builder/intake-options";
import type { Plan } from "../plan-builder/plan-store";
import type { AgentVault, VaultKey } from "./types";

/*
 * 내 사업 정보 — 대화와 계획서가 이미 모아 둔 값에서 알아서 채운다(손님이 하나하나 넣지 않는다). 실제 AI 를 부르지 않는 순수 함수.
 * 값마다 출처를 붙인다: plan(대화 · 계획서에 그대로 있던 값) · guess(짐작한 값 — 화면에 '짐작' 표시) · typed(손님이 준비 화면에서 고친 값).
 * 짐작 규칙(scripts/agent-auto-fill.test.ts):
 *   상호        대화의 사업 이름, 없으면 계획 제목 — plan
 *   업종 · 파는 것  대화 · 계획서 값 — plan. 업종을 못 찾으면 사업 설명 · 파는 것 · 이름 순으로 찾을 말을 짐작 — guess
 *   사업장 구분   손님이 말하거나 고른 일할 곳(집 / 빌린 곳) — plan. 업종으로 미루어 본 곳 · 모르면 집에서 시작 — guess
 *   개업일      목표 글에 날짜(월 · 일)가 분명히 있으면 그 날짜 — plan. 없으면 신청하는 날(오늘, 한국 시간) — guess
 *   직원 수     운영 범위에 적힌 대로 — '혼자 · 1인'은 0명(혼자), '직원·아르바이트 1~2명'은 1~2명. AI 가 정해 둔 운영 범위면 guess. 적혀 있지 않으면 비운다(0명으로 단정하지 않는다)
 *   과세 유형    예상 연 매출이 기준 금액 이상이면 일반과세, 아니거나 알 수 없으면 간이과세 — 늘 guess
 *   온라인 판매처  온라인으로 팔 때만 이름 = 상호 — guess, 주소는 비워 둔다. 온라인으로 팔지 않으면 두 칸 다 '해당 없음'
 *   사업장 주소   지어내지 않는다 — 계획에 없으면 비워 두고 사이트의 주소 찾기에서 손님이 직접 고른다
 * 개인 식별 정보(이름 · 주민등록번호 · 연락처)는 자리가 없다(types.ts).
 */
export type VaultBasis = Partial<Record<VaultKey, "plan" | "guess" | "typed">>;
export type AutoVault = { vault: AgentVault; basis: VaultBasis; /** 이 사업에는 해당이 없는 칸(온라인으로 팔지 않는 사업의 온라인 판매처) */ notApplicable: VaultKey[] };
type PlanLike = Pick<Plan, "id" | "title" | "answers"> & Partial<Plan>;

/**
 * 간이과세를 고를 수 있는 연 매출 기준(원) — 2024-07 기준, 업종에 따라 간이과세가 안 되는 경우가 있어 홈택스 화면에서 손님이 최종 확인.
 * 이 숫자로 정하는 것은 '짐작' 표시가 붙는 기본값뿐이다.
 */
export const SIMPLIFIED_TAX_ANNUAL_LIMIT = 104_000_000;
export const SOLO_EMPLOYEES = "0명(혼자)";

/** 운영 범위 글에 적힌 직원 수 — 없으면 null. 사람 수는 '직원 · 아르바이트' 바로 뒤의 수만 읽는다('한 달 300명'은 손님 수다) */
export function employeesFrom(text: string): string | null {
  const staff = text.match(/(?:직원|종업원|아르바이트생?|알바생?)\s*(\d+)(?:\s*[~–-]\s*(\d+))?\s*명(?:\s*(이상|이하))?/);
  if (staff) return `${staff[1]}${staff[2] ? `~${staff[2]}` : ""}명${staff[3] ? ` ${staff[3]}` : ""}`;
  return /혼자|1\s*인(?!분)|한\s*명이서/.test(text) ? SOLO_EMPLOYEES : null;
}

/** 오늘 날짜(한국 시간) YYYY-MM-DD — 서버(UTC)와 손님 기기 어디서 불러도 같은 날 */
export function koreaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const validDate = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
};

/** 글에 분명히 적힌 날짜(년 · 월 · 일 또는 월 · 일) — 해가 없으면 오늘부터 다가오는 그 날. '3월에' · '다음 달'처럼 날이 없는 말은 읽지 않는다 */
export function explicitDate(text: string, today: string): string | null {
  const full = text.match(/(20\d{2})\s*(?:년|[-./])\s*(\d{1,2})\s*(?:월|[-./])\s*(\d{1,2})\s*일?/);
  if (full) return validDate(Number(full[1]), Number(full[2]), Number(full[3]));
  const short = text.match(/(?<![\d.])(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (!short) return null;
  const year = Number(today.slice(0, 4));
  const thisYear = validDate(year, Number(short[1]), Number(short[2]));
  return thisYear && thisYear >= today ? thisYear : validDate(year + 1, Number(short[1]), Number(short[2]));
}

/** 계획의 예상 연 매출(원) — 운영 중이면 실적 매출 ÷ 기간 × 12, 아니면 월 판매 목표 × 가격 × 12. 숫자를 못 읽으면 null(지어내지 않는다) */
export function plannedAnnualSales(plan: PlanLike): number | null {
  const coach = readCoach(plan.answers);
  if (!coach) return null;
  const field = (key: string) => coach.fields.find((item) => item.key === key)?.value;
  const intake = readIntake(plan.answers);
  const sales = coachAmount(field("sales"));
  if (sales != null && sales > 0) {
    const period = intake?.answers.period?.value;
    const months = periodMonths(typeof period === "string" ? period : null);
    if (months) return Math.round(sales / months * 12);
  }
  const price = coachAmount(field("price")), volume = field("volume") ?? "";
  if (price != null && price > 0 && /^[\d,]+$/.test(volume)) return price * Number(volume.replace(/,/g, "")) * 12;
  return null;
}

/**
 * 온라인으로 파는 사업인가 — 전달 방식이 온라인 · 배송이거나 판매 채널에 스토어 · 쇼핑몰 말이 있을 때.
 * 온라인으로 해 주는 용역(상담 · 대행 · 운송)은 판매처(쇼핑몰)가 없으므로 전달 방식만으로는 온라인 판매로 보지 않는다.
 */
export function sellsOnline(plan: PlanLike): boolean {
  const coach = readCoach(plan.answers), intake = readIntake(plan.answers);
  const structure = intake ? effectiveStructure(intake).values : null;
  if (structure && structure.offering !== "service" && (structure.delivery === "online" || structure.delivery === "delivery")) return true;
  return salesRoute({ channel: coach?.fields.find((item) => item.key === "channel")?.value, description: null }) === "online-store";
}

export function autoVault(plan: PlanLike, today: string): AutoVault {
  const coach = readCoach(plan.answers);
  const field = (key: string) => coach?.fields.find((item) => item.key === key)?.value?.trim() ?? "";
  const vault: AgentVault = {}, basis: VaultBasis = {}, notApplicable: VaultKey[] = [];
  const put = <K extends VaultKey>(key: K, value: AgentVault[K], from: "plan" | "guess") => { vault[key] = value; basis[key] = from; };

  const bizName = (coach?.business.name || plan.title || "").trim();
  if (bizName) { put("bizName", bizName, "plan"); put("brandName", bizName, "plan"); }
  const items = field("offer");
  if (items) put("items", items, "plan");
  const industry = documentIndustryLabel(plan).trim();
  if (industry) put("industry", industry, "plan");
  else { const hint = (coach?.business.description?.trim() || items || bizName).slice(0, 60); if (hint) put("industry", hint, "guess"); }

  // 일할 곳: 집 · 온라인(remote) → 집, 공유 사무실 · 가게 → 빌린 곳. 모르면 집에서 시작으로 짐작.
  // 손님이 말했거나(처음 적은 말의 '상가 1층') 시작 준비에서 고른 값이면 plan, 업종으로 미루어 본 값이면 guess
  const workplace = readLaunch(plan as Plan).workplace;
  const told = launchSchema.safeParse(plan.answers[LAUNCH_KEY]).success || Boolean(readIntake(plan.answers)?.workplace);
  if (workplace === "remote") put("premises", "home", told ? "plan" : "guess");
  else if (workplace === "shared" || workplace === "shop") put("premises", "rent", told ? "plan" : "guess");
  else put("premises", "home", "guess");

  const planned = explicitDate(field("goal"), today);
  if (planned) put("openDate", planned, "plan"); else put("openDate", today, "guess");

  const employees = employeesFrom(field("capacity"));
  if (employees) put("employees", employees, coach?.fields.find((item) => item.key === "capacity")?.basis === "proposal" ? "guess" : "plan");

  const annual = plannedAnnualSales(plan);
  put("taxType", annual != null && annual >= SIMPLIFIED_TAX_ANNUAL_LIMIT ? "일반과세" : "간이과세", "guess");

  if (sellsOnline(plan)) { if (bizName) put("mallName", bizName, "guess"); }
  else notApplicable.push("mallName", "mallUrl");
  // 사업장 주소(address)는 지어내지 않는다 — 손님이 고친 값(typed)이 있을 때만 들어온다
  return { vault, basis, notApplicable };
}

/** 손님이 실행 화면에서 직접 넣은 값이 대화에서 뽑은 값보다 먼저다. 빈 글은 덮지 않는다 */
export function mergeVault(base: AgentVault, typed: AgentVault): AgentVault {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(typed)) if (typeof value === "string" && value.trim()) out[key] = value.trim();
  return out as AgentVault;
}

/** 알아서 채운 값 위에 손님이 고친 값 — 고친 칸은 출처가 typed 가 되고 '해당 없음'에서 빠진다 */
export function withTyped(auto: AutoVault, typed: AgentVault): AutoVault {
  const vault = mergeVault(auto.vault, typed);
  const changed = (Object.keys(typed) as VaultKey[]).filter((key) => typeof typed[key] === "string" && String(typed[key]).trim());
  return { vault, basis: { ...auto.basis, ...Object.fromEntries(changed.map((key) => [key, "typed" as const])) }, notApplicable: auto.notApplicable.filter((key) => !changed.includes(key)) };
}

/** 손님이 고치는 칸의 모양 — 화면이 이 표대로 입력칸을 그린다 */
export const VAULT_INPUT: Record<VaultKey, { kind: "text" | "date" | "choice"; placeholder?: string; choices?: Array<{ value: string; label: string }> }> = {
  bizName: { kind: "text", placeholder: "예: 달빛 반찬" },
  industry: { kind: "text", placeholder: "예: 반찬 제조 · 온라인 판매" },
  items: { kind: "text", placeholder: "예: 수제 반찬 세트" },
  address: { kind: "text", placeholder: "예: 서울 마포구 ○○로 12, 3층" },
  premises: { kind: "choice", choices: [{ value: "home", label: "집에서 시작" }, { value: "rent", label: "임차 사업장" }, { value: "own", label: "내 건물" }] },
  openDate: { kind: "date" },
  taxType: { kind: "choice", choices: [{ value: "간이과세", label: "간이과세" }, { value: "일반과세", label: "일반과세" }, { value: "면세", label: "면세" }] },
  employees: { kind: "text", placeholder: "예: 0명(혼자)" },
  mallName: { kind: "text", placeholder: "예: 달빛 반찬 스마트스토어" },
  mallUrl: { kind: "text", placeholder: "예: https://smartstore.naver.com/..." },
  brandName: { kind: "text", placeholder: "예: 달빛 반찬" },
};
