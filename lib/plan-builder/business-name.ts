/*
 * 사업 이름을 화면에 보일 때의 규칙(대표 결정 r41).
 *
 * 이름이 비면 화면마다 저장소 기본값 '새 플랜'이나 '이름 없는 사업'이 섞여 보였다 — 모든 화면에서 '이름 없는 사업'으로 부른다.
 * 저장된 값은 바꾸지 않는다(저장소는 이름이 비면 '새 플랜'을 적어 두므로, 그 값도 이름이 빈 것으로 본다). 표시만 바꾼다.
 */
import { readCoach } from "./coach";

export const UNNAMED_BUSINESS = "이름 없는 사업";

/* 저장소가 이름이 빌 때 적어 두는 기본값 — 사용자가 정한 이름이 아니다 */
const STORE_DEFAULT_TITLES = new Set(["새 플랜"]);

export function isUnnamedBusiness(title: string | null | undefined): boolean {
  const text = (title ?? "").trim();
  return !text || STORE_DEFAULT_TITLES.has(text);
}

/**
 * 화면에 보일 사업 이름 — 비었거나 저장소 기본값이면 '이름 없는 사업'.
 * 운영 중(operating)인 사업의 대화 임시 이름은 '내 사업 개선' — 머리줄과 목록이 같은 규칙(대표 결정 r41-2).
 */
export function businessDisplayName(title: string | null | undefined, options: { operating?: boolean } = {}): string {
  if (isUnnamedBusiness(title)) return UNNAMED_BUSINESS;
  return draftBusinessTitle((title ?? "").trim(), !!options.operating);
}

/** 목록(왼쪽 목록·내 사업·내 계정·고객센터)에 보일 사업 이름 — '이미 사업 중이에요'로 시작한 사업인지는 저장된 대화(coach)로 본다 */
export function planDisplayName(plan: { title: string | null | undefined; answers?: Record<string, Record<string, unknown>> | null }): string {
  return businessDisplayName(plan.title, { operating: readCoach(plan.answers ?? {})?.stage === "operating" });
}

/*
 * 대화 시작 때 붙는 임시 이름 — '이미 사업 중이에요'(운영 중)로 시작한 대화는 머리줄에 '새 사업 구상' 대신 '내 사업 개선'(대표 결정 r41).
 * 저장된 이름은 그대로 두고 머리줄 표시만 바꾼다.
 */
export const OPERATING_DRAFT_TITLE = "내 사업 개선";
const DRAFT_TITLES = new Set(["새 사업 구상", "새 사업"]);

export function draftBusinessTitle(title: string, operating: boolean): string {
  return operating && DRAFT_TITLES.has(title.trim()) ? OPERATING_DRAFT_TITLE : title;
}

/*
 * 머리줄 '이름 바꾸기'는 사업 제목(plan.title)만 바꾼다 — 대화 저장(intake)이 매번 제목을 대화 속 이름으로 덮어써서,
 * 앞 답을 고치거나 사업 방향을 다시 정리하면 직접 정한 이름('멍멍간식')이 AI가 지은 이름으로 돌아갔다(점검 2026-11-16).
 * 제목이 대화 속 이름과 다르고 임시 이름이 아니면 사용자가 정한 이름으로 보고 대화에도 확정 이름으로 넣는다.
 */
const PLACEHOLDER_TITLES = new Set(["새 사업", "새 사업 구상", "새 사업 진단", "새 플랜", UNNAMED_BUSINESS, OPERATING_DRAFT_TITLE]);
const oneLine = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
/** 제목이 대화 속 이름과 다른, 사용자가 직접 정한 이름인지(아직 대화에 넣기 전 포함) */
function renamedTitle(plan: { title: string | null | undefined }, coach: { business: { name: string } }): string | null {
  const title = oneLine(plan.title);
  return !title || PLACEHOLDER_TITLES.has(title) || title === oneLine(coach.business.name) ? null : title;
}
export function adoptRenamedTitle(plan: { title: string | null | undefined }, coach: { business: { name: string; nameConfirmed?: boolean } }): boolean {
  const title = renamedTitle(plan, coach);
  if (!title) return false;
  coach.business.name = title; coach.business.nameConfirmed = true;
  return true;
}

/*
 * 사장님이 사업 이름을 직접 정했는지 — 확정 이름이거나, 이 기기에서 방금 바꿔 아직 대화(서버)에 들어가기 전이거나.
 * 직접 정한 이름은 띄어 쓴 긴 이름이라도 '설명 문장처럼 길어요'라고 다시 묻지 않는다(손님 여정 2026-11-30 장면 50: '단지 앞 수제 도시락').
 */
export function ownerChoseName(plan: { title: string | null | undefined }, coach: { business: { name: string; nameConfirmed?: boolean } }): boolean {
  return !!coach.business.nameConfirmed || !!renamedTitle(plan, coach);
}
