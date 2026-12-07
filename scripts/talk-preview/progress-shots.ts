import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 맡긴 일의 진행 표시 · 결과 · 같은 부탁 두 번을 375px 에서 눌러 보기 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 필요).
 * 진짜 작업 서버 코드를 검증 전용 스위치(대본 두뇌 + 가짜 가게)로 띄우고, 대화 AI 는 미리보기 가짜 AI. 작업 서버 → 웹 알림(event)은 꺼 둔다(알림 없이도 결과가 와야 한다).
 *   A 대화가 길 때 일을 맡긴다 → 대화 안 '생각하는 중' 덩어리의 지금 줄이 말풍선 · 카드와 겹치지 않고 읽힌다(머리줄에는 진행 글 없음) → 끝나면 결과가 말로 온다
 *   B 일이 도는 중(선택 대기)에 같은 부탁을 또 보낸다 → 새 일이 시작되지 않는다 · 처음 일의 결과가 온다
 *   C 일이 도는 중에 탭이 가려졌다 돌아온다 → 결과가 온다
 *   D 실시간 통로(웹소켓)가 한 번도 붙지 못한다 → 그래도 진행 한 줄이 뜨고 결과가 온다(일 지킴이 — lib/agent/remote/run-watch.ts)
 *   ONLY=A,D 처럼 고르면 그 장면만
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/progress-shots.ts     포트: PORT_BASE(기본 60481)부터 세 개
 */
