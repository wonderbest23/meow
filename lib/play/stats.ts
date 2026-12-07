import { koreaToday } from "../agent/vault";

/*
 * 놀이 요소 · 통화 통계 — 참고 앱 usage/status(저장소 밖 명세 00a 8장 L111): energy_pct · 젤리(jelly — 출석 · 통화 시간 보상) · 레벨 · XP,
 * 그리고 캐릭터 영상 통화 통계("영상 끊김 %.0f초 (계속 진행)" — 00a 4장 L059).
 * 예전에 [안 만들기로 함] · [해당 없음]이었던 두 행을 2026-12-05 사장님 규칙대로 서버 셈 · API 로 만들어 둔다(화면에 보이는 것은 없음).
 *
 *   스위치 PLAY_STATS_ENABLED=1(기본 꺼짐) + 운영자. 꺼져 있으면 셈하지 않고 API 는 404.
 *   셈은 서버가 한다(화면이 보낸 숫자를 그대로 믿지 않는다 — 통화 초는 상한으로 자른다)
 *     energy_pct   오늘 남은 대화 비율 = 100 × (1 − 오늘 말 수 / 하루 한도), 0~100
 *     XP           대화 한 차례 +10 · 출석 +20
 *     젤리         하루 첫 출석 +1 · 통화 5분마다 +1(하루 최대 6)
 *     레벨         XP 로 — 레벨 n 이 되려면 100 × (n−1)² XP
 *     통화 통계    통화 횟수 · 통화 초 · 영상 끊김 초(합)
 *   대입(값이 앱 코드에 없음): XP · 젤리 수치와 레벨 곡선(위 표). 한국 날짜는 금고 개업일과 같은 koreaToday.
 * 규칙 시험: scripts/play-stats.test.ts
 */
export const PLAY_SWITCH = "PLAY_STATS_ENABLED";
export function playStatsEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[PLAY_SWITCH] === "1";
}

export const PLAY_RULES = { turnXp: 10, attendanceXp: 20, attendanceJelly: 1, callJellyEveryS: 300, callJellyPerDay: 6, callMaxS: 3 * 3600, levelBase: 100 } as const;

export type PlayStats = {
  ownerHash: string; xp: number; jelly: number;
  day: string; turnsToday: number; attendedDay: string | null; callJellyToday: number;
  calls: number; callSeconds: number; stallSeconds: number; updatedAt: string;
};
export const emptyStats = (ownerHash: string, now: Date): PlayStats => ({ ownerHash, xp: 0, jelly: 0, day: koreaToday(now), turnsToday: 0, attendedDay: null, callJellyToday: 0, calls: 0, callSeconds: 0, stallSeconds: 0, updatedAt: now.toISOString() });

/** 날이 바뀌었으면 오늘 칸을 비운다 */
export function rollDay(stats: PlayStats, now: Date): PlayStats {
  const today = koreaToday(now);
  return stats.day === today ? stats : { ...stats, day: today, turnsToday: 0, callJellyToday: 0 };
}
export const levelOf = (xp: number): number => Math.floor(Math.sqrt(Math.max(0, xp) / PLAY_RULES.levelBase)) + 1;
export const xpForLevel = (level: number): number => PLAY_RULES.levelBase * (level - 1) ** 2;

/** 대화 한 차례 */
export const addTurn = (stats: PlayStats, now: Date): PlayStats => { const day = rollDay(stats, now); return { ...day, xp: day.xp + PLAY_RULES.turnXp, turnsToday: day.turnsToday + 1, updatedAt: now.toISOString() }; };
/** 출석 — 하루 한 번만 보상 */
export function attend(stats: PlayStats, now: Date): { stats: PlayStats; rewarded: boolean } {
  const day = rollDay(stats, now);
  if (day.attendedDay === day.day) return { stats: day, rewarded: false };
  return { stats: { ...day, attendedDay: day.day, xp: day.xp + PLAY_RULES.attendanceXp, jelly: day.jelly + PLAY_RULES.attendanceJelly, updatedAt: now.toISOString() }, rewarded: true };
}
/** 통화가 끝났다 — 초는 0~상한으로 자르고, 끊김은 통화 초를 넘지 못한다. 5분마다 젤리 하나(하루 상한) */
export function addCall(stats: PlayStats, input: { seconds: unknown; stallSeconds: unknown }, now: Date): PlayStats {
  const clamp = (value: unknown, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0;
  const seconds = clamp(input.seconds, PLAY_RULES.callMaxS), stall = clamp(input.stallSeconds, seconds);
  const day = rollDay(stats, now);
  const earned = Math.min(Math.floor(seconds / PLAY_RULES.callJellyEveryS), PLAY_RULES.callJellyPerDay - day.callJellyToday);
  return { ...day, calls: day.calls + (seconds > 0 ? 1 : 0), callSeconds: day.callSeconds + seconds, stallSeconds: day.stallSeconds + stall, jelly: day.jelly + Math.max(0, earned), callJellyToday: day.callJellyToday + Math.max(0, earned), updatedAt: now.toISOString() };
}

/** 참고 앱 usage/status 모양 — 화면에 보낼 것만(계정 해시 없음) */
export function playStatus(stats: PlayStats, input: { dailyLimit: number; now: Date }) {
  const day = rollDay(stats, input.now);
  const level = levelOf(day.xp);
  const limit = Math.max(1, input.dailyLimit);
  return {
    energy_pct: Math.max(0, Math.min(100, Math.round(100 * (1 - day.turnsToday / limit)))),
    jelly: day.jelly, level, xp: day.xp, next_level_xp: xpForLevel(level + 1), attended_today: day.attendedDay === day.day,
    call: { count: day.calls, seconds: day.callSeconds, stall_seconds: day.stallSeconds },
  };
}
/** 통화 통계 한 줄 — 참고 앱 디버그 문자열과 같은 꼴("영상 끊김 N초 (계속 진행)") */
export const stallLine = (stallSeconds: number): string => `영상 끊김 ${Math.round(Math.max(0, stallSeconds))}초 (계속 진행)`;

/* ── 저장 ── */
export interface PlayStore {
  get(ownerHash: string): Promise<PlayStats | null>;
  save(stats: PlayStats): Promise<void>;
  removeOwner(ownerHash: string): Promise<number>;
}
export class MemoryPlayStore implements PlayStore {
  rows = new Map<string, PlayStats>();
  async get(ownerHash: string) { const row = this.rows.get(ownerHash); return row ? { ...row } : null; }
  async save(stats: PlayStats) { this.rows.set(stats.ownerHash, { ...stats }); }
  async removeOwner(ownerHash: string) { return this.rows.delete(ownerHash) ? 1 : 0; }
}
/** 읽고 → 바꾸고 → 적는다(한 계정의 셈은 드물어 마지막 쓰기가 이긴다 — 대화 차례는 같은 계정에서 동시에 하나) */
export async function updateStats(store: PlayStore, ownerHash: string, now: Date, change: (stats: PlayStats) => PlayStats): Promise<PlayStats> {
  const next = change((await store.get(ownerHash)) ?? emptyStats(ownerHash, now));
  await store.save(next);
  return next;
}
