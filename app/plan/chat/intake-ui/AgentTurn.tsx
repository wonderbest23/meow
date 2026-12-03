import { ChevronRight } from "lucide-react";
import styles from "../intake.module.css";
import { ChatSpeaker } from "./IntakePanels";
import { AppButton } from "../../../../components/app-button";
import type { AgentChatReply } from "../../../../lib/agent/chat-ask";

/*
 * 실행형 에이전트 연결(docs/실행형-에이전트-검토-2026-12-03.md) — 손님이 채팅에 일을 부탁하면('사업자등록 해 줘')
 * 그 말은 사업 정보 읽기(서버 · AI)로 보내지 않고, 화면에만 손님 말 · 답 한 줄 · 단추 하나를 남긴다.
 * 판단과 문구는 lib/agent 의 규칙이 한다(chat-ask.ts · intent.ts, AI 비용 0원). 대화 기록에 저장하지 않는다(새로고침하면 사라진다).
 * 규칙 시험: scripts/agent-chat.test.ts
 */
export type AgentChatTurn = AgentChatReply & { id: string; said: string; at: number; after: string | null };

export function AgentTurn({ turn }: { turn: AgentChatTurn }) {
  return <div className={styles.sentTurn} data-agent-turn>
    <article className={styles.userMessage} data-coach-message="user"><p>{turn.said}</p></article>
    <section className={styles.assistantMessage} aria-label="실행 준비">
      <ChatSpeaker />
      <p>{turn.text}</p>
      {turn.action && <div className={styles.studioSuggest}><AppButton href={turn.action.href} variant="secondary" size="small">{turn.action.label}<ChevronRight size={16} aria-hidden="true" /></AppButton></div>}
    </section>
  </div>;
}
