import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 답이 끝난 뒤 마지막 말풍선은 입력창에 가리지 않는다: 맨 아래에 붙은 화면은 손님이 위로 올리기 전까지 붙어 있다(2026-12-10 손님 대화 점검 13차 17).
 *   까닭: 우리가 맨 아래로 놓은 뒤 다음 그림 차례에 오는 스크롤 사건이, 그 사이 늘어난 내용(확정 답 다시 감기 · 카드)을 '멀어짐'으로 읽어 붙음을 풀었다.
 *   1) 판정 함수(app/plan/talk/talk-stick.ts) — {가까움 · 내용만 늘어남(작게 · 크게) · 손님이 위로 · 손님이 아래로(붙음 풀린 뒤)} 칸마다
 *   2) 흉내 — 놓기 → 내용 +300px(사건 전) → 사건: 붙음 그대로 · 다시 맨 아래 · 마지막 것 아래끝 ≤ 칸 아래끝
 *   3) 화면 코드 — 스크롤 사건은 이 함수로만 판정 · 놓기는 그리기 전(useLayoutEffect) · 답이 끝난 뒤 두 그림 차례 · 글꼴 · 그림 받음마다 다시 붙임 · 화면 규칙에 '답이 끝난 직후' 상태
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { stickAfterScroll, STICK_NEAR_PX } = await import("../app/plan/talk/talk-stick");
  await rule("1) 판정 칸", () => {
    const base = { scrollHeight: 2000, clientHeight: 600 };
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: false }, "맨 아래");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1400 - STICK_NEAR_PX + 10, pinned: null, stick: false }), { stick: true, repin: false }, "가까우면 붙음");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2300, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: true }, "손님은 그대로 · 내용 +300 → 다시 붙임(13차 17)");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2040, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: false }, "내용 조금 늘어남 → 가까움");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 900, pinned: 1400, stick: true }), { stick: false, repin: false }, "손님이 위로 올림 → 풀림");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1000, pinned: null, stick: false }), { stick: false, repin: false }, "풀린 뒤 조금 내림 → 그대로 풀림");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2300, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: false }), { stick: false, repin: false }, "풀려 있던 화면은 내용이 늘어도 끌어내리지 않는다");
  });

  await rule("2) 흉내 — 놓기 → 사건 전에 내용 +300 → 사건 → 마지막 것이 칸 안", () => {
    const view = { scrollHeight: 2000, clientHeight: 600, scrollTop: 0 };
    let stick = true, pinned: number | null = null;
    const pin = () => { view.scrollTop = view.scrollHeight - view.clientHeight; pinned = view.scrollTop; };
    pin();
    view.scrollHeight += 300; // 확정 답 다시 감김 + 카드(사건 전)
    const next = stickAfterScroll({ ...view, pinned, stick });
    stick = next.stick; if (next.repin) pin();
    assert.equal(stick, true);
    assert.ok(view.scrollHeight - view.scrollTop - view.clientHeight <= 0, "마지막 것 아래끝 ≤ 칸 아래끝");
  });

  await rule("3) 화면 코드 · 화면 규칙", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /stickAfterScroll\(\{/, "스크롤 사건은 판정 함수로");
    assert.doesNotMatch(talk, /stick\.current = node\.scrollHeight - node\.scrollTop - node\.clientHeight < 96/, "위치만 보는 예전 판정 없음");
    assert.match(talk, /useLayoutEffect\(\(\) => \{ const node = thread\.current; if \(node && stick\.current\) pin\(node\); \}/, "놓기는 그리기 전");
    assert.match(talk, /requestAnimationFrame\(\(\) => \{ again\(\); frame = requestAnimationFrame\(again\); \}\)/, "두 그림 차례");
    assert.match(talk, /document\.fonts\?\.ready\.then\(again\)/, "글꼴 준비");
    assert.match(talk, /addEventListener\("load", again, true\)/, "그림 받음");
    const ui = read("scripts/ui-rules.d/talk-bottom-visible.mjs");
    assert.match(ui, /답이 끝난 직후/, "화면 규칙에 답이 끝난 직후 상태");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-talk-stick: all rules passed");
}
void main();
