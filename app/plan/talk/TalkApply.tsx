"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FieldError, FieldLabel, Select, TextArea, TextField } from "../../../components/app-field";
import { TalkSheet } from "../../../components/talk-sheet";
import approval from "../../../components/agent-approval-card.module.css";
import type { TalkApplyCard } from "../../../lib/apply/card";
import { checkApply, type ApplyFieldError, type ApplyMine } from "../../../lib/apply/domain";
import { APPLY_CONSENTS, FIELD_INPUT, fieldsFor, optionName, sheetGroups, SUMMARY_JOIN, summaryLines, type ApplyConsent, type ApplyField } from "../../../lib/apply/fields";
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
 *   시트     접힌 채로 한 화면(2026-12-22 사장님: 신청서가 복잡하고 과정이 어려워 보인다 — 그전에는 칸 12개 · 2.3 화면). 위에서 아래로:
 *              요약 상자(대화에서 채운 값 두 줄 — [바꾸기]를 누르면 그 칸들이 상자 아래 입력칸으로) → 꼭 받는 칸(이름 · 휴대폰) → 접힌 '더 적어 두기 · 선택'(나머지 칸)
 *              → 동의('모두 동의' + 동의마다 따로 체크 · [보기]를 누르면 그 줄 아래 자세한 글) → 안내 줄 → 아래에 붙은 [신청하기]
 *            세 묶음과 칸 · 순서 · 필수 · 선택지는 표(lib/apply/fields.ts — sheetGroups)에서만 받는다. 여기에 칸 이름을 적지 않는다
 *            펼침 줄은 단추가 아니라 <details> / <summary> — 접힌 묶음의 칸은 그리지 않고, 그 안 칸에 잘못이 있으면 저절로 펼쳐 커서를 둔다
 *            누르면 같은 검증(lib/apply/domain.ts checkApply)을 먼저 화면에서 — 서버(/api/apply)가 다시 검증한다
 *   신청 뒤  '신청을 받았어요 · 영업일 2일 안에 연락드려요' + 진행 상태. 상태는 카드에 적지 않고 열 때마다 서버에 묻는다(같은 카드 두 번 = 한 건)
 * AI 를 부르지 않는다. 이름 · 휴대폰 값은 이 화면과 서버 신청 줄에만 있다(대화 기록 · AI 에게는 없다).
 * 규칙 시험: scripts/apply-request.test.ts(2 · 3 · 13) · 화면 규칙: scripts/ui-rules.d/apply-sheet-simple.mjs
 */
type Reply = { ok?: boolean; request?: ApplyMine | null; error?: { code?: string; fields?: Record<string, ApplyFieldError> } };
const EMOJI = { office: "🏢", tax: "🧾" } as const;

