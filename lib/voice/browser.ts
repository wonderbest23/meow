import { VoiceError, type VoiceProviders, type VoiceSpeaker, type VoiceTranscriber, type VoiceTransport, type VoiceVendor } from "./types";

/*
 * 브라우저 음성 업체 — 브라우저에 든 음성 인식(SpeechRecognition)과 말소리(speechSynthesis)로 음성 대화를 돌린다(돈 · 열쇠 없음, 소리는 서버로 오지 않는다).
 * 클라우드 업체(LiveKit · Soniox · ElevenLabs, lib/voice/providers)가 연결되기 전에 쓰는 길이고, 통화 상태 기계(lib/voice/session.ts)는 그대로다.
 *   받아쓰기  한국어 · 진행 중 글 · 계속 듣기. 말소리가 나오는 동안 들은 것은 버린다(스피커에서 나온 제 목소리를 손님 말로 듣지 않게 — busy)
 *   말소리    문장 하나를 말하기 시작하면 조각 하나를 내고(상태 → 말하는 중), 다 말할 때까지 기다린다. 끊으면(끼어들기 · 끊기) 바로 멈춘다
 *   전송      없음(기기 안에서 끝난다) — 입장 표는 빈 값
 * 규칙 시험: scripts/talk-voice-phone.test.ts V5
 */
const vendor = (slot: VoiceVendor["slot"], label: string): VoiceVendor => ({ id: `browser-${slot}`, slot, label, keys: [], wired: true, docs: "https://developer.mozilla.org/docs/Web/API/Web_Speech_API" });
export const BROWSER_VENDORS = { transport: vendor("transport", "기기 안"), transcriber: vendor("transcriber", "브라우저 음성 인식"), speaker: vendor("speaker", "브라우저 말소리") } as const;

type Utterance = { text: string; lang: string; volume?: number; onend: (() => void) | null; onerror?: (() => void) | null };
type Synth = { speaking: boolean; speak(utterance: Utterance): void; cancel(): void };
type RecognitionLike = { lang: string; interimResults: boolean; continuous: boolean; onresult: ((event: unknown) => void) | null; onerror?: ((event: { error?: string }) => void) | null; onend?: (() => void) | null; start(): void; stop(): void };

/** volume — 통화 화면의 스피커 켜고 끄기(lib/voice/call-screen.ts speakerVolume). 없으면 언제나 1 */
export function createBrowserSpeaker(input: { synth: Synth; Utterance: new (text: string) => Utterance; volume?: () => number }): VoiceSpeaker {
  return {
    vendor: BROWSER_VENDORS.speaker,
    async *speak(text, signal) {
      if (signal.aborted) return;
      let finish: () => void = () => undefined;
      const done = new Promise<void>((resolve) => { finish = resolve; });
      const utterance = new input.Utterance(text);
      utterance.lang = "ko-KR";
      if (input.volume) utterance.volume = input.volume();
      utterance.onend = () => finish();
      utterance.onerror = () => finish();
      const stop = () => { input.synth.cancel(); finish(); };
      signal.addEventListener("abort", stop, { once: true });
      input.synth.speak(utterance);
      try {
        yield new Uint8Array(1);
        await done;
      } finally { signal.removeEventListener("abort", stop); }
    },
  };
}

type ResultList = ArrayLike<ArrayLike<{ transcript?: unknown }> & { isFinal?: boolean }>;
export function createBrowserTranscriber(input: { Recognition: new () => RecognitionLike; busy?: () => boolean }): VoiceTranscriber {
  return {
    vendor: BROWSER_VENDORS.transcriber,
    async open(handlers) {
      const recognition = new input.Recognition();
      recognition.lang = "ko-KR"; recognition.interimResults = true; recognition.continuous = true;
      let closed = false;
      recognition.onresult = (raw) => {
        if (closed || input.busy?.()) return;
        const event = (raw ?? {}) as { resultIndex?: number; results?: ResultList };
        const results = event.results ?? [];
        for (let index = event.resultIndex ?? 0; index < results.length; index++) {
          const text = results[index]?.[0]?.transcript;
          if (typeof text === "string" && text.trim()) handlers.onTranscript({ kind: results[index]?.isFinal ? "final" : "partial", text });
        }
      };
      recognition.onerror = (event) => { if (closed || event?.error === "no-speech" || event?.error === "aborted") return; handlers.onError(new VoiceError(event?.error === "not-allowed" || event?.error === "service-not-allowed" || event?.error === "audio-capture" ? "mic" : "unreachable")); };
      // 브라우저는 조용하면 스스로 듣기를 멈춘다 — 통화가 이어지는 동안은 다시 듣는다
      recognition.onend = () => { if (!closed) { try { recognition.start(); } catch { /* 다시 듣지 못함 — 오류가 따로 온다 */ } } };
      try { recognition.start(); } catch { throw new VoiceError("mic"); }
      return { push() { /* 브라우저가 마이크를 직접 듣는다 — 소리 조각을 받지 않는다 */ }, async close() { closed = true; try { recognition.stop(); } catch { /* 이미 멈춤 */ } } };
    },
  };
}

const localTransport: VoiceTransport = {
  vendor: BROWSER_VENDORS.transport,
  async join({ callId, identity }) { return { url: "", room: `local-${callId}`, identity, token: "", expiresAt: 0 }; },
  async leave() { /* 없음 */ },
};

type BrowserWindow = { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown; speechSynthesis?: unknown; SpeechSynthesisUtterance?: unknown } | null | undefined;
/** 이 브라우저로 음성 대화를 할 수 있으면 업체 세 자리 — 둘 중 하나라도 없으면 null */
export function browserVoiceProviders(win: BrowserWindow, volume?: () => number): VoiceProviders | null {
  const Recognition = win?.SpeechRecognition ?? win?.webkitSpeechRecognition, synth = win?.speechSynthesis as Synth | undefined, Utter = win?.SpeechSynthesisUtterance;
  if (typeof Recognition !== "function" || !synth || typeof synth.speak !== "function" || typeof Utter !== "function") return null;
  return { transport: localTransport, transcriber: createBrowserTranscriber({ Recognition: Recognition as new () => RecognitionLike, busy: () => synth.speaking }), speaker: createBrowserSpeaker({ synth, Utterance: Utter as new (text: string) => Utterance, volume }) };
}
/** 끼어들기 · 끊기 때 말소리를 버리는 곳 */
export function browserSink(win: BrowserWindow) {
  const synth = win?.speechSynthesis as Synth | undefined;
  return { play() { /* 브라우저 말소리는 speak 가 직접 낸다 */ }, flush() { synth?.cancel(); } };
}
