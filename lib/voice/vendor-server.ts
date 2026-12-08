import { VoiceError, type VoiceFailure } from "./types";
import type { VoiceEnv } from "./config";
import { liveVoiceStatus } from "./providers";
import { elevenLabsStream, ELEVENLABS_MAX_CHARS } from "./providers/elevenlabs";
import { sonioxTemporaryKey } from "./providers/soniox";

/*
 * 음성 대화의 업체 길(서버) — /api/talk/voice 의 action "listen" · "speak". 문(로그인 · 운영자 · 스위치 · 서명 열쇠)과 시작 표 확인은 길(route.ts)이 먼저 한다.
 *   listen  Soniox 짧은 열쇠 하나(한 번 쓰기 · 60초). 진짜 열쇠는 내보내지 않는다. 연결 시간은 시작 표의 남은 시간으로 묶는다
 *   speak   ElevenLabs 말소리(mp3)를 흘려보낸다. 문장 하나(200자까지)
 * 통화 하나(시작 표 하나)에 부를 수 있는 수가 정해져 있다(VOICE_VENDOR_CAPS) — 하루 통화 수(TALK_VOICE_DAILY_CALLS)와 곱하면 하루 비용의 끝이 정해진다.
 * 열쇠 · 짧은 열쇠 · 업체 문장은 기록(console)에 남기지 않고, 손님에게는 정해진 쉬운 말만 보인다. 규칙 시험: scripts/rule-voice-vendors-wired.test.ts
 */
export type VoiceVendorAction = "listen" | "speak";
export const VOICE_VENDOR_ACTIONS: readonly VoiceVendorAction[] = ["listen", "speak"];
/** 통화 하나에 부를 수 있는 수 — 받아쓰기 다시 붙기 10번 · 말소리 문장 300개(1시간 통화에 넉넉하고, 문장 200자 × 300 = 6만 자에서 끝난다) */
export const VOICE_VENDOR_CAPS: Record<VoiceVendorAction, number> = { listen: 10, speak: 300 };
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" } as const;

/** 실패 → 손님에게 보이는 한 줄과 응답 번호. 업체가 준 문장은 쓰지 않는다 */
/** timeout 은 기기 쪽 연결 시간 제한(lib/voice/session.ts)이라 서버 답에는 없다 */
export const VOICE_VENDOR_LINES: Record<Exclude<VoiceFailure, "timeout"> | "limit", { status: number; code: string; message: string }> = {
  off: { status: 404, code: "voice_off", message: "음성 대화는 아직 준비 중이에요." },
  refused: { status: 502, code: "voice_vendor", message: "통화를 연결할 수 없어요" },
  unreachable: { status: 502, code: "voice_vendor", message: "연결이 잘 안 돼요. 잠시 뒤에 다시 걸어 주세요." },
  starting: { status: 503, code: "voice_busy", message: "준비가 늦어지고 있어요. 잠시 뒤에 다시 걸어 주세요." },
  mic: { status: 400, code: "voice_vendor", message: "마이크를 쓸 수 없어요. 설정에서 마이크 사용을 켜 주세요." },
  limit: { status: 429, code: "voice_call_limit", message: "이 통화에서 쓸 수 있는 만큼 다 썼어요. 새로 걸어 주세요." },
};
const fail = (kind: VoiceFailure | "limit") => { const line = VOICE_VENDOR_LINES[kind === "timeout" ? "unreachable" : kind]; return Response.json({ error: { code: line.code, message: line.message } }, { status: line.status, headers: NO_STORE }); };

/** 업체 길이 켜져 있는지 — 스위치 + 고른 세 업체의 열쇠 + 연결 코드(lib/voice/config.ts voiceStatus) */
export const voiceVendorsReady = (env: VoiceEnv) => liveVoiceStatus(env).enabled;

export type VoiceVendorDeps = {
  env: VoiceEnv;
  fetch?: typeof fetch;
  now(): number;
  /** 통화 하나에서 이 길을 한 번 더 써도 되는지(공유 한도 카운터) */
  allow(action: VoiceVendorAction, callKey: string, limit: number): Promise<boolean>;
};

/** 확인된 시작 표(주인 · 기한) 하나로 업체 길 하나를 돈다. 말소리는 흐름(mp3)을 그대로 돌려주고, 소리 형식 머리줄은 길(route.ts)이 붙인다 */
export async function voiceVendorAction(action: VoiceVendorAction, input: { callId: string; owner: string; expiresAt: number; text?: unknown; signal?: AbortSignal }, deps: VoiceVendorDeps): Promise<Response | ReadableStream<Uint8Array>> {
  if (!voiceVendorsReady(deps.env)) return fail("off");
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (action === "speak" && (!text || text.length > ELEVENLABS_MAX_CHARS)) return Response.json({ error: { code: "BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  if (!(await deps.allow(action, `${input.owner}:${input.callId}`, VOICE_VENDOR_CAPS[action]))) return fail("limit");
  try {
    if (action === "listen") {
      const seconds = Math.max(1, Math.floor((input.expiresAt - deps.now()) / 1000));
      const key = await sonioxTemporaryKey(deps.env, { callId: input.callId, maxSessionSeconds: seconds, signal: input.signal }, deps.fetch);
      return Response.json({ key: key.apiKey }, { headers: NO_STORE });
    }
    return await elevenLabsStream(deps.env, text, input.signal, deps.fetch);
  } catch (error) {
    return fail(error instanceof VoiceError ? error.failure : "unreachable");
  }
}
