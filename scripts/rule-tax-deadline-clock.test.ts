import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 확인된 사실 표의 해마다 돌아오는 마감은 코드가 오늘 날짜로 '다음 마감'을 센다 — 지난 예시 날짜를 답에 박아 두지 않는다.
 * 2026-12-09 손님 대화 점검 4차 21: 2026-12-09 에 '2025년 귀속분은 2026년 6월 1일까지'(이미 지난 날)를 답했고, 미루는 날로 '토요일이나 공휴일'만 말했다(일요일 빠짐).
 * 국세기본법 제5조 제1항: 토요일 · 일요일, 공휴일 · 대체공휴일, 노동절이면 그 다음날(2026-12-09 국가법령정보센터에서 읽음 — data/facts/kr-holidays.json).
 * 칸(실제 AI 0 · 고정 시계):
 *   1) 표의 답 글에 지난 해 숫자 예시가 없다 — 날짜가 든 마감 줄은 deadlines + {next} 자리로
 *   2) 고정 시계 — 2026-12-09 → 2027-05-31(월) · 2027-06-30(수), 일요일 마감(2026-05-31)은 6월 1일(월)로, 토요일 마감(2025-05-31)은 6월 2일(월)로
 *   3) 쉬는 날이 이어지면 거듭 미룬다(표의 공휴일 · 노동절 포함) · 미룬 마감 날 당일에는 아직 그 마감
 *   4) 상태 덩어리 — 오늘 기준 다음 마감 · 귀속 연도가 실리고 '{next}' 글자가 남지 않는다 · 일요일을 말한다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const kst = (date: string) => new Date(`${date}T10:00:00+09:00`);

async function main() {
  const facts = await import("../lib/facts/tax-basics") as typeof import("../lib/facts/tax-basics") & Record<string, unknown>;
  type Deadline = { label: string; month: number; day: number };
  const nextDeadline = facts.nextDeadline as ((d: Deadline, now: Date, holidays?: { fixed: string[]; dated: string[] }) => { date: Date; year: number }) | undefined;
  const deadlineText = facts.deadlineText as ((date: Date) => string) | undefined;
  const income = facts.TAX_FACTS.find((row) => row.id === "income-tax-period")!;

  await rule("1) 답 글에 지난 해 예시 날짜가 없다 — 마감은 deadlines + {next}", () => {
    for (const row of facts.TAX_FACTS) assert.doesNotMatch(row.answer, /20\d\d년\s*(?:귀속|\d+월)/, `${row.id} 답에 박힌 연도 날짜: ${row.answer}`);
    const deadlines = (income as { deadlines?: Deadline[] }).deadlines;
    assert.ok(deadlines && deadlines.length >= 2, "종합소득세 줄의 마감(5월 31일 · 성실신고 6월 30일)");
    assert.ok(income.answer.includes("{next}"), "다음 마감 자리");
    const holidays = JSON.parse(readFileSync(new URL("../data/facts/kr-holidays.json", import.meta.url), "utf8")) as { fixed: string[]; source: { url: string }; checked: string };
    assert.ok(holidays.fixed.includes("05-01") && holidays.fixed.includes("06-06"), "노동절 · 현충일");
    assert.match(holidays.source.url, /^https:\/\/www\.law\.go\.kr\//);
  });

  await rule("2) 고정 시계 — 다음 마감 · 일요일 · 토요일 미룸", () => {
    assert.equal(typeof nextDeadline, "function", "nextDeadline");
    const may: Deadline = { label: "마감", month: 5, day: 31 }, june: Deadline = { label: "성실", month: 6, day: 30 };
    const day = (d: Date) => d.toISOString().slice(0, 10);
    assert.equal(day(nextDeadline!(may, kst("2026-12-09")).date), "2027-05-31");
    assert.equal(deadlineText!(nextDeadline!(may, kst("2026-12-09")).date), "2027년 5월 31일(월)");
    assert.equal(day(nextDeadline!(june, kst("2026-12-09")).date), "2027-06-30");
    assert.equal(day(nextDeadline!(may, kst("2026-01-10")).date), "2026-06-01", "2026-05-31 은 일요일 → 6월 1일(월)");
    assert.equal(day(nextDeadline!(may, kst("2025-03-01")).date), "2025-06-02", "2025-05-31 은 토요일 → 6월 2일(월)");
    assert.equal(nextDeadline!(may, kst("2026-12-09")).year, 2027);
  });

  await rule("3) 쉬는 날이 이어지면 거듭 미룸 · 미룬 마감 당일에는 아직 그 마감", () => {
    const day = (d: Date) => d.toISOString().slice(0, 10);
    // 2025-06-30(월)이 공휴일이고 7-01 도 쉬는 날이라면 7-02 — 표 대신 시험 표를 넘긴다
    assert.equal(day(nextDeadline!({ label: "x", month: 6, day: 30 }, kst("2025-03-01"), { fixed: ["06-30", "07-01"], dated: [] }).date), "2025-07-02");
    assert.equal(day(nextDeadline!({ label: "x", month: 4, day: 30 }, kst("2027-03-01")).date), "2027-04-30", "평일 마감은 그대로");
    assert.equal(day(nextDeadline!({ label: "x", month: 4, day: 30 }, kst("2028-03-01")).date), "2028-05-02", "2028-04-30 일요일 → 5-01 노동절 → 5-02");
    assert.equal(day(nextDeadline!({ label: "x", month: 5, day: 31 }, kst("2026-06-01")).date), "2026-06-01", "미룬 마감 당일");
    assert.equal(day(nextDeadline!({ label: "x", month: 5, day: 31 }, kst("2026-06-02")).date), "2027-05-31", "지나면 다음 해");
  });

  await rule("4) 상태 덩어리 — 오늘 기준 다음 마감 · 귀속 연도 · {next} 글자 없음 · 일요일", () => {
    const state = facts.factsState("종합소득세 신고는 언제 해요?", kst("2026-12-09"));
    assert.match(state, /2026년 귀속분/, state);
    assert.match(state, /2027년 5월 31일\(월\)/);
    assert.match(state, /2027년 6월 30일\(수\)/);
    assert.doesNotMatch(state, /\{next\}|2026년 6월 1일/);
    assert.match(state, /일요일/);
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /factsState\(turn\.message, new Date\(\)\)/, "/api/talk 이 오늘 날짜를 넘긴다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-tax-deadline-clock: all rules passed");
}
void main();
