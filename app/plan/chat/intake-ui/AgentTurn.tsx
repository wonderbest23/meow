import { ChevronRight } from "lucide-react";
import styles from "../intake.module.css";
import { ChatSpeaker } from "./IntakePanels";
import { AgentSummary } from "../../agent/AgentSummary";
import { AgentConnectSlot } from "../../../../components/agent-connect";
import { AgentRemoteSlot } from "../../../../components/agent-remote";
import { AppButton } from "../../../../components/app-button";
import type { AgentChatReply } from "../../../../lib/agent/chat-ask";
import { readSavedRun } from "../../../../lib/agent/remote/storage";

/*
 * 실행형 에이전트 연결(docs/실행형-에이전트-검토-2026-12-03.md) — 손님이 채팅에 일을 부탁하면('사업자등록 해 줘')
 * 그 말은 사업 정보 읽기(서버 · AI)로 보내지 않고, 화면에만 손님 말 · 답 한 줄 · 단추 하나를 남긴다.
 * 판단과 문구는 lib/agent 의 규칙이 한다(chat-ask.ts · intent.ts, AI 비용 0원). 대화 기록에 저장하지 않는다(새로고침하면 사라진다).
 * 열린 일이면 답 한 줄('…, 계획서대로 준비했어요.') 아래에 핵심 값 세 줄(상호 · 업종 · 개업일 — 준비 화면과 같은 값)을 보인다.
 * 서버에서 대신 진행할 수 있는 계정(기능이 켜져 있고 운영자)에게만 단추가 [시작하기]로 바뀌고, 누르면 화면 전체 팝업이 뜨고 그 자리에는 작은 작업 카드가 남는다
 * (components/agent-remote.tsx — 그 밖에는 지금의 [넣을 내용 보기] 그대로). 진행 중인 작업이 있으면 화면을 새로 열어도 그 말과 카드를 되살린다.
 * 앱 · 서비스 연결 부탁('네이버 연결해 줘')이면 답 한 줄 + [연결하기](누르면 팝업에서 직접 로그인 — components/agent-connect.tsx). 연결을 열 수 없는 계정 · 서비스에는 연결 화면으로 가는 단추만.
 * 규칙 시험: scripts/agent-chat.test.ts · scripts/agent-api.test.ts · scripts/agent-connections.test.ts
 */
export type AgentChatTurn = AgentChatReply & { id: string; said: string; at: number; after: string | null };

export function AgentTurn({ turn }: { turn: AgentChatTurn }) {
  const link = turn.action && <div className={styles.studioSuggest}><AppButton href={turn.action.href} variant="secondary" size="small">{turn.action.label}<ChevronRight size={16} aria-hidden="true" /></AppButton></div>;
  return <div className={styles.sentTurn} data-agent-turn>
    <article className={styles.userMessage} data-coach-message="user"><p>{turn.said}</p></article>
    <section className={styles.assistantMessage} aria-label="실행 준비">
      <ChatSpeaker />
      <p>{turn.text}</p>
      {turn.remote && <AgentSummary planId={turn.remote.planId} recipeId={turn.remote.recipeId} />}
      {turn.connect !== undefined ? <AgentConnectSlot target={turn.connect}>
        {link}
      </AgentConnectSlot> : <AgentRemoteSlot target={turn.remote ?? null} origin={turn.remote ? { id: turn.id, said: turn.said, text: turn.text, at: turn.at, after: turn.after, action: turn.action, remote: turn.remote } : undefined}>
        {link}
      </AgentRemoteSlot>}
    </section>
  </div>;
}

/** 화면을 새로 열었을 때 — 이 사업에서 채팅으로 시작한 서버 작업이 이 기기에 적혀 있으면 그 말을 되살린다(없으면 null — 지금 화면 그대로) */
export function savedAgentTurn(planId: string): AgentChatTurn | null {
  return readSavedRun(planId)?.turn ?? null;
}
