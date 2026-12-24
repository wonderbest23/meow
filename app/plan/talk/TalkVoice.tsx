"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, X } from "lucide-react";
import { ensureMicrophone } from "../../../lib/native-device";
import { browserDictation, DICTATION_LINES, DICTATION_QUIET_MS, dictationDraft, dictationView, fakeDictation, MIC_OFF_ALERT, pickDictation, recognitionOf, vendorDictation, type DictationEngine, type DictationPhase, type DictationSession } from "../../../lib/voice/dictation";
import styles from "./talk.module.css";
import { useT } from "../../../lib/i18n/client";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 입력창 🎤 받아쓰기 — 참고 앱 실측 자리 · 크기(lib/talk/measured-voice.json: 누르는 자리 44×48 · 선 마이크 24 · 원 왼쪽 5, 명세 10 §3-10 [+] 글 🎤 ●).
 * 음성 스위치(TALK_VOICE_ENABLED) + 운영자일 때만 그린다(/api/talk/calls). 받아쓸 길이 없으면(브라우저 음성 인식 · 업체 · 미리보기 가짜 모두 없음) 그리지 않는다.
 *   마이크 권한(실측 §12-6): 앱 설명 없이 곧바로 브라우저 권한 창 · 처음 거절하면 아무 안내 없이 돌아옴 · 이미 막혀 있으면(denied) 시스템 알림창 하나(MIC_OFF_ALERT)
 *   누르면 곧바로 입력창이 받아쓰기 줄로 바뀐다(TalkDictationBar) — 말은 위 글 칸에 찍히고, 아래는 파형 · ✕(취소 — 원래 글로) · ✓(완료 — 글이 남는다). [+] · 보내기는 숨고 대화 칸은 쉰다(Talk.tsx dictating).
 *   모양의 근거: 설치된 Claude 앱의 받아쓰기 줄(lib/talk/measured-voice.json dictation). 2026-12-25 사장님: "지금은 눌러도 이게 들어가는지 … 헷갈려, 검증된 방법을 그대로 넣자"
 *   파형은 말소리가 들어올 때만 움직인다(브라우저 음성 인식이 소리 크기를 주지 않아, 말이 들렸다는 신호로 움직인다 — 마이크를 하나 더 열면 휴대폰에서 인식이 끊긴다)
 *   Esc · 안드로이드 뒤로 = ✕, Enter · 다른 앱으로 나가면 ✓. 보내는 것은 언제나 손님이 보내기 원으로
 *   빈 칸의 검정 원 = 음성 대화(📞) — 음성 대화 화면 스위치(TALK_VOICE_CALL_ENABLED)가 켜진 운영자에게만(Talk.tsx · TalkVoiceCall.tsx, 화면 값은 23 C-10 대입). 꺼져 있으면 보내기 원 그대로
 * 소리는 어디에도 남지 않는다(브라우저가 처리하고 글만 받는다). 규칙 시험: scripts/talk-voice-phone.test.ts · scripts/ui-rules.mjs ⑭
 */
export type TalkCallFeatures = { phone: boolean; voice: boolean; voiceCall?: boolean; preview: boolean };
let cached: Promise<TalkCallFeatures> | null = null;
/** 이 계정의 음성 · 전화 스위치(한 화면에서 한 번만 묻는다) */
export function talkCallFeatures(): Promise<TalkCallFeatures> {
  cached ??= fetch("/api/talk/calls", { cache: "no-store" }).then((res) => (res.ok ? res.json() as Promise<TalkCallFeatures> : { phone: false, voice: false, preview: false })).catch(() => ({ phone: false, voice: false, preview: false }));
  return cached;
}

function engineFor(features: TalkCallFeatures): DictationEngine | null {
  const kind = pickDictation({ window: typeof window === "undefined" ? null : window as unknown as Parameters<typeof recognitionOf>[0], vendorReady: false, preview: features.preview });
  if (kind === "browser") { const Recognition = recognitionOf(window as unknown as Parameters<typeof recognitionOf>[0]); return Recognition ? browserDictation(Recognition) : null; }
  return kind === "fake" ? fakeDictation() : kind === "vendor" ? vendorDictation() : null;
}

const micState = (): Promise<string> => (typeof navigator !== "undefined" && navigator.permissions ? navigator.permissions.query({ name: "microphone" as PermissionName }).then((status) => status.state).catch(() => "prompt") : Promise.resolve("prompt"));

export type Dictation = { ready: boolean; phase: DictationPhase | null; hearing: boolean; quiet: boolean; start(): void; done(): void; cancel(): void };

