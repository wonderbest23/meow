import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
import { runFolderRules } from "./ui-rules-folder.mjs";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다
import * as handoff from "./ui-rules-account.mjs";

/*
 * 규칙: 화면 폴더 규칙(scripts/ui-rules.d)이 끝나면 다음 규칙은 '공용 계정(syn-1) · 그 계정의 기기 저장본(또는 빈 저장본)'인 창에서 시작한다 —
 *   앞 규칙이 바꾼 계정이 다음 규칙에 새지 않는다. 실행기(scripts/ui-rules-folder.mjs)가 규칙마다 끝에 한 번 보고, 아니면 손님이 계정을 바꾸는 길
 *   (로그아웃 = 기기 저장본 비움 → 로그인)으로 되돌린다(scripts/ui-rules-account.mjs).
 * 까닭: 폴더 규칙은 한 창을 이름 순으로 차례로 쓴다. tab-text-plain 이 빈 상태를 보려고 그 규칙만의 계정(syn-tab-text-plain)으로 모음함을 연 뒤 끝나고(#897),
 *   바로 다음 talk-big-text 가 syn-1 로 합성 로그인해 새 대화(/plan/talk?new=1)를 열자 — 그 창은 '로그아웃 없이 다른 계정으로 로그인한 기기'였다.
 *   제품은 그때 이전 계정의 기기 저장본을 비우고 화면을 한 번 새로 불러온다(lib/plan-builder/plan-store.ts hydrateFromServer → clearLocalState
 *   → app/plan/PlanShell.tsx 의 reload — 이전 계정의 사업이 새 계정 화면에 보이지 않게). 그 새로고침이 규칙이 재는 한가운데 와서
 *   2026-12-13 PR 검사 screen-rules(#897 · #898 · #899): '375px · 글자 200% · 대화 · 검사 못 함: Execution context was destroyed' ·
 *   'Protocol error (DOM.describeNode): Cannot find context with specified id'. 미리보기 재현: talk-big-text 만 돌리면 새로고침 없음 ·
 *   tab-text-plain 뒤에 돌리면 /plan/talk?new=1 을 연 지 77ms 뒤 PlanShell 이 다시 불러옴(기기 표식 = syn-tab-text-plain 의 계정).
 *   손님은 로그아웃(app/plan/ProfileMenu.tsx — clearLocalState)을 거쳐 계정을 바꾸므로 새 대화에서 이 새로고침을 겪지 않는다 — 검사 장면 문제.
 * 칸(실제 브라우저 · AI · 네트워크 0 — 가짜 창이 제품의 계정 바뀜 반응을 흉내 낸다):
 *   1) 앞 규칙이 다른 계정으로 끝나도 다음 규칙이 syn-1 로 새 대화를 열 때 계정 바뀜 새로고침이 없다
 *   2) 앞 규칙이 syn-1 로 돌아왔지만 기기 저장본이 다른 계정 것이어도 같다
 *   3) 공용 계정 · 그 계정 저장본으로 끝난 규칙 뒤에는 실행기가 창을 건드리지 않는다(규칙이 안 바꾼 장면은 그대로)
 *   3b) 로그인한 적 없는 창(쿠키 · 표식 없음 — 넓은 화면에서 아무것도 안 연 규칙, 로그인 전 화면 규칙)도 그대로 — 다음 규칙이 로그아웃 상태를 물려받는다
 *   4) 되돌림은 그 기기 저장본(로컬 · 세션)을 비우고 공용 계정으로 로그인한 창을 남긴다
 *   5) 가짜 창의 반응 = 제품: 기기 표식 이름(ACCOUNT_KEY) · 합성 로그인 쿠키 이름 · '표식이 다른 계정이면 비우고 새로고침' 길이 제품 코드에 그대로 있다
 */
