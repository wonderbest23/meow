import type { Cadence, CadenceKind } from "./types";

/*
 * 주기 · 다음 날 — 코드가 센다(AI 가 정하지 않는다). 날은 한국 날짜(KST)로 센다.
 *   ① 같은 날 여러 번은 한 번으로(한 날에 파일 다섯 개 = 한 번 한 일)
 *   ② 이웃한 날 사이 간격의 가운데 값으로 띠를 고른다(매일 · 매주 · 2주 · 매달 · 석 달 · 해마다). 간격이 들쭉날쭉하면 '가끔'(대략 n일마다)
 *   ③ 매주 · 2주는 요일이, 매달 · 석 달은 날짜가 한쪽으로 몰렸을 때만 적는다
 *   ④ 다음 날 = 마지막 날 + 주기를 오늘 이후가 될 때까지 민다. '가끔'은 다음 날을 적지 않는다(모르는 날을 지어내지 않는다)
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

/** 한국 날짜 번호(1970-01-01 KST = 0) */
export const kstDayNumber = (iso: string | Date) => Math.floor(((typeof iso === "string" ? Date.parse(iso) : iso.getTime()) + KST_MS) / DAY_MS);
export const dayString = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const kstDay = (iso: string | Date) => dayString(kstDayNumber(iso));
const weekdayOf = (day: number) => new Date(day * DAY_MS).getUTCDay();
const dateOf = (day: number) => new Date(day * DAY_MS).getUTCDate();

const BANDS: ReadonlyArray<{ kind: Exclude<CadenceKind, "irregular">; min: number; max: number; every: number }> = [
  { kind: "daily", min: 0.5, max: 1.6, every: 1 },
  { kind: "weekly", min: 5, max: 9, every: 7 },
  { kind: "biweekly", min: 12, max: 17, every: 14 },
  { kind: "monthly", min: 25, max: 36, every: 30 },
  { kind: "quarterly", min: 80, max: 100, every: 91 },
  { kind: "yearly", min: 330, max: 400, every: 365 },
];
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** 날들(ISO) → 고유한 한국 날짜 번호(오름차순) */
export function uniqueDays(isoList: ReadonlyArray<string>): number[] {
  return [...new Set(isoList.filter((iso) => Number.isFinite(Date.parse(iso))).map(kstDayNumber))].sort((a, b) => a - b);
}

export function cadenceOf(days: ReadonlyArray<number>): Cadence {
  const irregular = (everyDays: number | null): Cadence => ({ kind: "irregular", everyDays, weekday: null, dayOfMonth: null });
  if (days.length < 2) return irregular(null);
  const gaps = days.slice(1).map((day, index) => day - days[index]);
  const middle = median(gaps);
  // 간격 하나만으로는 띠를 정하지 않는다 — 다만 한 달 넘는 간격은 90일 창에 둘 · 셋뿐이라 하나라도 받는다
  if (gaps.length < 2 && middle < 25) return irregular(Math.round(middle));
  const steady = gaps.filter((gap) => gap >= middle * 0.6 && gap <= middle * 1.4).length / gaps.length;
  const band = BANDS.find((item) => middle >= item.min && middle <= item.max);
  if (!band || steady < 0.6) return irregular(Math.max(1, Math.round(middle)));
  let weekday: number | null = null, dayOfMonth: number | null = null;
  if (band.kind === "weekly" || band.kind === "biweekly") {
    const counts = new Map<number, number>();
    for (const day of days) counts.set(weekdayOf(day), (counts.get(weekdayOf(day)) ?? 0) + 1);
    const [top, count] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    if (count / days.length >= 0.6) weekday = top;
  }
  if (band.kind === "monthly" || band.kind === "quarterly") {
    const dates = days.map(dateOf), middleDate = Math.round(median(dates));
    if (dates.filter((date) => Math.abs(date - middleDate) <= 3).length / dates.length >= 0.6) dayOfMonth = middleDate;
  }
  return { kind: band.kind, everyDays: band.every, weekday, dayOfMonth };
}

/** 다음에 할 날(한국 날짜 번호) — 오늘 이후. '가끔'이면 null */
export function nextDay(cadence: Cadence, lastDay: number, today: number): number | null {
  if (cadence.kind === "irregular" || !cadence.everyDays) return null;
  if ((cadence.kind === "monthly" || cadence.kind === "quarterly") && cadence.dayOfMonth) {
    const months = cadence.kind === "monthly" ? 1 : 3;
    const last = new Date(lastDay * DAY_MS);
    for (let step = 1; step <= 40; step++) {
      const year = last.getUTCFullYear(), month = last.getUTCMonth() + step * months;
      const lastOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const candidate = Math.floor(Date.UTC(year, month, Math.min(cadence.dayOfMonth, lastOfMonth)) / DAY_MS);
      if (candidate >= today) return candidate;
    }
    return null;
  }
  let next = lastDay + cadence.everyDays;
  if (cadence.weekday !== null) { while (weekdayOf(next) !== cadence.weekday) next++; }
  while (next < today) next += cadence.everyDays;
  if (cadence.weekday !== null) { while (weekdayOf(next) !== cadence.weekday) next++; }
  return next;
}

/** 날들(ISO)에서 주기 · 마지막 날 · 다음 날을 한 번에 */
export function cadenceFromDates(isoList: ReadonlyArray<string>, now: Date): { cadence: Cadence; days: number[]; lastOn: string; nextOn: string | null } | null {
  const days = uniqueDays(isoList);
  if (!days.length) return null;
  const cadence = cadenceOf(days), last = days[days.length - 1];
  const next = nextDay(cadence, last, kstDayNumber(now));
  return { cadence, days, lastOn: dayString(last), nextOn: next === null ? null : dayString(next) };
}
