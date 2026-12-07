import { dailyRunLimit, operatorDailyRunLimit } from "./agent/remote/config";
import { talkCustomerDailyTurnLimit, talkDailyTurnLimit } from "./talk/config";
import { openAllToSignedIn } from "./landing/editor-preview";

/*
 * 계정의 하루 한도 — 한 표. 막는 곳과 보이는 곳이 모두 여기서 읽는다(같은 값).
 *   talk-turns   대화 말 수        운영자 TALK_DAILY_TURN_LIMIT(기본 200) · 손님 TALK_CUSTOMER_DAILY_TURNS(기본 30)
 *                막는 곳: 대화 문(lib/talk/service.ts admitTalkTurn) · 하루 한도 계량기(lib/talk/daily-limit.ts) / 보이는 곳: 내 설정 사용량 카드(lib/prefs/usage-server.ts)
 *   work-starts  맡긴 일 시작 수   손님 AGENT_DAILY_RUN_LIMIT(기본 10) · 운영자 AGENT_OPERATOR_DAILY_RUN_LIMIT(기본 60, 손님보다 적지 않게 · 손님이 0 이면 운영자도 0, #711)
 *                막는 곳: 작업 시작 문(lib/agent/remote/service.ts startLimit) / 보이는 곳: 내 설정 사용량 카드의 맡긴 일 줄(app/plan/my/My.tsx)
 * 누가 운영자인지는 여기서 정하지 않는다 — 부르는 쪽이 서버가 읽은 계정으로 정해 넘긴다(대화 문 talkGate · 작업 문 agentAccess "operator" · 내 설정 gate.operator).
 * 2026-12-06 운영 실제 AI 3건 시험 I: 내 설정에 운영자 계정도 '하루 30마디'로 보였다 — 그 계정을 서버가 운영자로 보지 않았다는 뜻(막는 값도 30이었다).
 *   이제 사용량 카드가 운영자인지(운영자 한도) · 맡긴 일 한도까지 같은 표에서 보여 준다.
 * 2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고": 모두에게 열기(lib/landing/editor-preview.ts openAllToSignedIn — 코드 기본 켜짐)가 켜져 있으면
 *   로그인한 모든 계정이 운영자 쪽 값(대화 200 · 맡긴 일 60)을 받는다 — 값은 하나, 하루 한도 자체는 그대로 막는다. 정확히 "0" 으로 닫으면 예전처럼 나뉜다.
 * 규칙 시험: scripts/account-limits.test.ts(막는 값 = 보이는 값 = 표, 한도 함수는 표 밖에서 부르지 않는다) · scripts/open-to-all.test.ts(운영자든 아니든 같은 값)
 */
type Env = Record<string, string | undefined>;
export type AccountLimitId = "talk-turns" | "work-starts";

export const ACCOUNT_LIMITS: ReadonlyArray<{ id: AccountLimitId; what: string; limit(operator: boolean, env: Env): number }> = [
  { id: "talk-turns", what: "하루 대화 말 수", limit: (operator, env) => (operator ? talkDailyTurnLimit(env) : talkCustomerDailyTurnLimit(env)) },
  {
    id: "work-starts", what: "하루 맡긴 일 시작 수", limit: (operator, env) => {
      const base = dailyRunLimit(env);
      return base > 0 && operator ? Math.max(base, operatorDailyRunLimit(env)) : base;
    },
  },
];

export function accountLimit(id: AccountLimitId, operator: boolean, env: Env = process.env): number {
  const row = ACCOUNT_LIMITS.find((item) => item.id === id);
  return row ? row.limit(operator || openAllToSignedIn(env), env) : 0;
}

/** 내 설정 사용량 카드에 넘기는 이 계정의 한도 묶음 */
export function accountLimits(operator: boolean, env: Env = process.env): { talkTurns: number; workStarts: number } {
  return { talkTurns: accountLimit("talk-turns", operator, env), workStarts: accountLimit("work-starts", operator, env) };
}
