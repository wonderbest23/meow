"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, MessageCircle } from "lucide-react";
import { PARTNER_MENU, TALK_CONNECT, fillTalk } from "../lib/cs-talktalk/copy";
import { talkCodeOf, talkLineOf, talkRequest } from "../lib/cs-talktalk/failure";
import type { TalkConnectionState } from "../lib/cs-talktalk/server";
import { askConfirm, showCopyText } from "./confirm-dialog";
import styles from "./talktalk-connect.module.css";

/*
 * 홈페이지 편집기 '문의 알림 · 손님 문의'의 네이버 톡톡 연결 칸(lib/cs-talktalk). 스위치가 꺼지면 길이 404 라 아무것도 그리지 않는다.
 *   연결 전: 한 줄 + [연결 시작](로그인한 계정만 — 받는 주소를 만든다)
 *   연결 뒤: ① 받는 주소(열쇠가 들어 있어 가린 채 · [보기]) + [주소 복사] → 파트너센터의 'Event 받을 URL' 칸에 ② 받을 일 켜기 ③ 보내기 키 넣기 ④ 다른 챗봇 끄기 · 상태 한 줄 · [연결 끊기]
 *   보내기 키는 봉인해서만 두고 다시 보여 주지 않는다(넣은 칸은 저장하면 비운다). AI 를 부르지 않는다.
 * 메뉴 이름(PARTNER_MENU)은 파트너센터 화면에 적힌 그대로다. 한국어는 lib/cs-talktalk/copy.ts 에서만 읽는다.
 */
export function TalkTalkConnect({ projectId, fixture }: { projectId: string | null; fixture?: TalkConnectionState }) {
  const [state, setState] = useState<TalkConnectionState | null>(fixture ?? null);
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  /** 받는 주소에는 열쇠가 들어 있다 — 가린 채 보이고 [보기]를 눌렀을 때만(표식 data-secret-display · 규칙 시험 37) */
  const [showUrl, setShowUrl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const base = projectId ? `/api/projects/${encodeURIComponent(projectId)}/talktalk` : null;

  useEffect(() => {
    if (fixture || !base) return;
    let alive = true;
    // 꺼져 있으면(404) · 읽지 못하면 아무것도 그리지 않는다 — 다른 칸을 가리지 않는다
    void talkRequest<{ talk: TalkConnectionState }>(base, "GET").then((data) => { if (alive) setState(data.talk); }).catch(() => undefined);
    return () => { alive = false; };
  }, [base, fixture]);

  async function run(method: "POST" | "PUT" | "DELETE", body?: unknown, done?: string) {
    if (!base || busy || fixture) return;
    setBusy(true); setNote("");
    try {
      const data = await talkRequest<{ talk: TalkConnectionState }>(base, method, body);
      setState(data.talk);
      if (done) setNote(done);
      if (method === "PUT") setKey("");
    } catch (error) {
      setNote(talkLineOf(error));
      if (talkCodeOf(error) === "TALKTALK_OFF") setState(null);
    } finally { setBusy(false); }
  }

  async function copy(url: string) {
    try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { void showCopyText(url); }
  }

  async function disconnect() {
    if (!await askConfirm({ message: TALK_CONNECT.disconnectConfirm, confirmLabel: TALK_CONNECT.disconnectYes, danger: true })) return;
    await run("DELETE", undefined, TALK_CONNECT.disconnected);
  }

  if (!state) return null;
  const head = <p className={styles.title}><MessageCircle size={16} aria-hidden /><strong>{TALK_CONNECT.title}</strong>{state.connected && state.live ? <span className={styles.live} data-talk-live="">{TALK_CONNECT.liveTag}</span> : null}</p>;

  if (!state.connected) return <section className={styles.box} data-talk-connect="off">
    {head}
    <p className={styles.line}>{TALK_CONNECT.line}</p>
    <button type="button" className={styles.primary} disabled={busy} onClick={() => void run("POST")} data-talk-start="">{TALK_CONNECT.start}</button>
    {note ? <p className={styles.note} role="status">{note}</p> : null}
  </section>;

  return <section className={styles.box} data-talk-connect="on">
    {head}
    <p className={styles.line}>{state.live ? TALK_CONNECT.line : TALK_CONNECT.waiting}</p>
    <ol className={styles.steps}>
      <li>
        <span>{fillTalk(TALK_CONNECT.step1, PARTNER_MENU)}</span>
        {state.url ? <div className={styles.urlRow}>
          <input className={styles.url} type={showUrl ? "text" : "password"} value={state.url} readOnly aria-label={PARTNER_MENU.eventUrl} autoComplete="off" spellCheck={false} onFocus={(event) => event.currentTarget.select()} data-talk-url="" data-secret-display="" />
          <button type="button" className={styles.eye} onClick={() => setShowUrl((shown) => !shown)} aria-label={showUrl ? TALK_CONNECT.hideUrl : TALK_CONNECT.showUrl} aria-pressed={showUrl} data-talk-url-show="">{showUrl ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button>
          <button type="button" className={styles.secondary} onClick={() => void copy(state.url!)} data-talk-copy="" data-secret-copy="">{copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}{copied ? TALK_CONNECT.copied : TALK_CONNECT.copy}</button>
        </div> : <p className={styles.note} role="status">{TALK_CONNECT.unavailable}</p>}
      </li>
      <li><span>{fillTalk(TALK_CONNECT.step2, PARTNER_MENU)}</span></li>
      <li>
        <span>{fillTalk(TALK_CONNECT.step3, PARTNER_MENU)}</span>
        <form className={styles.keyRow} onSubmit={(event) => { event.preventDefault(); void run("PUT", { key }, TALK_CONNECT.keySaved); }}>
          <input className={styles.key} type={showKey ? "text" : "password"} value={key} onChange={(event) => setKey(event.target.value)} placeholder={TALK_CONNECT.keyPlaceholder} aria-label={TALK_CONNECT.keyLabel} autoComplete="off" spellCheck={false} data-talk-key-input="" />
          <button type="button" className={styles.eye} onClick={() => setShowKey((shown) => !shown)} aria-label={showKey ? TALK_CONNECT.hideKey : TALK_CONNECT.showKey} aria-pressed={showKey} data-talk-key-show="">{showKey ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}</button>
          <button type="submit" className={styles.secondary} disabled={busy || !key.trim()} data-talk-key-save="">{TALK_CONNECT.saveKey}</button>
        </form>
        {state.key === "ok" ? <p className={styles.ok} data-talk-key="ok"><Check size={14} aria-hidden />{TALK_CONNECT.keySaved}</p> : <p className={styles.warn} data-talk-key={state.key}>{state.key === "invalid" ? TALK_CONNECT.keyInvalid : TALK_CONNECT.keyNeeded}</p>}
      </li>
      <li><span>{TALK_CONNECT.step4}</span></li>
    </ol>
    {state.aiOn ? null : <p className={styles.line}>{TALK_CONNECT.aiOff}</p>}
    {note ? <p className={styles.note} role="status">{note}</p> : null}
    <button type="button" className={styles.text} disabled={busy} onClick={() => void disconnect()} data-talk-disconnect="">{TALK_CONNECT.disconnect}</button>
  </section>;
}
