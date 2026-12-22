import raw from "../../data/facts/tax-basics.json";
import holidaysRaw from "../../data/facts/kr-holidays.json";
import { SOURCE_SENTENCE_RULE } from "../talk/customer-words";

/*
 * 확인된 세금 · 신고 사실 표 — 정본은 data/facts/tax-basics.json 한 곳('지침 = 자료 표'). 지침에 숫자를 글로 넣지 않는다.
 * 2026-12-09 손님 대화 점검 3차 20 · 21: 웹 검색이 없는 차례에 간이과세자 세금계산서 답이 핵심 숫자(4,800만 원)를 빼고 조문을 잘못 댔고(제32조 나목),
 *   종합소득세 신고 기간은 맞았지만 성실신고 6월 30일을 빼고 '제 기억에 따른 것'이라고 두 번 흐렸다.
 *   손님 말이 표의 줄과 맞으면 그 줄(답 · 출처 · 확인 날짜)을 상태 덩어리에 싣는다 — AI 는 그 숫자 그대로 답하고 출처 이름을 댄다.
 *   맞추는 법: 줄의 match 는 낱말 묶음 여러 개 — 한 묶음의 낱말이 모두 손님 말에 있으면 맞다(띄어쓰기 무시). 한 말에 줄 셋까지
 *   줄은 사람이 공식 페이지(국세청 · 국가법령정보센터 · 정부24 · 위택스)를 직접 읽고 적는다. 조문 번호는 law 칸에 읽은 것만 — 답 글에는 넣지 않는다
 * 규칙 시험: scripts/rule-tax-facts.test.ts
 */
export type FactSource = { name: string; url: string };
/** 해마다 돌아오는 마감 — 답 글의 {next} 자리를 코드가 오늘 날짜로 채운다(지난 예시 날짜를 답에 박아 두지 않는다 · 2026-12-09 점검 4차 21) */
/** brief: 아침 챙김(lib/brief/items.ts)에 싣는 마감에만 — 그 줄 앞에 붙는 조건 말(누구에게 해당하는지). 없으면 혼자서는 줄이 되지 않고(일부에게만 해당하는 마감), 같은 표 줄의 칸 있는 마감 뒤에 예외 문장으로 붙는다 */
export type FactDeadline = { label: string; month: number; day: number; brief?: string };
/** 그 신고가 돌아오는 주기 — 알림 일정 제안 문장은 코드가 이 칸으로 만든다(2026-12-10 점검 7차 21: 해마다 한 번인 종합소득세에 '매달 신고 준비'). 되풀이하는 신고가 아니면 null */
export type FactRepeats = { every: "해마다" | "반기마다" | "분기마다" | "매달"; duty: string; note?: string };
export type FactRow = { id: string; question: string; match: string[][]; answer: string; law?: string; sources: FactSource[]; checked: string; deadlines?: FactDeadline[]; repeats: FactRepeats | null };
export const TAX_FACTS: readonly FactRow[] = (raw as { rows: FactRow[] }).rows;
/** 공식 출처로 받는 곳 — 이 밖의 주소는 출처가 아니다 */
export const OFFICIAL_FACT_HOSTS: readonly string[] = ["www.nts.go.kr", "www.law.go.kr", "www.gov.kr", "www.wetax.go.kr", "www.hometax.go.kr"];
export const FACTS_PER_TURN = 3;

const norm = (value: string) => value.toLowerCase().replace(/\s+/g, "");

/** 손님 말과 맞는 줄 — 표 순서대로, FACTS_PER_TURN 까지 */
export function matchFacts(text: unknown): FactRow[] {
  const said = typeof text === "string" ? norm(text.slice(0, 600)) : "";
  if (!said) return [];
  return TAX_FACTS.filter((row) => row.match.some((words) => words.length > 0 && words.every((word) => said.includes(norm(word))))).slice(0, FACTS_PER_TURN);
}

export const FACTS_HEAD = "[세금 사실 — 공식 안내 페이지를 직접 읽고 적은 줄. 손님 말과 맞는 줄만 실었다. 손님에게 근거를 말할 때는 이 자료를 부르는 내부 이름(무슨 표 · 무슨 사실 같은 말)을 쓰지 말고 출처 이름으로 말한다 — 예: '국세청 안내 기준이에요']";
export const FACTS_RULE = "When a row below answers the founder's question, answer with that row's numbers and dates exactly, then name its source in a few words (for example \"국세청 안내 기준이에요\"). Do not hedge it as your memory (no \"제 기억에\", no \"확인한 값은 아니에요\") and do not add numbers, dates or law article numbers that are not in the row. Cite a law article only when the row's 조문 field gives it." + " " + SOURCE_SENTENCE_RULE + " If you offer a reminder schedule, use the row's 알림 제안 sentence exactly as written, and never state a different frequency (매달, 분기마다 …) than that sentence; when it says 알림 제안: 없음, do not offer a recurring reminder." + " These rows are checked facts, not a request to start any job.";

