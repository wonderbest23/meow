/*
 * 기다렸다 깨어나 잇기 — 문 이름과 숫자를 한 곳에(lib/rules/wait-wake.json 은 갈래 · 글, 숫자는 여기). 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_WAIT_ENABLED     "1" 일 때만 열린다(대화 도구 · 5분 실행). 없으면 5분 실행 길도 저장소를 부르지 않고, 대화의 도구 · 지침 · 상태가 지금 그대로다.
 *                         켜면 대화 문(lib/talk/gate.ts)을 지난 로그인한 모든 계정에 열린다 — 이 문은 계정을 가르지 않는다.
 *   WAIT_CHECK_EVERY_MIN  화면을 다시 읽는 가장 짧은 간격(분, 기본 10 · 5~1440). 5분 실행보다 촘촘할 수 없다
 *   WAIT_MAX_CHECKS       기다림 한 건의 확인 횟수 상한(기본 144 · 1~1000) — 다 쓰면 '확인 횟수 다 씀'으로 끝
 *   WAIT_MAX_ACTIVE       손님 한 명이 동시에 열어 둘 수 있는 기다림 수(기본 3 · 0~20, 0 = 만들기 막기)
 *   WAIT_MAX_DAYS         기한 상한(일, 기본 14 · 1~60) · WAIT_DEFAULT_DAYS 기한을 말하지 않았을 때(기본 7)
 *   WAIT_TIME_GRACE_MIN   정한 시각을 이만큼 넘기면 '놓침'(기한 지남)으로 끝(분, 기본 30 · 5~240)
 * 하루 한도: 기다림을 만들면 맡긴 일 하루 시작 장부에 한 번 센다(같은 장부 · 같은 상한 — lib/agent/remote/service.ts countAgentDailyStart).
 *   확인은 AI 를 부르지 않는다(화면 읽기 + 코드 견줌). 깨어나 잇는 일은 맡긴 일 시작 길이 따로 센다. 대화 차례는 대화 하루 한도가 센다.
 * 참고 앱이 몇 분마다 보는지는 모른다(저장소 밖 지식 폴더 03 행동 표 마 ④ '모름') — 아래 기본값은 우리가 정한 값이다.
 */
type Env = Record<string, string | undefined>;

export const TALK_WAIT_ENABLED_ENV = "TALK_WAIT_ENABLED";
export const WAIT_ENV = {
  everyMin: "WAIT_CHECK_EVERY_MIN",
  maxChecks: "WAIT_MAX_CHECKS",
  maxActive: "WAIT_MAX_ACTIVE",
  maxDays: "WAIT_MAX_DAYS",
  defaultDays: "WAIT_DEFAULT_DAYS",
  timeGraceMin: "WAIT_TIME_GRACE_MIN",
} as const;

/**
 * 기본값 — everyMin · maxChecks · maxActive · maxDays · defaultDays · timeGraceMin 은 환경값으로 바꿀 수 있다.
 * perSweep(5분 실행 한 번에 들여다보는 수) · blockedSlowdown(막혔을 때 간격 배수) · leaseMin(집은 표시가 사는 분) · sweepMin(5분 실행 간격 — wrangler.jsonc crons 그대로)은 고정
 */
export const WAIT_DEFAULTS = { everyMin: 10, maxChecks: 144, maxActive: 3, maxDays: 14, defaultDays: 7, timeGraceMin: 30, perSweep: 20, blockedSlowdown: 3, leaseMin: 10, sweepMin: 5 } as const;
export type WaitLimits = { -readonly [K in keyof typeof WAIT_DEFAULTS]: number };
const BOUNDS: Record<keyof typeof WAIT_ENV, [number, number]> = { everyMin: [5, 1440], maxChecks: [1, 1000], maxActive: [0, 20], maxDays: [1, 60], defaultDays: [1, 60], timeGraceMin: [5, 240] };

const whole = (raw: string | undefined, fallback: number, [min, max]: [number, number]) => {
  const text = raw?.trim();
  if (!text || !/^\d{1,6}$/.test(text)) return fallback;
  return Math.min(Math.max(Number(text), min), max);
};

/** 정확히 "1" 일 때만 켜짐(다른 문과 같은 규칙 — "true" · " 1" · 빈 값 · 없음 = 꺼짐) */
export const waitEnabled = (env: Env = process.env) => env[TALK_WAIT_ENABLED_ENV] === "1";

export function waitLimits(env: Env = process.env): WaitLimits {
  const limits: WaitLimits = { ...WAIT_DEFAULTS };
  for (const key of Object.keys(WAIT_ENV) as (keyof typeof WAIT_ENV)[]) limits[key] = whole(env[WAIT_ENV[key]], WAIT_DEFAULTS[key], BOUNDS[key]);
  // 기한을 말하지 않았을 때의 기한은 상한을 넘지 않는다
  limits.defaultDays = Math.min(limits.defaultDays, limits.maxDays);
  return limits;
}

/** 깨어나 손님 없이 시작하는 일의 자율 단계 상한 — 되돌리기 어려운 걸음(결제 · 제출 · 예약 확정 · 보내기)은 승인 카드로 묻는다 */
export const WAKE_AUTONOMY_CEILING = "ask_irreversible" as const;

/** 기다림 화면 — 기기 알림 · 메일 · 앱 안 알림이 여는 곳(app/plan/talk/waits) */
export const WAIT_SCREEN_HREF = "/plan/talk/waits";
