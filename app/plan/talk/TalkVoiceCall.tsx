"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Minimize2, Mic, MicOff, PhoneOff, Volume1, Volume2 } from "lucide-react";
import { browserSink, browserVoiceProviders } from "../../../lib/voice/browser";
import { vendorVoiceProviders } from "../../../lib/voice/vendor-browser";
import { browserMic } from "../../../lib/client/voice-mic";
import { callEndReason, type CallEnd } from "../../../lib/voice/call-end-reason";
import { autoCloseMs, CALL_BUTTONS, CALL_IDLE, callScreenStep, callStatusText, elapsedLabel, followSession, phaseOf, speakerVolume, type CallScreen, type CallScreenAction } from "../../../lib/voice/call-screen";
import { createFakeSink, createFakeVoice } from "../../../lib/voice/providers/fake";
import { createVoiceSession, type VoiceReply, type VoiceSession, type VoiceView } from "../../../lib/voice/session";
import { TALK_PARTNER } from "./talk-partner";
import { ScreenBackdrop } from "../../../components/screen-backdrop";
import styles from "./voice-call.module.css";

/*
 * 음성 대화 화면 — 동작 여섯(lib/voice/call-screen.ts): enter_voice_call(with_video) · hang_up_call · toggle_call_mute · toggle_call_speaker · minimize_call · expand_call.
 * 들어가는 자리: 입력창이 비었을 때의 검정 원(참고 앱: 빈 칸의 검정 원 = 음성 대화). 글을 쓰면 보내기 원으로 돌아간다.
 * 통화는 기존 상태 기계(lib/voice/session.ts) 그대로 — 손님 말(확정된 받아쓰기)은 대화의 보내기 길(ask = Talk 의 send)로 가서 말풍선 · 하루 횟수 · 동의가 채팅과 같다.
 * 시작 · 끝은 /api/talk/voice(하루 상한 · 통화 분). 미리보기는 가짜 업체(소리 없음). 이 기기에 음성 인식이 없으면 '통화를 연결할 수 없어요'.
 * 시작 답에 vendor: true 가 오면 업체 음성(lib/voice/vendor-browser.ts — 받아쓰기 Soniox 직접 · 말소리 ElevenLabs 서버 길), 없으면 지금처럼 브라우저 음성.
 * 화면 값 — 대입: 23-앱코드값 C-10 '음성 · 통화 화면 틀'(callControl 원 48 #FFF + 그림자 · 끊기 accentCallEnd #EE1717 · callBar #000@0.9 글 #FFF) · 상태 글 C-10 코드 그대로.
 * 규칙 시험: scripts/voice-call-screen.test.ts · scripts/ui-rules.d/notice-more.mjs(#620 뒤)
 */