/** 알림 일정 제안 한 문장 — 주기는 표의 repeats 에서(AI 가 짓지 않는다). 규칙 시험: scripts/rule-tax-fact-repeats.test.ts */
export function reminderOffer(row: FactRow): string {
  if (!row.repeats) return "";
  const { every, duty, note } = row.repeats;
  return `원하시면 ${duty} 마감 전에 챙겨 드리도록 ${every}${note ? `(${note})` : ""} 알림 일정을 만들어 드릴까요?`;
}

/* ───────── 다음 마감 — 오늘 날짜(한국 시간)로 코드가 센다 ───────── */
type Holidays = { fixed: readonly string[]; dated: readonly string[] };
const HOLIDAYS = holidaysRaw as Holidays;
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
const ymd = (date: Date) => date.toISOString().slice(0, 10);
/** 쉬는 날(토 · 일 · 표의 공휴일 · 노동절)인가 — date 는 그날 0시 UTC 로 둔 한국 날짜 */
export function isClosedDay(date: Date, holidays: Holidays = HOLIDAYS): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6 || holidays.fixed.includes(ymd(date).slice(5)) || holidays.dated.includes(ymd(date));
}
/** 마감이 쉬는 날이면 그다음 날 — 그날도 쉬는 날이면 또 다음 날(국세기본법 제5조를 거듭 적용) */
export function rollDeadline(date: Date, holidays: Holidays = HOLIDAYS): Date {
  const out = new Date(date);
  for (let i = 0; i < 14 && isClosedDay(out, holidays); i++) out.setUTCDate(out.getUTCDate() + 1);
  return out;
}
/** 오늘(한국 시간)부터 가장 가까운 마감 — 그해 마감(미룬 날)이 지났으면 다음 해. 귀속 연도는 마감 연도 - 1 */
export function nextDeadline(deadline: FactDeadline, now: Date, holidays: Holidays = HOLIDAYS): { date: Date; year: number; label: string } {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const today = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  let date = rollDeadline(new Date(Date.UTC(kst.getUTCFullYear(), deadline.month - 1, deadline.day)), holidays);
  if (date.getTime() < today) date = rollDeadline(new Date(Date.UTC(kst.getUTCFullYear() + 1, deadline.month - 1, deadline.day)), holidays);
  return { date, year: date.getUTCFullYear(), label: deadline.label };
}
export const deadlineText = (date: Date) => `${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${WEEKDAY[date.getUTCDay()]})`;
/** 답 글의 {next} 자리 — '오늘 기준 다음 마감은 2026년 귀속분 종합소득세 신고 · 납부 마감 2027년 5월 31일(월)이고, 성실신고확인 대상은 2027년 6월 30일(수)이에요.' */
export function fillDeadlines(row: FactRow, now: Date, holidays: Holidays = HOLIDAYS): string {
  if (!row.deadlines?.length || !row.answer.includes("{next}")) return row.answer.replace("{next}", "").trim();
  const [first, ...rest] = row.deadlines.map((item) => nextDeadline(item, now, holidays));
  const more = rest.map((item) => `${item.label}은 ${deadlineText(item.date)}`).join(", ");
  return row.answer.replace("{next}", `오늘 기준 다음 마감은 ${first.year - 1}년 귀속분 ${first.label} ${deadlineText(first.date)}${more ? `이고, ${more}` : ""}이에요.`);
}

/** 상태 덩어리에 싣는 칸 — 맞는 줄이 없으면 빈 글(아무것도 붙지 않는다). now: 다음 마감을 세는 오늘(기본 지금) */
export function factsState(text: unknown, now: Date = new Date()): string {
  const rows = matchFacts(text);
  if (!rows.length) return "";
  return [FACTS_HEAD, FACTS_RULE, ...rows.map((row) => `- 질문: ${row.question} / 답: ${fillDeadlines(row, now)}${row.law ? ` / 조문: ${row.law}` : ""} / 출처: ${row.sources.map((source) => source.name).join(" · ")} / 확인: ${row.checked} / 알림 제안: ${reminderOffer(row) || "없음"}`)].join("\n");
}
