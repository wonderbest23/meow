import { CALL_END_LINES, FAILURE_LINE } from "./call-end-reason";
import { createSpeechCutter } from "./speakable";
import { VoiceError, type VoiceAudio, type VoiceFailure, type VoiceProviders, type VoiceSink, type VoiceTicket, type VoiceTranscriberStream, type VoiceTranscript } from "./types";

/*
 * 통화 한 번의 상태 기계 — 업체(전송 · 받아쓰기 · 말소리)와 대화 엔진을 넘겨받아 돈다. 브라우저에서도, 방에 들어가 있는 서버 프로그램에서도 같은 코드다.
 * 대화 엔진은 고치지 않는다: '글을 받아 글 조각을 돌려주는 함수'(reply)를 넘겨받아, 확정된 손님 말만 그 함수에 넣고 돌아온 글을 문장 단위로 말소리로 내보낸다.
 * 규칙(scripts/voice-core.test.ts):
 *   (a) 상태는 VOICE_PATHS 에 있는 길로만 바뀐다 — go() 하나만 상태를 바꾼다
 *   (b) 연결 실패는 1 · 2 · 4초 뒤 다시 해 보고, 그래도 안 되면 멈추고 쉬운 말 한 줄(VOICE_LINES.failure)을 보인다. 업체가 준 문장은 보이지 않는다
 *   (c) 소리는 저장 · 기록으로 넘어가지 않는다 — 밖으로 나가는 것은 textOnly(글) · plainLog(숫자 · 짧은 낱말)를 거친 것뿐
 *   (d) 확정되지 않은 받아쓰기(partial)는 화면에만 보이고 대화에 들어가지 않는다
 *   (e) 손님이 끼어들면(말하거나 글을 보내면) 말하던 것을 멈추고 남은 소리 조각을 버린다 — 지난 차례(turn)의 조각은 나가지 않는다
 */
export type VoiceState = "ready" | "connecting" | "listening" | "thinking" | "speaking" | "ended";

/** 상태가 바뀔 수 있는 길 — 표에 없는 길은 없다 */
export const VOICE_PATHS: Record<VoiceState, readonly VoiceState[]> = {
  ready: ["connecting", "ended"],
  connecting: ["listening", "ended"],
  listening: ["thinking", "ended"],
  thinking: ["speaking", "listening", "ended"],
  speaking: ["listening", "ended"],
  ended: [],
};

/** 다시 해 보는 간격(밀리초) — 1 · 2 · 4초, 그 뒤에는 멈춘다 */
export const VOICE_RETRY_MS: readonly number[] = [1000, 2000, 4000];
/**
 * '연결 중…'의 끝 — 연결을 시작하고 이만큼 지나도 듣기에 들어가지 못하면 실패('timeout' — 까닭 한 줄은 call-end-reason.ts 표)로 끝낸다.
 * 마이크 권한 창에 답하지 않으면 받아쓰기 열기(getUserMedia)가 끝나지 않아 '연결 중…'이 끝없이 돌았다(2026-12-08 사이트 점검).
 * 다시 해 보기(1 · 2 · 4초)를 다 기다리고도 넉넉한 값. 규칙 시험: scripts/rule-voice-connect-limit.test.ts
 */
export const VOICE_CONNECT_LIMIT_MS = 30_000;
const realTimer = (ms: number, run: () => void) => { const id = setTimeout(run, ms); return () => clearTimeout(id); };

/** 다시 해 볼 만한 실패 — 꺼짐 · 마이크 · 거절 · 시간 초과는 다시 해도 같으므로 바로 멈춘다 */
const RETRYABLE: readonly VoiceFailure[] = ["unreachable", "starting"];

/** 통화 상태 글 — 연결 중 · 종료 · 음소거 · 연결 불가는 23 문서 C-10(앱 코드 그대로: "연결 중…" · "통화 중" · "음소거됨" · "통화 종료" · "통화를 연결할 수 없어요") */
export const VOICE_LINES = {
  state: { ready: "", connecting: "연결 중…", listening: "듣고 있어요", thinking: "생각하고 있어요", speaking: "말하고 있어요", ended: "통화 종료" } satisfies Record<VoiceState, string>,
  retry: (seconds: number) => `연결이 잘 안 돼요. ${seconds}초 뒤에 다시 해 볼게요`,
  muted: "음소거됨",
  replyFailed: "지금은 답하지 못했어요. 다시 말씀해 주세요.",
  /** 실패 글은 통화 끝 까닭 표(lib/voice/call-end-reason.ts) 한 곳에서 읽는다 */
  failure: Object.fromEntries(Object.entries(FAILURE_LINE).map(([failure, line]) => [failure, CALL_END_LINES[line]])) as Record<VoiceFailure, string>,
} as const;

