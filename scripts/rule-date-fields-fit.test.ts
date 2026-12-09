import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: 날짜 · 시각 칸은 좁은 휴대폰 시트 폭 안에 든다 — 2026-12-10 손님 대화 점검 6차: 375px 신청 시트의 '시작일' 칸이 오른쪽으로 넘쳤다(아이폰 사파리의 날짜 칸 고유 최소 폭).
 *   소스 쪽(이 시험 · PR 마다): 칸 모양의 한 곳 components/app-field.module.css 가 모든 날짜 · 시각 type 에 appearance none · min-width 0 · max-width 100% 를 건다.
 *   날짜 칸은 모두 그 부품(TextField)으로 그린다 — 맨 <input type="date"> 를 따로 쓰지 않는다. 화면 쪽(크롬 375 · 412): scripts/ui-rules.d/date-fields-fit.mjs
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const TYPES = ["date", "time", "datetime-local", "month", "week"];

async function main() {
  await rule("1) 입력칸 한 곳이 모든 날짜 · 시각 type 의 폭을 부모에 묶는다", () => {
    const css = read("components/app-field.module.css");
    const block = css.split("\n").find((line) => /\[type=date\]/.test(line) && !/::-webkit/.test(line));
    assert.ok(block, "app-field.module.css 에 [type=date] 규칙이 없다");
    for (const type of TYPES) assert.ok(block!.includes(`[type=${type}]`), `[type=${type}] 빠짐`);
    for (const decl of ["appearance:none", "-webkit-appearance:none", "min-width:0", "max-width:100%", "width:100%"]) assert.ok(block!.replace(/\s+/g, "").includes(decl.replace(/\s+/g, "")), `${decl} 빠짐: ${block}`);
  });

  await rule("2) 날짜 · 시각 칸은 모두 TextField 로 — 맨 <input type=date …> 없음(app · components)", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(join(root, dir))) { if (name === "node_modules" || name.startsWith(".")) continue; const path = join(dir, name); if (statSync(join(root, path)).isDirectory()) walk(path); else if (/\.tsx$/.test(name)) files.push(path); } };
    walk("app"); walk("components");
    const raw = new RegExp(`<input\\b[^>]*\\btype=["{]?["']?(?:${TYPES.join("|")})["']`, "g");
    const hits = files.flatMap((file) => (read(file).match(raw) ?? []).map((hit) => `${file}: ${hit.slice(0, 60)}`));
    assert.deepEqual(hits, [], hits.join("\n"));
  });

  await rule("3) 신청서 날짜 칸(lib/apply/fields.ts date)이 TextField 로 그려지고, 화면 규칙이 그 시트를 연다", () => {
    assert.match(read("lib/apply/fields.ts"), /date: \{ type: "date" \}/);
    assert.match(read("app/plan/talk/TalkApply.tsx"), /<TextField [^>]*type=\{FIELD_INPUT\[field\.type\]\.type\}/);
    assert.match(read("app/dev/talk-cards/TalkCardsFixture.tsx"), /data-card-fixture="apply-office"/);
    assert.match(read("scripts/ui-rules.d/date-fields-fit.mjs"), /apply-office/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-date-fields-fit: all rules passed");
}
void main();
