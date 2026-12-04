import type { AgentAction, RunActivity } from "./types";

/*
 * 상태 한 줄 — 서버 브라우저 화면을 보여 주는 대신, 지금 무엇을 하는 중인지 한 줄만 바뀐다(쌓이지 않는다).
 * 모양은 대화의 활동 사건과 같다(lib/talk/protocol.ts): { state: thinking | tool | retrying, label }.
 *   thinking  두뇌가 다음 걸음을 고르는 동안 · tool  고른 걸음을 하는 동안(걸음 종류마다 한 줄) · retrying  다시 시도하는 동안
 * label 은 이 표의 쉬운 한국어뿐이다(12자 이하 · "~하는 중") — 두뇌가 지은 말도, 걸음의 영문 이름도 내보내지 않는다.
 * 새 도구(파일 읽기 · 문서 만들기 · 전화 …)가 생기면 이 표에 한 줄을 더한다. 규칙 시험: scripts/agent-general.test.ts 규칙 6
 */
export const THINKING_LABEL = "생각하는 중";
export const RETRYING_LABEL = "다시 시도하는 중";
/** 걸음 종류 → 한 줄. 표에 없는 걸음(손님에게 넘기기 · 끝)은 상태 한 줄을 바꾸지 않는다 */
export const ACTIVITY_LABEL: Partial<Record<AgentAction["kind"], string>> = {
  navigate: "웹 둘러보는 중",
  scroll: "페이지 읽는 중",
  click: "화면 누르는 중",
  select: "화면 누르는 중",
  type: "내용 적는 중",
  key: "내용 적는 중",
  wait: "화면 기다리는 중",
  use_secret: "로그인하는 중",
};
export const ACTIVITY_LABELS: readonly string[] = [THINKING_LABEL, RETRYING_LABEL, ...new Set(Object.values(ACTIVITY_LABEL))];

export const thinking = (): RunActivity => ({ state: "thinking", label: THINKING_LABEL });
export const activityFor = (action: AgentAction): RunActivity | null => { const label = ACTIVITY_LABEL[action.kind]; return label ? { state: "tool", label } : null; };
