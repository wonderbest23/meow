"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mail, MessageSquare, RotateCw, Sparkles } from "lucide-react";
import { leadReplySubject, mailtoHref, smsHref } from "../lib/contact-links";
import { REPLY_REASONS, REPLY_UI } from "../lib/cs-reply/copy";
import { regenStep, textAfterRegen } from "../lib/cs-reply/draft-text";
import { ReplyRequestFailed, failureLineOf, replyFailureLine } from "../lib/cs-reply/failure";
import type { ReplyState } from "../lib/cs-reply/server";
import type { LandingLeadRecord } from "../lib/landing/domain";
import styles from "./inquiry-reply.module.css";

/*
 * 손님 문의 상세의 AI 답 초안 칸(lib/cs-reply — 스위치가 꺼지면 길이 404 라 아무것도 그리지 않는다).
 *   문의를 열면 상태를 읽고, 아직 안 썼으면 한 번 쓴다(사장님이 연 문의만 AI 에 간다). 쓰는 중이면 잠깐씩 다시 읽는다(최대 1분).
 *   초안: [AI 초안] 꼬리표 · 고칠 수 있는 글 · 확인할 까닭(코드 이름의 말) · 확인할 것 · 주 단추 하나([문자로 보내기], 번호가 없으면 [메일로 보내기]) · [다시 쓰기].
 *   보내기 단추는 사장님 휴대폰의 문자 · 메일 앱을 연다(글은 고친 그대로) — 누르면 보낸 방법만 적고 처리 완료로 표시한다.
 *   초안이 보이는 동안 아래 [문자] · [이메일](인사 한 줄 단추)은 감춘다(같은 일 단추 둘 — onDraftShown).
 *   고친 글이 있으면 [다시 쓰기]는 같은 자리에 한 줄 확인 · [그래도 다시 쓰기] 뒤에만 덮고, 다시 쓰기가 실패하면 글 칸을 건드리지 않는다(lib/cs-reply/draft-text.ts).
 *   글 칸 높이는 글에 맞춘다(scrollHeight) — 줄 수를 글자 수로 어림하면 좁은 폭에서 마지막 줄이 반쯤 가려진다.
 * 화면 규칙: scripts/ui-rules.d/inquiry-reply.mjs(/dev/inquiry-reply 장면)
 */
type Shown = ReplyState | { kind: "loading" } | { kind: "hidden" } | { kind: "error" };

