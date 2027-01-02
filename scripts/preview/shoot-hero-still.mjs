/*
 * 첫 화면 정지 그림 굽기(0원) — 그래픽 장치가 없거나 너무 느린 기기에서 셰이더 대신 보이는 한 장(lib/landing/hero-swipe.ts STILL).
 * 셰이더(components/intro-site/hero-sky.ts)를 그대로 그려 가장자리만 바탕색으로 녹인다. 셰이더나 쉬는 자리(HERO.rest)를 바꾸면 다시 굽는다.
 *   node --import tsx scripts/preview/shoot-hero-still.mjs
 */
import { writeFileSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";
import { HERO, STILL } from "../../lib/landing/hero-swipe.ts";

const bg = JSON.parse(readFileSync("lib/look/ours.json", "utf8")).heroSwipe.vars["--hs-bg"];
const code = (await build({ entryPoints: ["components/intro-site/hero-sky.ts"], bundle: true, format: "iife", globalName: "HeroSky", write: false })).outputFiles[0].text;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, pipe: true, args: ["--use-angle=metal", "--ignore-gpu-blocklist"] });
try {
  const page = await browser.newPage();
  await page.setContent("<canvas id=a></canvas><canvas id=b></canvas>");
  await page.addScriptTag({ content: code });
  const url = await page.evaluate(async ({ size, rest, roll, bg }) => {
    const a = document.getElementById("a"), b = document.getElementById("b"), sky = HeroSky.createSky(a), rad = Math.PI / 180;
    if (!sky) throw new Error("이 컴퓨터의 크롬이 셰이더를 그리지 못해요");
    while (sky.ready() === "wait") await new Promise(r => setTimeout(r, 20));
    if (sky.ready() !== "ok") throw new Error("셰이더가 지어지지 않아요");
    sky.size(size, size);
    sky.draw({ cy: 0, unit: size / 2.1, t: 6, f: rest.f, inc: rest.inc * rad, roll: roll * rad, yaw: .18, flare: 0, shock: 9, shockA: 0, lift: 0, dim: rest.dim });
    b.width = b.height = size;
    const g = b.getContext("2d"); g.drawImage(a, 0, 0);
    const fade = g.createRadialGradient(size / 2, size / 2, size * .36, size / 2, size / 2, size * .5);
    fade.addColorStop(0, bg + "00"); fade.addColorStop(1, bg);
    g.fillStyle = fade; g.fillRect(0, 0, size, size);
    return b.toDataURL("image/webp", .86);
  }, { size: STILL.size, rest: HERO.rest, roll: HERO.roll, bg });
  const file = Buffer.from(url.split(",")[1], "base64");
  writeFileSync(`public${STILL.src}`, file);
  console.log(`public${STILL.src} · ${STILL.size}px · ${Math.round(file.length / 1024)}KB`);
} finally { await browser.close(); }
