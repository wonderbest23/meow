import { readFileSync, readdirSync, statSync } from "node:fs";

/*
 * 합성 미리보기가 켜는 스위치가 빠짐없는가(2026-12-05 감사 ④-7).
 *   코드(app · lib · components · middleware.ts)에 나오는 *_ENABLED 는 모두 scripts/preview/env.sh 에 있거나
 *   scripts/preview/switches-not-in-preview.json 에 까닭과 함께 있다. 둘 다면 떨어진다 · 코드에 없는 이름이 표에 남아도 떨어진다.
 * 새 스위치를 만들면 env.sh 에 켜서 화면 규칙이 보게 하거나, 켜지 않는 까닭을 json 에 적는다.
 */
const root = new URL("../", import.meta.url);
const SWITCH = /\b[A-Z][A-Z0-9_]*_ENABLED\b/g;
const found = new Map<string, string>();
function walk(rel: string) {
  const url = new URL(rel, root);
  const st = statSync(url);
  if (st.isDirectory()) { for (const name of readdirSync(url)) if (name !== "node_modules" && !name.startsWith(".")) walk(`${rel}/${name}`); return; }
  if (!/\.(ts|tsx|mts|mjs|js)$/.test(rel)) return;
  for (const m of readFileSync(url, "utf8").matchAll(SWITCH)) if (!found.has(m[0])) found.set(m[0], rel);
}
for (const rel of ["app", "lib", "components", "middleware.ts"]) { try { walk(rel); } catch { /* 없는 길 */ } }

const env = readFileSync(new URL("scripts/preview/env.sh", root), "utf8");
const inEnv = new Set([...env.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*_ENABLED)=/gm)].map((m) => m[1]));
const excluded = (JSON.parse(readFileSync(new URL("scripts/preview/switches-not-in-preview.json", root), "utf8")) as { switches: Record<string, string> }).switches;

const failures: string[] = [];
const missing = [...found].filter(([name]) => !inEnv.has(name) && !excluded[name]).map(([name, at]) => `${name}(${at})`);
if (missing.length) failures.push(`env.sh 에도 까닭 표에도 없는 스위치: ${missing.join(", ")}`);
const both = [...inEnv].filter((name) => excluded[name]);
if (both.length) failures.push(`env.sh 와 까닭 표에 둘 다: ${both.join(", ")}`);
const stale = Object.keys(excluded).filter((name) => !found.has(name));
if (stale.length) failures.push(`코드에 없는 스위치가 까닭 표에 남음: ${stale.join(", ")}`);
const noReason = Object.entries(excluded).filter(([, why]) => typeof why !== "string" || why.trim().length < 8).map(([name]) => name);
if (noReason.length) failures.push(`까닭이 없다: ${noReason.join(", ")}`);

if (failures.length) { console.log(`FAIL preview-switches\n     ${failures.join("\n     ")}`); process.exitCode = 1; }
else console.log(`preview-switches: 스위치 ${found.size}개 = 미리보기에서 켬 ${[...found.keys()].filter((n) => inEnv.has(n)).length} + 까닭 ${Object.keys(excluded).length} — 통과`);
