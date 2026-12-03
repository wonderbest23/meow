import { agentChatReply, type AgentChatReply } from "./chat-ask";
import { agentReply, detectAgentIntent } from "./intent";
import { asksToExplain, squash } from "./ask-words";

/*
 * AI 답 아래 실행 제안 — 가로채지 않고 대화 AI 로 간 말이라도, 열린 일의 이름이 나온 물음 · 부탁이면 그 AI 답 아래에 한 줄 + 단추 하나를 붙인다.
 * 규칙(R1, 2026-12-03): 할 수 있는 일의 이름이 나온 말에는 띄어쓰기 · 말투 · 문장 속 위치와 상관없이 실행 제안이 따라온다.
 *   - 시키는 말 · 가능 여부를 묻는 말은 chat-ask.ts 가 바로 답한다(AI 없이). 그 길을 못 탄 말(고칠 대상을 정해 둔 입력 · 예전 대화)과
 *     설명을 원하는 질문('사업자등록이 뭐야?' · '언제 해야 해?' · '없이도 돼요?')은 여기서 AI 답 아래에 붙인다.
 *   - 손님의 '답'(일 이름이 들어간 사업 이야기 — '사업자등록은 이미 했어요')에는 붙이지 않는다. 준비 중인 일에도 붙이지 않는다(해 드린다고 할 수 없다).
 *   - 같은 일의 제안을 잇달아 되풀이하지 않는다 — 바로 앞 손님 말에 붙였으면 생략, 다른 이야기를 한 뒤 다시 물으면 다시 붙인다.
 * 저장된 대화에서 그때그때 계산한다 — 저장 모양을 바꾸지 않고, 화면을 새로 열어도 같은 자리에 보인다. 서버 · AI 를 부르지 않는다.
 * 띄어쓰기는 판별에 영향을 주지 않는다: 공백을 모두 뺀 글로 견준다. 규칙 시험: scripts/agent-offer.test.ts
 */
export type AgentChatOffer = AgentChatReply & { /** 이 AI 답(저장된 말 번호) 바로 뒤에 붙는다 */ after: string; recipeId: string };

/** 저장된 대화에서 AI 답 아래에 붙일 실행 제안 — 열린 일의 이름이 나온 물음 · 부탁 뒤의 AI 답마다 하나(잇달아 같은 일이면 처음 것만) */
export function agentChatOffers(messages: ReadonlyArray<{ id: string; role: string; text: string }>, planId: string): AgentChatOffer[] {
  const offers: AgentChatOffer[] = [];
  let previous: string | null = null;
  messages.forEach((message, index) => {
    if (message.role !== "user") return;
    // 일 이름은 공백을 뺀 글에서 찾는다 — '사 업 자 등 록'도 같은 말이다
    const said = squash(message.text);
    const intent = detectAgentIntent(said);
    const wanted = intent?.recipe.status === "ready" && (asksToExplain(said) || agentChatReply(said, planId) !== null) ? intent.recipe : null;
    const answer = messages[index + 1];
    if (wanted && wanted.id !== previous && answer?.role === "assistant") {
      const reply = agentReply({ recipe: wanted, ask: true }, planId);
      offers.push({ ...reply, text: `원하시면 ${wanted.title}, 대신 준비해 드릴게요.`, after: answer.id, recipeId: wanted.id });
    }
    previous = wanted?.id ?? null;
  });
  return offers;
}