/** 글을 받아 글 조각을 돌려주는 함수 — 기존 대화(자율 채팅)를 감싼다(lib/voice/reply.ts) */
export type VoiceReply = (text: string, signal: AbortSignal) => AsyncIterable<string>;
export type VoiceLine = { role: "user" | "assistant"; text: string; /** 말하다 끊겼는지 */ cut?: boolean };
/** 화면이 그리는 것 전부 */
export type VoiceView = { state: VoiceState; line: string; partial: string; reply: string; muted: boolean; attempt: number; failure: VoiceFailure | null };
export type VoiceLogEvent = Record<string, string | number | boolean>;

export type VoiceSessionDeps = {
  providers: VoiceProviders;
  sink: VoiceSink;
  reply: VoiceReply;
  /** 음성 단추가 켜져 있는지(lib/voice/config.ts 의 voiceStatus) */
  enabled: boolean;
  callId: string;
  identity: string;
  sleep(ms: number): Promise<void>;
  now(): number;
  onChange(view: VoiceView): void;
  /** 대화에 들어간 말 한 줄(글만) */
  onLine?(line: VoiceLine): void;
  /** 입장 표로 방에 들어가고 마이크를 켠다(손님 기기 쪽). 실패는 VoiceError */
  enter?(ticket: VoiceTicket): Promise<void>;
  /** 원격 기록 — 숫자와 짧은 낱말만(받아쓴 글 · 소리는 넘기지 않는다) */
  log?(event: VoiceLogEvent): void;
  /** 연결 시간 제한을 거는 시계(시험이 가짜 시계를 넘긴다) — 없으면 setTimeout. 푸는 함수를 돌려준다 */
  timer?(ms: number, run: () => void): () => void;
};

/** 밖으로 나가는 글 — 글이 아니면(소리 조각 등) 빈 글 */
export function textOnly(value: unknown): string { return typeof value === "string" ? value : ""; }
/** 밖으로 나가는 기록 — 숫자 · 참거짓 · 짧은 낱말(40자)만 남긴다 */
export function plainLog(fields: Record<string, unknown>): VoiceLogEvent {
  const out: VoiceLogEvent = {};
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) out[key] = value;
    else if (typeof value === "string" && value.length <= 40) out[key] = value;
  }
  return out;
}
const failureOf = (error: unknown): VoiceFailure => (error instanceof VoiceError && error.failure in VOICE_LINES.failure ? error.failure : "unreachable");

export type VoiceSession = ReturnType<typeof createVoiceSession>;