const BASE = Number(process.env.PORT_BASE || 60481);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://dalbit.example/";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 120): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-progress-preview-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "350" }, stdio: process.env.APP_LOG ? "inherit" : "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const failures: string[] = [];
  const check = (ok: unknown, what: string) => { console.log(`  ${ok ? "통과" : "실패"} · ${what}`); if (!ok) failures.push(what); };
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 300_000, 1000);
    const only = (process.env.ONLY ?? "").split(",").filter(Boolean), wanted = (name: string) => !only.length || only.includes(name);
    const open = async (noSocket = false) => {
      const page = await (await browser.createBrowserContext()).newPage();
      // 실시간 통로가 붙지 못하는 기기 — 웹소켓이 열리자마자 끊긴다
      if (noSocket) await page.evaluateOnNewDocument(`(() => { const Real = window.WebSocket; window.WebSocket = function (url, protocols) { if (!String(url).includes("/live")) return new Real(url, protocols); const dead = { readyState: 3, send() {}, close() {}, onclose: null, onerror: null, onmessage: null }; setTimeout(() => { dead.onerror && dead.onerror(); dead.onclose && dead.onclose({ code: 1006, reason: "" }); }, 30); return dead; }; window.WebSocket.OPEN = 1; })()`);
      await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      page.on("pageerror", (error) => console.log("  화면 오류:", error instanceof Error ? error.message : String(error)));
      const started: string[] = [];
      page.on("request", (req) => { const hit = req.url().match(/\/api\/agent\/runs\/([A-Za-z0-9_-]+)\/token/); if (hit && !started.includes(hit[1])) started.push(hit[1]); });
      await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 300_000 });
      const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
      assert.ok(Number(agreed) >= 200 && Number(agreed) < 300, `AI 동의 기록이 안 됐어요(${agreed})`);
      return { page, started };
    };
    type Page = Awaited<ReturnType<typeof open>>["page"];
    const shot = async (page: Page, name: string) => { await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined); if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); } };
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    const aiTexts = (page: Page) => page.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim()));
    const quiet = (page: Page) => until("차례가 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]")), 60_000);
    /** 진행 줄을 읽을 수 있는가 — 대화 안 도는 덩어리의 지금 줄. 바탕(대화 칸) 위에 있고 말풍선 · 카드와 겹치지 않는다. head: 머리줄에 진행 글이 있나(없어야 한다) */
    const statusLook = (page: Page) => page.evaluate(() => {
      const line = document.querySelector<HTMLElement>("[data-talk-thinking][data-state=live] [data-thinking-line][data-current], [data-talk-thinking][data-state=waiting] [data-thinking-line][data-current]");
      if (!line) return null;
      const box = line.getBoundingClientRect();
      let filled = false;
      for (let el: HTMLElement | null = line; el && !el.hasAttribute("data-talk-frame"); el = el.parentElement) { const s = getComputedStyle(el); if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) && Number(s.opacity) > 0.9) { const m = s.backgroundColor.match(/[\d.]+/g) ?? []; if (m.length < 4 || Number(m[3]) >= 0.9) { filled = true; break; } } }
      const over = [...document.querySelectorAll<HTMLElement>("[data-talk-bubble], [data-talk-card], [data-talk-when]")].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.bottom > box.top + 1 && b.top < box.bottom - 1 && b.right > box.left + 1 && b.left < box.right - 1; }).map((el) => (el.textContent ?? "").slice(0, 16));
      return { head: Boolean(document.querySelector("[data-talk-head] [data-talk-activity]")), text: (line.textContent ?? "").trim(), top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right), filled, over, color: getComputedStyle(line).color };
    });

    // A — 대화가 길 때 일을 맡긴다
    const ask = `${SHOP} 에서 지점 안내 보고 영업시간 알려 줘`;
    if (wanted("A")) {
    console.log("A 대화가 길 때 일을 맡긴다");
    const a = await open();
    for (const text of ["안녕하세요. 동네에서 작은 책방을 해 보려고 해요.", "책방 이름은 아직 못 정했어요. 어떤 이름이 좋을지 같이 생각해 줘요.", "요즘 잘 팔리는 책이 뭔지도 궁금해요."]) { await say(a.page, text); await sleep(600); await quiet(a.page); }
    await say(a.page, `${SHOP} 에서 강남점 안내 보고 영업시간 알려 줘`);
    const seen: NonNullable<Awaited<ReturnType<typeof statusLook>>>[] = [];
    const endA = Date.now() + 90_000;
    let shotA = false, resultA = "";
    while (Date.now() < endA) {
      const look = await statusLook(a.page).catch(() => null);
      if (look) { seen.push(look); if (!shotA && look.text !== "부탁 읽는 중" && look.text !== "일 맡기는 중") { shotA = true; await shot(a.page, "A1-진행중-덩어리"); } }
      const texts = await aiTexts(a.page);
      resultA = texts.find((text) => /9시/.test(text)) ?? "";
      // 지점을 묻는 선택 카드가 뜨면 강남점을 고른다
      await a.page.evaluate(() => { const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-agent-run-card]:not([hidden]) [data-agent-choice] li button")]; rows.find((row) => /강남점 안내/.test(row.textContent ?? ""))?.click(); }).catch(() => {});
      if (resultA) break;
      await sleep(60);
    }
    if (!shotA && seen.length) await shot(a.page, "A1-진행중-덩어리");
    console.log("  덩어리 지금 줄(본 것):", JSON.stringify([...new Map(seen.map((look) => [look.text, look])).values()]));
    check(seen.length > 0, "일이 도는 동안 대화 안 덩어리에 진행 줄이 떴다");
    check(seen.every((look) => !look.head), "머리줄에는 진행 글이 없다(대화 안 덩어리에만)");
    check(seen.every((look) => !look.over.length), "덩어리 줄이 말풍선 · 카드와 겹치지 않는다");
    check(resultA, `끝난 일의 결과가 대화에 말로 왔다 — ${resultA.slice(0, 60)}`);
    await sleep(800); await shot(a.page, "A2-끝-결과");
    console.log(`  이 화면이 붙은 작업: ${a.started.length}개`);
    }

    // B — 일이 도는 중(선택 대기)에 같은 부탁을 또 보낸다
    if (wanted("B")) {
    console.log("B 일이 도는 중에 같은 부탁을 또 보낸다");
    const b = await open();
    await say(b.page, ask);
    await until("선택 카드", () => b.page.$("[data-agent-run-card]:not([hidden]) [data-agent-request=choice]"), 90_000);
    const bubblesBefore = await b.page.$$eval("[data-talk-message=assistant]", (els) => els.length), mineBefore = await b.page.$$eval("[data-talk-message=user]", (els) => els.length);
    await say(b.page, ask);
    await sleep(8000); // 답이 없는 차례다(참고 앱 실측) — 내 말풍선만 쌓인다
    await b.page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; });
    await shot(b.page, "B1-같은부탁-또보냄");
    const afterSecond = await aiTexts(b.page);
    console.log("  두 번째 답:", JSON.stringify(afterSecond.slice(-2)));
    console.log(`  이 화면이 붙은 작업: ${b.started.length}개(${b.started.join(", ")})`);
    check(b.started.length === 1, `같은 부탁을 또 보내도 새 일이 시작되지 않는다(붙은 작업 ${b.started.length}개)`);
    const again = afterSecond.filter((text) => /읽기만 하고/.test(text)).length, cards = await b.page.$$eval("[data-agent-run-card]", (els) => els.length);
    check(again === 1 && cards === 1, `같은 부탁을 또 보내도 '맡을게요' 답 · 일 카드가 하나 더 생기지 않는다(답 ${again}번 · 카드 ${cards}개)`);
    check(!afterSecond.some((text) => /하고 있어요|진행 중/.test(text)), "두 번째 부탁에 '진행 중' 답을 하지 않는다(참고 앱 실측)");
    const bubblesAfter = await b.page.$$eval("[data-talk-message=assistant]", (els) => els.length), mineAfter = await b.page.$$eval("[data-talk-message=user]", (els) => els.length);
    check(bubblesAfter === bubblesBefore && mineAfter === mineBefore + 1, `두 번째 부탁은 내 말풍선만 하나 쌓이고 AI 말풍선은 늘지 않는다(AI ${bubblesBefore}→${bubblesAfter} · 내 말 ${mineBefore}→${mineAfter})`);
    const card = await b.page.$("[data-agent-run-card]:not([hidden]) [data-agent-request=choice]");
    check(card, "처음 일의 선택 카드가 그대로 살아 있다");
    if (card) {
      await b.page.evaluate(() => { const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-agent-run-card]:not([hidden]) [data-agent-choice] li button")]; rows.find((row) => /홍대점 안내/.test(row.textContent ?? ""))?.click(); });
      const resultB = await until("결과 말", async () => (await aiTexts(b.page)).find((text) => /10시/.test(text)), 60_000).catch(() => "");
      check(resultB, `같은 부탁을 또 보낸 뒤에도 처음 일의 결과가 온다 — ${String(resultB).slice(0, 60)}`);
      await sleep(800); await b.page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; }); await shot(b.page, "B2-끝-결과");
    }

    }
    // C — 일이 도는 중에 탭이 가려졌다 돌아온다
    if (wanted("C")) {
    console.log("C 일이 도는 중에 탭이 가려졌다 돌아온다");
    const c = await open();
    await say(c.page, ask);
    await until("선택 카드", () => c.page.$("[data-agent-run-card]:not([hidden]) [data-agent-request=choice]"), 90_000);
    const hide = (hidden: boolean) => c.page.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "${hidden ? "hidden" : "visible"}" }); Object.defineProperty(document, "hidden", { configurable: true, get: () => ${hidden} }); document.dispatchEvent(new Event("visibilitychange"));`);
    await c.page.evaluate(() => { const rows = [...document.querySelectorAll<HTMLButtonElement>("[data-agent-run-card]:not([hidden]) [data-agent-choice] li button")]; rows.find((row) => /홍대점 안내/.test(row.textContent ?? ""))?.click(); });
    await hide(true);
    await sleep(12_000);
    await hide(false);
    const resultC = await until("결과 말", async () => (await aiTexts(c.page)).find((text) => /10시/.test(text)), 30_000).catch(() => "");
    check(resultC, `탭이 가려졌다 돌아와도 결과가 온다 — ${String(resultC).slice(0, 60)}`);
    await shot(c.page, "C-가려졌다-돌아옴");
    }
    // D — 실시간 통로가 한 번도 붙지 못한다(웹소켓이 막힌 망 · 입장권 길이 막힘)
    if (wanted("D")) {
    console.log("D 실시간 통로가 붙지 못한다");
    const d = await open(true);
    // 선택 카드가 필요 없는 일(실시간 통로가 없으면 카드를 못 누른다) — 가짜 가게에서 몇 걸음 뒤 '찾지 못했어요'로 끝난다
    await say(d.page, `${SHOP}free/hongdae 에서 영업시간 알려 줘`);
    const lines = new Set<string>();
    let resultD = "";
    for (const end = Date.now() + 60_000; Date.now() < end && !resultD; await sleep(80)) {
      const look = await statusLook(d.page).catch(() => null);
      if (look) lines.add(look.text);
      resultD = (await aiTexts(d.page)).find((text) => /하지 못했어요|10시/.test(text)) ?? "";
    }
    console.log("  상태 한 줄(본 것):", JSON.stringify([...lines]));
    check(resultD, `실시간 통로 없이도 결과가 대화에 말로 온다 — ${resultD.slice(0, 60)}`);
    await sleep(800); await shot(d.page, "D-통로없음-결과");
    }
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
  if (failures.length) { console.log(`\n실패 ${failures.length}건:\n- ${failures.join("\n- ")}`); process.exitCode = 1; } else console.log("\n모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); }).then(() => process.exit(process.exitCode ?? 0));
