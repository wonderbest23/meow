import assert from "node:assert/strict";

/*
 * 규칙: AI 에게 주는 사실 줄은 곳의 이름 · 전화 · 주소를 따로 이름 붙인 칸으로 싣는다 — 이름 바로 뒤 괄호에 전화번호를 붙이지 않는다.
 * 2026-12-10 손님 대화 점검 8차 17: 사실 줄이 '소상공인정책자금 사이트(https://…, 1533-0100)' 모양이라 AI 가 "소상공인정책자금 사이트(1533-0100)에서 확인하세요" ·
 *   "울산신용보증재단(052-289-2300)에서"를 그대로 썼다(괄호가 줄 끝에 남는 화면 문제도 같이).
 * 칸(실제 AI 0): 정책자금 사실 줄 — 17개 시도 전부 + 시도 없는 말 / 세금 사실 줄 — 표의 줄마다 그 줄을 부르는 말
 *   1) 어느 줄에도 '한글(전화번호' · '사이트(숫자' 모양이 없다
 *   2) 곳 줄은 '이름: … / 전화: … / 주소: …' 칸이고, 지침이 전화번호를 이름 뒤 낱말로 쓰라고 한다
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const GLUED = /[가-힣][ \t]?\([^)\n]*?(?:0\d{1,2}-\d{3,4}-\d{4}|1\d{3}-\d{4})/;
const SITE_DIGITS = /사이트\(\s*\d/;

async function main() {
  const { policyFundState, POLICY_FUNDS, POLICY_RULE } = await import("../lib/facts/policy-funds") as unknown as { policyFundState: (text: string) => string; POLICY_FUNDS: { foundations: { rows: Record<string, unknown> } }; POLICY_RULE: string };
  const { factsState, TAX_FACTS } = await import("../lib/facts/tax-basics");

  const policy = [...Object.keys(POLICY_FUNDS.foundations.rows).map((sido) => policyFundState(`${sido}에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요`)), policyFundState("정책자금 대출 받을 수 있는 거 알려 주세요")];
  const tax = TAX_FACTS.map((row) => factsState(row.match[0]!.join(" "), new Date("2026-12-10T00:00:00Z")));

  rule("1) 사실 줄에 '한글(전화번호' · '사이트(숫자' 없음", () => {
    assert.ok(policy.length >= 18 && policy.every(Boolean), `정책자금 칸 ${policy.length}`);
    assert.ok(tax.filter(Boolean).length >= 1, "세금 칸");
    for (const state of [...policy, ...tax]) for (const line of state.split("\n")) {
      assert.doesNotMatch(line, GLUED, line);
      assert.doesNotMatch(line, SITE_DIGITS, line);
    }
  });

  rule("2) 곳 줄은 이름 · 전화 · 주소 칸 · 지침은 전화번호를 이름 뒤 낱말로", () => {
    for (const state of policy) {
      const places = state.split("\n").filter((line) => line.startsWith("- ") && /\d{3,4}-\d{4}/.test(line));
      assert.ok(places.length >= 1, state);
      for (const line of places) assert.match(line, /이름: [^/]+ \/ 전화: [\d-]+ \/ 주소: https:\/\//, line);
    }
    assert.match(POLICY_RULE, /never in parentheses right after the name/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-fact-phone-fields: all rules passed");
}
void main();
