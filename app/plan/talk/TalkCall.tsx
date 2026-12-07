"use client";

import { useEffect, useRef } from "react";
import { AgentApprovalCard, type ApprovalAnswer, type ApprovalChoice } from "../../../components/agent-approval-card";
import type { AgentApproved, AgentRunLine } from "../../../components/agent-run-card";
import { STATUS_WORDS } from "../../../lib/agent/status-words";
import { outcomeOf } from "../../../lib/phone/outcome";
import { summaryText } from "../../../lib/phone/summary";
import type { PhoneCallView } from "../../../lib/phone/types";
import { callApprovalView, callEndedLines, type CallPatch } from "../../../lib/talk/call-card";
import type { TalkCallCard as Card } from "../../../lib/talk/protocol";
import styles from "./talk.module.css";

/*
 * 전화 대행 카드(도구 place_call) — 승인 카드 한 장(명세 09 실측 부품 그대로, lib/talk/call-card.ts callApprovalView).
 *   [걸기]   서버에 시작을 부탁한다(/api/talk/call start). 서버가 받으면 답한 승인 카드(회색 + ✓) + 손님 말풍선 '걸어 주세요.'(Talk 의 onApproved — 서버 일 승인과 같은 길)
 *            못 받으면 카드가 되돌아오고 까닭 한 줄(승인 카드의 why)
 *   [취소]   걸지 않는다 — 답한 승인 카드 + '걸지 말고 취소해 주세요.'
 *   진행     대화 안에는 아무것도 그리지 않고 머리줄 상태 한 줄 — 참고 앱 실측 다섯 가지 글만이라 브라우저 밖 작업인 통화는 '명령 실행 중'(lib/agent/status-words.ts · 명세 16). 1.5초마다 진행을 읽는다(서버는 업체 상태를 그대로 옮긴다)
 *   끝       결과를 AI 말풍선 하나로 남긴다(summaryText — AI 를 부르지 않는다). 통화 중 카드(받아쓰기 · 통화 끊기)는 참고 앱 실측이 없어 '실측 대기'
 */
export type CallSave = (cardId: string, patch: CallPatch, say?: string) => void;
type CallReply = { ok?: boolean; ticket?: string; view?: PhoneCallView; error?: { code?: string; message?: string } };
const POLL_MS = 1500;
const call = (action: "start" | "poll" | "hangup", ticket: string): Promise<CallReply> => fetch("/api/talk/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ticket }) }).then(async (res) => ((await res.json().catch(() => ({}))) as CallReply)).catch(() => ({ error: { code: "network" } }));

export function TalkCallCard({ card, onCall, onApproved, onLine }: { card: Card; onCall: CallSave; onApproved(card: AgentApproved): void; onLine(line: AgentRunLine): void }) {
  const live = useRef<string | null>(null);
  const view = callApprovalView(card);

  // 건 뒤 — 끝날 때까지 진행을 읽는다(새로 열어도 카드에 적어 둔 통화표로 다시 읽는다)
  useEffect(() => {
    if (card.chosen !== "approve" || !card.live || card.ended) return;
    let alive = true, timer = 0, misses = 0;
    const tick = async () => {
      const reply = await call("poll", card.live!);
      if (!alive) return;
      const now = reply.view;
      if (reply.ok && now) {
        misses = 0;
        if (now.live) { onLine({ text: STATUS_WORDS.command, open() { /* 통화 중 카드는 실측 대기 */ } }); timer = window.setTimeout(tick, POLL_MS); return; }
        const outcome = outcomeOf(now.outcome);
        onLine(null);
        // 받아쓰기는 끝날 때 카드에 남긴다 — ☰ 서랍 '통화' 줄의 통화 방(통화표는 끝나고 30분이면 읽을 수 없다)
        const from = now.answeredAt ?? now.startedAt, lines = callEndedLines(now.lines);
        onCall(card.id, { ended: { outcome, at: now.endedAt ?? Date.now(), ...(from ? { from } : {}), ...(lines.length ? { lines } : {}) } }, summaryText({ counterpart: card.counterpart, outcome, summary: now.summary ?? null }));
        return;
      }
      // 표가 끝났거나(기한) 계속 읽지 못하면 끝난 것으로 — 결과는 모름(연결 실패 문구)
      if (reply.error?.code === "bad_ticket" || (misses += 1) > 20) { onLine(null); onCall(card.id, { ended: { outcome: "failed", at: Date.now() } }, summaryText({ counterpart: card.counterpart, outcome: "failed", summary: null })); return; }
      timer = window.setTimeout(tick, POLL_MS * 2);
    };
    onLine({ text: STATUS_WORDS.command, open() { /* 통화 중 카드는 실측 대기 */ } });
    void tick();
    return () => { alive = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id, card.chosen, card.live, card.ended]);

  if (card.chosen) return null;
  const answer = async (choice: ApprovalChoice): Promise<ApprovalAnswer> => {
    if (choice === "decline") return { ok: true };
    const reply = await call("start", card.ticket);
    if (!reply.ok || !reply.ticket) return { ok: false, why: reply.error?.message || "전화를 걸지 못했어요. 다시 눌러 주세요." };
    live.current = reply.ticket;
    return { ok: true };
  };
  const done = (choice: ApprovalChoice) => {
    onApproved({ ...view, chosen: choice });
    onCall(card.id, choice === "approve" && live.current ? { chosen: "approve", live: live.current } : { chosen: choice });
  };
  return <div className={styles.run} data-talk-card="call"><AgentApprovalCard view={view} onAnswer={answer} onDone={done} questionClassName={styles.ai} /></div>;
}
