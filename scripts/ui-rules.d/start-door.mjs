/*
 * 화면 규칙 start-door — 누가 어디서 열어도 첫 화면의 시작 단추가 실제로 시작되는 곳으로 간다(2026-12-25 사장님 "첫로딩부터 가입 … 쉽게 사용가능한지").
 *   PC(1440 · 컴퓨터 브라우저)   휴대폰 폭 틀 안 · 시작 단추 넷(머리줄 · 첫 화면 · 소개 · 바닥)이 /plan/talk 로 · 가게 단추는 QR 카드를 편다 · 글자 대비 · 넘침(공통 검사)
 *   안드로이드(375)             시작 단추 넷이 Play 의 우리 앱으로(2026-12-29 한국 공개) · Play 주소(.env.production)가 없으면 /plan/talk 로 · App Store 단추 없음(받을 수 없다)
 *   Google Play 단추            Play 주소가 있으면 PC · 안드로이드 모두 하나, 없으면 없음
 *   로그인 없이 찾아보기        로그인 벽 없이 목록이 보이고, 일을 맡기면 그 일로 돌아오는 로그인 안내가 나온다
 * 판단 표는 scripts/web-app-only.test.ts · 소스 쪽은 scripts/intro-site-measured.test.ts · scripts/rule-guest-first-use.test.ts. 아이폰 표시는 scripts/ui-rules-intro-site.mjs 가 본다(가게로).
 */
import { readFileSync } from "node:fs";

// 화면이 읽는 것과 같은 한 곳(.env.production) — 띄울 때 환경값으로 덮어썼으면 그 값
const PLAY = (process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? readFileSync(new URL("../../.env.production", import.meta.url), "utf8").match(/^NEXT_PUBLIC_PLAY_STORE_URL=(.*)$/m)?.[1] ?? "").trim();
const PC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const DOORS = `(() => ({
  starts: ["top", "hero", "store", "bottom"].map((place) => (document.querySelector("[data-start-web=" + place + "]") ?? document.querySelector("a[data-get-app=" + place + "]"))?.getAttribute("href") ?? null),
  apple: [...document.querySelectorAll("[data-get-app=store]")].filter((b) => /App Store/.test(b.innerText)).length,
  play: [...document.querySelectorAll("[data-get-app=store]")].filter((b) => /Google Play/.test(b.innerText)).length,
  width: innerWidth,
}))()`;

export default async function startDoorRule({ page: shared, BASE, width, mobile, check, violations, sleep, inPhoneFrame }) {
  if (!mobile) return;
  const browser = shared.browser?.();
  if (!browser?.createBrowserContext) return; // 진짜 브라우저에서만(폴더 시험의 가짜 창 제외)
  for (const [name, ua, view] of [["PC", PC, { width: 1440, height: 900, isMobile: false, hasTouch: false }], ["안드로이드", ANDROID, { width, height: 812, isMobile: true, hasTouch: true }]]) {
    const at = (line) => violations.push(`${view.width}px · 첫 화면 시작 단추(${name}) · ${line}`);
    const context = await browser.createBrowserContext();
    try {
      const page = inPhoneFrame(await context.newPage());
      await page.setUserAgent(ua);
      await page.setViewport(view);
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${width % 250}.${name === "PC" ? 1 : 2}` });
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-intro-site]", { timeout: 20000 }).catch(() => {});
      await sleep(800);
      const seen = await page.evaluate(DOORS).catch(() => null);
      if (!seen) { at("검사 못 함: 첫 화면을 읽지 못했어요"); continue; }
      const door = name === "안드로이드" && PLAY ? PLAY : "/plan/talk";
      if (seen.starts.some((href) => href !== door)) at(`시작 단추 넷이 ${door} 로 가지 않아요(${JSON.stringify(seen.starts)})`);
      if (seen.play !== (PLAY ? 1 : 0)) at(`Google Play 단추가 ${seen.play}개예요(Play 주소가 ${PLAY ? "있으면 하나" : "없으면 없음"})`);
      if (name === "PC" && seen.width > 430) at(`PC 인데 휴대폰 폭이 아니에요(${seen.width}px)`);
      if ((name === "PC") !== (seen.apple === 1)) at(`App Store 단추가 ${seen.apple}개예요(PC 는 QR 로 하나, 안드로이드는 없음)`);
      if (name === "PC") {
        await page.evaluate(`(() => { const b = [...document.querySelectorAll("[data-get-app=store]")].find((e) => /App Store/.test(e.innerText)); b?.scrollIntoView({ block: "center" }); b?.click(); })()`); await sleep(500);
        const open = await page.evaluate(`(() => { const b = [...document.querySelectorAll("[data-get-app=store]")].find((e) => /App Store/.test(e.innerText)); const card = b && document.getElementById(b.getAttribute("aria-controls")); const r = card?.getBoundingClientRect(); return r ? { on: b.getAttribute("aria-expanded"), left: r.left, right: r.right, w: innerWidth } : null; })()`).catch(() => null);
        if (!open || open.on !== "true" || open.left < -0.5 || open.right > open.w + 0.5) at(`QR 카드가 열리지 않거나 틀 밖으로 나가요(${JSON.stringify(open)})`);
      }
      await check(page, `첫 화면(${name})`, view.width);
      // 로그인 없이 찾아보기 — 벽이 없다
      await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-explore-view-tab]", { timeout: 20000 }).catch(() => {});
      const browse = await page.evaluate(`({ tabs: document.querySelectorAll("[data-explore-view-tab]").length, wall: !!document.querySelector("[data-talk-login-gate]"), task: document.querySelector("[data-explore-task]")?.dataset.exploreTask ?? null })`).catch(() => null);
      if (!browse || browse.tabs < 2 || browse.wall || !browse.task) { at(`로그인 전 찾아보기가 열리지 않아요(${JSON.stringify(browse)})`); continue; }
      await check(page, `로그인 전 찾아보기(${name})`, view.width);
      await page.goto(`${BASE}/plan/talk?task=${browse.task}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-talk-login-gate]", { timeout: 20000 }).catch(() => {});
      const back = await page.evaluate(`document.querySelector("[data-talk-login-gate] a")?.getAttribute("href") ?? null`).catch(() => null);
      if (back !== `/account?next=${encodeURIComponent(`/plan/talk?task=${browse.task}`)}`) at(`맡기려던 일이 로그인 뒤로 이어지지 않아요(${back})`);
    } finally { await context.close().catch(() => {}); }
  }
}
