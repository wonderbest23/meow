import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/*
 * 화면 파일("use client")에서 가져오기 사슬을 따라가도 서버 전용 파일("server-only" · *.server.ts)에 닿지 않는다.
 * "use server" 파일(서버 동작)은 경계라 그 뒤는 보지 않는다. 닿으면 Turbopack 빌드가 깨진다(2026-12-05 #624: 화면 → 알림 규칙 → 단계 안내 → 계획 저장 → server-only). 타입만 가져오기(import type)는 빌드에 남지 않아 따라가지 않는다.
 */
const ROOT = join(import.meta.dirname, "..");
const DIRS = ["app", "components", "lib"];
const files: string[] = [];
const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (name === "node_modules" || name.startsWith(".")) continue; if (statSync(path).isDirectory()) walk(path); else if (/\.(ts|tsx)$/.test(name)) files.push(path); } };
for (const dir of DIRS) if (existsSync(join(ROOT, dir))) walk(join(ROOT, dir));
const source = new Map<string, string>();
const read = (path: string) => { if (!source.has(path)) source.set(path, readFileSync(path, "utf8")); return source.get(path)!; };
const serverOnly = (path: string) => /\.server\.tsx?$/.test(path) || /^\s*import\s+["']server-only["'];?/m.test(read(path));
const resolve = (from: string, spec: string): string | null => {
  if (!spec.startsWith(".")) return null;
  const base = join(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  return null;
};
const imports = (path: string): string[] => {
  const text = read(path).replace(/\/\*[\s\S]*?\*\//g, "");
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm)) if (!m[1]) out.push(m[2]);
  // import("x").Type 는 타입 자리(빌드에 남지 않는다) — 값으로 부르는 import("x") 만
  for (const m of text.matchAll(/import\(\s*["']([^"']+)["']\s*\)(?!\.[A-Z])/g)) out.push(m[1]);
  return out;
};
const clients = files.filter((path) => /^\s*["']use client["']/.test(read(path)));
assert.ok(clients.length > 20, `화면 파일 ${clients.length}`);
const bad: string[] = [];
for (const start of clients) {
  const seen = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const file = queue.shift()!;
    if (file !== start && serverOnly(file)) {
      const chain: string[] = []; let at: string | null = file; while (at) { chain.unshift(relative(ROOT, at)); at = seen.get(at) ?? null; }
      bad.push(chain.join(" → "));
      break;
    }
    // "use server" 파일(서버 동작)은 화면이 불러도 서버에서만 돈다 — 그 뒤는 따라가지 않는다
    if (file !== start && /^\s*["']use server["']/.test(read(file))) continue;
    for (const spec of imports(file)) { const next = resolve(file, spec); if (next && !seen.has(next)) { seen.set(next, file); queue.push(next); } }
  }
}
assert.deepEqual(bad, [], `화면 파일이 서버 전용 파일에 닿는다:\n${bad.join("\n")}`);
console.log(`client-server-only: 화면 파일 ${clients.length}개 통과`);
