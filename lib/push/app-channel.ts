import type { SendResult, WorkChannel } from "../notify-work/channels";
import { roomResolver } from "./room-server";
import { alreadyRead, cleanRoomFields, roomFieldsEnabled, type RoomFields } from "./room-fields";
import { WORK_NOTICE_TEXT, isNeedKey, type WorkNotice } from "../notify-work/content";
import { getServerSupabase } from "../persistence";
import { apnsSender, type ApnsResult, type PushSender } from "./apns";
import { apnsConfig, pushEnabled } from "./config";
import { fcmConfig, fcmSender, type FcmSender } from "./fcm";
import { supabasePushStore, type PushDevice, type PushDeviceStore } from "./app-devices";
import { alertMessage, androidAlertMessage, androidProgressMessage, progressMessage, progressStartMessage } from "./payload";
import { progressFromNotice } from "./progress";

/*
 * 작업 알림의 '앱 알림' 길(2026-12-06) — lib/notify-work/channels.ts 의 ios_push 자리를 채운다(이름은 DB 제약 때문에 그대로 — app_push 로 바꾸려면 운영 DB 변경). 시험: scripts/app-push.test.ts
 * 아이폰은 애플(APNs)로, 안드로이드는 파이어베이스(FCM 데이터 칸)로 — 고르는 규칙 · 내용 · 번호는 같다.
 * 기기마다(그 계정에 등록된, 꺼지지 않은 기기):
 *   진행 표시   진행 표시를 보여 줄 수 있는 기기에만(task_progress). 같은 일은 한 자리, 번호가 같거나 작은 소식은 버린다.
 *               그 기기에 진행 표시가 이미 있으면 고치고(update · end), 없으면 진행 중일 때만 새로 띄운다(아이폰 17.2 이상 · 시작 토큰 / 안드로이드는 앱이 만든다).
 *               끝 소식인데 그 기기에 진행 표시가 없었으면 새로 띄우지 않는다(명세 04 2-4).
 *   메시지 알림 사람이 필요 · 끝 · 실패 — 모든 기기에(단추 없음, 누르면 그 작업의 대화)
 *   내용 숨김 기기에는 표의 숨김 글만(사이트 · 세부 없음)
 * 애플이 '죽은 토큰'이라 하면 그 기기를 끈다(다시 등록하면 켜진다).
 */

export type AppPushDeps = { enabled(): boolean; sender: PushSender | null; fcm?: FcmSender | null; store: PushDeviceStore | null; topic: string; now(): number; /** 메시지 알림의 방 칸(room-fields.ts · PUSH_ROOM_FIELDS_ENABLED) — 그 일을 보고한 대화의 번호 · 읽은 번호. 없으면 방 칸 없이 */ room?: (userId: string, notice: WorkNotice) => Promise<RoomFields | null> };

/** 기기의 '내용 숨김' — 표의 숨김 글로 바꾸고 사이트 · 세부 · 진행률을 뺀다 */
export function hiddenNotice(notice: WorkNotice): WorkNotice {
  if (notice.hidden) return notice;
  const row = WORK_NOTICE_TEXT[notice.key];
  return { ...notice, title: row.hiddenTitle, line: row.hiddenLine, detail: null, siteName: null, progress: null, hidden: true };
}
/** 메시지 알림으로도 알리는 소식 — 사람이 필요 · 끝 · 실패(진행 중 걸음 · 손님이 멈춘 일은 진행 표시만) */
const messageNews = (notice: WorkNotice) => isNeedKey(notice.key) || notice.key === "done" || notice.key === "failed";

