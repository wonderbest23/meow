import { execFileSync } from "node:child_process";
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
/** 주석(// … · /* … *\/)을 지운 소스 — 따옴표 안의 // 는 그대로. 주석으로 막은 suites.push("…") 는 목록이 아니다(2026-12-05 감사 3차) */
function stripJsComments(src: string) {
  let out = "", i = 0, quote = "";
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (quote) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === quote) quote = ""; i++; continue; }
    if (c === '"' || c === "'" || c === "`") { quote = c; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const end = src.indexOf("*/", i + 2); i = end < 0 ? src.length : end + 2; continue; }
    out += c; i++;
  }
  return out;
}
function listedSuites(source: string) {
  const runner = stripJsComments(source), listed = new Set<string>();
  const block = runner.match(/const suites = \[([\s\S]*?)\];/);
  if (!block) throw new Error("reliability-tests.mts 에서 suites 목록을 못 찾았다");
  for (const m of block[1].matchAll(/"([^"]+)"/g)) listed.add(m[1]);
  for (const m of runner.matchAll(/\bsuites\.push\(([^)]*)\)/g)) for (const n of m[1].matchAll(/"([^"]+)"/g)) listed.add(n[1]);
  return listed;
}
const listed = listedSuites(readFileSync(new URL("./reliability-tests.mts", import.meta.url), "utf8"));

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
// 스스로 시험: 주석으로 막은 suites.push 는 목록이 아니다
{
  const s = listedSuites('const suites = ["a"];\n// suites.push("b");\n/* suites.push("c"); */\nsuites.push("d"); // 끝 "e"');
  if (s.has("b") || s.has("c") || s.has("e") || !s.has("a") || !s.has("d")) failures.push(`주석으로 막은 suites.push 를 목록으로 셌다: ${[...s].join(", ")}`);
}
// main 과 견주기 — 제외표 줄 수는 main 보다 늘 수 없다(기준선을 같이 올려도 떨어진다). CI 에서 main 을 못 읽으면 실패, main 에 제외표가 없으면 처음 들이는 PR
{
  const CI = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  let ref = true;
  try { git(["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]); } catch { ref = false; }
  const mainCount = (text: string) => (stripJsComments(text).match(/EXCLUDED[^=]*=\s*\{([\s\S]*)\};/)?.[1].match(/^\s*"[^"]+"\s*:/gm) ?? []).length;
  if (!ref) { if (CI) failures.push("CI 에서 origin/main 을 읽지 못했다 — 워크플로에서 main 을 받아 와야 한다"); else console.log("경고: origin/main 이 없어 제외표 main 비교를 건너뛴다(CI 에서는 실패)"); }
  else {
    let text: string | null = null;
    try { text = git(["show", "origin/main:scripts/reliability-exclusions.mts"]); } catch { text = null; }
    // main 목록에서 돌던 시험을 제외표로 옮길 수 없다(목록에서 빼서 빠져나가는 길 막기)
    let mainRunner: string | null = null;
    try { mainRunner = git(["show", "origin/main:scripts/reliability-tests.mts"]); } catch { mainRunner = null; }
    if (mainRunner) { const was = listedSuites(mainRunner), moved = Object.keys(EXCLUDED).filter((n) => was.has(n)); if (moved.length) failures.push(`main 목록에서 돌던 시험을 제외표로 옮겼다: ${moved.join(", ")} — 목록에 두고 고친다`); }
    if (text === null) console.log("제외표: main 에 없음 — 처음 들이는 PR(비교 없이 통과)");
    else if (Object.keys(EXCLUDED).length > mainCount(text)) failures.push(`제외표가 main 보다 늘었다 ${mainCount(text)} → ${Object.keys(EXCLUDED).length} — 기준선을 올려 빠져나갈 수 없다`);
  }
  if (mainCount(readFileSync(new URL("./reliability-exclusions.mts", import.meta.url), "utf8")) !== Object.keys(EXCLUDED).length) failures.push("제외표 세기가 실제 줄 수와 다르다");
  if (mainCount('export const EXCLUDED: Record<string, string> = {\n  "a": "x",\n  // "b": "y",\n  "c": "z",\n};') !== 2) failures.push("main 제외표 세기가 망가졌다");
}

if (failures.length) { console.log(`FAIL suite-list-complete\n     ${failures.join("\n     ")}`); process.exitCode = 1; }
else console.log(`suite-list-complete: 시험 파일 ${files.length}개 = 목록 ${files.filter((n) => listed.has(n)).length} + 제외 ${Object.keys(EXCLUDED).length} — 통과`);
