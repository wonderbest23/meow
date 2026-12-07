import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ascii-worker-bundle.test.ts 와 같다)
import { FOLDER_WIDTHS, loadFolderRules, RULE_FILE, runFolderRules } from "./ui-rules-folder.mjs";

/*
 * 규칙 시험 — 화면 규칙 폴더(scripts/ui-rules.d). 2026-12-04 밤 PR 마다 scripts/ui-rules.mjs 의 규칙 번호(⑭ ⑮)가 겹쳐 충돌 → 다시 맞춤 → 검사 9분이 되풀이됐다.
 * 새 규칙은 번호 없이 '이름.mjs' 한 파일로 그 폴더에 넣고, ui-rules.mjs 는 고치지 않는다. 이 시험이 지키는 것:
 *   1) 폴더에 넣은 파일이 이름 순으로 모두 불려 폭마다(375 · 1440) 실제로 돈다 — 새 창 · 같은 문맥(page · BASE · width · mobile · check · violations · sleep)
 *   2) 규칙이 적은 위반은 전체 위반으로 모이고, 규칙 하나가 터져도 '검사 못 함' 위반으로 남고 다음 규칙은 돈다(조용히 빠지지 않는다)
 *   3) 이름이 번호(⑯ · 16- …)이거나 기본 내보내기가 함수가 아니면 시작하지 않는다
 *   4) 지금 폴더의 모든 파일이 그 모양이고, 예시 규칙이 가짜 화면에서 실제로 돈다
 *   5) ui-rules.mjs 는 폴더를 한 곳에서 한 번 부른다(본 고리가 끝난 뒤, 브라우저를 닫기 전) — 폴더 파일을 따로 가져오지 않는다
 *   6) 규칙이 직접 연 창을 공통 검사(check)에 넘기면 inPhoneFrame 으로 감싼다 — 규칙은 그 함수를 받는다.
 *      감싸지 않은 창은 공통 검사가 page.top 을 못 찾아 '검사 못 함'(…reading 'frames')으로 터졌다(2026-12-06 #720 — 가짜 check 로만 돌려 본 규칙을 올림)
 */

type Ctx = { page: FakePage; BASE: string; width: number; mobile: boolean; check: (page: unknown, screen: string, width: number) => Promise<void>; violations: string[]; sleep: (ms: number) => Promise<void>; inPhoneFrame: (page: FakePage) => FakePage };
type FakePage = { calls: string[]; goto(url: string): Promise<null>; setViewport(v: { width: number }): Promise<void>; setUserAgent(ua: string): Promise<void>; setExtraHTTPHeaders(h: Record<string, string>): Promise<void>; $(sel: string): Promise<object | null>; type(sel: string, text: string): Promise<void>; evaluate(fn: unknown): Promise<unknown> };

function fakeBrowser() {
  const pages: FakePage[] = [];
  let closed = 0;
  return {
    pages, get closed() { return closed; },
    async createBrowserContext() {
      const calls: string[] = [];
      const page: FakePage = {
        calls,
        async goto(url) { calls.push(`goto ${url}`); return null; },
        async setViewport(v) { calls.push(`viewport ${v.width}`); },
        async setUserAgent() { calls.push("ua"); },
        async setExtraHTTPHeaders() { calls.push("headers"); },
        async $(sel) { calls.push(`$ ${sel}`); return {}; },
        async type(sel, text) { calls.push(`type ${sel} ${text}`); },
        async evaluate() { return null; },
      };
      pages.push(page);
      return { newPage: async () => page, close: async () => { closed++; } };
    },
  };
}