export function appPushChannel(deps: AppPushDeps): WorkChannel {
  return {
    id: "ios_push", loud: false, canProgress: true, carries: "full", patient: false, wants: "iosPush",
    ready: () => deps.enabled() && Boolean((deps.sender || deps.fcm) && deps.store),
    async send(notice, target): Promise<SendResult> {
      const { sender, store } = deps;
      const fcm = deps.fcm ?? null;
      if (!deps.enabled() || (!sender && !fcm) || !store) return { status: "not_ready" };
      const userId = (target.iosPush as { userId?: unknown } | null | undefined)?.userId;
      if (typeof userId !== "string" || !userId) return { status: "no_target" };
      let devices: PushDevice[];
      try { devices = (await store.list(userId)).filter((device) => !device.disabledAt); } catch { return { status: "failed", retryable: true }; }
      const nowSec = Math.floor(deps.now() / 1000);
      // 방 칸 — 이미 읽은 번호의 메시지는 알리지 않는다(진행 표시는 그대로). 못 읽으면 방 칸 없이 지금처럼
      const room = roomFieldsEnabled() && deps.room ? cleanRoomFields(await deps.room(userId, notice).catch(() => null)) : null;
      const tellMessage = (shown: WorkNotice) => messageNews(shown) && !(room && alreadyRead(room));
      let sent = 0, failed = 0, retryable = false;
      const note = async (device: PushDevice, result: ApnsResult) => {
        if (result.ok) { sent += 1; return; }
        failed += 1;
        retryable ||= result.retryable;
        if (result.gone) await store.disable(device.deviceId, `${device.platform === "android" ? "fcm" : "apns"}_${result.status}`).catch(() => undefined);
      };
      for (const device of devices) {
        const shown = device.contentHidden ? hiddenNotice(notice) : notice;
        if (device.platform === "android") {
          if (!fcm) continue;
          if (device.taskProgress) {
            const progress = progressFromNotice(shown, device.accountTag);
            const display = (await store.displaysFor(userId, progress.displayId).catch(() => [])).find((item) => item.deviceId === device.deviceId);
            if (!display || display.stamp < progress.stamp) {
              // 끝 소식인데 이 기기에 진행 알림이 없었으면 보내지 않는다(앱도 새로 띄우지 않는다 — 명세 04 2-4)
              if (display || progress.event === "update") await note(device, await fcm.send(device.token, androidProgressMessage(progress)));
              await store.markDisplay(userId, device.deviceId, progress.displayId, progress.stamp, progress.content, progress.event === "end").catch(() => undefined);
            }
          }
          if (tellMessage(shown)) {
            let message;
            try { message = androidAlertMessage(shown, { account: device.accountTag, room }); } catch { return { status: "failed", retryable: false }; }
            await note(device, await fcm.send(device.token, message));
          }
          continue;
        }
        if (!sender) continue;
        if (device.taskProgress) {
          const progress = progressFromNotice(shown, device.accountTag);
          const display = (await store.displaysFor(userId, progress.displayId).catch(() => [])).find((item) => item.deviceId === device.deviceId);
          if (!display || display.stamp < progress.stamp) {
            if (display?.activityToken) await note(device, await sender.send(display.activityToken, progressMessage(progress, { topic: deps.topic, nowSec })));
            else if (progress.event === "update" && device.startToken) await note(device, await sender.send(device.startToken, progressStartMessage(progress, { topic: deps.topic, nowSec })));
            await store.markDisplay(userId, device.deviceId, progress.displayId, progress.stamp, progress.content, progress.event === "end").catch(() => undefined);
          }
        }
        if (tellMessage(shown)) {
          let message;
          try { message = alertMessage(shown, { account: device.accountTag, topic: deps.topic, room }); } catch { return { status: "failed", retryable: false }; }
          await note(device, await sender.send(device.token, message));
        }
      }
      if (sent > 0) return { status: "sent" };
      if (failed > 0) return { status: "failed", retryable };
      return { status: "no_target" };
    },
  };
}

/** 운영 연결 — 스위치(PUSH_ENABLED) · DB · 열쇠(애플 또는 파이어베이스)가 있을 때만 준비됨. 열쇠가 없는 쪽 기기는 건너뛴다 */
export function appPushChannelFromEnv(): WorkChannel {
  const config = apnsConfig();
  const firebase = fcmConfig();
  const db = getServerSupabase();
  return appPushChannel({
    enabled: () => pushEnabled(),
    sender: config ? apnsSender(config) : null,
    fcm: firebase ? fcmSender(firebase) : null,
    store: db ? supabasePushStore(db) : null,
    topic: config?.topic ?? "com.oneulstart.app",
    now: () => Date.now(),
    room: db ? roomResolver(db) : undefined,
  });
}
