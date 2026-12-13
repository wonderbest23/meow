"use client";

import { useEffect, useRef, useState } from "react";
import { FieldError, FieldLabel, Select, TextArea, TextField } from "../../../components/app-field";
import { TalkSheet } from "../../../components/talk-sheet";
import approval from "../../../components/agent-approval-card.module.css";
import type { TalkApplyCard } from "../../../lib/apply/card";
import { checkApply, type ApplyFieldError, type ApplyMine } from "../../../lib/apply/domain";
import { APPLY_CONSENTS, FIELD_INPUT, fieldsFor, optionName, type ApplyConsent, type ApplyField } from "../../../lib/apply/fields";
import { useT } from "../../../lib/i18n/client";
import type { MessageKey } from "../../../lib/i18n";
import { KeyValue } from "../../../components/talk-key-value";
import { TalkPill } from "../../../components/talk-pill";
import { keyPairs } from "../../../lib/talk/key-values";
import own from "./apply-card.module.css";
import styles from "./talk.module.css";

/*
 * 신청 카드(apply_request · APPLY_REQUEST_ENABLED — lib/apply). 승인 카드 틀 그대로(components/agent-approval-card.module.css).
 *   카드     제목 · 대화에서 채운 칸(이름 — 값) · [신청서 열기](단추는 대화 카드 단추 부품 TalkPill — scripts/talk-card-parts.test.ts 6)
 *   시트     대화에서 채운 칸(확인) → 직접 넣는 칸(이름 · 휴대폰 · …) → 동의 둘(따로 체크) → [신청하기]. 칸 · 순서 · 필수 · 선택지는 표(lib/apply/fields.ts)에서만
 *            누르면 같은 검증(lib/apply/domain.ts checkApply)을 먼저 화면에서 — 서버(/api/apply)가 다시 검증한다
 *   신청 뒤  '신청을 받았어요 · 영업일 2일 안에 연락드려요' + 진행 상태. 상태는 카드에 적지 않고 열 때마다 서버에 묻는다(같은 카드 두 번 = 한 건)
 * AI 를 부르지 않는다. 이름 · 휴대폰 값은 이 화면과 서버 신청 줄에만 있다(대화 기록 · AI 에게는 없다).
 */
type Reply = { ok?: boolean; request?: ApplyMine | null; error?: { code?: string; fields?: Record<string, ApplyFieldError> } };
const EMOJI = { office: "🏢", tax: "🧾" } as const;

