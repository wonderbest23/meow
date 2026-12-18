import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import puppeteer, { type Page } from "puppeteer-core";
import { inPhoneFrame } from "../phone-frame-preview/view";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { findConnection } from "../../lib/agent/connections";

/*
 * 앱 · 서비스 연결을 375px 에서 실제로 눌러 보기(이 Mac · 실제 AI 0원 · 실제 사이트 0번) — 운영에 배포되지 않는다.
 * 진짜 작업 서버 코드(scripts/agent-runner/remote — server 모드)를 검증 전용 스위치(대본 두뇌 + 가짜 사이트)로 이 Mac 에 띄우고,
 * 금고는 합성 미리보기의 /api/agent/vault(서버 메모리)에 둔다 — 작업 서버 → 오늘창업 서버 → 저장소의 길이 운영과 같다.
 * 화면: 나 탭 › 앱 · 서비스 연결 한 화면(/plan/my/apps — 세 칸 타일 · 분류 알약)과 연결 상세(/plan/my/apps/<서비스>)에서 [연결하기] · [연결 끊기].
 *   실행판 줄 → 연결 목록 → 분류 알약 → 상세 [연결하기] → 팝업(로그인 안내) → 로그인 없이 [다 했어요](다시 넘김) → 직접 로그인 → ✓ → 새로 열어도 ✓
 *   → 그 일을 시작하면 로그인 없이 제출 앞까지 → 마지막으로 쓴 날 → [연결 끊기] → 다시 시작하면 로그인을 요구 · 채팅의 '네이버 연결해 줘' · 운영자가 아닌 계정 · PC
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/agent-remote-preview/connect-shots.ts
 *   포트: PORT_BASE(기본 60271)부터 세 개 — 화면 · 작업 서버 · 가짜 사이트. .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더(복제본)에서 돌린다.
 */
