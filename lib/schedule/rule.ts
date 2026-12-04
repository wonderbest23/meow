/*
 * 예약의 '하는 때' — schedules.rule(jsonb) 모양 그대로(저장소 밖 설계 13 의 6장 ⑦):
 *   {freq: daily|weekly|monthly|once, days:[1..7], monthday, at:'09:00', tz:'Asia/Seoul', until?}
 *   days      1 = 월요일 … 7 = 일요일(weekly 에 필요, once 에서는 '그 요일에 한 번')
 *   monthday  1~31(monthly 에 필요, once 에서는 '그 날에 한 번'). 그 달에 없는 날(31일 · 2월 30일)은 그 달 마지막 날
 *   at        24시간 'HH:MM'. 5분 예약 실행이 집으므로 실제 실행은 그 시각부터 5분 안
 *   until     'YYYY-MM-DD'(한국 날짜, 그날까지 포함). 없으면 계속
 * 한국 시간만 쓴다(서머타임 없음 — UTC+9 고정). 순수 모듈(시험 · 워커 · 화면 어디서나).
 * AI 는 이 모양으로 초안만 낸다 — 시각 계산 · 검사는 이 코드가 한다(AI 가 날짜를 셈하지 않는다).
 */
export type ScheduleFreq = "daily" | "weekly" | "monthly" | "once";
export type ScheduleRule = { freq: ScheduleFreq; days?: number[]; monthday?: number; at: string; tz: "Asia/Seoul"; until?: string };

export const SCHEDULE_TZ = "Asia/Seoul" as const;
const KST = 9 * 60 * 60_000;
const DAY = 24 * 60 * 60_000;
const FREQS: readonly ScheduleFreq[] = ["daily", "weekly", "monthly", "once"];
const AT = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const WEEKDAY_NAMES = ["", "월", "화", "수", "목", "금", "토", "일"] as const;

export type RuleCheck = { ok: true; rule: ScheduleRule } | { ok: false; why: string };

/** 밖에서 온 값(AI 도구 입력 · DB 줄) → 예약 규칙. 틀리면 까닭(AI 에게 돌려줄 짧은 영어 — 손님 화면에는 가지 않는다) */
export function parseRule(raw: unknown): RuleCheck {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "rule must be an object" };
  const input = raw as Record<string, unknown>;
  const freq = input.freq;
  if (typeof freq !== "string" || !(FREQS as readonly string[]).includes(freq)) return { ok: false, why: "freq must be daily, weekly, monthly or once" };
  const at = typeof input.at === "string" ? input.at.trim() : "";
  if (!AT.test(at)) return { ok: false, why: "at must be HH:MM in 24-hour Korean time" };
  if (input.tz !== undefined && input.tz !== SCHEDULE_TZ) return { ok: false, why: "tz must be Asia/Seoul" };
  const rule: ScheduleRule = { freq: freq as ScheduleFreq, at, tz: SCHEDULE_TZ };
  if (input.days !== undefined && input.days !== null) {
    if (!Array.isArray(input.days) || !input.days.length || input.days.length > 7 || !input.days.every((day) => Number.isInteger(day) && (day as number) >= 1 && (day as number) <= 7)) return { ok: false, why: "days must be numbers 1 (Monday) to 7 (Sunday)" };
    rule.days = [...new Set(input.days as number[])].sort((a, b) => a - b);
  }
  if (input.monthday !== undefined && input.monthday !== null) {
    if (!Number.isInteger(input.monthday) || (input.monthday as number) < 1 || (input.monthday as number) > 31) return { ok: false, why: "monthday must be 1 to 31" };
    rule.monthday = input.monthday as number;
  }
  if (rule.freq === "weekly" && !rule.days) return { ok: false, why: "weekly needs days" };
  if (rule.freq === "monthly" && !rule.monthday) return { ok: false, why: "monthly needs monthday" };
  if (rule.freq === "daily" && (rule.days || rule.monthday)) return { ok: false, why: "daily takes no days or monthday" };
  if (rule.freq === "weekly" && rule.monthday) return { ok: false, why: "weekly takes no monthday" };
  if (rule.freq === "monthly" && rule.days) return { ok: false, why: "monthly takes no days" };
  if (rule.freq === "once" && rule.days && rule.monthday) return { ok: false, why: "once takes days or monthday, not both" };
  if (rule.freq === "once" && rule.days && rule.days.length > 1) return { ok: false, why: "once takes one day" };
  if (input.until !== undefined && input.until !== null && input.until !== "") {
    if (typeof input.until !== "string" || !validDate(input.until)) return { ok: false, why: "until must be YYYY-MM-DD" };
    rule.until = input.until;
  }
  return { ok: true, rule };
}

