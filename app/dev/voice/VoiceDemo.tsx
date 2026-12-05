"use client";

import { ArrowUp, Mic, MicOff, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createFakeSink, createFakeVoice, fakeAudio } from "../../../lib/voice/providers/fake";
import { createVoiceSession, type VoiceLine, type VoiceReply, type VoiceSession, type VoiceView } from "../../../lib/voice/session";
import type { VoiceFailure } from "../../../lib/voice/types";
import { VoiceButton } from "./VoiceButton";
import { ensureMicrophone } from "../../../lib/native-device";
import styles from "../../plan/talk/voice/voice.module.css";

/*
 * 휴대폰 크기 통화 화면 — 상태 한 줄 · 진행 중 받아쓰기 · 음소거 · 끝내기 · 통화 중에도 글 입력.
 * 가짜 업체(lib/voice/providers/fake.ts)와 가짜 답으로 대본을 흘린다: 처음 한 번 연결 실패(1초 뒤 다시) → 손님 말 → 답을 말하는 중에 손님이 끼어듦 → 다시 답.
 * 주소로 장면을 고른다: ?fail=1 끝내 연결 실패 · ?off=1 열쇠가 없을 때의 꺼진 단추(운영 상태 그대로) · ?script=0 대본 없이 글로만.
 */
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** 화면에 보이는 글 — 굵은 글씨와 링크 이름만 그린다(시연용 간단한 그리기. 읽는 말은 lib/voice/speakable.ts 가 따로 만든다) */
function shown(text: string) {
  const plain = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]*)\]?\(?[^)\s]*$/, "$1");
  return plain.split(/(\*\*[^*]+\*\*)/).map((part, index) => (part.length > 4 && part.startsWith("**") && part.endsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> : part.replace(/\*\*/g, "")));
}
const ANSWERS: [RegExp, string][] = [
  [/계약서|없으면/, "임대차계약서가 없어도 **집 주소**로 먼저 낼 수 있어요. 나중에 가게를 구하면 주소만 바꾸면 돼요."],
  [/./, "**사업자등록**은 홈택스에서 20분이면 끝나요. 준비할 것은 신분증과 임대차계약서 두 가지예요.\n\n- 자세한 안내: [홈택스 바로 가기](https://hometax.go.kr)\n- 담당 창구 010-0000-0000\n\n원하시면 제가 대신 신청서를 채워 드릴게요."],
];
const fakeReply: VoiceReply = async function* (text, signal) {
  const answer = ANSWERS.find(([pattern]) => pattern.test(text))![1];
  await wait(900);
  for (let i = 0; i < answer.length && !signal.aborted; i += 6) { yield answer.slice(i, i + 6); await wait(45); }
};

