"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { AnswerResult } from "./agent-request-card";
import styles from "./agent-choice-card.module.css";
import { KeyValue } from "./talk-key-value";
import { useRowLine } from "./use-row-line";
import type { KeyMark } from "../lib/talk/key-values";

/*
 * 선택지 카드(자율 채팅) — 참고 앱 화면을 재서 그대로 그린다(저장소 밖 명세 10 §4-2). 실측에 없는 것은 새로 만들지 않는다.
 *   회색 묶음 안에 질문(카드 안 — 승인 카드와 다르다) + 번호 칸이 붙은 흰 줄들. 확인 단추 · 다른 단추가 없다.
 *   누르면 곧바로 고른 것이 되고(onChoose — 서버가 못 받았으면 되돌리고 까닭 한 줄을 그 보기 줄 아래에), 받아지면 onDone → 부르는 쪽이 손님 말풍선(고른 보기 글)을 붙이고 이 카드를 대화 기록으로 남긴다.
 *   고른 뒤: 고른 줄만 흰 + 오른쪽 ✓, 나머지 줄은 흐려지고 더는 못 누른다.
 * chosen 을 주면 이미 고른 모양(대화 기록에 남은 카드)으로만 그린다.
 */
export type ChoiceOption = { id: string; label: string };
/** head — 질문 문장 대신 제목(이름) + 작은 줄(언제)(예약 카드 — 2026-12-11 사장님 '가독성': '‘매출 정리’ — 매주 월요일 오전 9시에 할까요?' 한 문장이 375 에서 두 줄이었다) */
export type ChoiceView = { question: string; options: ChoiceOption[]; head?: { title: string; line: string; /** 작은 줄이 집중 값이면 그 표의 종류 · 역할(예약 카드의 때 — data/talk/card-text.json emphasis) */ key?: KeyMark } };

export function AgentChoiceCard({ view, chosen, onChoose, onDone }: { view: ChoiceView; chosen?: string; onChoose?(optionId: string): Promise<AnswerResult>; onDone?(optionId: string): void }) {
  const [mine, setMine] = useState<string | null>(null);
  const why = useRowLine();
  const picked = chosen ?? mine;

  async function choose(optionId: string) {
    if (picked || !onChoose) return;
    // 누르는 즉시 고른 모양 — 서버가 받지 못했으면 되돌리고 까닭을 그 보기 줄 바로 아래에 보인다(카드 끝이 아니다 · scripts/rule-row-action-feedback.test.ts)
    setMine(optionId); why.clear();
    const result = await onChoose(optionId).catch((): AnswerResult => ({ ok: false, why: "연결이 고르지 않아 답을 전하지 못했어요. 다시 눌러 주세요." }));
    if (!result.ok) { setMine(null); why.say(optionId, result.why); return; }
    onDone?.(optionId);
  }

  return <section className={styles.card} data-agent-choice="" data-agent-request="choice" data-answered={picked ? "" : undefined}>
    {view.head ? <p className={styles.question} data-choice-head=""><strong className={styles.headTitle}>{view.head.title}</strong>{view.head.line ? <small className={styles.headLine}>{view.head.key ? <KeyValue kind={view.head.key.kind} role={view.head.key.role}>{view.head.line}</KeyValue> : view.head.line}</small> : null}</p>
      : <p className={styles.question}>{view.question}</p>}
    <ol className={styles.rows}>
      {view.options.map((option, index) => <li key={option.id}>
        <button type="button" disabled={Boolean(picked)} data-chosen={picked === option.id ? "" : undefined} data-agent-choice-option={option.id} onClick={() => void choose(option.id)}>
          <span className={styles.no} aria-hidden="true">{index + 1}</span>
          <span className={styles.label}>{option.label}</span>
          {picked === option.id && <Check className={styles.check} size={20} aria-label="선택됨" />}
        </button>
        {why.at(option.id) && <p className={styles.why} role="alert">{why.at(option.id)}</p>}
      </li>)}
    </ol>
  </section>;
}
