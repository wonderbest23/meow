import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { DEMO_CASES } from "../../lib/work/demo";

/*
 * 둘러보기 [시작] → 대화, 세무사 글 붙여 넣기 → 서류 카드 → 빈칸 답 → [보내기 · 저장]을 375px 에서 실제로 눌러 본다(크롬 필요 · PR 검사에는 넣지 않는다).
 * 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB). 실제 AI · 운영 서버 · 운영 DB 를 부르지 않는다. 세무사 글은 lib/work/demo.ts 의 가짜 글.
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/documents-shots.ts      포트: PORT_BASE(기본 60401)
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const PORT = Number(process.env.PORT_BASE || 60401), APP = `http://127.0.0.1:${PORT}`, W = 375, H = 740;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(200); } };
const income = DEMO_CASES.find((item) => item.id === "income")!;

async function main() {
  assert.ok(SHOTS, "SHOTS=<저장소 밖 폴더> 를 주세요");
  mkdirSync(SHOTS, { recursive: true });
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${PORT}`], { env: { ...process.env, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "10" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const shot = async (name: string) => { await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined); await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
    const noOverflow = async (name: string) => assert.ok(await page.evaluate((width) => document.scrollingElement!.scrollWidth <= width + 1, W), `${name}: 옆으로 넘치지 않는다`);
    const posts: string[] = [];
    page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/talk")) posts.push(JSON.parse(request.postData() ?? "{}").message ?? ""); });

    // ① 찾아보기 → 줄을 눌러 상세 시트 → [이 일 맡기기]
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 240_000 });
    await page.waitForSelector("[data-explore-task][data-state=ready]", { timeout: 60_000 });
    await shot("01-explore"); await noOverflow("찾아보기");
    const first = await page.$eval("[data-explore-task][data-state=ready]", (el) => el.getAttribute("data-explore-task"));
    await page.click(`[data-explore-task="${first}"] button`); await page.waitForSelector(`dialog[data-explore-sheet="${first}"] [data-explore-sheet-start]`, { timeout: 10_000 });
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 120_000 }), page.click(`dialog[data-explore-sheet="${first}"] [data-explore-sheet-start]`)]);
    // ② 그 일의 문장이 입력창에 초안으로 들어가고(보내지 않는다), 주소에서 task 가 지워진다 → 손님이 보낸다
    await until("초안이 입력창에", async () => Boolean(await page.$eval("[data-talk-composer] textarea", (el) => (el as HTMLTextAreaElement).value.trim()).catch(() => "")));
    assert.equal(posts.length, 0, "초안만 넣고 보내지 않는다");
    await page.click("[data-talk-composer] button[type=submit]");
    await page.waitForSelector("[data-talk-message=user]", { timeout: 60_000 });
    await until("AI 답이 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live], [role=status][aria-label]")) && (await page.$$("[data-talk-message=assistant]")).length > 0);
    await sleep(600);
    assert.ok(!new URL(page.url()).searchParams.has("task"), `주소에서 task 를 지웠다 (${page.url()})`);
    assert.equal(posts.length, 1, "한 번 보냈다");
    await shot("02-talk-started"); await noOverflow("대화 시작");
    await page.reload({ waitUntil: "networkidle2" }); await sleep(1500);
    assert.equal(posts.length, 1, "새로 고침해도 다시 보내지 않는다");

    // ③ 세무사 글 붙여 넣기 → 서류 카드
    const type = async (text: string) => {
      await page.$eval("[data-talk-composer] textarea", (el, value) => { const box = el as HTMLTextAreaElement; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, value); box.dispatchEvent(new Event("input", { bubbles: true })); }, text);
      await page.click("[data-talk-composer] button[type=submit]");
    };
    await type(`세무사님이 이거 보내 주셨어요\n${income.message}`);
    await page.waitForSelector("[data-talk-card=work][data-work-card]", { timeout: 60_000 });
    await sleep(800);
    const card = await page.$eval("[data-work-card]", (el) => ({ rows: el.querySelectorAll("[data-work-row]").length, buttons: el.querySelectorAll("button, a").length }));
    assert.ok(card.rows >= 5, `서류 줄이 있다 (${card.rows})`);
    assert.equal(card.buttons, 0, "준비된 서류가 없으면 단추 없음");
    await page.$eval("[data-work-card]", (el) => el.scrollIntoView({ block: "start" }));
    await shot("03-documents-card"); await noOverflow("서류 카드");
    await page.click("[data-work-row=customer] summary").catch(() => undefined);
    await sleep(300);
    await shot("04-documents-row-open");

    // ④ 빈칸(표 내용) 답 → 초안 만들기 → [보내기 · 저장] 하나
    await type("카드로 안 쓴 것: 3월 2일 가짜시장 12,300원, 3월 9일 시험마트 45,600원이에요");
    await until("두 번째 서류 카드", async () => (await page.$$("[data-work-card]")).length >= 2);
    await sleep(800);
    const last = (await page.$$("[data-work-card]")).at(-1)!;
    const after = await last.evaluate((el) => ({ ready: el.querySelectorAll("[data-work-row=ready]").length, links: [...el.querySelectorAll("a")].map((a) => a.getAttribute("href")), buttons: el.querySelectorAll("button:not(summary button)").length }));
    assert.ok(after.ready >= 1, "초안이 준비됨");
    assert.equal(after.links.length + after.buttons, 1, "단추 하나");
    await last.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot("05-documents-ready"); await noOverflow("준비됨 카드");
    // 단추를 누르면 묶음을 받아 공유 시트로(헤드리스 크롬은 공유 시트가 없어 내려받기로) — 받은 응답을 본다
    const [res] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/talk/documents"), { timeout: 30_000 }), last.evaluate((el) => (el.querySelector("button") as HTMLButtonElement).click())]);
    const zip = { status: res.status(), type: res.headers()["content-type"], size: (await res.buffer()).byteLength };
    assert.ok(zip.status === 200 && zip.type === "application/zip" && zip.size > 200, `묶음을 받는다 ${JSON.stringify(zip)}`);
    console.log("ok — 캡처:", SHOTS, JSON.stringify({ posts: posts.length, rows: card.rows, zip }));
  } finally {
    await browser.close();
    app.kill("SIGTERM");
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
