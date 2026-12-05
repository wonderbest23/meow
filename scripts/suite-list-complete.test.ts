import { readFileSync, readdirSync } from "node:fs";
import { EXCLUDED } from "./reliability-exclusions.mjs";

/*
 * 신뢰성 시험 목록이 빠짐없는가(2026-12-05 감사 ④-3 — 목록에 없던 시험 108개).
 *   1) scripts/*.test.ts(x) 는 모두 scripts/reliability-tests.mts 목록에 있거나 scripts/reliability-exclusions.mts 에 까닭과 함께 있다(둘 다는 안 됨)
 *   2) 목록 · 제외표의 이름은 모두 실제 파일이 있다 · 제외 까닭은 한 줄 이상
 *   3) 제외표 줄 수는 기준선(scripts/reliability-exclusions-baseline.json)과 같다 — 늘면 떨어지고, 줄었는데 기준선을 그대로 두어도 떨어진다(내려가기만)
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

/** 제외표 줄 수 견주기 — 늘었으면 '늘었다', 줄었는데 기준선이 그대로면 '낮춰라' */
function exclusionDrift(count: number, baseline: number) {
  if (count > baseline) return `제외표가 늘었다 ${baseline} → ${count} — 시험을 고쳐 목록에 넣는다(제외는 늘리지 않는다)`;
  if (count < baseline) return `제외표가 줄었다 ${baseline} → ${count} — scripts/reliability-exclusions-baseline.json 의 count 를 ${count} 로 낮춘다`;
  return null;
}
const baseline = (JSON.parse(readFileSync(new URL("./reliability-exclusions-baseline.json", import.meta.url), "utf8")) as { count: number }).count;
const drift = exclusionDrift(Object.keys(EXCLUDED).length, baseline);
if (drift) failures.push(drift);
// 스스로 시험: 늘어도 · 줄었는데 그대로여도 잡는다
if (!exclusionDrift(25, 24) || !exclusionDrift(23, 24) || exclusionDrift(24, 24)) failures.push("제외표 기준선 견주기가 망가졌다");

if (failures.length) { console.log(`FAIL suite-list-complete\n     ${failures.join("\n     ")}`); process.exitCode = 1; }
else console.log(`suite-list-complete: 시험 파일 ${files.length}개 = 목록 ${files.filter((n) => listed.has(n)).length} + 제외 ${Object.keys(EXCLUDED).length} — 통과`);
