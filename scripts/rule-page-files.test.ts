import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { PAGE_FILES_BOOT_SCRIPT, PAGE_FILES_FORGET_MS, PAGE_FILES_KEY, PAGE_FILES_WAITS } from "../lib/client/page-files";
import { retryScreen } from "../lib/client/retry-screen";
// @ts-expect-error 배포 스크립트(.mjs)라 타입 선언이 없다
import { KEEP_DAYS, keepPageFiles } from "./keep-page-files.mjs";

/*
 * 화면을 그리는 파일(/_next/static 의 CSS · 스크립트)이 하나라도 안 오면 깨진 화면을 보이지 않고 스스로 다시 연다.
 * 까닭(2026-12-30 배포 직후 1분): 로그인 화면이 한 번은 꾸밈 없이, 한 번은 로딩 점에서 멈춘 채 나왔다. 새 배포가 전 세계에 퍼지는 동안에는
 * 화면(HTML)과 파일을 서로 다른 판이 답할 수 있고(클라우드플레어 문서 'Version skew and static assets'), 없는 파일은 404 였다.
 *   1) 처음 여는 동안 파일이 빠지면: 그 자리에서 가리고 → 조금 뒤 다시 연다. 스크립트보다 먼저 실패한 파일도 놓치지 않는다
 *      빠졌다 = 서버가 '없다'고 답했다. 다른 곳으로 이동하느라 · 멈춤을 눌러 · 연결이 끊겨 못 받은 것은 아니다 — 사파리는 이동만 해도 받던 파일마다 실패를 알린다(다시 열면 그 이동이 취소된다)
 *      가린 뒤에는 뒤의 화면이 아무 일도 하지 않고, 처음 연 주소 그대로 다시 연다(메일 인증 링크의 한 번짜리 값을 뒤에서 지운 채 다시 열려 빈 로그인 화면이 됐다 — 2026-12-31 독립 대조)
 *   2) 끝없이 다시 열지 않는다 — 정한 횟수 뒤에는 안내와 [다시 시도]. 셀 수 없는 브라우저(저장소 막힘)에서는 스스로 다시 열지 않는다
 *   3) 다 열린 뒤에는 절대 스스로 다시 열지 않는다(쓰던 글이 사라진다). 그림 · 바깥 파일이 빠진 것도 상관없다. 검색 로봇에는 손대지 않는다
 *   4) 다 열린 뒤 늦게 받는 파일이 빠지면 오류 화면의 [다시 시도]가 화면을 새로 연다(그 파일을 다시 부르는 것으로는 낫지 않는다)
 *   5) 새 배포에 지난 배포의 파일을 함께 싣는다 — 배포 전에 연 화면이 찾는 파일이 사라지지 않는다. 새 파일을 덮지 않고, 오래된 것은 뺀다
 * 진짜 크롬에서 파일을 막아 보는 쪽은 scripts/ui-rules.d/page-files-missing.mjs
 */
