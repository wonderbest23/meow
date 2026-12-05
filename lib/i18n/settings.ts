import { hasMessage, t } from "./index";
import { LOCALE_TAGS, type Locale } from "./locales";
import type { MenuGroup, MenuNote, MenuRow } from "../prefs/settings-menu";
import { usageSummary, type UsageSummary } from "../prefs/usage-period";
import type { TalkUsage } from "../prefs/usage";

/*
 * 내 설정 화면의 번역 — 메뉴 표(lib/prefs/settings-menu.ts)는 그대로 두고, 그릴 때 줄 id 로 열쇠(my.row.<id>)를 찾아 이름만 바꾼다.
 *   한국어면 표를 그대로 돌려준다(같은 객체 — 스위치가 꺼진 화면은 지금과 글자까지 같다).
 *   열쇠가 없는 줄(새로 더한 줄)은 원래 이름 그대로 — 빈칸이 되지 않는다. 규칙 시험이 표의 줄마다 열쇠가 있는지 본다.
 * 오늘 사용량 두 줄: 한국어는 usageSummary 그대로, 다른 언어는 같은 계산(퍼센트 · 남음)에 문구만 표에서. 기간은 지금 '하루'만 있다 — 다른 기간이 생기면 한국어 문구를 쓴다.
 */
const rowKey = (id: string) => `my.row.${id}`;

export function localRow<T extends MenuRow>(row: T, locale: Locale): T {
  if (locale === "ko") return row;
  const key = rowKey(row.id), nowKey = `${key}.now`;
  const label = hasMessage(key) ? t(locale, key) : row.label;
  return "soon" in row ? { ...row, label, now: hasMessage(nowKey) ? t(locale, nowKey) : row.now } : { ...row, label };
}

export const localRows = (rows: ReadonlyArray<MenuRow>, locale: Locale): ReadonlyArray<MenuRow> => (locale === "ko" ? rows : rows.map((row) => localRow(row, locale)));

function localNote(note: MenuNote, locale: Locale): MenuNote {
  const title = `my.note.${note.id}.title`, line = `my.note.${note.id}.line`;
  return { ...note, title: hasMessage(title) ? t(locale, title) : note.title, line: hasMessage(line) ? t(locale, line) : note.line };
}

export function localGroup(group: MenuGroup, locale: Locale): MenuGroup {
  if (locale === "ko") return group;
  const title = `my.group.${group.id}`;
  return { ...group, title: hasMessage(title) ? t(locale, title) : group.title, note: group.note && localNote(group.note, locale), rows: localRows(group.rows, locale) };
}

/** 다시 차는 때 — 한국 시간 기준 시각을 그 언어 모양으로(같은 날이면 시각만 · 다음 날이면 '내일' · 그 뒤는 날짜와 시각) */
function whenIn(locale: Locale, resetAt: Date, now: Date): string {
  const day = (at: Date) => Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(at));
  const days = Math.round((day(resetAt) - day(now)) / 86_400_000);
  const time = new Intl.DateTimeFormat(LOCALE_TAGS[locale], { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" }).format(resetAt);
  if (days <= 0) return time;
  if (days === 1) return t(locale, "usage.tomorrow", { time });
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], { timeZone: "Asia/Seoul", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(resetAt);
}

/** 오늘 사용량 카드의 두 줄 + 막대 — 한국어는 usageSummary 와 같은 값 */
export function usageSummaryIn(locale: Locale, usage: TalkUsage, now: Date): UsageSummary {
  const base = usageSummary(usage, now);
  if (locale === "ko" || (usage.period ?? "day") !== "day") return base;
  if (usage.limit <= 0) return { ...base, headline: t(locale, "usage.zero.headline"), detail: t(locale, "usage.zero.detail") };
  if (usage.used === null || base.percent === null) return { ...base, headline: t(locale, "usage.unknown.headline", { limit: usage.limit }), detail: t(locale, "usage.unknown.detail") };
  const used = usage.limit - (base.remaining ?? 0);
  const refill = usage.resetAt && Number.isFinite(usage.resetAt.getTime()) && usage.resetAt.getTime() > now.getTime() ? whenIn(locale, usage.resetAt, now) : null;
  const detail = base.exhausted
    ? (refill ? t(locale, "usage.exhausted.at", { when: refill }) : t(locale, "usage.exhausted.next"))
    : `${t(locale, "usage.detail", { used, limit: usage.limit })}${refill ? t(locale, "usage.refill", { when: refill }) : ""}`;
  return { ...base, headline: t(locale, "my.usage.percent", { n: base.percent }), detail };
}
