import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 대화 안 '생각하는 중' 덩어리 다섯 상태를 375px 에서 눌러 보고 찍는다 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 · 작업 서버 필요).
 * 진짜 작업 서버 코드를 검증 전용 스위치(대본 두뇌 + 가짜 가게)로 띄우고, 대화 AI 는 미리보기 가짜 AI(scripts/talk-preview/progress-shots.ts 와 같은 틀).
 *   01 도는 중        일을 맡긴 뒤 단계가 한 줄씩 쌓이는 동안(지금 줄 반짝) · 머리줄에는 이름 알약만
 *   02 확인 기다림    선택 카드가 뜨면 '확인을 기다리는 중'에서 멈추고 카드는 덩어리 아래
 *   03 접힘          결과가 오면 'N초 동안 생각함' 한 줄로 접힘 · 답은 그 아래
 *   04 펼침          머리 글을 누르면 단계 목록이 다시 펼쳐짐
 *   05 멈춤          도는 일을 멈추면 '멈춤 · N초'로 접힘
 *   06 다시 열기      새로 고침해도 덩어리가 접힌 채 남음
 *   07 끝내지 못함    (대화 카드 확인 화면 ?thinking=1 — 실패를 꾸며 낼 수 없어 같은 부품의 고정 장면)
 *   08 연결 카드      AI 차례가 연결 카드로 끝나면 덩어리는 '확인을 기다리는 중'에서 멈추고 카드는 아래 · '나중에' 하면 접힘(대화 카드 스위치는 이 미리보기에서만)
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/thinking-shots.ts     포트: PORT_BASE(기본 60491)부터 세 개
 */
