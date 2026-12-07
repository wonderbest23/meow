import { cookies } from "next/headers";
import { phoneDailyCalls, phoneFeature, phoneMaxSeconds, callSigningKey } from "../phone/config";
import { createFakePhone } from "../phone/providers/fake";
import { livePhoneVendor } from "../phone/providers";
import { phoneDisclosure } from "../phone/script";
import type { PhoneDeps } from "../phone/service";
import { signTicket } from "../phone/ticket";
import type { TalkPhone } from "../phone/tool";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { voiceFeature, voiceDailyCalls } from "../voice/config";
import { voiceCallEnabled } from "../voice/call-screen";
import { recordCallMinutes, type CallKind } from "./call-usage";
import { loadBusiness } from "./business";
import type { TalkIdentity } from "./gate";
import { talkStore } from "./server";
import { seesOperatorFeatures } from "../landing/editor-preview";

/*
 * 음성 · 전화 대행의 서버 쪽 연결 — 스위치 · 운영자 · 업체 · 하루 상한 · 통화 분 · 서명 열쇠를 한 곳에서 고른다.
 *   켜짐     전화: 운영자 + TALK_PHONE_ENABLED=1 + 서명 열쇠 + 연결된 업체(지금은 없음 → 운영에서는 언제나 꺼짐)
 *            음성: 운영자 + TALK_VOICE_ENABLED=1(받아쓰기는 브라우저 음성 인식 — 업체 없이도 된다)
 *   미리보기  합성 미리보기(lib/synthetic-preview.ts)에서 쿠키 syn_calls=1 을 단 운영자만 — 가짜 전화 업체 · 시험용 서명 열쇠. 운영에서는 쿠키를 보지 않는다
 *   카운터   공유 한도 카운터(rate_limits) — 새 표 없음. 통화 하나 한 번(firstTime) · 하루 거는 수 · 통화 분(call-usage.ts)
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const CALLS_PREVIEW_COOKIE = "syn_calls";
const PREVIEW_KEY = "talk-call:preview-only";

async function previewOn(): Promise<boolean> {
  if (!syntheticPreviewEnabled()) return false;
  try { return (await cookies()).get(CALLS_PREVIEW_COOKIE)?.value === "1"; } catch { return false; }
}

/** voiceCall — 음성 대화 화면(lib/voice/call-screen.ts). 음성이 켜져 있고 TALK_VOICE_CALL_ENABLED="1"(미리보기는 켠 것으로) */
export type TalkCallFeatures = { phone: boolean; voice: boolean; voiceCall: boolean; preview: boolean };
export async function talkCallFeatures(identity: TalkIdentity | null): Promise<TalkCallFeatures> {
  if (!identity) return { phone: false, voice: false, voiceCall: false, preview: false };
  const sees = seesOperatorFeatures(identity), preview = await previewOn();
  const phone = preview ? phoneFeature({ operator: sees, preview: true }) : phoneFeature({ operator: sees, env: process.env, needKey: true }) && Boolean(livePhoneVendor());
  const voice = voiceFeature({ operator: sees, env: process.env, preview });
  return { phone, voice, voiceCall: voice && (preview || voiceCallEnabled(process.env)), preview: preview && sees };
}

const firstTime = async (bucket: string, id: string) => (await checkRateLimit(bucket, id, { limit: 1, windowMs: DAY_MS })).ok;
const bump = async (bucket: string, key: string) => { await checkRateLimit(bucket, key, { limit: Number.MAX_SAFE_INTEGER, windowMs: DAY_MS }); };
export const addCallMinutes = (owner: string, kind: CallKind, minutes: number) => recordCallMinutes(owner, kind, minutes, bump);

/** 전화 흐름의 부품 — 꺼져 있으면 null */
export async function phoneDeps(identity: TalkIdentity | null): Promise<PhoneDeps | null> {
  const features = await talkCallFeatures(identity);
  if (!identity || !features.phone) return null;
  const vendor = features.preview ? createFakePhone().vendor : livePhoneVendor();
  const key = features.preview ? callSigningKey() || PREVIEW_KEY : callSigningKey();
  if (!vendor || !key) return null;
  return {
    vendor, key, now: () => Date.now(), maxSeconds: phoneMaxSeconds(),
    firstTime,
    countDaily: async (owner) => (await checkRateLimit("talk-phone-daily", owner, { limit: phoneDailyCalls(), windowMs: DAY_MS })).ok,
    addMinutes: (owner, minutes) => addCallMinutes(owner, "phone", minutes),
  };
}

/** /api/talk 의 도구 부품(place_call) — 꺼져 있으면 없음. 쿠키는 답을 흘려보내기 전에 읽는다 */
export async function talkPhone(identity: TalkIdentity): Promise<TalkPhone | undefined> {
  const deps = await phoneDeps(identity);
  if (!deps) return undefined;
  return {
    business: async (planId) => (planId ? (await loadBusiness(talkStore, identity.ownerHash, planId).catch(() => null))?.business.title ?? null : null),
    async prepare(spec) {
      const callId = `c${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const ticket = await signTicket({ v: 1, id: callId, owner: identity.ownerHash, stage: "ask", title: spec.purpose, counterpart: spec.counterpart, to: spec.to, questions: spec.questions, ...(spec.business ? { business: spec.business } : {}), exp: deps.now() + 30 * 60_000 }, deps.key);
      return { callId, ticket, disclosure: phoneDisclosure(spec.business) };
    },
  };
}

/** 음성 대화 하루 상한 — 시작 한 번에 한 칸 */
export const countVoiceCall = async (owner: string) => (await checkRateLimit("talk-voice-daily", owner, { limit: voiceDailyCalls(), windowMs: DAY_MS })).ok;
export const voiceSigningKey = async () => callSigningKey() || ((await previewOn()) ? PREVIEW_KEY : "");
export { firstTime as callFirstTime };