const BASE = Number(process.env.PORT_BASE || 60271);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, FAKE_PORT = BASE + 2, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`, FAKE = `http://127.0.0.1:${FAKE_PORT}`;
const SHOTS = process.env.SHOTS;
const TYPED_ID = "preview-id-7731", TYPED_PW = "preview-pw-4402";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(200); } };

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-connect-preview-`);
  // 작업 서버(진짜 server 모드 코드) — 임시 폴더는 불러오기 전에 정해야 한다(workspace.ts 가 시작할 때 읽는다)
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
  });
  assert.ok(runner?.fake, "작업 서버(검증 전용)가 떴다");
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const pages: Page[] = [];
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const open = async (uid: string, next: string, wide = false) => {
      const page = await (await browser.createBrowserContext()).newPage();
      if (wide) await page.setViewport({ width: 1440, height: 900 });
      else {
        await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
        await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      }
      await page.goto(`${APP}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(next)}`, { waitUntil: "networkidle2", timeout: 240_000 });
      pages.push(page);
      // PC(넓은 화면)에서는 손님 화면이 휴대폰 틀 안(iframe)에서 돈다 — 화면 안을 보는 일은 그 안으로 보낸다
      return wide ? inPhoneFrame(page) : page;
    };
    /** 화면 규칙 — 옆으로 넘치지 않고, 줄 · 칩 · 단추 · 카드 · 팝업이 화면 안에 있고, 누르는 것은 높이 32px 이상, 팝업 안 덩어리가 겹치지 않는다 */
    const check = async (page: Page, name: string, width = W) => {
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-apps-row], [data-apps-row] *, [data-apps-pill], [data-apps-detail] *, [data-agent-connections-entry], [data-agent-connect], [data-agent-connect] *, [data-agent-run-card], dialog[open], dialog[open] button, dialog[open] [data-live-room] > *")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 14)}`);
        }
        for (const el of document.querySelectorAll("[data-apps-pill], [data-apps-connect], [data-apps-cut], [data-agent-connect] button")) { const box = el.getBoundingClientRect(); if (box.height && box.height < 32) out.push(`단추 높이 ${box.height}px: ${el.textContent}`); }
        const dialog = document.querySelector("dialog[open]");
        if (dialog) {
          const box = dialog.getBoundingClientRect();
          const kids = [...dialog.children].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0);
          kids.forEach((rect, index) => { if (rect.right > box.right + 0.5) out.push("팝업 안 요소가 팝업 밖으로"); if (index && rect.top < kids[index - 1].bottom - 0.5) out.push("팝업 안 요소가 겹침"); if (rect.bottom > box.bottom + 0.5) out.push("팝업 안 요소가 아래로 잘림"); });
          const screen = dialog.querySelector("[data-live-room] > div");
          if (screen && screen.getBoundingClientRect().width < 120) out.push("서버 화면이 너무 작음");
        }
        return [...new Set(out)];
      }, width);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const say = async (page: Page, text: string) => {
      const box = await until("입력칸", () => page.$("textarea")); await box.click(); await box.type(text, { delay: 2 }); await sleep(200);
      const sent = await page.evaluate(() => { const button = [...document.querySelectorAll("button")].find((el) => !el.disabled && el.getBoundingClientRect().width > 0 && ((el.innerText || el.getAttribute("aria-label") || "").trim() === "보내기")); button?.click(); return Boolean(button); });
      if (!sent) await page.keyboard.press("Enter");
    };
    const clickButton = async (page: Page, text: string, within = "") => assert.ok(await page.evaluate((label, scope) => { const root = document.querySelector("dialog[open]") ?? (scope ? document.querySelector(scope) : null) ?? document; const button = [...root.querySelectorAll("button")].find((el) => el.textContent?.trim() === label && el.getBoundingClientRect().width > 0); button?.scrollIntoView({ block: "center" }); button?.click(); return Boolean(button); }, text, within), `단추가 없다: ${text}`);
    const popupOpen = (page: Page) => page.$eval("dialog[data-agent-run-dialog]", (el) => (el as HTMLDialogElement).open).catch(() => false);
    const waitPopup = (page: Page, want: boolean) => until(want ? "팝업이 뜬다" : "팝업이 닫힌다", async () => (await popupOpen(page)) === want, 30_000);
    const guide = (page: Page) => page.$eval("dialog[open] [data-agent-run-guide]", (el) => ({ status: el.getAttribute("data-agent-run-guide"), retry: el.querySelector("[role=alert]")?.textContent ?? "", title: [...el.querySelectorAll("p")].filter((p) => p.getAttribute("role") !== "alert")[0]?.textContent ?? "", steps: [...el.querySelectorAll("ol li")].map((li) => li.textContent ?? "") }));
    const waitGuide = (page: Page, test: (g: Awaited<ReturnType<typeof guide>>) => boolean, what: string) => until(what, async () => { const now = await guide(page); return test(now) ? now : null; }, 90_000);
    /** 지금 보이는 타일(분류 묶음마다 셋까지 · 고른 분류는 전부) */
    const rowsOf = (page: Page) => page.$$eval("[data-my-apps] [data-apps-row]", (els) => els.map((el) => ({ id: el.getAttribute("data-apps-row"), state: el.getAttribute("data-state") })));
    /** 목록 전부 — 분류 알약을 하나씩 눌러 모은 뒤 '전체'로 돌아간다 */
    const allRows = async (page: Page) => {
      const pills = await page.$$eval("[data-apps-pill]", (els) => els.map((el) => el.getAttribute("data-apps-pill")!).filter((id) => id !== "all"));
      const seen = new Map<string, { id: string | null; state: string | null }>();
      for (const pill of pills) { await page.$eval(`[data-apps-pill="${pill}"]`, (el) => (el as HTMLElement).click()); await sleep(200); for (const row of await rowsOf(page)) if (row.id) seen.set(row.id, row); }
      await page.$eval("[data-apps-pill=all]", (el) => (el as HTMLElement).click()); await sleep(200);
      return [...seen.values()];
    };
    const detailState = (page: Page) => page.$eval("[data-apps-detail]", (el) => el.getAttribute("data-state")).catch(() => null);
    const waitDetail = (page: Page, id: string, state: string) => until(`${id} 상세가 ${state}`, async () => (await detailState(page)) === state, 30_000);
    const openDetail = async (page: Page, id: string) => { await page.goto(`${APP}/plan/my/apps/${id}`, { waitUntil: "networkidle2", timeout: 120_000 }); await until(`${id} 상세`, () => page.$(`[data-apps-detail="${id}"]`)); };
    /** 가짜 사이트 로그인 화면의 칸 자리(비율) — 서버 브라우저와 같은 크기로 한 번 열어 잰다 */
    const measure = async (size: { width: number; height: number }) => {
      const helper = await browser.newPage();
      await helper.setViewport(size);
      await helper.goto(`${FAKE}/login`, { waitUntil: "domcontentloaded" });
      const spots = await helper.evaluate(() => Object.fromEntries([["id", "input[name=userId]"], ["pw", "input[name=userPw]"], ["go", "button[type=submit]"]].map(([name, selector]) => { const rect = document.querySelector(selector)!.getBoundingClientRect(); return [name, { x: (rect.left + rect.width / 2) / innerWidth, y: (rect.top + rect.height / 2) / innerHeight }]; })) as Record<"id" | "pw" | "go", { x: number; y: number }>);
      await helper.close();
      return spots;
    };
    const tapScreen = async (page: Page, spot: { x: number; y: number }) => {
      const box = await page.$eval("dialog[open] [data-live] img", (el) => { const rect = el.getBoundingClientRect(); return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }; });
      await page.touchscreen.tap(box.x + spot.x * box.w, box.y + spot.y * box.h); await sleep(500);
    };
    /** 팝업의 서버 화면에서 손님처럼 직접 로그인한다 */
    const loginByHand = async (page: Page) => {
      const size = await page.evaluate(() => ({ width: Math.round(Math.min(Math.max(window.innerWidth - 32, 320), 480)), height: Math.round(Math.min(Math.max(window.innerHeight - 300, 480), 900)) }));
      const spots = await measure(size);
      await until("입력칸 자리가 온다", async () => { await sleep(600); return true; });
      await tapScreen(page, spots.id); await page.keyboard.type(TYPED_ID, { delay: 20 }); await sleep(400);
      await tapScreen(page, spots.pw); await page.keyboard.type(TYPED_PW, { delay: 20 }); await sleep(400);
      await tapScreen(page, spots.go); await sleep(1500);
    };
    const stopRuns = async (page: Page) => { await page.evaluate(async () => { for (const name of Object.keys(localStorage).filter((item) => item.startsWith("oneulstart.agent.run."))) { const saved = JSON.parse(localStorage.getItem(name) ?? "{}") as { runId?: string }; if (saved.runId) await fetch(`/api/agent/runs/${saved.runId}/stop`, { method: "POST" }); localStorage.removeItem(name); } }); await sleep(2500); };
    const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";

    // ① 채팅 — '네이버 연결해 줘' → 답 한 줄 + [연결하기]. '정부24 연결해 줘' → 까닭 한 줄 + 연결 화면으로
    const page = await open("syn-1", "/plan/studio?new=1");
    await say(page, FIRST); await sleep(8000);
    await say(page, "정부24 연결해 줘");
    await until("정부24 답", () => page.evaluate(() => [...document.querySelectorAll("[data-agent-turn] section > p")].some((p) => /정부24는 자동 브라우저 접속을 막아요/.test(p.textContent ?? ""))));
    const listHref = await until("연결 화면으로 가는 단추", () => page.$eval("[data-agent-turn]:last-of-type a", (el) => el.getAttribute("href")));
    assert.match(listHref, /^\/plan\/my\/apps\?planId=/, "연결 화면은 나 탭 › 앱 · 서비스 연결 하나");
    assert.equal(await page.$("[data-agent-turn]:last-of-type [data-agent-connect]"), null, "연결할 수 없는 서비스에는 [연결하기]가 없다");
    const planId = new URL(listHref, APP).searchParams.get("planId")!;
    await say(page, "네이버 연결해 줘");
    await until("채팅의 [연결하기]", () => page.$("[data-agent-connect=start] button"), 30_000);
    assert.equal(await page.$eval("[data-agent-turn]:last-of-type section > p", (el) => el.textContent), "네이버, 한 번만 직접 로그인하면 다음부터는 로그인 없이 이어서 해요.");
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "end" })); await sleep(400);
    await check(page, "01-chat-connect-ask");

    // ② 실행판 → 앱 · 서비스 연결
    await page.goto(`${APP}/plan/agent?planId=${encodeURIComponent(planId)}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("실행판의 들어가는 길", () => page.$("[data-agent-connections-entry]"));
    await check(page, "02-board-entry");
    await page.$eval("[data-agent-connections-entry]", (el) => (el as HTMLElement).click());
    await until("연결 목록", async () => (await rowsOf(page)).length >= 3);
    assert.equal(new URL(page.url()).pathname, "/plan/my/apps"); assert.equal(await page.$eval("[data-apps-back]", (el) => el.getAttribute("href")), `/plan/agent?planId=${encodeURIComponent(planId)}`, "← 는 그 사업의 실행판");
    let rows = await allRows(page);
    assert.ok(rows.length >= 10, "목록 전부");
    assert.deepEqual(rows.filter((row) => row.state === "ready").map((row) => row.id).sort(), ["baemin-ceo", "coupang-wing", "gabia", "instagram", "kakao-business", "naver"], "연결할 수 있는 서비스");
    assert.equal(rows.find((row) => row.id === "hometax")!.state, "each-time"); assert.equal(rows.find((row) => row.id === "gov24")!.state, "blocked"); assert.equal(rows.find((row) => row.id === "google")!.state, "soon");
    await check(page, "03-list");
    await page.$eval("[data-apps-pill=gov]", (el) => (el as HTMLElement).click()); await sleep(300);
    const gov = (await rowsOf(page)).map((row) => row.id);
    assert.ok(gov.includes("hometax") && gov.includes("gov24"), "분류 알약으로 거른다");
    assert.deepEqual(await page.$$eval("[data-apps-group]", (els) => els.map((el) => el.getAttribute("data-apps-group"))), ["gov"], "고른 분류만");
    await check(page, "04-chip-gov");
    for (const id of ["hometax", "gov24"]) {
      await openDetail(page, id);
      assert.ok((await page.$eval("[data-apps-detail-facts]", (el) => el.textContent ?? "")).includes(findConnection(id)!.reason!), `${id}: 까닭 한 줄은 상세에`);
      assert.equal(await page.$("[data-apps-connect]"), null, `${id}: [연결하기]가 없다`);
    }

    // ③ 상세 [연결하기] → 팝업 → 로그인 없이 [다 했어요] → 다시 넘김 → 직접 로그인 → ✓
    await openDetail(page, "naver");
    await page.$eval("[data-apps-connect]", (el) => (el as HTMLElement).click());
    await waitPopup(page, true);
    const first = await waitGuide(page, (g) => g.status === "needs_human", "로그인 안내");
    assert.equal(first.title, "네이버에 직접 로그인해 주세요"); assert.equal(first.steps.length, 3); assert.match(first.steps[2], /\[다 했어요\]/); assert.equal(first.retry, "");
    assert.equal(await page.$("dialog[open] input[type=checkbox]"), null, "저장을 따로 묻지 않는다");
    await until("서버 화면이 보인다", () => page.$eval("dialog[open] [data-live] img", (el) => (el as HTMLImageElement).naturalWidth > 0));
    await check(page, "05-popup-login");
    await clickButton(page, "다 했어요");
    const again = await waitGuide(page, (g) => g.status === "needs_human" && g.retry !== "", "다시 넘김 안내");
    assert.match(again.retry, /아직 로그인되지 않은 것 같아요/);
    await check(page, "06-popup-retry");
    await loginByHand(page);
    assert.equal(runner.fake.logins.count, 1, "팝업에서 누르고 친 것이 서버 브라우저에 닿아 로그인됐다");
    await check(page, "06b-popup-logged-in");
    await clickButton(page, "다 했어요");
    const done = await waitGuide(page, (g) => g.status === "done", "연결 끝");
    assert.equal(done.title, "네이버를 연결했어요");
    await check(page, "07-popup-done");
    await clickButton(page, "확인");
    await waitPopup(page, false);
    await waitDetail(page, "naver", "connected");
    assert.equal(await page.$("[data-agent-run-card]"), null, "끝난 카드는 치운다 — 상세는 연결됨");
    await check(page, "08-list-connected");
    // 서버에 든 것은 암호문뿐
    const dump = await page.evaluate(async () => (await fetch("/api/agent/connections")).text());
    for (const secret of [TYPED_ID, TYPED_PW, "ciphertext", key]) assert.ok(!dump.includes(secret), `손님 화면 응답에 나오면 안 된다: ${secret.slice(0, 8)}`);

    // ④ 새로 열어도 ✓ → 목록 타일 ✓ · 상세에 연결한 날 + [연결 끊기]
    await page.goto(`${APP}/plan/my/apps`, { waitUntil: "networkidle2", timeout: 120_000 });
    assert.equal((await allRows(page)).find((row) => row.id === "naver")?.state, "connected");
    await openDetail(page, "naver");
    await waitDetail(page, "naver", "connected");
    const opened = await page.$eval("[data-apps-detail-facts]", (el) => el.textContent ?? "");
    assert.match(opened, /연결한 날\d+월 \d+일/); assert.match(opened, /아직 쓰지 않았어요 · 30일 동안 쓰지 않으면 저절로 끊겨요/); assert.ok(await page.$("[data-apps-cut]"), "[연결 끊기]");
    await check(page, "09-connected-open");

    // ⑤ 그 사이트의 일 — 로그인 없이 진행(검증에서는 모든 일이 가짜 사이트로 간다)
    await page.goto(`${APP}/plan/agent/biz-registration?planId=${encodeURIComponent(planId)}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("서버에서 진행하기", () => page.$("button[data-agent-remote=start]"), 30_000);
    await clickButton(page, "서버에서 진행하기");
    await waitPopup(page, true);
    const submit = await waitGuide(page, (g) => g.status === "needs_human", "손님 차례");
    assert.equal(submit.title, "내용을 확인하고 직접 제출해 주세요", "로그인을 건너뛰고 제출 앞까지 갔다");
    assert.equal(runner.fake.logins.count, 1, "다시 로그인하지 않았다");
    await check(page, "10-task-no-login");
    await stopRuns(page);

    // ⑥ 마지막으로 쓴 날 → [연결 끊기] → 다시 [연결]
    await openDetail(page, "naver");
    await waitDetail(page, "naver", "connected");
    assert.match(await page.$eval("[data-apps-detail-facts]", (el) => el.textContent ?? ""), /마지막으로 쓴 날\d+월 \d+일/);
    await check(page, "11-last-used");
    await page.$eval("[data-apps-cut]", (el) => (el as HTMLElement).click());
    await until("끊기 확인 창", () => page.$("[data-apps-cut-yes]"));
    await page.$eval("[data-apps-cut-yes]", (el) => (el as HTMLElement).click());
    await until("목록으로", async () => new URL(page.url()).pathname === "/plan/my/apps" && (await rowsOf(page)).length > 0, 30_000);
    assert.equal((await allRows(page)).find((row) => row.id === "naver")?.state, "ready");
    await check(page, "12-disconnected");

    // ⑦ 끊은 뒤 그 일을 시작하면 다시 로그인을 요구한다
    await page.goto(`${APP}/plan/agent/biz-registration?planId=${encodeURIComponent(planId)}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("서버에서 진행하기", () => page.$("button[data-agent-remote=start]"), 30_000);
    await clickButton(page, "서버에서 진행하기");
    await waitPopup(page, true);
    const login = await waitGuide(page, (g) => g.status === "needs_human", "손님 차례");
    assert.equal(login.title, "홈택스에 직접 로그인해 주세요", "끊으면 다시 로그인");
    await check(page, "13-task-login-again");
    await stopRuns(page);

    // ⑧ 운영자가 아닌 계정 — 화면 문(대화와 같은 문)이 열려 있으면 목록은 보이되 [연결하기] 대신 '준비 중', 닫혀 있으면 화면이 없다(404). 어느 쪽이든 시작은 못 한다
    const guest = await open("syn-2", "/plan/my/apps");
    if (await guest.$("[data-my-apps]")) {
      rows = await allRows(guest);
      assert.equal(rows.some((row) => row.state === "ready"), false); assert.equal(rows.find((row) => row.id === "naver")!.state, "soon");
    }
    assert.equal(await guest.evaluate(async () => (await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "connect", connectionId: "naver" }) })).status), 403, "주소를 직접 불러도 시작하지 못한다");
    await check(guest, "14-not-operator");

    // ⑨ PC
    const wide = await open("syn-1", "/plan/my/apps", true);
    await until("연결 목록", async () => (await rowsOf(wide)).length >= 3);
    await check(wide, "15-pc-list", 1440);

    console.log("\n앱 · 서비스 연결 눌러 보기: 통과");
  } catch (error) {
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); for (const [index, page] of pages.entries()) await page.screenshot({ path: `${SHOTS}/failed-${index}.png` }).catch(() => undefined); }
    throw error;
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner?.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true });
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