let failed = 0;
const test = async (name: string, run: () => Promise<void> | void) => { try { await run(); console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${String(error)}`); } };

const BASE = "http://127.0.0.1:9";
const MARK = "oneul-plan-cache-account";
const SYN_COOKIE = "syn_uid";
/** 서버가 계정마다 주는 기기 저장본 구분값(accountKey) — 모형 */
const keyOf = (uid: string) => `account-of-${uid}`;
/** 기기 저장본을 서버와 맞추는 화면(hydrateFromServer 를 부르는 화면 — 모형). /plan/my 는 맞추지 않는다(미리보기 실측) */
const SYNCS = /^\/plan\/(files|talk|explore)/;

type Store = Map<string, string>;
type Page = {
  top: Page; url: string; jar: Store; local: Store; session: Store; log: string[]; reloads: string[];
  cookies(...urls: string[]): Promise<{ name: string; value: string }[]>;
  goto(url: string, options?: unknown): Promise<null>;
  evaluate(fn: unknown, ...args: unknown[]): Promise<unknown>;
  setViewport(v: { width: number }): Promise<void>; setUserAgent(ua: string): Promise<void>; setExtraHTTPHeaders(h: Record<string, string>): Promise<void>;
};
const storage = (map: Store) => ({ getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, String(v)); }, removeItem: (k: string) => { map.delete(k); }, clear: () => map.clear(), get length() { return map.size; }, key: (i: number) => [...map.keys()][i] ?? null });

function fakeBrowser() {
  const pages: Page[] = [];
  return {
    pages,
    async createBrowserContext() {
      const page = { url: "about:blank", jar: new Map(), local: new Map(), session: new Map(), log: [], reloads: [] } as unknown as Page;
      page.top = page;
      page.cookies = async () => [...page.jar].map(([name, value]) => ({ name, value }));
      page.goto = async (url: string) => {
        let at = new URL(url, BASE);
        if (at.pathname === "/api/dev/synthetic-login") { page.jar.set(SYN_COOKIE, at.searchParams.get("uid") ?? "syn-1"); at = new URL(at.searchParams.get("next") ?? "/plan", BASE); }
        page.url = at.href;
        page.log.push(`goto ${at.pathname}${at.search}`);
        // 제품의 반응(plan-store.ts hydrateFromServer): 기기 표식이 지금 계정과 다르면 이전 계정 저장본을 비우고(clearLocalState) 화면을 한 번 새로 불러온다(PlanShell)
        const uid = page.jar.get(SYN_COOKIE);
        if (uid && SYNCS.test(at.pathname)) {
          const mark = page.local.get(MARK);
          if (mark && mark !== keyOf(uid)) { page.local.clear(); page.session.clear(); page.reloads.push(`${at.pathname}${at.search} (표식 ${mark} → ${keyOf(uid)})`); }
          page.local.set(MARK, keyOf(uid));
        }
        return null;
      };
      // 화면 안에서 도는 함수 — 실제 브라우저처럼 함수 글을 그 창의 저장본 · fetch 로 돌린다(사이트 밖이면 터진다)
      page.evaluate = async (fn: unknown, ...args: unknown[]) => {
        if (page.url === "about:blank") throw new Error("사이트 밖 창");
        if (typeof fn !== "function") return null;
        const fetchIn = async (path: string) => ({ json: async () => (String(path).startsWith("/api/plan/state") ? { authenticated: Boolean(page.jar.get(SYN_COOKIE)), ...(page.jar.get(SYN_COOKIE) ? { accountKey: keyOf(page.jar.get(SYN_COOKIE)!) } : {}) } : {}) });
        return new Function("localStorage", "sessionStorage", "fetch", "args", `return (${fn.toString()})(...args)`)(storage(page.local), storage(page.session), fetchIn, args);
      };
      page.setViewport = async () => {}; page.setUserAgent = async () => {}; page.setExtraHTTPHeaders = async () => {};
      pages.push(page);
      return { newPage: async () => page, close: async () => {} };
    },
  };
}

type Rule = { name: string; run: (ctx: { page: Page; BASE: string }) => Promise<void> };
const login = (page: Page, uid: string, next: string) => page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(next)}`);
/** 다음 규칙 — talk-big-text 의 대화 부분처럼 syn-1 로 로그인해 새 대화를 연다. 그 사이 계정 바뀜 새로고침을 센다 */
const talkRule = (seen: { reloads: string[]; start: { uid?: string; mark?: string; session: number } | null }): Rule => ({
  name: "z-talk-big-text",
  async run({ page }) {
    seen.start = { uid: page.jar.get(SYN_COOKIE), mark: page.local.get(MARK), session: page.session.size };
    const before = page.reloads.length;
    await login(page, "syn-1", "/plan/my");
    await page.goto(`${BASE}/plan/talk?new=1`);
    seen.reloads = page.reloads.slice(before);
  },
});

async function runPair(first: Rule) {
  const browser = fakeBrowser();
  const seen = { reloads: [] as string[], start: null as { uid?: string; mark?: string; session: number } | null };
  const violations: string[] = [];
  await runFolderRules({ browser, BASE, check: async () => {}, violations, sleep: async () => {}, inPhoneFrame: (page: Page) => page, rules: [first, talkRule(seen)] });
  return { seen, violations, page: browser.pages[0]! };
}

async function main() {
  await test("1) 앞 규칙이 다른 계정(그 규칙만의 계정)으로 끝나도 다음 규칙의 새 대화에 계정 바뀜 새로고침이 없다", async () => {
    const { seen, violations } = await runPair({ name: "a-tab-text-plain", async run({ page }) { await login(page, "syn-tab-text-plain", "/plan/files"); page.session.set("coach-input:x", "쓰던 말"); await page.goto(`${BASE}/plan/people`); } });
    assert.deepEqual(seen.reloads, [], `다음 규칙이 재는 중에 화면이 다시 불렸어요: ${seen.reloads.join(" / ")}`);
    assert.deepEqual(violations, [], violations.join(" / "));
  });

  await test("2) 앞 규칙이 syn-1 로 돌아왔지만 기기 저장본이 다른 계정 것이어도 새로고침이 없다", async () => {
    const { seen } = await runPair({ name: "a-people-friends", async run({ page }) { await login(page, "syn-friend-b", "/plan/explore"); await login(page, "syn-1", "/plan/my"); } });
    assert.deepEqual(seen.reloads, [], `다음 규칙이 재는 중에 화면이 다시 불렸어요: ${seen.reloads.join(" / ")}`);
  });

  await test("3) 공용 계정 · 그 계정 저장본으로 끝난 규칙 뒤에는 실행기가 창을 건드리지 않는다", async () => {
    const { seen, page } = await runPair({ name: "a-shared", async run({ page }) { await login(page, "syn-1", "/plan/files"); page.session.set("coach-input:x", "쓰던 말"); page.log.push("a 끝"); } });
    const between = page.log.slice(page.log.indexOf("a 끝") + 1, page.log.indexOf("goto /plan/my"));
    assert.deepEqual(between, [], `실행기가 규칙 사이에 창을 옮겼어요: ${between.join(" / ")}`);
    assert.deepEqual(seen.start, { uid: "syn-1", mark: keyOf("syn-1"), session: 1 }, "앞 규칙이 남긴 공용 계정 장면 그대로");
    assert.deepEqual(seen.reloads, []);
  });

  await test("3b) 로그인한 적 없는 창(쿠키 · 표식 없음)으로 끝난 규칙 뒤에도 그대로 — 로그아웃 상태를 물려받는다", async () => {
    for (const first of [
      { name: "a-wide-noop", async run() {} }, // 넓은 화면에서 바로 돌아가는 규칙 — 창은 about:blank
      { name: "a-logged-out-home", async run({ page }: { page: Page }) { await page.goto(`${BASE}/`); page.log.push("a 끝"); } }, // 로그인 전 첫 화면
    ]) {
      const browser = fakeBrowser();
      let start: { uid?: string; url: string } | null = null;
      await runFolderRules({ browser, BASE, check: async () => {}, violations: [], sleep: async () => {}, inPhoneFrame: (page: Page) => page, rules: [first, { name: "z-intro", async run({ page }: { page: Page }) { start = { uid: page.jar.get(SYN_COOKIE), url: page.url }; } }] });
      assert.deepEqual(start, { uid: undefined, url: first.name === "a-wide-noop" ? "about:blank" : `${BASE}/` }, `${first.name} 뒤에 실행기가 로그인시켰어요: ${JSON.stringify(start)}`);
    }
  });

  await test("4) 되돌린 창 = 공용 계정 쿠키 · 다른 계정 저장본 없음(로컬 · 세션 — 손님 로그아웃처럼)", async () => {
    const { seen } = await runPair({ name: "a-account-consents", async run({ page }) { await login(page, "syn-acct-375", "/plan/files"); page.session.set("coach-input:x", "쓰던 말"); page.local.set("oneul-document-draft:1", "초안"); } });
    assert.ok(seen.start, "다음 규칙이 돌았다");
    assert.equal(seen.start!.uid, "syn-1", "공용 계정으로 로그인한 창");
    assert.ok(!seen.start!.mark || seen.start!.mark === keyOf("syn-1"), `기기 표식이 다른 계정 것이에요(${seen.start!.mark})`);
    assert.equal(seen.start!.session, 0, "세션 저장본(대화 초안)도 비웠다");
  });

  await test("5) 가짜 창의 반응 = 제품 코드(표식 이름 · 쿠키 이름 · 다르면 비우고 새로고침) · 실행기가 쓰는 이름과 같다", async () => {
    const store = readFileSync(new URL("../lib/plan-builder/plan-store.ts", import.meta.url), "utf8");
    const shell = readFileSync(new URL("../app/plan/PlanShell.tsx", import.meta.url), "utf8");
    const syn = readFileSync(new URL("../lib/synthetic-preview.ts", import.meta.url), "utf8");
    assert.match(store, new RegExp(`const ACCOUNT_KEY = "${MARK}"`), "기기 표식 이름");
    assert.match(store, /if \(cacheAccount && cacheAccount !== nextAccount\) clearLocalState\(nextAccount\);/, "표식이 다른 계정이면 비운다");
    assert.match(store, /export function clearLocalState\(next: string \| null = null\) \{\n  invalidateMountedOwner\(next\);/, "비우면 화면에 알린다");
    assert.match(shell, /subscribePlanOwnerChange\(\(\) => \{\n    setOwnerChanged\(true\);\n    window\.location\.reload\(\);/, "화면은 새로 불러온다");
    assert.match(syn, new RegExp(`SYNTHETIC_UID_COOKIE = "${SYN_COOKIE}"`), "합성 로그인 쿠키 이름");
    assert.equal(handoff.DEVICE_ACCOUNT_KEY, MARK, "실행기가 보는 기기 표식 이름 = 제품 ACCOUNT_KEY");
    assert.equal(handoff.SYN_UID_COOKIE, SYN_COOKIE, "실행기가 보는 쿠키 이름 = 제품 SYNTHETIC_UID_COOKIE");
    assert.equal(handoff.SHARED_UID, "syn-1", "공용 계정");
    const runner = readFileSync(new URL("./ui-rules-folder.mjs", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.match(runner, /for \(const rule of list\) \{[\s\S]*?handBackShared\([^)]*\)[\s\S]*?\n {6}\}/, "실행기가 규칙마다 끝에 되돌림을 부른다");
  });

  if (failed) { console.log(`\nrule-screen-account-handoff: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-screen-account-handoff: 앞 규칙이 바꾼 계정이 다음 규칙에 새지 않는다(공용 계정 · 그 계정 저장본에서 시작) — 통과");
}

void main();
