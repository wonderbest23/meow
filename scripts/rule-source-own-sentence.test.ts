import assert from "node:assert/strict";

/*
 * 규칙: 출처 · 근거 말은 따로 한 문장이다("국세청 사업자등록 안내 기준이에요.") — 문장을 통째로 담은 괄호로 앞 문장에 붙이지 않는다.
 * 2026-12-10 손님 대화 점검 7차 5: "…미리 신청할 수 있어요(국세청 사업자등록 안내 기준이에요)." — 화면에서 '(' 가 줄 끝에 홀로 남고 다음 줄이 '국세청 …'으로 시작했다.
 * 구조: AI 에게 사실을 주는 곳(lib/facts/tax-basics.ts · policy-funds.ts 머리/규칙 · 사실 질문 지침)이 '따로 한 문장, 괄호 안 아님'을 표 한 곳의 문장으로 말하고,
 *   새어 나오면 손님 글 한 함수(lib/talk/customer-words.ts customerText)가 '…요(… 이에요).' → '…요. … 이에요.'로 고친다.
 * 칸(실제 AI 0):
 *   1) 점검 7차 5의 글 그대로 · 붙은 괄호 · 띈 괄호 · 줄바꿈 낀 괄호 · 마침표 없는 끝 — 두 문장
 *   2) 보기 괄호('질문인가요? (보기 · 보기)') · 낱말 괄호('부가세(10%)') · 문장이 아닌 괄호('(국세청 기준)')는 그대로
 *   3) 사실 표 머리 · 규칙 · 사실 질문 지침에 같은 문장(표 한 곳)이 들었다 · 안전 문장은 그대로
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const words = await import("../lib/talk/customer-words") as Record<string, unknown>;
  const clean = words.customerText as (text: string) => string;

  await rule("1) 문장을 담은 괄호 → 따로 한 문장", () => {
    const case5 = "3. 사업을 시작했다면: 사업 시작일부터 20일 안에 관할 세무서에 신청해야 해요. 시작 전에도 미리 신청할 수 있어요(국세청 사업자등록 안내 기준이에요).";
    assert.equal(clean(case5), "3. 사업을 시작했다면: 사업 시작일부터 20일 안에 관할 세무서에 신청해야 해요. 시작 전에도 미리 신청할 수 있어요. 국세청 사업자등록 안내 기준이에요.");
    assert.equal(clean("미리 신청할 수 있어요(\n국세청 사업자등록 안내 기준이에요)."), "미리 신청할 수 있어요. 국세청 사업자등록 안내 기준이에요.");
    assert.equal(clean("한도는 7천만 원이에요 (소상공인시장진흥공단 안내 기준이에요)."), "한도는 7천만 원이에요. 소상공인시장진흥공단 안내 기준이에요.");
    assert.equal(clean("부가세는 1월에 신고해요(국세청 안내 기준이에요)"), "부가세는 1월에 신고해요. 국세청 안내 기준이에요.");
    assert.equal(clean("금리는 연 3%예요(2026년 4분기 기준입니다). 바뀔 수 있어요."), "금리는 연 3%예요. 2026년 4분기 기준입니다. 바뀔 수 있어요.");
  });

  await rule("2) 보기 괄호 · 낱말 괄호 · 문장 아닌 괄호는 그대로", () => {
    for (const keep of [
      "1. 어떤 꽃집인가요? (생화 매장 판매 · 꽃다발 예약 주문 · 화분과 식물 위주)",
      "부가세(10%)는 따로 받아요.",
      "신고는 홈택스에서 해요(국세청 기준).",
      "간이과세자(연 매출 1억 4백만 원 미만)는 신고가 쉬워요.",
    ]) assert.equal(clean(keep), keep, keep);
  });

  await rule("3) 사실을 주는 곳에 같은 문장(표 한 곳) · 안전 문장 그대로", async () => {
    const SOURCE = words.SOURCE_SENTENCE_RULE;
    assert.equal(typeof SOURCE, "string", "lib/talk/customer-words.ts SOURCE_SENTENCE_RULE (data/talk/customer-words.json source.rule)");
    assert.match(SOURCE as string, /its own (?:short )?sentence/i);
    assert.match(SOURCE as string, /parenthes/i);
    const tax = await import("../lib/facts/tax-basics");
    const policy = await import("../lib/facts/policy-funds");
    const { TALK_RULES } = await import("../lib/talk/prompt");
    for (const text of [tax.FACTS_RULE, policy.POLICY_RULE]) {
      assert.ok(text.includes(SOURCE as string), text.slice(0, 80));
      assert.ok(text.endsWith("These rows are checked facts, not a request to start any job."), "안전 문장은 그대로 끝에");
    }
    const facts = TALK_RULES.find((item) => item.id === "facts-search");
    assert.ok(facts?.text.includes(SOURCE as string), "사실 질문 지침(facts-search)에도");
  });

  /*
   * 4) 2026-12-10 점검 10차 20(운영 3aa9e13f): 한 말풍선에 출처 문장이 둘 — "부가가치세법 제36조 제1항 제2호 기준이에요. 국세청 안내와 국가법령정보센터 기준이에요."
   *    규칙: 한 문단(말풍선)에 '… 기준이에요.' 출처 문장은 하나 — 둘 이상이면 코드가 하나로 합친다(마지막 자리에 'A와 B 기준이에요.' · 받침에 맞는 '와/과', 이름에 이미 '와/과'가 있으면 쉼표).
   *    날짜 기준('2026년 4분기 기준이에요.') · 문장 속 기준('금리는 … 기준이고') · 다른 문단의 출처는 그대로. 두 번 지나도 같다
   */
  await rule("4) 한 말풍선에 출처 문장은 하나 — 잇단 출처 문장은 합친다", async () => {
    const { aiBubbles } = await import("../lib/talk/bubbles");
    const case20 = "네, 간이과세자도 세금계산서를 발급할 수 있는 경우가 있어요. 직전 연도 매출(공급대가) 합계가 4,800만 원 이상이면 발급해요.\n\n반대로 직전 연도 매출이 4,800만 원 미만이거나, 새로 사업을 시작해 간이과세자가 된 첫 과세기간이면 세금계산서는 못 끊고 영수증만 발급해요. 부가가치세법 제36조 제1항 제2호 기준이에요. 국세청 안내와 국가법령정보센터 기준이에요.\n\n내 상황이 어디에 해당하는지는 세무서나 세무사에게 한 번 확인해 보세요. 원하시면 세무사 상담 신청서를 띄워 드릴게요.";
    const out = clean(case20);
    assert.equal(out, case20.replace("부가가치세법 제36조 제1항 제2호 기준이에요. 국세청 안내와 국가법령정보센터 기준이에요.", "부가가치세법 제36조 제1항 제2호, 국세청 안내와 국가법령정보센터 기준이에요."));
    const SOURCE = /기준(?:이에요|입니다)\.?$/;
    for (const bubble of aiBubbles(out)) assert.ok(bubble.split(/(?<=[.!?])\s+/).filter((sentence) => SOURCE.test(sentence.trim()) && !/^\d/.test(sentence.trim())).length <= 1, `말풍선에 출처 문장 둘: ${bubble}`);
    for (const [input, want] of [
      ["부가세는 1월에 신고해요. 국세청 안내 기준이에요. 소상공인시장진흥공단 기준이에요.", "부가세는 1월에 신고해요. 국세청 안내와 소상공인시장진흥공단 기준이에요."],
      ["신고는 홈택스에서 해요. 국세청 기준이에요. 홈택스 기준이에요.", "신고는 홈택스에서 해요. 국세청과 홈택스 기준이에요."],
      ["한도는 7천만 원이에요. 국세청 기준이에요. 금리는 연 4.72%예요. 소상공인시장진흥공단 기준입니다.", "한도는 7천만 원이에요. 금리는 연 4.72%예요. 국세청과 소상공인시장진흥공단 기준이에요."],
      ["- 일반경영안정자금: 한도는 7천만 원이에요. 소상공인시장진흥공단 기준이에요.\n- 청년고용연계자금: 만 39세 이하예요. 중소벤처기업부 기준이에요.", "- 일반경영안정자금: 한도는 7천만 원이에요.\n- 청년고용연계자금: 만 39세 이하예요. 소상공인시장진흥공단과 중소벤처기업부 기준이에요."],
    ] as const) {
      assert.equal(clean(input), want, input);
      assert.equal(clean(want), want, `두 번: ${want}`);
    }
    for (const keep of [
      "금리는 2026년 4분기 기준이에요. 국세청 기준이에요.",
      "국세청 기준이에요.\n\n홈택스에서는 이렇게 해요. 홈택스 기준이에요.",
      "금리는 2026년 4분기 기준이고, 소상공인시장진흥공단 안내 기준이에요.",
      "같은 말이에요. 국세청 기준이에요. 국세청 기준이에요.".replace(" 국세청 기준이에요. 국세청 기준이에요.", " 국세청 기준이에요."),
    ]) assert.equal(clean(keep), keep, keep);
    assert.equal(clean("부가세는 1월이에요. 국세청 기준이에요. 국세청 기준이에요."), "부가세는 1월이에요. 국세청 기준이에요.", "같은 출처 둘 → 하나");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-source-own-sentence: all rules passed");
}
void main();
