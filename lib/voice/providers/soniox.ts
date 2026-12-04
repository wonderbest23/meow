import { VoiceError, type VoiceTranscriber, type VoiceVendor } from "../types";

/*
 * 받아쓰기 자리 ① — Soniox(실시간 받아쓰기). 자리만 있다(wired: false).
 * 공식 문서에서 확인한 것(2026-12-04, docs.soniox.com):
 *   연결      웹소켓 wss://stt-rt.soniox.com/transcribe-websocket
 *   인증      Authorization: Bearer <열쇠> 머리줄, 또는 웹소켓 프로토콜 목록의 soniox-api-key. 시작 글의 api_key 칸은 폐기 예정
 *   짧은 열쇠  POST https://api.soniox.com/v1/auth/temporary-api-key { usage_type: "transcribe_websocket", expires_in_seconds: 1~3600, single_use?, max_session_duration_seconds? }
 *             → { api_key, expires_at }. 서버가 짧은 열쇠를 만들어 주면 손님 기기가 직접 연결할 수 있다(진짜 열쇠는 서버에만)
 *   시작 글    JSON 글 한 줄 — model(예 "stt-rt-v6") · audio_format(예 "auto", 날소리면 sample_rate · num_channels 도) · language_hints(["ko"]) · enable_endpoint_detection
 *   소리      이진 조각으로 보낸다. 끝낼 때는 빈 글 조각을 보내고 { finished: true } 를 기다린다
 *   답        { tokens: [{ text, is_final, ... }], final_audio_proc_ms, total_audio_proc_ms } · 오류는 { error_code, error_type, error_message }
 *   한국어    지원(지원 언어 60개 표의 "Korean | ko", 모두 실시간 가능)
 *   Workers   서버가 하는 일은 '짧은 열쇠 발급'(HTTPS 한 번)뿐이라 Cloudflare Workers 에서 된다. 소리는 손님 기기(또는 방 안 프로그램)가 직접 보낸다
 *   말 끝    enable_endpoint_detection 을 켜면 말이 끝났을 때 확정 낱말 맨 뒤에 { text: "<end>", is_final: true } 가 온다(docs.soniox.com/stt/rt/endpoint-detection)
 * 확인 못 한 것: 실제 한국어 말에서 끝점이 얼마나 빨리 · 정확히 잡히는지(가입 · 열쇠가 없어 불러 보지 않았다).
 */
export const SONIOX_END = "<end>";
export const SONIOX_VENDOR: VoiceVendor = { id: "soniox", slot: "transcriber", label: "Soniox", keys: ["SONIOX_API_KEY"], wired: false, docs: "https://docs.soniox.com/stt/api-reference/websocket-api" };
export const SONIOX_SOCKET = "wss://stt-rt.soniox.com/transcribe-websocket";
export const SONIOX_TEMPORARY_KEY = "https://api.soniox.com/v1/auth/temporary-api-key";

/** 연결하고 처음 보내는 글 */
export function sonioxStart(model: string) { return { model, audio_format: "auto", language_hints: ["ko"], enable_endpoint_detection: true }; }

/** 답 한 줄에서 글만 꺼낸다 — 확정된 낱말(is_final)과 아직 바뀔 수 있는 낱말을 나누고, 말이 끝났는지(ended)를 알린다. 소리 · 시각 값은 버린다 */
export function sonioxRead(message: unknown): { settled: string; moving: string; ended: boolean; finished: boolean; failed: boolean } {
  const body = (message && typeof message === "object" ? message : {}) as { tokens?: unknown; finished?: unknown; error_code?: unknown };
  const tokens = (Array.isArray(body.tokens) ? body.tokens as { text?: unknown; is_final?: unknown }[] : []).filter((token) => typeof token?.text === "string");
  const join = (final: boolean) => tokens.filter((token) => Boolean(token.is_final) === final && token.text !== SONIOX_END).map((token) => token.text as string).join("");
  return { settled: join(true), moving: join(false), ended: tokens.some((token) => token.text === SONIOX_END && token.is_final === true), finished: body.finished === true, failed: body.error_code !== undefined };
}

export const sonioxTranscriber: VoiceTranscriber = {
  vendor: SONIOX_VENDOR,
  async open() { throw new VoiceError("off"); },
};
