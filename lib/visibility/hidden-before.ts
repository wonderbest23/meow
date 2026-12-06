/*
 * 기준 시각 이전 것 숨기기 — 읽을 때만 뺀다(지우지 않는다 · 운영 DB 변경 없음). 2026-12-06 사장님: 오픈 전 옛 대화 · 옛 사업을 화면에서 치운다.
 *   켜기     HIDE_BEFORE="2026-12-06T13:00:00+09:00"(wrangler.jsonc vars — 비밀값 아님). 비어 있거나 날짜가 아니면 아무 일도 안 한다(지금과 같다).
 *   대상     모든 계정. 사업 = 만든 시각(createdAt) · 대화 말 = 말한 시각(at) · 기억 · 결과물 = 만든 시각.
 *   관문     서버: 사업 읽기 한 곳(lib/plan-builder/plan-server-store.ts loadPlanState) · 대화 기록 읽기 한 곳(lib/talk/history.ts TalkHistory).
 *            기기: 사업 저장본(lib/plan-builder/plan-store.ts) · 대화 저장본(lib/talk/storage.ts)이 서버가 알려 준 같은 기준으로 거른다.
 *   안 지움  숨긴 사업은 저장 길에서 덮이거나 되살아나지 않고(조용히 뺀다), '새 대화' · 대화 지우기도 기준 뒤 말만 지운다.
 *   안 건드림 결제 · 환불 기록 · 주문 내역 · 옛 사업의 공개 홈페이지.
 *   되돌리기 HIDE_BEFORE 를 지우고 배포 — 원본이 그대로라 다음 열기 때 다시 보인다.
 * 규칙 시험: scripts/hidden-before.test.ts
 */
export const HIDE_BEFORE_ENV = "HIDE_BEFORE";
/** 기기에 남기는 기준 시각(서버가 /api/plan/state · /api/talk/history 응답의 hiddenBefore 로 알려 준다) */
export const HIDDEN_BEFORE_DEVICE_KEY = "oneulstart.hidden-before";

function parseCut(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const at = Date.parse(raw.trim());
  return Number.isFinite(at) ? new Date(at) : null;
}

/** 서버 — 환경값에서 기준 시각. 없으면 null(숨기지 않는다) */
export function hiddenBefore(env: Record<string, string | undefined> = process.env): Date | null {
  return parseCut(env[HIDE_BEFORE_ENV]);
}

/** 이 시각의 것이 보이는가 — 기준이 없거나 시각을 읽지 못하면 보인다(모르는 것은 숨기지 않는다) */
export function visibleAt(at: string | number | null | undefined, cut: Date | null): boolean {
  if (!cut) return true;
  const time = typeof at === "number" ? at : typeof at === "string" ? Date.parse(at) : NaN;
  return !Number.isFinite(time) || time >= cut.getTime();
}

type PlanLike = { id: string; createdAt: string };
type StateLike<P extends PlanLike, B> = { business: B; plans: P[]; activePlanId: string | null };

/**
 * 사업 상태에서 기준 전에 만든 사업을 뺀다. 고른 사업이 빠지면 남은 첫 사업으로.
 * 사업 정보 칸(business — 날짜 없는 한 벌)은 숨긴 사업이 있고 보이는 사업이 0개일 때만 빈 칸으로(새 손님의 작성 중 정보는 그대로).
 */
export function visiblePlanState<P extends PlanLike, B, S extends StateLike<P, B>>(state: S, cut: Date | null, emptyBusiness: B): S {
  if (!cut) return state;
  const plans = state.plans.filter((plan) => visibleAt(plan.createdAt, cut));
  if (plans.length === state.plans.length) return state;
  const activePlanId = state.activePlanId && plans.some((plan) => plan.id === state.activePlanId) ? state.activePlanId : plans[0]?.id ?? null;
  return { ...state, plans, activePlanId, business: plans.length ? state.business : { ...emptyBusiness } };
}

/* ───────── 기기 — 서버가 알려 준 기준을 기억한다(값이 없다는 답이면 지운다 = 되돌림) ───────── */
export function rememberHiddenBefore(value: unknown) {
  if (typeof window === "undefined") return;
  try {
    const cut = parseCut(value);
    if (cut) window.localStorage.setItem(HIDDEN_BEFORE_DEVICE_KEY, cut.toISOString());
    else window.localStorage.removeItem(HIDDEN_BEFORE_DEVICE_KEY);
  } catch { /* 저장소가 막혀 있으면 서버 거르기만 */ }
}
export function deviceHiddenBefore(): Date | null {
  if (typeof window === "undefined") return null;
  try { return parseCut(window.localStorage.getItem(HIDDEN_BEFORE_DEVICE_KEY)); } catch { return null; }
}
/** 숨기기 전 기기 사본을 한 번 남긴다(격리 장치의 quarantine-backup 과 같은 방식) — 이미 있으면 그대로 */
export function backupBeforeHiding(key: string, raw: string | null) {
  if (typeof window === "undefined" || !raw) return;
  try { if (!window.localStorage.getItem(`${key}:hidden-backup`)) window.localStorage.setItem(`${key}:hidden-backup`, raw); } catch { /* 무해 */ }
}
