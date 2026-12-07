import { VoiceError, type VoiceFailure, type VoiceTranscriber, type VoiceVendor } from "../types";
import type { VoiceEnv } from "../config";

/*
 * 받아쓰기 자리 ① — Soniox(실시간 받아쓰기). 연결됨(wired: true).
 * 공식 문서에서 확인한 것(2026-12-07 다시 읽음):
 *   짧은 열쇠  POST https://api.soniox.com/v1/auth/temporary-api-key — 머리줄 Authorization: Bearer <SONIOX_API_KEY>, 몸통
 *             { usage_type: "transcribe_websocket", expires_in_seconds: 1~3600, client_reference_id?(≤256), single_use?, max_session_duration_seconds?(1~18000) }
 *             → 201 { api_key, expires_at }   (docs.soniox.com/stt/api-reference/auth/create_temporary_api_key)
 *   연결      wss://stt-rt.soniox.com/transcribe-websocket. 브라우저는 머리줄을 못 붙이므로 new WebSocket(주소, ["soniox-api-key", 짧은 열쇠]).
 *             시작 글에 api_key 를 넣지 않는다(폐기 예정 — 2027-01-15부터 거절). 열쇠가 틀려도 연결은 열리고, 오류 글 { error_code, error_type } 뒤에 닫힌다
 *             (docs.soniox.com/guides/websocket-authentication)
 *   시작 글    { model, audio_format, sample_rate?, num_channels?, language_hints, enable_endpoint_detection } — 날소리(머리 없는 PCM)는 pcm_s16le + sample_rate + num_channels
 *             (docs.soniox.com/speech-to-text/core-concepts/audio-formats)
 *   소리      이진 조각. 끝낼 때 빈 글 조각("")을 보내고 { finished: true } 를 기다린다. 빈 이진 조각은 끝이 아니다
 *   답        { tokens: [{ text, is_final }] } · 말이 끝나면 확정 낱말 맨 뒤에 "<end>" · 오류 { error_code, error_type, error_message }
 *   모델      stt-rt-v6 (websocket-api 문서의 예)
 * 역할 나눔: 진짜 열쇠는 서버에만(sonioxTemporaryKey — 서버 길 /api/talk/voice action "listen"). 손님 기기는 짧은 열쇠로 직접 붙어 소리를 보낸다(createSonioxTranscriber).
 * 확인 못 한 것: 실제 한국어 말에서 끝점이 얼마나 빨리 · 정확히 잡히는지, 짧은 열쇠의 만료가 이미 열린 연결을 끊는지(문서에 없다 — 연결 시간은 max_session_duration_seconds 로 따로 묶는다).
 */
export const SONIOX_END = "<end>";
export const SONIOX_VENDOR: VoiceVendor = { id: "soniox", slot: "transcriber", label: "Soniox", keys: ["SONIOX_API_KEY"], wired: true, docs: "https://docs.soniox.com/stt/api-reference/auth/create_temporary_api_key" };
export const SONIOX_SOCKET = "wss://stt-rt.soniox.com/transcribe-websocket";
export const SONIOX_TEMPORARY_KEY = "https://api.soniox.com/v1/auth/temporary-api-key";
export const SONIOX_MODEL = "stt-rt-v6";
/** 짧은 열쇠의 수명 — 연결을 여는 데만 쓰고(한 번 쓰기), 연결 시간은 따로 묶는다 */
export const SONIOX_KEY_SECONDS = 60;
/** 브라우저 프로토콜 목록의 이름 — 다음 칸이 짧은 열쇠 */
export const SONIOX_PROTOCOL = "soniox-api-key";

export type SonioxAudio = { audio_format: "pcm_s16le"; sample_rate: number; num_channels: 1 };
/** 연결하고 처음 보내는 글 — audio 를 주면 날소리(PCM) 설정, 없으면 머리줄로 알아보는 "auto" */
export function sonioxStart(model: string, audio?: SonioxAudio) {
  return { model, ...(audio ?? { audio_format: "auto" as const }), language_hints: ["ko"], enable_endpoint_detection: true };
}

