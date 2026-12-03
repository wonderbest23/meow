"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { Check, Copy, ExternalLink } from "lucide-react";
import { useAgentRemoteRun } from "../../../components/agent-remote";
import { AppButton } from "../../../components/app-button";
import { FieldLabel, TextField } from "../../../components/app-field";
import { StatusBadge } from "../../../components/status-badge";
import { prepareFields } from "../../../lib/agent/fill";
import { agentBoardHref } from "../../../lib/agent/links";
import { findRecipe } from "../../../lib/agent/recipes";
import { TYPED_MAX } from "../../../lib/agent/typed";
import type { AgentVault, PreparedField, VaultKey } from "../../../lib/agent/types";
import { VAULT_INPUT } from "../../../lib/agent/vault";
import { planDisplayName } from "../../../lib/plan-builder/business-name";
import { AgentFrame, AgentLoading, AgentMissing, BOARD_TITLE } from "./AgentFrame";
import { TaskOutline } from "./AgentBoard";
import styles from "./agent.module.css";
import { useAgentPlan } from "./use-agent-plan";

/*
 * 준비 화면 — 일 한 장. 오늘창업은 넣을 내용만 준비하고, 로그인 · 확인 · 제출은 손님이 그 사이트에서 직접 한다.
 * 서버에서 대신 진행할 수 있는 계정에는 아래 고정 단추가 [서버에서 진행하기](주) · [사이트 열기](보조)로 바뀌고, 누르면 맨 위에 작업 카드가 붙는다.
 * 칸은 prepareFields 순서 그대로: 준비된 값(복사 · 고치기) / 빈 칸(그 자리에서 넣기) / 손님만 넣는 칸(입력칸 없음 — 받지도 저장하지도 않는다).
 */
async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 앱 안 화면 · 예전 브라우저 — 아래 방식으로 */ }
  try {
    const probe = document.createElement("textarea");
    probe.value = text; probe.setAttribute("readonly", ""); probe.style.position = "fixed"; probe.style.opacity = "0";
    document.body.appendChild(probe); probe.select();
    const ok = document.execCommand("copy");
    probe.remove(); return ok;
  } catch { return false; }
}

/** 작업 카드가 붙으면 그 자리로 올린다(아래 고정 단추를 눌렀을 때 본문이 내려가 있을 수 있다). 같은 함수라 붙을 때 한 번만 불린다 */
const reveal = (node: HTMLElement | null) => { node?.scrollIntoView({ block: "start" }); };

/** 빈 칸 · 고치는 칸 — VAULT_INPUT 모양대로(글 · 날짜 · 고르기). 손님만 넣는 칸에는 쓰지 않는다 */
function ValueEditor({ vaultKey, label, current, onSave, onCancel }: { vaultKey: VaultKey; label: string; current: string; onSave: (value: string) => void; onCancel?: () => void }) {
  const input = VAULT_INPUT[vaultKey];
  const [draft, setDraft] = useState(input.kind === "choice" ? "" : current);
  const id = useId();
  if (input.kind === "choice") {
    return <div className={styles.choices} role="group" aria-label={label}>
      {input.choices?.map((choice) => <AppButton key={choice.value} variant={current === choice.value ? "primary" : "secondary"} aria-pressed={current === choice.value} onClick={() => onSave(choice.value)}>{choice.label}</AppButton>)}
      {onCancel && <AppButton variant="text" onClick={onCancel}>그대로 두기</AppButton>}
    </div>;
  }
  const submit = (event: FormEvent) => { event.preventDefault(); if (draft.trim() || onCancel) onSave(draft); };
  return <form className={styles.editor} onSubmit={submit}>
    <FieldLabel htmlFor={id} className={styles.srOnly}>{label}</FieldLabel>
    <TextField id={id} type={input.kind === "date" ? "date" : "text"} value={draft} maxLength={TYPED_MAX} placeholder={input.placeholder} autoComplete="off" onChange={(event) => setDraft(event.target.value)} />
    <AppButton type="submit" variant="secondary" disabled={!draft.trim() && !onCancel}>저장</AppButton>
  </form>;
}

