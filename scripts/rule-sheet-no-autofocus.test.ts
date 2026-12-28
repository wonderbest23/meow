import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";

/*
 * 규칙: 시트 · 창이 열릴 때 초점은 글자 칸(미리 채운 칸 포함)에 저절로 가지 않는다 — 손님이 칸을 누를 때만 자판이 올라온다.
 *   2026-12-10 손님 대화 점검 6차: 신청 시트가 열리자 미리 채운 첫 칸에 초점이 가 휴대폰 자판이 시트를 가렸다.
 *   한 곳: components/use-dialog-focus.ts pickInitialFocus(모든 시트 · 창의 기본 첫 초점). 칸(실제 AI 0):
 *   1) 글자 칸(input text · date · search · number · textarea · select · contenteditable)은 고르지 않고, 그 뒤 첫 단추를 고른다
 *   2) 글자 칸만 있으면 null — 창 자체에 초점
 *   3) useDialogFocus 의 기본 첫 초점이 pickInitialFocus 를 지난다
 *   4) 대화 화면(app/plan/talk · components/talk-*)에 autoFocus 가 없다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

async function main() {
  const focus = await import("../components/use-dialog-focus") as Record<string, unknown>;
  const pick = focus.pickInitialFocus as ((items: readonly Element[]) => Element | null) | undefined;
  const window = new Window();
  const doc = window.document;
  const make = (html: string) => { const box = doc.createElement("div"); box.innerHTML = html; return Array.from(box.children) as unknown as Element[]; };

  await rule("1) 글자 칸은 고르지 않고, 그 뒤 첫 단추", () => {
    assert.equal(typeof pick, "function", "components/use-dialog-focus.ts pickInitialFocus");
    for (const field of ['<input value="서울 성수동">', '<input type="text" value="카페">', '<input type="date" value="2027-01-02">', '<input type="search">', '<input type="number" value="3">', '<input type="tel">', '<textarea>메모</textarea>', '<select><option>1</option></select>', '<div contenteditable="true">글</div>']) {
      const items = make(`${field}<button>닫기</button>`);
      const got = pick!(items);
      assert.equal(got?.tagName, "BUTTON", `${field} 에 초점이 갔다`);
    }
    const items = make('<input type="checkbox"><input value="x">');
    assert.equal((pick!(items) as unknown as { type?: string })?.type, "checkbox", "고르는 칸(체크)은 글자 칸이 아니다");
  });

  await rule("2) 글자 칸만 있으면 null(창 자체에 초점)", () => {
    assert.equal(pick!(make('<input value="a"><textarea></textarea>')), null);
  });

  await rule("3) useDialogFocus 기본 첫 초점이 pickInitialFocus 를 지난다", () => {
    const source = read("components/use-dialog-focus.ts");
    assert.match(source, /initialFocus\?\.\(\) \?\? pickInitialFocus\(focusableIn\(node\)\)/);
    assert.doesNotMatch(source, /initialFocus\?\.\(\) \?\? focusableIn\(node\)\[0\]/);
    // 손가락으로 연 창은 첫 줄이 골라진 것처럼 보이지 않는다 — 첫 단추의 초점 테두리는 키보드로 열었을 때만(2026-12-29 화면 점검)
    assert.match(source, /if \(target && \(byKeyboard \|\| latest\.current\.initialFocus\)\) target\.focus/);
    assert.match(source, /addEventListener\("pointerdown", \(\) => \{ byKeyboard = false; \}, true\)/);
  });

  await rule("4) 대화 화면(app/plan/talk · components/talk-*)에 autoFocus 없음", () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(join(root, dir))) { const path = join(dir, name); if (statSync(join(root, path)).isDirectory()) walk(path); else if (/\.tsx$/.test(name)) files.push(path); } };
    walk("app/plan/talk");
    for (const name of readdirSync(join(root, "components"))) if (/^talk-.*\.tsx$/.test(name)) files.push(join("components", name));
    // 뺀 곳 한 곳: 대화 검색 화면 — 시트가 아니라 검색하려고 연 화면이고 칸이 비어 있다(참고 앱 검색 화면도 열자마자 자판). 나머지는 그대로 본다
    const SEARCH_SCREEN = join("app/plan/talk/search/TalkSearch.tsx");
    assert.ok(files.includes(SEARCH_SCREEN) && files.length > 5, "검사할 파일을 찾았다");
    for (const file of files.filter((item) => item !== SEARCH_SCREEN)) assert.doesNotMatch(read(file), /\bautoFocus\b/, `${file} 에 autoFocus`);
    assert.doesNotMatch(read(SEARCH_SCREEN), /autoFocus[^>]*\bvalue=\{(?!query)/, "검색 칸은 미리 채우지 않는다");
  });

  await window.happyDOM.close();
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sheet-no-autofocus: all rules passed");
}
void main();
