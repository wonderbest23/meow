/*
 * 화면 규칙 page-files-missing — 화면을 그리는 파일(/_next/static 의 CSS · 스크립트)이 안 와도 깨진 화면이 남지 않는다. 진짜 크롬에서 파일을 404 로 막아 본다.
 * 까닭(2026-12-30): 배포 직후 로그인 화면이 한 번은 꾸밈 없이, 한 번은 로딩 점에서 멈춘 채 나왔다. 고친 곳 lib/client/page-files.ts · 글로 보는 시험 scripts/rule-page-files.test.ts
 *   a) CSS 하나가 두 번 연달아 없다가 생기면 — 그동안 꾸밈 없는 글이 보이지 않고, 스스로 다시 열려 로그인 단추까지 나온다
 *   b) 스크립트 하나 · 모두가 한 번 없다가 생겨도 같다(1440 은 휴대폰 틀 안에서 본다)
 *   c) 정한 횟수를 다 쓰면 더 열지 않고 안내와 [다시 시도] — 가운데 · 가로 넘침 없음 · 누르기 44px. 파일이 돌아온 뒤 누르면 열린다
 *   d) 다 열린 뒤 파일이 빠져도 화면은 그대로다(다시 열지 않는다)
 *   e) 메일 인증 링크(주소의 한 번짜리 값)로 들어왔을 때 파일이 빠져도, 가린 뒤에서 그 값을 쓰거나 지우지 않고 같은 주소로 다시 연다(2026-12-31 독립 대조에서 빈 로그인 화면이 됐다)
 *   f) 파일이 없는 게 아니라 손님이 멈춘 것(멈춤 · 이동)이면 가리지도 다시 열지도 않는다
 *   g) 규칙이 하나도 없는 CSS 는 빌드에 없다 — 사파리에서는 빠진 CSS 와 구별되지 않아(저장된 파일은 크기도 0 으로 적힌다) 멀쩡한 화면을 가리게 된다
 */
import { readFileSync, readdirSync } from "node:fs";

