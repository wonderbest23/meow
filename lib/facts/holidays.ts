import raw from "../../data/facts/kr-holidays.json";

/*
 * 다가오는 공휴일 — 공식 월력요항에서 확인한 날만(표 data/facts/kr-holidays.json 의 calendar). 휴무 안내 · 근무표 · 행사 글에 날짜를 기억으로 쓰지 않게 공통 기준(lib/talk/common-base.ts)이 놓아 준다.
 * 표가 끝난 뒤(calendarThrough)의 날은 말하지 않는다 — 빈 글. 규칙 시험: scripts/rule-common-base.test.ts
 */
type Holiday = { name: string; from: string; to: string; note?: string; /** 손님이 달리 부르는 이름 */ also?: string[] };
const TABLE = raw as unknown as { calendar: Holiday[]; calendarThrough: string; calendarSource: { name: string; checked: string } };
export const HOLIDAYS: readonly Holiday[] = TABLE.calendar;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const day = (iso: string) => { const [year, month, date] = iso.split("-").map(Number); return `${month}월 ${date}일(${WEEKDAYS[new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay()]})`; };
/** 오늘부터 가까운 순서로 몇 개 + 손님이 이름을 말한 날('추석 휴무 안내') */
const NEXT = 3;
export function holidayLine(today: string, said = ""): string {
  if (today > TABLE.calendarThrough) return "";
  const words = said.replace(/\s+/g, ""), named = (item: Holiday) => [item.name, ...(item.also ?? [])].some((name) => words.includes(name.replace(/\s+/g, "")));
  const rows = HOLIDAYS.filter((item) => item.to >= today).filter((item, index) => index < NEXT || named(item));
  return rows.length ? `다가오는 공휴일 — ${rows.map((item) => `${item.name} ${day(item.from)}${item.to === item.from ? "" : `~${day(item.to)}`}${item.note ? ` · ${item.note}` : ""}`).join(" / ")} (${TABLE.calendarSource.name} · 확인 ${TABLE.calendarSource.checked})` : "";
}
