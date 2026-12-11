import assert from "node:assert/strict";

/*
 * 규칙: 목록 줄('N. 이름: 설명' · '- 이름: 설명')의 이름이 이미 ': '를 품으면(제목 '도그 스타: 마지막 희망') 구분 ':' 뒤에서 줄을 바꾼다 —
 *   이름이 제 줄을 차지해 ':'가 한 줄에 잇달지 않는다. 구분은 줄의 마지막 ': '. 글자 · 부호는 그대로(빈칸 → 줄바꿈만 — scripts/rule-text-letters-kept.test.ts 가 부호까지 견준다).
 *   ': '가 하나뿐인 줄 · 목록이 아닌 줄은 그대로. 두 번 해도 같다.
 *   줄표(' — ') · 따옴표가 아니라 줄바꿈인 까닭: 손님 글이 되는 길은 빈칸 · 줄바꿈 말고는 부호를 바꾸지 않는다(위 시험).
 * 2026-12-11 손님 대화 점검 29차 22: "2. 도그 스타: 마지막 희망: 묵직한 SF를 찾을 때 어울려요."
 * 칸(실제 AI 0): 29차 줄 · 짱구 극장판 줄 그대로 / 번호 · 괄호 번호 · 글머리 · 들여쓰기 / ': ' 하나 · 셋 / 목록 아닌 줄 · 설명이 번호로 시작 /
 *   손님 글이 되는 한 곳(customerText)을 지남 / 두 번
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 빈칸 · 줄바꿈만 뺀 글(부호는 남는다 — rule-text-letters-kept 와 같은 견줌) */
const letters = (text: string) => text.replace(/\s+/g, "");
/** 한 줄에 ':'가 둘 이상인 목록 줄 */
const doubled = (text: string) => text.split("\n").some((line) => /^[ \t]*(?:\d{1,2}[.)]|[-•])[ \t]/.test(line) && line.split(": ").length >= 3);

const ROUND29 = "2. 도그 스타: 마지막 희망: 묵직한 SF를 찾을 때 어울려요.";
const SHIN = "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스: 12월 3일 개봉했고, 가족이 함께 보기 좋아요.";

async function main() {
  const { listTitleSeparator, LIST_NAME_SEPARATOR } = await import("../lib/talk/list-items");
  const { customerText } = await import("../lib/talk/customer-words");

  await rule("1) 29차 22 · 짱구 줄 그대로 — 이름은 제 줄(구분 ':' 뒤 줄바꿈) · 이름 속 ':'는 그대로 · 글자 · 부호 그대로", () => {
    assert.equal(LIST_NAME_SEPARATOR, ":\n");
    assert.equal(listTitleSeparator(ROUND29), "2. 도그 스타: 마지막 희망:\n묵직한 SF를 찾을 때 어울려요.");
    assert.equal(listTitleSeparator(SHIN), "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스:\n12월 3일 개봉했고, 가족이 함께 보기 좋아요.");
    for (const line of [ROUND29, SHIN]) { assert.equal(letters(listTitleSeparator(line)), letters(line)); assert.ok(!doubled(listTitleSeparator(line))); }
  });

  await rule("2) 목록 꼴마다 — 번호 · 괄호 번호 · 글머리 · 들여쓰기 · 이름에 ':' 둘", () => {
    assert.equal(listTitleSeparator("- 아바타: 불과 재: 3위예요."), "- 아바타: 불과 재:\n3위예요.");
    assert.equal(listTitleSeparator("  3) 가: 나: 다: 설명이에요."), "  3) 가: 나: 다:\n설명이에요.");
    assert.equal(listTitleSeparator("• 미션: 파이널: 액션이에요."), "• 미션: 파이널:\n액션이에요.");
  });

  await rule("3) 그대로인 줄 — ': ' 하나 · 목록 아님 · 이미 줄표 · 빈 글 · 시각 · 설명이 번호로 시작", () => {
    for (const line of ["1. 일반경영안정자금: 한도 7천만 원, 연 4.72%예요.", "주의할 점: 예산이: 다 나가면 마감해요.", "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스 — 12세 이상, 105분이에요.", "", "2. 상영 10:30 · 13:00: 두 번이에요.", "1. 가: 나: 2. 다음이에요."]) assert.equal(listTitleSeparator(line), line);
  });

  await rule("4) 손님 글이 되는 한 곳(customerText)을 지난다 · 다른 줄 · 문단은 그대로 · 두 번 해도 같다", () => {
    const reply = `이번 주말에 볼 만한 영화예요.\n\n${SHIN}\n${ROUND29}\n3. 위키드: 포 굿: 노래를 좋아하시면 어울려요.\n\n원하시면 상영 시간도 찾아 드릴게요.`;
    const out = customerText(reply);
    assert.ok(out.includes("2. 도그 스타: 마지막 희망:\n묵직한 SF를 찾을 때 어울려요."), out);
    assert.ok(out.includes("3. 위키드: 포 굿:\n노래를 좋아하시면 어울려요."), out);
    assert.ok(out.startsWith("이번 주말에 볼 만한 영화예요.\n\n"), out);
    assert.ok(!doubled(out), out);
    assert.equal(letters(out), letters(reply));
    assert.equal(customerText(out), out, "두 번 해도 같다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-list-title-colon: all rules passed");
}
void main();
