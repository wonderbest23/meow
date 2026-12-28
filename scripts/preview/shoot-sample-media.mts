#!/usr/bin/env node
/*
 * 우리 화면을 찍어 거는 그림 — 소개 화면 · 찾아보기 시트의 예시 그림(PUBLIC_SAMPLE.image · pages)과 소개 화면 요금 첫 타일의 대화 — 을 지금 화면에서 다시 찍는다 — 0원(실제 AI 없음 · 누구나 보는 예시 화면만).
 *   plan 계획서 앞부분을 길게(결과물 구간에서 천천히 훑는다) · planCard 계획서 첫 상자 · homepage 예시 홈페이지 첫 화면
 *   pages.plan 손님이 받는 PDF 의 네 쪽(표지 · 개요 · 비용 · 12주 일정 — 맥의 swift 로 그린다) · pages.homepage 예시 홈페이지를 위에서부터 세 장
 *   예시(본문 · 화면 모양)가 바뀌면 다시 찍는다 — 글이 바뀐 것은 저절로 걸린다: 찍은 글을 lib/look/sample-shot.json 에 적어 두고, 화면 점검(scripts/eye)이 지금 예시와 다르면 막는다. 크기는 표의 값 그대로 — 규칙 시험 scripts/rule-sample-links.test.ts 가 맞춰 본다.
 * 쓰는 법: 점검하는 미리보기(bash scripts/preview/build.sh && bash scripts/eye/preview.sh — 운영에 켜진 기능 · 점검하는 날)를 켜고 → node --import tsx scripts/preview/shoot-sample-media.mts http://127.0.0.1:60207 → 다시 빌드 (cwebp 가 있어야 한다)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { PUBLIC_SAMPLE } from "../../lib/plan-builder/sample-id";
// @ts-expect-error 형 없는 스크립트
import { CLOCK, setClock } from "../eye/clock.mjs";
// @ts-expect-error 형 없는 스크립트
import { fileLook, pageLook, short, shotOf, SHOWN_SAMPLES, table, TALK_SCENE, talkScene } from "../eye/look.mjs";
// @ts-expect-error 형 없는 스크립트
import { mv } from "../../lib/measured/index.mjs";

const BASE = process.argv[2] ?? "http://127.0.0.1:60207";
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const WIDTH = 390;
const dir = mkdtempSync(join(tmpdir(), "sample-media-"));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const { shift } = JSON.parse(readFileSync(CLOCK, "utf8")) as { shift: number };
/** 점검(capture)과 같은 날의 시계로 여는 새 탭 */
const tab = async () => { const page = await (await browser.createBrowserContext()).newPage(); await page.evaluateOnNewDocument(setClock, shift); return page; };