export function TalkApply({ card }: { card: TalkApplyCard }) {
  const tr = useT();
  const [mine, setMine] = useState<ApplyMine | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...card.prefill }));
  const [agree, setAgree] = useState<Record<ApplyConsent, boolean>>({ privacy: false, provide: false });
  // 시트의 접힌 묶음 둘 — 요약 상자의 [바꾸기] · '더 적어 두기'
  const [edit, setEdit] = useState(false);
  const [more, setMore] = useState(false);
  const [errors, setErrors] = useState<Record<string, ApplyFieldError>>({});
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const pressed = useRef(false);
  // 커서를 둘 잘못 칸 — 접힌 묶음을 펼친 그림이 끝난 뒤에 둔다(그 전에는 칸이 아직 없다)
  const cursor = useRef("");

  // 열 때 한 번 — 이 카드로 이미 냈는지(서버가 정본)
  useEffect(() => {
    let alive = true;
    void fetch(`/api/apply?card=${encodeURIComponent(card.id)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as Reply) : null))
      .then((reply) => { if (alive) setMine(reply?.request ?? null); })
      .catch(() => { if (alive) setMine(null); });
    return () => { alive = false; };
  }, [card.id]);
  useEffect(() => {
    if (!cursor.current) return;
    const field = document.getElementById(`apply-${card.id}-${cursor.current}`);
    cursor.current = "";
    // 시트 가운데로 옮긴다 — 아래에 붙은 단추 띠 밑에 놓인 칸은 focus() 만으로는 가려진 채 남는다(크롬 실측 2026-12-22 · 화면 규칙 apply-sheet-simple ⑦)
    field?.focus();
    field?.scrollIntoView({ block: "center" });
  });

  const fields = fieldsFor(card.apply);
  const groups = sheetGroups(card.apply, card.prefill);
  const shown = (field: ApplyField, value: string) => (field.type === "select" ? optionName(field, value) ?? tr(`apply.o.${field.id}.${value}` as MessageKey) : value);
  // 요약 두 줄은 시트의 지금 값으로 — [바꾸기]에서 고치면 요약도 따라 바뀐다
  const lines = summaryLines(groups.known, (field) => (values[field.id] ? shown(field, values[field.id]!) : ""));
  const set = (id: string, value: string) => { setValues((current) => ({ ...current, [id]: value })); setErrors((current) => { const next = { ...current }; delete next[id]; return next; }); };
  // 펼침 줄(<summary>)은 누르면 상태만 바꾼다 — 브라우저가 스스로 여닫지 않고 그림은 상태 하나를 따른다(잘못 칸 때문에 저절로 펼칠 때와 같은 길)
  const flip = (turn: (next: (on: boolean) => boolean) => void) => (event: { preventDefault(): void }) => { event.preventDefault(); turn((on) => !on); };
  const all = APPLY_CONSENTS.every((name) => agree[name]);
  const agreeAll = (on: boolean) => { setAgree(Object.fromEntries(APPLY_CONSENTS.map((name) => [name, on])) as Record<ApplyConsent, boolean>); setWhy(""); };
  const consentLine = (name: ApplyConsent) => (name === "provide" ? tr("apply.consent.provide", { to: tr(`apply.to.${card.apply}`) }) : tr(`apply.consent.${name}`));

  // 잘못 칸이 접힌 묶음 안에 있으면 그 묶음을 펼치고, 표 순서로 첫 잘못 칸에 커서를 둔다 — 단추 옆 안내만으로는 어느 칸인지 안 보인다
  const reveal = (bad: Record<string, ApplyFieldError>) => {
    if (groups.known.some((field) => bad[field.id])) setEdit(true);
    if (groups.more.some((field) => bad[field.id])) setMore(true);
    cursor.current = fields.find((field) => bad[field.id])?.id ?? "";
  };
  const submit = async () => {
    if (pressed.current) return;
    setWhy("");
    const checked = checkApply(card.apply, values, agree, new Date());
    if (!checked.ok) {
      if (checked.code === "fields") { setErrors(checked.fields); setWhy(tr("apply.err.fields")); reveal(checked.fields); }
      else if (checked.code === "consent") setWhy(tr("apply.err.consent"));
      return;
    }
    pressed.current = true; setBusy(true);
    const reply: Reply = await fetch("/api/apply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ card: card.id, kind: card.apply, values: checked.values, consents: agree }) })
      .then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch(() => ({}));
    setBusy(false);
    if (reply.ok && reply.request) { setMine(reply.request); setOpen(false); return; }
    pressed.current = false;
    if (reply.error?.fields) { setErrors(reply.error.fields); reveal(reply.error.fields); }
    setWhy(tr(reply.error?.code === "daily_limit" ? "apply.err.daily" : reply.error?.code === "consent" ? "apply.err.consent" : reply.error?.code === "fields" ? "apply.err.fields" : "apply.err.failed"));
  };

  const input = (field: ApplyField) => {
    const value = values[field.id] ?? "", error = errors[field.id], id = `apply-${card.id}-${field.id}`;
    const common = { id, value, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined, "aria-required": field.required.includes(card.apply) || undefined, "data-apply-field": field.id } as const;
    const control = field.type === "select"
      ? <Select {...common} data-size="large" data-shape="round" onChange={(event) => set(field.id, event.target.value)}>
          <option value="">{tr("apply.select")}</option>
          {(field.options ?? []).map((option) => <option key={option} value={option}>{shown(field, option)}</option>)}
        </Select>
      : field.type === "long"
      ? <TextArea {...common} maxLength={field.max} placeholder={tr("apply.h.memo")} onChange={(event) => set(field.id, event.target.value)} />
      : <TextField {...common} data-size="large" data-shape="round" maxLength={field.max} autoComplete={field.autocomplete} inputMode={FIELD_INPUT[field.type].inputMode} type={FIELD_INPUT[field.type].type} placeholder={field.type === "tel" ? tr("apply.h.phone") : field.type === "text" && field.fromChat && !field.autocomplete ? tr(`apply.h.${field.id}` as MessageKey) : undefined} onChange={(event) => set(field.id, event.target.value)} />;
    return <div key={field.id} className={own.field}>
      <FieldLabel htmlFor={id}>{tr(`apply.f.${field.id}` as MessageKey)}</FieldLabel>
      {control}
      {error ? <FieldError id={`${id}-error`}>{tr(`apply.err.${error}` as MessageKey)}</FieldError> : null}
    </div>;
  };

  const done = Boolean(mine);
  const rows = groups.known;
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
        {/* 요약 상자 — 대화에서 채운 값. 값을 다 지웠으면 칸 이름을 보인다(빈 상자로 두지 않는다) */}
        {groups.known.length ? <details className={own.fold} open={edit} data-apply-group="known">
          <summary className={own.known} aria-expanded={edit} onClick={flip(setEdit)} data-apply-change="">
            <span className={own.knownRow}>
              <span className={own.lines}>
                {lines.head ? <strong data-apply-summary="head">{lines.head}</strong> : <span data-apply-summary="names">{groups.known.map((field) => tr(`apply.f.${field.id}` as MessageKey)).join(SUMMARY_JOIN)}</span>}
                {lines.rest ? <span data-apply-summary="rest">{lines.rest}</span> : null}
              </span>
              <span className={own.change}>{tr("apply.sheet.change")}</span>
            </span>
          </summary>
          {edit ? <div className={own.fields}>{groups.known.map(input)}</div> : null}
        </details> : null}
        <section className={own.group} data-apply-group="must">{groups.must.map(input)}</section>
        {groups.more.length ? <details className={own.fold} open={more} data-apply-group="more">
          <summary className={own.more} aria-expanded={more} onClick={flip(setMore)} data-apply-more="">
            <span className={own.moreRow}><span>{tr("apply.sheet.more")}<span className={own.optional}> · {tr("apply.optional")}</span></span><ChevronDown size={18} aria-hidden="true" /></span>
          </summary>
          {more ? <div className={own.fields}>{groups.more.map(input)}</div> : null}
        </details> : null}
        {/* 동의 — '모두 동의'는 두 체크를 한꺼번에 누르는 길일 뿐이다(제 상태 없음). 동의마다 따로 체크 · 해제하고, 서버로는 동의마다의 값이 간다 */}
        <section className={own.consents} data-apply-group="consent">
          <label className={own.all}>
            <input type="checkbox" checked={all} onChange={(event) => agreeAll(event.target.checked)} data-apply-consent-all="" />
            <span className={own.check} aria-hidden="true"><Check /></span>
            <strong>{tr("apply.sheet.agreeAll")}</strong>
          </label>
          {APPLY_CONSENTS.map((name) => <div key={name} className={own.consent}>
            <label className={own.agree}>
              <input type="checkbox" checked={agree[name]} onChange={(event) => { setAgree((current) => ({ ...current, [name]: event.target.checked })); setWhy(""); }} data-apply-consent={name} />
              <span className={own.check} aria-hidden="true"><Check /></span>
              <span>{consentLine(name)}</span>
            </label>
            <details className={own.view}>
              <summary aria-label={`${consentLine(name)} ${tr("apply.sheet.view")}`} data-apply-consent-view={name}>{tr("apply.sheet.view")}</summary>
              <p data-apply-consent-detail={name}>{tr(name === "privacy" ? "apply.consent.privacyDetail" : card.apply === "tax" ? "apply.consent.provideTax" : "apply.consent.provideOffice")}</p>
            </details>
          </div>)}
        </section>
        {/* 안내 — 세무사 갈래의 두 줄(연락처는 손님이 고르기 전에 넘기지 않음 · 받는 돈 없음)은 그대로, 마지막 줄은 연락 약속(사무실은 계약 · 결제 때를 이어 붙인다) */}
        <div className={own.notes} data-apply-note="">
          {card.apply === "tax" ? <><p>{tr("apply.tax.guard")}</p><p>{tr("apply.tax.free")}</p></> : null}
          <p><span>{tr("apply.done.line")}</span>{card.apply === "office" ? <span>{tr("apply.office.note")}</span> : null}</p>
        </div>
      </div>
      {/* 잘못 안내 줄은 단추와 함께 시트 아래에 붙어 있다 — 시트 중간에 두면 단추 띠에 가려 '눌러도 아무 일 없는' 것처럼 보였다 */}
      <div className={own.actions}>{why ? <p className={approval.why} role="alert" data-apply-why="">{why}</p> : null}<TalkPill loading={busy} onClick={() => void submit()} data-apply-submit="">{busy ? tr("apply.submitting") : tr("apply.submit")}</TalkPill></div>
    </TalkSheet>
  </div>;
}