export function createVoiceSession(deps: VoiceSessionDeps) {
  const { transport, transcriber, speaker } = deps.providers;
  let state: VoiceState = "ready", muted = false, partial = "", reply = "", notice = "", attempt = 0, turns = 0;
  let failure: VoiceFailure | null = null, stream: VoiceTranscriberStream | null = null, abort: AbortController | null = null, startedAt = 0;
  /** 말 차례 번호 — 끼어들거나 끊으면 올라간다. 지난 차례의 글 · 소리 조각은 버린다 */
  let turn = 0;

  const view = (): VoiceView => {
    const line = state === "ended" && failure ? VOICE_LINES.failure[failure]
      : state === "connecting" && attempt > 0 ? VOICE_LINES.retry(VOICE_RETRY_MS[attempt - 1] / 1000)
      : notice && state === "listening" ? notice
      : muted && state === "listening" ? VOICE_LINES.muted
      : VOICE_LINES.state[state];
    return { state, line, partial, reply, muted, attempt, failure };
  };
  const publish = () => deps.onChange(view());
  /** 기다린 뒤의 지금 상태(그 사이 손님이 끊었을 수 있다) */
  const now = (): VoiceState => state;
  const log = (fields: Record<string, unknown>) => deps.log?.(plainLog(fields));
  /** 상태를 바꾸는 단 하나의 문 — 표에 없는 길이면 바꾸지 않는다 */
  const go = (next: VoiceState): boolean => {
    if (!VOICE_PATHS[state].includes(next)) return false;
    state = next;
    if (next !== "listening") notice = "";
    publish();
    return true;
  };

  /** 지금 차례를 끊는다 — 답 요청을 멈추고, 아직 나오지 않은 소리 조각을 버린다 */
  const stopTurn = () => { turn += 1; abort?.abort(); abort = null; reply = ""; deps.sink.flush(); };
  const interrupt = () => { stopTurn(); go("listening"); };

  const finish = async (why: VoiceFailure | null) => {
    if (state === "ended") return;
    failure = why; partial = ""; attempt = 0;
    stopTurn();
    go("ended");
    const open = stream; stream = null;
    await open?.close().catch(() => undefined);
    await transport.leave(deps.callId).catch(() => undefined);
    log({ event: "call_end", turns, seconds: startedAt ? Math.round((deps.now() - startedAt) / 1000) : 0, failure: why ?? "none" });
  };

  /** 확정된 손님 말 하나 → 대화 엔진 → 문장 단위 말소리 */
  const take = async (said: string) => {
    if (!go("thinking")) return;
    stopTurn();
    const mine = turn, controller = (abort = new AbortController()), cutter = createSpeechCutter();
    turns += 1; reply = "";
    deps.onLine?.({ role: "user", text: said });
    let spoken = "", failed = false;
    const speakOut = async (sentences: string[]) => {
      for (const sentence of sentences) for await (const audio of speaker.speak(sentence, controller.signal)) {
        if (mine !== turn) return;
        if (state === "thinking") go("speaking");
        deps.sink.play(audio);
      }
    };
    try {
      for await (const chunk of deps.reply(said, controller.signal)) {
        if (mine !== turn) break;
        const piece = textOnly(chunk);
        if (!piece) continue;
        spoken += piece; reply = spoken; publish();
        await speakOut(cutter.push(piece));
      }
      if (mine === turn) await speakOut(cutter.flush());
    } catch { failed = mine === turn; }
    if (spoken) deps.onLine?.({ role: "assistant", text: spoken, ...(mine !== turn ? { cut: true } : {}) });
    if (mine !== turn) return;
    abort = null; reply = "";
    if (failed) deps.sink.flush();
    go("listening");
    if (failed) { notice = VOICE_LINES.replyFailed; publish(); }
  };

  const hear = (event: VoiceTranscript) => {
    if (state === "ended" || state === "ready" || state === "connecting" || muted) return;
    const text = textOnly(event?.text).trim();
    if (!text) return;
    if (state === "thinking" || state === "speaking") interrupt();
    // 확정되지 않은 받아쓰기는 화면에만 — 대화에 넣지 않는다
    if (event.kind !== "final") { partial = text; publish(); return; }
    partial = "";
    void take(text);
  };

  return {
    view,
    async start() {
      if (state !== "ready") return;
      if (!deps.enabled) return finish("off");
      go("connecting");
      startedAt = deps.now();
      // 어느 걸음(입장 · 방 · 받아쓰기 = 마이크 권한)에서 멈춰 있든 시간 제한 뒤 실패로 끝낸다 — 늦게 끝난 걸음은 아래 now() 확인이 닫는다
      const unlimit = (deps.timer ?? realTimer)(VOICE_CONNECT_LIMIT_MS, () => {
        if (now() !== "connecting") return;
        log({ event: "call_connect", outcome: "timeout", elapsed_ms: deps.now() - startedAt });
        void finish("timeout");
      });
      try {
      for (let tries = 0; ; tries++) {
        let opened: VoiceTranscriberStream | null = null;
        try {
          const ticket = await transport.join({ callId: deps.callId, identity: deps.identity });
          if (now() !== "connecting") { await transport.leave(deps.callId).catch(() => undefined); return; }
          await deps.enter?.(ticket);
          if (now() !== "connecting") { await transport.leave(deps.callId).catch(() => undefined); return; }
          opened = await transcriber.open({ onTranscript: hear, onError: (error) => { void finish(failureOf(error)); } });
          if (now() !== "connecting") { await opened.close().catch(() => undefined); return; }
          stream = opened; attempt = 0;
          log({ event: "call_connect", outcome: "ok", attempts: tries + 1, elapsed_ms: deps.now() - startedAt });
          go("listening");
          return;
        } catch (error) {
          if (now() !== "connecting") return;
          const kind = failureOf(error);
          if (!RETRYABLE.includes(kind) || tries >= VOICE_RETRY_MS.length) {
            log({ event: "call_connect", outcome: "failed", attempts: tries + 1, elapsed_ms: deps.now() - startedAt, failure: kind });
            return finish(kind);
          }
          attempt = tries + 1; publish();
          await deps.sleep(VOICE_RETRY_MS[tries]);
          if (now() !== "connecting") return;
        }
      }
      } finally { unlimit(); }
    },
    /** 마이크에서 온 소리 조각 — 받아쓰기로만 간다. 음소거 · 통화 밖이면 버린다 */
    pushAudio(audio: VoiceAudio) { if (!muted && stream && state !== "ended") stream.push(audio); },
    /** 통화 중에 글로 보낸 말 — 말로 한 것과 같은 길(음소거여도 된다) */
    sendText(text: string): boolean {
      const said = textOnly(text).trim();
      if (!said || state === "ready" || state === "connecting" || state === "ended") return false;
      if (state === "thinking" || state === "speaking") interrupt();
      partial = "";
      void take(said);
      return true;
    },
    setMuted(value: boolean) { if (state === "ended") return; muted = Boolean(value); partial = ""; publish(); },
    end() { return finish(null); },
  };
}
