"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCw, Send, Sparkles } from "lucide-react";
import { REPLY_REASONS, REPLY_UI } from "../lib/cs-reply/copy";
import { TALK_CONNECT, TALK_UI } from "../lib/cs-talktalk/copy";
import { talkCodeOf, talkLineOf, talkRequest } from "../lib/cs-talktalk/failure";
import type { TalkReplyState, TalkThreadView } from "../lib/cs-talktalk/server";
import reply from "./inquiry-reply.module.css";
import styles from "./talktalk-thread.module.css";

/*
 * 손님 문의 상세의 네이버 톡톡 대화(lib/cs-talktalk — 스위치가 꺼지면 목록에 톡톡 대화가 오지 않으니 이 칸도 그려지지 않는다).
 *   대화를 열면 말들을 읽고, 이번 차례 초안이 아직이면 한 번 쓴다(사장님이 연 대화만 AI 에 간다 — AI 국외 이전 동의 문을 지난다).
 *   쓰는 중이면 잠깐씩 다시 읽는다(최대 1분).
 *   답 칸은 늘 있다 — 초안이 오면 채워 두고(사장님이 이미 쓴 글은 덮지 않는다), 없으면 사장님이 직접 쓴다.
 *   [톡톡으로 보내기]를 누를 때만 손님에게 간다(고친 그대로). 보내기 키가 없거나 틀리면 단추를 잠그고 그 한 줄 + [키 넣으러 가기].
 *   누름마다 번호(sendId)를 붙인다 — 답이 오지 않은 채 끊겨 같은 글로 다시 누르면 같은 번호라 서버가 두 번 보내지 않는다.
 *   서버가 답을 준 실패(갔는지 모름 · 실패)면 번호를 새로 — 사장님이 확인하고 다시 누르는 것은 새 누름이다.
 *   겹침(SEND_BUSY — 앞 요청이 아직 서버에서 도는 중)은 번호를 지킨다 — 그 앞 요청이 끝난 뒤 다시 눌러도 같은 누름이라 두 번 가지 않는다.
 *   답 글 칸은 글 길이에 맞춰 자란다(칸 너비와 상관없이 마지막 줄까지 보인다).
 * 한국어는 lib/cs-talktalk/copy.ts · lib/cs-reply/copy.ts 에서만 읽는다. 화면 규칙: scripts/ui-rules.d/talktalk.mjs(/dev/talktalk 장면)
 */
type Props = {
  projectId: string;
  threadId: string;
  /** 보내기 키를 넣는 곳(홈페이지 편집의 문의 칸) */
  keyHref?: string;
  onHandled?: (threadId: string, answeredAt: string | null) => void;
  /** 화면 규칙 장면 — 길을 부르지 않고 이 대화를 그린다 */
  fixture?: TalkThreadView;
};

const clock = (iso: string) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
};

function statusOf(state: TalkReplyState): string {
  switch (state.kind) {
    case "off": return TALK_CONNECT.aiOff;
    case "refused": return REPLY_UI.refused;
    case "skipped": return { minor: TALK_UI.minor, before_notice: TALK_UI.beforeNotice, sensitive: TALK_UI.sensitive, no_message: TALK_UI.noMessage, standby: TALK_UI.standby }[state.why];
    case "pending": return state.stale ? TALK_UI.stale : REPLY_UI.writing;
    case "drafting": return REPLY_UI.writing;
    case "failed": return REPLY_UI.failed;
    case "limit": return REPLY_UI.limit;
    case "not_published": return REPLY_UI.notPublished;
    default: return "";
  }
}

