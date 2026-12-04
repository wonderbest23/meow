import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * 공개 저장소 — 경쟁 제품 이름 금지(2026-12-04 사장님). 경쟁 제품은 늘 '참고 앱'이라고 쓴다.
 *   1) 추적 파일 전부(파일 내용 + 파일 경로): 경쟁 제품 이름(한글 · 영문, 대소문자 무관)이 없다
 *   2) 허용 목록 — 음식 · 운동 이름으로 쓰는 업종 자료(data/ksic/** · public/data/kind-rules.json)와 이 시험 파일 자신.
 *      허용 목록 안에서도 '… 앱'(앱 이름으로 쓴 것)과 영문 대문자로 시작하는 단어는 금지
 *   3) 이름 검사용 시험의 검사식 한 줄(/피클|pickle/i)은 지운 뒤 본다 — 검사식 자체는 이름을 쓰는 곳이 아니다
 */
const root = join(new URL(".", import.meta.url).pathname, "..");
const NAME = /피클|pickle/i;
const APP_NAME = new RegExp(["피클\\s*앱", "P" + "ickle", "PIC" + "KLE"].join("|"));
const SELF = "scripts/no-competitor-name.test.ts";
const ALLOW = (path: string) => path.startsWith("data/ksic/") || path === "public/data/kind-rules.json" || path === SELF;
const CHECKER = /\/피클\|pickle\/i/g;

const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
assert.equal(listed.status, 0, `git ls-files 가 돌아야 한다: ${listed.stderr}`);
const files = listed.stdout.split("\0").filter(Boolean);
assert.ok(files.length > 100, `추적 파일 목록이 비었다(${files.length}개)`);

const bad: string[] = [];
for (const path of files) {
  if (!ALLOW(path) && NAME.test(path)) bad.push(`${path}: 파일 경로`);
  let text: string;
  try { text = readFileSync(join(root, path), "utf8"); }
  catch { continue; } // 지운 뒤 아직 커밋 안 한 파일
  if (path.startsWith("scripts/") && /\.test\.tsx?$/.test(path)) text = text.replace(CHECKER, "");
  const pattern = ALLOW(path) ? APP_NAME : NAME;
  if (!pattern.test(text)) continue;
  text.split("\n").forEach((line, index) => {
    const hit = line.match(pattern);
    if (hit) bad.push(`${path}:${index + 1}: …${line.slice(Math.max(0, (hit.index ?? 0) - 20), (hit.index ?? 0) + 30)}…`);
  });
}

if (bad.length) {
  console.log(`FAIL 경쟁 제품 이름 ${bad.length}곳 — '참고 앱'으로 바꾼다`);
  for (const line of bad) console.log(`     ${line}`);
  process.exit(1);
}
console.log(`no-competitor-name: ok (추적 파일 ${files.length}개)`);
