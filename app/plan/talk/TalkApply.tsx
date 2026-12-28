"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FieldLabel, Select, TextArea, TextField } from "../../../components/app-field";
import { TalkSheet } from "../../../components/talk-sheet";
import approval from "../../../components/agent-approval-card.module.css";
import type { TalkApplyCard } from "../../../lib/apply/card";
import { checkApply, type ApplyFieldError, type ApplyMine } from "../../../lib/apply/domain";
import { APPLY_CONSENTS, FIELD_INPUT, fieldsFor, optionName, sheetGroups, SUMMARY_JOIN, summaryLines, type ApplyConsent, type ApplyField, type ApplyKind } from "../../../lib/apply/fields";
import { refusalShown } from "../../../lib/apply/refusal";
import { useT } from "../../../lib/i18n/client";
import type { MessageKey } from "../../../lib/i18n";
import { KeyValue } from "../../../components/talk-key-value";
import { TalkPill } from "../../../components/talk-pill";
import { keyPairs } from "../../../lib/talk/key-values";
import own from "./apply-card.module.css";
import styles from "./talk.module.css";

/** 자세한 글을 문장마다 한 줄로 — 글은 그대로 두고 줄만 나눈다('항목: 값.'이 한 문단에 이어지면 줄 머리가 가운뎃점으로 시작하는 꺾임이 생겼다) */
const sentences = (text: string) => text.replace(/([.。])\s+(?=\S)/g, "$1\n").replace(/。(?=[^\n])/g, "。\n").split("\n");

/** 접힌 동의 줄에 적는 동의마다의 짧은 이름(무엇에 동의하는지) — 동의나 신청 갈래가 늘면 여기서 타입 오류가 난다(빠뜨릴 수 없다) */
const CONSENT_SHORT: Record<ApplyConsent, Record<ApplyKind, MessageKey>> = {
  privacy: { office: "apply.consent.short.privacy", tax: "apply.consent.short.privacy" },
  provide: { office: "apply.consent.short.provideOffice", tax: "apply.consent.short.provideTax" },
};
/**
 * 확인 걸음의 안내 — 갈래마다 문단 열쇠(한 문단에 한 문장 · 첫 문단은 누가 먼저 받아 언제 연락하는지). 신청 갈래가 늘면 여기서 타입 오류가 난다.
 * 안내 글은 폼에 두지 않는다(2026-12-22 사장님: 저런 문구는 신청하기를 누르면 확인 단추에 있어야지) — 규칙 시험 scripts/apply-request.test.ts 13 · 화면 규칙 apply-sheet-simple ⑪ ⑫
 */
const CONFIRM_NOTES: Record<ApplyKind, readonly MessageKey[]> = {
  office: ["apply.office.first", "apply.office.note"],
  tax: ["apply.tax.first", "apply.tax.guard", "apply.tax.free"],
};

/*
 * 신청 카드(apply_request · APPLY_REQUEST_ENABLED — lib/apply). 승인 카드 틀 그대로(components/agent-approval-card.module.css).
 *   카드     제목 · 대화에서 채운 칸(이름 — 값) · [신청서 열기](단추는 대화 카드 단추 부품 TalkPill — scripts/talk-card-parts.test.ts 6)
 *   시트     접힌 채로 한 화면(2026-12-22 사장님: 신청서가 복잡하고 과정이 어려워 보인다 — 그전에는 칸 12개 · 2.3 화면). 위에서 아래로:
 *              요약 상자(대화에서 채운 값 두 줄 — [바꾸기]를 누르면 그 칸들이 상자 아래 입력칸으로) → 꼭 받는 칸(이름 · 휴대폰) → 접힌 '더 적어 두기 · 선택'(나머지 칸)
 *              → 동의 한 줄([모두 동의] + [보기] — 동의마다 따로 체크하는 줄과 자세한 글은 [보기] 안) → 아래에 붙은 [신청하기](값만 본다 · 잘못은 칸 이름 · [모두 동의] 옆 꼬리표로)
 *            확인 걸음([신청하기] 뒤) — 안내 문단 + [뒤로] · [확인]. 안내 글은 폼에 두지 않고 여기에만 있다. 서버로 가는 것은 [확인]뿐
 *            서버가 거절하면 폼으로 돌아와 까닭을 보인다 — 무엇을 보일지는 표(lib/apply/refusal.ts): 꼬리표 아니면 단추 위 한 줄, 늘 하나 이상.
 *            그 한 줄은 손님이 시트를 닫을 때 지운다(다시 열 때 지우지 않는다 — 답이 오기 전에 닫았어도 다시 열면 보인다)
 *            세 묶음과 칸 · 순서 · 필수 · 선택지는 표(lib/apply/fields.ts — sheetGroups)에서만 받는다. 여기에 칸 이름을 적지 않는다
 *            펼침 줄은 단추가 아니라 <details> / <summary> — 접힌 묶음의 칸은 그리지 않고, 그 안 칸에 잘못이 있으면 저절로 펼쳐 커서를 둔다
 *            누르면 같은 검증(lib/apply/domain.ts checkApply)을 먼저 화면에서 — 서버(/api/apply)가 다시 검증한다
 *   신청 뒤  '신청을 받았어요 · 영업일 2일 안에 연락드려요' + 진행 상태. 상태는 카드에 적지 않고 열 때마다 서버에 묻는다(같은 카드 두 번 = 한 건)
 * AI 를 부르지 않는다. 이름 · 휴대폰 값은 이 화면과 서버 신청 줄에만 있다(대화 기록 · AI 에게는 없다).
 * 규칙 시험: scripts/apply-request.test.ts(2 · 3 · 13 · 14 · 15) · 화면 규칙: scripts/ui-rules.d/apply-sheet-simple.mjs
 */
