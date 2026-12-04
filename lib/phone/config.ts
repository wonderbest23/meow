/*
 * 전화 대행 설정 — 환경값 이름과 기본값을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_PHONE_ENABLED       "1" 일 때만 AI 가 '전화 걸기'를 쓸 수 있다(기본 꺼짐). 켜도 운영자에게만 — 손님에게 여는 것은 약관(통화 녹취 · 고지) 검토 뒤
 *   TALK_PHONE_DAILY_CALLS   계정 하나가 하루에 걸 수 있는 전화 수(기본 5, 0~50)
 *   TALK_PHONE_MAX_SECONDS   전화 한 통의 최대 길이(기본 300초, 60~900) — 넘으면 서버가 끊는다
 *   TALK_CALL_SECRET         통화표 서명 열쇠(워커 비밀값). 없으면 AUTH_PROJECT_SECRET 를 용도 이름을 붙여 쓴다. 둘 다 없으면 전화는 꺼짐
 * 규칙 시험: scripts/talk-voice-phone.test.ts P10 · P11
 */
type Env = Record<string, string | undefined>;

export const TALK_PHONE_ENABLED_ENV = "TALK_PHONE_ENABLED";
export const TALK_PHONE_DAILY_CALLS_ENV = "TALK_PHONE_DAILY_CALLS";
export const TALK_PHONE_MAX_SECONDS_ENV = "TALK_PHONE_MAX_SECONDS";
export const TALK_CALL_SECRET_ENV = "TALK_CALL_SECRET";

const whole = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,5}$/.test(text)) return fallback;
  return Math.min(Math.max(Number(text), min), max);
};
export const phoneDailyCalls = (env: Env = process.env) => whole(env[TALK_PHONE_DAILY_CALLS_ENV], 5, 0, 50);
export const phoneMaxSeconds = (env: Env = process.env) => whole(env[TALK_PHONE_MAX_SECONDS_ENV], 300, 60, 900);

/** 통화표 서명 열쇠 — 용도 이름을 붙여 다른 서명과 섞이지 않게. 없으면 빈 글 */
export function callSigningKey(env: Env = process.env): string {
  const own = env[TALK_CALL_SECRET_ENV]?.trim();
  if (own) return own;
  const shared = env.AUTH_PROJECT_SECRET?.trim();
  return shared ? `talk-call:v1:${shared}` : "";
}

/** 이 계정의 대화에서 AI 가 '전화 걸기'를 쓸 수 있는가 — 운영자 + 스위치(또는 합성 미리보기의 시험 표시). needKey 면 서명 열쇠도 있어야 한다 */
export function phoneFeature(input: { operator: boolean; env?: Env | null; preview?: boolean; needKey?: boolean }): boolean {
  if (!input.operator) return false;
  const env = input.env ?? {};
  if (input.preview !== true && env[TALK_PHONE_ENABLED_ENV]?.trim() !== "1") return false;
  return !input.needKey || Boolean(callSigningKey(env));
}
