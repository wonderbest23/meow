/*
 * 신청(사무실 계약 · 세무사 상담) — 설정 한 곳. 아무것도 가져오지 않는다(화면 · 서버 · 시험에서 그대로 돈다).
 *   APPLY_REQUEST_ENABLED  "1" 이면 대화 도구 apply_request · 신청 카드 · /api/apply · 관리자 신청 목록이 열린다.
 *                          꺼져 있으면 아무것도 달라지지 않는다 — 도구 목록 · 지침 · 화면 · 라우트(404) · 상태 점검이 지금과 같다
 *   APPLY_REQUEST_DAILY    계정 하나가 하루(한국 날짜)에 낼 수 있는 신청 수(기본 5, 0~50)
 * 규칙 시험: scripts/apply-request.test.ts
 */
type Env = Record<string, string | undefined>;

export const APPLY_ENV = "APPLY_REQUEST_ENABLED";
export const APPLY_DAILY_ENV = "APPLY_REQUEST_DAILY";
export const APPLY_DAILY_DEFAULT = 5;
/** 손님에게 약속하는 연락 시간(영업일) — 화면 글 apply.done.line 과 같은 숫자 */
export const APPLY_CONTACT_DAYS = 2;

const envOf = (env?: Env | null): Env => env ?? process.env;
export const applyRequestEnabled = (env?: Env | null) => envOf(env)[APPLY_ENV]?.trim() === "1";
export function applyDaily(env?: Env | null): number {
  const text = envOf(env)[APPLY_DAILY_ENV]?.trim();
  if (!text || !/^\d{1,3}$/.test(text)) return APPLY_DAILY_DEFAULT;
  return Math.min(Math.max(Number(text), 0), 50);
}