type Ticket = { callId: string; ticket: string; vendor?: boolean };
/** status 0 = 답이 오지 않음 */
const voiceApi = (body: Record<string, unknown>) => fetch("/api/talk/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (res) => ({ ok: res.ok, status: res.status, body: (await res.json().catch(() => null)) as Partial<Ticket> | null })).catch(() => ({ ok: false, status: 0, body: null }));

export function TalkVoiceCall({ preview, ask, action, onAction }: {
  preview: boolean;
  /** 확정된 손님 말 하나 → 대화 답(글 조각) — Talk 의 보내기 길 */ ask: VoiceReply;
  /** 밖에서 들어온 동작(입력창의 검정 원 = enter_voice_call) — 번호가 바뀔 때마다 한 번 */ action: { id: number; act: CallScreenAction } | null;
  onAction?(screen: CallScreen): void;
}) {
  const [screen, setScreen] = useState<CallScreen>(CALL_IDLE);
  const [view, setView] = useState<VoiceView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [why, setWhy] = useState("");
  const session = useRef<VoiceSession | null>(null);
  const ticket = useRef<Ticket | null>(null);
  const speaker = useRef(true);
  speaker.current = screen.speaker;
  const askRef = useRef(ask);
  askRef.current = ask;

  const end = async () => {
    const open = session.current; session.current = null;
    await open?.end();
    const held = ticket.current; ticket.current = null;
    if (held) void voiceApi({ action: "end", ticket: held.ticket });
  };

  // 손님이 끊지 않았는데 끝나면 — 까닭 한 줄(표 하나: lib/voice/call-end-reason.ts)을 보이고, 손님이 닫을 때까지 화면을 둔다
  const failWith = (why: CallEnd) => {
    setWhy(callEndReason(why));
    setScreen((screen) => (screen.open && screen.phase !== "ended" ? { ...screen, phase: "failed", minimized: false } : screen));
  };

  const start = async () => {
    setWhy(""); setView(null);
    const reply = await voiceApi({ action: "start" })
    if (!reply.ok || !reply.body?.ticket || !reply.body.callId) { failWith({ by: "server", status: reply.ok ? 0 : reply.status }); return; }
    ticket.current = { callId: reply.body.callId, ticket: reply.body.ticket };
    const fake = preview ? createFakeVoice({ pause: () => new Promise((resolve) => setTimeout(resolve, 60)) }) : null;
    // 서버가 업체 길이 켜져 있다고 하면(vendor: true) 업체 음성(받아쓰기 Soniox · 말소리 ElevenLabs), 아니면 지금처럼 브라우저 음성
    const held = ticket.current.ticket;
    const vendor = !fake && reply.body.vendor === true ? vendorVoiceProviders({
      api: (body, signal) => fetch("/api/talk/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }),
      ticket: () => held, Socket: WebSocket as never, mic: browserMic(window as never), Audio: Audio as never,
      objectUrl: { create: (blob) => URL.createObjectURL(blob), revoke: (url) => URL.revokeObjectURL(url) },
      volume: () => speakerVolume(speaker.current), muted: () => current.current.muted,
    }) : null;
    const providers = fake?.providers ?? vendor?.providers ?? browserVoiceProviders(window as never, () => speakerVolume(speaker.current));
    if (!providers) { failWith({ by: "no_voice" }); void end(); return; }
    const call = createVoiceSession({
      providers, sink: fake ? createFakeSink() : vendor ? vendor.sink : browserSink(window as never), enabled: true, callId: ticket.current.callId, identity: "me",
      reply: (text, signal) => askRef.current(text, signal),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now: () => Date.now(),
      onChange: (next) => {
        if (next.state === "ended" && next.failure) setWhy(callEndReason({ by: "failure", failure: next.failure, wasLive: current.current.phase === "live" }));
        setView(next); setScreen((current) => followSession(current, phaseOf(next.state, next.failure), Date.now())); if (next.state === "ended") void end();
      },
    });
    session.current = call;
    await call.start();
  };

  // 동작 하나 — 화면 표(callScreenStep)로 다음 화면을 정하고, 바뀐 것만 통화에 옮긴다(상태 갱신 함수 밖에서 — 두 번 돌지 않게)
  const current = useRef(screen);
  current.current = screen;
  const act = (action: CallScreenAction) => {
    const before = current.current, next = callScreenStep(before, action)
    if (next === before) return;
    current.current = next; setScreen(next);
    if (action.kind === "enter_voice_call" && before.phase !== "connecting" && before.phase !== "live") void start();
    if (action.kind === "hang_up_call" && (before.phase === "connecting" || before.phase === "live")) void end();
    if (action.kind === "toggle_call_mute") session.current?.setMuted(next.muted);
    onAction?.(next);
  };

  // 밖에서 온 동작(입력창 검정 원)
  const seen = useRef(0);
  useEffect(() => { if (action && action.id !== seen.current) { seen.current = action.id; act(action.act); } });
  // 초시계 — 통화 중일 때만
  useEffect(() => { if (screen.phase !== "live") return; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, [screen.phase]);
  // '통화 종료'(손님이 끊음)는 잠깐 보이고 닫는다. 실패는 까닭 한 줄을 읽도록 손님이 닫을 때까지 둔다(autoCloseMs)
  useEffect(() => { const wait = autoCloseMs(screen.phase); if (wait === null) return; const timer = window.setTimeout(() => setScreen(CALL_IDLE), wait); return () => window.clearTimeout(timer); }, [screen.phase]);
  // 화면을 떠나면 끊는다
  useEffect(() => () => { void end(); }, []);

  if (!screen.open) return null;
  const status = callStatusText(screen), clock = screen.phase === "live" && screen.liveAt ? elapsedLabel(now - screen.liveAt) : "";
  const inCall = screen.phase === "connecting" || screen.phase === "live";

  if (screen.minimized) return <div className={styles.bar} role="region" aria-label="음성 대화" data-voice-call="bar">
    <button type="button" className={styles.barOpen} aria-label={CALL_BUTTONS.expand} onClick={() => act({ kind: "expand_call" })} data-call-action="expand_call">
      <AudioLines aria-hidden="true" /><span>{TALK_PARTNER}</span><span className={styles.barStatus}>{clock || status}</span>
    </button>
    <button type="button" className={styles.barEnd} aria-label={CALL_BUTTONS.hangUp} onClick={() => act({ kind: "hang_up_call" })} data-call-action="hang_up_call"><PhoneOff aria-hidden="true" /></button>
  </div>;

  return <section className={styles.screen} role="dialog" aria-modal="true" aria-label="음성 대화" data-voice-call="full" data-phase={screen.phase} data-screen-bg="white">
    <ScreenBackdrop tone="white" />
    <div className={styles.who}>
      <span className={styles.mark} data-live={screen.phase === "live" ? "" : undefined}><img src="/today-startup-mark-2026-128.webp" width="96" height="96" alt="" /></span>
      <strong>{TALK_PARTNER}</strong>
      <p className={styles.status} role="status" aria-live="polite" data-call-status="">{status}{clock && <span className={styles.clock}> · {clock}</span>}</p>
      {why && screen.phase === "failed" && <p className={styles.why} role="alert" data-call-why="">{why}</p>}
      {inCall && (view?.partial || view?.reply) ? <p className={styles.words}>{view.partial || view.reply}</p> : null}
    </div>
    <div className={styles.controls}>
      <button type="button" className={styles.control} aria-label={CALL_BUTTONS.speaker(screen.speaker)} aria-pressed={screen.speaker} disabled={!inCall} onClick={() => act({ kind: "toggle_call_speaker" })} data-call-action="toggle_call_speaker">{screen.speaker ? <Volume2 aria-hidden="true" /> : <Volume1 aria-hidden="true" />}</button>
      <button type="button" className={styles.control} aria-label={CALL_BUTTONS.mute(screen.muted)} aria-pressed={screen.muted} disabled={!inCall} onClick={() => act({ kind: "toggle_call_mute" })} data-call-action="toggle_call_mute">{screen.muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}</button>
      <button type="button" className={styles.control} aria-label={CALL_BUTTONS.minimize} disabled={!inCall} onClick={() => act({ kind: "minimize_call" })} data-call-action="minimize_call"><Minimize2 aria-hidden="true" /></button>
      <button type="button" className={styles.end} aria-label={CALL_BUTTONS.hangUp} onClick={() => act({ kind: "hang_up_call" })} data-call-action="hang_up_call"><PhoneOff aria-hidden="true" /></button>
    </div>
  </section>;
}