/** 답 한 줄에서 글만 꺼낸다 — 확정된 낱말(is_final)과 아직 바뀔 수 있는 낱말을 나누고, 말이 끝났는지(ended)를 알린다. 소리 · 시각 값은 버린다 */
export function sonioxRead(message: unknown): { settled: string; moving: string; ended: boolean; finished: boolean; failed: boolean } {
  const body = (message && typeof message === "object" ? message : {}) as { tokens?: unknown; finished?: unknown; error_code?: unknown };
  const tokens = (Array.isArray(body.tokens) ? body.tokens as { text?: unknown; is_final?: unknown }[] : []).filter((token) => typeof token?.text === "string");
  const join = (final: boolean) => tokens.filter((token) => Boolean(token.is_final) === final && token.text !== SONIOX_END).map((token) => token.text as string).join("");
  return { settled: join(true), moving: join(false), ended: tokens.some((token) => token.text === SONIOX_END && token.is_final === true), finished: body.finished === true, failed: body.error_code !== undefined };
}

/** 업체의 오류 번호 → 실패 종류(업체 문장은 보이지 않는다). 401 · 403 = 열쇠 거절, 429 = 붐빔(다시 해 볼 만함), 나머지는 연결 안 됨 */
export function sonioxFailure(code: unknown): VoiceFailure {
  const n = typeof code === "number" ? code : Number(code);
  return n === 401 || n === 403 ? "refused" : n === 429 ? "starting" : "unreachable";
}

/** 짧은 열쇠 요청의 모양(진짜 열쇠는 부르는 쪽이 Authorization 에 붙인다) */
export function sonioxKeyRequest(input: { callId: string; maxSessionSeconds: number }) {
  return {
    url: SONIOX_TEMPORARY_KEY, method: "POST" as const,
    body: { usage_type: "transcribe_websocket" as const, expires_in_seconds: SONIOX_KEY_SECONDS, client_reference_id: input.callId.slice(0, 256), single_use: true, max_session_duration_seconds: Math.min(Math.max(Math.floor(input.maxSessionSeconds), 1), 18000) },
  };
}

/** 서버에서만 — 진짜 열쇠로 짧은 열쇠를 받아 온다. 열쇠가 없으면 '꺼짐', 업체 실패는 종류만(문장 · 열쇠 값은 어디에도 남기지 않는다) */
export async function sonioxTemporaryKey(env: VoiceEnv, input: { callId: string; maxSessionSeconds: number; signal?: AbortSignal }, fetcher: typeof fetch = fetch): Promise<{ apiKey: string; expiresAt: string }> {
  const secret = env.SONIOX_API_KEY?.trim();
  if (!secret) throw new VoiceError("off");
  const request = sonioxKeyRequest(input);
  let response: Response;
  try {
    response = await fetcher(request.url, { method: request.method, headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(request.body), signal: input.signal });
  } catch { throw new VoiceError("unreachable"); }
  if (!response.ok) throw new VoiceError(sonioxFailure(response.status));
  const body = (await response.json().catch(() => null)) as { api_key?: unknown; expires_at?: unknown } | null;
  if (typeof body?.api_key !== "string" || !body.api_key) throw new VoiceError("unreachable");
  return { apiKey: body.api_key, expiresAt: typeof body.expires_at === "string" ? body.expires_at : "" };
}

type SocketLike = {
  binaryType?: string;
  onopen: (() => void) | null; onmessage: ((event: { data: unknown }) => void) | null; onerror: (() => void) | null; onclose: (() => void) | null;
  send(data: string | ArrayBufferLike | ArrayBufferView): void; close(): void; readyState: number;
};
export type SonioxSocketConstructor = new (url: string, protocols: string[]) => SocketLike;
/** 마이크 — 날소리 조각(PCM s16le)을 흘리고, 멈추는 함수를 돌려준다. 못 쓰면 VoiceError("mic") */
export type SonioxMic = (onChunk: (pcm: Uint8Array) => void) => Promise<{ sampleRate: number; stop(): void }>;

