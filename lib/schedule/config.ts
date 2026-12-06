/*
 * 예약 작업 · 먼저 하는 제안 설정 — 환경값 이름과 기본값을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_SCHEDULE_ENABLED       "1" 일 때만 예약이 열린다(대화 도구 · 확정 · 목록 · 5분 실행). 없으면 5분 실행 길도 아무것도 하지 않는다(DB 를 읽지도 않는다)
 *   TALK_SUGGEST_ENABLED        "1" 일 때만 먼저 하는 제안(offers)을 만든다 · 보인다
 *   PLAYBOOK_DAILY_RUN_LIMIT    계정 하나의 하루(한국 날짜) 실행 수(기본 20 — 설계 13 의 4-5 · E16). 넘으면 멈추고 알린다
 *   PLAYBOOK_RUN_COST_CAP_WON   실행 한 번의 AI 비용 상한(원, 기본 500 — 설계 13 의 4-5). 넘으면 다음 걸음을 부르지 않고 멈춘다
 *   TALK_SUGGEST_DAILY_LIMIT    계정 하나가 하루에 받는 제안 수(기본 3)
 *   TALK_SCHEDULE_OPEN_TO_ALL   정확히 "1" 이면 예약을 로그인한 손님에게도 연다(2026-12-06 사장님 "그냥 다 열어"). 꺼지면 운영자만(지금과 같음).
 *                               손님 예약도 하루 실행 수 · 한 번 비용 상한은 그대로. 서버 브라우저가 필요한 걸음은 따로 둔 문(AGENT_SCHEDULE_OPEN_TO_ALL)이 정한다.
 * 먼저 하는 제안(TALK_SUGGEST_ENABLED)과 넘겨받기는 여는 스위치와 상관없이 운영자만. 판단은 scheduleFor 한 곳.
 */
type Env = Record<string, string | undefined>;

export const TALK_SCHEDULE_ENABLED_ENV = "TALK_SCHEDULE_ENABLED";
export const TALK_SCHEDULE_OPEN_TO_ALL_ENV = "TALK_SCHEDULE_OPEN_TO_ALL";
export const TALK_SUGGEST_ENABLED_ENV = "TALK_SUGGEST_ENABLED";
export const PLAYBOOK_DAILY_RUN_LIMIT_ENV = "PLAYBOOK_DAILY_RUN_LIMIT";
export const PLAYBOOK_RUN_COST_CAP_ENV = "PLAYBOOK_RUN_COST_CAP_WON";
export const TALK_SUGGEST_DAILY_LIMIT_ENV = "TALK_SUGGEST_DAILY_LIMIT";

export const SCHEDULE_DEFAULTS = { dailyRuns: 20, costCapWon: 500, suggestDaily: 3 } as const;
/** 5분 실행 한 번에 집는 예약 수 · 집은 표시가 사는 시간(실행이 그보다 길면 다음 실행이 '겹침'으로 본다) · 승인 · 사람 대기 상한 */
export const SCHEDULE_LIMITS = { perSweep: 5, leaseMs: 10 * 60_000, waitMs: 24 * 60 * 60_000, perOwner: 30 } as const;

const whole = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,6}$/.test(text)) return fallback;
  return Math.min(Math.max(Number(text), min), max);
};

export const scheduleEnabled = (env: Env = process.env) => env[TALK_SCHEDULE_ENABLED_ENV]?.trim() === "1";
export const scheduleOpenToAll = (env: Env = process.env) => env[TALK_SCHEDULE_OPEN_TO_ALL_ENV] === "1";
/** 이 계정에게 예약이 열렸나 — 예약 스위치가 켜지고, 운영자이거나 손님에게 여는 스위치가 켜졌을 때 */
export const scheduleFor = (operator: boolean, env: Env = process.env) => scheduleEnabled(env) && (operator || scheduleOpenToAll(env));
export const suggestEnabled = (env: Env = process.env) => env[TALK_SUGGEST_ENABLED_ENV]?.trim() === "1";
export const playbookDailyRunLimit = (env: Env = process.env) => whole(env[PLAYBOOK_DAILY_RUN_LIMIT_ENV], SCHEDULE_DEFAULTS.dailyRuns, 0, 500);
export const playbookRunCostCapWon = (env: Env = process.env) => whole(env[PLAYBOOK_RUN_COST_CAP_ENV], SCHEDULE_DEFAULTS.costCapWon, 0, 100_000);
export const suggestDailyLimit = (env: Env = process.env) => whole(env[TALK_SUGGEST_DAILY_LIMIT_ENV], SCHEDULE_DEFAULTS.suggestDaily, 0, 10);