async function main() {
  const temp = mkdtempSync(join(tmpdir(), "ui-rules-d-"));
  try {
    // 1 · 2) 이름 순으로 · 폭마다 · 새 창에서 돈다. 위반은 모이고, 터진 규칙은 '검사 못 함'
    writeFileSync(join(temp, "b-second.mjs"), `export default async function second(ctx) { ctx.page.calls.push("second " + ctx.width); if (!ctx.mobile) ctx.violations.push(ctx.width + "px · 둘째 · 넓은 화면 위반"); }\n`);
    writeFileSync(join(temp, "a-first.mjs"), `export default async function first(ctx) { ctx.page.calls.push("first " + ctx.width + " " + ctx.BASE + " wrap " + typeof ctx.inPhoneFrame); await ctx.check(ctx.page, "첫째 화면", ctx.width); }\n`);
    writeFileSync(join(temp, "c-broken.mjs"), `export default async function broken() { throw new Error("화면이 뜨지 않음"); }\n`);
    writeFileSync(join(temp, "README.txt"), "규칙 파일이 아니다 — 무시\n");
    const rules = await loadFolderRules(pathToFileURL(temp + "/"));
    assert.deepEqual(rules.map((rule: { name: string }) => rule.name), ["a-first", "b-second", "c-broken"], "이름 순 · .mjs 만");
    const browser = fakeBrowser();
    const violations: string[] = [];
    const checked: string[] = [];
    const ran = await runFolderRules({ browser, BASE: "http://127.0.0.1:1", check: async (_page: unknown, screen: string, width: number) => { checked.push(`${screen}@${width}`); }, violations, sleep: async () => {}, inPhoneFrame: (page: FakePage) => page, rules });
    assert.deepEqual(FOLDER_WIDTHS, [375, 1440], "본 고리와 같은 두 폭");
    assert.equal(browser.pages.length, 2, "폭마다 새 창 하나");
    assert.equal(browser.closed, 2, "끝나면 창을 닫는다");
    assert.deepEqual(browser.pages[0].calls.filter((call) => /^(first|second)/.test(call)), ["first 375 http://127.0.0.1:1 wrap function", "second 375"], "375 에서 이름 순으로 돈다 · 규칙이 inPhoneFrame 을 받는다(6)");
    assert.deepEqual(browser.pages[1].calls.filter((call) => /^(first|second)/.test(call)), ["first 1440 http://127.0.0.1:1 wrap function", "second 1440"], "1440 에서도");
    assert.ok(browser.pages[0].calls.includes("viewport 375") && browser.pages[0].calls.includes("ua"), "휴대폰 폭은 본 고리처럼 휴대폰으로 연다");
    assert.ok(!browser.pages[1].calls.includes("ua"), "넓은 화면은 휴대폰 흉내 없이");
    assert.deepEqual(checked, ["첫째 화면@375", "첫째 화면@1440"], "규칙이 공통 check(대비 · 넘침)를 쓴다");
    assert.ok(violations.includes("1440px · 둘째 · 넓은 화면 위반"), "규칙이 적은 위반이 전체 위반으로 모인다");
    assert.equal(violations.filter((line) => /c-broken · 검사 못 함: 화면이 뜨지 않음/.test(line)).length, 2, `터진 규칙은 폭마다 '검사 못 함' 위반으로 남는다: ${violations.join(" / ")}`);
    assert.deepEqual(ran, ["a-first", "b-second", "c-broken"], "돈 규칙 이름을 돌려준다(로그 한 줄)");

    // 3) 번호 이름 · 함수 아닌 기본 내보내기는 시작하지 않는다
    for (const bad of ["16-device.mjs", "⑯-device.mjs", "Device.mjs", "device_screen.mjs"]) {
      assert.ok(!RULE_FILE.test(bad), `${bad} 는 이름 규칙에 맞지 않는다`);
      const dir = mkdtempSync(join(tmpdir(), "ui-rules-d-bad-"));
      writeFileSync(join(dir, bad), "export default async function rule() {}\n");
      await assert.rejects(loadFolderRules(pathToFileURL(dir + "/")), (error: Error) => error.message.includes(bad), `${bad} → 시작하지 않고 그 파일 이름을 말한다`);
      rmSync(dir, { recursive: true, force: true });
    }
    const noFn = mkdtempSync(join(tmpdir(), "ui-rules-d-nofn-"));
    writeFileSync(join(noFn, "not-a-rule.mjs"), "export const rule = 1;\n");
    await assert.rejects(loadFolderRules(pathToFileURL(noFn + "/")), /not-a-rule\.mjs/, "기본 내보내기가 함수가 아니면 시작하지 않는다");
    rmSync(noFn, { recursive: true, force: true });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  // 4) 지금 폴더 — 모든 파일이 이름 규칙 · 기본 함수이고, 예시 규칙이 가짜 화면에서 실제로 돈다
  const folder = new URL("./ui-rules.d/", import.meta.url);
  const files = readdirSync(folder).filter((name) => name.endsWith(".mjs"));
  assert.ok(files.length >= 1, "폴더에 규칙이 하나 이상 있다(빈 폴더 아님)");
  for (const name of files) assert.match(name, RULE_FILE, `${name}: 번호가 아니라 이름(소문자 · 숫자 · - , 첫 글자는 영문자)`);
  const real = await loadFolderRules();
  assert.deepEqual(real.map((rule: { name: string }) => `${rule.name}.mjs`), [...files].sort(), "폴더의 파일이 모두 불린다");
  const browser = fakeBrowser();
  const violations: string[] = [];
  const checked: string[] = [];
  await runFolderRules({ browser, BASE: "http://127.0.0.1:2", check: async (_page: unknown, screen: string, width: number) => { checked.push(`${screen}@${width}`); }, violations, sleep: async () => {}, inPhoneFrame: (page: FakePage) => page, rules: real.filter((rule: { name: string }) => rule.name === "home-412") }); // 가짜 화면에서는 예시 규칙만 — 다른 규칙은 실제 브라우저 API(waitForSelector 등)를 쓴다
  assert.deepEqual(violations, [], `가짜 화면에서 예시 규칙이 터지지 않는다: ${violations.join(" / ")}`);
  assert.ok(browser.pages[0].calls.includes("goto http://127.0.0.1:2/"), "예시 규칙(home-412)이 첫 화면을 연다");
  assert.ok(browser.pages[0].calls.includes("viewport 412"), "412px 휴대폰 폭으로");
  assert.ok(checked.includes("홈(412)@412"), "공통 check 로 대비 · 넘침을 본다");
  assert.ok(!browser.pages[1].calls.includes("viewport 412"), "넓은 화면(1440) 차례에는 412 를 보지 않는다");

  // 5) ui-rules.mjs 는 폴더를 한 곳에서 한 번 — 본 고리가 끝난 뒤 · 브라우저를 닫기 전. 폴더 파일을 직접 가져오지 않는다
  const main = readFileSync(new URL("./ui-rules.mjs", import.meta.url), "utf8");
  assert.equal((main.match(/runFolderRules\(/g) ?? []).length, 1, "폴더 규칙을 한 번 부른다");
  assert.match(main, /await context\.close\(\);\n  \}\n[\s\S]{0,400}await \(await import\("\.\/ui-rules-folder\.mjs"\)\)\.runFolderRules\(\{ browser, BASE, check, violations, sleep, inPhoneFrame \}\);[\s\S]{0,40}\} finally \{ await browser\.close\(\); \}/, "본 고리 다음 · 브라우저 닫기 전에 부른다");
  assert.ok(!/ui-rules\.d\//.test(main.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "ui-rules.mjs 가 폴더 파일을 직접 가져오지 않는다(새 규칙은 이 파일을 고치지 않는다)");

  // 6) 직접 연 창을 공통 검사에 넘기면 inPhoneFrame 으로 감싼다 — 규칙이 그 함수를 받고(1 의 a-first), 폴더의 규칙 파일은 모두 그 모양
  for (const file of readdirSync(new URL("./ui-rules.d/", import.meta.url)).filter((name) => name.endsWith(".mjs"))) {
    const source = readFileSync(new URL(`./ui-rules.d/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    if (!/createBrowserContext\(/.test(source) || !/\bcheck\(/.test(source)) continue;
    assert.match(source, /inPhoneFrame\(await context\.newPage\(\)\)|inPhoneFrame\(await [a-zA-Z]+\.newPage\(\)\)/, `${file}: 직접 연 창을 공통 검사에 넘기는데 inPhoneFrame 으로 감싸지 않았어요`);
  }

  console.log("ui-rules-folder: 폴더 규칙이 이름 순 · 폭마다 실제로 돈다 · 위반 모임 · 터지면 '검사 못 함' · 번호 이름 거절 · 예시 규칙 돎 · 한 곳에서 부름 · 직접 연 창은 감싼다 — 통과");
}

void main().catch((error) => { console.error(error); process.exit(1); });