const BASE = Number(process.env.PORT_BASE || 60491);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://dalbit.example/";
const LIVE = "[data-talk-thinking][data-state=live]";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 120): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-thinking-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", TALK_CARDS_REST_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "600" }, stdio: process.env.APP_LOG ? "inherit" : "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const failures: string[] = [];
  const check = (ok: unknown, what: string) => { console.log(`  ${ok ? "통과" : "실패"} · ${what}`); if (!ok) failures.push(what); };
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 300_000, 1000);
    const open = async () => {
      const page = await (await browser.createBrowserContext()).newPage();
      await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      page.on("pageerror", (error) => console.log("  화면 오류:", error instanceof Error ? error.message : String(error)));
      const started: string[] = [];
      page.on("request", (req) => { const hit = req.url().match(/\/api\/agent\/runs\/([A-Za-z0-9_-]+)\/token/); if (hit && !started.includes(hit[1])) started.push(hit[1]); });
      await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 300_000 });
      const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
      assert.ok(Number(agreed) >= 200 && Number(agreed) < 300, `AI 동의 기록이 안 됐어요(${agreed})`);
      await sleep(800); await page.evaluate(() => (document.querySelector("[data-ai-consent-agree]") as HTMLButtonElement | null)?.click()).catch(() => undefined);
      await until("동의 카드가 닫힌다", async () => !(await page.$("dialog[data-ai-consent][open]")), 10_000).catch(() => undefined);
      return { page, started };
    };
    type Page = Awaited<ReturnType<typeof open>>["page"];
    const shot = async (page: Page, name: string) => { await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined); if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); } };
    const bottom = (page: Page) => page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; });
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    /** 마지막 덩어리 */
    const block = (page: Page) => page.evaluate(() => {
      const el = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")].at(-1);
      if (!el) return null;
      const head = el.querySelector("[data-thinking-head]");
      return { state: el.getAttribute("data-state") ?? "", head: (head?.textContent ?? "").trim(), expanded: head?.getAttribute("aria-expanded") ?? "", lines: [...el.querySelectorAll("[data-thinking-line]")].map((li) => (li.textContent ?? "").trim()), pill: Boolean(document.querySelector("[data-talk-head] [data-talk-work-pill]")), headLine: Boolean(document.querySelector("[data-talk-head] [data-talk-activity]")) };
    });
    /** 마지막 AI 말풍선 글이 1.2초 동안 그대로일 때까지(글이 다 나온 뒤 찍는다 · 20초까지) */
    const still = async (page: Page) => { let before = "", same = 0; for (let i = 0; i < 100 && same < 8; i++) { const now = await page.evaluate(() => ([...document.querySelectorAll("[data-talk-message=assistant]")].at(-1) as HTMLElement | undefined)?.innerText ?? ""); same = now === before ? same + 1 : 0; before = now; await sleep(150); } };
    const clickHead = (page: Page) => page.evaluate(() => ([...document.querySelectorAll("[data-talk-thread] [data-talk-thinking] [data-thinking-head]")].at(-1) as HTMLButtonElement | undefined)?.click());

    console.log("가 — 일을 맡기고 끝까지(도는 중 · 확인 기다림 · 접힘 · 펼침 · 다시 열기)");
    const a = await open();
    await say(a.page, `${SHOP} 에서 강남점 안내 보고 영업시간 알려 줘`);
    const running = await until("단계가 쌓이는 덩어리", async () => { const now = await block(a.page); return now && now.state === "live" && now.lines.length >= 3 ? now : null; }, 90_000);
    await bottom(a.page); await sleep(300); await shot(a.page, "01-도는중");
    console.log("  도는 중:", JSON.stringify(running));
    check(running.expanded === "true" && running.head === "생각하는 중", "도는 동안 펼쳐져 있고 머리 글은 '생각하는 중'");
    check(!running.headLine, "머리줄에 진행 글이 없다");
    const waiting = await until("선택 카드 · 확인 기다림", async () => { const now = await block(a.page); const card = await a.page.$("[data-agent-run-card]:not([hidden]) [data-agent-request=choice]"); return now && card && now.state === "waiting" ? now : null; }, 90_000);
    await bottom(a.page); await sleep(400); await shot(a.page, "02-확인기다림-카드와함께");
    console.log("  확인 기다림:", JSON.stringify(waiting));
    check(waiting.lines.at(-1) === "확인을 기다리는 중", "마지막 줄이 '확인을 기다리는 중'");
    const below = await a.page.evaluate(() => { const blocks = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")], el = blocks.at(-1), card = document.querySelector("[data-agent-run-card]:not([hidden]) [data-agent-request=choice]"); return Boolean(el && card && el.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING); });
    check(below, "선택 카드가 덩어리 아래에 온다");
    await a.page.evaluate(() => { const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-agent-run-card]:not([hidden]) [data-agent-choice] li button")]; rows.find((row) => /강남점 안내/.test(row.textContent ?? ""))?.click(); });
    const ended = await until("결과가 와서 접힘", async () => { const now = await block(a.page); return now && now.state === "done" ? now : null; }, 120_000);
    await still(a.page); await bottom(a.page); await sleep(300); await shot(a.page, "03-접힘");
    console.log("  끝:", JSON.stringify(ended));
    check(ended.expanded === "false" && /동안 생각함$/.test(ended.head) && !ended.lines.length, "끝나면 'N초 동안 생각함'으로 접힌다");
    await clickHead(a.page); await sleep(400);
    const opened = await block(a.page);
    await a.page.evaluate(() => [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")].at(-1)?.scrollIntoView({ block: "center" })); await sleep(300);
    await shot(a.page, "04-펼침");
    console.log("  펼침:", JSON.stringify(opened));
    check(opened?.expanded === "true" && (opened?.lines.length ?? 0) >= 3, "누르면 단계 목록이 펼쳐진다");
    check((opened?.lines ?? []).every((line) => !/https?:|\?|=|@/.test(line)), "단계 줄에 주소 · 쿼리 값이 없다");
    const url = await a.page.evaluate(() => { const at = new URL(location.href); at.searchParams.delete("new"); return at.pathname + at.search; });
    await a.page.goto(`${APP}${url}`, { waitUntil: "networkidle2", timeout: 120_000 });
    const again = await until("다시 연 덩어리", async () => { const now = await block(a.page); return now?.state === "done" ? now : null; }, 30_000).catch(() => null);
    await still(a.page); await bottom(a.page); await sleep(300); await shot(a.page, "06-다시열기");
    console.log("  다시 열기:", JSON.stringify(again));
    check(again?.head === ended.head && again?.expanded === "false", "다시 열어도 같은 머리 글의 덩어리가 접힌 채 남는다");

    console.log("나 — 도는 일을 멈춘다");
    const b = await open();
    await say(b.page, `${SHOP} 에서 강남점 안내 보고 영업시간 알려 줘`);
    await until("일이 시작됨", async () => b.started.length > 0 && ((await block(b.page))?.lines.length ?? 0) >= 3, 90_000);
    const stopped = await b.page.evaluate(async (id) => (await fetch(`/api/agent/runs/${id}/stop`, { method: "POST" })).status, b.started.at(-1));
    check(stopped < 300, `일을 멈췄다(${stopped})`);
    const halted = await until("멈춤으로 접힘", async () => { const now = await block(b.page); return now && now.state === "stopped" ? now : null; }, 90_000).catch(() => null);
    await still(b.page); await bottom(b.page); await sleep(300); await shot(b.page, "05-멈춤");
    console.log("  멈춤:", JSON.stringify(halted));
    check(halted?.expanded === "false" && /^멈춤 · /.test(halted?.head ?? ""), "멈추면 '멈춤 · N초'로 접힌다");

    console.log("다 — 끝내지 못함(고정 장면)");
    const c = await open();
    await c.page.goto(`${APP}/dev/talk-cards?thinking=1`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("장면", () => c.page.$("[data-thinking-fixture=failed] [data-talk-thinking]"), 30_000);
    await c.page.evaluate(() => document.querySelector("[data-thinking-fixture=failed]")?.scrollIntoView({ block: "center" })); await sleep(400);
    await shot(c.page, "07-끝내지못함");
    const failedHead = await c.page.$eval("[data-thinking-fixture=failed] [data-thinking-head]", (el) => (el.textContent ?? "").trim());
    check(/^끝내지 못함 · /.test(failedHead), `끝내지 못하면 '끝내지 못함 · N초'(${failedHead})`);

    console.log("라 — 연결 카드로 끝난 차례");
    const d = await open();
    await say(d.page, "네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘");
    await until("연결 카드", () => d.page.$("[data-talk-card=connections]"), 90_000);
    await still(d.page); await bottom(d.page); await sleep(300);
    const parked = await block(d.page);
    await shot(d.page, "08-연결카드-기다림");
    console.log("  연결 카드:", JSON.stringify(parked));
    check(parked?.state === "waiting" && parked.lines.at(-1) === "확인을 기다리는 중", "연결 카드가 뜨면 '확인을 기다리는 중'에서 멈춘다");
    const cardBelow = await d.page.evaluate(() => { const el = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")].at(-1), card = [...document.querySelectorAll("[data-talk-card=connections]")].at(-1); return Boolean(el && card && el.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING); });
    check(cardBelow, "연결 카드가 덩어리 아래에 온다");
    await say(d.page, "나중에 할게");
    const moved = await until("다음 말 뒤 접힘", async () => { const blocks = await d.page.evaluate(() => [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")].map((el) => el.getAttribute("data-state"))); return blocks.length && !blocks.includes("waiting") && !blocks.includes("live") ? blocks : null; }, 60_000).catch(() => null);
    check(Boolean(moved), `손님이 다음 말을 하면 기다리던 덩어리가 접힌다(${JSON.stringify(moved)})`);
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
  if (failures.length) { console.log(`\n실패 ${failures.length}개`); process.exit(1); }
  console.log("\n생각하는 중 덩어리 다섯 상태 모두 통과");
  process.exit(0);
}
void main().catch((error) => { console.error(error); process.exit(1); });