export function TalkApply({ card }: { card: TalkApplyCard }) {
  const tr = useT();
  const [mine, setMine] = useState<ApplyMine | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...card.prefill }));
  const [agree, setAgree] = useState<Record<ApplyConsent, boolean>>({ privacy: false, provide: false });
  const [errors, setErrors] = useState<Record<string, ApplyFieldError>>({});
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const pressed = useRef(false);

  // 열 때 한 번 — 이 카드로 이미 냈는지(서버가 정본)
  useEffect(() => {
    let alive = true;
    void fetch(`/api/apply?card=${encodeURIComponent(card.id)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as Reply) : null))
      .then((reply) => { if (alive) setMine(reply?.request ?? null); })
      .catch(() => { if (alive) setMine(null); });
    return () => { alive = false; };
  }, [card.id]);

  const fields = fieldsFor(card.apply);
  const filled = (field: ApplyField) => field.fromChat && Boolean(card.prefill[field.id]);
  const shown = (field: ApplyField, value: string) => (field.type === "select" ? optionName(field, value) ?? tr(`apply.o.${field.id}.${value}` as MessageKey) : value);
  const set = (id: string, value: string) => { setValues((current) => ({ ...current, [id]: value })); setErrors((current) => { const next = { ...current }; delete next[id]; return next; }); };

  // 틀린 칸이 시트 위쪽에 있으면 단추 옆 안내만으로는 안 보인다 — 표 순서로 첫 틀린 칸에 커서를 둔다
  const focusFirst = (bad: Record<string, ApplyFieldError>) => {
    const first = fields.find((field) => bad[field.id]);
    if (first) requestAnimationFrame(() => document.getElementById(`apply-${card.id}-${first.id}`)?.focus());
  };
  const submit = async () => {
    if (pressed.current) return;
    setWhy("");
    const checked = checkApply(card.apply, values, agree, new Date());
    if (!checked.ok) {
      if (checked.code === "fields") { setErrors(checked.fields); setWhy(tr("apply.err.fields")); focusFirst(checked.fields); }
      else if (checked.code === "consent") setWhy(tr("apply.err.consent"));
      return;
    }
    pressed.current = true; setBusy(true);
    const reply: Reply = await fetch("/api/apply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ card: card.id, kind: card.apply, values: checked.values, consents: agree }) })
      .then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch(() => ({}));
    setBusy(false);
    if (reply.ok && reply.request) { setMine(reply.request); setOpen(false); return; }
    pressed.current = false;
    if (reply.error?.fields) { setErrors(reply.error.fields); focusFirst(reply.error.fields); }
    setWhy(tr(reply.error?.code === "daily_limit" ? "apply.err.daily" : reply.error?.code === "consent" ? "apply.err.consent" : reply.error?.code === "fields" ? "apply.err.fields" : "apply.err.failed"));
  };

  const input = (field: ApplyField) => {
    const value = values[field.id] ?? "", error = errors[field.id], id = `apply-${card.id}-${field.id}`;
    const common = { id, value, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined, "data-apply-field": field.id } as const;
    const control = field.type === "select"
      ? <Select {...common} data-size="large" data-shape="round" onChange={(event) => set(field.id, event.target.value)}>
          <option value="">{tr("apply.select")}</option>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{shown(field, option)}</option>)}
        </Select>
      : field.type === "long"
      ? <TextArea {...common} maxLength={field.max} placeholder={tr("apply.h.memo")} onChange={(event) => set(field.id, event.target.value)} />
      : <TextField {...common} data-size="large" data-shape="round" maxLength={field.max} autoComplete={field.autocomplete} inputMode={FIELD_INPUT[field.type].inputMode} type={FIELD_INPUT[field.type].type} placeholder={field.type === "tel" ? tr("apply.h.phone") : field.type === "text" && field.fromChat && !field.autocomplete ? tr(`apply.h.${field.id}` as MessageKey) : undefined} onChange={(event) => set(field.id, event.target.value)} />;
    return <div key={field.id} className={own.field}>
      <FieldLabel htmlFor={id} className={own.label}>{tr(`apply.f.${field.id}` as MessageKey)}{field.required.includes(card.apply) ? null : <span className={own.optional}> · {tr("apply.optional")}</span>}</FieldLabel>
      {control}
      {error ? <FieldError id={`${id}-error`}>{tr(`apply.err.${error}` as MessageKey)}</FieldError> : null}
    </div>;
  };

  const done = Boolean(mine);
  const rows = fields.filter(filled);
  const keys = keyPairs("apply", rows.map((field) => field.id));
  return <div className={styles.run} data-talk-card="apply" data-apply-kind={card.apply} data-apply-state={mine?.state ?? (mine === undefined ? "loading" : "ask")}>
    <div className={approval.card} {...(done ? { "data-answered": "" } : {})}>
      <div className={approval.head}><span className={approval.emoji} aria-hidden="true">{EMOJI[card.apply]}</span><span className={approval.title}>{tr(`apply.title.${card.apply}`)}</span></div>
      {done && mine ? <div className={own.done} data-apply-done="">
        <p className={own.doneTitle}>{tr("apply.done.title")}</p>
        <p className={own.doneLine}>{tr("apply.done.line")}</p>
        <p className={own.state}><span>{tr("apply.state.label")}</span><strong data-apply-status={mine.state}>{tr(`apply.state.${mine.state}`)}</strong></p>
      </div> : <>
        {rows.length ? <div className={approval.body}><dl className={approval.pairs}>
          {rows.map((field) => <div key={field.id}><dt>{tr(`apply.f.${field.id}` as MessageKey)}</dt><dd><KeyValue kind="apply" role="pair" on={keys.has(field.id)}>{shown(field, card.prefill[field.id] ?? "")}</KeyValue></dd></div>)}
        </dl></div> : <p className={own.note}>{tr("apply.card.empty")}</p>}
        <TalkPill className={own.gap} loading={mine === undefined} onClick={() => { setWhy(""); setOpen(true); }} data-apply-open="">{mine === undefined ? tr("apply.loading") : tr("apply.card.open")}</TalkPill>
      </>}
    </div>
    <TalkSheet name="apply" title={tr(`apply.title.${card.apply}`)} open={open} onClose={() => setOpen(false)}>
      <div className={own.sheet}>
        <p className={own.note}>{tr(card.apply === "tax" ? "apply.tax.guard" : "apply.office.note")}</p>
        {card.apply === "tax" ? <p className={own.note}>{tr("apply.tax.free")}</p> : null}
        {rows.length ? <section className={own.group} data-apply-group="check"><h3>{tr("apply.sheet.check")}</h3>{rows.map(input)}</section> : null}
        <section className={own.group} data-apply-group="mine"><h3>{tr("apply.sheet.mine")}</h3>{fields.filter((field) => !filled(field)).map(input)}</section>
        <section className={own.group} data-apply-group="consent">
          {APPLY_CONSENTS.map((name) => <label key={name} className={own.consent}>
            <input type="checkbox" checked={agree[name]} onChange={(event) => { setAgree((current) => ({ ...current, [name]: event.target.checked })); setWhy(""); }} data-apply-consent={name} />
            <span><strong>{name === "provide" ? tr("apply.consent.provide", { to: tr(`apply.to.${card.apply}`) }) : tr(`apply.consent.${name}`)}</strong><small>{tr(name === "privacy" ? "apply.consent.privacyDetail" : card.apply === "tax" ? "apply.consent.provideTax" : "apply.consent.provideOffice")}</small></span>
          </label>)}
        </section>
      </div>
      {/* 안내 줄은 단추와 함께 시트 아래에 붙어 있다 — 시트 중간에 두면 단추 띠에 가려 '눌러도 아무 일 없는' 것처럼 보였다 */}
      <div className={own.actions}>{why ? <p className={approval.why} role="alert" data-apply-why="">{why}</p> : null}<TalkPill loading={busy} onClick={() => void submit()} data-apply-submit="">{busy ? tr("apply.submitting") : tr("apply.submit")}</TalkPill></div>
    </TalkSheet>
  </div>;
}
