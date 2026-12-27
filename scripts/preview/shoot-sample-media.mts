#!/usr/bin/env node
/*
 * 소개 화면 · 찾아보기 시트에 쓰는 예시 그림(PUBLIC_SAMPLE.image · pages)을 지금 예시 화면에서 다시 찍는다 — 0원(실제 AI 없음 · 누구나 보는 예시 화면만).
 *   plan 계획서 앞부분을 길게(결과물 구간에서 천천히 훑는다) · planCard 계획서 첫 상자 · homepage 예시 홈페이지 첫 화면
 *   pages.plan 손님이 받는 PDF 의 네 쪽(표지 · 개요 · 비용 · 12주 일정 — 맥의 swift 로 그린다) · pages.homepage 예시 홈페이지를 위에서부터 세 장
 *   예시(본문 · 화면 모양)가 바뀌면 다시 찍는다. 크기는 표의 값 그대로 — 규칙 시험 scripts/rule-sample-links.test.ts 가 맞춰 본다.
 * 쓰는 법: 미리보기 서버를 켜고 → node --import tsx scripts/preview/shoot-sample-media.mts http://127.0.0.1:8135 (cwebp 가 있어야 한다)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { PUBLIC_SAMPLE } from "../../lib/plan-builder/sample-id";

const BASE = process.argv[2] ?? "http://127.0.0.1:8135";
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const WIDTH = 390;
const dir = mkdtempSync(join(tmpdir(), "sample-media-"));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });

/** 화면에서 start 요소의 위(gap 만큼 띄움)부터 너비 width · 그림 비율대로 잘라 찍는다 */
async function shoot(image: { src: string; width: number; height: number }, href: string, start: string, full: boolean, down = 0) {
  const page = await (await browser.createBrowserContext()).newPage();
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
} finally { await browser.close(); }
