import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 맡긴 일의 최종 답 짜임(표 카드 → 맺음 글)을 375px 에서 눌러 보기 — 이 Mac · 실제 AI 0원 · 실제 사이트 0번. PR 검사에는 넣지 않는다(크롬 필요).
 * 작업 서버 자리에는 이 파일의 작은 가짜 서버(시작 → 몇 초 뒤 끝 · 요약 글 + 방문한 쪽 둘)를 띄우고, 대화 AI 는 미리보기 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs).
 * 결과 차례는 진짜 /api/talk 길(lib/talk/report.ts → lib/talk/result-cards.ts)을 그대로 지난다 — 가짜 AI 가 고른 표 줄을 코드가 결과 글과 견준다.
 *   A 값이 있는 항목 넷 → 표 카드 → 링크 카드(그 일이 열린 사이트 첫 화면 하나 — 방문한 쪽 주소는 어디에도 없다) → 맺음 글
 *   B 방문한 쪽 없음 · 항목 하나 → 표 없이 답 글 → 링크 카드
 *   C 표 카드 [모두 보기] → 앱 안 새 화면(확인 화면 /dev/talk-cards)
 *   D 걸고 끝난 전화 카드(이 기기 기록) + 미리보기 전화 쿠키 → ☰ 서랍 '통화' 줄 → 통화 방
 *   E 'PDF 문서 만들어 줘' → 할 일 카드 + 파일 카드 → 보기 시트 → 보관함 ⋯ 대화에서 보기
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/result-cards-shots.ts     포트: PORT_BASE(기본 60531)부터 두 개
 */
const BASE = Number(process.env.PORT_BASE || 60531);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, W = 375, H = 812;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const SHOP = "https://link.preview.example/";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000, every = 150): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(every); } };

/** 가짜 작업 서버 — 목표에 '하나'가 들어 있으면 B(방문한 쪽 없음 · 항목 하나), 아니면 A */
function fakeRunner(key: string) {
  const runs = new Map<string, { owner: string; goal: string; at: number }>();
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.headers["x-agent-key"] !== key) return send(401, { error: "key" });
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://x");
      if (req.method === "POST" && url.pathname === "/runs") {
        const body = JSON.parse(raw || "{}") as { owner?: string; goal?: string };
        const runId = `run-preview-${randomBytes(6).toString("hex")}`;
        runs.set(runId, { owner: String(body.owner ?? ""), goal: String(body.goal ?? ""), at: Date.now() });
        return send(200, { runId, saveOff: true });
      }
      if (req.method === "GET" && url.pathname === "/runs") return send(200, { runs: [] });
      const hit = url.pathname.match(/^\/runs\/([A-Za-z0-9_-]+)$/);
      const run = hit ? runs.get(hit[1]) : undefined;
      if (req.method === "GET" && run) {
        const done = Date.now() - run.at > 4000, one = run.goal.includes("하나");
        const summary = one ? "검색 결과에서 무선청소기 한 개만 가격이 보였어요. 가람 핸디 WD7201 2,510원이에요." : "가격비교 검색 결과에서 무선청소기 최저가를 확인했어요. 가람 핸디 WD7201 2,510원, 나래 COMS YC913 16,000원, 다솜 CM-100W 20,680원, 라온 HA-9K 23,830원이에요.";
        return send(200, {
          id: hit![1], owner: run.owner, recipeId: "", title: "무선청소기 최저가", goal: run.goal, status: done ? "done" : "running",
          activity: done ? null : { state: "tool", label: "웹 둘러보는 중" }, request: null, requests: [], steps: [{ n: 1, at: run.at, by: "agent", text: "사이트에 접속했어요" }], handoff: null,
          result: done ? { summary } : null, ended: null, startedAt: run.at, endedAt: done ? Date.now() : null,
          ...(one ? {} : { pages: [{ url: SHOP, title: "가격비교 첫 화면" }, { url: `${SHOP}search?q=wireless`, title: "무선청소기 : 가격비교" }, { url: "http://insecure.example/", title: "평문 주소(걸러진다)" }] }),
        });
      }
      if (req.method === "POST" && hit) return send(200, { ok: true });
      return send(404, { error: "not_found" });
    });
  });
  return new Promise<{ close(): Promise<void> }>((resolve) => server.listen(RUNNER_PORT, "127.0.0.1", () => resolve({ close: () => new Promise((done) => server.close(() => done())) })));
}

