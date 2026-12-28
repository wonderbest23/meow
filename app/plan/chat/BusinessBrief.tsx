"use client";

import { useState, type ReactNode } from "react";
import { MessageSquareText, PencilLine } from "lucide-react";
import { currentBusinessDesign, currentNextAction, type CoachField, type CoachState } from "../../../lib/plan-builder/coach";
import { businessDisplayName } from "../../../lib/plan-builder/business-name";
import BriefEditor, { type BriefPatch } from "./BriefEditor";
import { briefTextParts, COACH_FIELD_LABELS, coachFieldDisplay, shownFieldLabel } from "../../../lib/plan-builder/coach-presentation";
import styles from "./page.module.css";
import { StatusBadge } from "../../../components/status-badge";
import { AppButton } from "../../../components/app-button";

function BriefText({ text }: { text: string }) {
  return <>{briefTextParts(text).map((part, index) => part.highlight ? <strong className={styles.keyPhrase} key={index}>{part.text}</strong> : part.text)}</>;
}

export default function BusinessBrief({ coach, changed, onEdit, onSave, onDirty, disabled, actions }: {
  coach: CoachState; changed: CoachField["key"][]; onEdit: (text: string) => void; onSave: (patch: BriefPatch) => Promise<void>; onDirty: (dirty: boolean) => void; disabled?: boolean; actions: ReactNode;
}) {
  const [section, setSection] = useState("intro");
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const design = currentBusinessDesign(coach);
  const nextAction = currentNextAction(coach);
  const sections = [{ id: "intro", label: "사업 소개" }, { id: "product", label: "상품과 고객" }, { id: "money", label: "비용과 운영" }, { id: "action", label: "시작 방법" }];
  const fields = (keys: CoachField["key"][]) => keys.map(key => {
    const field = coach.fields.find(item => item.key === key);
    if (!field) return null;
    return <div key={key} className={`${styles.fact} ${changed.includes(key) ? styles.changed : ""}`}>
      <dt><span className={styles.factLabel}>{shownFieldLabel(COACH_FIELD_LABELS[key])}</span>{field.basis === "user" ? null : <StatusBadge tone="neutral">AI 초안</StatusBadge>}</dt><dd><BriefText text={coachFieldDisplay(field.value)} /></dd>
    </div>;
  });
  if (editing) return <BriefEditor coach={coach} section={section} onDirty={onDirty} onClose={() => setEditing(false)} onSave={async patch => { await onSave(patch); setSaved(true); }} />;
  return <>
    <div className={styles.briefScroll}>
      <div className={styles.briefHeading}><span className={styles.eyebrow}>{coach.stage === "operating" ? "내 사업 개선안" : "내 사업안"}</span><h1 tabIndex={-1}>{businessDisplayName(coach.business.name)}</h1><p>AI가 제안한 초안이에요. 대화로 바꿀 수 있어요.</p></div>
      <p className={styles.sectionCaption}>사업안 확인 순서 <span>{sections.findIndex(item => item.id === section) + 1} / {sections.length}</span></p>
      <nav className={styles.sectionNav} aria-label="사업안 항목">{sections.map((item, index) => <button key={item.id} aria-label={item.label} aria-pressed={section === item.id} onClick={() => setSection(item.id)}><span className={styles.sectionNumber} aria-hidden="true">{index + 1}</span>{item.label}</button>)}</nav>
      {saved && <p role="status" className={styles.note}>저장했어요. 기존 자료에 적용하려면 아래에서 계획서에 반영해 주세요.</p>}
      {section === "action" && coach.directAction?.needsReview && <p className={styles.note}>직접 정한 시작 방법은 보관했어요. 바뀐 사업 정보에 맞는지 확인해 주세요.</p>}
      <section className={styles.briefSection} key={section} aria-label={sections.find(item => item.id === section)?.label}>
        {section === "intro" && <><h2>사업 소개</h2><p className={styles.lead}><BriefText text={design?.startingPlan.scope ?? coach.business.description} /></p><dl>{fields(["problem", "goal"])}</dl>
          {design && <details><summary>추천 이유 · 다른 방법</summary><h3>추천 이유</h3><p>{design.startingPlan.whyThis}</p><h3>원래 아이디어와의 연결</h3><p>{design.startingPlan.connectionToVision}</p>{design.alternatives.map(item => <div key={item.name}><h3>{item.name}</h3><p>{item.scope}</p><p>고려 사항: {item.tradeoff}</p></div>)}</details>}
          {coach.ideaOrigin && <details><summary>처음 이야기한 아이디어</summary><p>{coach.ideaOrigin.text}</p></details>}
        </>}
        {section === "product" && <><h2>무엇을 누구에게 팔까요?</h2><dl>{fields(["customer", "offer", "price", "channel"])}</dl>{design?.startingPlan.notIncluded.length ? <details><summary>이번 상품 제외 항목</summary><ul>{design.startingPlan.notIncluded.map(value => <li key={value}>{value}</li>)}</ul></details> : null}</>}
        {section === "money" && <><h2>얼마나 준비하면 될까요?</h2><dl>{fields(["budget", "setupCost", "cost", "unitCost", "hoursPerWeek", "minutesPerSale", "capacity", "sales", "volume"])}</dl><p className={styles.note}>아직 모르는 비용은 0원이 아니에요. 제안한 금액과 판매 목표는 실제 실적이 아닙니다.</p>{!coach.fields.some(item => ["budget", "cost", "setupCost"].includes(item.key)) && <p>예산이 아직 없어도 괜찮아요. 필요한 비용부터 함께 정리할 수 있어요.</p>}</>}
        {section === "action" && <><h2>먼저 이것 하나만 해보세요</h2>{nextAction ? <><p className={styles.lead}><BriefText text={nextAction.action} /></p><h3>여기까지 하면 돼요</h3><p><BriefText text={nextAction.doneWhen} /></p><details><summary>바로 쓸 수 있는 작업안</summary><blockquote>{nextAction.usableText}</blockquote></details><p className={styles.note}>선택 사항이에요. 하지 않아도 계획서를 만들 수 있어요.</p>{design && <details><summary>아직 확인이 필요한 내용</summary>{design.assumptions.map(item => <div key={item.statement}><h3>{item.statement}</h3><p>{item.howToCheck}</p></div>)}</details>}</> : <p>원하는 시작 방법을 대화로 알려주세요. 할 일 하나부터 정리해드릴게요.</p>}</>}
      </section>
    </div>
    <div className={styles.documentActions}><div className={styles.briefTools} role="group" aria-label="사업안 편집"><AppButton variant="secondary" className={styles.refineAction} disabled={disabled} onClick={() => onEdit(`${sections.find(item => item.id === section)?.label} 내용을 바꾸고 싶어요. `)}><MessageSquareText size={18} aria-hidden="true" />AI와 다듬기</AppButton><AppButton variant="secondary" className={styles.editLink} disabled={disabled} onClick={() => setEditing(true)}><PencilLine size={18} aria-hidden="true" />직접 수정</AppButton></div>{actions}</div>
  </>;
}
