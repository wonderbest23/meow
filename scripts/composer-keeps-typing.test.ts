import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { keepTyping } from "../lib/client/keep-typing";

/*
 * 입력칸 규칙(2026-12-06 운영 앱에서 본 버그: 글쇠판이 뜬 채 보내기 원을 누르면 한 번에 안 보내짐).
 * 1) 입력칸 안의 단추를 누르면 초점 옮기기만 막는다(글쇠판이 내려가지 않아 누름이 빗나가지 않는다) — 글 칸 자체를 누르는 것은 막지 않는다
 * 2) 글 칸과 단추가 함께 있는 대화 입력칸 폼(data-*-composer)은 하나도 빠짐없이 이 규칙을 폼에 단다 — 폴더에서 읽으므로 입력칸이 늘면 시험도 늘어난다
 */
const press = (inButton: boolean) => {
  let stopped = 0;
  const event = { target: { closest: (selector: string) => (selector === "button" && inButton ? {} : null) }, preventDefault: () => { stopped += 1; } };
  keepTyping(event);
  return stopped;
};
assert.equal(press(true), 1, "단추(그 안의 그림 포함)를 누르면 초점 옮기기를 막는다");
assert.equal(press(false), 0, "글 칸 · 빈 자리를 누르는 것은 막지 않는다(글 칸을 눌러 쓰기 시작할 수 있어야 한다)");
assert.doesNotThrow(() => keepTyping({ target: null, preventDefault: () => { throw new Error("no"); } }), "누른 곳을 모르면 아무것도 하지 않는다");

const root = join(__dirname, "..");
const files: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith(".tsx")) files.push(full);
  }
};
walk(join(root, "app"));
walk(join(root, "components"));
let composers = 0;
for (const file of files) {
  const source = readFileSync(file, "utf8");
  for (const form of source.match(/<form\b[^>]*\bdata-[a-z-]*composer\b[^>]*>/g) ?? []) {
    composers += 1;
    assert.match(form, /onMouseDown=\{keepTyping\}/, `${file.slice(root.length + 1)} 의 입력칸 폼은 단추를 눌러도 글 칸 초점을 지킨다(keepTyping)`);
  }
}
assert.ok(composers >= 2, `입력칸 폼을 폴더에서 찾는다(${composers}개)`);
assert.match(readFileSync(join(root, "app/plan/talk/Talk.tsx"), "utf8"), /<form[^>]*data-talk-composer[^>]*onMouseDown=\{keepTyping\}/, "대화 입력칸이 목록에 있다");

console.log(`composer-keeps-typing: 입력칸 ${composers}개 모두 단추를 눌러도 글쇠판이 내려가지 않음`);
