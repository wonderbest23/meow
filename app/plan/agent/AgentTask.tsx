"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";
import { Check, ChevronRight, Copy, ExternalLink } from "lucide-react";
import { useAgentRemoteRun } from "../../../components/agent-remote";
import { AppButton } from "../../../components/app-button";
import { FieldLabel, TextField } from "../../../components/app-field";
import { StatusBadge } from "../../../components/status-badge";
import { displayValue } from "../../../lib/agent/fill";
import { taskFields } from "../../../lib/agent/task-fields";
import { agentBoardHref, agentTaskHref } from "../../../lib/agent/links";
import { sitePressLineKo } from "../../../lib/agent/press-promise";
import { findRecipe, recipeName } from "../../../lib/agent/recipes";
import { TYPED_MAX } from "../../../lib/agent/typed";
import type { AgentRecipe, PreparedField, VaultKey } from "../../../lib/agent/types";
import { VAULT_INPUT } from "../../../lib/agent/vault";
import { planDisplayName } from "../../../lib/plan-builder/business-name";
import { AgentFrame, AgentLoading, AgentMissing, BOARD_TITLE } from "./AgentFrame";
import styles from "./agent.module.css";
import { useAgentPlan } from "./use-agent-plan";

/*
 * 준비 화면 — 일 한 장. 입력 화면이 아니라 "이렇게 넣을게요" 확인 화면이다: 계획서 · 대화에서 알아서 채운 값이 다 채워진 채로 보이고(lib/agent/vault.ts),
 * 짐작한 값에는 작은 '짐작' 표시, 틀린 줄만 [고치기]로 고친다. 빈 입력칸을 늘어놓지 않는다 — 입력칸은 [고치기] · [넣기]를 누른 그 줄에만 열린다.
 * 로그인 · 확인과 표의 손님 몫(결제 · 서명 …)은 손님이 그 사이트에서 직접 한다. 정부 사이트는 제출까지 — 단추 아래 한 줄은 lib/agent/press-promise.ts sitePressLineKo 가 만든다.
 * 서버에서 대신 진행할 수 있는 계정에는 아래 고정 단추가 [서버에서 진행하기](주) · [사이트 열기](보조)로 바뀌고, 누르면 화면 전체 팝업이 뜨고 맨 위에 작은 작업 카드가 남는다.
 * 칸은 prepareFields 순서 그대로: 값(복사 · 고치기) / 사이트에서 직접 고르는 칸 · 해당 없는 칸 · 빈 칸(안내 한 줄 + 넣기) / 손님만 넣는 칸(입력칸 없음 — 받지도 저장하지도 않는다).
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

/** 고치는 칸 — [고치기] · [넣기]를 누른 줄에만 열린다. VAULT_INPUT 모양대로(글 · 날짜 · 고르기). 손님만 넣는 칸에는 쓰지 않는다 */
function ValueEditor({ vaultKey, label, current, onSave, onCancel }: { vaultKey: VaultKey; label: string; current: string; onSave: (value: string) => void; onCancel: () => void }) {
  const input = VAULT_INPUT[vaultKey];
  const [draft, setDraft] = useState(input.kind === "choice" ? "" : current);
  const id = useId();
  if (input.kind === "choice") {
    return <div className={styles.choices} role="group" aria-label={label}>
      {input.choices?.map((choice) => <AppButton key={choice.value} variant={current === choice.value ? "primary" : "secondary"} aria-pressed={current === choice.value} onClick={() => onSave(choice.value)}>{choice.label}</AppButton>)}
      <AppButton variant="text" onClick={onCancel}>그대로 두기</AppButton>
    </div>;
  }
  const submit = (event: FormEvent) => { event.preventDefault(); onSave(draft); };
  return <form className={styles.editor} onSubmit={submit}>
    <FieldLabel htmlFor={id} className={styles.srOnly}>{label}</FieldLabel>
    <TextField id={id} type={input.kind === "date" ? "date" : "text"} value={draft} maxLength={TYPED_MAX} placeholder={input.placeholder} autoComplete="off" autoFocus onChange={(event) => setDraft(event.target.value)} />
    <AppButton type="submit" variant="secondary">저장</AppButton>
    <AppButton variant="text" onClick={onCancel}>취소</AppButton>
  </form>;
}