export function TalkThread({ projectId, threadId, keyHref, onHandled, fixture }: Props) {
  const [view, setView] = useState<TalkThreadView | null>(fixture ?? null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [text, setText] = useState(fixture?.reply.kind === "ready" ? fixture.reply.draft : "");
  const [busy, setBusy] = useState<"" | "draft" | "send" | "handled">("");
  const [note, setNote] = useState("");
  const started = useRef(false);
  const textNow = useRef(text);
  const area = useRef<HTMLTextAreaElement>(null);
  /** 이 글의 누름 번호 — 글이 바뀌면 새 누름 */
  const sendId = useRef<{ text: string; id: string } | null>(null);
  const lastDraft = useRef(fixture?.reply.kind === "ready" ? fixture.reply.draft : "");
  const base = `/api/projects/${encodeURIComponent(projectId)}/talktalk/threads/${encodeURIComponent(threadId)}`;

  const type = (next: string) => { textNow.current = next; setText(next); };

  // 답 글 칸 높이 = 글 높이(줄 수를 글자 수로 어림하지 않는다 — 칸 너비 · 글꼴과 상관없이 마지막 줄까지 보인다)
  useLayoutEffect(() => {
    const field = area.current;
    if (!field) return;
    const fit = () => { field.style.height = "auto"; field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`; };
    fit();
    window.addEventListener("resize", fit);
    void document.fonts?.ready.then(fit).catch(() => undefined);
    return () => window.removeEventListener("resize", fit);
  }, [text, view]);
  /** 초안을 글 칸에 — 사장님이 직접 쓰던 글은 덮지 않는다(다시 쓰기를 누른 때만 덮는다) */
  const fill = (next: TalkReplyState, force: boolean) => {
    if (next.kind !== "ready") return;
    if (force || !textNow.current.trim() || textNow.current === lastDraft.current) type(next.draft);
    lastDraft.current = next.draft;
  };
  const showReply = (next: TalkReplyState, force = false) => {
    setView((current) => (current ? { ...current, reply: next } : current));
    fill(next, force);
  };

  async function write(regenerate: boolean, hadDraft: boolean) {
    if (fixture) return;
    setBusy("draft"); setNote("");
    try {
      const data = await talkRequest<{ reply: TalkReplyState }>(base, "POST", regenerate ? { regenerate: true } : {});
      // 다시 쓰기가 막혀도(한도) 지금 초안은 그대로 둔다
      if (regenerate && hadDraft && data.reply.kind === "limit") { setNote(REPLY_UI.limit); return; }
      showReply(data.reply, regenerate);
      if (regenerate && data.reply.kind === "ready" && data.reply.retryFailed) setNote(REPLY_UI.retryFailed);
    } catch (error) {
      // 동의 안 함 · 잠시 실패 — 그 한 줄만. 답 칸은 그대로라 직접 쓸 수 있다('쓰는 중'에 머물지 않는다)
      setNote(talkLineOf(error));
      if (!regenerate) setView((current) => (current && (current.reply.kind === "pending" || current.reply.kind === "drafting") ? { ...current, reply: { kind: "none" } } : current));
    } finally { setBusy(""); }
  }

  useEffect(() => {
    if (fixture || started.current) return;
    started.current = true;
    let alive = true;
    void (async () => {
      try {
        const data = await talkRequest<{ view: TalkThreadView }>(base, "GET");
        if (!alive) return;
        setView(data.view);
        fill(data.view.reply, false);
        if (data.view.reply.kind === "pending") await write(false, false);
      } catch (error) {
        if (alive) { setLoadFailed(true); setNote(talkLineOf(error)); }
      }
    })();
    return () => { alive = false; };
    // 대화 하나에 한 번 — 대화가 바뀌면 화면이 새로 만들어진다(key = 대화 번호)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 다른 화면이 쓰는 중이면 잠깐씩 다시 읽는다(최대 24번 · 1분)
  const kind = view?.reply.kind;
  useEffect(() => {
    if (fixture || kind !== "drafting") return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 24) { clearInterval(timer); showReply({ kind: "failed", regenLeft: 0 }); return; }
      void talkRequest<{ view: TalkThreadView }>(base, "GET").then((data) => {
        if (data.view.reply.kind === "drafting") return;
        clearInterval(timer);
        setView(data.view);
        fill(data.view.reply, false);
      }).catch(() => undefined);
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  async function send() {
    if (!view || busy || fixture) return;
    if (!text.trim()) { setNote(TALK_UI.empty); return; }
    setBusy("send"); setNote("");
    const drafted = view.reply.kind === "ready" ? view.reply.draft : null;
    if (!sendId.current || sendId.current.text !== text) sendId.current = { text, id: crypto.randomUUID() };
    try {
      const data = await talkRequest<{ view: TalkThreadView }>(base, "PUT", { text, edited: drafted === null || text.trim() !== drafted.trim(), sendId: sendId.current.id });
      setView(data.view);
      sendId.current = null;
      // 방금 같은 글을 보내 이번 누름은 보내지 않았다 — '보냈어요'를 띄우지 않고 글 칸을 남긴다
      if (data.view.notSent === "repeat") { setNote(TALK_UI.repeatNotSent); return; }
      // '보냈어요'는 보낸 줄이 보냄일 때만 — 갔는지 모르는 줄(보낸 뒤 기록이 끊긴 누름)이면 그 한 줄을 보이고 글은 그대로 둔다
      const mine = data.view.messages.filter((message) => message.dir === "out").at(-1);
      if (mine && mine.state !== "done") { setNote(TALK_UI.sendUnknown); return; }
      type(""); lastDraft.current = "";
      setNote(TALK_UI.sent);
      onHandled?.(threadId, data.view.thread.answeredAt);
    } catch (error) {
      setNote(talkLineOf(error));
      // 서버가 답을 준 실패면 새 누름으로(번호를 버린다) — 답 없이 끊긴 것 · 겹침(앞 요청이 아직 서버에서 도는 중)은 같은 번호로 다시 보낸다
      const code = talkCodeOf(error);
      if (code && code !== "SEND_BUSY") sendId.current = null;
      // 키 상태 · 새 말이 바뀌었을 수 있다 — 조용히 다시 읽는다(글 칸은 그대로)
      void talkRequest<{ view: TalkThreadView }>(base, "GET").then((data) => setView(data.view)).catch(() => undefined);
    } finally { setBusy(""); }
  }

  async function toggleHandled() {
    if (!view || busy || fixture) return;
    setBusy("handled"); setNote("");
    try {
      const data = await talkRequest<{ answeredAt: string | null }>(base, "PATCH", { handled: view.thread.answeredAt === null });
      setView((current) => (current ? { ...current, thread: { ...current.thread, answeredAt: data.answeredAt } } : current));
      onHandled?.(threadId, data.answeredAt);
    } catch (error) { setNote(talkLineOf(error)); } finally { setBusy(""); }
  }

  if (!view) {
    return loadFailed
      ? <p className={styles.notice} role="alert" data-talk-thread="error">{note || TALK_UI.loadFailed}</p>
      : <p className={reply.writing} role="status" data-talk-thread="loading">{TALK_UI.loading}</p>;
  }

  const state = view.reply;
  const ready = state.kind === "ready" ? state : null;
  const status = statusOf(state);
  const again = (state.kind === "ready" || state.kind === "failed") && state.regenLeft > 0;
  const keyOk = view.key === "ok";

  return <div className={styles.wrap} data-talk-thread="">
    <ol className={styles.messages} data-talk-messages="">
      {view.messages.map((message) => message.dir === "notice" || message.dir === "auto"
        ? <li key={message.id} className={styles.system} data-talk-dir={message.dir}><span>{message.dir === "notice" ? TALK_UI.noticeSent : TALK_UI.refusedSent}</span><time dateTime={message.at}>{clock(message.at)}</time></li>
        : <li key={message.id} className={message.dir === "in" ? styles.in : styles.out} data-talk-dir={message.dir}>
          {message.dir === "in" ? null : <small className={styles.who}>{message.dir === "partner" ? TALK_UI.partnerSaid : TALK_UI.youSaid}</small>}
          <p>{message.text}</p>
          {message.dir === "out" && message.state !== "done" ? <small className={styles.mark} data-talk-state={message.state}>{message.state === "unknown" ? TALK_UI.unknownMark : TALK_UI.sending}</small> : null}
          <time dateTime={message.at}>{clock(message.at)}</time>
        </li>)}
    </ol>

    <section className={reply.reply} data-talk-reply={state.kind} aria-label={TALK_UI.replyLabel}>
      <div className={reply.head}>
        {ready ? <span className={reply.tag}><Sparkles size={13} aria-hidden />{REPLY_UI.tag}</span> : <strong className={styles.label}>{TALK_UI.replyLabel}</strong>}
        {ready?.need === "owner" ? <span className={reply.check} data-reply-check="">{REPLY_UI.check}</span> : null}
      </div>
      {status ? <p className={styles.status} data-talk-status="">{state.kind === "pending" || state.kind === "drafting" ? <Sparkles size={14} aria-hidden /> : null}{status}</p> : null}
      <textarea ref={area} className={`${reply.text} ${styles.grow}`} value={text} rows={4} placeholder={TALK_UI.replyPlaceholder} onChange={(event) => type(event.target.value)} aria-label={TALK_UI.replyLabel} data-talk-text="" />
      {ready?.reasons.length ? <ul className={reply.reasons} data-reply-reasons="">{ready.reasons.map((reason) => <li key={reason}>{REPLY_REASONS[reason]}</li>)}</ul> : null}
      {ready?.unknown.length ? <div className={reply.unknown} data-reply-unknown=""><strong>{REPLY_UI.unknownTitle}</strong><ul>{ready.unknown.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}
      {keyOk ? null : <p className={styles.keyLine} data-talk-key={view.key}><span>{view.key === "invalid" ? TALK_UI.keyInvalid : TALK_UI.keyMissing}</span>{keyHref ? <a href={keyHref}>{TALK_UI.keyFix}</a> : null}</p>}
      <div className={reply.buttons}>
        <button type="button" className={reply.send} disabled={Boolean(busy) || !keyOk} onClick={() => void send()} data-talk-send=""><Send size={16} aria-hidden />{busy === "send" ? TALK_UI.sending : TALK_UI.send}</button>
        {again ? <button type="button" className={reply.again} disabled={Boolean(busy)} onClick={() => void write(true, Boolean(ready))} data-talk-again=""><RotateCw size={15} aria-hidden />{REPLY_UI.regenerate}</button> : null}
      </div>
      {busy === "draft" ? <p className={reply.line} role="status">{REPLY_UI.writing}</p> : note ? <p className={reply.line} role="status">{note}</p> : ready ? <small className={reply.hint}>{REPLY_UI.editHint}</small> : null}
    </section>

    <button type="button" className={styles.handled} disabled={Boolean(busy)} onClick={() => void toggleHandled()} data-talk-handled="">{view.thread.answeredAt ? TALK_UI.markOpen : TALK_UI.markDone}</button>
  </div>;
}
