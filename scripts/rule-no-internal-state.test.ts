import assert from "node:assert/strict";

/*
 * 규칙: 손님 글은 안의 사정을 설명하지 않는다 — 검색이 막힘 · 검색 한도 · 도구 · 오류 같은 말 대신 결과의 사실 한 줄("이번에는 가격을 확인하지 못했어요."),
 *   앞 차례를 가리키는 말('앞서 안내한 대로')은 쓰지 않고 사실을 다시 말한다.
 * 2026-12-10 손님 대화 점검 13차 18: 하루 검색 수가 남은 계정에 "검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요." · "앞서 안내한 대로 통신판매업 신고는 …"(보이는 차례에 그 안내가 없었다)
 *   · "잠시 뒤에 대행 업체 가격 비교를 다시 찾아 드릴까요?"
 * 구조: 지침 한 문장(STATE_WORDS_RULE — beginner 규칙) + 새어 나오면 손님 글이 되는 한 곳(lib/talk/customer-words.ts customerText ⑫)이 바꾼다. 표는 data/talk/customer-words.json state 한 곳.
 * 칸(실제 AI 0): 13차 실제 글 · 안의 사정 말 × 값 말 있음/없음 · 같은 줄 한 번 · 다시 찾기 문장 · 앞 차례 가리키는 말 · 사업 글은 그대로(헛걸림 없음) · 코드가 쓰는 고정 줄 · 지침
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const words = await import("../lib/talk/customer-words");
  const { customerText, hasInternalState, STATE_LINES, STATE_WORDS_RULE } = words;

  await rule("1) 13차 18 실제 글 — 안의 사정 문장은 결과의 사실 한 줄로 · 앞 차례 가리키는 말은 빠지고 사실은 남는다 · 다시 찾기 문장은 빠진다", () => {
    const said = [
      "검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요. 확인하지 않은 값은 말씀드리지 않을게요.",
      "앞서 안내한 대로 통신판매업 신고는 정부24에서 직접 할 수 있어요. 신고 절차 자체는 무료이고, 신고가 수리되면 매년 등록면허세가 따로 나와요.",
      "주의할 점: 대행료는 업체마다 달라서 계약 전에 면허세 같은 공과금이 따로인지 확인하세요.",
      "잠시 뒤에 대행 업체 가격 비교를 다시 찾아 드릴까요?",
    ].join("\n\n");
    const out = customerText(said);
    assert.ok(out.startsWith(`${STATE_LINES.priceLine} 확인하지 않은 값은 말씀드리지 않을게요.`), out);
    assert.ok(out.includes("\n\n통신판매업 신고는 정부24에서 직접 할 수 있어요."), out);
    assert.doesNotMatch(out, /막혀|앞서 안내|다시 찾아 드릴까요/, out);
    assert.equal(hasInternalState(out), false, out);
  });

  await rule("2) 안의 사정 말 모양 × 값 말 — 값 말이 들었으면 가격 줄, 아니면 일반 줄 · 같은 줄은 한 번", () => {
    const cells: Array<[string, string]> = [
      ["검색이 막혀서 세무사 기장료를 찾지 못했어요.", STATE_LINES.priceLine],
      ["오늘은 검색 한도를 다 써서 비용을 볼 수 없어요.", STATE_LINES.priceLine],
      ["검색이 일시적으로 안 돼서 확인하지 못했어요.", STATE_LINES.line],
      ["도구에서 오류가 나서 신고 절차를 확인하지 못했어요.", STATE_LINES.line],
      ["시스템 오류로 견적을 불러오지 못했어요.", STATE_LINES.priceLine],
      ["에러가 나서 영업시간을 확인하지 못했어요.", STATE_LINES.line],
    ];
    for (const [sentence, fact] of cells) {
      const out = customerText(`${sentence} 다른 방법으로 도와드릴게요.`);
      assert.equal(out, `${fact} 다른 방법으로 도와드릴게요.`, sentence);
    }
    const twice = customerText("검색이 막혀서 가격을 못 봤어요.\n\n검색 한도 때문에 비용도 확인하지 못했어요.");
    assert.equal(twice, STATE_LINES.priceLine, twice);
  });

  await rule("3) 앞 차례를 가리키는 여는 말 — '앞서 안내한 대로' · '앞서 말씀드린 것처럼' · '아까 설명드렸듯이'는 그 말만 빠진다", () => {
    for (const lead of ["앞서 안내한 대로 ", "앞서 말씀드린 것처럼 ", "아까 설명드렸듯이 ", "앞서 말씀드렸듯이, ", "이전에 안내드린 대로 "]) {
      const out = customerText(`${lead}부가세 신고는 1월과 7월에 해요.`);
      assert.equal(out, "부가세 신고는 1월과 7월에 해요.", `${lead}: ${out}`);
    }
  });

  await rule("4) 사업 글은 그대로 — 헛걸림 없음(검색 광고 · 오류 없는 계산 · 도구 추천 · 다시 연락)", () => {
    for (const text of [
      "네이버 검색 광고는 하루 예산을 정해 두고 시작하세요.",
      "손님이 지도에서 검색하면 가게가 위에 나오게 리뷰를 모아 보세요.",
      "포스 기기는 정산 도구로도 쓸 수 있어요.",
      "계산에 틀린 곳이 없는지 한 번 더 보세요.",
      "원하시면 상호 후보를 다시 골라 드릴까요?",
      "앞서 보신 표의 값은 부가세 포함이에요.",
    ]) assert.equal(customerText(text), text, text);
  });

  await rule("5) 코드가 쓰는 고정 줄 · 표의 사실 줄에는 안의 사정 말이 없다 · 지침에 같은 규칙", async () => {
    const tools = await import("../lib/providers/tools");
    const { PRICED_SERVICES } = await import("../lib/providers/services");
    const { TALK_FAIL_TABLE } = await import("../lib/talk/fail-table");
    const { talkSystemPrompt } = await import("../lib/talk/prompt");
    const lines = [
      STATE_LINES.line, STATE_LINES.priceLine,
      ...PRICED_SERVICES.flatMap((row) => [tools.priceTail(row, [], [], ""), tools.priceTail(row, [], [], "", { label: row.label })]),
      ...Object.values(TALK_FAIL_TABLE).map((row) => row.line),
    ];
    for (const line of lines) assert.equal(hasInternalState(line), false, line);
    assert.equal(hasInternalState(STATE_LINES.priceLine), false);
    assert.match(STATE_WORDS_RULE, /search/); assert.match(STATE_WORDS_RULE, /앞서 안내한 대로/);
    assert.ok(talkSystemPrompt({}).includes(STATE_WORDS_RULE), "지침(beginner)에 같은 규칙");
    assert.match(tools.NO_SEARCH_NOTE, /never explain why/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-no-internal-state: all rules passed");
}
void main();