async function main() {
  const key = randomBytes(32).toString("base64url");
  const runner = await fakeRunner(key);
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "120" }, stdio: process.env.APP_LOG ? "inherit" : "ignore" });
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
      const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
      assert.ok(Number(agreed) >= 200 && Number(agreed) < 300, `AI 동의 기록이 안 됐어요(${agreed})`);
      return page;
    };
    type Page = Awaited<ReturnType<typeof open>>;
    const shot = async (page: Page, name: string) => { await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined); if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); } };
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 2 }); await page.evaluate(() => (document.querySelector("[data-talk-composer] button[type=submit]") as HTMLButtonElement).click()); };
    /** 마지막 AI 차례 안의 짜임 — 카드 종류 · 말풍선 순서(위에서 아래로) */
    const layout = (page: Page) => page.evaluate(() => {
      const turns = [...document.querySelectorAll<HTMLElement>("[data-talk-message=assistant]")];
      const last = turns.at(-1);
      if (!last) return null;
      return [...last.children].map((el) => el.matches("[data-talk-card=compare]") ? "표" : el.matches("[data-talk-card=link]") ? "링크" : el.matches("[data-talk-bubble]") ? "말" : el.tagName.toLowerCase());
    });
    const scrollEnd = (page: Page) => page.evaluate(() => { const node = document.querySelector("[data-talk-thread]"); if (node) node.scrollTop = node.scrollHeight; });

    console.log("A 값이 있는 항목 넷 → 표 카드 → 링크 카드 → 맺음 글");
    const a = await open();
    await say(a, `${SHOP} 에서 무선 청소기 최저가 알려 줘`);
    const order = await until("결과 차례의 카드", async () => { const got = await layout(a); return got && got.includes("표") && got.includes("말") && got.includes("링크") ? got : null; }, 90_000).catch(() => null);
    await sleep(1200); await scrollEnd(a); await sleep(400);
    console.log("  짜임:", JSON.stringify(order));
    check(order && order.indexOf("표") < order.indexOf("링크") && order.indexOf("링크") < order.indexOf("말"), "표 카드 → 링크 카드 → 맺음 글 순서");
    const table = await a.$$eval("[data-talk-compare-row]", (rows) => rows.map((row) => (row.textContent ?? "").trim()));
    console.log("  표 줄:", JSON.stringify(table));
    check(table.length === 4, `표에 결과 글의 항목 넷(${table.length})`);
    const links = await a.$$eval("[data-talk-message=assistant]:last-of-type [data-talk-card=link] a", (els) => els.map((el) => ({ href: el.getAttribute("href"), target: el.getAttribute("target"), rel: el.getAttribute("rel") })));
    check(links.length === 1 && links[0].href === SHOP && links[0].target === "_blank" && /noopener/.test(links[0].rel ?? ""), `링크 카드 하나 · 사이트 첫 화면 · 앱 밖으로(${JSON.stringify(links)})`);
    const html = await a.evaluate(() => document.querySelector("[data-talk-thread]")?.innerHTML ?? "");
    check(!/search\?q=|insecure\.example/.test(html), "방문한 쪽 주소(검색 쪽 · 평문 주소)는 대화 어디에도 없다");
    const overflow = await a.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    check(!overflow, "375px 에서 가로로 넘치지 않는다");
    await shot(a, "A-표-맺음");
    // 카드 부분만 크게
    const box = await a.$("[data-talk-message=assistant]:last-of-type");
    if (box && SHOTS) { await box.screenshot({ path: `${SHOTS}/A-결과차례-확대.png` }); console.log(`  캡처: ${SHOTS}/A-결과차례-확대.png`); }

    console.log("B 방문한 쪽 없음 · 항목 하나 → 표 없이 답 글 → 링크 카드");
    const b = await open();
    await say(b, `${SHOP} 에서 무선 청소기 하나만 가격 알려 줘`);
    const plain = await until("결과 말", async () => { const texts = await b.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim())); return texts.find((text) => /2,510원/.test(text)) ?? null; }, 90_000).catch(() => "");
    await sleep(1000); await scrollEnd(b);
    const cardsB = await b.$$eval("[data-talk-card=compare]", (els) => els.length);
    check(plain, `결과가 말로 왔다 — ${String(plain).slice(0, 50)}`);
    check(cardsB === 0, `항목이 하나면 표 카드가 없다(${cardsB})`);
    const orderB = await until("B 링크 카드", async () => { const got = await layout(b); return got && got.includes("링크") ? got : null; }, 30_000).catch(() => null);
    check(orderB && orderB.lastIndexOf("말") < orderB.indexOf("링크"), `답 글 → 링크 카드(${JSON.stringify(orderB)})`);
    await shot(b, "B-답글-링크카드");

    console.log("C 표 카드 [모두 보기] → 앱 안 새 화면");
    const c = await open();
    await c.goto(`${APP}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 300_000 });
    await until("비교 카드", () => c.$("[data-compare-fixture] [data-talk-compare-all-open]"));
    await c.evaluate(() => document.querySelector("[data-compare-fixture] [data-talk-compare]")?.scrollIntoView({ block: "center" }));
    await sleep(400); await shot(c, "C-표카드-모두보기-알약");
    await c.evaluate(() => (document.querySelector("[data-compare-fixture] [data-talk-compare-all-open]") as HTMLElement | null)?.click());
    const all = await until("모두 보기 화면", () => c.$("[data-talk-compare-all]"), 10_000).catch(() => null);
    check(all, "[모두 보기] → 새 화면");
    await sleep(500); await shot(c, "C-모두보기-화면");
    await c.keyboard.press("Escape");
    check(await c.waitForFunction(() => !document.querySelector("[data-talk-compare-all]"), { timeout: 5000 }).then(() => true).catch(() => false), "뒤로(Esc) → 닫힘");

    console.log("D 걸고 끝난 전화 → ☰ 서랍 '통화' 줄 → 통화 방");
    const d = await open();
    await d.setCookie({ name: "syn_calls", value: "1", url: APP });
    // 기기 사본은 제품이 적는 모양 그대로 — 주인(지금 계정 · /api/plan/state 의 accountKey)과 함께(lib/talk/device-owner.ts)
    await d.evaluate(async () => {
      const owner = await fetch("/api/plan/state", { cache: "no-store" }).then((response) => response.json()).then((body: { accountKey?: string }) => body.accountKey ?? null).catch(() => null);
      const at = Date.now() - 600_000, ticket = `${"a".repeat(24)}.${"b".repeat(43)}`, key = "oneulstart.talk.new";
      const card = { kind: "call", id: "callshot1", title: "명함 견적 문의", line: "한빛인쇄에 전화해서 물어볼게요.", counterpart: "한빛인쇄", number: "02-1234-5678", questions: ["명함 100장 값"], disclosure: "오늘창업 AI 가 대신 거는 전화예요.", ticket, chosen: "approve", live: ticket,
        ended: { outcome: "answered", at: at + 90_000, from: at + 5_000, lines: [{ side: "them", text: "네, 한빛인쇄입니다." }, { side: "me", text: "안녕하세요, 가게 대신 전화드렸어요. 명함 100장 값이 궁금해요." }, { side: "them", text: "100장이면 만 이천 원이에요." }] } };
      const box = JSON.parse(localStorage.getItem(key) ?? "null") as { owner?: string; messages?: unknown[] } | null;
      const old = box && box.owner === owner && Array.isArray(box.messages) ? box.messages : [];
      localStorage.setItem(key, JSON.stringify({ v: 1, owner, messages: [...old, { id: "callshot1-m", role: "assistant", text: "", at, cards: [card] }] }));
    });
    await d.goto(`${APP}/plan/explore`, { waitUntil: "networkidle2", timeout: 300_000 });
    await until("☰", () => d.$("[data-talk-menu-button]"));
    await d.evaluate(() => (document.querySelector("[data-talk-menu-button]") as HTMLElement | null)?.click());
    const row = await until("서랍 통화 줄", () => d.$("[data-drawer-call='callshot1']"), 15_000).catch(() => null);
    check(row, "서랍에 '통화' 줄");
    await sleep(600); await shot(d, "D-서랍-통화줄");
    await d.evaluate(() => (document.querySelector("[data-drawer-call='callshot1']") as HTMLElement | null)?.click());
    const room = await until("통화 방", () => d.$("[data-call-room='callshot1']"), 60_000).catch(() => null);
    check(room, "줄 → 통화 방");
    await sleep(500); await shot(d, "D-통화방");

    console.log("E 'PDF 문서 만들어 줘' → 할 일 카드 + 파일 카드 → 보기 시트 → 보관함 대화에서 보기");
    const e = await open();
    await say(e, "가게 행사 안내 PDF 문서 만들어 줘");
    const meta = await until("파일 카드 정보 줄", async () => { const text = await e.evaluate(() => [...document.querySelectorAll('[data-artifact-card="document"]')].at(-1)?.querySelector("[data-artifact-file-meta]")?.textContent ?? ""); return /KB|MB/.test(text) ? text : null; }, 90_000).catch(() => null);
    check(meta && /^\d+페이지 · \d+(KB|\.\dMB) · pdf$/.test(meta), `정보 줄 '${meta}'`);
    await e.evaluate(() => [...document.querySelectorAll("[data-artifact-doc]")].at(-1)?.scrollIntoView({ block: "center" }));
    await sleep(500); await shot(e, "E-할일카드-파일카드");
    await e.evaluate(() => ([...document.querySelectorAll('[data-artifact-card="document"]')].at(-1) as HTMLElement | undefined)?.click());
    const sheet = await until("보기 시트 글", () => e.$("[data-doc-viewer-body] h2"), 30_000).catch(() => null);
    check(sheet, "파일 카드 → 보기 시트(글)");
    await sleep(700); await shot(e, "E-보기시트");
    await e.keyboard.press("Escape"); await sleep(400);
    await e.goto(`${APP}/plan/files`, { waitUntil: "networkidle2", timeout: 300_000 });
    const docRow = await until("보관함 문서 줄", () => e.$('[data-files-item="document"]'), 30_000);
    await docRow.click({ button: "right" }); await sleep(400);
    await shot(e, "E-보관함-문서메뉴");
    await e.evaluate(() => (document.querySelector('[data-files-menu-item="chat"]') as HTMLElement | null)?.click());
    const found = await until("대화에서 보기", () => e.evaluate(() => !!document.querySelector('[data-talk-found] [data-artifact-card="document"]')).then((ok) => ok || null), 60_000).catch(() => null);
    check(found, "보관함 ⋯ 대화에서 보기 → 그 문서 카드가 든 말");
    await sleep(700); await shot(e, "E-대화에서보기-도착");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
  if (failures.length) { console.log(`\n실패 ${failures.length}건:\n- ${failures.join("\n- ")}`); process.exitCode = 1; } else console.log("\n모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); }).then(() => process.exit(process.exitCode ?? 0));
