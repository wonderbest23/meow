import { PEOPLE_PATH, appNoticeMessages, type AppNotice, type SecureEvent } from "./payload";
import type { ApnsResult, PushSender } from "./apns";
import type { FcmSender } from "./fcm";
import { isDeviceId, type PushDevice, type PushDeviceStore } from "./app-devices";
import type { PushIdentity, PushReply, PushServiceDeps } from "./service";
import { safeDeepLink } from "../notify-work/content";

/*
 * 앱 푸시의 그 밖의 종류를 보내는 규칙(2026-12-05) — 꾸러미는 lib/push/payload.ts appNoticeMessages. 시험: scripts/push-kinds.test.ts
 *   read             내가 이 기기에서 대화를 열면 내 다른 기기들의 그 대화 알림을 지운다 — 구현(앱 코드: PUT rooms/{id}/read → 다른 기기에 trigger=read)
 *   people           이 기기에서 사람을 추가하면 내 다른 기기에 알린다 — 구현(대입: 친구 요청 · 수락 → 사람 탭)
 *   secure           금고 사건(접근 끔 · 새 열쇠 · 새 기기 연결 요청) — 구현(앱 코드: secure 칸)
 *   operator_notice  운영자만 보낸다 — 꺼지지 않은 앱 기기 전부, 내용 숨김이어도 본문 그대로
 *   ad_notice        운영자만 · 광고 받기에 동의한 계정의 기기에만 · 제목 '(광고)' · 수신거부 단추 — 구현(앱 코드: category=ad_notice)
 * 모두 PUSH_ENABLED + 운영자 계정일 때만(손님에게 열기 전). 토큰은 답 · 기록에 싣지 않는다.
 */
export type KindDeps = PushServiceDeps & { sender: PushSender | null; fcm: FcmSender | null; topic: string; now(): number };
export const BROADCAST_LIMIT = 500;

const reply = (status: number, code: string, message: string): PushReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = reply(404, "NOT_FOUND", "찾을 수 없어요.");
const BAD = reply(400, "BAD_REQUEST", "보낼 내용을 읽지 못했어요.");
const trouble = () => reply(503, "UNAVAILABLE", "지금은 보내지 못했어요. 잠시 뒤 다시 해 주세요.");

function gate(identity: PushIdentity, deps: KindDeps): PushReply | { userId: string; store: PushDeviceStore } {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return reply(401, "UNAUTHORIZED", "로그인이 필요해요.");
  if (!deps.isOperator(identity.email)) return NOT_FOUND;
  if (!deps.store) return trouble();
  return { userId: identity.userId, store: deps.store };
}

/** 기기들에 한 종류를 보낸다 — 열쇠가 없는 쪽 기기는 건너뛰고, 죽은 토큰이면 그 기기를 끈다 */
export async function sendAppNotice(deps: Pick<KindDeps, "sender" | "fcm" | "topic" | "store">, devices: PushDevice[], notice: AppNotice): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0;
  for (const device of devices) {
    if (device.disabledAt) continue;
    const messages = appNoticeMessages(notice, { account: device.accountTag, topic: deps.topic, contentHidden: device.contentHidden });
    let result: ApnsResult | null = null;
    if (device.platform === "android" && deps.fcm) result = await deps.fcm.send(device.token, messages.fcm);
    else if (device.platform === "ios" && deps.sender) result = await deps.sender.send(device.token, messages.apns);
    if (!result) continue;
    if (result.ok) { sent += 1; continue; }
    failed += 1;
    if (result.gone) await deps.store?.disable(device.deviceId, `${device.platform === "android" ? "fcm" : "apns"}_${result.status}`).catch(() => undefined);
  }
  return { sent, failed };
}

async function others(store: PushDeviceStore, userId: string, deviceId: string) {
  return (await store.list(userId)).filter((device) => device.deviceId !== deviceId && !device.disabledAt);
}

