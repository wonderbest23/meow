import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 연결이 필요한 일 → 연결 카드 → 되말하기 → '나중에' 한 줄을 375px 에서 눌러 보기 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 필요).
 * 대화 AI 는 미리보기 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs), 대화 카드 스위치(TALK_CARDS_REST_ENABLED=1)는 이 미리보기에서만 켠다. 규칙 시험은 scripts/talk-connect-card.test.ts.
 *   A 메일 확인 → 알림 한 줄 · 카드 한 장([연결하기] 하나 + 안내 한 문장) · 되말하기 말풍선, 서버 브라우저 일 카드 없음
 *   B 이어서 '나중에 할게' → 한 줄, 카드는 그대로([연결하기] 살아 있음)
 *   C 일정 만들기 → 목록 카드(줄마다 [연결하기]) + 되말하기(날짜를 풀어 굵게)
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/connect-card-shots.ts     포트: PORT_BASE(기본 60561)
 *   node_modules 가 다른 폴더를 가리키는 링크면 Turbopack 이 멈춘다 — 그 작업 폴더에서는 링크 대신 복제본(cp -cR)을 두고 돌린다(webpack 은 CSS 규칙이 달라 못 씀)
 */
const PORT = Number(process.env.PORT_BASE || 60561), W = 375, H = 812;
const APP = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 150): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

async function main() {
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${PORT}`], { env: { ...process.env, TALK_ENABLED: "1", TALK_CARDS_REST_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "120" }, stdio: process.env.APP_LOG ? "inherit" : "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const failures: string[] = [];
  const check = (ok: unknown, what: string) => { console.log(`  ${ok ? "통과" : "실패"} · ${what}`); if (!ok) failures.push(what); };
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 300_000, 1000);
    const open = async () => {
      const page = await (await browser.createBrowserContext()).newPage();
      await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      page.on("pageerror", (error) => console.log("  화면 오류:", error instanceof Error ? error.message : String(error)));
      await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 300_000 });
      await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
      return page;
    };
    type Page = Awaited<ReturnType<typeof open>>;
    const shot = async (page: Page, name: string) => { await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined); if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); } };
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    /** 마지막 AI 차례 안의 짜임(위에서 아래로) */
    const layout = (page: Page) => page.evaluate(() => {
      const last = [...document.querySelectorAll<HTMLElement>("[data-talk-message=assistant]")].at(-1);
      return last ? [...last.children].map((el) => el.matches("[data-talk-card=connections]") ? (el.querySelector("[data-rest-card=connect]") ? "카드한장" : "목록카드") : el.matches("[data-talk-card]") ? `카드:${el.getAttribute("data-talk-card")}` : el.matches("[data-talk-connect-then]") ? "되말하기" : el.matches("[data-talk-bubble]") ? "말" : el.tagName.toLowerCase()) : null;
    });
    const scrollEnd = (page: Page) => page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; });
    const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

    console.log("A 메일 확인 → 카드 한 장 + 되말하기");
    const a = await open();
    await say(a, "네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘");
    const order = await until("연결 카드", async () => { const got = await layout(a); return got && got.includes("되말하기") ? got : null; }, 90_000).catch(() => null);
    await sleep(800); await scrollEnd(a); await sleep(300);
    console.log("  짜임:", JSON.stringify(order));
    check(order && order.indexOf("말") < order.indexOf("카드한장") && order.indexOf("카드한장") + 1 === order.indexOf("되말하기"), "알림 한 줄 → 카드 한 장 → 바로 뒤 되말하기");
    check(order && !order.some((item) => item === "카드:work"), "서버 브라우저 일 카드 없음(사이트를 열지 않음)");
    const one = await a.$$eval("[data-rest-card=connect] a", (els) => els.map((el) => (el.textContent ?? "").trim()));
    check(one.length === 1 && one[0] === "연결하기", `카드 한 장의 단추는 [연결하기] 하나(${JSON.stringify(one)})`);
    check(!(await overflow(a)), "375px 에서 가로로 넘치지 않는다");
    await shot(a, "A-메일-카드한장-되말하기");

    console.log("B '나중에 할게' → 한 줄, 카드 그대로");
    const before = await a.$$eval("[data-talk-message=assistant]", (els) => els.length);
    await say(a, "나중에 할게");
    const reply = await until("한 줄 답", async () => { const texts = await a.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el.textContent ?? "").trim())); return texts.length > before ? texts.at(-1) : null; }, 60_000).catch(() => "");
    await sleep(600); await scrollEnd(a); await sleep(300);
    check(reply && !/[?？]/.test(reply) && reply.length < 40, `한 줄 · 물음 없음 — ${reply}`);
    const alive = await a.$$eval("[data-rest-card=connect] a", (els) => els.length);
    check(alive === 1, "카드의 [연결하기]가 그대로 살아 있다");
    await shot(a, "B-나중에-한줄-카드그대로");

    console.log("C 일정 만들기 → 목록 카드 + 날짜 풀어 굵게");
    const c = await open();
    await say(c, "다음 주 화요일 오후 3시에 치과 일정 하나 만들어 줘");
    const orderC = await until("목록 카드", async () => { const got = await layout(c); return got && got.includes("되말하기") ? got : null; }, 90_000).catch(() => null);
    await sleep(800); await scrollEnd(c); await sleep(300);
    console.log("  짜임:", JSON.stringify(orderC));
    check(orderC && orderC.includes("목록카드") && orderC.indexOf("목록카드") + 1 === orderC.indexOf("되말하기"), "목록 카드 → 바로 뒤 되말하기");
    const rows = await c.$$eval("[data-rest-con-row] a", (els) => els.map((el) => (el.textContent ?? "").trim()));
    check(rows.length > 1 && rows.every((label) => label === "연결하기"), `줄마다 [연결하기](${rows.length}줄)`);
    const bold = await c.$eval("[data-talk-connect-then] strong", (el) => (el.textContent ?? "").trim()).catch(() => "");
    check(/^\d{1,2}월 \d{1,2}일\(화\) 오후 3시$/.test(bold), `날짜를 풀어 굵게 — ${bold}`);
    check(!(await overflow(c)), "375px 에서 가로로 넘치지 않는다");
    await shot(c, "C-일정-목록카드-날짜풀기");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
  }
  if (failures.length) { console.log(`\n실패 ${failures.length}건:\n- ${failures.join("\n- ")}`); process.exitCode = 1; } else console.log("\n모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); }).then(() => process.exit(process.exitCode ?? 0));