function FieldRow({ field, vault, onSave }: { field: PreparedField; vault: AgentVault; onSave: (key: VaultKey, value: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  async function copy() {
    setCopied(await copyText(field.value) ? "done" : "failed");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(""), 2000);
  }
  const head = <div className={styles.fieldHead}><h3>{field.label}</h3>{field.state === "customer" ? <StatusBadge tone="info">직접 넣어요</StatusBadge> : !field.verified && <StatusBadge tone="neutral">확인 필요</StatusBadge>}</div>;
  const note = field.note ? <p className={styles.note}>{field.note}</p> : null;
  if (field.state === "customer" || !field.vaultKey) return <li className={styles.field} data-field-state="customer">{head}{note}</li>;
  const key = field.vaultKey;
  // 고르기 칸은 저장된 값(home · 간이과세)으로 지금 고른 것을 표시한다 — 화면 글(집(자가 또는 거주지))과 다르다
  const raw = String(vault[key] ?? "");
  if (field.state === "missing" || editing) {
    return <li className={styles.field} data-field-state={field.state}>{head}
      <ValueEditor vaultKey={key} label={field.label} current={raw} onSave={(value) => { onSave(key, value); setEditing(false); }} onCancel={editing ? () => setEditing(false) : undefined} />
      {note}
    </li>;
  }
  return <li className={styles.field} data-field-state="filled">{head}
    <div className={styles.valueRow}>
      <p className={styles.value}>{field.value}</p>
      <AppButton variant="secondary" size="small" onClick={() => void copy()} aria-label={`${field.label} 복사`}>{copied === "done" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied === "done" ? "복사됨" : "복사"}</AppButton>
      <AppButton variant="text" size="small" onClick={() => setEditing(true)} aria-label={`${field.label} 고치기`}>고치기</AppButton>
    </div>
    <span className={styles.srOnly} role="status">{copied === "done" ? `${field.label} 복사됨` : ""}</span>
    {copied === "failed" && <p className={styles.note} role="alert">복사하지 못했어요. 값을 길게 눌러 복사해 주세요.</p>}
    {note}
  </li>;
}

export default function AgentTask() {
  const params = useParams<{ id: string }>();
  const recipe = findRecipe(decodeURIComponent(String(params?.id ?? "")));
  const { plan, loaded, vault, save, saveFailed } = useAgentPlan();
  /* 서버에서 대신 진행 — 기능이 켜져 있고 운영자 계정일 때만 단추가 생긴다(components/agent-remote.tsx). 그 밖에는 이 화면이 그대로다 */
  const remote = useAgentRemoteRun(plan && recipe?.status === "ready" && recipe.mode === "screen" ? { planId: plan.id, recipeId: recipe.id, title: recipe.title } : null);
  if (!loaded) return <AgentLoading title={recipe?.title ?? BOARD_TITLE} />;
  if (!plan) return <AgentFrame title={recipe?.title ?? BOARD_TITLE}><AgentMissing title="사업을 찾지 못했어요" href="/plan?view=all" label="내 사업으로" /></AgentFrame>;
  const board = agentBoardHref(plan.id);
  if (!recipe) return <AgentFrame title={BOARD_TITLE} backHref={board}><AgentMissing title="이 일을 찾지 못했어요" href={board} label="일 목록으로" /></AgentFrame>;
  const subtitle = planDisplayName(plan);
  /* 준비 중인 일 — 주소로 바로 들어와도 안내만. 넣을 값도 사이트 열기도 없다 */
  if (recipe.status !== "ready") {
    return <AgentFrame title={recipe.title} subtitle={subtitle} backHref={board}>
      <div className={styles.scroll}><div className={styles.content}>
        <p className={styles.lead}>{recipe.summary}</p>
        <StatusBadge tone="neutral">준비 중</StatusBadge>
        <TaskOutline recipe={recipe} />
      </div></div>
    </AgentFrame>;
  }
  const fields = prepareFields(recipe, vault);
  const siteName = recipe.site?.name ?? "사이트";
  return <AgentFrame title={recipe.title} subtitle={subtitle} backHref={board}>
    <div className={styles.task}>
      <div className={styles.scroll}><div className={styles.content}>
        {remote.card && <section className={styles.block} aria-label="서버에서 진행" data-agent-remote="run" ref={reveal}>{remote.card}</section>}
        <section className={styles.block} aria-labelledby="agent-how">
          <h2 id="agent-how">이렇게 진행돼요</h2>
          <ol className={styles.steps}>
            <li>오늘창업이 넣을 내용을 준비해요.</li>
            <li>{siteName}에서 직접 로그인해요.</li>
            <li>준비한 내용을 넣고 직접 제출해요.</li>
          </ol>
        </section>
        <section className={styles.block} aria-labelledby="agent-mine">
          <h2 id="agent-mine">직접 누르실 것</h2>
          <ul className={styles.actions}>{recipe.customerActions.map((action) => <li key={action}>{action}</li>)}</ul>
        </section>
        <section className={styles.block} aria-labelledby="agent-fields">
          <h2 id="agent-fields">넣을 내용</h2>
          {fields.some((field) => field.state !== "customer" && !field.verified) && <p className={styles.note}>{`'확인 필요'는 ${siteName} 화면의 칸 이름과 다를 수 있다는 뜻이에요.`}</p>}
          {saveFailed && <p className={styles.note} role="alert">이 기기에 저장하지 못했어요. 화면을 닫으면 넣은 값이 사라져요.</p>}
          <ul className={styles.fields}>{fields.map((field) => <FieldRow key={field.label} field={field} vault={vault} onSave={save} />)}</ul>
          <p className={styles.note}>끝나면 {recipe.done}</p>
        </section>
      </div></div>
      {recipe.site && <div className={styles.bar}>
        {remote.canStart && <AppButton variant="primary" className={styles.open} loading={remote.starting} onClick={() => void remote.start()} data-agent-remote="start">서버에서 진행하기</AppButton>}
        <AppButton as="a" variant={remote.enabled ? "secondary" : "primary"} className={styles.open} href={recipe.site.url} target="_blank" rel="noopener noreferrer" data-agent-open="">{siteName} 열기<ExternalLink size={16} aria-hidden="true" /></AppButton>
        {remote.error && <small role="alert">{remote.error}</small>}
        <small>제출은 {siteName}에서 직접 누르셔야 해요</small>
      </div>}
    </div>
  </AgentFrame>;
}
