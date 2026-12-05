import { readFileSync, readdirSync } from "node:fs";
import { EXCLUDED } from "./reliability-exclusions.mjs";

/*
 * 신뢰성 시험 목록이 빠짐없는가(2026-12-05 감사 ④-3 — 목록에 없던 시험 108개).
 *   1) scripts/*.test.ts(x) 는 모두 scripts/reliability-tests.mts 목록에 있거나 scripts/reliability-exclusions.mts 에 까닭과 함께 있다(둘 다는 안 됨)
 *   2) 목록 · 제외표의 이름은 모두 실제 파일이 있다 · 제외 까닭은 한 줄 이상
 * 새 시험 파일을 만들면 목록(suites)에 넣는다. PR 마다 돌 수 없는 까닭이 있으면 제외표에 적는다.
 */
const dir = new URL("./", import.meta.url);
const files = readdirSync(dir).filter((name) => /\.test\.tsx?$/.test(name)).map((name) => name.replace(/\.test\.tsx?$/, ""));
const runner = readFileSync(new URL("./reliability-tests.mts", import.meta.url), "utf8");
const listed = new Set<string>();
const block = runner.match(/const suites = \[([\s\S]*?)\];/);
if (!block) throw new Error("reliability-tests.mts 에서 suites 목록을 못 찾았다");
for (const m of block[1].matchAll(/"([^"]+)"/g)) listed.add(m[1]);
for (const m of runner.matchAll(/suites\.push\(([\s\S]*?)\);/g)) for (const n of m[1].matchAll(/"([^"]+)"/g)) listed.add(n[1]);

const failures: string[] = [];
const missing = files.filter((name) => !listed.has(name) && !EXCLUDED[name]);
if (missing.length) failures.push(`목록에도 제외표에도 없는 시험 ${missing.length}개: ${missing.join(", ")}`);
const both = files.filter((name) => listed.has(name) && EXCLUDED[name]);
if (both.length) failures.push(`목록과 제외표에 둘 다: ${both.join(", ")}`);
const ghost = [...listed, ...Object.keys(EXCLUDED)].filter((name) => !files.includes(name));
if (ghost.length) failures.push(`파일이 없는 이름: ${ghost.join(", ")}`);
const noReason = Object.entries(EXCLUDED).filter(([, why]) => typeof why !== "string" || why.trim().length < 10).map(([name]) => name);
if (noReason.length) failures.push(`제외 까닭이 없다: ${noReason.join(", ")}`);

if (failures.length) { console.log(`FAIL suite-list-complete\n     ${failures.join("\n     ")}`); process.exitCode = 1; }
else console.log(`suite-list-complete: 시험 파일 ${files.length}개 = 목록 ${files.filter((n) => listed.has(n)).length} + 제외 ${Object.keys(EXCLUDED).length} — 통과`);