/** 이 기기에서 그 작업 대화를 열었다 → 내 다른 기기들의 그 대화 알림을 지운다 */
export async function markReadElsewhere(identity: PushIdentity, raw: unknown, deps: KindDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = (raw && typeof raw === "object" ? raw : {}) as { deviceId?: unknown; threadId?: unknown };
  if (!isDeviceId(body.deviceId) || typeof body.threadId !== "string" || !/^work:[A-Za-z0-9_-]{1,80}$/.test(body.threadId)) return BAD;
  try {
    const result = await sendAppNotice(deps, await others(open.store, open.userId, body.deviceId), { kind: "read", threadId: body.threadId, stamp: deps.now() });
    return { status: 200, body: { ok: true, sent: result.sent } };
  } catch { return trouble(); }
}

/** 이 기기에서 사람을 추가했다 → 내 다른 기기에 알린다(사람 목록은 기기에만 있어 다른 기기에서 다시 추가할 수 있게) */
export async function peopleElsewhere(identity: PushIdentity, raw: unknown, deps: KindDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = (raw && typeof raw === "object" ? raw : {}) as { deviceId?: unknown; name?: unknown };
  const name = typeof body.name === "string" ? body.name.trim().replace(/[<>]/g, "") : "";
  if (!isDeviceId(body.deviceId) || !name || name.length > 40) return BAD;
  try {
    const result = await sendAppNotice(deps, await others(open.store, open.userId, body.deviceId), { kind: "people", name, stamp: deps.now() });
    return { status: 200, body: { ok: true, sent: result.sent, link: PEOPLE_PATH } };
  } catch { return trouble(); }
}

/** 금고 사건 — 휴대폰 금고 길이 성공한 뒤 그 계정의 앱 기기들에(스위치가 꺼져 있으면 아무것도 하지 않는다) */
export async function secureEvent(userId: string, event: SecureEvent, deps: KindDeps): Promise<number> {
  if (!deps.enabled || !deps.store) return 0;
  try { return (await sendAppNotice(deps, (await deps.store.list(userId)).filter((device) => !device.disabledAt), { kind: "secure", event, stamp: deps.now() })).sent; } catch { return 0; }
}

/** 광고 받기 동의 — 읽기 · 바꾸기(계정 단위). 끄기는 늘 된다 */
export async function promoConsent(identity: PushIdentity, raw: unknown, deps: KindDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  try {
    if (raw === undefined) return { status: 200, body: { promo: await open.store.promoOf(open.userId) } };
    const ok = (raw as { promo?: unknown } | null)?.promo;
    if (typeof ok !== "boolean") return BAD;
    await open.store.setPromo(open.userId, ok);
    return { status: 200, body: { ok: true, promo: ok, at: new Date(deps.now()).toISOString() } };
  } catch { return trouble(); }
}

/** 운영자 공지 · 광고 — 운영자 계정만. 광고는 동의한 계정의 기기에만 · 제목 앞 '(광고)'는 꾸러미가 붙인다 */
export async function broadcastNotice(identity: PushIdentity, raw: unknown, deps: KindDeps): Promise<PushReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = (raw && typeof raw === "object" ? raw : {}) as { kind?: unknown; title?: unknown; body?: unknown; link?: unknown };
  const kind = body.kind === "operator_notice" || body.kind === "ad_notice" ? body.kind : null;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const link = safeDeepLink(typeof body.link === "string" && body.link ? body.link : "/plan/talk");
  if (!kind || !title || title.length > 60 || !text || text.length > 200 || !link) return BAD;
  try {
    const devices = await open.store.everyone({ promoOnly: kind === "ad_notice", limit: BROADCAST_LIMIT });
    const result = await sendAppNotice(deps, devices, { kind, title, body: text, link, stamp: deps.now() });
    return { status: 200, body: { ok: true, devices: devices.length, sent: result.sent, failed: result.failed } };
  } catch { return trouble(); }
}
