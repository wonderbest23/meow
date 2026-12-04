/*
 * 자율 채팅(/plan/talk) 설정 — 환경값 이름과 기본값을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_ENABLED            "1" 일 때만 열린다(없으면 화면 · API 모두 닫힘). 지금 운영에는 없다
 *   TALK_MODEL              대화 모델(기본 claude-sonnet-5-5)
 *   TALK_MAX_STEPS          손님 말 한 번에 AI 를 부르는 최대 걸음(기본 6, 1~12)
 *   TALK_MAX_OUTPUT_TOKENS  걸음 하나의 최대 출력 토큰(기본 1500, 200~8000)
 *   TALK_DAILY_TURN_LIMIT   운영자 계정 하나가 하루에 보낼 수 있는 말 수(기본 200, 0 이면 아무도 못 보낸다)
 *   TALK_OPEN_TO_ALL        "1" 이면 운영자가 아닌 로그인 손님에게도 대화를 연다(기본 꺼짐 — 비용 · 약관 결정 뒤에 켠다).
 *                           켜도 서버 브라우저 대행(start_work · /api/agent/*)과 서류 준비는 여전히 운영자만(lib/agent/remote/service.ts 의 문)
 *   TALK_CUSTOMER_DAILY_TURNS  운영자가 아닌 손님 계정 하나의 하루 말 수(기본 30, 0 이면 손님은 못 보낸다). 운영자는 TALK_DAILY_TURN_LIMIT 그대로
 * 규칙 시험: scripts/talk-engine.test.ts · scripts/talk-entry.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_ENABLED_ENV = "TALK_ENABLED";
export const TALK_MODEL_ENV = "TALK_MODEL";
export const TALK_MAX_STEPS_ENV = "TALK_MAX_STEPS";
export const TALK_MAX_OUTPUT_TOKENS_ENV = "TALK_MAX_OUTPUT_TOKENS";
export const TALK_DAILY_TURN_LIMIT_ENV = "TALK_DAILY_TURN_LIMIT";
export const TALK_OPEN_TO_ALL_ENV = "TALK_OPEN_TO_ALL";
export const TALK_CUSTOMER_DAILY_TURNS_ENV = "TALK_CUSTOMER_DAILY_TURNS";

export const TALK_DEFAULT_MODEL = "claude-sonnet-5-5";
export const TALK_DEFAULTS = { maxSteps: 6, maxOutputTokens: 1500, dailyTurns: 200, customerDailyTurns: 30 } as const;
/** 사용량 기록(llm_usage.kind)의 이름 — 관리자 화면 'API 사용량'에 '자율 채팅'으로 보인다 */
export const TALK_USAGE_KIND = "talk";
/** 한 번에 받는 손님 말 길이 · 함께 보내는 지난 대화 수 · 지난 말 하나의 길이 */
export const TALK_LIMITS = { message: 2000, historyTurns: 30, historyText: 3000 } as const;

const whole = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,6}$/.test(text)) return fallback;
  return Math.min(Math.max(Number(text), min), max);
};

export const talkEnabled = (env: Env = process.env) => env[TALK_ENABLED_ENV]?.trim() === "1";
export const talkModel = (env: Env = process.env) => env[TALK_MODEL_ENV]?.trim() || TALK_DEFAULT_MODEL;
export const talkMaxSteps = (env: Env = process.env) => whole(env[TALK_MAX_STEPS_ENV], TALK_DEFAULTS.maxSteps, 1, 12);
export const talkMaxOutputTokens = (env: Env = process.env) => whole(env[TALK_MAX_OUTPUT_TOKENS_ENV], TALK_DEFAULTS.maxOutputTokens, 200, 8000);
export const talkDailyTurnLimit = (env: Env = process.env) => whole(env[TALK_DAILY_TURN_LIMIT_ENV], TALK_DEFAULTS.dailyTurns, 0, 5000);
export const talkOpenToAll = (env: Env = process.env) => env[TALK_OPEN_TO_ALL_ENV]?.trim() === "1";
export const talkCustomerDailyTurnLimit = (env: Env = process.env) => whole(env[TALK_CUSTOMER_DAILY_TURNS_ENV], TALK_DEFAULTS.customerDailyTurns, 0, 5000);
/** 이 계정의 하루 말 수 — 운영자는 TALK_DAILY_TURN_LIMIT, 손님은 TALK_CUSTOMER_DAILY_TURNS */
export const talkTurnLimitFor = (operator: boolean, env: Env = process.env) => (operator ? talkDailyTurnLimit(env) : talkCustomerDailyTurnLimit(env));

/** 거절을 서버 쪽에서 다른 모델로 이어 받는 기능(beta)을 받는 모델 — 이름 앞부분으로 견준다. 표에 없는 모델에는 보내지 않는다 */
const FALLBACK_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"];
export const talkModelTakesFallbacks = (model: string) => FALLBACK_MODELS.some((prefix) => model === prefix || model.startsWith(`${prefix}-`));
