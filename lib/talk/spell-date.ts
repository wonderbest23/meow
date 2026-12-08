import { koreaToday } from "../agent/vault";

/*
 * 날짜 풀어 말하기 — 손님이 한 상대 날짜('내일' · '다음 주 화요일')를 달력 날짜로 바꿔 되말한다(2026-12-06 행동 실측 규칙 10:
 * 연결 카드 바로 뒤 말에서 '다음 주 화요일'을 '12월 8일(화)'로 풀어 굵게).
 *   기준     한국 시간 오늘(lib/agent/vault.ts koreaToday) — 서버(UTC)에서 불러도 같은 날
 *   주       월요일에 시작한다(일요일의 '다음 주 화요일' = 이틀 뒤 화요일 — 실측과 같다)
 *   푸는 말  오늘 · 내일 · 모레 · 글피 · 이번 주 / 다음 주 / 다다음 주 + 요일. 요일만 말한 것 · '3월에'처럼 날이 없는 말 · 이미 달력 날짜인 말은 그대로
 *   낱말 끝   오늘 · 내일 · 모레 · 글피는 낱말이 거기서 끝나거나(뒤가 한글이 아님), 조사(까지 · 부터 · 에는 · 에 · 은 · 는 · 도 · 만 · 이 · 가 · 의 · 쯤 · 중 —
 *            그 뒤가 한글이 아님)나 때 말(밤 · 저녁 · 아침 · 낮 · 오전 · 오후 · 새벽)이 붙을 때만 날짜다. 그 밖에 한글이 이어지면 이름('오늘의집' · '오늘창업' ·
 *            '내일배움카드' · '오늘회')이라 그대로 둔다 — 이름 하나하나 빼지 않는다(2026-12-08 운영 '오늘의집' → '12월 8일(화)의집', 규칙 시험 scripts/rule-relative-date-word.test.ts)
 *   굵게     처음 푼 날짜(바로 뒤 시각 '오후 3시' · '3시 반'까지)를 ** 로 한 번만 감싼다 — 화면은 처음 한 곳만 굵게 그린다(lib/talk/reply-style.ts boldOnce)
 * 규칙 시험: scripts/talk-connect-card.test.ts
 */
const WEEKDAYS = "일월화수목금토";
const DAY_OFFSET: Record<string, number> = { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 };
const WEEK_OFFSET: Record<string, number> = { 이번: 0, 다음: 1, 다다음: 2 };
/** 날짜 낱말 바로 뒤 — 낱말 끝(한글 아님) · 조사(+ 그 뒤 한글 아님) · 때 말. 이것이 아니면 이름의 일부다 */
const WORD_END = "(?=[^가-힣]|$|(?:까지|부터|에는|에|은|는|도|만|이|가|의|쯤|중)(?:[^가-힣]|$)|밤|저녁|아침|낮|오전|오후|새벽)";
const RELATIVE = new RegExp(`(?<![가-힣])(?:(다다음|다음|이번)\\s*주\\s*([일월화수목금토])요일|(오늘|내일|모레|글피)${WORD_END})`, "g");
const TIME_AFTER = /^\s*(?:(?:오전|오후|아침|낮|저녁|밤|새벽)\s*)?\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?/;

/** 'YYYY-MM-DD' + 며칠 → 'M월 D일(요일)' */
function spelled(today: string, add: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day + add));
  return `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일(${WEEKDAYS[at.getUTCDay()]})`;
}
/** 오늘부터 그 주(월요일 시작) 그 요일까지 며칠 */
function weekOffset(today: string, weeks: number, weekday: string): number {
  const [year, month, day] = today.split("-").map(Number);
  const now = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const fromMonday = (d: number) => (d + 6) % 7;
  return weeks * 7 + fromMonday(WEEKDAYS.indexOf(weekday)) - fromMonday(now);
}

export type SpelledDates = { text: string; dates: string[] };
/** 상대 날짜를 달력 날짜로 — bold 면 처음 푼 날짜(+ 바로 뒤 시각)를 ** 로 한 번 감싼다 */
export function spellDates(text: string, now: Date, options: { bold?: boolean } = {}): SpelledDates {
  const today = koreaToday(now), dates: string[] = [];
  const out = text.replace(RELATIVE, (_whole, week: string | undefined, weekday: string | undefined, near: string | undefined) => {
    const date = near !== undefined ? spelled(today, DAY_OFFSET[near]) : spelled(today, weekOffset(today, WEEK_OFFSET[week!], weekday!));
    dates.push(date);
    return date;
  });
  if (!options.bold || !dates.length || out.includes("**")) return { text: out, dates };
  const at = out.indexOf(dates[0]);
  const time = TIME_AFTER.exec(out.slice(at + dates[0].length))?.[0] ?? "";
  const end = at + dates[0].length + time.length;
  return { text: `${out.slice(0, at)}**${out.slice(at, end).trim()}**${out.slice(end)}`, dates };
}
