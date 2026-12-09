import { blockedScreen, connectionSignedIn, withObject, type AgentConnection } from "../connections";
import { pourLogin, pouredLogins } from "../vault-login/pour";
import { failLine } from "./fail-kinds";
import type { AgentAction, Brain, BrainInput } from "./types";

/*
 * 연결하기 작업의 대본 — AI 를 부르지 않는다(비용 0원).
 *   로그인 시작 주소로 감 → 손님에게(login) → 로그인됐는지 판별 규칙(connections.ts)으로 확인
 *   → 됐으면 끝("○○를 연결했어요" — 로그인 상태 저장은 엔진이 한다) · 안 됐으면 다시 손님에게(최대 2번) · 그래도 안 되면 멈춘다
 * 손님에게 넘기는 모양은 엔진이 정한다(runner.ts pause): 아이디 · 비밀번호 화면이고 작업 서버에 금고 카드가 켜져 있으면 대화 안 금고 카드(screen:false),
 *   아니면 화면 넘겨받기. 금고 카드로 받은 값은 이 대본이 금고 번호로만 넣고(vault-login/pour.ts — 값은 보지 않는다) 로그인 버튼을 한 번 누른다.
 *   틀렸는지 · 맞았는지는 엔진의 로그인 지켜보기가 본다(같은 카드 다시 · 세 번째면 화면). 2단계 인증 · 보안문자처럼 카드로 안 되는 것은 화면 넘겨받기.
 * 사이트가 접속을 막는 화면이면 손님에게 넘기지 않고 '연결할 수 없어요'로 끝낸다(막는 것을 돌아가지 않는다).
 * 이 대본이 내는 걸음은 이동 · 금고 로그인 넣기(아이디 칸 · 비밀번호 칸 고르기 · 금고 값 · 로그인 버튼) · 손님에게 넘기기 · 끝 · 멈춤뿐이다(scripts/agent-connect-run.test.ts).
 */
export const CONNECT_MAX_RETRY = 2;
/** 다시 넘길 때의 한 줄 — 막다른 곳의 말은 실패 종류 표 한 곳에서(scripts/dead-ends.test.ts ⑤) */
export const CONNECT_RETRY_MESSAGE = failLine("login_not_yet");

export function createConnectBrain(connection: Pick<AgentConnection, "name" | "loginUrl" | "allow" | "loginPage">): Brain {
  return {
    wantsScreenshot: false,
    async next({ observation, history, sealed = [] }: BrainInput): Promise<AgentAction> {
      if (!history.some((item) => item.by === "agent" && item.action.kind === "navigate" && item.outcome === "ok")) return { kind: "navigate", url: connection.loginUrl, note: `${connection.name} 로그인 화면을 열었어요` };
      if (blockedScreen({ title: observation.title, text: observation.text ?? "" })) return { kind: "fail", reason: `${connection.name}에서 제가 대신 열지 못하게 해 두어서 연결하지 못했어요` };
      // 금고 카드로 받은 값(또는 저장해 둔 로그인)이 이 사이트에 있으면 — 넣고 로그인을 한 번 누른다
      const pour = pourLogin({ sealed, observation, history });
      if (pour) return pour;
      const asked = history.filter((item) => item.by === "human" && item.reason === "login").length;
      const poured = pouredLogins(history);
      if (asked === 0 && poured === 0) return { kind: "ask_human", reason: "login", message: `${connection.name}에 직접 로그인해 주세요` };
      const hasPassword = (observation.elements ?? []).some((el) => el.inputType === "password");
      if (connectionSignedIn(connection, { url: observation.url, hasPassword })) return { kind: "done", summary: `${withObject(connection.name)} 연결했어요` };
      // 다시 넘기는 횟수는 손님이 화면에서 직접 한 번만 센다(금고 카드에 답한 것은 엔진이 넣고 지켜본다 — 틀리면 엔진이 같은 카드를 다시 낸다)
      if (asked - poured <= CONNECT_MAX_RETRY) return { kind: "ask_human", reason: "login", message: CONNECT_RETRY_MESSAGE };
      return { kind: "fail", reason: "로그인을 확인하지 못했어요. 처음부터 다시 연결해 주세요" };
    },
  };
}
