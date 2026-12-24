import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 대화 맨 아래의 모든 글(마지막 말풍선 밑 작은 줄까지)은 입력창 위로 실측 사이(talk/bubble.toComposer — lib/measured/registry.json)만큼 떨어져 보인다.
 *   2026-12-10 손님 대화 점검 6차 17: 맨 아래까지 내려도 마지막 말풍선 밑 한 줄이 입력창 뒤에 반쯤 가렸다.
 *   소스 쪽(이 시험 · PR 마다):
 *     1) 대화 줄 .lines 아래 여백 = 정본 표의 toComposer(숫자를 시험에 적지 않는다)
 *     2) 대화 줄 안 부품(말풍선 · 덩어리 · 카드)의 CSS 에 아래로 빠져나가는 음수 아래 여백이 없다(줄 상자 밖으로 내려가면 스크롤 끝에서 입력창 뒤에 남는다)
 *     3) 화면 규칙(scripts/ui-rules.d/talk-bottom-visible.mjs)이 마지막 것의 상자만이 아니라 그 안 가장 아래 글까지 재고, 사이를 정본 표에서 읽는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { mv } = await import("../lib/measured/index.mjs") as { mv: (id: string) => number };
  const gap = mv("talk/bubble.toComposer");

  await rule("1) .lines 아래 여백 = 정본 표 toComposer", () => {
    assert.ok(Number.isFinite(gap) && gap > 0, `정본 표 값 ${gap}`);
    const lines = /^\.lines \{([^}]*)\}/m.exec(read("app/plan/talk/talk.module.css"))?.[1] ?? "";
    const padding = /padding:\s*([^;]+);/.exec(lines)?.[1]?.trim().split(/\s+(?![^(]*\))/) ?? [];
    assert.equal(padding[2], `${gap}px`, `.lines 아래 여백 ${padding.join(" ")}`);
  });

  await rule("2) 대화 줄 부품 CSS 에 아래로 빠져나가는 음수 아래 여백 없음", () => {
    for (const file of ["app/plan/talk/talk.module.css", "app/plan/talk/thinking.module.css", "app/plan/talk/apply-card.module.css", "components/talk-compare-card.module.css"]) {
      const css = read(file);
      assert.doesNotMatch(css, /margin-bottom:\s*-/, `${file}: margin-bottom 음수`);
      for (const [, value] of css.matchAll(/(?:^|[;{\s])margin:\s*([^;}]+)/g)) {
        const parts = value.trim().split(/\s+/);
        const bottom = parts.length >= 3 ? parts[2] : parts[0];
        assert.ok(!/^-/.test(bottom ?? ""), `${file}: margin ${value} 아래가 음수`);
      }
    }
  });

  await rule("3) 화면 규칙이 가장 아래 글까지 재고 사이를 정본 표에서 읽는다", () => {
    const ui = read("scripts/ui-rules.d/talk-bottom-visible.mjs");
    assert.match(ui, /mv\("talk\/bubble\.toComposer"\)/);
    assert.match(ui, /last\.querySelectorAll\("\*"\)/, "마지막 것 안의 모든 글을 본다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-talk-bottom-clear: all rules passed");
}
void main();
