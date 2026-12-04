#!/usr/bin/env node
/*
 * 휴대폰 틀을 처음부터 끝까지 진짜로 눌러 본다(크롬 필요 · PR 검사에는 넣지 않는다 — PR 마다 도는 쪽은 scripts/ui-rules.mjs 의 '휴대폰 틀' 장면).
 * 합성 미리보기(가짜 AI · 메모리 DB · 합성 로그인)에 붙어 1440px(PC) · 375px(휴대폰)에서:
 *   홈 → 로그인 화면 → 합성 로그인 → 대화(/plan/studio) → 자율 채팅(/plan/talk) → 결제 화면(결제는 꺼져 있다 — 누르지 않는다)
 *   1440px 에서는 주소창 따라가기 · 뒤로 가기 · 새로 고침 · 카카오 단추가 맨 위 창에서 이동하는지 · 클립보드 · 다크 모드도 본다.
 *   bash scripts/preview/build.sh && bash scripts/preview/start.sh 60371
 *   SHOTS=<저장소 밖 폴더> [TAG=after] node scripts/phone-frame-preview/shots.mjs http://127.0.0.1:60371
 * 실제 AI · 실제 결제 · 실제 바깥 로그인은 부르지 않는다.
 */
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = (process.argv[2] || "http://127.0.0.1:60371").replace(/\/$/, "");
const SHOTS = process.env.SHOTS, TAG = process.env.TAG || "after";
if (!SHOTS) { console.error("SHOTS=<저장소 밖 폴더> 를 주세요"); process.exit(1); }
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const notes = [], problems = [];
const note = line => { notes.push(line); console.log(line); };
const expect = (ok, line) => { if (ok) note(`  ✓ ${line}`); else { problems.push(line); console.log(`  ✗ ${line}`); } };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
try {
  for (const width of [1440, 375]) {
    const mobile = width < 700;
    const context = await browser.createBrowserContext();
    await context.overridePermissions(BASE, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]).catch(() => {});
    const page = await context.newPage();
    if (mobile) await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width, height: mobile ? 812 : 900, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
    await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.98.${width % 250}.1` });
    const errors = [];
    page.on("pageerror", error => errors.push(String(error).slice(0, 160)));
    /** 손님 화면이 실제로 도는 곳 — 틀이 있으면 그 안, 없으면 맨 위 */
    const view = () => page.frames().find(frame => frame.name() === "oneul-phone") ?? page.mainFrame();
    const framed = () => view() !== page.mainFrame();
    const settle = async (ms = 1500) => { await sleep(300); await view().waitForSelector("body", { timeout: 30000 }).catch(() => {}); await sleep(ms); };
    const shot = async name => { const file = `${SHOTS}/${TAG}-${width}-${name}.png`; await page.screenshot({ path: file }); note(`  캡처 ${file}`); };
    const path = frame => { const url = new URL(frame.url()); return url.pathname + url.search + url.hash; };
    const same = async what => { if (framed()) expect(path(page.mainFrame()) === path(view()), `${what}: 바깥 주소 = 안쪽 주소 (${path(page.mainFrame())})`); };
    const shape = async what => {
      const top = await page.evaluate(() => ({ frames: document.querySelectorAll("iframe[name=oneul-phone]").length, overflow: document.scrollingElement.scrollWidth - innerWidth, booted: !!window.next, mode: window.__oneulPhoneFrame }));
      const inner = await view().evaluate(() => ({ width: innerWidth, overflow: document.scrollingElement.scrollWidth - innerWidth, mode: window.__oneulPhoneFrame }));
      if (TAG === "before") { note(`  (${what}) 내용 폭 ${inner.width}px · iframe ${top.frames}개`); return; }
      if (mobile) expect(top.frames === 0 && inner.width === width, `${what}: 휴대폰은 틀 · iframe 없음(폭 ${inner.width}px)`);
      else {
        expect(top.frames === 1 && inner.width <= 430, `${what}: 틀 안 내용 폭 ${inner.width}px(430 이하) · iframe ${top.frames}개`);
        expect(top.overflow <= 0 && inner.overflow <= 1, `${what}: 가로 넘침 없음(바깥 ${top.overflow} · 안 ${inner.overflow})`);
        expect(!top.booted && top.mode === "shell" && inner.mode === "inner", `${what}: 맨 위 문서는 앱을 띄우지 않는다(${top.mode}/${inner.mode})`);
      }
    };
    const clickText = text => view().evaluate(text => { const norm = e => (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\s+/g, " "); const els = [...document.querySelectorAll("button, a")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled); const el = els.find(e => norm(e) === text) || els.find(e => norm(e).startsWith(text)); if (el) { el.scrollIntoView({ block: "center" }); el.click(); } return !!el; }, text);

    note(`\n── ${width}px ──`);
    // 1) 홈(로그인 전)
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }); await settle(2000);
    await shape("홈"); await same("홈"); await shot("1-home");

    // 2) 로그인 화면 — 홈에서 눌러 간다(안 되면 주소로)
    if (!(await clickText("로그인"))) await view().evaluate(() => { location.assign("/account?next=%2Fplan"); });
    await settle(3000);
    if (!/\/account/.test(view().url()) && !(await view().$("input[type=email], input[type=password]"))) { await view().evaluate(() => { location.assign("/account?next=%2Fplan"); }); await settle(3000); }
    await shape("로그인 화면"); await same("로그인 화면"); await shot("2-login");
    if (framed()) {
      // 뒤로 가기 → 홈, 앞으로 → 로그인, 새로 고침 → 그대로
      const loginPath = path(view());
      await page.goBack({ waitUntil: "networkidle2" }).catch(() => {}); await settle();
      expect(framed() && path(view()) !== loginPath, `뒤로 가기: 틀은 그대로이고 안쪽이 앞 화면으로(${path(view())})`); await same("뒤로 가기 뒤");
      await page.goForward({ waitUntil: "networkidle2" }).catch(() => {}); await settle();
      expect(path(view()) === loginPath, `앞으로 가기: 다시 로그인 화면(${path(view())})`); await same("앞으로 가기 뒤");
      await page.reload({ waitUntil: "networkidle2" }); await settle(2000);
      expect(framed() && path(view()) === loginPath, `새로 고침: 같은 화면이 틀 안에 다시 뜬다(${path(view())})`); await same("새로 고침 뒤");
      // 카카오 단추 — 맨 위 창에서 이동한다(미리보기에는 카카오 설정이 없어 우리 로그인 화면으로 되돌아온다. 실제 카카오 화면은 열지 않는다)
      const seen = [];
      const onRequest = request => { if (/\/api\/auth\/kakao/.test(request.url())) seen.push(request.frame() === page.mainFrame() && request.isNavigationRequest() ? "top" : "inner"); };
      page.on("request", onRequest);
      if (await clickText("카카오")) { await sleep(4000); expect(seen[0] === "top", `카카오 단추: 맨 위 창에서 이동(${seen.join(",") || "요청 없음"})`); await settle(2000); expect(framed(), "카카오에서 돌아온 화면을 다시 틀이 감싼다"); await same("카카오에서 돌아온 뒤"); }
      else note("  (카카오 단추가 이 화면에 없어요 — 건너뜀)");
      page.off("request", onRequest);
    }

    // 3) 합성 로그인 → 대화(/plan/studio)
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-pf-${width}&next=%2Fplan%2Fstudio%3Fnew%3D1`, { waitUntil: "networkidle2", timeout: 120000 }); await settle(3000);
    await shape("대화(빈 화면)"); await same("대화(빈 화면)");
    const box = await view().$("textarea");
    if (box) {
      await box.click(); await box.type("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.", { delay: 2 });
      const focused = await view().evaluate(() => document.activeElement?.tagName === "TEXTAREA" && document.activeElement.value.length > 20);
      expect(focused, "대화: 입력칸에 초점이 가고 글이 써진다");
      await shot("3-studio-typing");
      await page.keyboard.press("Enter"); await clickText("보내기");
    } else expect(false, "대화: 입력칸이 있다");
    await sleep(9000);
    await shape("대화(질문)"); await same("대화(질문)"); await shot("4-studio-question");
    // 질문에 답해 사업 방향까지(결제 화면은 사업 방향이 있어야 열린다)
    for (let step = 0; step < 10; step++) {
      if (await view().evaluate(() => [...document.querySelectorAll("button, a")].some(e => e.getBoundingClientRect().width > 0 && /^사업계획서 만들기/.test((e.innerText || "").trim())))) break;
      const picked = await view().evaluate(() => { const card = [...document.querySelectorAll("[data-chat-question]")].at(-1); const els = card ? [...card.querySelectorAll("button, label")].filter(e => e.getBoundingClientRect().width > 0 && !e.disabled && !/모르|직접/.test(e.innerText)) : []; const el = els[Math.min(1, els.length - 1)]; el?.click(); return !!el; });
      await sleep(picked ? 4500 : 3000);
    }
    await sleep(6000);
    await shape("사업 방향"); await same("사업 방향"); await shot("4b-studio-direction");
    const planId = new URL(view().url()).searchParams.get("planId");
    const scrolled = await view().evaluate(() => { const el = [...document.querySelectorAll("main, section, div")].find(node => node.scrollHeight > node.clientHeight + 40 && /(auto|scroll)/.test(getComputedStyle(node).overflowY)); if (!el) return null; el.scrollTop = 0; const before = el.scrollTop; el.scrollTop = 200; return el.scrollTop - before; });
    note(`  대화: 안쪽 스크롤 ${scrolled === null ? "할 만큼 길지 않음" : `${scrolled}px 움직임`}`);

    // 4) 자율 채팅(/plan/talk) — 운영자 계정
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }); await settle(2500);
    await view().waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
    const talkBox = await view().$("[data-talk-composer] textarea");
    if (talkBox) {
      await talkBox.click(); await talkBox.type("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요.", { delay: 2 });
      await view().evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]").click());
      await view().waitForSelector("[data-talk-choices] button", { timeout: 30000 }).catch(() => {});
      await sleep(1500);
      expect(!!(await view().$("[data-talk-message=assistant]")), "자율 채팅: 답이 흘러나온다(서버 스트림)");
      // 클립보드 — 틀 안에서도 쓰고 읽을 수 있다
      await talkBox.click();
      const clip = await view().evaluate(async () => { try { await navigator.clipboard.writeText("틀 안 클립보드"); return await navigator.clipboard.readText(); } catch (error) { return `막힘: ${error}`; } });
      expect(clip === "틀 안 클립보드", `자율 채팅: 클립보드 쓰기 · 읽기(${clip})`);
    } else expect(false, `자율 채팅: 화면이 열린다(${view().url()})`);
    await shape("자율 채팅"); await same("자율 채팅"); await shot("5-talk");

    // 5) 결제 화면 — 미리보기는 결제가 꺼져 있다. 화면만 본다(결제하기는 누르지 않는다)
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-pf-${width}&next=${encodeURIComponent(`/plan/pay${planId ? `?planId=${planId}&planType=${encodeURIComponent("창업 초기 · 사업계획서")}` : ""}`)}`, { waitUntil: "networkidle2", timeout: 120000 }); await settle(3000);
    expect(/^\/plan\/pay/.test(new URL(view().url()).pathname), `결제 화면이 열린다(${path(view())})`);
    await shape("결제 화면"); await same("결제 화면"); await shot("6-pay");

    if (!mobile && TAG !== "before") {
      // 약관(틀 안) · 관리자(틀 없음) · 다크 모드
      await page.goto(`${BASE}/terms`, { waitUntil: "networkidle2", timeout: 120000 }); await settle(); await shape("약관"); await shot("7-terms");
      await page.goto(`${BASE}/admin`, { waitUntil: "networkidle2", timeout: 120000 }); await sleep(1500);
      expect(!framed() && (await page.evaluate(() => innerWidth)) === width, "관리자(/admin): 틀 없이 PC 폭 그대로"); await shot("8-admin");
      await page.goto(`${BASE}/plan`, { waitUntil: "networkidle2", timeout: 120000 }); await settle();
      await view().evaluate(() => { localStorage.setItem("oneul-theme", "dark"); });
      await page.reload({ waitUntil: "networkidle2" }); await settle(2000);
      expect((await page.evaluate(() => document.documentElement.getAttribute("data-app-theme"))) === "dark", "다크 모드: 바깥 틀도 어두운 바탕"); await shot("9-plan-dark");
      await view().evaluate(() => { localStorage.removeItem("oneul-theme"); });
      // 틀을 그린 뒤 창을 좁히면 다시 불러오지 않고 틀만 걷는다
      await page.setViewport({ width: 600, height: 900 }); await sleep(800);
      const narrow = await view().evaluate(() => innerWidth);
      expect(narrow === 600, `창을 좁히면 틀이 걷히고 화면 폭 그대로(${narrow}px)`); await shot("10-narrowed-600");
    }
    if (errors.length) note(`  화면 오류: ${[...new Set(errors)].join(" | ")}`);
    await context.close();
  }
} finally { await browser.close(); }
if (problems.length) { console.error(`\n확인 실패 ${problems.length}개:\n  ${problems.join("\n  ")}`); process.exit(1); }
console.log("\n휴대폰 틀: 눌러 확인 통과");
