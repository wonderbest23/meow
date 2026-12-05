"use client";

import { useState } from "react";
import { APPROVAL_DECLINE, approvalStatusPair, cleanApprovalPairs, type ApprovalPair } from "../lib/agent/run/approval";
import styles from "./agent-approval-card.module.css";

/*
 * 승인 카드(자율 채팅 /plan/talk) — 참고 앱 화면을 재서 만든 명세(저장소 밖 명세 09 「승인 카드 실측 2026-12-04」)의 [실측] · [본 것]만 그린다.
 *   카드(흰 바탕 · 테두리 없음 · 옅은 그림자 · 안쪽 18)
 *     머리줄   이모지(23) + 일 이름(굵게 17 · 짧은 명사구 — 손님 원래 문장이 아니다)
 *     주소     사이트 주소 한 줄(회색 15 · 제목 아래 7)
 *     본문     왼쪽 서버 화면 썸네일 94×94(r12 · 옅은 회색 선) · 오른쪽(16 띄움) 이름–값 목록(이름 회색 15 · 값 검정 16 · 쌍 사이 10) — 끝 줄은 '상태'
 *     단추     반반 · 사이 8 · 높이 48 알약. 왼쪽 '취소'(옅은 회색 바탕 · 빨간 글자 · 보통 굵기 17) · 오른쪽 동사 한 단어(검정 바탕 · 흰 글자 굵게 17)
 *   질문은 카드 안이 아니라 카드 **다음** 말풍선(questionClassName — 대화의 AI 답 모양).
 *   상태 알약('답 기다리는 중') · '화면 보기' 글자 단추 · 파란 테두리는 없다.
 *   답한 뒤: 카드 바탕이 옅은 회색, 고른 단추에 '✓'. 실행 단추는 늘 짙은 회색 바탕 흰 글자, [취소]는 골랐으면 옅은 빨강 · 안 골랐으면 흰 바탕 빨간 글자(명세 10 §12-25) — 둘 다 더는 못 누른다(내용은 접히지 않고 그대로).
 *   손님 말풍선은 부르는 쪽(대화 화면)이 자동으로 하나 더한다(approval.ts approvalSaid).
 * 이름–값은 그리기 전에 한 번 더 거른다(cleanApprovalPairs — 비밀번호 · 인증번호 · 카드 모양 값은 보이지 않는다). 작업 서버가 손님 기기로 바로 보내는 상태에도 같은 둑.
 * 실측이 없는 것(썸네일을 눌렀을 때 · 카드가 여럿일 때 · 만료)은 새로 짓지 않았다.
 */
export type ApprovalChoice = "approve" | "decline";
export type ApprovalView = { title: string; emoji?: string; site?: string; thumb?: string; pairs?: ApprovalPair[]; verb: string; question: string };
export type ApprovalAnswer = { ok: true } | { ok: false; why: string };

export function AgentApprovalCard({ view, chosen: given = null, onAnswer, onDone, questionClassName }: {
  view: ApprovalView;
  /** 이미 답한 카드(대화 기록) — 단추 없이 답한 모양으로만 */
  chosen?: ApprovalChoice | null;
  /** 살아 있는 카드 — 누르면 곧바로 답한 모양, 서버가 받지 못했으면 되돌리고 까닭 한 줄 */
  onAnswer?: (choice: ApprovalChoice) => Promise<ApprovalAnswer>;
  /** 서버가 답을 받았다 — 부르는 쪽이 이 카드를 대화 기록에 남기고 손님 말풍선을 더한다 */
  onDone?: (choice: ApprovalChoice) => void;
  questionClassName?: string;
}) {
  const [sent, setSent] = useState<ApprovalChoice | null>(null);
  const [why, setWhy] = useState("");
  const chosen = given ?? sent;
  // '상태 · ○○ 전 대기 중' 줄 — 승인한 카드에는 없고(12-25 · registry doc10/12-25/pairs.statusPair), 거절한 카드에는 남는다(12-9-b · doc10/12-9/pairs.statusPairAfterDecline)
  const pairs = cleanApprovalPairs(view.pairs);
  const rows = chosen === "approve" ? pairs : [...pairs, approvalStatusPair(view.verb)];

  async function answer(choice: ApprovalChoice) {
    if (chosen || !onAnswer) return;
    setSent(choice); setWhy("");
    const result = await onAnswer(choice).catch((): ApprovalAnswer => ({ ok: false, why: "연결이 고르지 않아 답을 전하지 못했어요. 다시 눌러 주세요." }));
    if (!result.ok) { setSent(null); setWhy(result.why); return; }
    onDone?.(choice);
  }

  const mark = (choice: ApprovalChoice) => (chosen === choice ? <span aria-hidden="true">✓ </span> : null);
  return <>
    <section className={styles.card} data-agent-approval="" data-agent-request="approve" data-answered={chosen ? "" : undefined} aria-label={view.title}>
      <header className={styles.head}>
        {view.emoji && <span className={styles.emoji} aria-hidden="true">{view.emoji}</span>}
        <strong className={styles.title}>{view.title}</strong>
      </header>
      {view.site && <p className={styles.site} data-agent-approval-site="">{view.site}</p>}
      <div className={styles.body}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {/* 답한 뒤 썸네일은 흐린 빈 틀(12-25-b · c — registry doc10/12-25/thumbnail.afterTap) */}
        {view.thumb && <img className={styles.thumb} src={view.thumb} alt={chosen ? "" : "입력된 화면"} width={94} height={94} draggable={false} data-agent-approval-thumb="" data-agent-approval-thumb-blurred={chosen ? "" : undefined} />}
        <dl className={styles.pairs} data-agent-approval-pairs="">
          {rows.map((row) => <div key={row.name}><dt>{row.name}</dt><dd>{row.value}</dd></div>)}
        </dl>
      </div>
      <div className={styles.buttons}>
        <button type="button" className={styles.no} disabled={Boolean(chosen)} data-chosen={chosen === "decline" ? "" : undefined} data-agent-answer="decline" onClick={() => void answer("decline")}>{mark("decline")}{APPROVAL_DECLINE}</button>
        <button type="button" className={styles.yes} disabled={Boolean(chosen)} data-chosen={chosen === "approve" ? "" : undefined} data-agent-answer="approve" onClick={() => void answer("approve")}>{mark("approve")}{view.verb}</button>
      </div>
      {why && <p className={styles.why} role="alert">{why}</p>}
    </section>
    <p className={questionClassName} data-agent-approval-question="">{view.question}</p>
  </>;
}
