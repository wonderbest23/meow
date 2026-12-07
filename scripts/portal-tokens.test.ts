/*
 * 포털 · 대화상자 화면은 색 토큰을 스스로 입는다 — body 에 붙는 화면(createPortal)은 .tokens/.theme 범위 밖이라
 * CSS 의 var(--ui-*) 가 비어 바탕이 투명해진다(2026-12-05 앱 알림 묻기 화면이 대화 위에 투명하게 떠 아래 단추를 막음).
 * 규칙: createPortal 을 쓰는 .tsx 가 가져오는 CSS 모듈에 var(--ui-…) 가 있으면 그 파일은 theme.tokens(workspace-theme.module.css)를 입힌다.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => {
  const path = `${dir}/${name}`;
  if (name === "node_modules" || name.startsWith(".")) return [];
  return statSync(join(root, path)).isDirectory() ? walk(path) : /\.tsx$/.test(name) ? [path] : [];
});
const files = [...walk("app"), ...walk("components")].filter((file) => /createPortal\(/.test(readFileSync(join(root, file), "utf8")));
assert.ok(files.length >= 5, `포털 쓰는 화면을 찾았다(${files.length})`);
const bad: string[] = [];
for (const file of files) {
  const source = readFileSync(join(root, file), "utf8");
  const css = [...source.matchAll(/import \w+ from "(\.[^"]+\.module\.css)"/g)].map((m) => join(dirname(join(root, file)), m[1]));
  const usesTokens = css.some((path) => { try { return /var\(--ui-/.test(readFileSync(path, "utf8")); } catch { return false; } });
  if (usesTokens && !/theme\.tokens/.test(source)) bad.push(file);
}
assert.deepEqual(bad, [], `포털 화면이 var(--ui-*) 를 쓰는데 theme.tokens 를 입지 않았다: ${bad.join(", ")}`);
console.log(`portal-tokens: 포털 화면 ${files.length}개 — 색 토큰을 쓰는 화면은 모두 theme.tokens 를 입음`);
