import { JOURNEY_SEND_HOUR_KST, inJourneySendWindow } from "../notify/quiet-hours";
import { NOTICE_ACTION_LABEL, NOTICE_TONE, WORK_NOTICE_TEXT, safeDeepLink, soundFor, type WorkNotice } from "./content";

/*
 * 작업 알림의 규칙 — 보내기 전에 여기를 거친다. 시험: scripts/notify-work.test.ts
 *   1. stamp 가 작거나 같은 소식은 버린다
 *   2. 손님이 지금 그 화면을 보고 있으면 보내지 않는다
 *   3. 밤(21시 ~ 8시, 한국 시간)에는 울리는 수단(문자 · 알림톡)을 미루거나 건너뛴다 — 단계 안내 문자(lib/notify/journey-alerts.ts)와 같은 시간대
 *   4. 알림이 여는 주소는 우리 도메인 아래 경로뿐
 *   5. 알림의 단추는 [확인하기] 하나 — 승인은 알림이 아니라 앱 화면 안의 승인 카드에서
 */

export { SITE_ORIGIN, safeDeepLink } from "./content";

/** 1. 새 소식인가 — 지금까지 본 번호보다 커야 한다(같아도 버린다) */
export function isNewer(stamp: number, last: number | null | undefined): boolean {
  return Number.isFinite(stamp) && (last == null || stamp > last);
}

/** 2. 지금 보고 있는가 — 그 작업 화면이 마지막으로 살아 있다고 알린 지 1분 안 */
export const WATCHING_WINDOW_MS = 60_000;
export function isWatching(lastSeenAt: number | null | undefined, now: number, windowMs = WATCHING_WINDOW_MS): boolean {
  return typeof lastSeenAt === "number" && now - lastSeenAt >= 0 && now - lastSeenAt <= windowMs;
}

/** 3. 밤 금지 시간인가 — 기존 단계 안내와 같은 규칙을 그대로 쓴다(시간을 바꾸면 둘 다 바뀐다) */
export const inQuietHours = (now: number) => !inJourneySendWindow(now);
/** 다음에 울려도 되는 시각 — 다음 아침 8시(한국 시간) */
export function nextQuietEnd(now: number): number {
  const KST = 9 * 60 * 60_000, DAY = 24 * 60 * 60_000;
  const todayStart = Math.floor((now + KST) / DAY) * DAY - KST;
  const open = todayStart + JOURNEY_SEND_HOUR_KST * 60 * 60_000;
  return now < open ? open : open + DAY;
}

const NOTICE_FIELDS = ["key", "title", "line", "detail", "siteName", "progress", "sound", "tone", "slot", "stamp", "link", "action", "owner", "hidden"];
/**
 * 4 · 5 와 문구 규칙을 한 번에 본다 — 어긴 것이 있으면 그 알림은 어떤 길로도 보내지 않는다(dispatch.ts · 각 길이 부른다).
 * 돌려주는 것은 어긴 규칙 이름(개발용). 빈 목록이면 통과.
 */
export function noticeViolations(notice: WorkNotice): string[] {
  const bad: string[] = [];
  const row = WORK_NOTICE_TEXT[notice.key];
  if (!row) return ["unknown_key"];
  if (notice.title !== (notice.hidden ? row.hiddenTitle : row.title) || notice.line !== (notice.hidden ? row.hiddenLine : row.line)) bad.push("text_outside_table");
  if (safeDeepLink(notice.link) !== notice.link) bad.push("outside_link");
  const action = notice.action as Record<string, unknown> | null | undefined;
  if (!action || action.label !== NOTICE_ACTION_LABEL || action.link !== notice.link || Object.keys(action).length !== 2) bad.push("action_not_open_only");
  // 단추 · 동작을 더 달 수 있는 칸이 생기면 여기서 걸린다
  if (Object.keys(notice).some((field) => !NOTICE_FIELDS.includes(field))) bad.push("extra_field");
  if (notice.hidden && (notice.detail !== null || notice.siteName !== null || notice.progress !== null)) bad.push("hidden_leak");
  if (notice.sound && !soundFor(notice.key)) bad.push("sound_on_quiet_news");
  if (notice.tone !== NOTICE_TONE[notice.key].tone) bad.push("tone_outside_table");
  if (!Number.isFinite(notice.stamp)) bad.push("stamp");
  return bad;
}
