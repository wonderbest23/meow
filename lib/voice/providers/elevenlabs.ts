import { VoiceError, type VoiceFailure, type VoiceSpeaker, type VoiceVendor } from "../types";
import type { VoiceEnv } from "../config";

/*
 * 말소리 자리 — ElevenLabs(글 → 말소리). 연결됨(wired: true).
 * 공식 문서에서 확인한 것(2026-12-07 다시 읽음, elevenlabs.io/docs/api-reference/text-to-speech/stream):
 *   한 문장씩  POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream — 머리줄 xi-api-key, Content-Type: application/json,
 *             몸통 { text(필수), model_id(기본 eleven_multilingual_v2), language_code?(ISO 639-1 — multilingual_v2 는 안 됨), voice_settings? },
 *             주소에 output_format(기본 mp3_44100_128). 답 200 = 소리가 흘러나온다 · 422 = 몸통 오류
 *   모델      eleven_flash_v2_5(한국어 포함 · 빠름 · Flash 요금 1,000자당 $0.04 — elevenlabs.io/pricing/api)
 *   Workers   fetch 한 번 · 흘러나오는 답을 그대로 손님에게 넘긴다(열쇠는 서버에만 — 서버 길 /api/talk/voice action "speak")
 * 확인 못 한 것: 실제 목소리 번호(ELEVENLABS_VOICE_ID)의 한국어 발음 품질, 요금제별 동시 요청 수.
 */
export const ELEVENLABS_VENDOR: VoiceVendor = { id: "elevenlabs", slot: "speaker", label: "ElevenLabs", keys: ["ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"], wired: true, docs: "https://elevenlabs.io/docs/api-reference/text-to-speech/stream" };
export const ELEVENLABS_MODEL = "eleven_flash_v2_5";
/** 한 번에 말할 수 있는 글 길이 — 문장 하나(lib/voice/speakable.ts 는 170자에서 끊는다). 길면 서버가 거절한다 */
export const ELEVENLABS_MAX_CHARS = 200;

/** 문장 하나를 말소리로 바꿔 달라는 요청의 모양(열쇠 값은 부르는 쪽이 머리줄 xi-api-key 에 붙인다) */
export function elevenLabsRequest(voiceId: string, text: string): { url: string; method: "POST"; keyHeader: "xi-api-key"; body: { text: string; model_id: string; language_code: string } } {
  return { url: `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`, method: "POST", keyHeader: "xi-api-key", body: { text, model_id: ELEVENLABS_MODEL, language_code: "ko" } };
}

export function elevenLabsFailure(status: number): VoiceFailure { return status === 401 || status === 403 ? "refused" : status === 429 ? "starting" : "unreachable"; }

/** 서버에서만 — 문장 하나를 말소리 흐름(mp3)으로. 열쇠 · 목소리 번호가 없으면 '꺼짐'. 업체 문장 · 열쇠 값은 어디에도 남기지 않는다 */
export async function elevenLabsStream(env: VoiceEnv, text: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<ReadableStream<Uint8Array>> {
  const key = env.ELEVENLABS_API_KEY?.trim(), voiceId = env.ELEVENLABS_VOICE_ID?.trim();
  if (!key || !voiceId) throw new VoiceError("off");
  const said = text.trim();
  if (!said || said.length > ELEVENLABS_MAX_CHARS) throw new VoiceError("refused");
  const request = elevenLabsRequest(voiceId, said);
  let response: Response;
  try {
    response = await fetcher(request.url, { method: request.method, headers: { [request.keyHeader]: key, "Content-Type": "application/json" }, body: JSON.stringify(request.body), signal });
  } catch { throw new VoiceError("unreachable"); }
  if (!response.ok || !response.body) { await response.body?.cancel().catch(() => undefined); throw new VoiceError(elevenLabsFailure(response.status)); }
  return response.body;
}

/** 서버 묶음에 남아 있는 이름 — 소리를 내는 곳은 손님 기기다(lib/voice/vendor-browser.ts 의 말소리가 서버 길로 받아 튼다). 여기서는 언제나 '꺼짐' */
export const elevenLabsSpeaker: VoiceSpeaker = {
  vendor: ELEVENLABS_VENDOR,
  // eslint-disable-next-line require-yield
  async *speak() { throw new VoiceError("off"); },
};
