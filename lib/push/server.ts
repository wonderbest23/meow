import type { ChannelTarget, WorkChannel } from "../notify-work/channels";
import { inQuietHours } from "../notify-work/rules";
import type { ActivityRow } from "../schedule/notices";
import { webPushChannel, pushToDevices, type WebPushChannelDeps } from "./channel";
import { pushDevicesServer } from "./logout";
import { pushMessage, vapidConfig, webPushEnabled, type PushDeviceTarget } from "./web-push";
import { announcementMessage, clearMessage, memoryDismissStore, supabaseDismissStore, type Announcement, type DismissStore } from "./notice-sync";
import { getServerSupabase } from "../persistence";
import { adConsentFor } from "../consent/account-consents";
import { marketingConsentStore } from "../consent/account-consents-server";

/*
 * 웹 푸시의 서버 쪽 연결(서버 전용) — 작업 알림의 web_push 길 · 예약 작업 알림. 기기 저장 · 로그아웃 때 지우기는 lib/push/logout.ts.
 * 스위치 WEB_PUSH_ENABLED="1" + VAPID 열쇠가 있을 때만 보낸다(둘 중 하나라도 없으면 'not_ready' — 메일은 그대로).
 */
function channelDeps(): WebPushChannelDeps {
  return { enabled: webPushEnabled(), config: vapidConfig(), disable: (deviceId, why) => pushDevicesServer().disable(deviceId, why, new Date()), dismissed: (ids, slot) => dismissStoreServer().dismissed(ids, slot, new Date()) };
}
/** 작업 알림(lib/agent/remote/notices.ts)이 끼우는 web_push 길 */
export const webPushChannelServer = (): WorkChannel => webPushChannel(channelDeps());
/** 받을 곳의 webPush 칸 — 스위치가 꺼져 있으면 비운다(기기 표를 읽지도 않는다) */
export async function webPushTarget(userId: string): Promise<Pick<ChannelTarget, "webPush">> {
  if (!webPushEnabled() || !vapidConfig()) return {};
  const devices = await pushDevicesServer().active(userId).catch(() => []);
  return devices.length ? { webPush: devices } : {};
}
/** 예약 작업 알림 한 줄(앱 안 목록에 적힌 것과 같은 글)을 그 계정 기기들에 — 밤에는 소리 없이(기기 알림은 밤에도 간다). 기다렸다 깨어난 알림(lib/wait/server.ts)도 같은 글 칸으로 */
export async function pushActivity(row: Pick<ActivityRow, "id" | "runId" | "createdAt" | "title" | "line" | "href">, userId: string, now = Date.now()) {
  const target = await webPushTarget(userId);
  if (!target.webPush) return { status: "no_target" as const };
  return pushToDevices(target.webPush as never, (_device, account) => pushMessage({ account, kind: "schedule", tag: `schedule:${row.runId ?? row.id}`, stamp: Date.parse(row.createdAt) || now, title: row.title, body: row.line, deeplink: row.href, silent: inQuietHours(now) }), channelDeps());
}

/* ── 알림 남은 규칙(lib/push/notice-sync.ts)의 서버 쪽 — DB 가 없으면 이 서버의 메모리 ── */
const syncMemory = globalThis as typeof globalThis & { __pushDismiss?: DismissStore };
export function dismissStoreServer(): DismissStore {
  const db = getServerSupabase();
  return db ? supabaseDismissStore(db) : (syncMemory.__pushDismiss ??= memoryDismissStore());
}
/** 그 계정의 켜진 기기들에 지우기 신호 — except: 지금 연 기기(그 기기는 화면이 스스로 닫는다) */
export async function pushClear(userId: string, tag: string, except?: string | null) {
  const target = await webPushTarget(userId);
  const devices = ((target.webPush ?? []) as PushDeviceTarget[]).filter((device) => device.deviceId !== except);
  if (!devices.length) return { status: "no_target" as const };
  return pushToDevices(devices, (_device, account) => clearMessage(account, tag), channelDeps());
}
/** 운영자 공지 한 통을 한 계정의 기기들에 — 광고는 그 계정의 광고성 정보 수신 기록(내 계정 › 동의, lib/consent/account-consents.ts)이 '동의'일 때만 */
export async function pushAnnouncement(userId: string, item: Announcement, now = Date.now()) {
  const target = await webPushTarget(userId);
  if (!target.webPush) return { status: "no_target" as const };
  const adConsent = item.kind === "ad" ? await adConsentFor(marketingConsentStore(), userId) : false;
  const probe = announcementMessage(item, { account: "probe", adConsent, now });
  if (!probe) return { status: "not_for_this" as const };
  return pushToDevices(target.webPush as never, (_device, account) => announcementMessage(item, { account, adConsent, now })!, channelDeps());
}
