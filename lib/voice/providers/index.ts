import { voiceStatus, type VoiceEnv, type VoiceStatus } from "../config";
import type { VoiceSlot, VoiceVendor } from "../types";
import { DEEPGRAM_VENDOR } from "./deepgram";
import { ELEVENLABS_VENDOR } from "./elevenlabs";
import { LIVEKIT_VENDOR } from "./livekit";
import { SONIOX_VENDOR } from "./soniox";

/*
 * 실제로 끼울 업체 — 자리마다 하나. 받아쓰기는 Soniox 를 먼저 쓰고 Deepgram 은 바꿔 끼울 예비.
 * 지금은 모두 자리만 있어(wired: false) 열쇠를 넣어도 음성 단추는 꺼져 있다. 가입 · 열쇠 이름은 VOICE_VENDOR_LIST 의 keys.
 */
export const VOICE_VENDORS: Record<VoiceSlot, VoiceVendor> = { transport: LIVEKIT_VENDOR, transcriber: SONIOX_VENDOR, speaker: ELEVENLABS_VENDOR };
export const VOICE_VENDOR_LIST: readonly VoiceVendor[] = [LIVEKIT_VENDOR, SONIOX_VENDOR, DEEPGRAM_VENDOR, ELEVENLABS_VENDOR];

/** 운영의 음성 단추 상태 — 값은 내보내지 않고 켜짐/꺼짐과 빠진 열쇠 이름만 */
export function liveVoiceStatus(env: VoiceEnv | null | undefined): VoiceStatus { return voiceStatus(env, VOICE_VENDORS); }
