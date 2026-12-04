import { VoiceError, type VoiceSpeaker, type VoiceVendor } from "../types";

/*
 * 말소리 자리 — ElevenLabs(글 → 말소리). 자리만 있다(wired: false).
 * 공식 문서에서 확인한 것(2026-12-04, elevenlabs.io/docs):
 *   한 문장씩  POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream — 머리줄 xi-api-key, 몸통 { text, model_id, language_code?, voice_settings? },
 *             주소에 output_format(기본 mp3_44100_128, pcm_16000 · opus_48000_128 등). 답은 소리가 흘러나오는 200
 *   이어 붙여  웹소켓 wss://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream-input — 처음 { text: " " }, 그 뒤 { text: "… " }, 끝 { text: "" }. 답 { audio: base64, isFinal }
 *   모델      eleven_flash_v2_5(32개 언어 · 한국어 포함 · "~100ms" · 한 번에 40,000자) · eleven_multilingual_v2(29개 언어 · 한국어 · 기본값) · eleven_v3(70+ 언어 · 한국어)
 *             language_code 는 multilingual_v2 에서는 안 된다
 *   Workers   한 문장씩(HTTPS 한 번, 흘러나오는 답)은 Cloudflare Workers 에서 fetch 로 된다 — 손님이 연결돼 있는 동안 Worker 는 계속 흘려보낼 수 있다
 * 확인 못 한 것: 실제 목소리 번호(voice_id — 가입한 뒤 고른다), 한국어 발음 품질, 요금제별 동시 요청 수.
 */
export const ELEVENLABS_VENDOR: VoiceVendor = { id: "elevenlabs", slot: "speaker", label: "ElevenLabs", keys: ["ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"], wired: false, docs: "https://elevenlabs.io/docs/api-reference/text-to-speech/stream" };
export const ELEVENLABS_MODEL = "eleven_flash_v2_5";

/** 문장 하나를 말소리로 바꿔 달라는 요청의 모양(열쇠 값은 부르는 쪽이 머리줄 xi-api-key 에 붙인다) */
export function elevenLabsRequest(voiceId: string, text: string): { url: string; method: "POST"; keyHeader: "xi-api-key"; body: { text: string; model_id: string; language_code: string } } {
  return { url: `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`, method: "POST", keyHeader: "xi-api-key", body: { text, model_id: ELEVENLABS_MODEL, language_code: "ko" } };
}

export const elevenLabsSpeaker: VoiceSpeaker = {
  vendor: ELEVENLABS_VENDOR,
  // eslint-disable-next-line require-yield
  async *speak() { throw new VoiceError("off"); },
};