/** 화면에서 start 요소의 위(gap 만큼 띄움)부터 너비 width · 그림 비율대로 잘라 찍는다 */
async function shoot(image: { src: string; width: number; height: number }, href: string, start: string, full: boolean, down = 0) {
  const page = await tab();
  await page.setViewport({ width: WIDTH, height: 3000, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}${href}`, { waitUntil: "networkidle2", timeout: 60_000 });
  await page.waitForSelector(start, { timeout: 30_000 });
  await new Promise((done) => setTimeout(done, 2500));
  const box = await page.$eval(start, (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; });
  const x = full ? 0 : box.x, width = full ? WIDTH : box.width, y = (full ? box.y - 8 : box.y) + down;
  await page.setViewport({ width: WIDTH, height: 3000, deviceScaleFactor: image.width / width, isMobile: true, hasTouch: true });
  // 개발 서버의 알림 딱지는 그림에 넣지 않는다
  await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove()));
  await new Promise((done) => setTimeout(done, 800));
  const png = join(dir, image.src.replace(/^.*\/|\.webp$/g, "") + ".png") as `${string}.png`;
  await page.screenshot({ path: png, clip: { x, y, width, height: width * image.height / image.width } });
  save(png, image);
}

function save(png: string, image: { src: string; width: number; height: number }) {
  execFileSync("cwebp", ["-quiet", "-q", "82", "-resize", String(image.width), String(image.height), png, "-o", `public${image.src}`]);
  console.log(`public${image.src} ${image.width} × ${image.height}`);
}

/** 받는 PDF 의 쪽을 그림으로 — 맥에 있는 PDFKit(swift). 인자: PDF · 너비 · (쪽 · 나갈 파일)… */
const PDF_PAGES = `
import AppKit
import PDFKit
let a = CommandLine.arguments, doc = PDFDocument(url: URL(fileURLWithPath: a[1]))!, w = CGFloat(Double(a[2])!)
for i in stride(from: 3, to: a.count, by: 2) {
  let page = doc.page(at: Int(a[i])! - 1)!, box = page.bounds(for: .mediaBox), s = w / box.width, h = (box.height * s).rounded()
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(w), pixelsHigh: Int(h), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  let g = NSGraphicsContext(bitmapImageRep: rep)!.cgContext
  g.setFillColor(.white); g.fill(CGRect(x: 0, y: 0, width: w, height: h)); g.scaleBy(x: s, y: s); page.draw(with: .mediaBox, to: g)
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[i + 1]))
}`;
function shootPdf(numbers: readonly number[]) {
  const swift = join(dir, "pages.swift");
  writeFileSync(swift, PDF_PAGES);
  const out = numbers.map((at) => join(dir, `pdf-${at}.png`));
  execFileSync("swift", [swift, `public${PUBLIC_SAMPLE.href.pdf}`, "1200", ...numbers.flatMap((at, i) => [String(at), out[i]!])]);
  out.forEach((png, i) => save(png, PUBLIC_SAMPLE.pages.plan[i]!));
}

/** 어느 글 · 사진의 화면에서 찍었는지 — 점검(eye.json 의 screens)과 같은 주소 · 같은 폭 · 같은 함수로 잰다 */
async function words(name: string): Promise<[string, string]> {
  const { path } = (table().screens as Array<{ name: string; path: string }>).find((one) => one.name === name)!;
  const page = await tab();
  await page.setViewport({ width: 375, height: 812, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  await new Promise((done) => setTimeout(done, 1500));
  return [name, shotOf(await page.evaluate(pageLook) as { words: string[]; pictures: string[] })];
}

/** 요금 첫 타일 — 소개 화면 휴대폰 속 '계획서' 장면을 줄이지 않고 화면 가득 띄워 위 안전 영역 아래부터 찍는다. 그 장면의 글과 모양을 돌려준다 */
async function talk(): Promise<[string, string]> {
  const [width, height, top] = ["width", "height", "safeTop"].map((part) => Number(mv(`intro/intro.phone.screen.${part}`))) as [number, number, number];
  const page = await tab();
  await page.setCookie({ name: "syn_intro", value: "1", url: BASE });
  await page.setViewport({ width, height, deviceScaleFactor: 780 / width, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 60_000 });
  await new Promise((done) => setTimeout(done, 1500));
  const scene = await page.evaluate(talkScene) as string;
  if (!scene) throw new Error("소개 화면 휴대폰 속 '계획서' 장면을 찾지 못했다");
  await page.evaluate((w, h) => {
    const el = [...document.querySelectorAll<HTMLElement>("[data-intro-screen=plan]")].find((one) => one.querySelector("[data-artifact-card]"))!;
    // 소개 화면 뿌리와 같은 class(plan-ui 예외 포함) 안에서 화면 전체에 띄운다
    const wrap = document.createElement("div"); wrap.className = document.querySelector("[data-intro-site]")!.className;
    wrap.setAttribute("style", "position:fixed;inset:0;z-index:2147483647;background:#fff");
    el.setAttribute("style", `${el.getAttribute("style")};position:fixed!important;top:0!important;left:0!important;transform:none!important;opacity:1!important;visibility:visible!important;margin:0!important;width:${w}px!important;height:${h}px!important`);
    wrap.appendChild(el); document.body.appendChild(wrap); window.scrollTo(0, 0);
  }, width, height);
  await new Promise((done) => setTimeout(done, 600));
  const png = join(dir, "talk.png") as `${string}.png`;
  await page.screenshot({ path: png, clip: { x: 0, y: top, width, height: height - top } });
  save(png, { src: "/home-media/intro/price-tile-chat.webp", width: 780, height: Math.round((height - top) * 780 / width) });
  return [TALK_SCENE, short(scene)];
}

const SITE = "[aria-label='홈페이지 미리보기'] .landing-theme";
try {
  shootPdf([1, 2, 8, 12]);
  await Promise.all([
    shoot(PUBLIC_SAMPLE.image.plan, PUBLIC_SAMPLE.href.plan, "[aria-label='이 계획의 결론']", true),
    shoot(PUBLIC_SAMPLE.image.planCard, PUBLIC_SAMPLE.href.plan, "[aria-label='이 계획의 결론']", true),
    shoot(PUBLIC_SAMPLE.image.homepage, PUBLIC_SAMPLE.href.homepage, SITE, false),
    // 화면(너비 336) 기준 자리 — 첫 화면 · 고를 까닭 · 오시는 길
    ...[0, 636, 1034].map((down, at) => shoot(PUBLIC_SAMPLE.pages.homepage[at]!, PUBLIC_SAMPLE.href.homepage, SITE, false, down)),
  ]);
  writeFileSync(SHOWN_SAMPLES, `${JSON.stringify(Object.fromEntries(await Promise.all([...["예시 계획서", "예시 홈페이지"].map(words), talk(), ["받는 PDF", fileLook(`public${PUBLIC_SAMPLE.href.pdf}`, true)] as [string, string]])), null, 1)}\n`);
} finally { await browser.close(); }
