#!/usr/bin/env node
/*
 * 소개 화면 요금 첫 타일 그림(public/home-media/intro/price-tile-chat.webp)을 다시 찍는다 — 0원(가짜 AI · 합성 미리보기).
 *   그림 = 소개 화면 휴대폰 판 속 '계획서' 장면(components/intro-site/phone-screen.tsx — 진짜 자율 채팅 부품으로 그린 실측 표 intro.phone.screen 너비 × 높이)을 줄이지 않고 그대로, 위 안전 영역(safeTop · 상태 표시줄)을 빼고 780 너비로.
 *   앱 머리줄 · 입력창 모양이 바뀌면 이 스크립트로 다시 찍는다(2026-12-05: 머리줄 가운데 '오늘창업' 알약이 빠져 옛 그림이 낡았다).
 * 쓰는 법(깨끗한 작업 폴더): bash scripts/preview/build.sh → bash scripts/preview/start.sh 60207 →
 *   node scripts/preview/shoot-intro-tile.mjs http://127.0.0.1:60207 /tmp/tile.png → cwebp -q 86 /tmp/tile.png -o public/home-media/intro/price-tile-chat.webp
 */
import puppeteer from "puppeteer-core";
import { mv } from "../../lib/measured/index.mjs";

// 휴대폰 판 속 화면 크기 · 위 안전 영역은 실측 표(lib/measured/registry.json)에서 읽는다 — 숫자로 적지 않는다
const W = mv("intro/intro.phone.screen.width");
const H = mv("intro/intro.phone.screen.height");
const SAFE_TOP = mv("intro/intro.phone.screen.safeTop");
const OUT_W = 780; // 그림 너비(px) — 실측 값이 아니라 내보낼 그림 크기

const [BASE = "http://127.0.0.1:60207", OUT = "price-tile-chat.png"] = process.argv.slice(2);
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  await page.setCookie({ name: "syn_intro", value: "1", url: BASE });
  await page.setViewport({ width: W, height: H, deviceScaleFactor: OUT_W / W, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  await new Promise(r => setTimeout(r, 1500));
  const found = await page.evaluate((w, h) => {
    const all = [...document.querySelectorAll("[data-intro-screen=plan]")];
    const el = all.find(e => e.querySelector("[data-artifact-card]")) || all.at(-1);
    const root = document.querySelector("[data-intro-site]");
    if (!el || !root) return false;
    // 소개 화면 뿌리와 같은 class(plan-ui 예외 포함) 안에서 줄이기 없이 화면 전체에 띄운다
    const wrap = document.createElement("div");
    wrap.className = root.className;
    wrap.setAttribute("style", "position:fixed;inset:0;z-index:2147483647;background:#fff");
    el.removeAttribute("inert");
    el.setAttribute("style", `position:fixed!important;top:0!important;left:0!important;transform:none!important;opacity:1!important;visibility:visible!important;margin:0!important;width:${w}px!important;height:${h}px!important;`);
    wrap.appendChild(el);
    document.body.appendChild(wrap);
    window.scrollTo(0, 0);
    return true;
  }, W, H);
  if (!found) throw new Error("소개 화면 휴대폰 '계획서' 장면([data-intro-screen=plan])을 찾지 못했어요 — 시험 쿠키 · 합성 미리보기인지 확인");
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: OUT, clip: { x: 0, y: SAFE_TOP, width: W, height: H - SAFE_TOP } });
  console.log(`찍음: ${OUT} (${OUT_W} × ${Math.round((H - SAFE_TOP) * OUT_W / W)})`);
} finally {
  await browser.close();
}
