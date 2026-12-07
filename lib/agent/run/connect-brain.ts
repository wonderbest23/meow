import { blockedScreen, connectionSignedIn, withObject, type AgentConnection } from "../connections";
import { failLine } from "./fail-kinds";
import type { AgentAction, Brain, BrainInput } from "./types";

/*
 * 연결하기 작업의 대본 — AI 를 부르지 않는다(비용 0원). 로그인은 늘 손님이 넘겨받기 화면에서 직접 한다.
 *   로그인 시작 주소로 감 → 곧바로 손님에게(login) → [다 했어요] → 로그인됐는지 판별 규칙(connections.ts)으로 확인
 *   → 됐으면 끝("○○를 연결했어요" — 로그인 상태 저장은 엔진이 한다) · 안 됐으면 다시 손님에게(최대 2번) · 그래도 안 되면 멈춘다
 * 사이트가 접속을 막는 화면이면 손님에게 넘기지 않고 '연결할 수 없어요'로 끝낸다(막는 것을 돌아가지 않는다).
 * 이 대본은 아무 칸도 누르거나 채우지 않는다 — 내는 걸음은 이동 · 손님에게 넘기기 · 끝 · 멈춤뿐이다(scripts/agent-connect-run.test.ts).
 */
export const CONNECT_MAX_RETRY = 2;
/** 다시 넘길 때의 한 줄 — 막다른 곳의 말은 실패 종류 표 한 곳에서(scripts/dead-ends.test.ts ⑤) */
export const CONNECT_RETRY_MESSAGE = failLine("login_not_yet");

export function createConnectBrain(connection: Pick<AgentConnection, "name" | "loginUrl" | "allow" | "loginPage">): Brain {
  return {
    wantsScreenshot: false,
    async next({ observation, history }: BrainInput): Promise<AgentAction> {
      if (!history.some((item) => item.by === "agent" && item.action.kind === "navigate" && item.outcome === "ok")) return { kind: "navigate", url: connection.loginUrl, note: `${connection.name} 로그인 화면을 열었어요` };
      if (blockedScreen({ title: observation.title, text: observation.text ?? "" })) return { kind: "fail", reason: `${connection.name}에서 서버 브라우저의 접속을 막아서 연결하지 못했어요` };
      const asked = history.filter((item) => item.by === "human" && item.reason === "login").length;
      if (asked === 0) return { kind: "ask_human", reason: "login", message: `${connection.name}에 직접 로그인해 주세요` };
      const hasPassword = (observation.elements ?? []).some((el) => el.inputType === "password");
      if (connectionSignedIn(connection, { url: observation.url, hasPassword })) return { kind: "done", summary: `${withObject(connection.name)} 연결했어요` };
      if (asked <= CONNECT_MAX_RETRY) return { kind: "ask_human", reason: "login", message: CONNECT_RETRY_MESSAGE };
      return { kind: "fail", reason: "로그인을 확인하지 못했어요. 처음부터 다시 연결해 주세요" };
    },
  };
}
