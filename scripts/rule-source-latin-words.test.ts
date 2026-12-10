import assert from "node:assert/strict";

/*
 * 규칙: 손님 글에 영문 식별자 괄호 · 풀이 없는 영문 약어 · 겹친 조건 마디 · 이름에 붙은 괄호 전화번호가 없다 — 손님 글이 되는 한 곳(customerText ⑨ ⑩)이 고치고, 표 한 곳(data/talk/customer-words.json latin · phrasing).
 * 2026-12-10 손님 대화 점검 8차 22: "박스오피스 순위 사이트(movierank) 기준이에요." · "카페를 준비 중이시면, 원하시면 그 카페의 … 만들어 드릴게요."
 *   8차 17: "중·저신용(NCB 839점 이하)" · "소상공인정책자금 사이트(1533-0100)에서 확인하세요".
 * 칸(실제 AI 0):
 *   1) 한글 이름 뒤 괄호의 영문 식별자 · 사이트 이름 한 낱말(소문자 · 점 · 붙임표) → 괄호째 빠진다 · 표의 허용 낱말(PDF · SNS …)과 숫자뿐인 괄호 · 영문이 여러 낱말인 괄호는 그대로
 *   2) 영문 약어 풀이(NCB) — 괄호 밖이면 '신용평점(NCB)', 괄호 안이면 '신용평점', 같은 문장에 풀이가 있으면 그대로 · 사실 표의 글도 풀이를 단다
 *   3) 겹친 조건 마디 '…시면, 원하시면 …' → 앞 마디 하나 · 조건 하나는 그대로
 *   4) 이름 바로 뒤 괄호의 전화번호만 → '…사이트나 전화 …' · '(전화 …)'. 이미 '전화'가 있거나 번호가 아닌 괄호는 그대로
 *   5) 돌리는 줄 지침(GENERAL_STEER) — 조건 마디 하나까지 · 저장 안 된 앞 대화의 사업 이름 없음
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { customerText } = await import("../lib/talk/customer-words");
  const words = (await import("../data/talk/customer-words.json")).default as unknown as { latin?: { allowed: string[] } };

  rule("1) 영문 식별자 괄호는 빠지고 허용 낱말 · 숫자 · 여러 낱말 괄호는 남는다", () => {
    assert.equal(customerText("장르와 줄거리는 확인하지 못했어요. 박스오피스 순위 사이트(movierank) 기준이에요."), "장르와 줄거리는 확인하지 못했어요. 박스오피스 순위 사이트 기준이에요.");
    for (const token of ["movierank", "kmong.com", "semas.or.kr", "naver", "box-office", "coworkcity"]) {
      for (const before of ["순위 사이트", "크몽", "공단 안내"]) {
        assert.equal(customerText(`${before}(${token}) 기준이에요.`), `${before} 기준이에요.`, `${before}(${token})`);
        assert.equal(customerText(`${before} (${token}) 기준이에요.`), `${before} 기준이에요.`, `${before} (${token})`);
      }
    }
    // 'PDF'는 2026-12-10 점검 12차 22부터 그대로 두는 낱말이 아니라 쉬운 말 표(latin.plain → '문서 파일')에 있다 — scripts/rule-off-topic-tail.test.ts 1
    assert.ok(words.latin && words.latin.allowed.includes("SNS"), "허용 낱말은 표 한 곳");
    assert.equal(customerText("메뉴판(PDF)으로 만들어 드릴게요."), "메뉴판(문서 파일)으로 만들어 드릴게요.");
    for (const keep of ["홍보는 인스타그램(SNS)으로 해요.", "소상공인정책자금 사이트나 전화 1533-0100에서 확인하세요.", "생수(2L × 12개)예요.", "카드 단말기(POS 포함)예요.", "서비스(Google Calendar) 연결이에요."])
      assert.equal(customerText(keep), keep, keep);
  });

  rule("2) 영문 약어엔 쉬운 말 — 괄호 밖 '신용평점(NCB)' · 괄호 안 '신용평점' · 풀이가 있으면 그대로", () => {
    assert.equal(customerText("중·저신용(NCB 839점 이하) 소상공인이 대상이에요."), "중·저신용(신용평점 839점 이하) 소상공인이 대상이에요.");
    assert.equal(customerText("NCB 839점 이하면 신청할 수 있어요."), "신용평점(NCB) 839점 이하면 신청할 수 있어요.");
    for (const keep of ["신용평점(NCB) 839점 이하면 신청할 수 있어요.", "신용평점 NCB 기준이에요."]) assert.equal(customerText(keep), keep, keep);
  });

  const { policyFundState } = await import("../lib/facts/policy-funds");
  rule("2b) 사실 표의 정책자금 글 — 'NCB'는 '신용평점(NCB)'로만", () => {
    const state = policyFundState("울산에서 카페를 준비 중인데 정책자금이나 대출을 찾아 주세요");
    assert.ok(state.includes("NCB"), "줄이 있다");
    for (const hit of state.matchAll(/NCB/g)) assert.equal(state.slice(hit.index! - 5, hit.index! + 4), "신용평점(NCB)", state.slice(hit.index! - 10, hit.index! + 10));
  });

  rule("3) 겹친 조건 마디 → 하나", () => {
    assert.equal(customerText("카페를 준비 중이시면, 원하시면 그 카페의 메뉴 가격표나 개업 홍보 문구를 바로 만들어 드릴게요."), "카페를 준비 중이시면, 그 카페의 메뉴 가격표나 개업 홍보 문구를 바로 만들어 드릴게요.");
    for (const [first, second] of [["가게를 여시면", "필요하시면"], ["사업을 시작하시면", "괜찮으시면"], ["준비하고 계시면", "원하시면"]])
      assert.equal(customerText(`${first}, ${second} 홍보 문구를 만들어 드릴게요.`), `${first}, 홍보 문구를 만들어 드릴게요.`, `${first}, ${second}`);
    for (const keep of ["원하시면 그 카페의 메뉴 가격표를 만들어 드릴게요.", "카페를 준비 중이시면 메뉴 가격표를 만들어 드릴게요."]) assert.equal(customerText(keep), keep, keep);
  });

  rule("4) 이름 바로 뒤 괄호의 전화번호 — 사이트는 '…사이트나 전화', 그 밖은 '(전화 …)'", () => {
    assert.equal(customerText("최신 공고는 소상공인정책자금 사이트(1533-0100)에서 확인하세요."), "최신 공고는 소상공인정책자금 사이트나 전화 1533-0100에서 확인하세요.");
    assert.equal(customerText("울산 지역 보증 대출은 울산신용보증재단(052-289-2300)에서 알아볼 수 있어요."), "울산 지역 보증 대출은 울산신용보증재단(전화 052-289-2300)에서 알아볼 수 있어요.");
    for (const phone of ["02-1234-5678", "031-123-4567", "1577-6119"]) assert.equal(customerText(`서울신용보증재단(${phone})이에요.`), `서울신용보증재단(전화 ${phone})이에요.`, phone);
    for (const keep of ["울산신용보증재단(전화 052-289-2300)이에요.", "2026년 4분기(10월 10일부터 적용) 기준이에요.", "5년(거치 2년)이에요."]) assert.equal(customerText(keep), keep, keep);
  });

  rule("4-1) 예 · 아니오 질문 끝의 빈 갈래는 뺀다 — '아니면' 뒤가 앞말의 부정뿐일 때만 (14차 17)", () => {
    // 2026-12-10 점검 14차 17 그대로
    assert.equal(customerText("만 39세 이하 대표이신가요, 아니면 아닌가요? 맞는 자금을 더 좁혀 드릴게요."), "만 39세 이하 대표이신가요? 맞는 자금을 더 좁혀 드릴게요.");
    for (const empty of ["아닌가요", "아니신가요", "아니세요", "안 그런가요", "그렇지 않으신가요"]) assert.equal(customerText(`사업자를 내셨나요, 아니면 ${empty}?`), "사업자를 내셨나요?", empty);
    assert.equal(customerText("직원이 있으신가요 아니면 아닌가요?"), "직원이 있으신가요?", "쉼표 없이");
    for (const keep of ["혼자 하시나요, 아니면 직원과 함께 하시나요?", "온라인으로 파시나요, 아니면 매장에서 파시나요?", "아니면 아닌 대로 괜찮아요."]) assert.equal(customerText(keep), keep, keep);
  });

  const { GENERAL_STEER } = await import("../lib/talk/prompt");
  const { businessLine } = await import("../lib/talk/business-line");
  rule("5) 돌리는 줄 지침 — 조건 마디 하나까지 · 저장 안 된 앞 대화의 사업 이름 없음", () => {
    // 2026-12-10 점검 12차 22부터 그 줄은 코드가 표(data/talk/business-line.json)에서 만든 한 문장 — 조건 마디는 그 문장에 하나뿐이고, 지침은 글자 그대로 옮기라고 한다
    for (const text of [businessLine(null), businessLine({ title: "카페" })]) assert.equal((text.match(/(?:으면|면|시면)(?=\s)/g) ?? []).length, 1, `조건 마디 하나: ${text}`);
    assert.match(GENERAL_STEER, /copied word for word as its own last paragraph/);
    assert.match(GENERAL_STEER, /never name any other business - not one mentioned earlier in the conversation but not saved/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-source-latin-words: all rules passed");
}
void main();
