import type { VoiceSlot, VoiceVendor } from "./types";

/*
 * 음성 단추가 켜져 있는지 — 열쇠 이름만 본다(값은 읽어서 '있다/없다'만 판단하고 어디에도 내보내지 않는다).
 * 켜지는 조건: VOICE_ENABLED=1 + 세 자리(전송 · 받아쓰기 · 말소리) 모두에 업체가 골라져 있고 + 그 업체의 열쇠가 다 있고 + 연결 코드가 들어 있다.
 * 하나라도 빠지면 '꺼짐'으로 답한다. 이 함수는 어떤 입력에도 오류를 내지 않는다(규칙 시험 g).
 */
export type VoiceEnv = Record<string, string | undefined>;
export type VoiceSlotStatus = { slot: VoiceSlot; vendor: string; label: string; ready: boolean; /** 빠진 열쇠 이름(값 아님) */ missing: string[]; wired: boolean };
export type VoiceStatus = { enabled: boolean; /** 꺼져 있을 때 손님에게 보이는 한 줄 */ line: string; slots: VoiceSlotStatus[] };

export const VOICE_SWITCH = "VOICE_ENABLED";
export const VOICE_SLOTS: readonly VoiceSlot[] = ["transport", "transcriber", "speaker"];
export const VOICE_OFF_LINE = "음성 대화는 아직 준비 중이에요.";

const has = (env: VoiceEnv, key: string) => { const value = env[key]; return typeof value === "string" && value.trim() !== ""; };

export function slotStatus(slot: VoiceSlot, vendor: VoiceVendor | undefined, env: VoiceEnv): VoiceSlotStatus {
  if (!vendor) return { slot, vendor: "", label: "", ready: false, missing: [], wired: false };
  const missing = vendor.keys.filter((key) => !has(env, key));
  return { slot, vendor: vendor.id, label: vendor.label, ready: vendor.wired && missing.length === 0, missing, wired: vendor.wired };
}

export function voiceStatus(env: VoiceEnv | null | undefined, vendors: Partial<Record<VoiceSlot, VoiceVendor>> | null | undefined): VoiceStatus {
  try {
    const safe = env ?? {}, chosen = vendors ?? {};
    const slots = VOICE_SLOTS.map((slot) => slotStatus(slot, chosen[slot], safe));
    const enabled = safe[VOICE_SWITCH] === "1" && slots.every((slot) => slot.ready);
    return { enabled, line: enabled ? "" : VOICE_OFF_LINE, slots };
  } catch {
    return { enabled: false, line: VOICE_OFF_LINE, slots: [] };
  }
}
