import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 음성 대화 시연(/dev/voice)을 375px 휴대폰 화면에서 진짜로 눌러 본다(크롬 필요 · PR 검사에는 넣지 않는다). 가짜 업체 · 가짜 답만 쓴다 — 마이크 · 바깥 연결 없음.
 *   먼저 개발 서버:  bash scripts/preview/dev.sh 60421
 *   그다음:          SHOTS=<저장소 밖 폴더> node --import tsx scripts/voice-preview/shots.ts [http://127.0.0.1:60421]
 * 장면: 시작 단추 → 연결 실패 뒤 1초 기다림 → 듣는 중(진행 중 받아쓰기) → 생각 중 → 말하는 중 → 끼어들기 → 글로 보내기 → 음소거 → 끝 · 끝내 연결 실패 · 꺼진 단추.
 */
const APP = process.argv[2] || "http://127.0.0.1:60421", SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  let asked = 0;
  const open = async (path: string) => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 375, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    // 마이크 권한을 요청하면 센다(시연은 요청하지 않는다)
    await page.evaluateOnNewDocument(() => { const media = navigator.mediaDevices; if (media) media.getUserMedia = () => { (window as unknown as { __mic: number }).__mic = 1; return Promise.reject(new Error("no")); }; });
    await page.goto(`${APP}${path}`, { waitUntil: "networkidle2" });
    await page.waitForSelector("[data-voice-button]");
    return page;
  };
  const status = (page: Page) => page.$eval("[data-voice-status]", (node) => node.textContent ?? "").catch(() => "");
  const until = async (page: Page, what: string, probe: () => Promise<boolean>, ms = 20_000) => { const end = Date.now() + ms; while (!(await probe().catch(() => false))) { if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what} (지금: ${await status(page)})`); await sleep(40); } };
  const shot = async (page: Page, name: string) => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(wide <= 0, `${name}: 375px 에서 옆으로 넘치지 않는다(${wide}px)`);
    asked += await page.evaluate(() => (window as unknown as { __mic?: number }).__mic ?? 0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
    console.log(`  ${name} — ${await status(page) || "(시작 전)"}`);
  };
  const state = (page: Page) => page.$eval("[data-voice-state]", (node) => node.getAttribute("data-voice-state"));
  try {
    const page = await open("/dev/voice");
    await until(page, "단추가 켜진다", () => page.$eval("[data-voice-button]", (node) => node.getAttribute("data-voice-button") === "on"));
    await shot(page, "01-시작-단추");
    await page.click("[data-voice-button]");
    await until(page, "다시 연결 안내", async () => (await status(page)).includes("1초 뒤"));
    await shot(page, "02-연결-다시-1초");
    await until(page, "진행 중 받아쓰기", async () => (await page.$("[data-voice-partial]")) !== null);
    assert.equal(await state(page), "listening");
    await shot(page, "03-듣는-중-받아쓰기");
    await until(page, "생각 중", async () => (await state(page)) === "thinking");
    await shot(page, "04-생각-중");
    await until(page, "말하는 중", async () => (await state(page)) === "speaking");
    await sleep(900);
    await shot(page, "05-말하는-중");
    await until(page, "끼어들기", async () => (await page.$("[data-cut]")) !== null && (await page.$("[data-voice-partial]")) !== null);
    assert.equal(await state(page), "listening", "끼어들면 듣는 중으로 돌아간다");
    assert.equal((await page.$$("[data-live]")).length, 0, "끊긴 답은 한 번만 보인다");
    await shot(page, "06-끼어들기");
    await until(page, "둘째 답을 다 말한다", async () => (await state(page)) === "listening" && (await page.$$("[data-voice-log] p")).length >= 4 && (await page.$("[data-live]")) === null && (await page.$("[data-voice-partial]")) === null);
    // 통화 중에 글로 보낸다 — 입력칸은 막혀 있지 않다
    assert.equal(await page.$eval("form input", (node) => (node as HTMLInputElement).disabled || (node as HTMLInputElement).readOnly), false);
    await page.type("form input", "가게를 구하면 뭐부터 해요?");
    await page.keyboard.press("Enter");
    await until(page, "글로 보낸 말의 답", async () => (await state(page)) === "speaking");
    await shot(page, "07-글로-보내기");
    await until(page, "다시 듣는 중", async () => (await state(page)) === "listening");
    await page.click("[data-voice-mute]");
    await until(page, "음소거 안내", async () => (await status(page)).includes("마이크를 꺼"));
    await shot(page, "08-음소거");
    await page.click("[data-voice-end]");
    await until(page, "끝", async () => (await state(page)) === "ended");
    await shot(page, "09-끝");
    const logText = await page.$eval("[data-voice-log]", (node) => node.textContent ?? "");
    assert.ok(logText.includes("사업자등록 하려면 뭐가 필요해요?") && logText.includes("가게를 구하면 뭐부터 해요?"), "대화에는 확정된 말과 글로 보낸 말이 남는다");

    const failed = await open("/dev/voice?fail=1");
    await until(failed, "단추", () => failed.$eval("[data-voice-button]", (node) => node.getAttribute("data-voice-button") === "on"));
    await failed.click("[data-voice-button]");
    await until(failed, "4초 기다림", async () => (await status(failed)).includes("4초 뒤"));
    await shot(failed, "10-연결-다시-4초");
    await until(failed, "연결 실패 한 줄", async () => (await state(failed)) === "ended");
    assert.ok((await status(failed)).includes("잠시 뒤에 다시 걸어 주세요"));
    await shot(failed, "11-연결-실패");

    const off = await open("/dev/voice?off=1");
    await until(off, "꺼진 단추 안내", async () => (await off.$("[data-voice-off-line]")) !== null);
    assert.equal(await off.$eval("[data-voice-button]", (node) => (node as HTMLButtonElement).disabled), true, "열쇠가 없으면 단추가 꺼져 있다");
    await shot(off, "12-꺼진-단추");
    assert.equal(asked, 0, "마이크 권한을 요청하지 않는다");
    console.log("voice-preview: 12장면 통과");
  } finally { await browser.close(); }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
