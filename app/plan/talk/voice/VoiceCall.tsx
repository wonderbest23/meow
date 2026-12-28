"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUp, Mic, MicOff, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFakeSink, createFakeVoice } from "../../../../lib/voice/providers/fake";
import { createVoiceSession, type VoiceLine, type VoiceReply, type VoiceSession, type VoiceView } from "../../../../lib/voice/session";
import { VOICE_OFF_LINE } from "../../../../lib/voice/config";
import { ensureMicrophone, hideCallNotice, onCallHangUp, showCallNotice } from "../../../../lib/native-device";
import { talkCallFeatures } from "../TalkVoice";
import { VoiceButton } from "../../../dev/voice/VoiceButton";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import base from "../profile/profile.module.css";
import styles from "./voice.module.css";

/*
 * 뒤로 단추는 프로필 · 대기 화면과 같은 왼쪽 위 원 하나(profile.module.css .back)를 쓴다.
 * 음성 대화 화면 — 누르면 마이크(실측 12-6) → 통화. 계정 스위치는 /api/talk/calls(음성 · 미리 보기)가 정한다.
 *   미리 보기 계정: 가짜 업체(lib/voice/providers/fake.ts) — 글로 보내면 답을 읽는 흐름까지.
 *   음성이 켜진 계정이어도 실제 업체 연결 전에는 꺼진 단추 + 한 줄(사장님 차례: 업체 고르기).
 */
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const previewReply: VoiceReply = async function* (_text, signal) {
  const answer = "미리 보기 통화예요. 실제 음성 업체를 연결하면 여기서 바로 답해 드려요.";
  await wait(500);
  for (let i = 0; i < answer.length && !signal.aborted; i += 6) { yield answer.slice(i, i + 6); await wait(40); }
};

export default function VoiceCall() {
  const [mode, setMode] = useState<"loading" | "preview" | "off">("loading");
  const [view, setView] = useState<VoiceView | null>(null);
  const [lines, setLines] = useState<VoiceLine[]>([]);
  const [level, setLevel] = useState(0);
  const [draft, setDraft] = useState("");
  const session = useRef<VoiceSession | null>(null);
  useEffect(() => { void talkCallFeatures().then((features) => setMode(features.preview ? "preview" : "off")); }, []);
  useEffect(() => () => { void session.current?.end(); void hideCallNotice(); }, []);
  // 통화 중 알림 — 연결되면 초시계, 음소거 문구, 끝나면 지움(명세 04 5장)
  const connectedAt = useRef<number | null>(null);
  useEffect(() => {
    if (!view) return;
    if (view.state === "ended") { connectedAt.current = null; void hideCallNotice(); return; }
    if (view.state !== "connecting" && connectedAt.current === null) connectedAt.current = Date.now();
    void showCallNotice({ name: "오늘창업", connectedAt: connectedAt.current ?? undefined, muted: view.muted });
  }, [view?.state, view?.muted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let off: (() => void) | null = null; void onCallHangUp(() => { void session.current?.end(); }).then((remove) => { off = remove; }); return () => off?.(); }, []);

  async function start() {
    if (mode !== "preview" || session.current) return;
    if (!(await ensureMicrophone())) return;
    const fake = createFakeVoice({ joinFailures: [], pause: () => wait(110), charsPerChunk: 4 });
    const call = createVoiceSession({
      providers: fake.providers, sink: createFakeSink(() => setLevel((value) => value + 1)), reply: previewReply, enabled: true, callId: "preview", identity: "preview",
      sleep: wait, now: () => Date.now(), onChange: setView, onLine: (line) => setLines((all) => [...all, line]),
    });
    session.current = call;
    setLines([]);
    await call.start();
  }
  function send(event: FormEvent) { event.preventDefault(); if (session.current?.sendText(draft)) setDraft(""); }
  function again() { session.current = null; setView(null); setLines([]); }

  const state = view?.state ?? "ready", inCall = view !== null && state !== "ended";
  return <main className={styles.page} data-voice-state={state} data-screen-bg="white">
    <ScreenBackdrop tone="white" />
    <div className={styles.phone}>
      <Link href="/plan/talk" className={base.back} aria-label="대화로 돌아가기" data-voice-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden /></Link>
      {view === null ? <section className={styles.idle}>
        <VoiceButton status={mode === "preview" ? { enabled: true, line: "" } : { enabled: false, line: mode === "loading" ? "" : VOICE_OFF_LINE }} onStart={() => { void start(); }} className={styles.startButton} lineClassName={styles.offLine} />
      </section> : <>
        <header className={styles.head}>
          <div className={styles.orb} data-state={state} data-beat={level % 2} aria-hidden />
          <p className={styles.status} role="status" aria-live="polite" data-voice-status>{view.line}</p>
        </header>
        <div className={styles.log} data-voice-log>
          {lines.map((line, index) => <p key={index} className={line.role === "user" ? styles.user : styles.assistant}>{line.text}</p>)}
          {view.reply ? <p className={styles.assistant} data-live>{view.reply}</p> : null}
          {view.partial ? <p className={styles.partial}>{view.partial}</p> : null}
        </div>
        {inCall ? <footer className={styles.foot}>
          <form className={styles.composer} onSubmit={send}>
            <input type="text" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="글로 보내기" aria-label="글로 보내기" enterKeyHint="send" autoComplete="off" />
            <button type="submit" className={styles.send} aria-label="보내기" data-on={draft.trim() ? "" : undefined}><ArrowUp aria-hidden /></button>
          </form>
          <div className={styles.controls}>
            <button type="button" className={styles.round} aria-label={view.muted ? "마이크 켜기" : "마이크 끄기"} aria-pressed={view.muted} onClick={() => session.current?.setMuted(!view.muted)}>{view.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}</button>
            <button type="button" className={`${styles.round} ${styles.hangup}`} aria-label="통화 종료" onClick={() => { void session.current?.end(); }}><PhoneOff aria-hidden /></button>
          </div>
        </footer> : <footer className={styles.foot}><button type="button" className={styles.again} onClick={again}>다시 걸기</button></footer>}
      </>}
    </div>
  </main>;
}