/** 규칙이 하나도 없는 CSS 파일 이름들 */
export const emptyCss = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((name) => name.endsWith(".css") && !/\{|@import/.test(readFileSync(new URL(name, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")));

const FILES = "/_next/static/";
const KEY = "oneul-page-files", TRIES = 4; // lib/client/page-files.ts PAGE_FILES_KEY · PAGE_FILES_WAITS 의 수(이 시험은 .mjs 라 ts 를 못 부른다 — rule-page-files 3-바 가 같은지 본다)
const READY = "main button"; // 로그인 단추

export default async function pageFilesMissing({ page: shared, BASE, width, mobile, check, violations, sleep, inPhoneFrame }) {
  const browser = shared.browser?.();
  if (!browser?.createBrowserContext) return; // 진짜 브라우저에서만(폴더 시험의 가짜 창 제외)
  const at = (label, line) => violations.push(`${width}px · 화면 파일이 안 올 때(${label}) · ${line}`);
  const html = await (await fetch(`${BASE}/account`)).text();
  const css = html.match(/\/_next\/static\/[^"]+\.css/)?.[0];
  const scripts = [...new Set([...html.matchAll(/<script src="(\/_next\/static\/[^"]+\.js)" async/g)].map((found) => found[1]))].filter((path) => !path.includes("turbopack"));
  if (!css || !scripts.length) { at("준비", "로그인 화면의 CSS · 스크립트 주소를 못 찾았어요"); return; }

  if (mobile) for (const name of emptyCss(new URL("../../.next/static/", import.meta.url))) at("빌드", `규칙이 하나도 없는 CSS 가 있어요(${name}) — 그 CSS 를 부르는 import 를 지운다`);

  /** lost(주소, 몇 번째 문서) 가 true 면 404 — 새 창 하나 */
  const open = async (lost) => {
    const context = await browser.createBrowserContext(), page = inPhoneFrame(await context.newPage()), raw = page.top ?? page, seen = { loads: 0, used: 0 };
    await raw.setViewport({ width, height: mobile ? 812 : 900, isMobile: mobile, hasTouch: mobile });
    if (mobile) await raw.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await raw.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${width % 250}.7` });
    await raw.setCacheEnabled(false);
    await raw.setRequestInterception(true);
    // 손님이 보는 문서 — 휴대폰 폭은 맨 위 문서, 1440 은 휴대폰 틀 안. 파일은 바깥 틀 문서에서도 함께 막는다(크롬은 틀 안에서 바깥이 받은 CSS 를 다시 쓴다)
    const isPage = (frame) => (mobile ? frame === raw.mainFrame() : frame?.parentFrame() === raw.mainFrame());
    raw.on("request", (request) => {
      const url = new URL(request.url());
      if (request.isNavigationRequest() && url.pathname === "/account" && isPage(request.frame())) seen.loads++;
      if (url.pathname === "/api/auth/session/preview") seen.used++;
      if (url.origin !== new URL(BASE).origin) return void request.abort().catch(() => {});
      const gone = url.pathname.startsWith(FILES) && lost(url.pathname, seen.loads);
      if (gone === "늦음") return; // 답이 오지 않는다 — 받는 중에 머문다
      if (gone) request.respond({ status: 404, contentType: "text/html", headers: { "cache-control": "no-store" }, body: "Not Found" }).catch(() => {});
      else request.continue().catch(() => {});
    });
    // 꾸밈 파일이 빠졌는데 본문이 보이는 순간이 있었는지 — 그릴 때마다 본다
    await raw.evaluateOnNewDocument((files) => {
      if (location.pathname === "/account") { const key = "ui-rule-addresses"; try { sessionStorage.setItem(key, JSON.stringify([...JSON.parse(sessionStorage.getItem(key) ?? "[]"), location.href])); } catch { /* 저장소 없는 문서 */ } }
      const look = () => {
        const bare = document.body?.childElementCount && !document.documentElement.hasAttribute("data-phone-shell") && [...document.querySelectorAll(`link[rel~="stylesheet"][href*="${files}"]`)].some((link) => !link.sheet?.cssRules.length) && document.readyState !== "loading" && getComputedStyle(document.body).display !== "none";
        if (bare) window.top.__bare = (window.top.__bare ?? 0) + 1;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, FILES);
    const inner = () => raw.frames().find(isPage);
    const run = (fn, arg) => inner()?.evaluate(fn, arg).catch(() => null);
    const until = async (fn, ms, arg) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const value = await run(fn, arg); if (value) return value; } return null; };
    return { context, raw, page, seen, run, until };
  };
  // 서버가 그린 단추는 스크립트보다 먼저 보인다 — 다 받은 뒤(complete)에 본다
  const ready = (selector) => { const b = document.body, el = document.querySelector(selector); return document.readyState === "complete" && !!b && getComputedStyle(b).display !== "none" && !!el && el.getBoundingClientRect().height > 20 && !document.querySelector("[data-first-loading]") && !document.documentElement.hasAttribute("data-page-files"); };

  const heal = async (label, lost, loads) => {
    const tab = await open(lost);
    try {
      await tab.raw.goto(`${BASE}/account`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      if (!await tab.until(ready, 20000, READY)) at(label, "스스로 다시 열리지 않았어요");
      if (tab.seen.loads !== loads) at(label, `${loads}번 열려야 하는데 ${tab.seen.loads}번 열렸어요`);
      if (await tab.raw.evaluate(() => window.__bare ?? 0).catch(() => 0)) at(label, "꾸밈 없는 화면이 잠깐 보였어요");
      if (await tab.run((key) => sessionStorage.getItem(key), KEY)) at(label, "잘 열렸는데 센 것이 남았어요");
      await sleep(400);
      if (tab.seen.loads !== loads) at(label, "다 열린 뒤 또 열렸어요");
    } finally { await tab.context.close().catch(() => {}); }
  };

  const stop = async () => {
    let back = false;
    const tab = await open((path) => !back && path === css);
    try {
      await tab.raw.evaluateOnNewDocument((key, n) => { if (!window.top.name.includes("counted")) { window.top.name += "counted"; sessionStorage.setItem(key, JSON.stringify({ n, t: Date.now() })); } }, KEY, TRIES);
      await tab.raw.goto(`${BASE}/account`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      const seen = await tab.until(() => {
        const box = document.querySelector("html > [role=alert]"), button = box?.querySelector("button");
        if (!button) return null;
        const b = box.getBoundingClientRect(), r = button.getBoundingClientRect();
        return { text: box.innerText.replace(/\s+/g, " ").trim(), wide: document.documentElement.scrollWidth - innerWidth, height: r.height, off: Math.abs((r.left + r.right) / 2 - innerWidth / 2), inside: b.top >= 0 && b.bottom <= innerHeight };
      }, 10000);
      if (!seen) { at("다 쓴 뒤", "안내와 [다시 시도]가 없어요"); return; }
      if (seen.text !== "화면을 불러오지 못했어요 다시 시도") at("다 쓴 뒤", `글이 달라요(${seen.text})`);
      if (seen.wide > 0 || seen.off > 1 || !seen.inside) at("다 쓴 뒤", `가운데 한 화면에 있지 않아요(${JSON.stringify(seen)})`);
      if (seen.height < 43.5) at("다 쓴 뒤", `누르는 자리가 ${seen.height}px 이에요`);
      await sleep(1500);
      if (tab.seen.loads !== 1) at("다 쓴 뒤", "안내를 보인 뒤에도 스스로 또 열었어요");
      back = true;
      await tab.run(() => document.querySelector("html > [role=alert] button").click());
      if (!await tab.until(ready, 15000, READY)) at("다 쓴 뒤", "[다시 시도]를 눌러도 열리지 않아요");
    } finally { await tab.context.close().catch(() => {}); }
  };

  const late = async () => {
    const tab = await open((path) => path.includes("late-file"));
    try {
      await tab.raw.goto(`${BASE}/account`, { waitUntil: "load", timeout: 60000 }).catch(() => {});
      if (!await tab.until(ready, 15000, READY)) { at("다 열린 뒤", "로그인 화면이 열리지 않아요"); return; }
      await tab.run((files) => { for (const [tag, set] of [["script", { src: `${files}chunks/late-file.js` }], ["link", { rel: "stylesheet", href: `${files}chunks/late-file.css` }]]) document.head.appendChild(Object.assign(document.createElement(tag), set)); }, FILES);
      await sleep(2000);
      if (tab.seen.loads !== 1 || !await tab.run(ready, READY)) at("다 열린 뒤", "쓰던 화면을 스스로 다시 열거나 가렸어요");
      if (mobile) await check(tab.page, "로그인", width);
    } finally { await tab.context.close().catch(() => {}); }
  };

  const once = async (label, lost) => {
    const tab = await open(lost), address = `${BASE}/account#access_token=ui-rule-a&refresh_token=ui-rule-b&type=signup`;
    try {
      await tab.raw.goto(address, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      await tab.until(() => sessionStorage.getItem("ui-rule-addresses") && document.documentElement.getAttribute("data-page-files") === "wait", 10000);
      if (tab.seen.used) at(label, "가린 뒤에서 한 번짜리 값을 썼어요");
      if (!await tab.until((n) => JSON.parse(sessionStorage.getItem("ui-rule-addresses") ?? "[]").length >= n && document.readyState === "complete", 15000, mobile ? 2 : 3)) at(label, "다시 열리지 않았어요");
      const addresses = JSON.parse(await tab.run(() => sessionStorage.getItem("ui-rule-addresses")) ?? "[]");
      if (addresses.some((one) => one !== addresses[0]) || !addresses[0]?.includes("ui-rule-a")) at(label, `처음 주소로 다시 열지 않았어요(${addresses.map((one) => one.slice(BASE.length)).join(" → ")})`);
      for (const end = Date.now() + 8000; !tab.seen.used && Date.now() < end;) await sleep(150);
      if (!tab.seen.used) at(label, "다시 열린 화면이 한 번짜리 값을 못 받았어요");
    } finally { await tab.context.close().catch(() => {}); }
  };

  const halt = async () => {
    const tab = await open((path) => (path === scripts.at(-1) ? "늦음" : false));
    try {
      tab.raw.goto(`${BASE}/account`, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
      if (!await tab.until(() => !!document.querySelector("main"), 10000)) { at("멈춤", "화면이 나오지 않아요"); return; }
      await tab.run(() => window.stop());
      await sleep(1800);
      if (tab.seen.loads !== 1 || await tab.run(() => document.documentElement.hasAttribute("data-page-files"))) at("멈춤", "손님이 멈춘 것을 파일이 없는 것으로 보고 다시 열었어요");
    } finally { await tab.context.close().catch(() => {}); }
  };

  await Promise.all([
    once("메일 링크 · CSS", (path, load) => path === css && load <= 1),
    once("메일 링크 · 스크립트", (path, load) => path === scripts.at(-1) && load <= 1),
    halt(),
    heal("CSS 두 번", (path, load) => path === css && load <= 2, 3),
    heal("스크립트 한 번", (path, load) => path === scripts.at(-1) && load <= 1, 2),
    heal("스크립트 모두 한 번", (path, load) => path.endsWith(".js") && load <= 1, 2),
    stop(), late(),
  ]);
}
