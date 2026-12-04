import { AGENT_RECIPES } from "../agent/recipes";
import type { TalkBusiness } from "./business";

/*
 * 다시 들어왔을 때의 한 줄 — "여기까지 했어요 / 다음은 ○○" + 단추 하나. 지금 사업 상태에서 그때그때 계산한다(AI 0회 · 저장 없음).
 * 단추를 누르면 그 말(say)이 손님 말로 보내진다 — 단추가 하는 일은 입력으로도 할 수 있다.
 * 질문 차례('이어서 정할게요')는 없다 — 사업을 적었으면 다음은 일(계획서 → 대신 해 드리는 일)이다. 말하지 않은 칸은 짐작으로 두고 간다(scripts/talk-no-questionnaire.test.ts).
 */
export type TalkResume = { done: string; next: string; say: string };

export function talkResume(business: TalkBusiness | null): TalkResume | null {
  if (!business) return null;
  if (!business.hasPlan) return { done: "사업 내용을 적어 뒀어요", next: "사업계획서 만들기", say: "사업계획서 만들어 줘" };
  // 다음으로 권하는 일: 대신 실행해 드리는 일(화면을 띄우는 방식)이 먼저, 없으면 찾기 · 비교 같은 열린 일 — '찾기'가 설명서 순서상 앞에 있어도 본 줄기(사업자등록)를 먼저 권한다
  const ready = AGENT_RECIPES.filter((recipe) => recipe.status === "ready");
  const task = ready.find((recipe) => recipe.mode === "screen") ?? ready[0];
  return task ? { done: "사업계획서까지 만들었어요", next: task.title, say: `${task.title} 해 줘` } : null;
}
