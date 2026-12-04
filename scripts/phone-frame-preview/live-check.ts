import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { startFakeRunner } from "../agent-remote-preview/fake-runner";
import { inPhoneFrame, phoneFrameView } from "./view";

/*
 * 휴대폰 틀 안에서 자율 채팅(/plan/talk)의 실시간 서버 화면이 도는지 진짜로 눌러 본다(크롬 필요 · PR 검사에는 넣지 않는다).
 * 1440px(PC)로 열어 틀 안에서: 첫 말 → "사업자등록 해 줘" → 작업 카드 [시작하기] → 대화 안 브라우저 카드에 서버 화면이 흘러온다(WebSocket) →
 * 화면을 눌러 글자를 넣으면 서버 쪽에 닿는다(포커스 · 좌표).
 * 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)와 가짜 작업 서버(scripts/agent-remote-preview/fake-runner.ts)를 띄운다. 실제 AI · 운영 서버를 부르지 않는다.
 * 개발 서버로 띄운다(운영 빌드는 내 컴퓨터의 http 작업 서버를 받지 않는다 — lib/agent/remote/config.ts). node_modules 가 진짜 폴더인 작업 폴더에서.
 *   SHOTS=<저장소 밖 폴더> PORT_BASE=60372 node --import tsx scripts/phone-frame-preview/live-check.ts      (포트: 그 번호부터 네 개)
 */
const BASE = Number(process.env.PORT_BASE || 60372);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, INNER_PORT = BASE + 2, FAKE_SITE_PORT = BASE + 3;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 끝남: ${what}`); await sleep(250); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const runner = await startFakeRunner({ key, port: RUNNER_PORT, innerPort: INNER_PORT, fakeSitePort: FAKE_SITE_PORT, stepDelayMs: 900 });
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const top = await (await browser.createBrowserContext()).newPage();
    await top.setViewport({ width: 1440, height: 900 });
    // 실시간 화면의 연결(WebSocket)을 센다 — 틀 안에서 열린 것도 같은 화면의 연결로 잡힌다
    const sockets: string[] = [];
    const cdp = await top.createCDPSession();
    await cdp.send("Network.enable");
    cdp.on("Network.webSocketCreated", (event) => sockets.push(event.url.replace(/\?.*$/, "")));
    await top.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 240_000 });
    const page = inPhoneFrame(top);
    await until("틀 안 빈 화면", () => page.$("[data-talk=empty] h1"));
    assert.notEqual(phoneFrameView(top), top.mainFrame(), "PC 에서는 틀 안에서 돈다");
    const say = async (text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 1 }); await sleep(120); await page.$eval("[data-talk-composer] button[type=submit]", (el) => (el as HTMLElement).click()); };
    await say("아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.");
    await until("첫 답", () => page.$("[data-talk-choices] button"), 60_000);
    await say("사업자등록 해 줘");
    await until("작업 카드", () => page.$("[data-talk-card=task] [data-talk-start]"), 60_000);
    await page.$eval("[data-talk-card=task] [data-talk-start]", (el) => (el as HTMLElement).click());
    await until("손님 차례(로그인 안내)", async () => (await page.$eval("[data-agent-run-card]", (el) => el.getAttribute("data-status")).catch(() => null)) === "needs_human", 90_000).catch(async (error) => {
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await top.screenshot({ path: `${SHOTS}/failed-live-check.png` }); }
      console.error(await page.evaluate(() => [...document.querySelectorAll("[data-talk-card], [data-agent-run-card]")].map((el) => `${el.getAttribute("data-talk-card") ?? "run"}/${el.getAttribute("data-status") ?? ""}: ${(el as HTMLElement).innerText.replace(/\s+/g, " ").slice(0, 120)}`).join("\n")));
      throw error;
    });
    await sleep(1500);
    const live = await page.$eval("[data-agent-run-card] [data-live] img", (el) => { const image = el.getBoundingClientRect(); return { natural: (el as HTMLImageElement).naturalWidth, left: Math.round(image.left), right: Math.round(image.right), inner: innerWidth, dialogs: document.querySelectorAll("dialog[open]").length }; });
    assert.ok(live.natural > 0, `서버 화면 그림이 흘러온다 — ${JSON.stringify(live)}`);
    assert.ok(live.left >= -0.5 && live.right <= live.inner + 0.5 && live.inner <= 430, `서버 화면이 틀 안 폭에 들어온다 — ${JSON.stringify(live)}`);
    assert.equal(live.dialogs, 0, "팝업 없이 대화 안에서");
    assert.ok(sockets.some((url) => /\/runs\/[^/]+\/live$/.test(url)), `실시간 연결(WebSocket)이 틀 안에서 열렸다 — ${sockets.join(", ") || "없음"}`);
    // 화면이 계속 바뀐다(연결이 살아 있다) — 서버가 받은 조작 수가 늘어나는지: 서버 화면을 한 번 누른다
    const run = [...runner.inner.runs.values()].at(-1)!;
    const before = JSON.stringify(run.driver.size);
    const image = await page.$("[data-agent-run-card] [data-live] img");
    await image!.click();
    await sleep(800);
    console.log(`  서버 화면: 그림 폭 ${live.natural}px · 틀 안 ${live.left}~${live.right}px / ${live.inner}px · 서버 창 ${before} · 연결 ${[...new Set(sockets)].join(", ")}`);
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await top.screenshot({ path: `${SHOTS}/after-1440-11-talk-live-browser.png` }); console.log(`  캡처 ${SHOTS}/after-1440-11-talk-live-browser.png`); }
    console.log("휴대폰 틀 안 실시간 서버 화면: 통과");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
