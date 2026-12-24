import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { Window } from "happy-dom";

/*
 * 규칙 시험(동작) — 겹친 창의 Esc · 뒤로. 소스 글자를 보지 않고 happy-dom 에 React 로 실제로 그려 Esc 를 누르고 뒤로(closeTopLayer)를 부른다.
 * 2026-12-24 독립 대조가 잡은 것 둘(홈페이지 시안 고르기 창에 Esc · 뒤로 길을 달면서 생겼다):
 *   가) [크게 보기]에서 Esc 를 누르면 바깥 창까지 나갔다 — 크게 보기는 시안 고르기 창 안에 그려지는데, 바깥 창이 "내 안에서 난 키"라며 같은 Esc 를 함께 받았다
 *       (고르기에서는 홈페이지 화면을 떠났고, 완성에서는 완성 창까지 닫혔다).
 *   나) ← 로 나간 뒤에도 숨은 창이 뒤로 · Esc 를 계속 삼켰다 — 작업실은 한 번 연 칸을 내리지 않고 숨기기만 하는데, 숨은 창의 뒤로 층 · 키 듣개가 살아 있었다
 *       (안드로이드 뒤로가 매번 계획서 탭으로만 갔고, 다른 칸에서 Esc 를 눌러도 계획서 탭으로 끌려갔다).
 * 일반 규칙:
 *   1) Esc · 뒤로는 맨 위 층 하나만 닫는다 — 창 안에 더 열린 창이 있으면 바깥 창은 그 키를 처리하지 않는다(초점이 어디에 있든). 판정 한 곳: components/use-dialog-focus.ts
 *   2) 보이지 않는 창은 키 · 뒤로를 듣지 않는다 — 보임 여부는 ScreenCover 한 곳이 알고, 그 안의 창은 모두 그 값으로 층 · 듣개를 내린다. 다시 보이면 돌아온다
 *   3) 홈페이지의 덮는 창 셋(시안 고르기~완성 · 전체 화면 · 고치기) 모두 같은 규칙
 *   4) 이 훅을 쓰는 다른 창의 동작은 그대로 — 혼자 뜬 창 · 창 안의 판(훅을 쓰지 않는 role="dialog" — 고치기 창의 판들은 바깥 창이 Esc 로 하나씩 닫는다) · 창 안의 <dialog>
 * 칸(크롬 · 실제 AI · DB 0).
 */
