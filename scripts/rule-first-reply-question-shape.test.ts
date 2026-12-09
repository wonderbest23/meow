import assert from "node:assert/strict";

/*
 * 규칙: 첫마디('○○ 하고 싶어요')에 묻는 가벼운 질문 둘은 읽기 좋은 한 모양 — 번호 줄이 물음표로 끝나고 보기는 괄호 안 ' · '로. 물음표 뒤에 쌍점 · 빗금이 붙지 않는다.
 * 손님 질문은 사업 종류에 맞게 — 가게 · 직접 하는 서비스는 '누가 올지', 물건을 팔 때만 '누구에게 팔지'.
 * 2026-12-09 손님 대화 점검 4차 1~6: '1. 어떤 꽃을 주로 팔고 싶으세요?: 생화 / …' (물음표 + 쌍점, 줄 첫머리 '/') · 네일숍 · 스터디룸에도 '누구에게 팔고 싶으세요?'.
 * 이 모양은 AI 가 쓰는 글이라 지침 한 곳(lib/talk/prompt.ts biz-start)에서 정한다. 실제 AI 0 — 지침 글을 본다(실제 AI 로 확인하지 않았다).
 *   1) biz-start 줄이 모양을 정한다 — 번호 줄 · 물음표로 끝 · 괄호 안 ' · ' 보기 · 물음표 뒤 쌍점 · 빗금 금지
 *   2) 손님 질문은 사업 종류에 맞게 — '누구에게 팔' 한 가지로 묻는 예시가 없고, 가게 · 서비스는 '누가 올지'
 *   3) 지침 안 예시가 스스로 그 모양을 지킨다(예시가 '?:'를 보여 주지 않는다)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { TALK_RULES, talkSystemPrompt } = await import("../lib/talk/prompt");
  const start = TALK_RULES.find((row) => row.id === "biz-start")?.text ?? "";

  await rule("1) biz-start 가 질문 모양을 정한다 — 번호 줄 · 물음표 끝 · 괄호 보기 · '?:' 금지", () => {
    assert.ok(start, "biz-start 줄");
    assert.match(start, /numbered line that ends with its question mark/);
    assert.match(start, /in parentheses separated by " · "/);
    assert.match(start, /never put a colon or a slash right after the question mark/);
  });

  await rule("2) 손님 질문은 사업 종류에 맞게 — 가게 · 서비스는 '누가 올지'", () => {
    assert.doesNotMatch(start, /who they want to sell to/, "물건 파는 말 하나로 묻는 예시");
    assert.match(start, /who will come to them for a shop or a service/);
    assert.match(start, /who will buy from them only when they sell goods/);
  });

  await rule("3) 지침 예시가 그 모양을 지킨다", () => {
    const system = talkSystemPrompt();
    assert.doesNotMatch(system, /[?？]\s*[:：/]/, "지침 어디에도 물음표 뒤 쌍점 · 빗금 예시가 없다");
    const example = start.match(/"(1\. [^"]+)"/)?.[1] ?? "";
    assert.match(example, /^1\. .+\? \(.+ · .+\)$/, `예시: ${example}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-first-reply-question-shape: all rules passed");
}
void main();
