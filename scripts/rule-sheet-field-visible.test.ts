import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: 시트의 글 칸은 넣는 동안 보인다 — 커서가 있는 칸은 시트의 보이는 자리(위 끝 ~ 아래에 붙은 띠 위 · 자판 위) 안에 놓인다.
 *   2026-12-23 운영 앱: 신청서의 휴대폰 칸을 누르자 자판이 올라와, 아래에 붙은 [신청하기] 띠가 칸을 덮었다.
 *   한 곳: components/use-sheet-field-visible.ts(시트 부품 components/talk-sheet.tsx 가 부른다). 진짜 크롬 장면: scripts/ui-rules.d/sheet-field-not-covered.mjs. 칸(실제 AI 0):
 *   1) 띠 밑(자리 아래)에 걸친 칸 → 칸 아래 끝이 자리 아래 끝에서 틈만큼 위로 오게 내린다
 *   2) 자리 위로 나간 칸 → 칸 위 끝이 자리 위 끝에서 틈만큼 아래로 오게 올린다
 *   3) 이미 자리 안인 칸 → 움직이지 않는다
 *   4) 자리보다 큰 칸 → 위 끝을 맞춘다(치는 첫 줄이 보인다)
 *   5) 시트 부품이 이 길을 부른다 · 화면 규칙 파일이 있다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

async function main() {
  const mod = await import("../components/use-sheet-field-visible") as Record<string, unknown>;
  const by = mod.scrollToShow as ((field: { top: number; bottom: number }, room: { top: number; bottom: number }, gap?: number) => number);
  const room = { top: 100, bottom: 400 }, gap = 8;
  // 옮긴 뒤의 칸 자리
  const after = (field: { top: number; bottom: number }) => { const d = by(field, room, gap); return { top: field.top - d, bottom: field.bottom - d, d }; };

  await rule("1) 띠 밑에 걸친 칸은 띠 위로", () => {
    assert.equal(typeof by, "function", "components/use-sheet-field-visible.ts scrollToShow");
    for (const field of [{ top: 380, bottom: 428 }, { top: 420, bottom: 468 }, { top: 353, bottom: 401 }]) {
      const now = after(field);
      assert.ok(now.d > 0, "아래로 스크롤");
      assert.equal(now.bottom, room.bottom - gap);
    }
  });
  await rule("2) 자리 위로 나간 칸은 아래로", () => {
    const now = after({ top: 60, bottom: 108 });
    assert.ok(now.d < 0);
    assert.equal(now.top, room.top + gap);
  });
  await rule("3) 자리 안인 칸은 그대로", () => {
    for (const field of [{ top: 108, bottom: 156 }, { top: 200, bottom: 248 }, { top: 344, bottom: 392 }]) assert.equal(by(field, room, gap), 0);
  });
  await rule("4) 자리보다 큰 칸은 위 끝을 맞춘다", () => {
    const now = after({ top: 300, bottom: 700 });
    assert.equal(now.top, room.top + gap);
  });
  await rule("5) 시트 부품이 부른다 · 화면 규칙이 있다", () => {
    assert.match(read("components/talk-sheet.tsx"), /useSheetFieldVisible\(ref, open\)/);
    const screen = read("scripts/ui-rules.d/sheet-field-not-covered.mjs");
    assert.match(screen, /underBar/);
    assert.match(screen, /preventScroll: true/);
  });

  if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); }
  console.log("\n모두 통과");
}
main();
