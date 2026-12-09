import assert from "node:assert/strict";

/*
 * 규칙: 사업과 상관없는 추천 · 일반 질문(영화 · 레시피 · 여행 · 게임)은 웹을 찾아 답하더라도 '맡긴 일'이 아니라 벗어난 말이다 — 짧게 답하고 사업으로 잇는 한 줄을 붙인다.
 * 2026-12-09 손님 대화 점검 4차 22: '주말에 볼 만한 영화 추천해 주세요' → 웹 검색으로 영화만 답하고 사업으로 잇는 말이 없었다.
 * 까닭은 지침끼리 부딪친 것 — 돌리기 줄(GENERAL_STEER)은 '조회(looking something up)는 맡긴 일이라 그 줄 없음'이라 했고, 웹 검색 줄(TALK_WEB_SEARCH_RULE)은 '추천은 web_search 로 답한다'고 했다.
 * 그래서 추천 · 일반 질문은 웹 검색을 쓰더라도 벗어난 말이라고 돌리기 줄 한 곳에 적는다. 손님 말을 코드가 가르지 않는다는 원칙(scripts/rule-talk-steers-to-business.test.ts ③)은 그대로 — 판단은 AI.
 * 실제 AI 0 — 지침 글을 본다(실제 AI 로 확인하지 않았다).
 *   1) 돌리기 줄 — 추천 · 일반 질문은 웹을 찾아 답해도 벗어난 말이고, 짧게 답한 뒤 그 한 줄을 붙인다
 *   2) 부딪침 없음 — 웹 검색이 붙은 차례의 지침에 두 줄이 함께 있고, 웹 검색 줄은 '그 한 줄 없이'를 말하지 않는다 · 돌리기 줄은 지침에 한 번
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { GENERAL_STEER, TALK_WEB_SEARCH_RULE, talkSystemPrompt } = await import("../lib/talk/prompt");

  await rule("1) 추천 · 일반 질문은 웹을 찾아 답해도 벗어난 말 — 짧게 답하고 한 줄", () => {
    assert.match(GENERAL_STEER, /A recommendation or a general question about something with nothing to do with a business[^.]*is a drift, not a job, even when you search the web to answer it/);
    assert.match(GENERAL_STEER, /answer it briefly and add the line/);
    // 그 문장은 '맡긴 일은 그 줄 없음' 뒤에 와서 예외를 좁힌다
    assert.ok(GENERAL_STEER.indexOf("is a drift, not a job") > GENERAL_STEER.indexOf("which you simply do, with no such line"), "맡긴 일 예외 뒤에서 좁힌다");
  });

  await rule("2) 웹 검색이 붙은 차례 — 두 줄이 함께 · 웹 검색 줄은 '한 줄 없이'를 말하지 않는다 · 돌리기 줄은 한 번", () => {
    const system = talkSystemPrompt() + TALK_WEB_SEARCH_RULE;
    assert.equal(system.split(GENERAL_STEER).length - 1, 1, "돌리기 줄은 지침에 한 번");
    assert.match(TALK_WEB_SEARCH_RULE, /recommendation/, "웹 검색 줄은 추천을 검색으로 답하라고 한다(그대로)");
    assert.doesNotMatch(TALK_WEB_SEARCH_RULE, /no (?:such )?line|without (?:the|a) line|do not (?:add|tie)|never (?:add|tie)/i, "웹 검색 줄이 돌리기 한 줄을 막지 않는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-steer-recommendations: all rules passed");
}
void main();
