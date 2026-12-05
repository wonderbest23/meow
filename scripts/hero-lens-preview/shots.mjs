/*
 * 첫 화면 블랙홀 렌즈 눈으로 확인(0원 · 가짜 AI 미리보기) — 375px 아이폰 창에서 ① 누르기 전 ② 왼쪽으로 끄는 중 ③ 손가락(터치)으로 오른쪽 위로 끄는 중 ④ 뗀 뒤를 찍고,
 * 화면 규칙 scripts/ui-rules.d/hero-lens.mjs 도 같은 창에서 한 번 돌린다.
 *   SHOTS=<저장소 밖 폴더> node scripts/hero-lens-preview/shots.mjs http://127.0.0.1:<포트>
 *   (bash scripts/preview/build.sh → bash scripts/preview/start.sh <포트>, .env.local 없는 작업 폴더에서)
 */
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import heroLens from "../ui-rules.d/hero-lens.mjs";

const BASE = process.argv[2] || "http://127.0.0.1:60207";
const SHOTS = process.env.SHOTS;
if (!SHOTS) { console.error("SHOTS=<저장소 밖 폴더> 가 필요해요"); process.exit(1); }
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--lang=ko-KR", "--disable-dev-shm-usage"] });
const lens = (page) => page.evaluate(`document.querySelector("[data-intro-tone=clear] canvas")?.dataset.lens`);
try {
  const page = await browser.newPage();
  await page.setUserAgent(IPHONE);
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("[data-intro-tone=clear] canvas");
  await sleep(2500);
  console.log("누르기 전:", await lens(page));
  await page.screenshot({ path: `${SHOTS}/375-1-before.png` });
  const f = await page.evaluate(`(() => { const r = document.querySelector("[data-intro-tone=clear] canvas").parentElement.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const cx = f.x + f.w * 0.5, cy = f.y + f.h * 0.46;
  await page.mouse.move(cx, cy); await page.mouse.down();
  for (let i = 1; i <= 15; i++) { await page.mouse.move(cx - f.w * 0.3 * i / 15, cy + 70 * i / 15); await sleep(25); }
  await sleep(900);
  console.log("왼쪽으로 끄는 중:", await lens(page));
  await page.screenshot({ path: `${SHOTS}/375-2-drag-left.png` });
  await page.mouse.up(); await sleep(2500);
  console.log("뗀 뒤:", await lens(page));
  await page.screenshot({ path: `${SHOTS}/375-4-released.png` });
  if (page.touchscreen?.touchStart) {
    await page.touchscreen.touchStart(cx, cy);
    for (let i = 1; i <= 15; i++) { await page.touchscreen.touchMove(cx + f.w * 0.3 * i / 15, cy - 40 * i / 15); await sleep(25); }
    await sleep(900);
    console.log("손가락으로 오른쪽 위로 끄는 중:", await lens(page));
    await page.screenshot({ path: `${SHOTS}/375-3-touch-right.png` });
    await page.touchscreen.touchEnd(); await sleep(2500);
    // 세로로 끌면 렌즈가 켜지지 않는다
    await page.touchscreen.touchStart(cx, cy + 120);
    for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(cx + 2, cy + 120 - 25 * i); await sleep(20); }
    console.log("세로로 끄는 중(스크롤):", await lens(page));
    await page.touchscreen.touchEnd(); await sleep(400);
  }
  const violations = [];
  await page.evaluate(`window.scrollTo(0, 0)`);
  await heroLens({ page, BASE, width: 375, mobile: true, violations, sleep, check: async (p, name, w) => { const o = await p.evaluate(`document.documentElement.scrollWidth`); if (o > w + 1) violations.push(`${w}px · ${name} · 가로 넘침 ${o}`); } });
  console.log(violations.length ? `화면 규칙 위반 ${violations.length}:\n  ${violations.join("\n  ")}` : "화면 규칙 hero-lens 통과");
  process.exitCode = violations.length ? 1 : 0;
} finally { await browser.close(); }
