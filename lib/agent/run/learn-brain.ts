import { failLine } from "./fail-kinds";
import type { AgentAction, Brain, BrainInput } from "./types";

/*
 * 보여 주며 가르치기(learn) 작업의 대본 — AI 를 부르지 않는다(비용 0원 · 연결하기 connect-brain.ts 와 같은 길).
 *   시작 화면으로 감 → 곧바로 사람에게(confirm — 넘겨받기 화면에서 평소처럼 일한다) → [다 했어요] → 끝("보여 주신 걸음을 받았어요")
 * 걸음은 작업 서버가 넘겨받기 입력에서 적는다(lib/staff-learn/record.ts). 이 대본은 아무 칸도 누르거나 채우지 않는다 — 내는 걸음은 이동 · 사람에게 넘기기 · 끝 · 멈춤뿐.
 * 시작 화면을 열지 못하면(주소 규칙에 막힘) 사람에게 넘기지 않고 멈춘다.
 */
export const LEARN_ASK = "평소처럼 일을 한 번 해 보여 주세요. 다 하면 [다 했어요]를 눌러 주세요";
export const LEARN_DONE = "보여 주신 걸음을 받았어요";

export function createLearnBrain(start: string): Brain {
  return {
    wantsScreenshot: false,
    async next({ history }: BrainInput): Promise<AgentAction> {
      const opened = history.find((item) => item.by === "agent" && item.action.kind === "navigate");
      if (!opened) return { kind: "navigate", url: start, note: "보여 줄 화면을 열었어요" };
      if (opened.by === "agent" && opened.outcome !== "ok") return { kind: "fail", reason: opened.fail ? failLine(opened.fail) : "그 주소는 열 수 없어요" };
      if (!history.some((item) => item.by === "human")) return { kind: "ask_human", reason: "confirm", message: LEARN_ASK };
      return { kind: "done", summary: LEARN_DONE };
    },
  };
}