/** 받아쓰기 한 벌 — 입력창(Talk.tsx)이 부르고, 단추(TalkMic)와 줄(TalkDictationBar)이 이것만 본다 */
export function useDictation({ draft, onDraft, onError }: { draft: string; onDraft(text: string): void; onError(line: string): void }): Dictation {
  const [engine, setEngine] = useState<DictationEngine | null>(null);
  const [phase, setPhase] = useState<DictationPhase | null>(null);
  const [heardAt, setHeardAt] = useState(0);
  const [hearing, setHearing] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [heard, setHeard] = useState(false);
  const session = useRef<DictationSession | null>(null);
  const base = useRef("");
  /** 몇 번째 받아쓰기인가 — 마이크를 여는 사이 ✕ 를 눌렀으면 늦게 열린 것을 버린다 */
  const round = useRef(0);
  const latest = useRef({ draft, onDraft, onError });
  latest.current = { draft, onDraft, onError };
  useEffect(() => {
    let alive = true;
    void talkCallFeatures().then((features) => { if (alive && features.voice) setEngine(engineFor(features)); });
    return () => { alive = false; round.current += 1; session.current?.cancel(); };
  }, []);

  const start = useCallback(async () => {
    if (!engine || session.current) return;
    const mine = ++round.current, gone = () => round.current !== mine;
    base.current = latest.current.draft;
    // 누른 그 순간 줄이 바뀐다 — 마이크가 열리기 전에는 '여는 중'
    setHearing(false); setHeard(false); setPhase("opening"); latest.current.onError("");
    // 앱 안이면 실측 12-6 흐름(곧바로 시스템 창 · 거절은 조용히 · 막혔으면 [취소] [설정 열기]) — 웹 · 옛 앱은 true 로 지나간다
    if (!(await ensureMicrophone())) { if (!gone()) setPhase(null); return; }
    // 이미 막힌 마이크(다시 묻지 않음) — 권한 창이 다시 뜨지 않으니 안내 한 번
    if (engine.kind === "browser" && await micState() === "denied") { window.alert(MIC_OFF_ALERT); if (!gone()) setPhase(null); return; }
    if (gone()) return;
    session.current = engine.start({
      onStart: () => { if (!gone()) { setPhase("listening"); setHeardAt(Date.now()); } },
      onHeard: () => { if (!gone()) { setHearing(true); setHeard(true); setHeardAt(Date.now()); } },
      onText: (final, interim) => { if (!gone()) latest.current.onDraft(dictationDraft(base.current, final, interim)); },
      // 방금 권한 창에서 거절했으면 아무 안내 없이 돌아온다(실측 §12-6 — 첫 거절은 조용히). 다른 까닭은 말로 보인다
      onEnd: (failure) => { if (gone()) return; session.current = null; setPhase(null); if (failure && failure !== "mic") latest.current.onError(DICTATION_LINES[failure]); },
    });
  }, [engine]);
  const done = useCallback(() => {
    if (!session.current) { round.current += 1; setPhase(null); return; } // 아직 여는 중 — 들은 말이 없으니 그대로 닫는다
    setPhase("finishing"); session.current.stop();
  }, []);
  const cancel = useCallback(() => {
    round.current += 1; const open = session.current; session.current = null; open?.cancel();
    setPhase(null); latest.current.onDraft(base.current);
  }, []);

  // 말소리 — 마지막으로 들린 뒤 1.2초면 파형이 가라앉는다. '안 들려요'는 한 번도 못 들었을 때만(말을 마치고 쉬는 것은 고장이 아니다)
  useEffect(() => {
    if (phase !== "listening") return;
    const calm = window.setTimeout(() => setHearing(false), 1200);
    return () => window.clearTimeout(calm);
  }, [phase, heardAt]);
  useEffect(() => {
    setQuiet(false);
    if (phase !== "listening" || heard) return;
    const silent = window.setTimeout(() => setQuiet(true), DICTATION_QUIET_MS);
    return () => window.clearTimeout(silent);
  }, [phase, heard]);
  const on = phase !== null;
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(on, cancel);
  useEffect(() => {
    if (!on) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
      else if (event.key === "Enter" && !(event.target as Element | null)?.closest?.("button, a")) { event.preventDefault(); done(); }
    };
    // 화면을 떠나면 마이크를 켜 둔 채 두지 않는다 — 들은 말은 남긴다
    const away = () => { if (document.hidden) done(); };
    window.addEventListener("keydown", keys); document.addEventListener("visibilitychange", away);
    return () => { window.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", away); };
  }, [on, cancel, done]);
  return { ready: !!engine, phase, hearing, quiet, start: () => void start(), done, cancel };
}

export function TalkMic({ dictation }: { dictation: Dictation }) {
  const tr = useT();
  if (!dictation.ready) return null;
  return <button type="button" className={styles.mic} aria-label={tr("talk.dictate.mic")} data-talk-mic="" onClick={dictation.start}><Mic aria-hidden="true" /></button>;
}

const WAVE = Array.from({ length: 32 }, (_, index) => index);
/** 받아쓰는 동안의 입력창 아랫줄 — 파형(또는 상태 한 줄) · ✕ · ✓ */
export function TalkDictationBar({ dictation }: { dictation: Dictation }) {
  const bar = useRef<HTMLDivElement | null>(null);
  const tr = useT();
  // 초점은 이 줄로 — 휴대폰은 글쇠판이 내려가 화면이 조용해진다(Enter = ✓, Esc = ✕)
  useEffect(() => { bar.current?.focus({ preventScroll: true }); }, []);
  if (!dictation.phase) return null;
  const view = dictationView(dictation.phase, dictation);
  return <div ref={bar} tabIndex={-1} className={styles.dictate} role="group" aria-label={tr("talk.dictate.mic")} data-talk-dictation={dictation.phase}>
    <p className={styles.dictateLine} role="status" data-wave={view.wave ? "" : undefined}>{view.line}</p>
    {view.wave && <span className={styles.wave} data-hearing={dictation.hearing ? "" : undefined} data-talk-wave="" aria-hidden="true">{WAVE.map((bar) => <i key={bar} />)}</span>}
    <button type="button" className={styles.dictateCancel} aria-label={tr("talk.dictate.cancel")} data-talk-dictation-cancel="" onClick={dictation.cancel}><X aria-hidden="true" /></button>
    <button type="button" className={styles.dictateDone} aria-label={tr("talk.dictate.done")} data-talk-dictation-done="" disabled={dictation.phase === "finishing"} onClick={dictation.done}><Check aria-hidden="true" /></button>
  </div>;
}