/** 값이 없는 줄 — 문장으로 타이르지 않고 이름 옆 표(필수 · 선택)와 두 글자 상태로만(2026-12-29 화면 점검: 주소가 빠진 것이 문장에 묻혔다) */
const emptyLine = (field: PreparedField, siteName: string) => (field.state === "na" ? "해당 없음" : field.state === "site" ? `${siteName}에서 골라 주세요` : "미입력");

/** 이름 옆 표 하나 — 누가 넣는 칸인지, 비었으면 꼭 넣어야 하는지, 채웠으면 짐작인지 */
function fieldTag(field: PreparedField, siteName: string): { tone: "info" | "neutral" | "warning"; text: string } | null {
  if (field.state === "customer") return field.bySite ? { tone: "neutral", text: `${siteName} 자동 입력` } : { tone: "info", text: "직접 입력" };
  if (field.state === "na") return null;
  // 사이트에서 고르는 칸(주소 찾기)은 시작을 막지 않아 optional 로 오지만, 신청에는 꼭 있어야 한다
  if (field.state !== "filled") return field.optional && field.state !== "site" ? { tone: "neutral", text: "선택" } : { tone: "warning", text: "필수" };
  return field.basis === "guess" ? { tone: "neutral", text: "추정" } : null;
}

/* beforeHref: 값이 아직 없을 때 먼저 할 수 있는 열린 일의 화면(사업장 주소 → 소호오피스 찾기). 없으면 그리지 않는다 */
function FieldRow({ field, siteName, onSave, beforeHref }: { field: PreparedField; siteName: string; onSave: (key: VaultKey, value: string) => void; beforeHref?: string | null }) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  async function copy() {
    setCopied(await copyText(field.value) ? "done" : "failed");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(""), 2000);
  }
  const tag = fieldTag(field, siteName);
  const head = <div className={styles.fieldHead}><h3>{field.label}</h3>{tag && <StatusBadge tone={tag.tone}>{tag.text}</StatusBadge>}</div>;
  const note = field.note && field.state !== "site" ? <p className={styles.note}>{field.note}</p> : null;
  if (field.state === "customer" || !field.vaultKey) return <li className={styles.field} data-field-state="customer">{head}{note}</li>;
  const key = field.vaultKey;
  if (editing) {
    // 고르기 칸은 저장된 값(home · 간이과세)으로 지금 고른 것을 표시한다 — 화면 글(집(자가 또는 거주지))과 다르다
    return <li className={styles.field} data-field-state={field.state} data-field-editing="">{head}
      <ValueEditor vaultKey={key} label={field.label} current={field.raw} onSave={(value) => { onSave(key, value); setEditing(false); }} onCancel={() => setEditing(false)} />
      {note}
    </li>;
  }
  if (field.state !== "filled") {
    return <li className={styles.field} data-field-state={field.state}>{head}
      <div className={styles.valueRow}>
        <p className={styles.empty}>{emptyLine(field, siteName)}</p>
        <AppButton variant="text" size="small" onClick={() => setEditing(true)} aria-label={`${field.label} 입력`} data-field-edit="">입력</AppButton>
      </div>
      {beforeHref && field.before && <AppButton variant="text" size="small" className={styles.before} href={beforeHref} data-field-before="">{field.before.text}<ChevronRight size={16} aria-hidden="true" /></AppButton>}
    </li>;
  }
  return <li className={styles.field} data-field-state="filled" data-field-basis={field.basis}>{head}
    <div className={styles.valueRow}>
      <p className={styles.value}>{displayValue(field)}</p>
      <AppButton variant="secondary" size="small" onClick={() => void copy()} aria-label={`${field.label} 복사`}>{copied === "done" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied === "done" ? "복사됨" : "복사"}</AppButton>
      <AppButton variant="text" size="small" onClick={() => setEditing(true)} aria-label={`${field.label} 수정`} data-field-edit="">수정</AppButton>
    </div>
    <span className={styles.srOnly} role="status">{copied === "done" ? `${field.label} 복사됨` : ""}</span>
    {copied === "failed" && <p className={styles.note} role="alert">복사하지 못했어요. 값을 길게 눌러 복사해 주세요.</p>}
    {note}
  </li>;
}

