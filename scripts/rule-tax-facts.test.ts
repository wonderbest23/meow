import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 창업자가 가장 많이 묻는 세금 · 신고 사실은 확인된 표 한 곳(data/facts/tax-basics.json)에서 온다 — 손님 말이 줄과 맞으면 그 줄이 AI 상태 덩어리에 실린다.
 * 2026-12-09 손님 대화 점검 3차 20 · 21: 간이과세자 세금계산서 답이 4,800만 원을 빼고 조문을 잘못 댔다(제32조 나목) · 종합소득세는 성실신고 6월 30일을 빼고 '제 기억에'로 흐렸다.
 *   ① 줄마다 출처(https · 공식 주소 목록 안) · 확인 날짜(YYYY-MM-DD) · 답(숫자 있음) — 확인하지 못한 줄은 표에 없다
 *   ② 답 글에는 조문 번호가 없다 — 조문은 law 칸에만(읽은 것만)
 *   ③ 줄마다 손님 말투 여섯 가지 이상에서 그 줄을 찾는다 · 상관없는 말에서는 아무 줄도 없다
 *   ④ 상태 덩어리: 맞는 줄의 답 · 출처 · 확인 날짜가 실리고, '제 기억에' 같은 흐림을 막는 규칙이 같이 간다. 맞는 줄이 없으면 빈 글
 *   ⑤ /api/talk 이 손님 말로 이 칸을 상태 덩어리에 붙인다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const PHRASES: Record<string, string[]> = {
  "simple-tax-invoice": ["부가세 간이과세자는 세금계산서를 발행할 수 있어요?", "간이과세자도 세금계산서 끊어 줄 수 있나요", "간이사업자인데 세금계산서 발급 돼요?", "간이과세면 영수증만 줘야 해요?", "간이 과세자 세금 계산서 가능?", "거래처가 세금계산서 달라는데 저 간이예요"],
  "simple-tax-threshold": ["간이과세 기준이 얼마예요?", "간이과세자 조건 알려 주세요", "간이과세는 매출 얼마까지 돼요", "간이랑 일반과세 차이가 뭐예요", "간이과세 한도 넘으면 어떻게 돼요", "저도 간이과세자 될 수 있나요"],
  "vat-filing-period": ["부가세 신고는 언제 해요?", "부가가치세 신고 기간 알려 줘", "부가세 언제 내요", "간이과세자 부가세 납부 언제예요", "부가가치세 납부일이 언제죠", "부가세 신고 몇 월이에요"],
  "income-tax-period": ["종합소득세 신고는 언제 해요?", "종소세 언제까지예요", "종합소득세 신고 기간 알려 주세요", "성실신고 대상은 언제까지 내요?", "종합소득세 납부 마감이 언제죠", "작년 소득 종합소득세 언제 신고해요"],
  "withholding-business-vs-other": ["3.3% 떼는 거랑 8.8% 차이가 뭐예요?", "프리랜서로 받을 때 3.3 떼는 거 맞아요?", "강연료는 8.8 떼요?", "원천징수가 뭐예요", "기타소득이랑 사업소득 차이", "원고료 받을 때 세금 얼마 떼요"],
  "biz-registration-when": ["유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요", "사업자등록은 언제 해야 해요?", "사업자등록 기한이 있나요", "개업하고 며칠 안에 사업자등록 해야 돼요", "가게 열기 전에 사업자등록 해도 돼요?", "사업자등록 언제까지 하면 돼요"],
};
const UNRELATED = ["주말에 볼 만한 영화 추천해 주세요", "동네에 작은 꽃집을 열고 싶어요", "알바생이랑 근로계약서를 쓰려고 해요", "판교 비상주 사무실 가격 알려 줘"];

async function main() {
  const { TAX_FACTS, OFFICIAL_FACT_HOSTS, matchFacts, factsState, FACTS_HEAD } = await import("../lib/facts/tax-basics");

  await rule("① 줄마다 공식 https 출처 · 확인 날짜 · 숫자 있는 답", () => {
    assert.ok(TAX_FACTS.length >= 5, "줄이 다섯 개 이상");
    for (const row of TAX_FACTS) {
      assert.ok(row.sources.length >= 1, `${row.id} 출처`);
      for (const source of row.sources) {
        const url = new URL(source.url);
        assert.equal(url.protocol, "https:", `${row.id} https`);
        assert.ok(OFFICIAL_FACT_HOSTS.includes(url.hostname), `${row.id} 공식 주소 아님: ${url.hostname}`);
        assert.ok(source.name.trim(), `${row.id} 출처 이름`);
      }
      assert.match(row.checked, /^20\d\d-\d\d-\d\d$/, `${row.id} 확인 날짜`);
      assert.match(row.answer, /\d/, `${row.id} 답에 숫자`);
      assert.ok(row.match.length && row.match.every((words) => words.length), `${row.id} 맞추는 말`);
    }
    for (const host of OFFICIAL_FACT_HOSTS) assert.match(host, /(\.go\.kr|^www\.gov\.kr)$/, `공식 주소 목록은 정부 주소만: ${host}`);
  });

  await rule("② 답 글에는 조문 번호가 없다 — 조문은 law 칸에만", () => {
    for (const row of TAX_FACTS) {
      assert.doesNotMatch(row.answer, /제\s*\d+\s*조/, `${row.id} 답에 조문`);
      if (row.law) assert.match(row.law, /^[가-힣]+법(?: 시행령| 시행규칙)? 제\d+조/, `${row.id} law 칸 모양`);
    }
  });

  await rule("③ 줄마다 손님 말투 여섯 가지 이상에서 그 줄을 찾는다 · 상관없는 말은 없다", () => {
    for (const row of TAX_FACTS) {
      const phrases = PHRASES[row.id];
      assert.ok(phrases && phrases.length >= 6, `${row.id} 시험 말투 여섯 개 이상`);
      for (const said of phrases) assert.ok(matchFacts(said).some((hit) => hit.id === row.id), `${row.id} ← "${said}"`);
    }
    for (const said of UNRELATED) assert.deepEqual(matchFacts(said), [], said);
  });

  await rule("④ 상태 덩어리 — 맞는 줄의 답 · 출처 · 확인 날짜 + 흐리지 말라는 규칙, 없으면 빈 글", () => {
    const state = factsState("부가세 간이과세자는 세금계산서를 발행할 수 있어요?");
    assert.ok(state.startsWith(FACTS_HEAD));
    assert.match(state, /4,800만 원/);
    assert.match(state, /국세청/);
    assert.match(state, /확인: 2026-12-09/);
    assert.match(state, /제 기억에/, "흐림 금지 규칙");
    assert.match(state, /조문: 부가가치세법 제36조/, "조문은 law 칸에서만");
    const income = factsState("종합소득세 신고는 언제 해요?");
    assert.match(income, /6월 30일/); assert.match(income, /토요일/);
    assert.equal(factsState("주말에 볼 만한 영화 추천해 주세요"), "");
  });

  await rule("⑤ /api/talk 이 손님 말로 이 칸을 상태 덩어리에 붙인다", () => {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /factsState\(/, "route.ts 가 factsState 를 부른다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-tax-facts: all rules passed");
}
void main();