export default function VoiceDemo({ live }: { live: { enabled: boolean; line: string } }) {
  const [view, setView] = useState<VoiceView | null>(null);
  const [lines, setLines] = useState<VoiceLine[]>([]);
  const [level, setLevel] = useState(0);
  const [draft, setDraft] = useState("");
  const [scene, setScene] = useState<{ off: boolean; fail: boolean; script: boolean } | null>(null);
  const session = useRef<VoiceSession | null>(null);
  const logEnd = useRef<HTMLDivElement | null>(null);
  useEffect(() => { const query = new URLSearchParams(window.location.search); setScene({ off: query.get("off") === "1", fail: query.get("fail") === "1", script: query.get("script") !== "0" }); }, []);
  useEffect(() => { logEnd.current?.scrollIntoView({ block: "end" }); }, [lines, view?.reply, view?.partial]);
  useEffect(() => () => { void session.current?.end(); }, []);

  async function start() {
    if (!scene || session.current) return;
    // 📞 를 누른 직후 — 앱 안이면 마이크 권한(앱 설명 없이 곧바로 시스템 창, 실측 12-6). 웹 · 옛 앱은 그대로 지나간다
    if (!(await ensureMicrophone())) return;
    const failures: VoiceFailure[] = scene.fail ? ["unreachable", "unreachable", "unreachable", "unreachable"] : ["unreachable"];
    const fake = createFakeVoice({ joinFailures: failures, pause: () => wait(110), charsPerChunk: 4 });
    const sink = createFakeSink(() => setLevel((value) => value + 1));
    const call = createVoiceSession({
      providers: fake.providers, sink, reply: fakeReply, enabled: true, callId: "demo", identity: "demo",
      sleep: wait, now: () => Date.now(), onChange: setView, onLine: (line) => setLines((all) => [...all, line]),
    });
    session.current = call;
    setLines([]);
    await call.start();
    if (!scene.script || call.view().state !== "listening") return;
    // 대본 — 마이크 대신 가짜 받아쓰기가 손님 말을 흘린다
    const say = async (parts: string[], gap = 320) => { for (const [index, part] of parts.entries()) { if (call.view().state === "ended") return; call.pushAudio(fakeAudio(index)); fake.hear(index === parts.length - 1 ? "final" : "partial", part); await wait(gap); } };
    await wait(700);
    await say(["사업자", "사업자등록 하려면", "사업자등록 하려면 뭐가 필요해요?", "사업자등록 하려면 뭐가 필요해요?"]);
    // 답을 말하는 중에 끼어든다
    for (let i = 0; i < 80 && call.view().state !== "speaking"; i++) await wait(100);
    await wait(2600);
    await say(["아 잠깐만요", "아 잠깐만요, 임대차계약서가", "아 잠깐만요, 임대차계약서가 없으면요?", "아 잠깐만요, 임대차계약서가 없으면요?"], 420);
  }
  function send(event: FormEvent) { event.preventDefault(); if (session.current?.sendText(draft)) setDraft(""); }
  function again() { session.current = null; setView(null); setLines([]); }

  const state = view?.state ?? "ready", inCall = view !== null && state !== "ended";
  return <main className={styles.page} data-voice-state={state}>
    <div className={styles.phone}>
      {view === null ? <section className={styles.idle}>
        <VoiceButton status={scene?.off ? live : { enabled: scene !== null, line: "" }} onStart={() => { void start(); }} className={styles.startButton} lineClassName={styles.offLine} />
      </section> : <>
        <header className={styles.head}>
          <div className={styles.orb} data-state={state} data-beat={level % 2} aria-hidden />
          <p className={styles.status} role="status" aria-live="polite" data-voice-status>{view.line}</p>
        </header>
        <div className={styles.log} data-voice-log>
          {lines.map((line, index) => <p key={index} className={line.role === "user" ? styles.user : styles.assistant} data-cut={line.cut ? "" : undefined}>{line.role === "user" ? line.text : shown(line.text)}</p>)}
          {view.reply ? <p className={styles.assistant} data-live>{shown(view.reply)}</p> : null}
          {view.partial ? <p className={styles.partial} data-voice-partial>{view.partial}</p> : null}
          <div ref={logEnd} />
        </div>
        {inCall ? <footer className={styles.foot}>
          <form className={styles.composer} onSubmit={send}>
            <input type="text" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="글로 보내기" aria-label="글로 보내기" enterKeyHint="send" autoComplete="off" />
            <button type="submit" className={styles.send} aria-label="보내기" data-on={draft.trim() ? "" : undefined}><ArrowUp aria-hidden /></button>
          </form>
          <div className={styles.controls}>
            <button type="button" className={styles.round} aria-label={view.muted ? "마이크 켜기" : "마이크 끄기"} aria-pressed={view.muted} data-voice-mute onClick={() => session.current?.setMuted(!view.muted)}>{view.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}</button>
            <button type="button" className={`${styles.round} ${styles.hangup}`} aria-label="통화 끝내기" data-voice-end onClick={() => { void session.current?.end(); }}><PhoneOff aria-hidden /></button>
          </div>
        </footer> : <footer className={styles.foot}><button type="button" className={styles.again} data-voice-again onClick={again}>다시 걸기</button></footer>}
      </>}
    </div>
  </main>;
}