/*
 * 손님 기기 쪽 받아쓰기 — 서버에서 짧은 열쇠를 받고(getKey), 업체에 직접 붙어 마이크 소리를 보낸다.
 *   진행 중 글 = 지금까지 확정된 낱말 + 아직 바뀌는 낱말. 말 끝("<end>")이 오면 그때까지 확정된 글을 확정 글 하나로 낸다
 *   말소리가 나오는 동안(busy) 들은 글은 버린다(스피커에서 나온 제 목소리를 손님 말로 듣지 않게 — 브라우저 업체와 같은 규칙)
 *   음소거(muted)면 소리를 보내지 않는다(업체로 소리가 가지 않는다)
 */
export function createSonioxTranscriber(input: { getKey(): Promise<string>; Socket: SonioxSocketConstructor; mic: SonioxMic; busy?(): boolean; muted?(): boolean; model?: string }): VoiceTranscriber {
  return {
    vendor: SONIOX_VENDOR,
    async open(handlers) {
      const key = await input.getKey();
      let closed = false, settled = "", socket: SocketLike | null = null;
      const fail = (failure: VoiceFailure) => { if (closed) return; closed = true; stopMic(); try { socket?.close(); } catch { /* 이미 닫힘 */ } handlers.onError(new VoiceError(failure)); };
      let stopMic = () => undefined as void;
      const pending: Uint8Array[] = [];
      const mic = await input.mic((pcm) => {
        if (closed || input.muted?.()) return;
        if (socket && socket.readyState === 1) socket.send(pcm); else if (pending.length < 50) pending.push(pcm);
      }).catch((error) => { throw error instanceof VoiceError ? error : new VoiceError("mic"); });
      stopMic = () => mic.stop();
      try { socket = new input.Socket(SONIOX_SOCKET, [SONIOX_PROTOCOL, key]); } catch { mic.stop(); throw new VoiceError("unreachable"); }
      socket.binaryType = "arraybuffer";
      await new Promise<void>((resolve, reject) => {
        socket!.onopen = () => {
          socket!.send(JSON.stringify(sonioxStart(input.model ?? SONIOX_MODEL, { audio_format: "pcm_s16le", sample_rate: mic.sampleRate, num_channels: 1 })));
          for (const pcm of pending.splice(0)) socket!.send(pcm);
          resolve();
        };
        socket!.onerror = () => { mic.stop(); reject(new VoiceError("unreachable")); };
        // 열리기 전에 닫히기만 해도(오류 알림 없이) '연결 중…'에 멈춰 있지 않고 실패로 끝난다
        socket!.onclose = () => { mic.stop(); reject(new VoiceError("unreachable")); };
      });
      socket.onmessage = (event) => {
        if (closed || typeof event.data !== "string") return;
        let message: unknown = null;
        try { message = JSON.parse(event.data); } catch { return; }
        const read = sonioxRead(message);
        if (read.failed) return fail(sonioxFailure((message as { error_code?: unknown }).error_code));
        if (input.busy?.()) { settled = ""; return; }
        settled += read.settled;
        if (read.ended) {
          const text = settled.trim(); settled = "";
          if (text) handlers.onTranscript({ kind: "final", text });
          return;
        }
        const shown = (settled + read.moving).trim();
        if (shown) handlers.onTranscript({ kind: "partial", text: shown });
      };
      socket.onerror = () => fail("unreachable");
      socket.onclose = () => fail("unreachable");
      return {
        push(audio) { if (!closed && socket?.readyState === 1 && !input.muted?.()) socket.send(audio); },
        async close() {
          if (closed) return;
          closed = true; mic.stop();
          try { if (socket?.readyState === 1) socket.send(""); socket?.close(); } catch { /* 이미 닫힘 */ }
        },
      };
    },
  };
}

/** 서버 묶음에 남아 있는 이름 — 서버에는 마이크가 없으므로 언제나 '꺼짐'(손님 기기는 createSonioxTranscriber 를 쓴다) */
export const sonioxTranscriber: VoiceTranscriber = {
  vendor: SONIOX_VENDOR,
  async open() { throw new VoiceError("off"); },
};
