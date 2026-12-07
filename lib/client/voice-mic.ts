import type { SonioxMic } from "../voice/providers/soniox";
import { VoiceError } from "../voice/types";

/*
 * 기기 마이크 → 날소리 조각(PCM s16le · 1채널) — 업체 음성 대화(lib/voice/vendor-browser.ts)의 받아쓰기가 Soniox 로 보낸다.
 * 음성 폴더(lib/voice)에는 마이크를 여는 코드가 없다는 규칙(scripts/voice-core.test.ts)이 있어 기기 쪽 부품은 여기 둔다.
 * 이 파일의 규칙(scripts/rule-voice-vendors-wired.test.ts): 소리를 녹음 · 저장 · 기록하지 않는다 — 조각은 받은 함수(onChunk)로만 넘기고 붙잡아 두지 않는다.
 * 모든 브라우저에서 되는 ScriptProcessor 를 쓴다(따로 받을 파일이 없다). 메아리 · 잡음 줄이기를 켠다(말소리가 스피커로 나와도 덜 듣게).
 */
/** Float32 소리 → PCM s16le 바이트 */
export function pcm16(samples: Float32Array): Uint8Array {
  const out = new DataView(new ArrayBuffer(samples.length * 2));
  for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); out.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(out.buffer);
}

type MicWindow = {
  navigator?: { mediaDevices?: { getUserMedia(constraints: unknown): Promise<{ getTracks(): { stop(): void }[] }> } };
  AudioContext?: unknown; webkitAudioContext?: unknown;
};
type AudioContextLike = {
  sampleRate: number; destination: unknown; state?: string; close(): Promise<void>; resume?(): Promise<void>;
  createMediaStreamSource(stream: unknown): { connect(node: unknown): void; disconnect(): void };
  createScriptProcessor(size: number, inputs: number, outputs: number): { onaudioprocess: ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void) | null; connect(node: unknown): void; disconnect(): void };
};

/** 못 쓰면 VoiceError("mic") */
export function browserMic(win: MicWindow): SonioxMic {
  return async (onChunk) => {
    const devices = win.navigator?.mediaDevices, Context = (win.AudioContext ?? win.webkitAudioContext) as (new () => AudioContextLike) | undefined;
    if (!devices || typeof Context !== "function") throw new VoiceError("mic");
    const stream = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }).catch(() => { throw new VoiceError("mic"); });
    // 소리 틀(AudioContext)을 못 만들면 — 잡은 마이크를 놓고 '마이크를 쓸 수 없어요'(마이크 켜짐 표시가 남지 않게)
    let context: AudioContextLike, source: ReturnType<AudioContextLike["createMediaStreamSource"]>, processor: ReturnType<AudioContextLike["createScriptProcessor"]>;
    try {
      context = new Context();
      source = context.createMediaStreamSource(stream); processor = context.createScriptProcessor(4096, 1, 1);
    } catch {
      for (const track of stream.getTracks()) track.stop();
      throw new VoiceError("mic");
    }
    processor.onaudioprocess = (event) => onChunk(pcm16(event.inputBuffer.getChannelData(0)));
    source.connect(processor); processor.connect(context.destination);
    // 누른 뒤 기다림(시작 길 · 권한 창)을 지나 만들어지면 멈춘 채로 시작하는 브라우저가 있다(Safari) — 깨운다
    if (context.state === "suspended") await context.resume?.().catch(() => undefined);
    let stopped = false;
    return {
      sampleRate: context.sampleRate,
      stop() {
        if (stopped) return; stopped = true;
        processor.onaudioprocess = null;
        try { source.disconnect(); processor.disconnect(); } catch { /* 이미 끊김 */ }
        for (const track of stream.getTracks()) track.stop();
        void context.close().catch(() => undefined);
      },
    };
  };
}
