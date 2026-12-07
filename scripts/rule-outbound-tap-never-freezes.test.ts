import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 바깥으로 나가는 탭 하나가 화면 전체의 입력을 막는 상태를 만들지 않는다.
 * 2026-12-07 운영 iOS(앱 · 375): 대화의 링크 카드를 한 번 누른 뒤 앱 전체가 탭을 받지 않았다(입력칸도 초점이 안 감 · 앱을 껐다 켜야 풀림).
 *   같은 날 앞서 '눌린 모양이 남는다'를 고친 눌림 지움(lib/client/press-reset.ts — #783)이 그 탭마다 도는 유일한 우리 코드라 먼저 의심했다.
 *   그 자체로 입력을 막는 길은 없었지만, 구조로 다음을 건다(사례가 아니라 규칙):
 *   ⑥ 눌린 상태를 걸어 두는 표시는 시간 제한으로도 반드시 풀린다(손가락이 오지 않아도) · 글쇠 · touchstart 로도 풀린다
 *   ⑦ 표시는 누름 모양(축소 · 어둡게 · 탭 강조)만 끈다 — CSS 에 입력을 막는 성질이 없고, 누를 수 있는 것의 :active 에만 걸린다
 *      (html · body 가 :active 로 남아도 문서 전체 '모든 것'에 걸리지 않는다). 눌림 지움 코드는 inert · pointer-events · overflow · style 을 만지지 않는다
 *   ⑧ 글 칸(입력칸 · 글 상자 · contenteditable)의 초점은 앱이 숨을 때 빼앗지 않는다(키보드를 억지로 내리지 않는다)
 *   ⑨ 앱 안에서 앱 밖 주소로 나가는 새 창 링크는 그 탭 안에서 떠나지 않는다 — 기본 동작을 막고, 웹뷰가 탭을 마무리한 뒤(OUTBOUND_LEAVE_DELAY_MS)
 *      같은 창 주소 이동으로 한 번만 넘긴다. 웹 브라우저 · 앱이 안에서 여는 주소 · 이미 막힌 누름 · 보조 단추는 그대로 둔다
 *   ⑩ 앱이 안에서 여는 주소 목록은 mobile/capacitor.config.json 한 곳에서 읽는다 · 대화의 링크 카드는 이 길(새 창 링크)을 탄다
 * 함께 도는 곳: scripts/rule-outbound-press-clears.test.ts 끝에서 이 파일을 부른다(신뢰성 시험 목록에 그 파일이 있다).
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type Ev = { type: string; target?: unknown; defaultPrevented?: boolean; button?: number; metaKey?: boolean; prevented?: number; preventDefault?(): void };
type Listener = (event: Ev) => void;
function fakeDom() {
  const capture = new Map<string, Listener[]>(), bubble = new Map<string, Listener[]>();
  const isCapture = (options?: boolean | { capture?: boolean }) => (typeof options === "boolean" ? options : !!options?.capture);
  const on = (type: string, fn: Listener, options?: boolean | { capture?: boolean }) => { const map = isCapture(options) ? capture : bubble; map.set(type, [...(map.get(type) ?? []), fn]); };
  const off = (type: string, fn: Listener, options?: boolean | { capture?: boolean }) => { const map = isCapture(options) ? capture : bubble; map.set(type, (map.get(type) ?? []).filter((item) => item !== fn)); };
  const attrs = new Map<string, string>();
  const root = { setAttribute: (key: string, value: string) => attrs.set(key, value), removeAttribute: (key: string) => attrs.delete(key) };
  const doc = { documentElement: root, visibilityState: "visible", activeElement: null as unknown, addEventListener: on, removeEventListener: off };
  const left: string[] = [];
  const win = { addEventListener: on, removeEventListener: off, location: { hostname: "oneulstart.com", href: "https://oneulstart.com/plan/talk", assign: (url: string) => { left.push(`assign:${url}`); } } };
  let clock = 0, nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const setTimer = (fn: () => void, ms: number) => { const id = nextId++; timers.set(id, { at: clock + ms, fn }); return id; };
  const clearTimer = (id: unknown) => { timers.delete(id as number); };
  const advance = (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); clock = due[1].at; due[1].fn();
    }
    clock = end;
  };
  const fire = (type: string, extra: Partial<Ev> = {}) => {
    const event: Ev = { type, button: 0, defaultPrevented: false, prevented: 0, ...extra };
    event.preventDefault = () => { event.prevented! += 1; event.defaultPrevented = true; };
    for (const fn of capture.get(type) ?? []) fn(event);
    for (const fn of bubble.get(type) ?? []) fn(event);
    return event;
  };
  const link = (href: string, blank = true) => { const a = { href, blurred: 0, tagName: "A", blur() { this.blurred += 1; }, closest: (sel: string) => (sel.startsWith('a[target="_blank"]') && blank ? a : null) }; return a; };
  const count = () => [...capture.values(), ...bubble.values()].reduce((sum, list) => sum + list.length, 0);
  return { doc, win, fire, link, attrs, left, advance, setTimer, clearTimer, count, pending: () => timers.size };
}

