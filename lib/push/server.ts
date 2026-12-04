import type { ChannelTarget, WorkChannel } from "../notify-work/channels";
import { inQuietHours } from "../notify-work/rules";
import type { ActivityRow } from "../schedule/notices";
import { webPushChannel, pushToDevices, type WebPushChannelDeps } from "./channel";
import { pushDevicesServer } from "./logout";
import { pushMessage, vapidConfig, webPushEnabled } from "./web-push";

/*
 * 웹 푸시의 서버 쪽 연결(서버 전용) — 작업 알림의 web_push 길 · 예약 작업 알림. 기기 저장 · 로그아웃 때 지우기는 lib/push/logout.ts.
 * 스위치 WEB_PUSH_ENABLED="1" + VAPID 열쇠가 있을 때만 보낸다(둘 중 하나라도 없으면 'not_ready' — 메일은 그대로).
 */
function channelDeps(): WebPushChannelDeps {
  return { enabled: webPushEnabled(), config: vapidConfig(), disable: (deviceId, why) => pushDevicesServer().disable(deviceId, why, new Date()) };
}
/** 작업 알림(lib/agent/remote/notices.ts)이 끼우는 web_push 길 */
export const webPushChannelServer = (): WorkChannel => webPushChannel(channelDeps());
/** 받을 곳의 webPush 칸 — 스위치가 꺼져 있으면 비운다(기기 표를 읽지도 않는다) */
export async function webPushTarget(userId: string): Promise<Pick<ChannelTarget, "webPush">> {
  if (!webPushEnabled() || !vapidConfig()) return {};
  const devices = await pushDevicesServer().active(userId).catch(() => []);
  return devices.length ? { webPush: devices } : {};
}
/** 예약 작업 알림 한 줄(앱 안 목록에 적힌 것과 같은 글)을 그 계정 기기들에 — 밤에는 소리 없이(기기 알림은 밤에도 간다) */
export async function pushActivity(row: ActivityRow, userId: string, now = Date.now()) {
  const target = await webPushTarget(userId);
  if (!target.webPush) return { status: "no_target" as const };
  return pushToDevices(target.webPush as never, (_device, account) => pushMessage({ account, kind: "schedule", tag: `schedule:${row.runId ?? row.id}`, stamp: Date.parse(row.createdAt) || now, title: row.title, body: row.line, deeplink: row.href, silent: inQuietHours(now) }), channelDeps());
}