let failed = 0;
/** 칸 하나가 띄운 화면 — 칸이 도중에 실패해도 다음 칸에 창(층 · 듣개)이 남지 않게 끝에서 모두 내린다 */
const leftovers: Array<() => Promise<void>> = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
  for (const drop of leftovers.splice(0)) await drop().catch(() => undefined);
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const window = new Window({ url: "http://127.0.0.1/plan/homepage" });
  process.emitWarning = (() => undefined) as typeof process.emitWarning; // happy-dom 의 localStorage 실험 경고 줄 끄기
  const g = globalThis as unknown as Record<string, unknown>;
  for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "Text", "Event", "MouseEvent", "KeyboardEvent", "FocusEvent", "CustomEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "ResizeObserver", "IntersectionObserver", "localStorage", "sessionStorage", "location", "matchMedia", "DOMParser", "SVGElement", "HTMLInputElement", "Image"]) {
    const value = (window as unknown as Record<string, unknown>)[key];
    if (value !== undefined && g[key] === undefined) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  g.IS_REACT_ACT_ENVIRONMENT = true;
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  /* next/font(빌드 때 Next 가 바꿔 주는 글꼴 부품)는 Node 에 없다 — 글꼴 이름만 돌려주는 빈 것으로(홈페이지 렌더러가 부른다. 이 시험은 글꼴을 보지 않는다) */
  const loader = Module as unknown as { _load: (name: string, parent: unknown, isMain: boolean) => unknown };
  const originalLoad = loader._load;
  loader._load = function (name, parent, isMain) {
    if (name === "next/font/local" || name === "next/font/google") { const font = () => ({ className: "", variable: "", style: {} }); return Object.assign(font, { __esModule: true, default: font }); }
    return originalLoad.call(this, name, parent, isMain);
  };
  /* happy-dom 에는 화면 배치가 없다(getClientRects 가 비어 있다) — 보이는 것(숨긴 조상이 없는 것)에만 자리 하나를 준다. 초점을 줄 단추를 고르는 데 쓴다 */
  const ElementProto = (window as unknown as { Element: { prototype: { getClientRects: () => unknown[] } } }).Element.prototype;
  ElementProto.getClientRects = function (this: Element) { return this.closest("[hidden]") ? [] : [{ width: 10, height: 10 }]; };

  const req = Module.createRequire(import.meta.url);
  const React = req("react") as typeof import("react");
  const { createRoot } = req("react-dom/client") as typeof import("react-dom/client");
  const { useDialogFocus } = req("../components/use-dialog-focus") as typeof import("../components/use-dialog-focus");
  const { ScreenCover } = req("../components/screen-cover") as typeof import("../components/screen-cover");
  const { backLayerCount, closeTopLayer } = req("../lib/client/back-stack") as typeof import("../lib/client/back-stack");
  const { HomepagePickThree } = req("../app/plan/homepage/HomepagePickThree") as typeof import("../app/plan/homepage/HomepagePickThree");
  const { landingDraftFromPlan } = req("../lib/landing/from-plan") as typeof import("../lib/landing/from-plan");
  const { homepageDraftOptionsFrom } = req("../lib/landing/pick-three") as typeof import("../lib/landing/pick-three");
  const h = React.createElement;
  const doc = window.document as unknown as Document;
  /** 덮는 창 자리(ScreenCover) — shown: 그 창을 띄운 칸이 보이는가 */
  const cover = (shown: boolean, child: import("react").ReactNode) => h(ScreenCover, { shown, children: child });

  const mount = async (element: import("react").ReactElement) => {
    const host = doc.createElement("div");
    doc.body.appendChild(host);
    const view = createRoot(host);
    const render = async (next: import("react").ReactElement) => { await React.act(async () => { view.render(next); }); await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
    let live = true;
    const unmount = async () => { if (!live) return; live = false; await React.act(async () => view.unmount()); host.remove(); };
    leftovers.push(unmount);
    await render(element);
    return { host, render, unmount };
  };
  /** Esc 한 번 — 지금 초점이 있는 곳에서(없으면 body) */
  const esc = async (from?: Element | null) => {
    const target = from ?? doc.activeElement ?? doc.body;
    await React.act(async () => { target.dispatchEvent(new (window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  };
  /** 안드로이드 뒤로 한 번 — 닫을 것이 있었는가 */
  const back = async () => { let closed = false; await React.act(async () => { closed = closeTopLayer(doc); }); await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); return closed; };
  const click = async (el: Element | null | undefined) => { assert.ok(el, "누를 것이 화면에 있다"); await React.act(async () => { (el as HTMLElement).click(); }); await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); }); };
  const base = backLayerCount();

  /* ── 작은 창(훅만 쓰는 견본) ── */
  type Calls = { outer: number; inner: number };
  function Inner({ calls }: { calls: Calls }) {
    const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: () => { calls.inner++; } });
    return h("div", { ref, role: "dialog", "data-inner": "" }, h("button", { type: "button", "data-inner-button": "" }, "안쪽 닫기"));
  }
  function Outer({ calls, inner, panel = false, native = false }: { calls: Calls; inner: boolean; panel?: boolean; native?: boolean }) {
    const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: () => { calls.outer++; } });
    return h("div", { ref, role: "dialog", "data-outer": "" },
      h("button", { type: "button", "data-outer-button": "" }, "바깥 단추"),
      inner && h(Inner, { calls }),
      panel && h("aside", { role: "dialog", "aria-label": "판" }, h("button", { type: "button", "data-panel-button": "" }, "판 단추")),
      native && h("dialog", { open: true }, h("button", { type: "button", "data-native-button": "" }, "로그인")));
  }

  await rule("1) Esc 는 맨 위 층 하나만 — 안쪽 창이 열려 있으면 바깥 창은 처리하지 않는다(초점이 안쪽 · 바깥 · 잃음 어디든)", async () => {
    const calls: Calls = { outer: 0, inner: 0 };
    const view = await mount(h(Outer, { calls, inner: true }));
    await esc(view.host.querySelector("[data-inner-button]"));
    assert.deepEqual(calls, { outer: 0, inner: 1 }, "초점이 안쪽 창에 있을 때");
    await esc(view.host.querySelector("[data-outer-button]"));
    assert.deepEqual(calls, { outer: 0, inner: 2 }, "초점이 바깥 창 쪽에 남아 있어도 맨 위(안쪽) 창이 받는다");
    await esc(doc.body);
    assert.deepEqual(calls, { outer: 0, inner: 3 }, "초점을 잃었을 때(body)");
    await view.render(h(Outer, { calls, inner: false }));
    await esc(view.host.querySelector("[data-outer-button]"));
    assert.deepEqual(calls, { outer: 1, inner: 3 }, "안쪽 창이 닫히면 바깥 창이 받는다");
    await view.unmount();
    assert.equal(backLayerCount(), base, "내리면 뒤로 층이 남지 않는다");
  });

  await rule("1) 뒤로도 맨 위 층 하나만 — 안쪽 먼저, 그다음 바깥", async () => {
    const calls: Calls = { outer: 0, inner: 0 };
    const view = await mount(h(Outer, { calls, inner: true }));
    assert.equal(backLayerCount(), base + 2);
    assert.equal(await back(), true);
    assert.deepEqual(calls, { outer: 0, inner: 1 });
    await view.render(h(Outer, { calls, inner: false }));
    assert.equal(await back(), true);
    assert.deepEqual(calls, { outer: 1, inner: 1 });
    await view.unmount();
  });

  await rule("4) 다른 창의 동작은 그대로 — 창 안의 판(훅 없는 role=dialog)은 바깥 창이 Esc 를 받는다 · 창 안의 <dialog> 는 그 창이 받는다 · Tab 은 창 안에서 돈다", async () => {
    const calls: Calls = { outer: 0, inner: 0 };
    const view = await mount(h(Outer, { calls, inner: false, panel: true, native: true }));
    await esc(view.host.querySelector("[data-panel-button]"));
    assert.equal(calls.outer, 1, "판 안에서 누른 Esc 는 바깥 창이 받는다(고치기 창이 떠 있는 판부터 하나씩 닫는 길)");
    await esc(view.host.querySelector("[data-native-button]"));
    assert.equal(calls.outer, 1, "<dialog> 안의 Esc 는 그 창이 처리한다");
    await esc(view.host.querySelector("[data-outer-button]"));
    assert.equal(calls.outer, 2);
    await view.unmount();
    /* Tab — 안쪽 창이 열려 있으면 안쪽에서만 돈다(바깥 창이 초점을 끌어가지 않는다) */
    const nested = await mount(h(Outer, { calls, inner: true }));
    const innerButton = nested.host.querySelector<HTMLElement>("[data-inner-button]")!;
    innerButton.focus();
    await React.act(async () => { innerButton.dispatchEvent(new (window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); });
    assert.equal(doc.activeElement, innerButton, "Tab 은 안쪽 창 안에 머문다");
    await nested.unmount();
  });

  await rule("2) 보이지 않는 창은 키 · 뒤로를 듣지 않는다 — ScreenCover 가 숨으면 그 안의 창은 층 0 · 뒤로 false · Esc 에 아무 일 없음, 다시 보이면 돌아온다", async () => {
    const calls: Calls = { outer: 0, inner: 0 };
    const elsewhere = doc.createElement("button");
    doc.body.appendChild(elsewhere);
    const scene = (shown: boolean) => cover(shown, h(Outer, { calls, inner: true }));
    const view = await mount(scene(true));
    assert.equal(backLayerCount(), base + 2, "보이는 동안: 창 둘의 층");
    await view.render(scene(false));
    assert.equal(backLayerCount(), base, "숨으면 층 0");
    assert.equal(await back(), false, "숨은 창은 뒤로를 삼키지 않는다");
    elsewhere.focus();
    await esc(elsewhere);
    await esc(doc.body);
    await esc(doc.querySelector("[data-inner-button]"));
    assert.deepEqual(calls, { outer: 0, inner: 0 }, "숨은 창은 Esc 를 듣지 않는다(다른 칸에서 누른 Esc · 초점 잃은 Esc)");
    await view.render(scene(true));
    assert.equal(backLayerCount(), base + 2, "다시 보이면 층이 돌아온다");
    assert.equal(await back(), true);
    assert.deepEqual(calls, { outer: 0, inner: 1 }, "돌아온 뒤에도 맨 위는 안쪽 창");
    await view.unmount();
    elsewhere.remove();
    assert.equal(backLayerCount(), base);
  });

  /* ── 진짜 홈페이지 창 ── */
  const draft = landingDraftFromPlan({ planTitle: "골목반찬", business: { industry: "반찬가게", name: "골목반찬" }, answers: { "market/products": { main_offer: "매일 아침 만드는 반찬 한 팩" }, "market/segments": { first_target: "퇴근길 맞벌이 부부" } } });
  const options = homepageDraftOptionsFrom({ page: draft.pageData!.brainwave!.page, theme: draft.pageData!.theme });
  type Seen = { back: number; close: number; publish: number; edit: number; choose: number };
  const picker = (stage: "pick" | "done" | "loading" | "photos", seen: Seen, shown = true) => cover(shown, h(HomepagePickThree, {
    stage, draft, options, fillFailed: false, saving: false, error: "",
    onChoose: () => { seen.choose++; }, onBack: () => { seen.back++; }, onClose: () => { seen.close++; }, onPublish: () => { seen.publish++; }, onEdit: () => { seen.edit++; },
  }));
  const fresh = (): Seen => ({ back: 0, close: 0, publish: 0, edit: 0, choose: 0 });
  /** 크게 보기 창 — 시안 고르기 창(aria-labelledby) 안의 또 하나의 창(aria-label) */
  const full = () => doc.querySelector('[data-pick-stage] [role="dialog"][aria-label]');

  await rule("3) 시안 고르기 — [크게 보기]에서 Esc: 크게 보기만 닫히고 뒤로(onBack)는 안 불린다 · 한 번 더 누르면 그때 뒤로", async () => {
    const seen = fresh();
    const view = await mount(picker("pick", seen));
    await click(doc.querySelector('[data-pick-stage="pick"] [role="button"]'));
    assert.ok(full(), "크게 보기가 열렸다");
    await esc();
    assert.equal(full(), null, "크게 보기가 닫혔다");
    assert.deepEqual(seen, fresh(), "바깥 길(뒤로 · 닫기 · 공개 · 고치기)은 불리지 않았다");
    await esc();
    assert.deepEqual(seen, { ...fresh(), back: 1 }, "크게 보기가 없을 때의 Esc 는 뒤로");
    await view.unmount();
  });

  await rule("3) 완성 — [크게 보기]에서 Esc · 뒤로: 크게 보기만 닫히고 완성 창(onClose)은 그대로 · 한 번 더 누르면 그때 닫기", async () => {
    for (const press of ["Esc", "뒤로"] as const) {
      const seen = fresh();
      const view = await mount(picker("done", seen));
      const go = async () => { if (press === "Esc") await esc(); else assert.equal(await back(), true); };
      await click(doc.querySelector('[data-pick-stage="done"] [role="button"]'));
      assert.ok(full(), `${press}: 크게 보기가 열렸다`);
      await go();
      assert.equal(full(), null, `${press}: 크게 보기가 닫혔다`);
      assert.deepEqual(seen, fresh(), `${press}: 완성 창은 닫히지 않았다(공개 · 고치기도 안 불림)`);
      await go();
      assert.deepEqual(seen, { ...fresh(), close: 1 }, `${press}: 크게 보기가 없을 때는 닫기`);
      await view.unmount();
    }
  });

  await rule("3) 시안 고르기 ~ 완성 창 — 칸이 숨으면 뒤로 층 0 · 뒤로 false · Esc 에 아무 일 없음 · 다시 보이면 돌아온다(단계마다)", async () => {
    for (const stage of ["loading", "pick", "photos", "done"] as const) {
      const seen = fresh();
      const view = await mount(picker(stage, seen));
      assert.equal(backLayerCount(), base + 1, `${stage}: 보이는 동안 층 하나`);
      await view.render(picker(stage, seen, false));
      assert.equal(backLayerCount(), base, `${stage}: 숨으면 층 0`);
      assert.equal(await back(), false, `${stage}: 숨은 창은 뒤로를 삼키지 않는다`);
      await esc(doc.body);
      await esc(doc.querySelector("[data-pick-stage] button"));
      assert.deepEqual(seen, fresh(), `${stage}: 숨은 창은 Esc 를 듣지 않는다`);
      await view.render(picker(stage, seen));
      assert.equal(backLayerCount(), base + 1, `${stage}: 다시 보이면 층이 돌아온다`);
      await esc();
      assert.deepEqual(seen, stage === "photos" || stage === "done" ? { ...fresh(), close: 1 } : { ...fresh(), back: 1 }, `${stage}: 돌아온 뒤 Esc 는 눈에 보이는 닫는 길과 같다`);
      await view.unmount();
      assert.equal(backLayerCount(), base);
    }
  });

  await rule("3) 크게 보기를 연 채 숨었다 다시 보여도 맨 위는 크게 보기", async () => {
    const seen = fresh();
    const view = await mount(picker("pick", seen));
    await click(doc.querySelector('[data-pick-stage="pick"] [role="button"]'));
    await view.render(picker("pick", seen, false));
    assert.equal(backLayerCount(), base);
    await view.render(picker("pick", seen));
    assert.ok(full(), "크게 보기는 그대로 열려 있다");
    assert.equal(await back(), true);
    assert.equal(full(), null, "뒤로는 크게 보기부터 닫는다");
    assert.deepEqual(seen, fresh());
    await view.unmount();
  });

  await rule("3) 전체 화면 창 — 숨으면 층 0 · Esc 에 아무 일 없음 · 보이면 Esc 로 닫힌다", async () => {
    const { HomepageFullscreen } = req("../app/plan/homepage/HomepageFullscreen") as { HomepageFullscreen: import("react").ComponentType<{ onClose: () => void; children?: import("react").ReactNode }> };
    let closed = 0;
    const scene = (shown: boolean) => cover(shown, h(HomepageFullscreen, { onClose: () => { closed++; } }, h("p", null, "홈페이지")));
    const view = await mount(scene(true));
    assert.ok(doc.querySelector('[data-screen-cover] [role="dialog"][aria-modal="true"]'), "전체 화면 창이 떴다");
    assert.equal(backLayerCount(), base + 1);
    await view.render(scene(false));
    assert.equal(backLayerCount(), base, "숨으면 층 0");
    assert.equal(await back(), false);
    await esc(doc.body);
    assert.equal(closed, 0);
    await view.render(scene(true));
    await esc();
    assert.equal(closed, 1, "보이면 Esc 로 닫힌다");
    await view.unmount();
  });

  await rule("3) 홈페이지 화면의 창 셋은 모두 ScreenCover 안에서 훅을 부른다(보임 값을 따로 넘기다 빠뜨릴 자리가 없다) · 고치기 창의 따로 단 Esc 듣개도 보일 때만", () => {
    const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const screen = code("app/plan/homepage/HomepageScreen.tsx");
    assert.ok(!/useDialogFocus|useBackLayer/.test(screen), "화면 파일(ScreenCover 밖)은 창 훅을 직접 부르지 않는다");
    assert.match(screen, /<ScreenCover shown=\{paneShown\} className=\{styles\.cover\}>\s*<HomepageFullscreen\b/, "전체 화면 창은 ScreenCover 안의 부품");
    const editor = code("components/brainwave-editor.tsx");
    const at = editor.indexOf('window.addEventListener("keydown", onKey)');
    assert.ok(at > 0, "고치기 창의 따로 단 Esc 듣개");
    assert.match(editor.slice(Math.max(0, at - 400), at), /if \(!shown\) return;/, "그 듣개도 보일 때만 단다");
    assert.match(editor, /const shown = useWindowShown\(\);/, "보임 값은 ScreenCover 한 곳에서");
  });

  await window.happyDOM?.close?.();
  if (failed) { console.log(`rule-top-layer-keys: ${failed}건 실패`); process.exit(1); }
  console.log("rule-top-layer-keys: Esc · 뒤로는 맨 위 층 하나만 · 보이지 않는 창은 키 · 뒤로를 듣지 않는다(홈페이지 창 셋 · 견본 창) — 통과");
  process.exit(0);
}
void main();
