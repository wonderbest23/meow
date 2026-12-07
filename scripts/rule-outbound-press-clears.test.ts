import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 앱 밖으로 나가는 링크(새 창 · 바깥 브라우저)를 눌렀다 돌아오면 눌린 모양이 남지 않는다.
 * 2026-12-07 운영 iOS: 대화의 링크 카드(사이트 그림 + 이름 + 주소)를 한 번 누르고 돌아오면 그림이 어둡게 눌린 채 남았다.
 *   누르는 손가락이 떨어지기 전에 앱이 바깥 브라우저로 넘어가 웹뷰가 손 뗌(touchend)을 받지 못하면, 누르는 동안의 모양(:active 축소 · 탭 강조 ·
 *   초점)이 돌아온 뒤에도 남는다(WebKit). 그래서 화면마다 고치지 않고 한 곳(lib/client/press-reset.ts)에서:
 *   ① 새 창 링크를 누르면 그 링크의 초점을 놓고, 문서에 '눌림 지움' 표시를 단다   ② 화면이 숨겨질 때(pagehide · visibilitychange hidden)도 같은 표시
 *   ③ 다음에 손가락을 대면(pointerdown) 표시를 뗀다 — 그때부터 누름 모양은 다시 정상
 *   ④ 표시가 있는 동안 CSS 가 누름 모양(축소 · 탭 강조 · 어둡게)을 끈다(app/globals.css)   ⑤ 모든 화면에 한 번 깔린다(app/layout.tsx)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

type Listener = (event: { target?: unknown; type: string }) => void;
function fakeDom() {
  const listeners = new Map<string, Listener[]>();
  const on = (type: string, fn: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  const off = (type: string, fn: Listener) => listeners.set(type, (listeners.get(type) ?? []).filter((item) => item !== fn));
  const attrs = new Map<string, string>();
  const root = { setAttribute: (key: string, value: string) => attrs.set(key, value), removeAttribute: (key: string) => attrs.delete(key), hasAttribute: (key: string) => attrs.has(key) };
  let blurred = 0;
  const doc = { documentElement: root, visibilityState: "visible", activeElement: { blur: () => { blurred += 1; } } as { blur(): void } | null, addEventListener: on, removeEventListener: off };
  const win = { addEventListener: on, removeEventListener: off };
  const fire = (type: string, target?: unknown) => { for (const fn of listeners.get(type) ?? []) fn({ type, target }); };
  const link = (targetBlank: boolean) => { const a = { blurred: 0, blur() { this.blurred += 1; }, closest: (sel: string) => (sel.includes("a[") && targetBlank ? a : null) }; return a; };
  return { doc, win, fire, link, attrs, blurred: () => blurred, count: () => [...listeners.values()].reduce((sum, list) => sum + list.length, 0) };
}

async function main() {
  const mod = await import("../lib/client/press-reset").catch(() => null) as typeof import("../lib/client/press-reset") | null;

  await rule("①③ 새 창 링크를 누르면 초점을 놓고 표시를 달고, 다음 손가락에 뗀다 — 같은 창 링크 · 다른 누름은 표시하지 않는다", () => {
    assert.ok(mod, "lib/client/press-reset.ts 가 있다");
    const dom = fakeDom();
    const stop = mod!.installPressReset(dom.doc as never, dom.win as never);
    const inside = dom.link(false);
    dom.fire("click", inside);
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), false, "앱 안 링크는 표시하지 않는다");
    const out = dom.link(true);
    dom.fire("click", out);
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), true, "새 창 링크를 누르면 표시");
    assert.equal(out.blurred, 1, "그 링크의 초점을 놓는다");
    dom.fire("pointerdown", inside);
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), false, "다음 손가락에 뗀다");
    stop();
    assert.equal(dom.count(), 0, "치우면 듣던 것을 모두 뗀다");
  });

  await rule("② 화면이 숨겨지면(pagehide · visibilitychange hidden) 표시를 달고 초점을 놓는다 — 보이게 될 때는 달지 않는다", () => {
    const dom = fakeDom();
    const stop = mod!.installPressReset(dom.doc as never, dom.win as never);
    dom.doc.visibilityState = "visible"; dom.fire("visibilitychange");
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), false);
    dom.doc.visibilityState = "hidden"; dom.fire("visibilitychange");
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), true);
    assert.ok(dom.blurred() >= 1, "초점을 놓는다");
    dom.fire("pointerdown"); dom.fire("pagehide");
    assert.equal(dom.attrs.has(mod!.PRESS_RESET_ATTR), true, "pagehide 도");
    stop();
  });

  await rule("④ 표시가 있는 동안 CSS 가 누름 모양(축소 · 탭 강조 · 어둡게)을 끈다 — 새 창 링크는 표시와 상관없이 탭 강조 없음", () => {
    const css = read("app/globals.css");
    const attr = mod!.PRESS_RESET_ATTR;
    const block = css.slice(css.indexOf(`html[${attr}]`));
    assert.ok(css.includes(`html[${attr}]`), "표시 규칙이 있다");
    assert.match(block, /scale:\s*none\s*!important/, "축소를 끈다");
    assert.match(block, /-webkit-tap-highlight-color:\s*transparent\s*!important/, "탭 강조를 끈다");
    assert.match(block, /filter:\s*none\s*!important/, "어둡게를 끈다");
    assert.match(css, /a\[target="_blank"\][^{]*\{[^}]*-webkit-tap-highlight-color:\s*transparent/, "새 창 링크는 늘 탭 강조 없음");
  });

  await rule("⑤ 모든 화면에 한 번 — app/layout.tsx 가 깐다", () => {
    const layout = read("app/layout.tsx");
    assert.match(layout, /<PressReset \/>/);
    assert.match(read("components/press-reset.tsx"), /installPressReset\(document, window\)/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-outbound-press-clears: all rules passed");
  // 이어서 — 바깥으로 나가는 탭 하나가 화면 전체의 입력을 막지 않는다(⑥~⑩). 신뢰성 시험 목록에 따로 한 줄을 더하기 전까지 여기서 함께 돈다
  await (await import("./rule-outbound-tap-never-freezes.test")).done;
}
void main();
