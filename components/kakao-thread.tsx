"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCw, Send, Sparkles } from "lucide-react";
import { REPLY_REASONS, REPLY_UI } from "../lib/cs-reply/copy";
import { KAKAO_LIMITS } from "../lib/cs-kakao/config";
import { KAKAO_CONNECT, KAKAO_UI } from "../lib/cs-kakao/copy";
import { kakaoCodeOf, kakaoLineOf, kakaoRequest } from "../lib/cs-kakao/failure";
import type { KakaoReplyState, KakaoThreadView } from "../lib/cs-kakao/server";
import reply from "./inquiry-reply.module.css";
import styles from "./talktalk-thread.module.css";

/*
 * 손님 문의 상세의 카카오톡 채널 대화(lib/cs-kakao — 스위치가 꺼지면 목록에 카카오 대화가 오지 않으니 이 칸도 그려지지 않는다).
 *   대화를 열면 말들을 읽고, 이번 차례 초안이 아직이면 한 번 쓴다(손님이 [14세 이상 · AI 동의]를 누른 대화 · 사장님이 연 대화만 AI 에 간다 — AI 국외 이전 동의 문을 지난다).
 *   답 칸은 늘 있다 — 초안이 오면 채워 두고(사장님이 이미 쓴 글은 덮지 않는다), 없으면 사장님이 직접 쓴다.
 *   [카카오로 보내기]를 누를 때만 손님에게 간다(고친 그대로 · 1건 15원). 단추를 잠그는 때: 보내기 키가 없거나 틀림(그 한 줄 + [키 넣으러 가기]) ·
 *   채널 친구가 아닌 손님(카카오가 보내지 않는다 — 다른 길 한 줄: 상담 연결 뒤 1:1 채팅).
 *   누름마다 번호(sendId)를 붙인다 — 끊겨 같은 글로 다시 누르면 같은 번호라 서버가 두 번 보내지 않는다(톡톡 대화 칸과 같은 규칙).
 *   카카오가 접수한 답은 손님 채팅방에 닿을 때까지(이벤트 블록이 우리 스킬로 그 답을 그리러 올 때까지) '보내는 중' — 그동안 잠깐씩 다시 읽는다(2분 안).
 *   같은 글을 다시 눌러 서버가 보내지 않았으면(notSent repeat) '다시 보내지 않았어요' 한 줄.
 * 한국어는 lib/cs-kakao/copy.ts · lib/cs-reply/copy.ts 에서만 읽는다. 모양은 톡톡 대화 칸과 같은 CSS. 화면 규칙: scripts/ui-rules.d/kakao.mjs(/dev/kakao 장면)
 */
type Props = {
  projectId: string;
  threadId: string;
  /** 보내기 키를 넣는 곳(홈페이지 편집의 문의 칸) */
  keyHref?: string;
  onHandled?: (threadId: string, answeredAt: string | null) => void;
  /** 화면 규칙 장면 — 길을 부르지 않고 이 대화를 그린다 */
  fixture?: KakaoThreadView;
  /** 화면 규칙 장면 — 처음부터 보이는 한 줄(보낸 뒤 접수 한 줄 등) */
  fixtureNote?: string;
};

const clock = (iso: string) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? "" : at.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
};

function statusOf(state: KakaoReplyState): string {
  switch (state.kind) {
    case "off": return KAKAO_CONNECT.aiOff;
    case "refused": return REPLY_UI.refused;
    case "skipped": return { no_consent: KAKAO_UI.noConsent, before_consent: KAKAO_UI.beforeConsent, sensitive: KAKAO_UI.sensitive, no_message: KAKAO_UI.noMessage }[state.why];
    case "pending": return state.stale ? KAKAO_UI.stale : REPLY_UI.writing;
    case "drafting": return REPLY_UI.writing;
    case "failed": return REPLY_UI.failed;
    case "limit": return REPLY_UI.limit;
    case "not_published": return REPLY_UI.notPublished;
    default: return "";
  }
}

