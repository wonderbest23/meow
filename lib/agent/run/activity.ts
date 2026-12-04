import { STATUS_WORDS } from "../status-words";
import type { AgentAction, RunActivity } from "./types";

/*
 * 상태 한 줄 — 서버 브라우저 화면을 보여 주는 대신, 지금 무엇을 하는 중인지 한 줄만 바뀐다(쌓이지 않는다).
 * 모양은 대화의 활동 사건과 같다(lib/talk/protocol.ts): { state: thinking | tool | retrying, label }.
 *   thinking  두뇌가 다음 걸음을 고르는 동안 · tool  고른 걸음을 하는 동안 · retrying  다시 시도하는 동안
 * label 은 참고 앱 실측 다섯 가지 표(lib/talk/status-words.ts)에서만 — 브라우저 안의 걸음은 종류와 상관없이 모두 '웹 둘러보는 중'(실측: 열기 · 읽기 · 적기를 나누지 않는다),
 * 다시 시도는 실측에 없는 줄이라 '생각 중…'. 두뇌가 지은 말도, 걸음의 영문 이름도 내보내지 않는다.
 * 브라우저 밖 도구(파일 · 문서 · 전화 …)가 생기면 그 걸음은 '명령 실행 중'. 규칙 시험: scripts/status-words.test.ts · scripts/agent-general.test.ts 규칙 6
 */
export const THINKING_LABEL = STATUS_WORDS.thinking;
export const RETRYING_LABEL = STATUS_WORDS.thinking;
/** 걸음 종류 → 한 줄. 표에 없는 걸음(손님에게 넘기기 · 끝)은 상태 한 줄을 바꾸지 않는다 */
export const ACTIVITY_LABEL: Partial<Record<AgentAction["kind"], string>> = {
  navigate: STATUS_WORDS.browse,
  scroll: STATUS_WORDS.browse,
  click: STATUS_WORDS.browse,
  select: STATUS_WORDS.browse,
  type: STATUS_WORDS.browse,
  key: STATUS_WORDS.browse,
  wait: STATUS_WORDS.browse,
  use_secret: STATUS_WORDS.browse,
};
export const ACTIVITY_LABELS: readonly string[] = [THINKING_LABEL, RETRYING_LABEL, ...new Set(Object.values(ACTIVITY_LABEL))];

export const thinking = (): RunActivity => ({ state: "thinking", label: THINKING_LABEL });
export const activityFor = (action: AgentAction): RunActivity | null => { const label = ACTIVITY_LABEL[action.kind]; return label ? { state: "tool", label } : null; };
