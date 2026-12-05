import { AGENT_RECIPES } from "./recipes";
import type { AgentRecipe } from "./types";

/*
 * 대화 AI 지침에 넣는 '오늘창업이 대신 해 드리는 일' 표 — 작업 설명서(recipes.ts)에서 조립한다.
 * 2026-12-03 운영: 손님 "사업자등록 해줄수있어?" → 대화 AI "저희가 대신 신청해 드리지는 않아요". AI 는 지침에 없는 것을 상식으로 답한다 — 그래서 할 수 있는 일을 지침에 준다.
 * 일 이름 · 설명 · 손님 몫을 이 파일에 손으로 쓰지 않는다(프롬프트 = 데이터 표). 일을 더하거나 열면(status ready) 표가 따라 바뀐다.
 * 단추 · 화면은 화면이 붙인다(app/plan/chat/intake-ui/AgentOffer.tsx) — AI 는 단추를 지어내지 않는다.
 * 규칙 시험: scripts/agent-service-brief.test.ts
 */
export const AGENT_SERVICE_MARK = "[오늘창업이 대신 해 드리는 일]";

/*
 * notes: true — 자율 채팅(범용 비서, 2026-12-05 사장님: "범용 AI 에이전트 앱")용. 같은 표를 '할 수 있는 일의 유일한 출처'가 아니라 '잘 아는 곳 메모'로 싣는다:
 *   표에 없는 일도 막지 않고 목표만으로 start_work 를 시작한다. 기존 대화 AI(intake-extraction)는 notes 없이 지금 그대로. 규칙 시험: scripts/talk-general-assistant.test.ts
 */
export function agentServiceBrief(recipes: ReadonlyArray<AgentRecipe> = AGENT_RECIPES, options: { notes?: boolean } = {}): string {
  const ready = recipes.filter((recipe) => recipe.status === "ready").map((recipe) => `- ${recipe.title} | ${recipe.summary} | 손님이 직접: ${recipe.customerActions.join(" · ") || "없음"}`);
  const soon = recipes.filter((recipe) => recipe.status !== "ready").map((recipe) => `- ${recipe.title}`);
  if (options.notes) return [
    `${AGENT_SERVICE_MARK} Notes on sites and tasks 오늘창업 already knows well. They are memos that help (pass the id as hint_recipe), not a limit: you take on any task a browser can do, listed or not. First list, one task per line: name | what 오늘창업 does | the steps the person does themselves.`,
    "[지금 해 드리는 일]",
    ...(ready.length ? ready : ["(none)"]),
    "[준비 중 — 아직 열지 않은 일]",
    ...(soon.length ? soon : ["(none)"]),
    "[지침] If the person asks whether 오늘창업 can do a task from the first list, say yes plainly and that they only do the steps listed as theirs. Never say that 오늘창업 does not, cannot or will not do a task from the first list. A task that is not in these lists is not a reason to refuse: start it with start_work from the goal alone, or help another way. For a task in the 준비 중 list, say 오늘창업 is preparing it (\"준비하고 있어요\") and help meanwhile. Never mention buttons, screens, links or menus for these tasks (the screen adds them itself), and never claim a task is already done, filed or submitted.",
  ].join("\n");
  return [
    `${AGENT_SERVICE_MARK} Tasks that 오늘창업 itself carries out for the founder. These two lists are the only source for this topic. First list, one task per line: name | what 오늘창업 does | the steps the founder does themselves.`,
    "[지금 해 드리는 일]",
    ...(ready.length ? ready : ["(none)"]),
    "[준비 중 — 아직 열지 않은 일]",
    ...(soon.length ? soon : ["(none)"]),
    "[지침] If the founder asks whether 오늘창업 can do, help with or take over a task from the first list (in any wording or spacing), say yes plainly: 오늘창업 prepares it for them and they only do the steps listed as theirs, for example \"네, 대신 준비해 드려요. 본인 인증과 제출만 직접 하시면 돼요.\" Never say that 오늘창업 does not, cannot or will not do a task from the first list for them, and never tell them they have to do all of it alone. You may still add that a final tax or legal judgment (such as which tax type to choose) is theirs to confirm with the office or a professional. For a task in the 준비 중 list, say 오늘창업 is preparing it (\"준비하고 있어요\") and give the general guidance meanwhile. Never invent a task that is not in these lists and never promise one. Never mention buttons, screens, links or menus for these tasks (the screen adds them itself), and never claim a task is already done, filed or submitted.",
  ].join("\n");
}
