import { voiceStatus, type VoiceEnv, type VoiceStatus } from "../config";
import type { VoiceSlot, VoiceVendor } from "../types";
import { DEEPGRAM_VENDOR } from "./deepgram";
import { DEVICE_TRANSPORT_VENDOR } from "./device";
import { ELEVENLABS_VENDOR } from "./elevenlabs";
import { LIVEKIT_VENDOR } from "./livekit";
import { SONIOX_VENDOR } from "./soniox";

/*
 * 실제로 끼울 업체 — 자리마다 하나. 세 자리 모두 준비돼야 켜진다(lib/voice/config.ts voiceStatus — 규칙 그대로).
 *   전송      기기 안(열쇠 없음) — 손님 기기가 받아쓰기 업체에 직접 붙고 말소리는 서버 길로 받으므로 방이 필요 없다. LiveKit 은 방 안 프로그램을 둘 때의 예비
 *   받아쓰기  Soniox(SONIOX_API_KEY) — Deepgram 은 바꿔 끼울 예비(자리만)
 *   말소리    ElevenLabs(ELEVENLABS_API_KEY · ELEVENLABS_VOICE_ID)
 * 켜는 데 필요한 것 = 고른 업체들의 keys + 스위치 TALK_VOICE_ENABLED=1(+ 통화 화면 스위치 TALK_VOICE_CALL_ENABLED=1).
 */
export const VOICE_VENDORS: Record<VoiceSlot, VoiceVendor> = { transport: DEVICE_TRANSPORT_VENDOR, transcriber: SONIOX_VENDOR, speaker: ELEVENLABS_VENDOR };
/** 바깥 업체 전부(가입 · 열쇠가 필요한 것) — 기기 안은 빠진다 */
export const VOICE_VENDOR_LIST: readonly VoiceVendor[] = [LIVEKIT_VENDOR, SONIOX_VENDOR, DEEPGRAM_VENDOR, ELEVENLABS_VENDOR];

/** 운영의 음성 업체 상태 — 값은 내보내지 않고 켜짐/꺼짐과 빠진 열쇠 이름만 */
export function liveVoiceStatus(env: VoiceEnv | null | undefined): VoiceStatus { return voiceStatus(env, VOICE_VENDORS); }