export function KakaoThread({ projectId, threadId, keyHref, onHandled, fixture, fixtureNote }: Props) {
  const [view, setView] = useState<KakaoThreadView | null>(fixture ?? null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [text, setText] = useState(fixture?.reply.kind === "ready" ? fixture.reply.draft : "");
  const [busy, setBusy] = useState<"" | "draft" | "send" | "handled">("");
  const [note, setNote] = useState(fixtureNote ?? "");
  const started = useRef(false);
  const textNow = useRef(text);
  const area = useRef<HTMLTextAreaElement>(null);
  /** 이 글의 누름 번호 — 글이 바뀌면 새 누름 */
  const sendId = useRef<{ text: string; id: string } | null>(null);
  const lastDraft = useRef(fixture?.reply.kind === "ready" ? fixture.reply.draft : "");
  const base = `/api/projects/${encodeURIComponent(projectId)}/kakao/threads/${encodeURIComponent(threadId)}`;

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
  const fill = (next: KakaoReplyState, force: boolean) => {
    if (next.kind !== "ready") return;
    if (force || !textNow.current.trim() || textNow.current === lastDraft.current) type(next.draft);
    lastDraft.current = next.draft;
  };
  const showReply = (next: KakaoReplyState, force = false) => {
    setView((current) => (current ? { ...current, reply: next } : current));
    fill(next, force);
  };

  async function write(regenerate: boolean, hadDraft: boolean) {
    if (fixture) return;
    setBusy("draft"); setNote("");
    try {
      const data = await kakaoRequest<{ reply: KakaoReplyState }>(base, "POST", regenerate ? { regenerate: true } : {});
      // 다시 쓰기가 막혀도(한도) 지금 초안은 그대로 둔다
      if (regenerate && hadDraft && data.reply.kind === "limit") { setNote(REPLY_UI.limit); return; }
      showReply(data.reply, regenerate);
      if (regenerate && data.reply.kind === "ready" && data.reply.retryFailed) setNote(REPLY_UI.retryFailed);
    } catch (error) {
      // 동의 안 함 · 잠시 실패 — 그 한 줄만. 답 칸은 그대로라 직접 쓸 수 있다('쓰는 중'에 머물지 않는다)
      setNote(kakaoLineOf(error));
      if (!regenerate) setView((current) => (current && (current.reply.kind === "pending" || current.reply.kind === "drafting") ? { ...current, reply: { kind: "none" } } : current));
    } finally { setBusy(""); }
  }

  useEffect(() => {
    if (fixture || started.current) return;
    started.current = true;
    let alive = true;
    void (async () => {
      try {
        const data = await kakaoRequest<{ view: KakaoThreadView }>(base, "GET");
        if (!alive) return;
        setView(data.view);
        fill(data.view.reply, false);
        if (data.view.reply.kind === "pending") await write(false, false);
      } catch (error) {
        if (alive) { setLoadFailed(true); setNote(kakaoLineOf(error)); }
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
      void kakaoRequest<{ view: KakaoThreadView }>(base, "GET").then((data) => {
        if (data.view.reply.kind === "drafting") return;
        clearInterval(timer);
        setView(data.view);
        fill(data.view.reply, false);
      }).catch(() => undefined);
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  // 접수된 답이 손님 채팅방에 닿기를 기다리는 동안 잠깐씩 다시 읽는다(닿으면 '보냄' · 처리 완료 — 2분 넘으면 '갔는지 모름'으로 보인다)
  const waiting = view?.messages.some((message) => message.dir === "out" && message.state === "sending") ?? false;
  useEffect(() => {
    if (fixture || !waiting) return;
    let tries = 0;
    const limit = Math.ceil(KAKAO_LIMITS.confirmMs / 4000) + 1;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > limit) { clearInterval(timer); return; }
      void kakaoRequest<{ view: KakaoThreadView }>(base, "GET").then((data) => {
        setView((current) => (current ? { ...data.view, reply: current.reply } : data.view));
        if (data.view.messages.some((message) => message.dir === "out" && message.state === "sending")) return;
        clearInterval(timer);
        onHandled?.(threadId, data.view.thread.answeredAt);
      }).catch(() => undefined);
    }, 4000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  async function send() {
    if (!view || busy || fixture) return;
    if (!text.trim()) { setNote(KAKAO_UI.empty); return; }
    setBusy("send"); setNote("");
    const drafted = view.reply.kind === "ready" ? view.reply.draft : null;
    if (!sendId.current || sendId.current.text !== text) sendId.current = { text, id: crypto.randomUUID() };
    try {
      const data = await kakaoRequest<{ view: KakaoThreadView }>(base, "PUT", { text, edited: drafted === null || text.trim() !== drafted.trim(), sendId: sendId.current.id });
      setView(data.view);
      sendId.current = null;
      // 같은 글이 이미 보냄 · 보내는 중 — 서버가 보내지 않았다(글 칸은 그대로)
      if (data.view.notSent === "repeat") { setNote(KAKAO_UI.repeatNotSent); return; }
      // '보냈어요'는 보낸 줄이 보냄일 때만 — 접수(보내는 중)면 그 한 줄, 갔는지 모르는 줄이면 그 한 줄을 보이고 글은 그대로 둔다
      const mine = data.view.messages.filter((message) => message.dir === "out").at(-1);
      if (mine && mine.state === "unknown") { setNote(KAKAO_UI.sendUnknown); return; }
      type(""); lastDraft.current = "";
      setNote(mine?.state === "sending" ? KAKAO_UI.accepted : KAKAO_UI.sent);
      onHandled?.(threadId, data.view.thread.answeredAt);
    } catch (error) {
      setNote(kakaoLineOf(error));
      // 서버가 답을 준 실패면 새 누름으로(번호를 버린다) — 답 없이 끊긴 것 · 겹침(앞 요청이 아직 서버에서 도는 중)은 같은 번호로 다시 보낸다
      const code = kakaoCodeOf(error);
      if (code && code !== "SEND_BUSY") sendId.current = null;
      // 키 상태 · 새 말이 바뀌었을 수 있다 — 조용히 다시 읽는다(글 칸은 그대로)
      void kakaoRequest<{ view: KakaoThreadView }>(base, "GET").then((data) => setView(data.view)).catch(() => undefined);
    } finally { setBusy(""); }
  }

  async function toggleHandled() {
    if (!view || busy || fixture) return;
    setBusy("handled"); setNote("");
    try {
      const data = await kakaoRequest<{ answeredAt: string | null }>(base, "PATCH", { handled: view.thread.answeredAt === null });
      setView((current) => (current ? { ...current, thread: { ...current.thread, answeredAt: data.answeredAt } } : current));
      onHandled?.(threadId, data.answeredAt);
    } catch (error) { setNote(kakaoLineOf(error)); } finally { setBusy(""); }
  }

  if (!view) {
    return loadFailed
      ? <p className={styles.notice} role="alert" data-kakao-thread="error">{note || KAKAO_UI.loadFailed}</p>
      : <p className={reply.writing} role="status" data-kakao-thread="loading">{KAKAO_UI.loading}</p>;
  }

  const state = view.reply;
  const ready = state.kind === "ready" ? state : null;
  const status = statusOf(state);
  const again = (state.kind === "ready" || state.kind === "failed") && state.regenLeft > 0;
  const keyOk = view.key === "ok";
  /** 보낼 수 있나 — 키가 맞고 · 채널 친구인 손님(Event API 는 친구에게만) */
  const canSend = keyOk && view.thread.friend;

  return <div className={styles.wrap} data-kakao-thread="">
    <ol className={styles.messages} data-kakao-messages="">
      {view.messages.map((message) => message.dir === "notice" || message.dir === "auto" || message.dir === "consent"
        ? <li key={message.id} className={styles.system} data-kakao-dir={message.dir}><span>{message.dir === "notice" ? KAKAO_UI.noticeSent : message.dir === "consent" ? KAKAO_UI.consentSaid : KAKAO_UI.refusedSent}</span><time dateTime={message.at}>{clock(message.at)}</time></li>
        : <li key={message.id} className={message.dir === "in" ? styles.in : styles.out} data-kakao-dir={message.dir}>
          {message.dir === "in" ? null : <small className={styles.who}>{KAKAO_UI.youSaid}</small>}
          <p>{message.text}</p>
          {message.dir === "out" && message.state !== "done" ? <small className={styles.mark} data-kakao-state={message.state}>{message.state === "unknown" ? KAKAO_UI.unknownMark : KAKAO_UI.sending}</small> : null}
          <time dateTime={message.at}>{clock(message.at)}</time>
        </li>)}
    </ol>

    <section className={reply.reply} data-kakao-reply={state.kind} aria-label={KAKAO_UI.replyLabel}>
      <div className={reply.head}>
        {ready ? <span className={reply.tag}><Sparkles size={13} aria-hidden />{REPLY_UI.tag}</span> : <strong className={styles.label}>{KAKAO_UI.replyLabel}</strong>}
        {ready?.need === "owner" ? <span className={reply.check} data-reply-check="">{REPLY_UI.check}</span> : null}
      </div>
      {status ? <p className={styles.status} data-kakao-status="">{state.kind === "pending" || state.kind === "drafting" ? <Sparkles size={14} aria-hidden /> : null}{status}</p> : null}
      <textarea ref={area} className={`${reply.text} ${styles.grow}`} value={text} rows={4} placeholder={KAKAO_UI.replyPlaceholder} onChange={(event) => type(event.target.value)} aria-label={KAKAO_UI.replyLabel} data-kakao-text="" />
      {ready?.reasons.length ? <ul className={reply.reasons} data-reply-reasons="">{ready.reasons.map((reason) => <li key={reason}>{REPLY_REASONS[reason]}</li>)}</ul> : null}
      {ready?.unknown.length ? <div className={reply.unknown} data-reply-unknown=""><strong>{REPLY_UI.unknownTitle}</strong><ul>{ready.unknown.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}
      {keyOk ? null : <p className={styles.keyLine} data-kakao-key={view.key}><span>{view.key === "invalid" ? KAKAO_UI.keyInvalid : KAKAO_UI.keyMissing}</span>{keyHref ? <a href={keyHref}>{KAKAO_UI.keyFix}</a> : null}</p>}
      {view.thread.friend ? null : <p className={styles.keyLine} data-kakao-friend="no"><span>{KAKAO_UI.notFriendNext} {KAKAO_UI.notFriend}</span></p>}
      <div className={reply.buttons}>
        <button type="button" className={reply.send} disabled={Boolean(busy) || !canSend} onClick={() => void send()} data-kakao-send=""><Send size={16} aria-hidden />{busy === "send" ? KAKAO_UI.sending : KAKAO_UI.send}</button>
        {again ? <button type="button" className={reply.again} disabled={Boolean(busy)} onClick={() => void write(true, Boolean(ready))} data-kakao-again=""><RotateCw size={15} aria-hidden />{REPLY_UI.regenerate}</button> : null}
      </div>
      {canSend ? <small className={reply.hint} data-kakao-cost="">{KAKAO_UI.cost}</small> : null}
      {busy === "draft" ? <p className={reply.line} role="status">{REPLY_UI.writing}</p> : note ? <p className={reply.line} role="status" data-kakao-note="">{note}</p> : ready ? <small className={reply.hint}>{REPLY_UI.editHint}</small> : null}
    </section>

    <button type="button" className={styles.handled} disabled={Boolean(busy)} onClick={() => void toggleHandled()} data-kakao-handled="">{view.thread.answeredAt ? KAKAO_UI.markOpen : KAKAO_UI.markDone}</button>
  </div>;
}
