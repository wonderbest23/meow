"use client";

import { useRef, useState } from "react";
import { APPROVAL_DECLINE, approvalLink, cleanApprovalPairs, type ApprovalPair } from "../lib/agent/run/approval";
import { approvalTag } from "../lib/talk/card-text";
import { CardTitle } from "./card-tag";
import { KeyValue } from "./talk-key-value";
import { keyPairs } from "../lib/talk/key-values";
import { answerApproval, type ApprovalAnswer, type ApprovalChoice } from "../lib/agent/run/approval-answer";
import styles from "./agent-approval-card.module.css";

/*
 * 승인 카드(자율 채팅 /plan/talk) — 참고 앱 화면을 재서 만든 명세(저장소 밖 명세 09 「승인 카드 실측 2026-12-04」)의 [실측] · [본 것]만 그린다.
 *   카드(흰 바탕 · 테두리 없음 · 옅은 그림자 · 안쪽 18)
 *     머리줄   이모지(23) + 일 이름(굵게 17 · 짧은 명사구 — 손님 원래 문장이 아니다)
 *     주소     사이트 주소 한 줄(회색 15 · 제목 아래 7)
 *     본문     왼쪽 서버 화면 썸네일 94×94(r12 · 옅은 회색 선) · 오른쪽(16 띄움) 이름–값 목록(이름 회색 15 · 값 검정 16 · 쌍 사이 10).
 *              예전 끝 줄 '상태'(실측)는 2026-12-11 사장님 결정('상태는 제목 옆 작은 표' · '가독성이 떨어지잖아')으로 제목 옆 작은 표가 됐다 — 답하기 전 'OO 전'(아직 하지 않았다는 안전 뜻),
 *              답한 뒤에는 표 없음(단추의 ✓ 가 상태). 표 글은 data/talk/card-text.json status.approval(lib/talk/card-text.ts approvalTag)
 *     링크     본문 아래 원본 주소 한 줄(파란 #1169E5 밑줄 16 — 실측 2026-12-06 상황 2-나). 주소 줄이 웹 주소일 때만(approval.ts approvalLink — 전화 카드는 없음)
 *     단추     반반 · 사이 8 · 높이 48 알약. 왼쪽 '취소'(옅은 회색 바탕 · 빨간 글자 · 보통 굵기 17) · 오른쪽 동사 한 단어(검정 바탕 · 흰 글자 굵게 17)
 *   질문은 카드 안이 아니라 카드 **다음** 말풍선(questionClassName — 대화의 AI 답 모양).
 *   상태 알약('답 기다리는 중') · '화면 보기' 글자 단추 · 파란 테두리는 없다.
 *   답한 뒤: 카드 바탕이 옅은 회색, 고른 단추에 '✓'. 색은 (단추 역할 × 고름) 네 칸 실측 그대로(CSS 머리말) — 실행 단추는 고르든 안 고르든 짙은 회색, [취소]는 골랐으면 옅은 빨강 · 안 골랐으면 흰 바탕 빨간 글자. 둘 다 더는 못 누른다(내용은 접히지 않고 그대로).
 *   손님 말풍선은 부르는 쪽(대화 화면)이 자동으로 하나 더한다(approval.ts approvalSaid).
 * 이름–값은 그리기 전에 한 번 더 거른다(cleanApprovalPairs — 비밀번호 · 인증번호 · 카드 모양 값은 보이지 않는다). 작업 서버가 손님 기기로 바로 보내는 상태에도 같은 둑.
 * 실측이 없는 것(썸네일을 눌렀을 때 · 카드가 여럿일 때 · 만료)은 새로 짓지 않았다.
 */
export type { ApprovalAnswer, ApprovalChoice };
export type ApprovalView = { title: string; emoji?: string; site?: string; thumb?: string; pairs?: ApprovalPair[]; verb: string; question: string; /** 집중 값 표의 종류(data/talk/card-text.json emphasis) — 전화 카드는 "call"(번호 · 상대), 나머지는 승인(돈 · 받는 곳 칸) */ keyKind?: "approval" | "call" };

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
  // 누른 순간의 답 — 다시 그리기 전에 온 두 번째 누름도 막는다(답 순서는 approval-answer.ts 하나)
  const live = useRef<ApprovalChoice | null>(null);
  const chosen = given ?? sent;
  const rows = cleanApprovalPairs(view.pairs);
  const tag = approvalTag(view.verb, Boolean(chosen));
  const link = approvalLink(view.site);
  const kind = view.keyKind ?? "approval";
  const keys = keyPairs(kind, rows.map((row) => row.name));

  const answer = (choice: ApprovalChoice) => answerApproval(choice, { chosen: given ?? live.current, send: onAnswer, show: (shown) => { live.current = shown; setSent(shown); }, why: setWhy, done: onDone });

  const mark = (choice: ApprovalChoice) => (chosen === choice ? <span aria-hidden="true">✓ </span> : null);
  return <>
    <section className={styles.card} data-agent-approval="" data-agent-request="approve" data-answered={chosen ? "" : undefined} aria-label={view.title}>
      <header className={styles.head}>
        {view.emoji && <span className={styles.emoji} aria-hidden="true">{view.emoji}</span>}
        <strong className={styles.title} data-card-title=""><CardTitle title={view.title} tag={tag} kind="approval" state="waiting" /></strong>
      </header>
      {view.site && <p className={styles.site} data-agent-approval-site=""><KeyValue kind={kind} role="site">{view.site}</KeyValue></p>}
      {view.thumb || rows.length ? <div className={styles.body}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {view.thumb && <img className={styles.thumb} src={view.thumb} alt="입력된 화면" width={94} height={94} draggable={false} data-agent-approval-thumb="" />}
        {rows.length ? <dl className={styles.pairs} data-agent-approval-pairs="">
          {rows.map((row) => <div key={row.name}><dt>{row.name}</dt><dd><KeyValue kind={kind} role="pair" on={keys.has(row.name)}>{row.value}</KeyValue></dd></div>)}
        </dl> : null}
      </div> : null}
      {link && <a className={styles.link} href={link} target="_blank" rel="noopener noreferrer" data-agent-approval-link="">{link}</a>}
      <div className={styles.buttons}>
        <button type="button" className={styles.no} disabled={Boolean(chosen)} data-chosen={chosen === "decline" ? "" : undefined} data-agent-answer="decline" onClick={() => void answer("decline")}>{mark("decline")}{APPROVAL_DECLINE}</button>
        <button type="button" className={styles.yes} disabled={Boolean(chosen)} data-chosen={chosen === "approve" ? "" : undefined} data-agent-answer="approve" onClick={() => void answer("approve")}>{mark("approve")}{view.verb}</button>
      </div>
      {why && <p className={styles.why} role="alert">{why}</p>}
    </section>
    <p className={questionClassName} data-agent-approval-question="">{view.question}</p>
  </>;
}
