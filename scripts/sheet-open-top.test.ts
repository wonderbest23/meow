import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
// @ts-expect-error — 브라우저 규칙 파일(.mjs)의 표만 읽는다
import { SHEET_NOT_OPENED, SHEET_SCENES } from "./ui-rules.d/sheet-open-top.mjs";

/*
 * 아래에서 올라오는 시트 — 모두 같은 열린 모양 규칙(scripts/ui-rules.d/sheet-open-top.mjs: ① 제목 보임 ② 안쪽 스크롤 0 ③ 단추 줄 보임)을 거친다.
 * (2026-12-06 사장님: AI 동의 시트가 위가 잘린 채 열렸다.) 규칙이 실제로 여는 장면 표에 없는 시트가 생기면 여기서 빨강이 된다:
 *   CSS 에서 시트 모양(위 두 모서리만 둥글고 아래에 붙음: bottom 0 · inset … 0 0 · margin auto … 0 · 높이 dvh)을 찾아
 *   그 파일이 장면 표(SHEET_SCENES) 또는 '열지 않는 시트' 표(SHEET_NOT_OPENED — 까닭 한 줄 필수)에 있는지 본다. 표에 남은 옛 줄(시트가 없는 파일)도 빨강.
 */
const root = path.resolve(new URL("..", import.meta.url).pathname);
type Scene = { id: string; css: string; what: string; sheet: string; title: string; actions: string | null; noActions?: string };
const scenes = SHEET_SCENES as Scene[], notOpened = SHEET_NOT_OPENED as Array<{ css: string; selectors?: string[]; unusedClass?: string; why: string }>;

