import { ChevronRight } from "lucide-react";
import styles from "../intake.module.css";
import { ChatSpeaker } from "./IntakePanels";
import { AgentRemoteSlot } from "../../../../components/agent-remote";
import { AppButton } from "../../../../components/app-button";
import type { AgentChatReply } from "../../../../lib/agent/chat-ask";
import { readSavedRun } from "../../../../lib/agent/remote/storage";

/*
 * 실행형 에이전트 연결(docs/실행형-에이전트-검토-2026-12-03.md) — 손님이 채팅에 일을 부탁하면('사업자등록 해 줘')
 * 그 말은 사업 정보 읽기(서버 · AI)로 보내지 않고, 화면에만 손님 말 · 답 한 줄 · 단추 하나를 남긴다.
 * 판단과 문구는 lib/agent 의 규칙이 한다(chat-ask.ts · intent.ts, AI 비용 0원). 대화 기록에 저장하지 않는다(새로고침하면 사라진다).
 * 서버에서 대신 진행할 수 있는 계정(기능이 켜져 있고 운영자)에게만 단추가 [서버에서 진행하기]로 바뀌고, 누르면 그 자리에 작업 카드가 붙는다
 * (components/agent-remote.tsx — 그 밖에는 지금의 단추 그대로). 진행 중인 작업이 있으면 화면을 새로 열어도 그 말과 카드를 되살린다.
 * 규칙 시험: scripts/agent-chat.test.ts · scripts/agent-api.test.ts
 */
export type AgentChatTurn = AgentChatReply & { id: string; said: string; at: number; after: string | null };

export function AgentTurn({ turn }: { turn: AgentChatTurn }) {
  return <div className={styles.sentTurn} data-agent-turn>
    <article className={styles.userMessage} data-coach-message="user"><p>{turn.said}</p></article>
    <section className={styles.assistantMessage} aria-label="실행 준비">
      <ChatSpeaker />
      <p>{turn.text}</p>
      <AgentRemoteSlot target={turn.remote ?? null} origin={turn.remote ? { id: turn.id, said: turn.said, text: turn.text, at: turn.at, after: turn.after, action: turn.action, remote: turn.remote } : undefined}>
        {turn.action && <div className={styles.studioSuggest}><AppButton href={turn.action.href} variant="secondary" size="small">{turn.action.label}<ChevronRight size={16} aria-hidden="true" /></AppButton></div>}
      </AgentRemoteSlot>
    </section>
  </div>;
}

/** 화면을 새로 열었을 때 — 이 사업에서 채팅으로 시작한 서버 작업이 이 기기에 적혀 있으면 그 말을 되살린다(없으면 null — 지금 화면 그대로) */
export function savedAgentTurn(planId: string): AgentChatTurn | null {
  return readSavedRun(planId)?.turn ?? null;
}
