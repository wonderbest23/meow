import { VoiceError, type VoiceTranscriber, type VoiceTranscript, type VoiceVendor } from "../types";

/*
 * 받아쓰기 자리 ② — Deepgram(실시간 받아쓰기). 자리만 있다(wired: false).
 * 공식 문서에서 확인한 것(2026-12-04, developers.deepgram.com):
 *   연결      웹소켓 wss://api.deepgram.com/v1/listen ?model=nova-3&language=ko&interim_results=true (encoding · sample_rate · endpointing · smart_format 도 주소에)
 *   인증      Authorization 머리줄. 브라우저는 머리줄을 못 붙이므로 Sec-WebSocket-Protocol: token, <열쇠>
 *   짧은 열쇠  POST https://api.deepgram.com/v1/auth/grant (Authorization: Token <열쇠>, { ttl_seconds }) → { access_token, expires_in } — 기본 30초
 *   소리      이진 조각. 조종 글: { type: "KeepAlive" } · { type: "Finalize" } · { type: "CloseStream" }
 *   답        { type: "Results", channel: { alternatives: [{ transcript }] }, is_final, speech_final }
 *   한국어    Nova-3 · Nova-2 가 ko · ko-KR 지원. Flux 는 한국어 없음
 *   Workers   서버가 하는 일은 '짧은 열쇠 발급'(HTTPS 한 번)뿐이라 Cloudflare Workers 에서 된다
 * 확인 못 한 것: 짧은 열쇠를 웹소켓에 붙이는 정확한 방법(문서 그 쪽에 적혀 있지 않았다), 한국어 실시간이 Nova-3 에서 되는지(모델 표는 '지원'이지만 실시간이라고 따로 적혀 있지 않았다).
 */
export const DEEPGRAM_VENDOR: VoiceVendor = { id: "deepgram", slot: "transcriber", label: "Deepgram", keys: ["DEEPGRAM_API_KEY"], wired: false, docs: "https://developers.deepgram.com/reference/speech-to-text/listen-streaming" };
export const DEEPGRAM_SOCKET = "wss://api.deepgram.com/v1/listen";
export const DEEPGRAM_GRANT = "https://api.deepgram.com/v1/auth/grant";

export function deepgramUrl(model = "nova-3"): string { return `${DEEPGRAM_SOCKET}?${new URLSearchParams({ model, language: "ko", interim_results: "true", smart_format: "true" })}`; }

/** 답 한 줄을 받아쓰기 조각으로 — 말이 끝났을 때(speech_final)만 확정 글. 받아쓰기 답이 아니면 null */
export function deepgramRead(message: unknown): VoiceTranscript | null {
  const body = (message && typeof message === "object" ? message : {}) as { type?: unknown; channel?: { alternatives?: { transcript?: unknown }[] }; speech_final?: unknown };
  const text = body.type === "Results" ? body.channel?.alternatives?.[0]?.transcript : null;
  return typeof text === "string" && text.trim() ? { kind: body.speech_final === true ? "final" : "partial", text } : null;
}

export const deepgramTranscriber: VoiceTranscriber = {
  vendor: DEEPGRAM_VENDOR,
  async open() { throw new VoiceError("off"); },
};
