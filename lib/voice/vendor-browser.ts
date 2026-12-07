import { deviceTransport } from "./providers/device";
import { ELEVENLABS_VENDOR } from "./providers/elevenlabs";
import { createSonioxTranscriber, type SonioxMic, type SonioxSocketConstructor } from "./providers/soniox";
import { VoiceError, type VoiceProviders, type VoiceSink, type VoiceSpeaker } from "./types";

/*
 * 손님 기기 쪽 업체 음성 — 서버가 시작 답에 vendor: true 를 줬을 때 통화 화면(app/plan/talk/TalkVoiceCall.tsx)이 쓴다. 통화 상태 기계(lib/voice/session.ts)는 그대로다.
 *   전송      기기 안(방 없음)
 *   받아쓰기  서버 길(action "listen")에서 짧은 열쇠를 받아 Soniox 에 직접 붙는다. 마이크 소리는 날소리(PCM s16le · 1채널)로 보낸다
 *   말소리    서버 길(action "speak")이 ElevenLabs 말소리(mp3)를 흘려 준다 — 진짜 열쇠는 서버에만. 기기는 받은 소리를 튼다
 * 말소리가 나오는 동안 들은 글은 버린다(제 목소리) · 음소거면 소리를 보내지 않는다 · 끼어들면(flush) 나오던 소리를 멈춘다.
 * 규칙 시험: scripts/rule-voice-vendors-wired.test.ts
 */
type Api = (body: Record<string, unknown>, signal?: AbortSignal) => Promise<Response>;
type AudioLike = { volume: number; onended: (() => void) | null; onerror: (() => void) | null; play(): Promise<void> | void; pause(): void; src?: string };
export type VendorBrowserDeps = {
  /** POST /api/talk/voice — 몸통에 시작 표가 들어간다 */
  api: Api;
  ticket(): string;
  Socket: SonioxSocketConstructor;
  mic: SonioxMic;
  Audio: new (src: string) => AudioLike;
  objectUrl: { create(blob: Blob): string; revoke(url: string): void };
  volume?(): number;
  muted?(): boolean;
};

export function createVendorSpeaker(deps: Pick<VendorBrowserDeps, "api" | "ticket" | "Audio" | "objectUrl" | "volume">) {
  let current: AudioLike | null = null;
  const stop = () => { const playing = current; current = null; try { playing?.pause(); } catch { /* 이미 멈춤 */ } playing?.onended?.(); };
  const speaker: VoiceSpeaker = {
    vendor: ELEVENLABS_VENDOR,
    async *speak(text, signal) {
      if (signal.aborted) return;
      const response = await deps.api({ action: "speak", ticket: deps.ticket(), text }, signal).catch(() => null);
      if (signal.aborted) return;
      if (!response?.ok) throw new VoiceError(response?.status === 404 ? "off" : "unreachable");
      const blob = await response.blob().catch(() => null);
      if (!blob || signal.aborted) return;
      const url = deps.objectUrl.create(blob);
      const audio = new deps.Audio(url);
      if (deps.volume) audio.volume = deps.volume();
      let finish: () => void = () => undefined;
      const done = new Promise<void>((resolve) => { finish = resolve; });
      audio.onended = () => finish(); audio.onerror = () => finish();
      const abort = () => { if (current === audio) stop(); else finish(); };
      signal.addEventListener("abort", abort, { once: true });
      current = audio;
      try {
        await Promise.resolve(audio.play()).catch(() => finish());
        yield new Uint8Array(1);
        await done;
      } finally {
        signal.removeEventListener("abort", abort);
        if (current === audio) current = null;
        deps.objectUrl.revoke(url);
      }
    },
  };
  const sink: VoiceSink = { play() { /* 소리는 speak 가 직접 튼다 */ }, flush: stop };
  return { speaker, sink, busy: () => current !== null };
}

/** 업체 세 자리 + 끼어들기 때 소리를 버리는 곳 */
export function vendorVoiceProviders(deps: VendorBrowserDeps): { providers: VoiceProviders; sink: VoiceSink } {
  const voice = createVendorSpeaker(deps);
  const transcriber = createSonioxTranscriber({
    Socket: deps.Socket, mic: deps.mic, busy: voice.busy, muted: deps.muted,
    async getKey() {
      const response = await deps.api({ action: "listen", ticket: deps.ticket() }).catch(() => null);
      if (!response?.ok) throw new VoiceError(response?.status === 404 ? "off" : response?.status === 503 ? "starting" : "unreachable");
      const body = (await response.json().catch(() => null)) as { key?: unknown } | null;
      if (typeof body?.key !== "string" || !body.key) throw new VoiceError("unreachable");
      return body.key;
    },
  });
  return { providers: { transport: deviceTransport, transcriber, speaker: voice.speaker }, sink: voice.sink };
}

