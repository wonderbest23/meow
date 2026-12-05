import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 사용량 — 기간마다 맞는 말 · 끊긴 차례(명세 05 ② R-USE-2 · R-USE-5, 저장소 밖 20 작업표의 05-L081 · L084 · L088 · L415 · L418).
 * 근거(참고 앱 코드 사실, 명세 05 §2): 크레딧 자료에 기간 값 period(day · week · month · year) · 다시 차는 때(reset_at) · 남음 · 다 씀(exhausted)이 있고,
 *   다 썼을 때 문구가 기간마다 다르다('오늘 …' / '이번 주 …'). 답이 중간에 끊긴 차례는 따로 알린다(chat_turn_incomplete). 문구는 우리 말로 쓴다.
 *   1) 기간 낱말     기간 값마다 낱말이 하나씩 있고, 다 썼을 때 · 쓴 양 · 한도 줄이 그 기간 낱말만 쓴다(다른 기간 낱말이 섞이면 떨어진다)
 *   2) 다시 차는 때  지난 시각이면 시각을 말하지 않는다(다음 기간 낱말로) — 다시 차는 때가 지금보다 앞인 줄은 없다
 *   3) 한 곳에서     자율 채팅의 한도 거절 문구 · 내 설정 사용량 카드가 이 표 하나에서 나온다(하루 문구가 두 벌로 갈라지지 않게)
 *   4) 끊긴 차례     우리 쪽 오류로 끊긴 차례(실패 + 손님이 끊지 않음)는 글이 조금 나갔어도 하루 횟수에서 뺀다. 손님이 끊은 차례 · 정상 끝은 센다
 * 결제 · 쿠폰 · 충전 · 요금제는 여기서 다루지 않는다(저장소 밖 21 초안 — 결제 쪽 변경은 사장님 결정).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {

await rule("1) 기간 값마다 낱말 하나 — 다 썼을 때 · 쓴 양 · 한도 줄에 다른 기간 낱말이 섞이지 않는다", async () => {
  // 규칙 표: limits-copy-per-period
  const { USAGE_PERIODS, PERIOD_WORD, PERIOD_SPAN, exhaustedLine, usageSummary } = await import("../lib/prefs/usage-period");
  assert.deepEqual([...USAGE_PERIODS], ["day", "week", "month", "year"], "참고 앱 기간 값 넷");
  const words = USAGE_PERIODS.map((period) => PERIOD_WORD[period]);
  assert.equal(new Set(words).size, words.length, "기간 낱말이 겹치지 않는다");
  const now = new Date("2026-12-04T03:20:00Z"), resetAt = new Date("2026-12-05T00:00:00Z");
  for (const period of USAGE_PERIODS) {
    const others = USAGE_PERIODS.filter((other) => other !== period).flatMap((other) => [PERIOD_WORD[other], PERIOD_SPAN[other]]);
    const lines = [
      exhaustedLine(period, null, now),
      exhaustedLine(period, resetAt, now),
      ...Object.values(usageSummary({ limit: 150, used: 18, resetAt, source: "counter", period }, now)).filter((value): value is string => typeof value === "string"),
      ...Object.values(usageSummary({ limit: 150, used: 150, resetAt, source: "counter", period }, now)).filter((value): value is string => typeof value === "string"),
      ...Object.values(usageSummary({ limit: 150, used: null, resetAt: null, source: "none", period }, now)).filter((value): value is string => typeof value === "string"),
    ];
    assert.ok(lines[0].startsWith(PERIOD_WORD[period]), `${period}: 다 썼을 때 줄이 기간 낱말로 시작 — ${lines[0]}`);
    for (const line of lines) for (const other of others) assert.ok(!line.includes(other), `${period}: '${line}' 에 다른 기간 낱말 '${other}'`);
  }
});

await rule("2) 다시 차는 때가 지난 시각이면 시각을 말하지 않는다 · 앞으로의 시각만 한국 시각으로", async () => {
  // 규칙 표: limits-copy-per-period
  const { exhaustedLine, refillPhrase, usageSummary } = await import("../lib/prefs/usage-period");
  const now = new Date("2026-12-04T03:20:00Z");
  assert.equal(refillPhrase(new Date("2026-12-04T03:00:00Z"), now), null, "지난 시각");
  assert.equal(refillPhrase(now, now), null, "지금 = 지난 것으로");
  assert.equal(refillPhrase(null, now), null);
  assert.equal(refillPhrase(new Date("2026-12-05T00:00:00Z"), now), "내일 오전 9시");
  const past = exhaustedLine("day", new Date("2026-12-04T03:00:00Z"), now);
  assert.ok(!/오전|오후/.test(past), `지난 시각을 말하지 않는다 — ${past}`);
  assert.match(past, /내일/, "대신 다음 기간 낱말");
  const card = usageSummary({ limit: 150, used: 18, resetAt: new Date("2026-12-04T03:00:00Z"), source: "counter", period: "day" }, now);
  assert.ok(!/오전|오후/.test(card.detail), `카드에도 지난 시각 없음 — ${card.detail}`);
  const week = exhaustedLine("week", new Date("2026-12-07T00:00:00Z"), now);
  assert.match(week, /^이번 주 .*12월 7일 오전 9시에 다시 채워져요\.$/, week);
});

await rule("2) 다 썼으면 남음 0 · 다 씀 표시, 쓴 양을 모르면 남음도 모른다", async () => {
  const { usageSummary } = await import("../lib/prefs/usage-period");
  const now = new Date("2026-12-04T03:20:00Z"), resetAt = new Date("2026-12-05T00:00:00Z");
  const full = usageSummary({ limit: 150, used: 150, resetAt, source: "counter", period: "day" }, now);
  assert.equal(full.exhausted, true); assert.equal(full.remaining, 0); assert.equal(full.percent, 100);
  assert.match(full.detail, /^오늘 쓸 수 있는 대화를 다 썼어요\. 내일 오전 9시에 다시 채워져요\.$/, full.detail);
  const some = usageSummary({ limit: 150, used: 18, resetAt, source: "counter", period: "day" }, now);
  assert.equal(some.exhausted, false); assert.equal(some.remaining, 132);
  const unknown = usageSummary({ limit: 150, used: null, resetAt: null, source: "none", period: "day" }, now);
  assert.equal(unknown.remaining, null); assert.equal(unknown.exhausted, false);
});

await rule("3) 한도 거절 문구 · 사용량 카드가 한 표에서 나온다", async () => {
  const { exhaustedErrorLine } = await import("../lib/prefs/usage-period");
  const { TALK_MESSAGES } = await import("../lib/talk/protocol");
  const { dailyLimitLine } = await import("../lib/talk/limits");
  const now = Date.UTC(2026, 11, 4, 5, 0);
  assert.equal(TALK_MESSAGES.dailyLimit, exhaustedErrorLine("day", null, new Date(now)), "시각을 모를 때의 하루 문구(보내다 막힘 — 못 한 것 + 할 일, scripts/talk-error-shape.test.ts)");
  const untilMidnightUtc = (Date.UTC(2026, 11, 5) - now) / 1000;
  assert.equal(dailyLimitLine(untilMidnightUtc, now), exhaustedErrorLine("day", new Date(Date.UTC(2026, 11, 5)), new Date(now)), "시각을 알 때의 하루 문구");
  assert.match(read("lib/prefs/usage.ts"), /from "\.\/usage-period"/, "내 설정 사용량 요약도 같은 표");
  for (const path of ["lib/talk/limits.ts", "lib/prefs/usage.ts"]) assert.ok(!/쓸 수 있는 대화를 다 썼어요/.test(read(path)), `${path} 에 문구를 따로 두지 않는다`);
});

await rule("4) 우리 쪽 오류로 끊긴 차례는 글이 나갔어도 세지 않는다 · 손님이 끊은 차례와 정상 끝은 센다", async () => {
  const { turnWasCut } = await import("../lib/talk/limits");
  assert.equal(turnWasCut({ reason: "failed" }, { text: 0, cards: 0 }, { aborted: false }), true, "아무것도 못 냄");
  assert.equal(turnWasCut({ reason: "failed" }, { text: 0, cards: 0 }, { aborted: true }), true, "아무것도 못 냄(손님이 닫았어도)");
  assert.equal(turnWasCut({ reason: "failed" }, { text: 2, cards: 0 }, { aborted: false }), true, "조금 나오다 우리 쪽에서 끊김 → 세지 않는다");
  assert.equal(turnWasCut({ reason: "failed" }, { text: 0, cards: 1 }, { aborted: false }), true);
  assert.equal(turnWasCut({ reason: "failed" }, { text: 2, cards: 0 }, { aborted: true }), false, "손님이 화면을 닫아 끊은 차례는 센다");
  for (const reason of ["end", "asked", "steps"]) assert.equal(turnWasCut({ reason }, { text: 0, cards: 0 }, { aborted: false }), false, `정상 끝(${reason})은 센다`);
  const route = read("app/api/talk/route.ts");
  assert.match(route, /turnWasCut\(result, shown, \{ aborted: abort\.signal\.aborted \}\)/, "차례 끝에 손님이 끊었는지 함께 넘긴다");
  assert.match(route, /turnWasCut\(\{ reason: "failed" \}, shown, \{ aborted: abort\.signal\.aborted \}\)/, "예외로 끝난 차례도 같은 규칙");
});

}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n사용량 기간 · 끊긴 차례 규칙 통과");
});