/** 준비 중인 일 — 손님이 직접 누를 것과 끝나면 받는 것만(해 준다는 말은 하지 않는다) */
function TaskOutline({ recipe }: { recipe: AgentRecipe }) {
  return <dl className={styles.outline}>
    <div><dt>직접 할 일</dt><dd>{recipe.customerActions.length ? recipe.customerActions.join(" · ") : "없음"}</dd></div>
    <div><dt>완료 결과</dt><dd>{recipe.done}</dd></div>
  </dl>;
}

export default function AgentTask() {
  const params = useParams<{ id: string }>();
  const recipe = findRecipe(decodeURIComponent(String(params?.id ?? "")));
  const { plan, loaded, meta, save, saveFailed } = useAgentPlan();
  /* 서버에서 대신 진행 — 기능이 켜져 있고 운영자 계정일 때만 단추가 생긴다(components/agent-remote.tsx). 그 밖에는 이 화면이 그대로다 */
  const remote = useAgentRemoteRun(plan && recipe?.status === "ready" && recipe.mode === "screen" ? { planId: plan.id, recipeId: recipe.id, title: recipe.title } : null);
  const title = recipe ? recipeName(recipe) : BOARD_TITLE;
  if (!loaded) return <AgentLoading title={title} />;
  if (!plan) return <AgentFrame title={title}><AgentMissing title="사업을 찾지 못했어요" href="/plan?view=all" label="내 사업으로" /></AgentFrame>;
  const board = agentBoardHref(plan.id);
  if (!recipe) return <AgentFrame title={BOARD_TITLE} backHref={board}><AgentMissing title="이 일을 찾지 못했어요" href={board} label="일 목록으로" /></AgentFrame>;
  const subtitle = planDisplayName(plan);
  /* 준비 중인 일 — 주소로 바로 들어와도 안내만. 넣을 값도 사이트 열기도 없다 */
  if (recipe.status !== "ready") {
    return <AgentFrame title={title} subtitle={subtitle} backHref={board}>
      <div className={styles.scroll}><div className={styles.content}>
        <StatusBadge tone="neutral">준비 중</StatusBadge>
        <TaskOutline recipe={recipe} />
      </div></div>
    </AgentFrame>;
  }
  // 칸 = 대화의 작업 카드 줄과 같은 한 길(lib/agent/task-fields.ts) — 같은 칸은 같은 값 · 같은 짐작 표시
  const fields = taskFields(recipe, plan, meta);
  const siteName = recipe.site?.name ?? "사이트";
  return <AgentFrame title={title} subtitle={subtitle} backHref={board}>
    <div className={styles.task}>
      <div className={styles.scroll}><div className={styles.content}>
        {remote.card && <section className={styles.block} aria-label="서버에서 진행" data-agent-remote="run" ref={reveal}>{remote.card}</section>}
        <section className={styles.block} aria-labelledby="agent-fields">
          <h2 id="agent-fields">입력 내용</h2>
          {saveFailed && <p className={styles.note} role="alert">이 기기에 저장하지 못했어요. 화면을 닫으면 고친 값이 사라져요.</p>}
          <ul className={styles.fields}>{fields.map((field) => <FieldRow key={field.label} field={field} siteName={siteName} onSave={save} beforeHref={field.before && findRecipe(field.before.recipeId)?.status === "ready" ? agentTaskHref(field.before.recipeId, plan.id) : null} />)}</ul>
        </section>
      </div></div>
      {recipe.site && <div className={styles.bar}>
        {remote.canStart && <AppButton variant="primary" className={styles.open} loading={remote.starting} onClick={() => void remote.start()} data-agent-remote="start">서버에서 진행하기</AppButton>}
        <AppButton as="a" variant={remote.enabled ? "secondary" : "primary"} className={styles.open} href={recipe.site.url} target="_blank" rel="noopener noreferrer" data-agent-open="">{siteName} 열기<ExternalLink size={16} aria-hidden="true" /></AppButton>
        {remote.error && <small role="alert">{remote.error}</small>}
        <small>{sitePressLineKo(recipe.site, siteName)}</small>
      </div>}
    </div>
  </AgentFrame>;
}
