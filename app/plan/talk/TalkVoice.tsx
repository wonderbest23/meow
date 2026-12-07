"use client";

import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { ensureMicrophone } from "../../../lib/native-device";
import { browserDictation, DICTATION_LINES, dictationDraft, fakeDictation, MIC_OFF_ALERT, pickDictation, recognitionOf, vendorDictation, type DictationEngine, type DictationSession } from "../../../lib/voice/dictation";
import styles from "./talk.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 입력창 🎤 받아쓰기 — 참고 앱 실측 자리 · 크기(lib/talk/measured-voice.json: 누르는 자리 44×48 · 선 마이크 24 · 원 왼쪽 5, 명세 10 §3-10 [+] 글 🎤 ●).
 * 음성 스위치(TALK_VOICE_ENABLED) + 운영자일 때만 그린다(/api/talk/calls). 받아쓸 길이 없으면(브라우저 음성 인식 · 업체 · 미리보기 가짜 모두 없음) 그리지 않는다.
 *   마이크 권한(실측 §12-6): 앱 설명 없이 곧바로 브라우저 권한 창 · 처음 거절하면 아무 안내 없이 돌아옴 · 이미 막혀 있으면(denied) 시스템 알림창 하나(MIC_OFF_ALERT)
 *   누르면 듣기 시작 → 말한 글이 입력창에 들어간다(원래 글 뒤에). 다시 누르면 멈춤(받아쓰기 중지), Esc 는 취소(받아쓰기 취소 — 원래 글로). 보내는 것은 손님이 보내기 원으로
 *   단추 이름은 앱 코드 문자열 역할(명세 01 §2-5: 받아쓰기 · 받아쓰기 중지 · 받아쓰기 취소). 받아쓰는 동안의 화면 모양은 참고 앱 실측이 없어 바꾸지 않는다('실측 대기')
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

export function TalkMic({ draft, onDraft, onError }: { draft: string; onDraft(text: string): void; onError(line: string): void }) {
  const [engine, setEngine] = useState<DictationEngine | null>(null);
  const [listening, setListening] = useState(false);
  const session = useRef<DictationSession | null>(null);
  const base = useRef("");
  const latest = useRef(draft);
  latest.current = draft;
  useEffect(() => {
    let alive = true;
    void talkCallFeatures().then((features) => { if (alive && features.voice) setEngine(engineFor(features)); });
    return () => { alive = false; session.current?.cancel(); };
  }, []);
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(listening, () => { session.current?.cancel(); onDraft(base.current); });
  useEffect(() => {
    if (!listening) return;
    const escape = (event: KeyboardEvent) => { if (event.key !== "Escape") return; session.current?.cancel(); onDraft(base.current); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [listening, onDraft]);
  if (!engine) return null;
  const toggle = async () => {
    if (session.current) { session.current.stop(); return; }
    // 앱 안이면 실측 12-6 흐름(곧바로 시스템 창 · 거절은 조용히 · 막혔으면 [취소] [설정 열기]) — 웹 · 옛 앱은 true 로 지나간다
    if (!(await ensureMicrophone())) return;
    // 이미 막힌 마이크(다시 묻지 않음) — 권한 창이 다시 뜨지 않으니 안내 한 번
    if (engine.kind === "browser" && await micState() === "denied") { window.alert(MIC_OFF_ALERT); return; }
    base.current = latest.current;
    setListening(true);
    session.current = engine.start({
      onText: (final, interim) => onDraft(dictationDraft(base.current, final, interim)),
      // 방금 권한 창에서 거절했으면 아무 안내 없이 돌아온다(실측 §12-6 — 첫 거절은 조용히)
      onEnd: (failure) => { session.current = null; setListening(false); if (failure && failure !== "mic") onError(DICTATION_LINES[failure]); },
    });
  };
  return <button type="button" className={styles.mic} aria-label={listening ? "받아쓰기 중지" : "받아쓰기"} aria-pressed={listening} data-talk-mic="" data-listening={listening ? "" : undefined} onClick={() => void toggle()}><Mic aria-hidden="true" /></button>;
}
