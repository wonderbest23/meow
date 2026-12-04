import { VoiceError, type VoiceAudio, type VoiceFailure, type VoiceProviders, type VoiceSink, type VoiceTranscript, type VoiceVendor } from "../types";

/*
 * 가짜 업체 — 시험과 시연(app/dev/voice)용. 바깥과 연결하지 않고, 열쇠가 필요 없다.
 * 대본으로 움직인다: hear() 로 받아쓰기 조각을 흘리고, 말소리는 글 길이에 맞춘 가짜 소리 조각을 낸다.
 */
const vendor = (slot: VoiceVendor["slot"], label: string): VoiceVendor => ({ id: `fake-${slot}`, slot, label, keys: [], wired: true, docs: "" });
export const FAKE_VENDORS = { transport: vendor("transport", "가짜 전송"), transcriber: vendor("transcriber", "가짜 받아쓰기"), speaker: vendor("speaker", "가짜 말소리") } as const;

export type FakeVoiceOptions = {
  /** 입장이 실패하는 차례들 — 예: ["unreachable", "starting"] 이면 처음 두 번 실패하고 세 번째에 된다 */
  joinFailures?: VoiceFailure[];
  /** 소리 조각 사이에 쉬는 함수(시연에서 말하는 시간을 보이려고) */
  pause?(): Promise<void>;
  /** 문장 하나를 몇 글자마다 소리 조각 하나로 낼지 */
  charsPerChunk?: number;
  /** 끊으라는 신호를 무시하는 말소리(시험: 상태 기계가 스스로 지난 조각을 버리는지) */
  ignoreAbort?: boolean;
};

export function createFakeVoice(options: FakeVoiceOptions = {}) {
  const failures = [...(options.joinFailures ?? [])];
  const counts = { joins: 0, leaves: 0, opens: 0, closes: 0, pushed: 0, spoken: [] as string[] };
  let onTranscript: ((event: VoiceTranscript) => void) | null = null, onError: ((error: VoiceError) => void) | null = null;
  const providers: VoiceProviders = {
    transport: {
      vendor: FAKE_VENDORS.transport,
      async join({ callId, identity }) {
        counts.joins += 1;
        const failure = failures.shift();
        if (failure) throw new VoiceError(failure);
        return { url: "fake://room", room: `fake-${callId}`, identity, token: "fake", expiresAt: 0 };
      },
      async leave() { counts.leaves += 1; },
    },
    transcriber: {
      vendor: FAKE_VENDORS.transcriber,
      async open(handlers) {
        counts.opens += 1; onTranscript = handlers.onTranscript; onError = handlers.onError;
        return { push() { counts.pushed += 1; }, async close() { counts.closes += 1; onTranscript = null; } };
      },
    },
    speaker: {
      vendor: FAKE_VENDORS.speaker,
      async *speak(text, signal) {
        counts.spoken.push(text);
        const pieces = Math.max(1, Math.ceil(text.length / (options.charsPerChunk ?? 8)));
        for (let i = 0; i < pieces; i++) {
          await (options.pause ? options.pause() : Promise.resolve());
          if (signal.aborted && !options.ignoreAbort) return;
          yield fakeAudio(i);
        }
      },
    },
  };
  return {
    providers, counts,
    /** 받아쓰기 조각을 흘린다(대본) */
    hear(kind: VoiceTranscript["kind"], text: string) { onTranscript?.({ kind, text }); },
    /** 통화 중 받아쓰기가 끊긴 것처럼 */
    drop(failure: VoiceFailure) { onError?.(new VoiceError(failure)); },
    /** 모양이 틀린 조각을 그대로 흘린다(시험: 소리가 글 자리에 들어와도 밖으로 나가지 않는지) */
    hearRaw(event: unknown) { onTranscript?.(event as VoiceTranscript); },
  };
}

/** 가짜 소리 조각 — 시험이 알아볼 수 있는 표식(0xA5)으로 채운다 */
export const FAKE_AUDIO_MARK = 0xa5;
export function fakeAudio(index = 0): VoiceAudio { const audio = new Uint8Array(16).fill(FAKE_AUDIO_MARK); audio[0] = index & 0xff; return audio; }

/** 가짜 스피커 — 나온 조각 수와 버린 횟수만 센다(소리를 두지 않는다) */
export function createFakeSink(onPlay?: () => void): VoiceSink & { played: number; flushed: number } {
  return { played: 0, flushed: 0, play() { this.played += 1; onPlay?.(); }, flush() { this.flushed += 1; } };
}