const TOP_ONLY_RADIUS = /border-radius\s*:\s*([\d.]+(?:px|rem)|var\([^)]*\))\s+\1\s+0(?:px)?\s+0(?:px)?\s*(?:;|$|!)/;
const PINNED_LOW = [
  /(?:^|[\s;{])bottom\s*:\s*0(?:px)?\s*(?:;|$|!)/,
  /inset\s*:\s*auto\s+0(?:px)?\s+0(?:px)?/,
  /margin\s*:\s*auto\s+(?:auto|0(?:px)?)\s+0(?:px)?(?:\s+(?:auto|0(?:px)?))?\s*(?:;|$|!)/,
  /(?:^|[\s;{])(?:max-)?height\s*:\s*[^;]*\d+dvh/,
];

/** 파일마다 시트 선택자 — 같은 선택자의 다른 규칙(예: @media 안)에 아래 붙음이 있어도 시트로 본다 */
export function sheetSelectors(css: string): string[] {
  const rules = new Map<string, string[]>();
  for (const match of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].trim().replace(/\s+/g, " "), body = match[2].replace(/\s+/g, " ");
    rules.set(selector, [...(rules.get(selector) ?? []), body]);
  }
  return [...rules].filter(([, bodies]) => bodies.some((body) => TOP_ONLY_RADIUS.test(body)) && bodies.some((body) => PINNED_LOW.some((re) => re.test(body)))).map(([selector]) => selector);
}

// 찾는 법 스스로 시험 — 시트 모양은 잡고, 위 모서리만 둥근 막대 · 말풍선은 잡지 않는다
assert.deepEqual(sheetSelectors(".s { position: fixed; left: 0; right: 0; bottom: 0; border-radius: 32px 32px 0 0; }"), [".s"]);
assert.deepEqual(sheetSelectors(".d { margin: auto 0 0; border-radius: 20px 20px 0 0; }"), [".d"]);
assert.deepEqual(sheetSelectors(".a { border-radius: 16px; } @media (max-width: 640px) { .a { height: 88dvh; border-radius: 16px 16px 0 0; } }"), [".a"]);
assert.deepEqual(sheetSelectors(".bar i { height: 40px; border-radius: 4px 4px 0 0; } .bubble { border-radius: 18px 18px 0 0; }"), []);

const files = execFileSync("git", ["ls-files", "--", "*.css"], { cwd: root, encoding: "utf8" }).trim().split("\n").filter((file) => /^(app|components)\//.test(file));
const found = new Map(files.map((file) => [file, sheetSelectors(readFileSync(path.join(root, file), "utf8"))] as const).filter(([, selectors]) => selectors.length));
assert.ok(found.size >= 6, `시트 CSS 를 거의 못 찾았어요(${found.size}) — 찾는 법이 망가졌어요`);
const covered = (file: string, selector: string) => scenes.some((scene) => scene.css === file) || notOpened.some((row) => row.css === file && (!row.selectors || row.selectors.includes(selector)));
for (const [file, selectors] of found) for (const selector of selectors) assert.ok(covered(file, selector), `${file} 의 시트(${selector})가 열린 모양 규칙(scripts/ui-rules.d/sheet-open-top.mjs)의 장면 표에 없어요 — 장면을 더하거나, 열 수 없으면 까닭과 함께 SHEET_NOT_OPENED 에`);
for (const file of new Set([...scenes.map((scene) => scene.css), ...notOpened.map((row) => row.css)])) assert.ok(found.has(file), `${file} 에 시트가 없는데 표에 남아 있어요`);
for (const row of notOpened) {
  assert.ok(row.why.length > 20 && !scenes.some((scene) => scene.css === row.css), `${row.css}: 열지 않는 까닭이 없거나 장면 표와 겹쳐요`);
  for (const selector of row.selectors ?? []) assert.ok(found.get(row.css)?.includes(selector), `${row.css} ${selector}: 시트가 아닌데 표에 남아 있어요`);
  // '쓰는 화면이 없는 옛 CSS'라는 까닭은 코드로 확인한다 — 누가 그 클래스를 다시 쓰면 장면이 필요하다
  if (row.unusedClass) {
    let hits = "";
    // git grep 은 찾은 것이 없으면 1 로 끝난다(그때가 맞는 상태)
    try { hits = execFileSync("git", ["grep", "-l", "-e", row.unusedClass, "--", "*.tsx", "*.ts", "*.jsx", "*.js", "*.mjs"], { cwd: root, encoding: "utf8" }); } catch (error) { if ((error as { status?: number }).status !== 1) throw error; }
    const users = hits.trim().split("\n").filter((file) => file && file !== "scripts/ui-rules.d/sheet-open-top.mjs");
    assert.deepEqual(users, [], `${row.unusedClass} 를 쓰는 화면이 생겼어요 — 열린 모양 규칙에 장면을 더해야 해요`);
  }
}
console.log(`시트 CSS ${found.size}개 파일 — 장면 ${scenes.length}개가 열고, ${notOpened.length}줄은 까닭과 함께 열지 않음`);

// 장면 표 — 제목 · 시트 선택자가 있고, 단추 줄이 없다면 까닭이 있다. AI 동의 시트는 남는 길(내 설정)로 연다
const ids = scenes.map((scene) => scene.id);
assert.equal(new Set(ids).size, ids.length, "장면 이름이 겹쳐요");
for (const scene of scenes) {
  assert.ok(scene.sheet && scene.title && scene.what, `${scene.id}: 시트 · 제목 선택자가 없어요`);
  assert.ok(scene.actions || (scene.noActions && scene.noActions.length > 10), `${scene.id}: 단추 줄 선택자도, 없는 까닭도 없어요`);
}
assert.ok(ids.includes("ai-consent-settings"), "AI 동의 시트를 여는 장면이 없어요");
// 규칙 본체 — 두 높이 · 세 가지를 모두 잰다(줄이지 않는다)
const rule = readFileSync(path.join(root, "scripts/ui-rules.d/sheet-open-top.mjs"), "utf8");
assert.match(rule, /const HEIGHTS = \[812, 667\];/);
for (const need of ["① 제목이 화면에 다 보이지 않아요", "② 열자마자 안쪽이", "② 열 때 초점이", "③ 단추 줄이 화면 밖이에요"]) assert.ok(rule.includes(need), `열린 모양 규칙에서 '${need}' 검사가 빠졌어요`);
console.log("장면 표 · 규칙 본체(375×812 · 375×667, ① 제목 ② 스크롤 0 · 첫 초점 ③ 단추 줄) 그대로");