async function main() {
  const mod = await import("../lib/client/press-reset");
  const { installPressReset, PRESS_RESET_ATTR, PRESS_RESET_MAX_MS, OUTBOUND_LEAVE_DELAY_MS, APP_NAV_HOSTS, staysInApp } = mod as typeof mod & Record<string, never>;
  const install = (dom: ReturnType<typeof fakeDom>, native: boolean) => installPressReset(dom.doc as never, dom.win as never, { native: () => native, leave: (url: string) => dom.left.push(`leave:${url}`), setTimeout: dom.setTimer, clearTimeout: dom.clearTimer } as never);

  await rule("⑥ 눌린 상태 표시는 시간 제한으로도 반드시 풀린다 — 손가락이 오지 않아도 · 글쇠 · touchstart 로도", () => {
    assert.equal(typeof PRESS_RESET_MAX_MS, "number", "시간 제한 값이 있다(PRESS_RESET_MAX_MS)");
    assert.ok(PRESS_RESET_MAX_MS > 0 && PRESS_RESET_MAX_MS <= 15_000, "시간 제한은 15초 이하");
    const dom = fakeDom();
    const stop = install(dom, false);
    dom.doc.visibilityState = "hidden"; dom.fire("visibilitychange");
    assert.equal(dom.attrs.has(PRESS_RESET_ATTR), true);
    dom.doc.visibilityState = "visible"; dom.fire("visibilitychange");
    dom.advance(PRESS_RESET_MAX_MS - 1);
    assert.equal(dom.attrs.has(PRESS_RESET_ATTR), true, "제한 전에는 남는다");
    dom.advance(1);
    assert.equal(dom.attrs.has(PRESS_RESET_ATTR), false, "다시 보인 뒤 제한 시간이면 손가락 없이도 풀린다");
    dom.fire("click", { target: dom.link("https://example.com/") });
    assert.equal(dom.attrs.has(PRESS_RESET_ATTR), true);
    dom.advance(PRESS_RESET_MAX_MS);
    assert.equal(dom.attrs.has(PRESS_RESET_ATTR), false, "새 창 링크로 건 표시도 제한 시간이면 풀린다");
    for (const type of ["touchstart", "keydown", "pointerdown"]) {
      dom.fire("pagehide");
      assert.equal(dom.attrs.has(PRESS_RESET_ATTR), true);
      dom.fire(type);
      assert.equal(dom.attrs.has(PRESS_RESET_ATTR), false, `${type} 로 풀린다`);
    }
    stop();
    assert.equal(dom.count(), 0, "치우면 듣던 것을 모두 뗀다");
    assert.equal(dom.pending(), 0, "치우면 걸린 시간도 모두 지운다");
  });

  await rule("⑦ 눌림 지움은 입력을 막지 않는다 — 누름 모양만 끄고, 누를 수 있는 것의 :active 에만 걸린다", () => {
    const css = read("app/globals.css");
    const blocks = [...css.matchAll(/([^{}]*\[data-press-reset\][^{}]*)\{([^}]*)\}/g)];
    assert.ok(blocks.length > 0, "표시 규칙이 있다");
    for (const [, selector, body] of blocks) {
      const props = body.split(";").map((part) => part.split(":")[0].trim()).filter(Boolean);
      for (const prop of props) assert.ok(["scale", "filter", "-webkit-tap-highlight-color", "transition"].includes(prop), `표시 규칙은 누름 모양만 — '${prop}' 는 쓰지 않는다`);
      for (const one of selector.split(",")) {
        const active = one.slice(one.indexOf("[data-press-reset]"));
        assert.doesNotMatch(active, /\]\s+:active/, `':active' 앞에 누를 수 있는 것을 적는다(html · body 가 :active 면 문서 전체에 걸린다): ${one.trim()}`);
      }
    }
    const source = read("lib/client/press-reset.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const bad of [/\binert\b/, /pointerEvents|pointer-events/, /\boverflow\b/, /\.style\b/, /\.classList\b/, /showModal|\.focus\(\)/]) assert.doesNotMatch(source, bad, `눌림 지움 코드는 입력을 막을 수 있는 것을 만지지 않는다: ${bad}`);
    const link = /a\[target="_blank"\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    assert.doesNotMatch(link, /pointer-events|visibility|display/, "새 창 링크 규칙도 누름 모양만");
  });

  await rule("⑧ 앱이 숨을 때 글 칸(입력칸 · 글 상자 · contenteditable)의 초점은 빼앗지 않는다 — 링크 · 단추만 놓는다", () => {
    for (const field of [{ tagName: "TEXTAREA" }, { tagName: "INPUT" }, { tagName: "DIV", isContentEditable: true }]) {
      const dom = fakeDom();
      let blurred = 0;
      dom.doc.activeElement = { ...field, blur: () => { blurred += 1; } };
      const stop = install(dom, true);
      dom.doc.visibilityState = "hidden"; dom.fire("visibilitychange"); dom.fire("pagehide");
      assert.equal(blurred, 0, `${field.tagName} 초점은 그대로`);
      assert.equal(dom.attrs.has(PRESS_RESET_ATTR), true, "표시는 단다");
      stop();
    }
    const dom = fakeDom();
    let blurred = 0;
    dom.doc.activeElement = { tagName: "BUTTON", blur: () => { blurred += 1; } };
    const stop = install(dom, true);
    dom.fire("pagehide");
    assert.equal(blurred, 1, "단추 초점은 놓는다");
    stop();
  });

  await rule("⑨ 앱 안에서 앱 밖 주소로 나가는 새 창 링크는 그 탭 안에서 떠나지 않는다 — 탭을 마무리한 뒤 한 번만", () => {
    assert.equal(typeof OUTBOUND_LEAVE_DELAY_MS, "number", "떠나기 전 기다림 값이 있다(OUTBOUND_LEAVE_DELAY_MS)");
    assert.ok(OUTBOUND_LEAVE_DELAY_MS >= 250 && OUTBOUND_LEAVE_DELAY_MS <= 600, "탭 강조가 끝날 만큼 · 손님이 느리다고 느끼지 않을 만큼(250~600)");
    const dom = fakeDom();
    const stop = install(dom, true);
    const out = dom.link("https://example.com/news");
    const first = dom.fire("click", { target: out });
    assert.equal(first.prevented, 1, "그 탭의 기본 동작(새 창 → 곧바로 앱 밖)을 막는다");
    assert.deepEqual(dom.left, [], "그 탭 안에서는 떠나지 않는다");
    dom.fire("click", { target: out });
    dom.advance(OUTBOUND_LEAVE_DELAY_MS);
    assert.deepEqual(dom.left, ["leave:https://example.com/news"], "탭을 마무리한 뒤 한 번만 넘긴다(두 번 눌러도)");
    dom.fire("click", { target: out });
    dom.advance(OUTBOUND_LEAVE_DELAY_MS);
    assert.equal(dom.left.length, 2, "다음 탭은 다시 연다(막힘이 남지 않는다)");
    for (const href of ["https://oneulstart.com/plan/my", "https://accounts.kakao.com/login", "https://abc.supabase.co/auth"]) {
      const event = dom.fire("click", { target: dom.link(href) });
      assert.equal(event.prevented, 0, `앱이 안에서 여는 주소는 그대로: ${href}`);
    }
    for (const extra of [{ defaultPrevented: true }, { button: 1 }, { metaKey: true }]) {
      const event = dom.fire("click", { target: dom.link("https://example.com/"), ...extra });
      assert.equal(event.prevented, 0, `이미 막힌 누름 · 보조 단추 · 글쇠 섞은 누름은 그대로: ${JSON.stringify(extra)}`);
    }
    const tel = dom.fire("click", { target: dom.link("tel:0212345678") });
    assert.equal(tel.prevented, 0, "웹 주소가 아니면 그대로");
    dom.advance(OUTBOUND_LEAVE_DELAY_MS * 2);
    assert.equal(dom.left.length, 2);
    stop();
    const web = fakeDom();
    const stopWeb = install(web, false);
    const event = web.fire("click", { target: web.link("https://example.com/") });
    assert.equal(event.prevented, 0, "웹 브라우저에서는 바꾸지 않는다");
    web.advance(OUTBOUND_LEAVE_DELAY_MS * 2);
    assert.deepEqual(web.left, []);
    stopWeb();
    const pending = fakeDom();
    const stopPending = install(pending, true);
    pending.fire("click", { target: pending.link("https://example.com/") });
    stopPending();
    pending.advance(OUTBOUND_LEAVE_DELAY_MS * 2);
    assert.deepEqual(pending.left, [], "치우면 기다리던 이동도 지운다");
  });

  await rule("⑩ 앱이 안에서 여는 주소 목록은 mobile/capacitor.config.json 한 곳 · 대화의 링크 카드는 새 창 링크(이 길)", () => {
    const config = JSON.parse(read("mobile/capacitor.config.json")) as { server: { allowNavigation: string[] } };
    assert.deepEqual([...APP_NAV_HOSTS], config.server.allowNavigation);
    assert.match(read("lib/client/press-reset.ts"), /from "\.\.\/\.\.\/mobile\/capacitor\.config\.json"/, "목록을 다시 적지 않고 설정을 읽는다");
    assert.equal(staysInApp("sub.kakao.com", "oneulstart.com"), true);
    assert.equal(staysInApp("kakao.com.evil.io", "oneulstart.com"), false);
    assert.equal(staysInApp("example.com", "oneulstart.com"), false);
    assert.match(read("app/plan/talk/TalkLinkPreview.tsx"), /target="_blank"/, "링크 카드는 새 창 링크");
    assert.match(read("components/press-reset.tsx"), /installPressReset\(document, window\)/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-outbound-tap-never-freezes: all rules passed");
}
/** 끝나기를 기다릴 수 있게(scripts/rule-outbound-press-clears.test.ts 가 부른다) */
export const done = main();
