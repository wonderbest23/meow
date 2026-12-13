import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 — 화면 규칙은 대화 글을 그린 모양이 아니라 보이는 글로 찾는다(2026-12-13 화면 규칙 profile-tabs '고치기를 눌러도 대화에 AI 의 먼저 말이 없어요', #891 ~ #896 모든 PR 검사).
 *   까닭: 말풍선 글은 그릴 때 줄바꿈 묶기(lib/talk/line-breaks.ts — 2026-12-11 22차부터 마지막 짧은 줄 묶기)가 낱말 사이 빈칸을 U+00A0 으로 바꾼다.
 *   손님 화면에는 고치기 먼저 말이 있었지만 규칙이 innerText 에서 '하도록 되어 있어요'(보통 빈칸)를 찾아 '없어요'라고 했다 — 제품이 아니라 검사가 옛 글 모양을 봤다.
 *   보이는 글 함수 seenText 가 제품의 묶음 글자를 모두 되돌리는지는 scripts/rule-screen-text-seen.test.ts 가 본다. 여기는 그 함수를 화면 안에서 쓰는 길과 화면 규칙 폴더 전체를 본다.
 *   1) 그린 글 — 고치기 먼저 말을 말풍선처럼 그리면 보통 빈칸으로는 못 찾는다(묶기가 있는 한 이 칸은 늘 참) · 화면 안 보이는 글(SEEN_TEXT)로는 찾는다
 *   2) 화면 안 함수(SEEN_TEXT) = seenText — 칸마다 같은 답(줄바꿈은 그대로) · 요소가 없으면 빈 글
 *   3) 화면 규칙 폴더(scripts/ui-rules.d) — 화면 글을 innerText · textContent 로 바로 찾지(includes) 않는다. 프로필 3칸 규칙은 보이는 글로 고치기 먼저 말 · 기억 답을 찾는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { lineBreakRuns, BUBBLE_MAX_EM } = await import("../lib/talk/line-breaks");
  const { scheduleEditText } = await import("../lib/talk/profile-view");
  // @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(rule-screen-text-seen.test.ts 와 같다)
  const { seenText, SEEN_TEXT } = await import("./ui-rules-seen-text.mjs");
  const inPage = (typeof SEEN_TEXT === "string" ? new Function(`return ${SEEN_TEXT}`)() : null) as null | ((el: { innerText: string } | null) => string);
  const drawn = (text: string) => text.split("\n\n").map((part) => lineBreakRuns(part, BUBBLE_MAX_EM).map((run) => run.text).join("")).join("\n\n");

  await rule("1) 그린 글 — 고치기 먼저 말은 보통 빈칸으로 못 찾고, 화면 안 보이는 글로는 찾는다", () => {
    const said = scheduleEditText({ name: "오늘 할 일 정리", task: "오늘 할 일 정리해 줘", line: "매일 오전 7시" });
    const shown = drawn(said);
    assert.ok(said.includes("하도록 되어 있어요"), "저장 글에는 보통 빈칸");
    assert.ok(!shown.includes("하도록 되어 있어요") && shown.includes("하도록 되어"), "그린 글은 줄 안 바뀌는 빈칸(마지막 짧은 줄 묶기)");
    assert.ok(inPage, "화면 안 보이는 글 SEEN_TEXT 가 scripts/ui-rules-seen-text.mjs 에 있다");
    assert.ok(inPage!({ innerText: shown }).includes("하도록 되어 있어요"), "보이는 글로는 찾는다");
  });

  await rule("2) 화면 안 함수(SEEN_TEXT)는 seenText 와 칸마다 같은 답", () => {
    assert.ok(inPage, "화면 안 함수가 있다");
    const cells = [
      "하도록 되어 있어요.",
      "7천만 원(⁠5년)",
      "예를 들면\n\n1. 매출 장부\n2. 예약표",
      drawn(scheduleEditText({ name: "주간 보고", task: "이번 주 매출 정리해 줘", line: "매주 월요일 오전 9시" })),
      "",
    ];
    for (const cell of cells) assert.equal(inPage!({ innerText: cell }), seenText(cell), JSON.stringify(cell));
    assert.equal(inPage!({ innerText: cells[2]! }), "예를 들면\n\n1. 매출 장부\n2. 예약표", "줄바꿈은 그대로(번호 줄을 세는 규칙이 있다)");
    assert.equal(inPage!(null), "", "요소가 없으면 빈 글");
  });

  await rule("3) 화면 규칙 폴더는 화면 글을 innerText 그대로 찾지 않는다 · 프로필 3칸은 보이는 글로", () => {
    const dir = new URL("./ui-rules.d/", import.meta.url);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".mjs"))) {
      const source = readFileSync(new URL(file, dir), "utf8");
      assert.doesNotMatch(source, /\.(innerText|textContent)\.includes\(/, `scripts/ui-rules.d/${file} — 보이는 글((SEEN_TEXT)(el) · seenText)로 찾는다`);
    }
    const profile = read("scripts/ui-rules.d/profile-tabs.mjs");
    assert.match(profile, /import \{ SEEN_TEXT \} from "\.\.\/ui-rules-seen-text\.mjs";/, "프로필 3칸이 보이는 글 함수를 쓴다");
    assert.match(profile, /\(\$\{SEEN_TEXT\}\)\(el\)\.includes\(\$\{JSON\.stringify\(EDIT_FIRST\)\}\)/, "고치기 먼저 말을 보이는 글로 기다린다");
    assert.match(profile, /\(\$\{SEEN_TEXT\}\)\(el\)\.includes\(\$\{JSON\.stringify\(expect\)\}\)/, "말 보낸 뒤 기다리는 답(기억 등)도 보이는 글로");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-screen-rule-seen-text: all rules passed");
}
void main();