const failures: string[] = [];
async function rule(name: string, run: () => void | Promise<void>) {
  try { await run(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type El = { tagName: string; rel?: string; href?: string; src?: string; sheet?: unknown; noModule?: boolean };
const css = (name: string, sheet: unknown = {}): El => ({ tagName: "LINK", rel: "stylesheet", href: `https://oneulstart.com/_next/static/chunks/${name}.css`, sheet });
const js = (name: string): El => ({ tagName: "SCRIPT", src: `https://oneulstart.com/_next/static/chunks/${name}.js` });

/** 가짜 창 — 스크립트가 쓰는 것만. store 를 이어 주면 '다시 연 화면'이 된다 */
function open(options: { files?: El[]; status?: Record<string, number>; size?: Record<string, number>;  store?: Map<string, string> | null; ua?: string; url?: string; now?: number } = {}) {
  const store = options.store === undefined ? new Map<string, string>() : options.store;
  const listeners: Record<string, ((event: unknown) => void)[]> = {}, timers: { fn: () => void; ms: number }[] = [], attrs: Record<string, string> = {}, added: string[] = [];
  const state = { reloads: 0, stops: 0, now: options.now ?? 1_000_000, href: options.url ?? "https://oneulstart.com/account" };
  const url = new URL(state.href), status: Record<string, number> = { ...options.status }, size: Record<string, number> = { ...options.size };
  const node = (tag: string): Record<string, unknown> => {
    const el: Record<string, unknown> = { tag, style: {}, children: [], setAttribute() {}, addEventListener(name: string, fn: () => void) { el[`on${name}`] = fn; }, appendChild(child: Record<string, unknown>) { (el.children as unknown[]).push(child); if (typeof child.textContent === "string") added.push(child.textContent); made.push(child); return child; } };
    return el;
  };
  const made: Record<string, unknown>[] = [];
  const root = Object.assign(node("html"), { setAttribute: (name: string, value: string) => { attrs[name] = value; }, getAttribute: (name: string) => attrs[name] ?? null });
  const files = options.files ?? [];
  const document = { documentElement: root, head: node("head"), createElement: node, querySelectorAll: (selector: string) => files.filter(file => selector.startsWith("link") ? file.tagName === "LINK" : file.tagName === "SCRIPT") };
  const window: Record<string, unknown> = {
    document, location: { get href() { return state.href; }, hostname: url.hostname, pathname: url.pathname, reload: () => { state.reloads++; } },
    history: { state: null, replaceState: (_state: unknown, _title: string, next: string) => { state.href = next; } }, stop: () => { state.stops++; },
    navigator: { userAgent: options.ua ?? "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1" },
    performance: { getEntriesByName: (name: string) => [{ responseStatus: status[name], decodedBodySize: size[name] }].filter(entry => entry.responseStatus !== undefined || entry.decodedBodySize !== undefined) },
    addEventListener: (name: string, fn: (event: unknown) => void) => { (listeners[name] ??= []).push(fn); },
    removeEventListener: (name: string, fn: (event: unknown) => void) => { listeners[name] = (listeners[name] ?? []).filter(item => item !== fn); },
    setTimeout: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; },
    Date: { now: () => state.now },
    get sessionStorage() {
      if (!store) throw new Error("저장소가 막혀 있다");
      return { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } };
    },
  };
  window.window = window;
  runInNewContext(PAGE_FILES_BOOT_SCRIPT, window);
  const fire = (name: string, event: unknown = {}) => { for (const fn of [...(listeners[name] ?? [])]) fn(event); };
  return {
    state, timers, added, made, store, fire,
    covered: () => attrs["data-page-files"] ?? null,
    /** 서버가 '없다'고 답했다 — 크롬은 404 를, 사파리는 크기 0 인 기록만 남긴다 */
    lose: (file: El, browser: "크롬" | "사파리" = "크롬") => { const name = (file.href ?? file.src)!; if (browser === "크롬") status[name] = 404; else size[name] = 0; fire("error", { target: file }); },
    /** 이동 · 멈춤 · 끊김으로 못 받았다 — 크롬은 0 을 적고, 사파리는 기록이 없다(2026-12-31 두 브라우저에서 잰 것) */
    abandon: (file: El, browser: "크롬" | "사파리") => { if (browser === "크롬") status[(file.href ?? file.src)!] = 0; fire("error", { target: file }); },
    wait: () => { for (const timer of timers.splice(0)) { state.now += timer.ms; timer.fn(); } },
    button: () => made.find(el => el.tag === "button") as { onclick: () => void } | undefined,
  };
}

/** 서버가 없다고 답한 꾸밈 파일 하나 */
const GONE = css("gone"), LOST = { [GONE.href!]: 404 };

void (async () => {
  await rule("1-가) 꾸밈 파일이 스크립트보다 먼저 실패했어도 바로 가리고, 정한 시간 뒤 한 번 다시 연다", () => {
    const page = open({ files: [css("a"), GONE], status: LOST });
    assert.equal(page.covered(), "wait", "꾸밈 없는 화면을 보이지 않는다");
    assert.equal(page.state.reloads, 0);
    assert.deepEqual(page.timers.map(timer => timer.ms), [PAGE_FILES_WAITS[0]]);
    page.wait();
    assert.equal(page.state.reloads, 1);
  });
  await rule("1-나) 여는 동안 스크립트 · 꾸밈 파일이 실패하면 가리고 다시 연다 — 여럿이 실패해도 한 번만", () => {
    const page = open();
    assert.equal(page.covered(), null, "멀쩡하면 아무것도 하지 않는다");
    page.lose(js("a")); page.lose(js("b")); page.lose(css("c"));
    assert.equal(page.covered(), "wait");
    page.wait();
    assert.equal(page.state.reloads, 1);
  });
  await rule("1-가-2) 못 받은 것과 없는 것은 다르다 — 이동 · 멈춤 · 끊김으로 못 받은 파일에는 손대지 않는다", () => {
    for (const browser of ["크롬", "사파리"] as const) {
      const page = open({ files: [css("a", null)] });
      page.abandon(js("a"), browser); page.abandon(css("b", null), browser); page.fire("load"); page.wait();
      assert.equal(page.covered(), null, `${browser}: 카카오 로그인으로 가는 길을 다시 열기로 취소하지 않는다`);
      assert.equal(page.state.reloads, 0, browser);
      const lost = open(); lost.lose(js("a"), browser);
      assert.equal(lost.covered(), "wait", `${browser}: 서버가 없다고 답한 것은 안다`);
    }
  });
  await rule("1-가-3) 사파리는 답을 적어 두지 않는다 — 규칙 0개이면서 받은 크기도 0일 때만 빠진 것으로 본다", () => {
    const lost = css("a", { cssRules: [] }), full = css("a", { cssRules: [1] }), none = css("a", null);
    assert.equal(open({ files: [none], size: { [none.href!]: 0 } }).covered(), "wait");
    assert.equal(open({ files: [lost], size: { [lost.href!]: 0 } }).covered(), "wait");
    assert.equal(open({ files: [full], size: { [full.href!]: 0 } }).covered(), null, "저장된 파일의 크기를 0 으로 적는 브라우저가 있어도 규칙이 있으면 멀쩡하다");
    assert.equal(open({ files: [lost], size: { [lost.href!]: 12 } }).covered(), null, "글만 있고 규칙이 없는 CSS 도 온 것이다");
    assert.equal(open({ files: [lost] }).covered(), null, "모르면 실패로 치지 않는다");
  });
  await rule("1-다) 먼저 실패한 스크립트도 놓치지 않는다 — 브라우저가 적어 둔 답(404)으로 안다", () => {
    const lost = js("a");
    assert.equal(open({ files: [lost], status: { [lost.src!]: 404 } }).covered(), "wait");
    assert.equal(open({ files: [lost], status: { [lost.src!]: 200 } }).covered(), null);
    assert.equal(open({ files: [lost] }).covered(), null, "답을 모르면 실패로 치지 않는다");
    assert.equal(open({ files: [{ ...lost, noModule: true }], status: { [lost.src!]: 404 } }).covered(), null, "옛 브라우저용 파일은 보지 않는다");
  });
  await rule("1-라) 다 받은 순간(load) 한 번 더 본다", () => {
    const late = css("late", { cssRules: [1] }), page = open({ files: [late], size: { [late.href!]: 0 } });
    late.sheet = null;
    page.fire("load");
    assert.equal(page.covered(), "wait");
  });
  await rule("1-마) 가리는 순간 뒤의 화면을 멈추고, 그 사이 주소가 바뀌었어도 처음 연 주소로 다시 연다", () => {
    const first = "https://oneulstart.com/account#access_token=a&refresh_token=b";
    const page = open({ files: [GONE], status: LOST, url: first });
    assert.equal(page.state.stops, 1, "나머지 문서 · 스크립트를 더 받지 않는다");
    page.state.href = "https://oneulstart.com/account";
    page.wait();
    assert.deepEqual([page.state.reloads, page.state.href], [1, first]);
    assert.equal(open({ files: [css("a")] }).state.stops, 0, "멀쩡하면 멈추지 않는다");
  });
  await rule("2-가) 이어서 실패하면 점점 길게 기다리고, 정한 횟수 뒤에는 멈추고 안내와 [다시 시도]", () => {
    const store = new Map<string, string>(), waits: number[] = [];
    let now = 1_000_000;
    for (let round = 0; round < PAGE_FILES_WAITS.length + 3; round++) {
      const page = open({ files: [GONE], status: LOST, store, now });
      waits.push(...page.timers.map(timer => timer.ms));
      page.wait(); now = page.state.now + 1500;
      if (round < PAGE_FILES_WAITS.length) { assert.equal(page.state.reloads, 1, `${round + 1}번째`); assert.equal(page.button(), undefined); continue; }
      assert.equal(page.state.reloads, 0, "더는 스스로 다시 열지 않는다");
      assert.equal(page.covered(), "stop");
      assert.ok(page.added.includes("화면을 불러오지 못했어요") && page.added.includes("다시 시도"), "무슨 일인지와 누를 단추가 있다");
      if (round === PAGE_FILES_WAITS.length + 2) { page.button()!.onclick(); assert.equal(page.state.reloads, 1, "단추는 다시 연다"); assert.equal(store.has(PAGE_FILES_KEY), false, "누르면 처음부터 다시 센다"); }
    }
    assert.deepEqual(waits, [...PAGE_FILES_WAITS]);
    assert.ok(PAGE_FILES_WAITS.every((ms, at) => ms >= 1000 && (!at || ms > PAGE_FILES_WAITS[at - 1])), "갈수록 길게");
    assert.ok(PAGE_FILES_WAITS.reduce((sum, ms) => sum + ms, 0) <= 20_000, "안내 없이 20초 넘게 기다리게 하지 않는다");
    assert.ok(PAGE_FILES_FORGET_MS > PAGE_FILES_WAITS.at(-1)! * 2, "기다리는 사이에 센 것을 잊지 않는다");
  });
  await rule("2-나) 저장소가 막혀 셀 수 없으면 스스로 다시 열지 않고 안내만", () => {
    const page = open({ files: [GONE], status: LOST, store: null });
    page.wait();
    assert.equal(page.state.reloads, 0);
    assert.equal(page.covered(), "stop");
    page.button()!.onclick();
    assert.equal(page.state.reloads, 1);
  });
  await rule("2-다) 실패를 알기까지 오래 걸려도 센 것을 잊지 않는다 — 단추 없이 끝없이 다시 열지 않는다", () => {
    const page = open({ store: new Map([[PAGE_FILES_KEY, JSON.stringify({ n: PAGE_FILES_WAITS.length, t: 1_000_000 })]]), now: 1_000_500 });
    page.state.now += PAGE_FILES_FORGET_MS * 2;
    page.lose(js("slow"));
    assert.equal(page.covered(), "stop");
  });
  await rule("2-라) 잘 열리면 센 것을 지우고, 오래된 셈은 잊는다", () => {
    const store = new Map([[PAGE_FILES_KEY, JSON.stringify({ n: 3, t: 1_000_000 })]]);
    open({ files: [css("a")], store, now: 1_001_000 }).fire("load");
    assert.equal(store.size, 0);
    const old = open({ files: [GONE], status: LOST, store: new Map([[PAGE_FILES_KEY, JSON.stringify({ n: 99, t: 1 })]]), now: PAGE_FILES_FORGET_MS + 2 });
    assert.deepEqual(old.timers.map(timer => timer.ms), [PAGE_FILES_WAITS[0]]);
  });
  await rule("3-가) 다 열린 뒤에는 파일이 실패해도 가리거나 다시 열지 않는다", () => {
    const page = open({ files: [css("a")] });
    page.fire("load");
    page.lose(js("late")); page.lose(css("late")); page.wait();
    assert.equal(page.covered(), null);
    assert.equal(page.state.reloads, 0);
  });
  await rule("3-나) 그림 · 바깥 스크립트 · 미리 받기 · 코드 오류는 상관없다", () => {
    const page = open();
    for (const target of [{ tagName: "IMG", src: "https://oneulstart.com/_next/static/media/a.png" }, { tagName: "SCRIPT", src: "https://t1.kakaocdn.net/sdk.js" }, { tagName: "LINK", rel: "preload", href: css("a").href }, null, {}]) page.fire("error", { target });
    assert.equal(page.covered(), null);
  });
  await rule("3-다) 검색 로봇에는 손대지 않는다 — 파일을 다 받지 않는 로봇이 안내 화면을 우리 화면으로 적어 간다", () => {
    for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)", "Mozilla/5.0 (compatible; Daum/4.1; +http://cs.daum.net/faq/15/4118.html)", "facebookexternalhit/1.1"]) assert.equal(open({ files: [GONE], status: LOST, ua }).covered(), null, ua);
    assert.equal(open({ files: [GONE], status: LOST, ua: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 DaumApps/9.0" }).covered(), "wait", "다음 앱 안 브라우저는 손님이다");
  });
  await rule("3-라) 손님의 공개 홈페이지 · 내 도메인을 가릴 때는 오늘창업 로고를 보이지 않는다", () => {
    const style = (url: string) => open({ files: [GONE], status: LOST, url }).added.join("");
    assert.match(style("https://oneulstart.com/account"), /today-startup-mark/);
    for (const url of ["https://oneulstart.com/launch/abc", "https://my-cafe.co.kr/"]) assert.doesNotMatch(style(url), /today-startup/, url);
  });
  await rule("3-마) 맨 위 레이아웃의 머리에 들어 있고, 휴대폰 틀 다음이다(PC 의 바깥 틀 문서에서는 돌지 않는다)", () => {
    const layout = read("app/layout.tsx"), head = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    assert.ok(head.indexOf("PHONE_FRAME_BOOT_SCRIPT") >= 0 && head.indexOf("PAGE_FILES_BOOT_SCRIPT") > head.indexOf("PHONE_FRAME_BOOT_SCRIPT"));
    assert.doesNotMatch(PAGE_FILES_BOOT_SCRIPT, /<\/script/i);
  });
  await rule("3-바) 화면 규칙(.mjs)의 열쇠 · 횟수와 첫 로딩의 그림 주소가 이 스크립트와 같다", () => {
    const screen = read("scripts/ui-rules.d/page-files-missing.mjs"), loading = read("components/first-loading.tsx");
    assert.ok(screen.includes(`KEY = "${PAGE_FILES_KEY}", TRIES = ${PAGE_FILES_WAITS.length};`));
    for (const path of ["/loading/light.webp", "/today-startup-mark-2026-128.webp"]) assert.ok(PAGE_FILES_BOOT_SCRIPT.includes(`url(${path})`) && loading.includes(`"${path}"`), path);
  });
  await rule("4) 늦게 받는 파일이 빠진 오류면 [다시 시도]가 화면을 새로 열고, 다른 오류면 그 자리에서 다시 그린다", () => {
    const calls: string[] = [], reload = () => { calls.push("reload"); }, reset = () => { calls.push("reset"); };
    retryScreen(Object.assign(new Error("Failed to load chunk /_next/static/chunks/a.js"), { name: "ChunkLoadError" }), reset, reload);
    retryScreen(new Error("다른 오류"), reset, reload);
    assert.deepEqual(calls, ["reload", "reset"]);
    for (const path of ["app/error.tsx", "app/global-error.tsx"]) assert.match(read(path), /onClick=\{\(\) => retryScreen\(error, reset\)\}/, path);
  });

  const root = mkdtempSync(join(tmpdir(), "page-files-"));
  try {
    const assets = join(root, "assets"), kept = join(root, "kept"), day = 86_400_000;
    const build = (files: Record<string, string>) => { rmSync(assets, { recursive: true, force: true }); for (const [path, text] of Object.entries(files)) { const at = join(assets, "_next/static", path); mkdirSync(join(at, ".."), { recursive: true }); writeFileSync(at, text); } writeFileSync(join(assets, "robots.txt"), "x"); };
    const served = (path: string) => { const at = join(assets, "_next/static", path); return existsSync(at) ? readFileSync(at, "utf8") : null; };
    await rule("5-가) 새 배포에 지난 배포의 파일이 함께 실린다 — 새 파일은 덮지 않는다", () => {
      build({ "chunks/a.js": "a", "chunks/same.js": "옛", "one/_buildManifest.js": "1" });
      assert.deepEqual(keepPageFiles({ assets, kept, now: day }), { current: 3, added: 0, dropped: 0 }, "처음에는 실을 것이 없다");
      build({ "chunks/b.js": "b", "chunks/same.js": "새", "two/_buildManifest.js": "2" });
      assert.deepEqual(keepPageFiles({ assets, kept, now: 2 * day }), { current: 3, added: 2, dropped: 0 });
      assert.deepEqual([served("chunks/a.js"), served("chunks/b.js"), served("chunks/same.js"), served("one/_buildManifest.js")], ["a", "b", "새", "1"]);
    });
    await rule("5-나) 마지막으로 쓰인 지 정한 날이 지난 파일은 뺀다 — 지금 배포의 파일은 언제나 남는다", () => {
      build({ "chunks/c.js": "c" });
      const result = keepPageFiles({ assets, kept, now: (KEEP_DAYS + 1.5) * day });
      assert.deepEqual([served("chunks/a.js"), served("chunks/b.js"), served("chunks/c.js")], [null, "b", "c"]);
      assert.equal(result.dropped, 2);
      assert.ok(KEEP_DAYS >= 7, "며칠째 열어 둔 화면도 산다");
    });
    await rule("5-다) 파일 수가 한도에 닿지 않게 오래된 것부터 뺀다", () => {
      build({ "chunks/d.js": "d", "chunks/e.js": "e" });
      keepPageFiles({ assets, kept, now: (KEEP_DAYS + 2) * day, maxFiles: 3 });
      assert.deepEqual([served("chunks/b.js"), served("chunks/c.js"), served("chunks/d.js"), served("chunks/e.js")], [null, "c", "d", "e"]);
    });
    await rule("5-라) 모아 둔 것이 상해도 배포는 멈추지 않는다 · 화면 파일이 없는 빌드는 멈춘다", () => {
      for (const broken of ["{깨짐", "null", "[]", "3"]) {
        writeFileSync(join(kept, "seen.json"), broken);
        build({ "chunks/f.js": "f" });
        assert.equal(keepPageFiles({ assets, kept, now: 99 * day }).current, 1, broken);
      }
      rmSync(join(assets, "_next"), { recursive: true });
      assert.throws(() => keepPageFiles({ assets, kept, now: 99 * day }), /_next\/static/);
      assert.deepEqual(readdirSync(assets), ["robots.txt"]);
    });
  } finally { rmSync(root, { recursive: true, force: true }); }

  await rule("5-마) 배포 · 올리기가 묶은 뒤 올리기 전에 싣고, 배포 작업이 모아 둔 파일을 앞에서 꺼내 성공한 뒤 넣는다", () => {
    const scripts = JSON.parse(read("package.json")).scripts as Record<string, string>;
    for (const name of ["deploy", "upload"]) assert.match(scripts[name], /npm run bundle:server && node scripts\/keep-page-files\.mjs && opennextjs-cloudflare /, name);
    const flow = read(".github/workflows/deploy.yml"), at = (text: string) => { const found = flow.indexOf(text); assert.ok(found > 0, text); return found; };
    const deploy = at("run: npm run deploy");
    assert.ok(at("uses: actions/cache/restore@v4") < deploy && at("uses: actions/cache/save@v4") > deploy);
    assert.equal(flow.match(/path: \.open-next-kept$/gm)?.length, 2, "꺼내는 곳 · 넣는 곳이 같은 폴더");
    // 열쇠가 매번 같으면 처음 넣은 것에서 굳고, 앞머리로 찾지 않으면 하나도 못 꺼낸다 — 둘 다 조용히 꺼진다
    assert.equal(flow.match(/key: page-files-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}$/gm)?.length, 2, "배포마다 새 열쇠");
    assert.match(flow, /restore-keys: page-files-$/m, "가장 최근 것을 앞머리로 찾는다");
    const save = flow.slice(flow.lastIndexOf("- name:", at("uses: actions/cache/save@v4")), at("- name: Warm up"));
    assert.match(save, /if: always\(\)/, "올린 뒤 다음 배포에 밀려 취소돼도 모아 둔다"); assert.match(save, /continue-on-error: true/, "모으기가 실패해도 배포는 성공이다");
    assert.match(read(".gitignore"), /^\.open-next-\*$/m, "모아 둔 파일은 저장소에 올리지 않는다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
})();
