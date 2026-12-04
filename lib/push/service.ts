import { accountTagFor, cleanRegistration, isDeviceId, isDisplayId, isActivityToken, type PushDeviceStore } from "./app-devices";
import { hideProgressContent } from "./progress";

/*
 * 앱 푸시 길의 규칙(2026-12-06) — 화면 길(app/api/push/*)은 이것만 부른다. 시험: scripts/app-push.test.ts
 *   POST   /api/push/devices              기기 등록(명세 04 1-8 칸) — 답에 계정 꼬리표(앱이 받은 알림을 견준다), 토큰은 싣지 않는다
 *   DELETE /api/push/devices/:deviceId    로그아웃 — 그 계정의 그 기기만 지운다
 *   GET    /api/push/displays?deviceId=&contentHidden=   앱을 열 때 진행 표시 맞추기(명세 04 2-6) — 그 기기의 진행 중 표시 목록
 *   POST   /api/push/displays             진행 표시 갱신 토큰 등록(아이폰이 진행 표시마다 주는 토큰)
 * 스위치(PUSH_ENABLED)가 꺼져 있으면 모든 길이 없는 길(404). 켜져 있어도 운영자 계정만(손님에게 열기 전).
 */

export type PushIdentity = { userId: string; email: string | null } | null;
export type PushServiceDeps = { enabled: boolean; isOperator(email: string | null): boolean; store: PushDeviceStore | null };
export type PushReply = { status: number; body: Record<string, unknown> };

const reply = (status: number, code: string, message: string): PushReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = reply(404, "NOT_FOUND", "찾을 수 없어요.");

function gate(identity: PushIdentity, deps: PushServiceDeps): PushReply | { userId: string; store: PushDeviceStore } {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return reply(401, "UNAUTHORIZED", "로그인이 필요해요.");
  if (!deps.isOperator(identity.email)) return NOT_FOUND;
  if (!deps.store) return reply(503, "UNAVAILABLE", "지금은 알림을 켤 수 없어요. 잠시 뒤 다시 해 주세요.");
  return { userId: identity.userId, store: deps.store };
}
const trouble = () => reply(503, "UNAVAILABLE", "지금은 알림을 켤 수 없어요. 잠시 뒤 다시 해 주세요.");

/** 앱 등록 몸통인가 — 같은 POST /api/push/devices 를 웹 푸시(endpoint · keys)와 나눠 쓴다 */
export function isAppRegistration(raw: unknown): boolean {
  return Boolean(raw && typeof raw === "object" && !Array.isArray(raw) && ((raw as { platform?: unknown }).platform === "ios" || (raw as { platform?: unknown }).platform === "android"));
}

export async function registerPushDevice(identity: PushIdentity, raw: unknown, deps: PushServiceDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const reg = cleanRegistration(raw);
  if (!reg) return reply(400, "BAD_REQUEST", "기기 정보를 읽지 못했어요.");
  const account = await accountTagFor(open.userId);
  try {
    await open.store.register(open.userId, account, reg);
    // 광고 받기 동의는 계정 단위 — 새 기기도 같은 값을 잇는다
    if (await open.store.promoOf(open.userId).catch(() => false)) await open.store.setPromo(open.userId, true).catch(() => 0);
  } catch { return trouble(); }
  return { status: 200, body: { ok: true, account } };
}

export async function removePushDevice(identity: PushIdentity, deviceId: unknown, deps: PushServiceDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  if (!isDeviceId(deviceId)) return reply(400, "BAD_REQUEST", "기기 정보를 읽지 못했어요.");
  let removed: number;
  try { removed = await open.store.remove(open.userId, deviceId); } catch { return trouble(); }
  return removed > 0 ? { status: 200, body: { ok: true } } : NOT_FOUND;
}

export async function savePushDisplay(identity: PushIdentity, raw: unknown, deps: PushServiceDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const token = typeof body.token === "string" ? body.token.toLowerCase() : "";
  if (!isDeviceId(body.deviceId) || !isDisplayId(body.displayId) || !isActivityToken(token)) return reply(400, "BAD_REQUEST", "진행 표시 정보를 읽지 못했어요.");
  let saved: boolean;
  try { saved = await open.store.saveActivity(open.userId, body.deviceId, body.displayId, token); } catch { return trouble(); }
  return saved ? { status: 200, body: { ok: true } } : NOT_FOUND;
}

export async function listPushDisplays(identity: PushIdentity, query: { deviceId: unknown; contentHidden?: unknown }, deps: PushServiceDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  if (!isDeviceId(query.deviceId)) return reply(400, "BAD_REQUEST", "기기 정보를 읽지 못했어요.");
  const hidden = query.contentHidden === true || query.contentHidden === "1" || query.contentHidden === "true";
  try {
    const displays = await open.store.openDisplays(open.userId, query.deviceId);
    return { status: 200, body: { displays: displays.filter((item) => item.content).map((item) => ({ displayId: item.displayId, stamp: item.stamp, content: hidden ? hideProgressContent(item.content!) : item.content })) } };
  } catch { return trouble(); }
}
