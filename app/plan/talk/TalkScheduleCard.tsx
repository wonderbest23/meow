"use client";

import { useEffect, useState } from "react";
import { AgentChoiceCard } from "../../../components/agent-choice-card";
import type { AnswerResult } from "../../../components/agent-request-card";
import type { AgentKept } from "../../../components/agent-run-card";
import type { TalkCard } from "../../../lib/talk/protocol";
import styles from "./talk.module.css";

/*
 * 예약 확인 카드 — AI 가 쓴 초안(draft_schedule)을 손님이 확정하는 곳(설계 13 의 4-4). 모양은 실측 선택지 카드(명세 10 의 4-2) 그대로 — 새 모양 없음.
 *   [예약하기] → create_scheduled_action(예약 번호) · [그만두기] → delete_scheduled_action. 둘 다 /api/talk/actions(AI 를 부르지 않는다)
 *   받아지면 그 카드를 '답한 선택지 카드' + 손님 말풍선(고른 보기 글)으로 대화 기록에 남긴다(Talk 의 onKept — 서버 브라우저 선택지와 같은 길). 이 카드는 사라진다
 *   다시 열었을 때 이미 확정 · 지운 예약이면 그리지 않는다(답은 기록에 남아 있다)
 * 카드 머리는 질문 문장('‘매출 정리’ — 매주 월요일 오전 9시에 할까요?') 대신 제목 = 이름 · 작은 줄 = 언제(2026-12-11 사장님 '가독성' — 그 문장이 375 에서 두 줄이었다).
 *   답한 카드의 머리도 같은 두 마디를 한 줄로(scheduleKeptLine). 규칙 시험: scripts/rule-card-text-plain.test.ts 14
 */
/** 답한 예약 카드(선택지 카드로 기록에 남는다)의 머리 한 줄 — 이름 · 언제 */
export const scheduleKeptLine = (card: { title: string; line: string }) => (card.line ? `${card.title} · ${card.line}` : card.title);
type ScheduleCard = Extract<TalkCard, { kind: "schedule" }>;
/** 서버에 묻지 않고 '아직 초안'으로 그릴 예약 — 확인 화면(/dev/talk-cards)만(app/dev/talk-cards/prime.ts). 장면이 서버 상태(로그인 · 앞 검사의 흔적)에 따라 사라지지 않게 */
const draftShown = new Set<string>();
export const primeScheduleDraft = (scheduleId: string) => { draftShown.add(scheduleId); };

async function act(kind: string, scheduleId: string): Promise<AnswerResult> {
  const res = await fetch("/api/talk/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action_id: crypto.randomUUID(), kind, payload: { id: scheduleId } }) }).catch(() => null);
  if (!res) return { ok: false, why: "연결이 고르지 않아 전하지 못했어요. 다시 눌러 주세요.", retry: true };
  if (res.ok) return { ok: true };
  const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
  return { ok: false, why: body?.error?.message ?? "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요." };
}

export function TalkScheduleCard({ card, onKept }: { card: ScheduleCard; onKept(card: AgentKept): void }) {
  const [state, setState] = useState<"open" | "gone">("open");
  useEffect(() => {
    if (draftShown.has(card.scheduleId)) return;
    let alive = true;
    void fetch(`/api/talk/screen-data?name=scheduled-action&id=${encodeURIComponent(card.scheduleId)}`, { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 404) { const code = (await res.json().catch(() => null) as { error?: { code?: string } } | null)?.error?.code; return code === "SCHEDULE_NOT_FOUND" ? "gone" : "open"; }
        const body = res.ok ? await res.json().catch(() => null) as { action?: { status?: string } } | null : null;
        return body?.action?.status && body.action.status !== "draft" ? "gone" : "open";
      })
      .then((next) => { if (alive && next === "gone") setState("gone"); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [card.scheduleId]);
  if (state === "gone") return null;
  return <div className={styles.run} data-talk-card="schedule">
    <AgentChoiceCard view={{ question: card.question, options: card.options, head: { title: card.title, line: card.line, key: { kind: "schedule", role: "when" } } }}
      onChoose={(optionId) => act(optionId === "confirm" ? "create_scheduled_action" : "delete_scheduled_action", card.scheduleId)}
      onDone={(optionId) => { setState("gone"); onKept({ kind: "choice", title: card.title, question: scheduleKeptLine(card), options: card.options, chosen: optionId }); }} />
  </div>;
}
