import { isNeedKey, safeDeepLink, type WorkNotice } from "../notify-work/content";
import { noticeViolations } from "../notify-work/rules";
import type { ProgressEvent } from "./progress";
import type { FcmMessage } from "./fcm";

/*
 * 앱 푸시 꾸러미 — 아이폰(APNs) · 안드로이드(FCM 데이터 칸)(2026-12-06) — 순수 함수. 시험: scripts/app-push.test.ts
 * 보내는 종류는 둘(근거: 참고 앱 푸시 종류 — 명세 04 1-2 · 10 5장 실측):
 *   message        사람이 필요 · 끝 · 실패 소식 — 제목 · 본문은 서버가 완성한 표의 글. 단추가 없고 누르면 그 작업의 대화. 덮어쓰지 않고 쌓이며 같은 일은 같은 묶음
 *   task_progress  진행 표시 — 일 하나에 한 자리를 제자리에서 고친다(아이폰: 잠금 화면 진행 표시 Live Activity). 진행 중은 조용히
 * 그 밖의 종류(명세 04 1-2 앱 코드 n10.java 의 trigger · secure · category 칸) — appNoticeMessages(아래):
 *   read · secure · people(친구 요청 · 수락 대입) · operator_notice · ad_notice
 * 모든 꾸러미에 계정 꼬리표(account)가 실린다 — 앱은 지금 로그인한 계정의 꼬리표와 다르면 띄우지 않는다.
 */

export const PUSH_KINDS = [
  { id: "message", apns: "alert", what: "사람이 필요 · 끝 · 실패 소식(단추 없음, 누르면 그 작업의 대화)" },
  { id: "task_progress", apns: "liveactivity", what: "진행 표시 — 일 하나에 한 자리, 제자리 갱신, 진행 중은 조용히" },
  { id: "read", apns: "background", what: "다른 기기에서 읽은 대화의 알림을 지운다(화면 알림 없음) — 구현(앱 코드: trigger=read, n10.java:216–268)" },
  { id: "secure", apns: "alert", what: "금고 사건 — 새 기기 연결 요청만 알림, 접근 끔 · 새 열쇠는 조용히(앱이 금고 상태를 다시 읽음) — 구현(앱 코드: secure 칸, kh9.java:67–68)" },
  { id: "people", apns: "alert", what: "사람 탭 소식(다른 기기에서 사람 추가) — 구현(대입: 친구 요청 · 수락 trigger, n10.java:223 → 우리 사람 탭)" },
  { id: "operator_notice", apns: "alert", what: "운영자 공지 — 내용 숨김 기기에서도 본문을 숨기지 않는다 — 구현(앱 코드: n10.java:382)" },
  { id: "ad_notice", apns: "alert", what: "광고 — 동의한 기기에만, 제목 '(광고)', [광고성 정보 수신거부] 단추 — 구현(앱 코드: category=ad_notice, n10.java:478–480)" },
] as const;

export type ApnsMessage = { pushType: "alert" | "liveactivity" | "background"; priority: 5 | 10; topic: string; collapseId?: string; body: Record<string, unknown> };