function validDate(text: string): boolean {
  const match = DATE.exec(text);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** 한국 날짜(그 날 0시의 'UTC 로 본 숫자')에서 요일 · 연월일 */
const kstDayStart = (ms: number) => Math.floor((ms + KST) / DAY) * DAY;
const lastDayOf = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
function dayMatches(rule: ScheduleRule, dayStart: number): boolean {
  const date = new Date(dayStart);
  const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
  const wantDay = (monthday: number) => date.getUTCDate() === Math.min(monthday, lastDayOf(date.getUTCFullYear(), date.getUTCMonth()));
  if (rule.freq === "daily") return true;
  if (rule.freq === "weekly") return Boolean(rule.days?.includes(weekday));
  if (rule.freq === "monthly") return wantDay(rule.monthday ?? 0);
  // once — 요일이나 날을 주면 그날, 없으면 처음 오는 그 시각
  if (rule.days) return rule.days.includes(weekday);
  if (rule.monthday) return wantDay(rule.monthday);
  return true;
}

/**
 * 다음 실행 시각 — after 보다 뒤인 가장 이른 때(같은 시각은 넣지 않는다: 방금 실행한 때를 넣으면 다음 것이 나온다).
 * until 이 지났거나 400일 안에 없으면 null(더 실행하지 않는다). once 는 처음 한 번만 — 실행한 뒤에는 부르는 쪽이 null 로 둔다.
 */
export function nextRunAt(rule: ScheduleRule, after: Date): Date | null {
  const match = AT.exec(rule.at);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  const afterMs = after.getTime();
  const untilEnd = rule.until ? Date.parse(`${rule.until}T00:00:00Z`) + DAY : null;
  const start = kstDayStart(afterMs);
  for (let i = 0; i <= 400; i++) {
    const dayStart = start + i * DAY;
    if (untilEnd !== null && dayStart >= untilEnd) return null;
    if (!dayMatches(rule, dayStart)) continue;
    const at = dayStart + minutes * 60_000 - KST;
    if (at > afterMs) return new Date(at);
  }
  return null;
}

/** 한국 날짜 'YYYY-MM-DD' — 하루 상한을 세는 기준 */
export function koreaDay(at: Date | number): string {
  return new Date(kstDayStart(typeof at === "number" ? at : at.getTime())).toISOString().slice(0, 10);
}
/** 그 한국 날짜가 시작한 순간(UTC) */
export const koreaDayStart = (at: Date | number) => new Date(kstDayStart(typeof at === "number" ? at : at.getTime()) - KST);

function clock(at: string): string {
  const [h, m] = at.split(":").map(Number);
  const half = h < 12 ? "오전" : "오후";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${half} ${hour}시${m ? ` ${m}분` : ""}`;
}

/** 하는 때 한 줄(손님 말) — '매주 월 · 수 오전 9시' · '매달 20일 오후 3시' · '한 번 · 12월 20일(금) 오후 3시' */
export function ruleLine(rule: ScheduleRule, next: Date | null = null): string {
  const time = clock(rule.at);
  const until = rule.until ? ` · ${Number(rule.until.slice(5, 7))}월 ${Number(rule.until.slice(8, 10))}일까지` : "";
  if (rule.freq === "daily") return `매일 ${time}${until}`;
  if (rule.freq === "weekly") return `매주 ${(rule.days ?? []).map((day) => WEEKDAY_NAMES[day]).join(" · ")} ${time}${until}`;
  if (rule.freq === "monthly") return `매달 ${rule.monthday}일 ${time}${until}`;
  if (next) {
    const day = new Date(next.getTime() + KST);
    const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
    return `한 번 · ${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일(${WEEKDAY_NAMES[weekday]}) ${time}`;
  }
  return `한 번 · ${time}`;
}
