import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 정책자금 · 소상공인 대출 질문에는 확인된 표(data/facts/policy-funds.json)의 자금 이름 · 대상 · 한도 · 금리(기준 시점) · 공식 신청 사이트 · 그 지역 신용보증재단이 상태 덩어리에 실린다.
 * 2026-12-09 손님 대화 점검 4차 17: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요"에 자금 이름 하나 없이 서류 두 줄 카드만.
 * 칸(실제 AI 0):
 *   1) 표 — 줄마다 공식 https 출처(공단 정책자금 사이트 · 신용보증재단중앙회 · 시도 재단) · 확인 날짜 · 금리는 기준 시점과 함께 · 시도 17곳 모두 재단 줄
 *   2) 맞추기 — 손님 말투 여러 가지에서 찾고, 상관없는 말(영화 · 세무사 기장료 · 대출 이자 계산)에서는 없다
 *   3) 상태 덩어리 — 자금 이름 셋 이상 · 신청 사이트 · 말한 시도의 재단(울산 → 울산신용보증재단), 시도가 없으면 중앙회 찾기 페이지 · 서류 카드 · 맡기는 일은 부탁할 때만
 *   4) /api/talk 이 손님 말로 이 칸을 상태 덩어리에 붙인다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SIDO = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주"];
const ASKS = ["울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요", "소상공인 대출 받을 수 있는 거 있어요?", "창업자금 지원되는 저금리 대출 알려 주세요", "정책 자금 신청은 어디서 해요", "신용보증재단 보증 받으려면요?", "대환대출 조건이 뭐예요", "동네에서 카페 창업하려는데 정책자금 대출도 알아보고 있어요"];
const NOT = ["주말에 볼 만한 영화 추천해 주세요", "대구 수성구 세무사 기장료 비교해 주세요", "대출 이자 계산 좀 해 줘", "종합소득세 신고는 언제 해요?"];

async function main() {
  const mod = await import("../lib/facts/policy-funds").catch(() => null) as (typeof import("../lib/facts/policy-funds")) | null;

  await rule("1) 표 — 공식 출처 · 확인 날짜 · 기준 시점 · 시도 17곳 재단", () => {
    assert.ok(mod, "lib/facts/policy-funds.ts");
    const { POLICY_FUNDS, POLICY_FUND_HOSTS } = mod!;
    const official = (url: string) => { const host = new URL(url).hostname; assert.equal(new URL(url).protocol, "https:", url); assert.ok(POLICY_FUND_HOSTS.includes(host), `공식 주소 아님: ${host}`); };
    POLICY_FUNDS.common.sources.forEach((source) => official(source.url));
    official(POLICY_FUNDS.common.apply.url);
    POLICY_FUNDS.notices.forEach((row) => { official(row.source.url); assert.match(row.checked, /^20\d\d-\d\d-\d\d$/); });
    official(POLICY_FUNDS.foundations.source.url);
    assert.match(POLICY_FUNDS.common.checked, /^20\d\d-\d\d-\d\d$/); assert.match(POLICY_FUNDS.foundations.checked, /^20\d\d-\d\d-\d\d$/);
    assert.match(POLICY_FUNDS.asOf, /20\d\d년/, "금리 기준 시점");
    assert.ok(POLICY_FUNDS.programs.length >= 5);
    for (const row of POLICY_FUNDS.programs) { assert.ok(row.name.endsWith("자금") || row.name.endsWith("대출"), row.name); assert.match(row.limit, /\d/); assert.match(row.rate, /\d|기준금리/); assert.ok(row.for.trim()); }
    assert.deepEqual(Object.keys(POLICY_FUNDS.foundations.rows).sort(), [...SIDO].sort(), "시도 17곳");
    for (const [sido, row] of Object.entries(POLICY_FUNDS.foundations.rows)) { assert.ok(row.name.startsWith(sido) && row.name.endsWith("신용보증재단"), row.name); assert.match(row.url, /^https:\/\//); }
    for (const host of POLICY_FUND_HOSTS) assert.match(host, /\.(or|co)\.kr$/, `공식 주소 목록: ${host}`);
  });

  await rule("2) 맞추기 — 손님 말투에서 찾고 상관없는 말에서는 없다", () => {
    for (const said of ASKS) assert.ok(mod!.isPolicyFundAsk(said), said);
    for (const said of NOT) assert.ok(!mod!.isPolicyFundAsk(said), said);
  });

  await rule("3) 상태 덩어리 — 자금 이름 · 신청 사이트 · 그 지역 재단 · 서류 카드는 부탁할 때만", () => {
    const state = mod!.policyFundState(ASKS[0]);
    const names = mod!.POLICY_FUNDS.programs.map((row) => row.name).filter((name) => state.includes(name));
    assert.ok(names.length >= 3, `자금 이름: ${names}`);
    assert.match(state, /ols\.semas\.or\.kr/);
    assert.match(state, /울산신용보증재단/);
    assert.match(state, /document checklist/i, "서류 카드는 부탁할 때만");
    assert.match(state, /4\.12%|기준금리/);
    const nowhere = mod!.policyFundState("소상공인 대출 받을 수 있는 거 있어요?");
    assert.match(nowhere, /koreg\.or\.kr/, "시도가 없으면 중앙회 찾기 페이지");
    assert.equal(mod!.policyFundState("주말에 볼 만한 영화 추천해 주세요"), "");
  });

  await rule("4) /api/talk 이 손님 말로 이 칸을 붙인다", () => {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /policyFundState\(turn\.message\)/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-policy-funds: all rules passed");
}
void main();