/** 메시지 알림 — 표의 글 그대로, 단추(category) 없음. 규칙을 어긴 알림은 만들지 않는다(던진다) */
export function alertMessage(notice: WorkNotice, input: { account: string; topic: string }): ApnsMessage {
  const bad = noticeViolations(notice);
  if (bad.length) throw new Error(`push 규칙 위반: ${bad.join(",")}`);
  const aps: Record<string, unknown> = { alert: { title: notice.title, body: notice.line }, "thread-id": notice.slot };
  if (notice.sound) aps.sound = "default";
  // 손님이 확인 · 입력해야 일이 이어지는 소식만 집중 모드를 뚫는다(명세 06 6-1 P8) — 끝 · 실패는 보통
  aps["interruption-level"] = isNeedKey(notice.key) ? "time-sensitive" : "active";
  return { pushType: "alert", priority: 10, topic: input.topic, body: { aps, account: input.account, deeplink: notice.link, kind: "message", slot: notice.slot, stamp: notice.stamp } };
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
export function androidAlertMessage(notice: WorkNotice, input: { account: string }): FcmMessage {
  const bad = noticeViolations(notice);
  if (bad.length) throw new Error(`push 규칙 위반: ${bad.join(",")}`);
  return {
    priority: "high",
    ttlS: 24 * 3600,
    data: { type: "message", account: input.account, title: notice.title, body: notice.line, deeplink: notice.link, thread_id: notice.slot, stamp: String(notice.stamp), sound: notice.sound ? "1" : "0" },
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

/* ── 그 밖의 종류(2026-12-05) ── */
export type SecureEvent = "transfer_request" | "access_off" | "new_key";
export type AppNotice =
  | { kind: "read"; threadId: string; stamp: number }
  | { kind: "secure"; event: SecureEvent; stamp: number }
  | { kind: "people"; name: string; stamp: number }
  | { kind: "operator_notice"; title: string; body: string; link: string; stamp: number }
  | { kind: "ad_notice"; title: string; body: string; link: string; stamp: number };

export const AD_PREFIX = "(광고)";
export const AD_OPT_OUT_LABEL = "광고성 정보 수신거부";
/** 수신거부 단추가 여는 곳 — 알림 화면의 광고 받기 스위치 */
export const AD_OPT_OUT_PATH = "/plan/my/alerts#promo";
export const PEOPLE_PATH = "/plan/people";
export const VAULT_PATH = "/plan/agent/connections";
/** 금고 사건 중 화면 알림을 띄우는 것 — 새 기기 연결 요청(명세 06 7-2 '기존 기기에 푸시') */
export const SECURE_TEXT: Record<SecureEvent, { title: string; body: string } | null> = {
  transfer_request: { title: "새 기기 연결 요청", body: "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요." },
  access_off: null,
  new_key: null,
};
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const THREAD = /^[A-Za-z0-9:_-]{1,90}$/;

/** 종류별로 보일 글 — 내용 숨김 기기는 사람 이름 · 광고 본문을 가린다. 운영자 공지는 숨기지 않는다(앱 코드 n10.java:382) */
export function appNoticeText(notice: AppNotice, contentHidden: boolean): { title: string; body: string; link: string; thread: string } | null {
  switch (notice.kind) {
    case "read": return null;
    case "secure": { const text = SECURE_TEXT[notice.event]; return text ? { ...text, link: VAULT_PATH, thread: "secure" } : null; }
    case "people": return { title: "사람 목록이 바뀌었어요", body: contentHidden ? "다른 기기에서 사람을 추가했어요." : `${clip(notice.name, 40)}님을 사람 목록에 추가했어요.`, link: PEOPLE_PATH, thread: "people" };
    case "operator_notice": return { title: clip(notice.title, 60), body: clip(notice.body, 200), link: notice.link, thread: "operator" };
    case "ad_notice": {
      const title = notice.title.startsWith(AD_PREFIX) ? notice.title : `${AD_PREFIX} ${notice.title}`;
      return { title: clip(title, 60), body: contentHidden ? "새 소식이 있어요." : clip(notice.body, 200), link: notice.link, thread: "ad" };
    }
  }
}

/** 아이폰 · 안드로이드 꾸러미 한 쌍 — 같은 글 · 같은 계정 꼬리표. 링크는 우리 사이트만 */
export function appNoticeMessages(notice: AppNotice, input: { account: string; topic: string; contentHidden: boolean }): { apns: ApnsMessage; fcm: FcmMessage } {
  const stamp = String(notice.stamp);
  if (notice.kind === "read") {
    if (!THREAD.test(notice.threadId)) throw new Error("push 규칙 위반: thread");
    return {
      apns: { pushType: "background", priority: 5, topic: input.topic, body: { aps: { "content-available": 1 }, kind: "read", trigger: "read", account: input.account, thread_id: notice.threadId, stamp: notice.stamp } },
      fcm: { priority: "normal", ttlS: 3600, data: { type: "read", trigger: "read", account: input.account, thread_id: notice.threadId, stamp } },
    };
  }
  const text = appNoticeText(notice, input.contentHidden);
  if (notice.kind === "secure" && !text) {
    return {
      apns: { pushType: "background", priority: 5, topic: input.topic, body: { aps: { "content-available": 1 }, kind: "secure", secure: notice.event, account: input.account, stamp: notice.stamp } },
      fcm: { priority: "normal", ttlS: 3600, data: { type: "secure", secure: notice.event, account: input.account, stamp } },
    };
  }
  if (!text) throw new Error("push 규칙 위반: text");
  const link = safeDeepLink(text.link);
  if (!link) throw new Error("push 규칙 위반: link");
  const ad = notice.kind === "ad_notice";
  const aps: Record<string, unknown> = { alert: { title: text.title, body: text.body }, "thread-id": text.thread, sound: "default", "interruption-level": ad ? "passive" : "active" };
  if (ad) aps.category = "AD_NOTICE";
  const extra: Record<string, string> = notice.kind === "secure" ? { secure: notice.event } : {};
  const optOut = safeDeepLink(AD_OPT_OUT_PATH) ?? AD_OPT_OUT_PATH;
  return {
    apns: { pushType: "alert", priority: ad ? 5 : 10, topic: input.topic, body: { aps, kind: notice.kind, account: input.account, deeplink: link, stamp: notice.stamp, ...extra, ...(ad ? { category: "ad_notice", opt_out: optOut } : {}) } },
    fcm: { priority: ad ? "normal" : "high", ttlS: 24 * 3600, data: { type: notice.kind, trigger: notice.kind === "people" ? "request_accepted" : notice.kind, account: input.account, title: text.title, body: text.body, deeplink: link, thread_id: text.thread, stamp, sound: ad ? "0" : "1", ...extra, ...(ad ? { category: "ad_notice", opt_out: optOut } : {}) } },
  };
}
