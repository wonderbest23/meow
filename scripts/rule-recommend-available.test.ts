import assert from "node:assert/strict";

/*
 * 규칙: 추천을 부탁받으면 물은 때 · 곳 · 조건에 지금 맞는 것 두세 개(한 줄씩). 첫 검색에 하나뿐이면 한 번 더 찾는다.
 *   맞지 않거나(아직 안 나옴 · 끝남 · 다 팔림 · 다른 곳) 확인하지 못한 것으로 답을 채우지 않는다 — 눈에 띄는 것 하나만 짧은 한 마디.
 * 2026-12-11 손님 대화 점검 29차 22: 물은 때(그 주말)에 맞는 출처가 아닌 지난 글로 추천했다 — 물은 때의 출처 · 더 오래된 출처면 그 날짜를 밝힌다.
 * 2026-12-11 손님 대화 점검 28차 22: "주말에 볼 만한 영화 추천해 주세요"에 실제로 고를 수 있는 것은 하나뿐이고, 나머지는 그 주말에 볼 수 없는 것 ·
 *   개봉일을 확인하지 못한 것으로 채웠다.
 * 땜질이 아니라 지침 한 곳(lib/talk/prompt.ts GENERAL_RECOMMEND)의 일반 규칙 — 주제 낱말 · 손님에게 옮길 한국어 문장이 없다. 실제 AI 0원(지침 글을 본다).
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const count = (text: string, part: string) => text.split(part).length - 1;

async function main() {
  const prompt = await import("../lib/talk/prompt") as typeof import("../lib/talk/prompt") & { GENERAL_RECOMMEND?: string };
  const optional = await import("../lib/talk/plan-optional");
  const { promiseConflicts } = await import("../lib/agent/press-promise");
  const text = prompt.GENERAL_RECOMMEND ?? "";
  const ids = prompt.TALK_RULES.map((item) => item.id);
  const system = prompt.talkSystemPrompt();

  await rule("1) 한 곳 — 규칙 표에 한 줄 · 지침에 한 번 · 운영 길(옵션 모드)도 같은 지침", () => {
    assert.ok(text.length > 0, "lib/talk/prompt.ts GENERAL_RECOMMEND");
    assert.equal(ids.filter((id) => id === "recommend").length, 1);
    assert.equal(prompt.TALK_RULES.find((item) => item.id === "recommend")!.text, text);
    assert.equal(count(system, text), 1, "지침에 한 번");
    assert.equal(prompt.talkSystemPrompt({ rules: optional.planOptionalRules() }), system, "옵션 모드 지침 = 기본 지침");
  });

  await rule("2) 원칙 — 두세 개 · 물은 때 · 곳 · 조건에 맞는 것 · 하나뿐이면 한 번 더 찾기 · 맞지 않거나 확인 못 한 것으로 채우지 않기(한 마디 하나까지)", () => {
    for (const must of [
      /give two or three options that are really available for what they asked/,
      /the time, the place and any condition they named/,
      /one short line each/,
      /If your first search turns up only one that fits, search once more before you answer/,
      /Do not fill the answer with options that do not fit what they asked[^.]*or that you could not confirm/,
      /at most one short clause may mention a single notable one of those/,
      /If after the second search only one still fits, say so plainly in one line/,
      // 29차 22: 물은 때가 있는 추천은 그때의 출처 · 출처가 더 오래됐으면 그 날짜를 밝힌다(주제 낱말 없이)
      /When the question is tied to a time[^.]*use a source written for that time/,
      /if the newest source you found is older than that, say so plainly and give its date/,
    ]) assert.match(text, must);
    assert.match(text, /Business ideas are not this/, "사업 아이디어는 biz-ideas 줄");
  });

  await rule("3) 일반 규칙 — 주제 낱말 · 한국어 문장 · 숫자 날짜 없음", () => {
    for (const word of ["영화", "film", "movie", "cinema", "극장", "맛집", "restaurant", "book", "책", "concert", "공연", "game", "게임", "주말", "weekend", "개봉", "release"]) assert.ok(!new RegExp(`\\b${word}\\b|${/[가-힣]/.test(word) ? word : "(?!)"}`, "i").test(text), `주제 낱말(${word})`);
    assert.ok(!/[가-힣]/.test(text), "손님에게 그대로 옮길 한국어 문장을 박지 않는다");
    assert.ok(!/\d/.test(text), "숫자 · 날짜 없음");
  });

  await rule("4) 안전 — 누가 누르나 약속과 어긋나지 않고, 돌리기 · 웹 검색 줄은 그대로 한 번씩", () => {
    assert.deepEqual(promiseConflicts(text), []);
    assert.equal(count(system, prompt.GENERAL_STEER), 1);
    assert.equal(ids[ids.indexOf("steer") + 1], "recommend", "돌리기 줄 바로 뒤");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-recommend-available: all rules passed");
}
void main();
