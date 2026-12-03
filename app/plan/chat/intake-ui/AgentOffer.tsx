import { ChevronRight } from "lucide-react";
import styles from "../intake.module.css";
import { AgentRemoteSlot } from "../../../../components/agent-remote";
import { AppButton } from "../../../../components/app-button";
import { agentChatOffers, type AgentChatOffer } from "../../../../lib/agent/chat-offer";

/*
 * AI 답 아래 실행 제안 — 열린 일의 이름이 나온 물음('사업자등록이 뭐야?')에 대화 AI 가 답하면, 그 답 바로 아래에 한 줄 + 단추 하나.
 * 언제 붙일지는 lib/agent/chat-offer.ts 규칙이 정한다(저장된 대화에서 그때그때 계산 — 저장하지 않는다, AI 비용 0원).
 * 단추는 실행 부탁의 답(AgentTurn.tsx)과 같은 부품: 서버에서 진행할 수 있는 계정이면 [시작하기], 아니면 [넣을 내용 보기].
 * 규칙 시험: scripts/agent-offer.test.ts
 */
export function AgentOffer({ offer }: { offer: AgentChatOffer }) {
  return <section className={styles.assistantMessage} aria-label="실행 제안" data-agent-offer={offer.recipeId}>
    <p>{offer.text}</p>
    <AgentRemoteSlot target={offer.remote ?? null}>
      {offer.action && <div className={styles.studioSuggest}><AppButton href={offer.action.href} variant="secondary" size="small">{offer.action.label}<ChevronRight size={16} aria-hidden="true" /></AppButton></div>}
    </AgentRemoteSlot>
  </section>;
}

/** 대화 한 목록(timeline)에 넣을 꼴 — 그 AI 답 바로 뒤(같은 자리의 다른 화면 전용 말보다 앞) */
export function agentOfferEntries(messages: ReadonlyArray<{ id: string; role: string; text: string }>, planId: string) {
  return agentChatOffers(messages, planId).map(offer => ({ key: `agent-offer:${offer.after}`, place: { kind: "local" as const, after: offer.after, rank: -1 }, value: <AgentOffer offer={offer} /> }));
}
