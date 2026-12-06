import { openAllToSignedIn } from "../../landing/editor-preview";
/*
 * 서버 브라우저 대행을 누가 쓸 수 있나 — 운영자 문은 이 파일 한 곳에서만 판단한다(규칙 시험 scripts/agent-open-switch.test.ts).
 *   스위치  AGENT_OPEN_TO_ALL 이 정확히 "1" 일 때만 운영자가 아닌 로그인 손님에게도 연다. 기본은 꺼짐("true" · "01" · " 1" · 빈 값 · 없음 = 꺼짐).
 *   remote   서버 브라우저 대행 — 실행 시작(작업 설명서 · 자유 과제) · 상태 · 실시간 화면 입장권 · 멈추기 · 승인 요청 답(넘겨받기) ·
 *            대기열 상태 · 진행 중 목록 · 단추 보이기(agentRemoteStatus) · 대화의 start_work(talkRemoteAvailable). 스위치가 켜지면 손님에게도 열린다
 *   operator 이번에 열지 않는 것 — 연결하기(로그인 상태 저장 · 답할 때 로그인 저장 포함) · 본인확인 정보 맡기기 · 금고형 로그인 · 기기 브라우저.
 *            스위치와 상관없이 운영자만
 * 스위치가 켜져도 그대로인 것: 로그인 필수(401) · 남의 사업 · 남의 실행은 404 · 손님별 하루 시작 상한(AGENT_DAILY_RUN_LIMIT, 429) ·
 * 작업 서버 열쇠는 손님 기기로 가지 않음 · 작업 서버에는 가명(owner)만. 이 판단들은 lib/agent/remote/service.ts 에 있고 이 파일은 '누구인가'만 본다.
 *   schedule 예약 실행(5분 실행, lib/schedule/server.ts)이 여는 서버 브라우저 — AGENT_OPEN_TO_ALL 을 모른다. 운영자, 또는 따로 둔 스위치
 *            AGENT_SCHEDULE_OPEN_TO_ALL 이 정확히 "1" 일 때만(기본 꺼짐). 손님이 앱에서 직접 시작하는 일과 달리 손님이 보지 않는 동안 돌기 때문에 따로 연다.
 *            (예약 자체도 운영자만이다 — lib/schedule/api.ts · lib/schedule/runner.ts not_operator. 이 문은 그 위의 한 겹 더)
 * 서류 준비 · 결과물 · 전화 · 예약 · 기억 · 연결 설정 · 금고 접근 · 기록은 각자 운영자 문을 따로 건다(이 스위치를 모른다).
 *   모두에게 열기(OPEN_ALL_TO_SIGNED_IN, 2026-12-06 · 코드 기본 켜짐) — remote · operator · schedule · limit 문 모두 로그인한 누구에게나 열린다(연결 설정 · 금고 접근 · 기록도 이 문을 지난다).
 *   정확히 "0" 으로 닫으면 위 설명(운영자 · 따로 둔 스위치)대로 — 어느 문이 어느 쪽인지는 lib/access/feature-gates.ts 표.
 */
type Env = Record<string, string | undefined>;

export const AGENT_OPEN_TO_ALL_ENV = "AGENT_OPEN_TO_ALL";
export const AGENT_SCHEDULE_OPEN_TO_ALL_ENV = "AGENT_SCHEDULE_OPEN_TO_ALL";
export type AgentScope = "remote" | "operator" | "schedule" | "limit";
export type AgentAccessDeps = { env?: Env; isOperator(email: string | null): boolean };

/** 손님에게 여는 스위치 — 정확히 "1" 일 때만 켜짐 */
export const agentOpenToAll = (env: Env = process.env): boolean => env[AGENT_OPEN_TO_ALL_ENV] === "1";

/** 예약 실행의 서버 브라우저를 손님에게 여는 스위치 — 정확히 "1" 일 때만 켜짐. AGENT_OPEN_TO_ALL 과 따로 */
export const agentScheduleOpenToAll = (env: Env = process.env): boolean => env[AGENT_SCHEDULE_OPEN_TO_ALL_ENV] === "1";

/** 이 계정이 그 문을 지날 수 있나 — 운영자는 늘, 손님은 remote 문이면서 AGENT_OPEN_TO_ALL 이 켜졌을 때 · schedule 문이면서 AGENT_SCHEDULE_OPEN_TO_ALL 이 켜졌을 때만 */
export function agentAccess(email: string | null, deps: AgentAccessDeps, scope: AgentScope = "remote"): boolean {
  if (deps.isOperator(email)) return true;
  const env = deps.env ?? process.env;
  // 모두에게 열기(OPEN_ALL_TO_SIGNED_IN — lib/landing/editor-preview.ts, 코드 기본 켜짐): 대행 · 연결하기 · 본인확인 정보 · 금고 · 기기 브라우저 · 예약 실행 문과
  // 더 큰 하루 상한(limit — 운영자 몫 60)까지 로그인한 누구에게나(2026-12-06 사장님 "운영자 손님을 왜 나누냐고")
  if (openAllToSignedIn(env)) return true;
  // 닫혀 있으면(정확히 "0") 더 큰 하루 상한은 진짜 운영자만 — 다른 스위치로는 열리지 않는다
  if (scope === "limit") return false;
  if (scope === "schedule") return agentScheduleOpenToAll(env);
  return scope === "remote" && agentOpenToAll(env);
}
