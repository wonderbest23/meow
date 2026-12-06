import type { SupabaseClient } from "@supabase/supabase-js";
import { inQuietHours } from "../notify-work/rules";
import { pushMessage, type PushMessage } from "./web-push";

/*
 * 알림 남은 규칙(명세 04 — 작업표 22 의 notice 묶음). 시험: scripts/notice-sync.test.ts
 *   지우기 신호  한 기기에서 그 작업을 열면 다른 기기의 같은 자리 알림을 닫는다(참고 앱 trigger=read · 1-6). 꾸러미 kind 'clear' · tag(* = 전부 — '내용 숨김'을 켰을 때, 3절)
 *   지운 기억    손님이 알림을 밀어 지우면 그 기기 · 그 자리에는 48시간 다시 보내지 않는다(참고 앱 TaskProgressDismissReceiver · ny7.java:450–455)
 *   맞추기       화면을 열면 진행 중 작업 목록과 맞춰, 목록에 없는 작업 알림은 닫는다(참고 앱 GET api/task-progress/displays · q10.java:110–170)
 *   운영자 공지  내용 숨김이어도 본문을 그대로(참고 앱 operator_notice · n10.java:382)
 *   광고        동의한 손님에게만 · 제목 앞 (광고) · 본문 끝 수신거부 길 · 밤(21~8시)에는 보내지 않음(참고 앱 ad_notice · n10.java:478–480 + 정보통신망법 제50조).
 *               동의는 계정 하나에 한 기록(내 계정 › 동의 표의 광고성 정보 수신 — lib/consent/account-consents.ts). 보내는 쪽(lib/push/server.ts)이 그 기록을 읽어 넘긴다
 */
export const DISMISS_MS = 48 * 3600_000;
export const SLOT = /^(work|schedule):[A-Za-z0-9_-]{1,80}$/;
/** 수신거부 길 — 광고 수신을 끄는 줄이 있는 자리(내 계정 › 동의). 알림 주소는 # 을 버리므로(pushPath) ?to=consents 로 — 동의 표가 그 자리로 내려 준다 */
export const AD_UNSUBSCRIBE_PATH = "/plan/me?to=consents";
export const AD_UNSUBSCRIBE_LINE = "수신거부: 내 계정 › 동의";

/** 지우기 신호 꾸러미 — 짧은 글 한 줄(브라우저는 푸시마다 보이는 알림을 요구한다). 서비스워커가 같은 자리에 소리 없이 띄우고 곧바로 닫는다 */
export const CLEAR_BODY = "다른 기기에서 확인했어요";
export function clearMessage(account: string, tag: string): PushMessage {
  return pushMessage({ account, kind: "clear", tag: tag === "*" || SLOT.test(tag) ? tag : "*", stamp: Date.now(), title: "오늘창업", body: CLEAR_BODY, deeplink: "/plan/talk", silent: true });
}

/** 화면이 열린 작업 목록과 맞추기 — 떠 있는 작업 알림 tag 중 목록에 없는 것(닫을 것) */
export function ghostTags(shown: readonly string[], activeRunIds: readonly string[]): string[] {
  const live = new Set(activeRunIds.map((id) => `work:${id}`));
  return shown.filter((tag) => tag.startsWith("work:") && !live.has(tag));
}

export type Announcement = { kind: "notice" | "ad"; title: string; body: string; link?: string };
/**
 * 운영자 공지 · 광고 한 통 → 꾸러미. 광고는 동의가 없거나 밤이면 null(보내지 않는다).
 * 공지는 기기가 '내용 숨김'이어도 본문 그대로(참고 앱과 같음) — 작업 알림과 달리 손님 일에 관한 글이 아니다.
 */
export function announcementMessage(item: Announcement, input: { account: string; adConsent: boolean; now: number; stamp?: number }): PushMessage | null {
  const title = String(item.title ?? "").trim(), body = String(item.body ?? "").trim();
  if (!title || !body) return null;
  if (item.kind === "ad" && (!input.adConsent || inQuietHours(input.now))) return null;
  const tag = item.kind === "ad" ? "ad" : "notice";
  return item.kind === "ad"
    ? pushMessage({ account: input.account, kind: "ad", tag, stamp: input.stamp ?? input.now, title: `(광고) ${title}`.slice(0, 60), body: `${body.slice(0, 160 - AD_UNSUBSCRIBE_LINE.length - 1)} ${AD_UNSUBSCRIBE_LINE}`, deeplink: AD_UNSUBSCRIBE_PATH, silent: false })
    : pushMessage({ account: input.account, kind: "notice", tag, stamp: input.stamp ?? input.now, title, body, deeplink: item.link ?? "/plan/talk", silent: false });
}

/* ── 저장 ── */
export interface DismissStore {
  dismiss(deviceId: string, slot: string, until: Date): Promise<void>;
  /** 이 자리를 지운 기기들(아직 48시간 안) */
  dismissed(deviceIds: readonly string[], slot: string, now: Date): Promise<Set<string>>;
}

export function memoryDismissStore(): DismissStore {
  const rows = new Map<string, number>();
  return {
    async dismiss(deviceId, slot, until) { rows.set(`${deviceId}|${slot}`, until.getTime()); },
    async dismissed(deviceIds, slot, now) { return new Set(deviceIds.filter((id) => (rows.get(`${id}|${slot}`) ?? 0) > now.getTime())); },
  };
}
export function supabaseDismissStore(db: SupabaseClient): DismissStore {
  return {
    async dismiss(deviceId, slot, until) {
      const { error } = await db.from("push_dismissed").upsert({ device_id: deviceId, slot, until_at: until.toISOString() }, { onConflict: "device_id,slot" });
      if (error) throw new Error("push_dismissed write failed");
    },
    async dismissed(deviceIds, slot, now) {
      if (!deviceIds.length) return new Set();
      const { data, error } = await db.from("push_dismissed").select("device_id").in("device_id", [...deviceIds]).eq("slot", slot).gt("until_at", now.toISOString());
      if (error) return new Set();
      return new Set((data ?? []).map((row: { device_id: string }) => row.device_id));
    },
  };
}
