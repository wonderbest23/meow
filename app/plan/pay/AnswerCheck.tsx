"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { editableFacts } from "../document/FactEdit";
import { readIntakePayload } from "../chat/intake-ui/model";
import { studioHref } from "../../../lib/plan-builder/studio";
import type { IntakeSnapshot } from "../../../lib/plan-builder/intake-types";
import styles from "./PlanCheckout.module.css";

/*
 * 결제 바로 전 '이 답으로 써요' — 결제한 사업계획서는 AI로 다시 쓰지 않는다(대표 결정 2026-11-30).
 * 그래서 결제 전이 답을 바꿀 수 있는 마지막 때다. 계획서에 들어갈 핵심 답을 보여 주고, 다르면 결제 전에 고치러 가게 한다.
 * 답을 못 불러오면 아무것도 그리지 않는다(결제는 그대로 할 수 있다).
 */
export function AnswerCheck({ planId }: { planId: string }) {
  const [snapshot, setSnapshot] = useState<IntakeSnapshot | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/plan/chat?planId=${encodeURIComponent(planId)}`, { headers: { "x-business-intake": "2" }, cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { const plan = readIntakePayload(data)?.plan; if (alive && plan) setSnapshot(plan); })
      .catch(() => { /* 못 불러오면 그리지 않는다 */ });
    return () => { alive = false; };
  }, [planId]);
  const facts = editableFacts(snapshot);
  if (!snapshot || !facts.length) return null;
  /* 계획서 첫 항목이 있으면 계획서 칸의 노란 값 고치기, 아직 없으면 대화 칸(답 옆 연필)에서 고친다 */
  const fixHref = snapshot.hasDocuments ? studioHref(planId, "plan", { edit: "facts" }) : studioHref(planId, "chat");
  return <section className={styles.answers} aria-labelledby="answer-check-title" data-answer-check>
    <h2 id="answer-check-title">이 답으로 써요</h2>
    <dl>{facts.slice(0, 8).map(fact => <div key={fact.questionId}><dt>{fact.label}</dt><dd>{fact.display}</dd></div>)}</dl>
    <p>결제한 뒤에는 AI로 다시 쓰지 않아요. 글은 직접 고칠 수 있어요.</p>
    <Link href={fixHref} className={styles.answersFix}>결제 전에 답 고치기<ChevronRight size={16} aria-hidden="true" /></Link>
  </section>;
}
