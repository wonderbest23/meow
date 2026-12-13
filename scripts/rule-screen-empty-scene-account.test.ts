import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙: 화면 규칙이 빈 상태를 꼭 봐야 하는 장면(waitForSelector 로 '[data-…-empty…]'를 기다리고, 없으면 '검사 못 함')은 그 규칙 파일만 쓰는 합성 계정으로 연다.
 * 까닭: 화면 규칙은 한 미리보기 서버(메모리 DB)를 차례로 쓴다. 공용 계정(syn-1)에는 앞선 규칙이 자료를 남긴다 — 폴더 규칙은 이름 순이라
 *   archive-miniapp(보관함 · 미니앱)이 syn-1 에 문서 · 그림 결과물을 만든 뒤 tab-text-plain 이 같은 syn-1 의 모음함을 열면 빈 상태가 나올 수 없다.
 *   2026-12-13 PR 검사 screen-rules(#891~#896 모든 실행): '탭 글 규칙 · 검사 못 함: 모음함 빈 상태가 없어요'(375 · 320) — 제품은 맞았다(새 계정의 모음함은 빈 상태).
 * 칸(실제 AI · 네트워크 0 — 화면 규칙 파일을 읽어 본다):
 *   1) 빈 상태 기다림마다 그 앞에 합성 로그인이 있다(앞 규칙이 남긴 계정을 물려받지 않는다)
 *   2) 그 로그인 계정은 공용 계정 syn-1 이 아니다
 *   3) 그 계정은 다른 화면 규칙 파일(scripts/ui-rules*.mjs · scripts/ui-rules.d/*.mjs)이 쓰지 않는다
 */
let failed = 0;
const test = (name: string, run: () => void) => { try { run(); console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${String(error)}`); } };

const SCRIPTS = new URL("./", import.meta.url), FOLDER = new URL("./ui-rules.d/", import.meta.url);
const files = [
  ...readdirSync(SCRIPTS).filter((name) => /^ui-rules.*\.mjs$/.test(name)).map((name) => ({ name: `scripts/${name}`, url: new URL(name, SCRIPTS) })),
  ...readdirSync(FOLDER).filter((name) => name.endsWith(".mjs")).map((name) => ({ name: `scripts/ui-rules.d/${name}`, url: new URL(name, FOLDER) })),
].map((file) => ({ name: file.name, src: readFileSync(file.url, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));

/** 합성 로그인 계정 — 글자 그대로(uid=syn-…) 또는 이 파일의 문자열 상수(uid=${이름}) */
function loginsOf(src: string): { at: number; uid: string | null }[] {
  const consts = new Map([...src.matchAll(/const ([A-Z_][A-Z0-9_]*) = "(syn-[a-z0-9-]+)"/g)].map((m) => [m[1]!, m[2]!]));
  return [...src.matchAll(/synthetic-login\?uid=(?:\$\{([A-Za-z_][A-Za-z0-9_]*)\}|(syn-[a-z0-9-]+))/g)].map((m) => ({ at: m.index!, uid: m[2] ?? consts.get(m[1]!) ?? null }));
}
/** 빈 상태 기다림 — waitForSelector 의 글자 그대로 고르개에 '-empty' */
const emptyWaits = (src: string) => [...src.matchAll(/waitForSelector\(\s*["'`]([^"'`]*data-[a-z-]*-empty[^"'`]*)["'`]/g)].map((m) => ({ at: m.index!, selector: m[1]! }));
const usersOf = (uid: string) => files.filter((file) => new RegExp(`["'\`=]${uid.replace(/-/g, "\\-")}["'\`&]`).test(file.src)).map((file) => file.name);

const scenes = files.flatMap((file) => emptyWaits(file.src).map((wait) => ({ file: file.name, selector: wait.selector, login: loginsOf(file.src).filter((login) => login.at < wait.at).at(-1) ?? null })));

test("0) 빈 상태를 기다리는 화면 규칙 장면이 있다(빈 시험이 아니다)", () => {
  assert.ok(scenes.some((scene) => scene.selector.includes("data-files-empty")), JSON.stringify(scenes.map((scene) => `${scene.file} ${scene.selector}`)));
});

test("1~3) 빈 상태 장면은 그 규칙 파일만 쓰는 합성 계정으로 연다(공용 syn-1 이 아님)", () => {
  for (const scene of scenes) {
    const where = `${scene.file} — ${scene.selector}`;
    assert.ok(scene.login, `${where}: 앞에 합성 로그인이 없어요(앞 규칙의 계정을 물려받아요)`);
    assert.ok(scene.login.uid, `${where}: 로그인 계정을 읽지 못했어요(글자 그대로 또는 이 파일의 문자열 상수로)`);
    assert.notEqual(scene.login.uid, "syn-1", `${where}: 공용 계정 syn-1 — 앞선 화면 규칙이 자료를 남겨 빈 상태가 나오지 않아요`);
    assert.deepEqual(usersOf(scene.login.uid), [scene.file], `${where}: 계정 ${scene.login.uid} 를 다른 화면 규칙도 써요`);
  }
});

if (failed) { console.log(`\nrule-screen-empty-scene-account: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-screen-empty-scene-account: 빈 상태 장면은 그 규칙만의 계정으로 — 통과");
