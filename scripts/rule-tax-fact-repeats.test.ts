import assert from "node:assert/strict";

/*
 * 규칙: 세금 사실 표의 줄마다 그 신고가 얼마나 자주 돌아오는지(repeats — 해마다 · 반기마다 · 분기마다 · 매달, 되풀이하는 신고가 아니면 null)가 있고,
 *   알림 일정을 권하는 말은 그 칸에서 코드가 만든 한 문장이다(AI 가 주기를 짓지 않는다). 되풀이하는 신고가 아니면 알림을 권하지 않는다고 적는다.
 * 2026-12-10 손님 대화 점검 7차 21 "종합소득세 신고는 언제 해요?" → "원하시면 매달 신고 준비를 챙겨 드리도록 알림 일정을 만들어 드릴까요?" — 해마다 한 번인 신고에 '매달'.
 * 칸: 1) 표의 모든 줄 — repeats 칸이 있고 값은 넷 가운데 하나 또는 null · 해마다 마감(deadlines)이 있으면 해마다 · '1년에 두 번'이면 반기마다
 *   2) 상태 덩어리의 줄 — 되풀이하는 줄은 알림 제안 문장(그 주기 낱말, 다른 주기 낱말 없음), 아닌 줄은 '알림 제안 없음'  3) 지침 — 알림은 그 문장 그대로 · 다른 주기 금지
 *   4) 7차 21 — 종합소득세 줄의 알림 제안은 '해마다'이고 '매달'이 없다
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const EVERY = ["해마다", "반기마다", "분기마다", "매달"];

async function main() {
  const facts = await import("../lib/facts/tax-basics") as typeof import("../lib/facts/tax-basics") & Record<string, unknown>;
  type Row = (typeof facts.TAX_FACTS)[number] & { repeats?: { every: string; duty: string; note?: string } | null };
  const offer = facts.reminderOffer as ((row: Row) => string) | undefined;
  const now = new Date("2026-12-10T03:00:00Z");

  rule("1) 표의 모든 줄 — repeats 칸 · 값 · 마감과 맞음", () => {
    for (const row of facts.TAX_FACTS as Row[]) {
      assert.ok("repeats" in row, `${row.id}: repeats 칸이 없다(되풀이하지 않으면 null)`);
      if (row.repeats === null) continue;
      assert.ok(EVERY.includes(row.repeats!.every), `${row.id}: ${row.repeats!.every}`);
      assert.ok(row.repeats!.duty.trim(), `${row.id}: duty`);
      if (row.deadlines?.length) assert.equal(row.repeats!.every, "해마다", `${row.id}: 해마다 마감이 있는 줄`);
      if (/1년에 두 번/.test(row.answer)) assert.equal(row.repeats!.every, "반기마다", `${row.id}: '1년에 두 번'`);
    }
  });

  rule("2) 상태 덩어리 — 되풀이하는 줄은 그 주기의 알림 제안 한 문장, 아닌 줄은 제안 없음", () => {
    assert.equal(typeof offer, "function", "lib/facts/tax-basics.ts reminderOffer(row)");
    for (const row of facts.TAX_FACTS as Row[]) {
      const state = facts.factsState(row.question, now);
      if (row.repeats) {
        const line = offer!(row);
        assert.ok(state.includes(line), `${row.id}: 상태에 알림 제안이 없다`);
        assert.ok(line.includes(row.repeats.every), `${row.id}: ${line}`);
        for (const other of EVERY.filter((word) => word !== row.repeats!.every && !(row.repeats!.note ?? "").includes(word))) assert.ok(!line.includes(other), `${row.id}: 다른 주기 '${other}' — ${line}`);
        assert.equal(line.split(/(?<=[.?!])\s+/).length, 1, `${row.id}: 한 문장 — ${line}`);
      } else assert.match(state, /알림 제안: 없음/, `${row.id}: 되풀이하지 않는 줄에 '알림 제안: 없음'`);
    }
  });

  rule("3) 지침 — 알림은 그 문장 그대로 · 다른 주기 금지", () => {
    assert.match(facts.FACTS_RULE, /알림 제안/);
    assert.match(facts.FACTS_RULE, /never .*(frequency|매달)/i);
  });

  rule("4) 7차 21 — 종합소득세 알림 제안은 해마다 · 매달 없음", () => {
    const row = (facts.TAX_FACTS as Row[]).find((item) => item.id === "income-tax-period")!;
    const line = offer!(row);
    assert.match(line, /해마다/);
    assert.doesNotMatch(line, /매달/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-tax-fact-repeats: all rules passed");
}
void main();
