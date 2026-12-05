import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

/*
 * 화면 규칙 파일이 모두 읽힌다 — 두 PR 을 합치면 글자로는 충돌 없이 같은 import 가 두 줄 생겨(SyntaxError) 화면 규칙이 통째로 죽었다(#681 + #682).
 * 화면 규칙은 운영 빌드 뒤에야 돌아 늦게 알게 되므로, 크롬 없이 PR 마다 미리 잡는다.
 *   a) scripts/ui-rules*.mjs · scripts/ui-rules.d/*.mjs 모두 `node --check` 통과(같은 이름 두 번 선언 · 문법 오류)
 *   b) ui-rules.mjs(실행 본체)를 뺀 나머지는 실제로 불러와진다(없는 이름 import · 경로 오류)
 */
const root = new URL("..", import.meta.url);
const files = [
  ...readdirSync(new URL("scripts/", root)).filter((f) => /^ui-rules.*\.mjs$/.test(f)).map((f) => `scripts/${f}`),
  ...readdirSync(new URL("scripts/ui-rules.d/", root)).filter((f) => f.endsWith(".mjs")).map((f) => `scripts/ui-rules.d/${f}`),
];
assert.ok(files.length > 10, `화면 규칙 파일을 찾지 못함(${files.length})`);
const failures: string[] = [];
for (const file of files) {
  const check = spawnSync(process.execPath, ["--check", file], { cwd: root, encoding: "utf8" });
  if (check.status !== 0) { failures.push(`${file}: ${(check.stderr.split("\n").find((l) => /Error/.test(l)) ?? check.stderr).trim()}`); continue; }
  if (file === "scripts/ui-rules.mjs") continue;
  const load = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(new URL(file, root).href)});`], { cwd: root, encoding: "utf8", timeout: 30000 });
  if (load.status !== 0) failures.push(`${file}: ${(load.stderr.split("\n").find((l) => /Error/.test(l)) ?? load.stderr).trim()}`);
}
for (const f of failures) console.log(`FAIL ${f}`);
assert.equal(failures.length, 0, `화면 규칙 파일 ${failures.length}개가 읽히지 않음`);
console.log(`ok   화면 규칙 파일 ${files.length}개 모두 읽힘`);