export function InquiryReply({ projectId, lead, businessName, onDraftShown, onHandled, fixture }: {
  projectId: string | null;
  lead: LandingLeadRecord;
  businessName: string;
  onDraftShown?: (shown: boolean) => void;
  onHandled?: (leadId: string, handledAt: string | null) => void;
  /** 화면 규칙 장면 — 길을 부르지 않고 이 상태를 그린다 */
  fixture?: ReplyState;
}) {
  const [state, setState] = useState<Shown>(fixture ?? { kind: "loading" });
  const [text, setText] = useState(fixture?.kind === "ready" ? fixture.draft : "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const started = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const base = projectId ? `/api/projects/${projectId}/landing/replies` : null;

  const show = (next: Shown) => {
    setState(next);
    if (next.kind === "ready") setText(next.draft);
  };

  async function call(method: "GET" | "POST" | "PUT" | "PATCH", body?: unknown): Promise<{ reply?: ReplyState; handledAt?: string | null } | null> {
    if (!base) return null;
    const url = method === "GET" ? `${base}?leadId=${encodeURIComponent(lead.id)}` : base;
    const response = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, keepalive: method === "PATCH" });
    if (response.status === 404 && method === "GET") return { reply: undefined };
    if (!response.ok) throw new ReplyRequestFailed(replyFailureLine(response.status, await response.json().catch(() => null)));
    return response.json().catch(() => null);
  }

  async function write(regenerate: boolean) {
    setBusy(true); setNote("");
    try {
      const data = await call("POST", { leadId: lead.id, regenerate });
      const reply = data?.reply;
      if (!reply) { setNote(REPLY_UI.tryLater); return; }
      // 다시 쓰기가 막혀도(한도) 지금 초안은 그대로 둔다
      if (regenerate && state.kind === "ready" && reply.kind === "limit") { setNote(REPLY_UI.limit); return; }
      // 새 초안을 받았을 때만 글 칸을 바꾼다 — 다시 쓰기가 실패해 옛 초안이 돌아오면 고친 글을 그대로 둔다
      setState(reply);
      if (reply.kind === "ready") setText((current) => (regenerate ? textAfterRegen(current, reply) : reply.draft));
      if (regenerate && reply.kind === "ready" && reply.retryFailed) setNote(REPLY_UI.retryFailed);
    } catch (error) {
      // 동의 안 함 · 로그인 같은 까닭은 그 한 줄로, 나머지는 실패 칸으로(이미 초안이 있으면 그대로 두고 한 줄만)
      const line = failureLineOf(error);
      if (state.kind === "ready") setNote(line);
      else if (line === REPLY_UI.tryLater) show({ kind: "error" });
      else { setState({ kind: "none" }); setNote(line); }
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (fixture || started.current || !base) { if (!base && !fixture) setState({ kind: "hidden" }); return; }
    started.current = true;
    let alive = true;
    void (async () => {
      try {
        const data = await call("GET");
        if (!alive) return;
        const reply = data?.reply;
        if (!reply) { setState({ kind: "hidden" }); return; }
        show(reply);
        if (reply.kind === "pending") await write(false);
      } catch { if (alive) setState({ kind: "hidden" }); }
    })();
    return () => { alive = false; };
    // 한 문의에 한 번 — 문의가 바뀌면 화면이 새로 만들어진다(key = 문의 번호)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 다른 화면이 쓰는 중이면 잠깐씩 다시 읽는다(최대 24번 · 1분)
  useEffect(() => {
    if (fixture || state.kind !== "drafting") return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 24) { clearInterval(timer); show({ kind: "error" }); return; }
      void call("GET").then((data) => { const reply = data?.reply; if (reply && reply.kind !== "drafting") { clearInterval(timer); show(reply); } }).catch(() => undefined);
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.kind]);

  const ready = state.kind === "ready";
  useEffect(() => { onDraftShown?.(ready); }, [ready, onDraftShown]);

  // 글 칸 높이 = 글 높이(테두리 포함). 폭이 바뀌면(돌리기) 다시 잰다
  useLayoutEffect(() => {
    const fit = () => {
      const el = area.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text, ready]);

  function regenerate() {
    if (regenStep(text, state as ReplyState, confirming) === "ask") { setConfirming(true); setNote(""); return; }
    setConfirming(false);
    void write(true);
  }

  async function turnOn() {
    setBusy(true); setNote("");
    try {
      if (!fixture) await call("PUT");
      setNote(REPLY_UI.switchOn);
      setState({ kind: "none" });
    } catch (error) { setNote(failureLineOf(error)); } finally { setBusy(false); }
  }

  function sent(via: "sms" | "email") {
    if (fixture || state.kind !== "ready") return;
    void call("PATCH", { leadId: lead.id, via, edited: text.trim() !== state.draft.trim() })
      .then((data) => { if (data && "handledAt" in data) onHandled?.(lead.id, data.handledAt ?? null); })
      .catch(() => undefined);
  }

  if (state.kind === "loading" || state.kind === "hidden" || state.kind === "none") return note ? <p className={styles.line} role="status">{note}</p> : null;
  if (state.kind === "off") return <section className={styles.off} data-inquiry-reply="off">
    <p><Sparkles size={15} aria-hidden />{REPLY_UI.offLine}</p>
    <button type="button" className={styles.again} disabled={busy} onClick={() => void turnOn()}>{REPLY_UI.turnOn}</button>
    <small>{REPLY_UI.ownerNotice}</small>
    {note ? <p className={styles.line} role="status">{note}</p> : null}
  </section>;
  if (state.kind === "pending" || state.kind === "drafting") return <p className={styles.writing} role="status" data-inquiry-reply="writing"><Sparkles size={15} aria-hidden />{REPLY_UI.writing}</p>;
  if (state.kind !== "ready") {
    const line = { refused: REPLY_UI.refused, skipped: state.kind === "skipped" && state.why === "no_message" ? REPLY_UI.noMessage : REPLY_UI.sensitive, failed: REPLY_UI.failed, limit: REPLY_UI.limit, not_published: REPLY_UI.notPublished, error: REPLY_UI.loadFailed }[state.kind];
    const again = state.kind === "failed" && state.regenLeft > 0;
    return <section className={styles.off} data-inquiry-reply={state.kind}>
      <p>{line}</p>
      {again ? <button type="button" className={styles.again} disabled={busy} onClick={regenerate}><RotateCw size={15} aria-hidden />{REPLY_UI.regenerate}</button> : null}
      {note ? <p className={styles.line} role="status">{note}</p> : null}
    </section>;
  }

  const sms = lead.phone ? smsHref(lead.phone, text) : null;
  const mail = lead.email ? mailtoHref(lead.email, leadReplySubject(businessName), text) : null;
  return <section className={styles.reply} data-inquiry-reply="ready" aria-label={REPLY_UI.tag}>
    <div className={styles.head}>
      <span className={styles.tag}><Sparkles size={13} aria-hidden />{REPLY_UI.tag}</span>
      {state.need === "owner" ? <span className={styles.check} data-reply-check="">{REPLY_UI.check}</span> : null}
    </div>
    <textarea ref={area} className={styles.text} value={text} rows={5} onChange={(event) => setText(event.target.value)} aria-label={REPLY_UI.tag} data-reply-text="" />
    {state.reasons.length ? <ul className={styles.reasons} data-reply-reasons="">{state.reasons.map((reason) => <li key={reason}>{REPLY_REASONS[reason]}</li>)}</ul> : null}
    {state.unknown.length ? <div className={styles.unknown} data-reply-unknown=""><strong>{REPLY_UI.unknownTitle}</strong><ul>{state.unknown.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}
    <div className={styles.buttons}>
      {sms ? <a className={styles.send} href={sms} onClick={() => sent("sms")} data-reply-send="sms"><MessageSquare size={16} aria-hidden />{REPLY_UI.sendSms}</a> : null}
      {mail ? <a className={sms ? styles.again : styles.send} href={mail} onClick={() => sent("email")} data-reply-send="email"><Mail size={16} aria-hidden />{REPLY_UI.sendMail}</a> : null}
      {state.regenLeft > 0 ? <button type="button" className={styles.again} disabled={busy} onClick={regenerate} data-reply-again=""><RotateCw size={15} aria-hidden />{confirming ? REPLY_UI.regenAnyway : REPLY_UI.regenerate}</button> : null}
    </div>
    {busy ? <p className={styles.line} role="status">{REPLY_UI.writing}</p> : confirming ? <p className={styles.line} role="status" data-reply-confirm="">{REPLY_UI.regenConfirm}</p> : note ? <p className={styles.line} role="status">{note}</p> : <small className={styles.hint}>{REPLY_UI.editHint}</small>}
  </section>;
}
