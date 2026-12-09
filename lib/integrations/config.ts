/*
 * 바깥 연동 설정 — 환경값 이름과 기본값을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   INTEGRATIONS_CONNECT_ENABLED  "1" 이면 연결 화면에서 업체 열쇠를 넣고 확인 · 끊기(로그인한 모든 계정). 열쇠 봉인은 앱 연결과 같은 CONNECT_VAULT_KEY
 *   INTEGRATIONS_SEND_ENABLED     "1" 이면 대화에서 문자 · 알림톡 보내기 · 서명 요청(승인 카드 뒤). 꺼져 있으면 도구가 AI 에게 가지 않고 보내는 길은 404
 *   INTEGRATIONS_DAILY_TEXTS      계정 하나가 하루에 보낼 수 있는 문자 · 알림톡 건수(받는 사람 수로 센다, 기본 50, 0~500)
 *   INTEGRATIONS_DAILY_SIGNS      하루 서명 요청 수(기본 10, 0~100)
 *   INTEGRATIONS_TICKET_SECRET    보내기 표 서명 열쇠(워커 비밀값). 없으면 AUTH_PROJECT_SECRET 에 용도 이름을 붙여 쓴다. 둘 다 없으면 보내기는 꺼짐
 * 하루 한도를 계정 한도 표(lib/account-limits.ts)에 넣지 않은 까닭: 그 표는 대화 · 맡긴 일 두 줄로 시험이 못 박혀 있다 — 전화(lib/phone/config.ts)와 같은 꼴로 여기 둔다.
 * 규칙 시험: scripts/integrations-connect.test.ts · scripts/integrations-send.test.ts
 */
type Env = Record<string, string | undefined>;

export const INTEGRATIONS_CONNECT_ENV = "INTEGRATIONS_CONNECT_ENABLED";
export const INTEGRATIONS_SEND_ENV = "INTEGRATIONS_SEND_ENABLED";
export const INTEGRATIONS_DAILY_TEXTS_ENV = "INTEGRATIONS_DAILY_TEXTS";
export const INTEGRATIONS_DAILY_SIGNS_ENV = "INTEGRATIONS_DAILY_SIGNS";
export const INTEGRATIONS_TICKET_SECRET_ENV = "INTEGRATIONS_TICKET_SECRET";
/** 한 번에 받는 사람 상한 */
export const TEXT_MAX_RECIPIENTS = 20;
/** 보내기 표의 기한 — 카드를 낸 뒤 30분 */
export const TICKET_TTL_MS = 30 * 60_000;

const envOf = (env?: Env | null): Env => env ?? process.env;
const whole = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,5}$/.test(text)) return fallback;
  return Math.min(Math.max(Number(text), min), max);
};

export const integrationsConnectEnabled = (env?: Env | null) => envOf(env)[INTEGRATIONS_CONNECT_ENV]?.trim() === "1";
/** 보내기는 연결 스위치도 켜져 있어야 한다(열쇠를 넣을 수 없으면 보낼 것도 없다) */
export const integrationsSendEnabled = (env?: Env | null) => integrationsConnectEnabled(env) && envOf(env)[INTEGRATIONS_SEND_ENV]?.trim() === "1";
export const dailyTexts = (env?: Env | null) => whole(envOf(env)[INTEGRATIONS_DAILY_TEXTS_ENV], 50, 0, 500);
export const dailySigns = (env?: Env | null) => whole(envOf(env)[INTEGRATIONS_DAILY_SIGNS_ENV], 10, 0, 100);

/** 보내기 표 서명 열쇠 — 용도 이름을 붙여 전화 표 · 다른 서명과 섞이지 않게. 없으면 빈 글 */
export function ticketSigningKey(env?: Env | null): string {
  const own = envOf(env)[INTEGRATIONS_TICKET_SECRET_ENV]?.trim();
  if (own) return own;
  const shared = envOf(env).AUTH_PROJECT_SECRET?.trim();
  return shared ? `integrations:v1:${shared}` : "";
}
