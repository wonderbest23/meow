import { isNeedKey, type WorkNotice } from "../notify-work/content";
import { apnsRoomFields, fcmRoomFields, type RoomFields } from "./room-fields";
import { noticeViolations } from "../notify-work/rules";
import type { ProgressEvent } from "./progress";
import type { FcmMessage } from "./fcm";

/*
 * 앱 푸시 꾸러미 — 아이폰(APNs) · 안드로이드(FCM 데이터 칸)(2026-12-06) — 순수 함수. 시험: scripts/app-push.test.ts
 * 보내는 종류는 둘(근거: 참고 앱 푸시 종류 — 명세 04 1-2 · 10 5장 실측):
 *   message        사람이 필요 · 끝 · 실패 소식 — 제목 · 본문은 서버가 완성한 표의 글. 단추가 없고 누르면 그 작업의 대화. 덮어쓰지 않고 쌓이며 같은 일은 같은 묶음
 *   task_progress  진행 표시 — 일 하나에 한 자리를 제자리에서 고친다(아이폰: 잠금 화면 진행 표시 Live Activity). 진행 중은 조용히
 * 참고 앱의 다른 종류(읽음 지우기 · 금고 사건 · 친구 · 운영자 공지 · 광고)는 우리에게 근거 기능(대화 읽음 기록 · 친구 · 공지 · 광고)이 생길 때 더한다.
 * 모든 꾸러미에 계정 꼬리표(account)가 실린다 — 앱은 지금 로그인한 계정의 꼬리표와 다르면 띄우지 않는다.
 */

export const PUSH_KINDS = [
  { id: "message", apns: "alert", what: "사람이 필요 · 끝 · 실패 소식(단추 없음, 누르면 그 작업의 대화)" },
  { id: "task_progress", apns: "liveactivity", what: "진행 표시 — 일 하나에 한 자리, 제자리 갱신, 진행 중은 조용히" },
] as const;

export type ApnsMessage = { pushType: "alert" | "liveactivity"; priority: 5 | 10; topic: string; collapseId?: string; body: Record<string, unknown> };

/** 메시지 알림 — 표의 글 그대로, 단추(category) 없음. 규칙을 어긴 알림은 만들지 않는다(던진다) */
export function alertMessage(notice: WorkNotice, input: { account: string; topic: string; /** 방 칸(PUSH_ROOM_FIELDS_ENABLED — room-fields.ts) */ room?: RoomFields | null }): ApnsMessage {
  const bad = noticeViolations(notice);
  if (bad.length) throw new Error(`push 규칙 위반: ${bad.join(",")}`);
  const aps: Record<string, unknown> = { alert: { title: notice.title, body: notice.line }, "thread-id": notice.slot };
  if (notice.sound) aps.sound = "default";
  // 손님이 확인 · 입력해야 일이 이어지는 소식만 집중 모드를 뚫는다(명세 06 6-1 P8) — 끝 · 실패는 보통
  aps["interruption-level"] = isNeedKey(notice.key) ? "time-sensitive" : "active";
  return { pushType: "alert", priority: 10, topic: input.topic, body: { aps, account: input.account, deeplink: notice.link, kind: "message", slot: notice.slot, stamp: notice.stamp, ...(input.room ? apnsRoomFields(input.room) : {}) } };
}

/** 진행 표시를 처음 띄우는 꾸러미(아이폰 17.2 이상, 시작 토큰으로) — 앱이 꺼져 있어도 잠금 화면에 생긴다. 이름 칸(attributes)은 일 하나의 자리 */
export function progressStartMessage(progress: ProgressEvent, input: { topic: string; nowSec: number }): ApnsMessage {
  const base = progressMessage(progress, input);
  const aps = base.body.aps as Record<string, unknown>;
  return { ...base, body: { aps: { ...aps, event: "start", "attributes-type": "WorkActivityAttributes", attributes: { displayId: progress.displayId } } } };
}

/** 진행 표시 갱신 · 끝 — 아이폰 Live Activity 꾸러미. 상태 칸 이름은 앱(WorkActivityAttributes.ContentState)과 같다 */
export function progressMessage(progress: ProgressEvent, input: { topic: string; nowSec: number }): ApnsMessage {
  const aps: Record<string, unknown> = {
    timestamp: input.nowSec,
    event: progress.event,
    "content-state": { ...progress.content, stamp: progress.stamp, account: progress.account },
  };
  if (progress.event === "end") aps["dismissal-date"] = input.nowSec + progress.dismissAfterS;
  // 울리는 소식(사람이 필요 · 끝 · 실패)만 한 번 알린다 — 진행 중 걸음은 조용히 고친다
  if (progress.alert) aps.alert = { title: progress.content.headline, body: progress.content.detail || " ", sound: "default" };
  return { pushType: "liveactivity", priority: progress.alert ? 10 : 5, topic: `${input.topic}.push-type.liveactivity`, body: { aps } };
}

/*
 * 안드로이드(FCM) 꾸러미 — 데이터 칸만(전부 글자). 앱(OneulMessagingService.kt)이 칸을 읽어 화면 알림을 직접 만든다(명세 04 1-1 · 1-3 · 2-1).
 * 내용은 아이폰과 같은 표의 글 · 같은 진행 9칸 · 같은 계정 꼬리표. 다른 것은 실어 나르는 모양뿐이다.
 */
/** 메시지 알림 — 제목 · 본문은 서버가 완성(앱은 조립하지 않음). 묶음 이름 = 일 자리(slot). 단추 없음 */
export function androidAlertMessage(notice: WorkNotice, input: { account: string; room?: RoomFields | null }): FcmMessage {
  const bad = noticeViolations(notice);
  if (bad.length) throw new Error(`push 규칙 위반: ${bad.join(",")}`);
  return {
    priority: "high",
    ttlS: 24 * 3600,
    data: { type: "message", account: input.account, title: notice.title, body: notice.line, deeplink: notice.link, thread_id: notice.slot, stamp: String(notice.stamp), sound: notice.sound ? "1" : "0", ...(input.room ? fcmRoomFields(input.room) : {}) },
  };
}

/** 진행 알림 — type=task_progress · display_id · event · stamp · content(JSON) · account · alert · dismiss_after_s(명세 04 2-1) */
export function androidProgressMessage(progress: ProgressEvent): FcmMessage {
  return {
    priority: progress.alert ? "high" : "normal",
    ttlS: 8 * 3600,
    data: {
      type: "task_progress", display_id: progress.displayId, event: progress.event, stamp: String(progress.stamp),
      content: JSON.stringify(progress.content), account: progress.account, alert: progress.alert ? "1" : "0",
      dismiss_after_s: String(progress.event === "end" ? progress.dismissAfterS : 0),
    },
  };
}
