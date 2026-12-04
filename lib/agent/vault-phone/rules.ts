/*
 * 휴대폰 금고 열쇠 — 순수 규칙(2026-12-06). 시험: scripts/phone-vault.test.ts
 * 근거: 참고 앱 금고(명세 03 3-1 · 3-4, 규칙 R7 · R9 · R11 · R12 · R18) — 우리 말로 옮김.
 *   허락 기간: 손님이 고른 정수 1~30일, 그 밖의 값은 30, 기본 30. 갱신 간격 = min(24시간, 기간/2)
 *   만료 시각: 작업 서버가 내준 도전값의 시각 + 기간(휴대폰 시계를 쓰지 않는다)
 *   끄기 · 켜기: 마지막 조작이 이긴다 — 끈 뒤에 받은 도전값으로 만든 허락만 산다
 *   열쇠 상태: absent · waiting · present · mismatch · account_mismatch / 만들기는 absent 에서만, 다시 만들기는 waiting · mismatch 에서만
 *   화면 상태: active(모든 작업 서버가 가짐) · partial · none · off
 */
export const DEFAULT_GRANT_DAYS = 30;
export const DAY_MS = 86_400_000, HOUR_MS = 3_600_000;

/** 1~30 정수만, 그 밖의 값(0 · 31 · "7.5" · 글자)은 30 */
export function grantDays(raw: unknown): number {
  const value = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 30 ? value : DEFAULT_GRANT_DAYS;
}
/** 갱신 간격 — 1일이면 12시간, 2일 이상이면 24시간 */
export function renewIntervalMs(days: number): number { return Math.min(24 * HOUR_MS, (grantDays(days) * DAY_MS) / 2); }
/** 만료 시각 — 도전값 시각(작업 서버 시계) + 기간 */
export function grantNotAfter(challengeIssuedAtMs: number, days: number): number { return challengeIssuedAtMs + grantDays(days) * DAY_MS; }

export type KeyState = "absent" | "waiting" | "present" | "mismatch" | "account_mismatch";
/** 열쇠 상태 — accountKeyId: 계정에 등록된 key_id · deviceKeyId: 이 휴대폰 키체인의 key_id · deviceUser: 키체인 열쇠가 묶인 계정 */
export function keyState(input: { accountKeyId: string | null; deviceKeyId: string | null; deviceUser: string | null; signedInUser: string }): KeyState {
  if (input.deviceKeyId && input.deviceUser && input.deviceUser !== input.signedInUser) return "account_mismatch";
  if (!input.accountKeyId) return input.deviceKeyId ? "mismatch" : "absent";
  if (!input.deviceKeyId) return "waiting";
  return input.deviceKeyId === input.accountKeyId ? "present" : "mismatch";
}
export const canCreateKey = (state: KeyState) => state === "absent";
export const canResetKey = (state: KeyState) => state === "waiting" || state === "mismatch";

export type DelegationState = "active" | "partial" | "none" | "off";
/** 화면 상태 — off 가 먼저, 그다음 살아 있는 허락을 가진 작업 서버 수 */
export function delegationState(input: { off: boolean; nodes: number; granted: number }): DelegationState {
  if (input.off) return "off";
  if (input.granted <= 0) return "none";
  return input.granted >= input.nodes ? "active" : "partial";
}

/** 마지막 조작이 이긴다 — 끈 시각 이후에 내준 도전값으로 만든 허락만 받는다(같은 시계 = 작업 서버 시계) */
export function grantAfterLastOff(challengeIssuedAtMs: number, offAtMs: number | null): boolean {
  return offAtMs === null || challengeIssuedAtMs > offAtMs;
}