type Reply = { ok?: boolean; request?: ApplyMine | null; error?: { code?: string; fields?: Record<string, ApplyFieldError> } };
const EMOJI = { office: "🏢", tax: "🧾" } as const;

export function TalkApply({ card }: { card: TalkApplyCard }) {
  const tr = useT();
  const [mine, setMine] = useState<ApplyMine | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => ({ ...card.prefill }));
  const [agree, setAgree] = useState<Record<ApplyConsent, boolean>>({ privacy: false, provide: false });
  // 시트(폼)의 접힌 묶음 셋 — 요약 상자의 [바꾸기] · '더 적어 두기' · 동의의 [보기]
  const [edit, setEdit] = useState(false);
  const [more, setMore] = useState(false);
  const [view, setView] = useState(false);
  // 시트의 두 걸음 — 폼(입력) → 확인(안내 + [뒤로] · [확인]). [신청하기]는 값만 보고, 서버로 가는 것은 확인 걸음의 [확인]뿐
  const [confirm, setConfirm] = useState(false);
  const [errors, setErrors] = useState<Record<string, ApplyFieldError>>({});
  // 단추 위 한 줄 — 서버가 거절한 까닭 가운데 꼬리표로 말하지 못하는 것만. 손님이 다시 누르거나(신청하기 · 확인) 동의를 바꾸거나 시트를 닫을 때 지운다.
  //   시트를 여는 단추는 지우지 않는다 — 답이 오기 전에 닫았어도 다시 열면 그 까닭이 보인다(규칙 시험 scripts/apply-request.test.ts 15 · 화면 규칙 apply-sheet-simple ⑮)
  const [why, setWhy] = useState("");
  // 동의가 빠진 채 [신청하기]를 눌렀다 — 동의 줄의 꼬리표는 동의가 빠진 동안만 보인다(noAgree)
  const [lack, setLack] = useState(false);
  const [busy, setBusy] = useState(false);
  const pressed = useRef(false);
  // 커서를 둘 잘못 칸 — 접힌 묶음을 펼친 그림이 끝난 뒤에 둔다(그 전에는 칸이 아직 없다)
  const cursor = useRef("");
  const notes = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), was = useRef(false);
  const agreeBox = useRef<HTMLInputElement>(null);

  // 열 때 한 번 — 이 카드로 이미 냈는지(서버가 정본)
  useEffect(() => {
    let alive = true;
    void fetch(`/api/apply?card=${encodeURIComponent(card.id)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as Reply) : null))
      .then((reply) => { if (alive) setMine(reply?.request ?? null); })
      .catch(() => { if (alive) setMine(null); });
    return () => { alive = false; };
  }, [card.id]);
  // 걸음이 바뀌면 초점도 옮긴다(잘못 칸에 두는 아래 효과보다 먼저 돈다) — 확인 걸음: 안내 글에(화면 낭독이 읽는다. 단추에는 두지 않는다 — Enter 를 누른 채면 곧바로 [확인]이 눌린다)
  //   폼으로 돌아오면: 잘못 칸이 있으면 아래 효과가 그 칸에, 없으면 [신청하기]에
  useEffect(() => {
    if (confirm) notes.current?.focus({ preventScroll: true });
    else if (was.current && !cursor.current) bar.current?.querySelector("button")?.focus({ preventScroll: true });
    was.current = confirm;
  }, [confirm]);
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
  const noAgree = lack && !all;
  const agreeBad = `apply-${card.id}-agree-error`;
  const agreeAll = (on: boolean) => { setAgree(Object.fromEntries(APPLY_CONSENTS.map((name) => [name, on])) as Record<ApplyConsent, boolean>); setWhy(""); };
  // 접힌 동의 줄의 옅은 한 줄 — 표의 동의마다 짧은 이름
  const consentNames = APPLY_CONSENTS.map((name) => tr(CONSENT_SHORT[name][card.apply])).join(tr("apply.consent.short.join"));
  const consentLine = (name: ApplyConsent) => (name === "provide" ? tr("apply.consent.provide", { to: tr(`apply.to.${card.apply}`) }) : tr(`apply.consent.${name}`));

  // 잘못 표시는 꼬리표다 — 잘못 칸의 이름 옆(· 빠진 동의는 [모두 동의] 옆)에 낱말 하나. 칸 아래 글 · 단추 위 한 줄로 같은 말을 또 하지 않는다
  //   (2026-12-22 사장님: "꼭 넣어주세요가 아니라 필수 … 두 번이나 뜨는 게 난잡 … 동의 아래에는 왜 또 경고") — 규칙 시험 scripts/apply-request.test.ts 14 · 화면 규칙 apply-sheet-simple ⑥ ⑬
  //   동의 꼬리표는 [모두 동의] 이름표 안에 있어 체크의 이름에도 들어간다 — 이름에서는 숨기고 설명으로만 잇는다(화면 낭독이 '필수'를 두 번 읽지 않게 · 칸의 꼬리표는 이름표 밖이라 숨기지 않는다)
  // 잘못 칸이 접힌 묶음 안에 있으면 그 묶음을 펼치고, 표 순서로 첫 잘못 칸에 커서를 둔다 — 어느 칸인지 바로 보이게
  const reveal = (bad: Record<string, ApplyFieldError>) => {
    if (groups.known.some((field) => bad[field.id])) setEdit(true);
    if (groups.more.some((field) => bad[field.id])) setMore(true);
    cursor.current = fields.find((field) => bad[field.id])?.id ?? "";
  };
  /** 지금 값을 본다 — 틀리면 빠진 것을 한 번에 다 표시하고(잘못 칸마다 · 동의 줄에 꼬리표) null. 동의만 빠졌으면 커서를 [모두 동의]에 둔다 */
  const valid = () => {
    const checked = checkApply(card.apply, values, agree, new Date());
    if (checked.ok) return checked.values;
    setLack(!all);
    if (checked.code === "fields") { setErrors(checked.fields); reveal(checked.fields); }
    else if (checked.code === "consent") agreeBox.current?.focus();
    return null;
  };
  // [신청하기] — 값만 본다(서버로 가지 않는다). 맞으면 확인 걸음으로
  const review = () => {
    setWhy("");
    if (valid()) setConfirm(true);
  };
  // 확인 걸음의 [확인] — 여기서만 서버로 간다. 값이 틀렸거나 서버가 거절하면 폼으로 돌아가 그 까닭을 보인다(잘못 칸 · 동의는 꼬리표로, 폼에 표시할 자리가 없는 까닭만 단추 위 한 줄로)
  const send = async () => {
    if (pressed.current) return;
    setWhy("");
    const sure = valid();
    if (!sure) { setConfirm(false); return; }
    pressed.current = true; setBusy(true);
    const reply: Reply = await fetch("/api/apply", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ card: card.id, kind: card.apply, values: sure, consents: agree }) })
      .then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch(() => ({}));
    setBusy(false);
    if (reply.ok && reply.request) { setMine(reply.request); setOpen(false); setConfirm(false); return; }
    pressed.current = false;
    setConfirm(false);
    // 서버가 거절했다 — 무엇을 보일지는 표(lib/apply/refusal.ts)가 정한다: 이 시트의 칸 · 빠진 동의는 꼬리표로, 꼬리표를 붙일 자리가 없는 까닭만 단추 위 한 줄로(보이는 까닭은 늘 하나 이상 · 같은 말을 두 번 하지 않는다)
    const shown = refusalShown({ code: reply.error?.code, wrong: reply.error?.fields, sheetFields: fields.map((field) => field.id), allAgreed: all });
    if (Object.keys(shown.marked).length) { setErrors(shown.marked); reveal(shown.marked); }
    if (shown.lack) setLack(true);
    setWhy(shown.line === "daily" ? tr("apply.err.daily") : shown.line === "failed" ? tr("apply.err.failed") : "");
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
      <div className={own.name}><FieldLabel htmlFor={id}>{tr(`apply.f.${field.id}` as MessageKey)}</FieldLabel>{error ? <span id={`${id}-error`} className={own.bad} data-apply-bad={field.id}>{tr(`apply.err.${error}` as MessageKey)}</span> : null}</div>
      {control}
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
        <TalkPill className={own.gap} loading={mine === undefined} onClick={() => { setConfirm(false); setOpen(true); }} data-apply-open="">{mine === undefined ? tr("apply.loading") : tr("apply.card.open")}</TalkPill>
      </>}
    </div>
    <TalkSheet name="apply" title={tr(`apply.title.${card.apply}`)} open={open} onClose={() => { setOpen(false); setConfirm(false); setWhy(""); }}>
      {confirm ? <div className={own.confirm} data-apply-step="confirm">
        {/* 확인 걸음 — [신청하기]를 누른 뒤에만 보인다. 안내 글은 여기에만 있다(폼에는 두지 않는다). 문단마다 한 문장 · 서버로 가는 것은 [확인]뿐 */}
        <div ref={notes} className={own.notes} tabIndex={-1} data-apply-note="">
          {CONFIRM_NOTES[card.apply].map((key) => <p key={key}>{tr(key)}</p>)}
        </div>
        <div className={own.pair}>
          <TalkPill tone="soft" size="half" disabled={busy} onClick={() => setConfirm(false)} data-apply-back="">{tr("apply.sheet.back")}</TalkPill>
          <TalkPill size="half" loading={busy} onClick={() => void send()} data-apply-confirm="">{busy ? tr("apply.submitting") : tr("apply.sheet.confirm")}</TalkPill>
        </div>
      </div> : <>
      <div className={own.sheet} data-apply-step="form">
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
        {/* 동의 — 접힌 채로는 한 줄이다: [모두 동의](무엇에 동의하는지 옅은 한 줄) + [보기] + 오른쪽 끝 체크(앱 공통 동의 목록과 같은 순서). '모두 동의'는 표의 동의를 한꺼번에 누르는 길일 뿐이다(제 상태 없음).
            동의마다 따로 체크 · 해제하는 줄과 자세한 글은 [보기] 안에 있고, 서버로는 동의마다의 값이 간다 */}
        <section className={own.consents} data-apply-group="consent">
          <label className={own.all} data-apply-lack={noAgree ? "" : undefined}>
            <input ref={agreeBox} type="checkbox" checked={all} onChange={(event) => agreeAll(event.target.checked)} aria-invalid={noAgree ? true : undefined} aria-describedby={noAgree ? agreeBad : undefined} data-apply-consent-all="" />
            <span className={own.check} aria-hidden="true"><Check /></span>
            <span className={own.allText}><span className={own.name}><strong>{tr("apply.sheet.agreeAll")}</strong>{noAgree ? <span id={agreeBad} className={own.bad} aria-hidden="true" data-apply-bad="consent">{tr("apply.err.required")}</span> : null}</span><span className={own.allNames} data-apply-consent-names="">{consentNames}</span></span>
          </label>
          {/* [보기] — 이 시트의 다른 펼침 줄과 같은 꼴(<details> · <summary>, 그림은 상태 하나를 따른다). 줄 오른쪽 끝에 놓이고, 펼친 내용은 [모두 동의] 줄 아래에 가로 꽉.
              동의마다의 체크는 접혀 있어도 그려 둔다(보이지 않을 뿐이다) */}
          <details className={own.fold} open={view}>
            <summary className={own.view} aria-expanded={view} onClick={flip(setView)} data-apply-consent-view="">{tr("apply.sheet.view")}</summary>
            <div className={own.each}>
              {APPLY_CONSENTS.map((name) => <div key={name} className={own.consent}>
                <label className={own.agree}>
                  <input type="checkbox" checked={agree[name]} onChange={(event) => { setAgree((current) => ({ ...current, [name]: event.target.checked })); setWhy(""); }} data-apply-consent={name} />
                  <span className={own.check} aria-hidden="true"><Check /></span>
                  <em className={own.mark}>{tr("consent.required")}</em>
                  <span>{consentLine(name)}</span>
                </label>
                <p data-apply-consent-detail={name}>{sentences(tr(name === "privacy" ? "apply.consent.privacyDetail" : card.apply === "tax" ? "apply.consent.provideTax" : "apply.consent.provideOffice")).map((line) => <span key={line}>{line}</span>)}</p>
              </div>)}
            </div>
          </details>
        </section>
      </div>
      {/* 잘못 안내 줄은 단추와 함께 시트 아래에 붙어 있다 — 시트 중간에 두면 단추 띠에 가려 '눌러도 아무 일 없는' 것처럼 보였다. [신청하기]는 값만 본다(서버로 가는 것은 확인 걸음의 [확인]) */}
      <div ref={bar} className={own.actions}>{why ? <p className={approval.why} role="alert" data-apply-why="">{why}</p> : null}<TalkPill onClick={review} data-apply-submit="">{tr("apply.submit")}</TalkPill></div>
      </>}
    </TalkSheet>
  </div>;
}
