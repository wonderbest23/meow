import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { inPhoneFrame } from "../phone-frame-preview/view";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { startFakeRunner } from "./fake-runner";

/*
 * 켜진 상태의 화면 확인(크롬 필요 · PR 검사에는 넣지 않는다) — 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)를 띄우고,
 * 약속 모양의 가짜 작업 서버(fake-runner.ts — 가짜 두뇌 · 가짜 신청 사이트)에 붙여 375px 휴대폰 화면에서 진짜로 누른다.
 *   운영자가 아닌 계정   채팅 답(한 줄 + 핵심 값 세 줄 + [넣을 내용 보기]) · 준비 화면(확인 화면 — 빈 입력칸 없음, 짐작 표시, [고치기])
 *   운영자 계정         채팅 '사업자등록 해 줘' → [시작하기] → 팝업(로그인 안내 단계) → 넘겨받아 로그인 → 진행 중 → [닫기] → 작은 카드
 *                     → 화면 새로 열기 → [화면 보기] → Esc · 뒤로 가기로 닫기 → 제출 안내 → 제출 → 완료
 *   준비 화면           [서버에서 진행하기] → 팝업 → 닫기 → 작은 카드 → (기기 기록을 지우고 다시 눌러도) 돌고 있는 작업에 다시 붙는다 → 멈추기
 *   PC(1440px)         휴대폰 틀 안에서 같은 팝업(휴대폰과 같은 모양)
 * 열쇠는 실행할 때마다 새로 만든 일회용 값을 자식 프로세스 환경으로만 넘긴다(파일 · 출력에 쓰지 않는다). 실제 AI · 유료 서비스를 부르지 않는다.
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/agent-remote-preview/shots.ts
 *   포트: 화면 60241 · 작업 서버 60242 · 속 서버 60243 · 가짜 사이트 60312. 다른 작업과 겹치면 PORT_BASE=60251 처럼 바꾼다(그 번호부터 네 개를 쓴다).
 * .env.local 이 없는 작업 폴더에서 돌린다(scripts/preview/env.sh 가 막는다).
 */
const BASE = Number(process.env.PORT_BASE || 0);
const APP_PORT = BASE || 60241, RUNNER_PORT = BASE ? BASE + 1 : 60242, INNER_PORT = BASE ? BASE + 2 : 60243, FAKE_SITE_PORT = BASE ? BASE + 3 : 60312, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(200); } };

function startApp(env: Record<string, string>) {
  const child = spawn("bash", ["-c", `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, ...env }, stdio: "ignore" });
  return child;
}

async function main() {
  const key = randomBytes(32).toString("base64url");
  const runner = await startFakeRunner({ key, port: RUNNER_PORT, innerPort: INNER_PORT, fakeSitePort: FAKE_SITE_PORT, stepDelayMs: 900 });
  const app = startApp({ AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const pages: Page[] = [];
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const open = async (uid: string, next: string, wide = false) => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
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
    const phone = (uid: string) => open(uid, "/plan/studio?new=1");
    /** 화면 규칙 — 옆으로 넘치지 않고, 카드 · 팝업 · 단추가 화면 안에 있고, 팝업 안 덩어리(이름 · 안내 · 화면 · 단추)가 겹치지 않는다 */
    const check = async (page: Page, name: string, width = W) => {
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-agent-run-card], [data-agent-run-card] > button, [data-agent-remote], [data-agent-remote] button, [data-agent-open], [data-agent-summary], dialog[open], dialog[open] button, dialog[open] [data-live-room] > *, [data-field-state] button")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 12)}`);
        }
        const dialog = document.querySelector("dialog[open]");
        if (dialog) {
          const box = dialog.getBoundingClientRect();
          const kids = [...dialog.children].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0);
          kids.forEach((rect, index) => { if (rect.right > box.right + 0.5) out.push("팝업 안 요소가 팝업 밖으로"); if (index && rect.top < kids[index - 1].bottom - 0.5) out.push("팝업 안 요소가 겹침"); if (rect.bottom > box.bottom + 0.5) out.push("팝업 안 요소가 아래로 잘림"); });
          const screen = dialog.querySelector("[data-live-room] > div"), room = dialog.querySelector("[data-live-room]");
          if (screen && room) { const a = screen.getBoundingClientRect(), b = room.getBoundingClientRect(); if (a.width < 120) out.push(`서버 화면이 너무 작음 ${a.width}px`); if (a.right > b.right + 0.5 || a.bottom > b.bottom + 0.5) out.push("서버 화면이 자리 밖으로"); }
          for (const button of dialog.querySelectorAll("button")) { const rect = button.getBoundingClientRect(); if (rect.height && rect.height < 40) out.push(`팝업 단추 높이 ${rect.height}px`); }
        }
        const bar = [...document.querySelectorAll("[data-agent-open], button[data-agent-remote=start]")].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0).sort((a, b) => a.top - b.top);
        bar.forEach((rect, index) => { if (index && rect.top < bar[index - 1].bottom - 0.5 && rect.left < bar[index - 1].right - 0.5) out.push("단추가 겹침"); if (rect.height < 40) out.push(`단추 높이 ${rect.height}px`); });
        return out;
      }, width);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("textarea")); await box.click(); await box.type(text, { delay: 2 }); await sleep(200);
      // 휴대폰에서는 엔터가 줄바꿈이다 — 보내기 단추를 누른다
      const sent = await page.evaluate(() => { const button = [...document.querySelectorAll("button")].find((el) => !el.disabled && el.getBoundingClientRect().width > 0 && ((el.innerText || el.getAttribute("aria-label") || "").trim() === "보내기")); button?.click(); return Boolean(button); });
      if (!sent) await page.keyboard.press("Enter");
    };
    /** 보이는 단추를 이름으로 누른다 — 팝업이 열려 있으면 팝업 안에서만 찾는다(뒤 화면은 막혀 있다) */
    const clickButton = async (page: Page, text: string) => assert.ok(await page.evaluate((label) => { const root = document.querySelector("dialog[open]") ?? document; const button = [...root.querySelectorAll("button")].find((el) => el.textContent?.trim() === label && el.getBoundingClientRect().width > 0); button?.scrollIntoView({ block: "center" }); button?.click(); return Boolean(button); }, text), `단추 없음: ${text}`);
    const status = (page: Page) => page.$eval("[data-agent-run-card]", (el) => el.getAttribute("data-status")).catch(() => null);
    const waitStatus = (page: Page, want: string) => until(`작업 상태 '${want}'`, async () => (await status(page)) === want, 90_000);
    const popupOpen = (page: Page) => page.$eval("dialog[data-agent-run-dialog]", (el) => (el as HTMLDialogElement).open).catch(() => false);
    const waitPopup = (page: Page, want: boolean) => until(want ? "팝업이 뜬다" : "팝업이 닫힌다", async () => (await popupOpen(page)) === want, 30_000);
    const guide = (page: Page) => page.$eval("dialog[open] [data-agent-run-guide]", (el) => ({ title: el.querySelector("p")?.textContent ?? "", steps: [...el.querySelectorAll("ol li")].map((li) => li.textContent ?? "") }));
    const cardText = (page: Page) => page.$eval("[data-agent-run-card]", (el) => [...el.children].filter((child) => child.tagName !== "DIALOG").map((child) => child.textContent ?? "").join(" | "));
    const live = () => [...runner.inner.runs.values()].at(-1)!;
    /** 팝업 안 서버 화면에서 이름으로 찾아 손가락으로 누른다 — 서버 화면의 자리를 그림 안 비율로 옮겨서(줄여 보여 줘도 같은 자리여야 한다) */
    const tapInScreen = async (page: Page, find: (label: string, kind: string, type?: string) => boolean) => {
      for (let i = 0; i < 10; i++) {
        const { elements } = await live().driver.read();
        const target = elements.find((el) => find(el.label, el.kind, el.inputType));
        const box = await page.$eval("dialog[open] [data-live] img", (el) => { const rect = el.getBoundingClientRect(); return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }; });
        const size = live().driver.size;
        if (target) { await page.touchscreen.tap(box.x + (target.rect.x + target.rect.w / 2) / size.width * box.w, box.y + (target.rect.y + target.rect.h / 2) / size.height * box.h); await sleep(350); return; }
        await page.touchscreen.touchStart(box.x + box.w / 2, box.y + box.h * 0.7); await page.touchscreen.touchMove(box.x + box.w / 2, box.y + box.h * 0.3); await page.touchscreen.touchEnd(); await sleep(400);
      }
      throw new Error("서버 화면에서 찾지 못했어요");
    };
    const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";
    const savedRun = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((name) => name.startsWith("oneulstart.agent.run.")).map((name) => ({ planId: name.slice("oneulstart.agent.run.".length), raw: localStorage.getItem(name) ?? "" })));
    const summary = (page: Page) => until("핵심 값 세 줄", async () => { const rows = await page.$$eval("[data-agent-turn] [data-agent-summary] > div", (els) => els.map((el) => ({ name: el.querySelector("dt")?.textContent ?? "", value: el.querySelector("dd")?.textContent ?? "" }))); return rows.length ? rows : null; }, 30_000);
    const todayKorea = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).split("-").map(Number);

    // ① 운영자가 아닌 계정 — 서버 단추 없이: 답 한 줄 + 핵심 값 세 줄 + [넣을 내용 보기]. 준비 화면은 확인 화면
    {
      const page = await phone("syn-2");
      await say(page, FIRST); await sleep(8000);
      await say(page, "사업자등록 해 줘");
      const href = await until("실행 부탁 답", () => page.$eval("[data-agent-turn] a", (el) => el.getAttribute("href")));
      const rows = await summary(page);
      assert.deepEqual(rows.map((row) => row.name), ["상호", "업종", "개업일"], "핵심 값 세 줄");
      assert.ok(rows[2].value.startsWith(`${todayKorea[0]}년 ${todayKorea[1]}월 ${todayKorea[2]}일`) && rows[2].value.includes("짐작"), `개업일은 오늘(한국 시간) · 짐작 표시 — ${rows[2].value}`);
      assert.equal(await page.$eval("[data-agent-turn] section > p", (el) => el.textContent), "사업자등록, 계획서대로 준비했어요.");
      await sleep(1200);
      assert.equal(await page.$("[data-agent-remote]"), null, "운영자가 아니면 서버 단추가 없다");
      assert.match(href!, /^\/plan\/agent\/biz-registration\?planId=/);
      assert.deepEqual(await page.evaluate(async () => (await fetch("/api/agent/status")).json()), { remote: false, why: "not_operator" }, "단추가 왜 안 보이는지 알 수 있다");
      await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
      await check(page, "00-chat-not-operator");
      const planId = new URL(href!, APP).searchParams.get("planId")!;
      const refused = await page.evaluate(async (id) => (await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: id, recipeId: "biz-registration" }) })).status, planId);
      assert.equal(refused, 403, "운영자가 아닌 계정은 주소를 직접 불러도 시작하지 못한다");
      await page.goto(`${APP}${href}`, { waitUntil: "networkidle2", timeout: 120_000 });
      await until("준비 화면", () => page.$("[data-agent-open]")); await sleep(1500);
      assert.equal(await page.$("[data-agent-remote]"), null);
      assert.equal(await page.$eval("[data-agent-open]", (el) => el.getAttribute("data-variant")), "primary");
      // 확인 화면 — 빈 입력칸이 없고, 필수 칸은 값이 채워져 있고, 짐작에는 표시, 주소는 '직접 고르셔야 해요'
      const fieldRows = await page.$$eval("[data-field-state]", (els) => els.map((el) => ({ label: el.querySelector("h3")?.textContent ?? "", state: el.getAttribute("data-field-state"), basis: el.getAttribute("data-field-basis"), text: el.textContent ?? "", inputs: el.querySelectorAll("input, textarea, select").length })));
      assert.equal(fieldRows.reduce((sum, row) => sum + row.inputs, 0), 0, "처음에는 입력칸이 하나도 없다");
      assert.deepEqual(fieldRows.filter((row) => row.state === "missing").map((row) => row.label), [], "값이 없어 비어 있는 줄이 없다");
      assert.ok(fieldRows.find((row) => row.label === "사업장 주소")?.text.includes("홈택스 주소 찾기에서 직접 고르셔야 해요"), "주소는 지어내지 않고 안내한다");
      assert.ok(fieldRows.filter((row) => row.basis === "guess").every((row) => row.text.includes("짐작")) && fieldRows.some((row) => row.basis === "guess"), "짐작한 값에 표시");
      assert.ok(!(await page.evaluate(() => document.body.innerText)).includes("확인 필요"), "'확인 필요' 표시는 없다");
      await check(page, "00-task-confirm-top");
      await page.$eval("[data-field-state]:last-of-type", (el) => el.scrollIntoView({ block: "end" })); await sleep(300);
      await check(page, "00-task-confirm-bottom");
      // 틀린 줄만 고친다 — 개업일 [고치기] → 그 줄에만 입력칸
      await page.evaluate(() => { const row = [...document.querySelectorAll("[data-field-state]")].find((el) => el.querySelector("h3")?.textContent === "사업자 유형"); row?.scrollIntoView({ block: "center" }); row?.querySelector<HTMLElement>("[data-field-edit]")?.click(); });
      await sleep(400);
      assert.equal(await page.$$eval("[data-field-editing]", (els) => els.length), 1, "누른 줄만 열린다");
      await check(page, "00-task-editing");
      await clickButton(page, "일반과세"); await sleep(400);
      const tax = await page.$$eval("[data-field-state]", (els) => { const row = els.find((el) => el.querySelector("h3")?.textContent === "사업자 유형"); return { text: row?.textContent ?? "", basis: row?.getAttribute("data-field-basis") }; });
      assert.ok(tax.text.includes("일반과세") && tax.basis === "typed" && !tax.text.includes("짐작"), "손님이 고친 값이 먼저 — 짐작 표시가 사라진다");
      await page.browserContext().close();
    }

    // ② 운영자 계정 — 채팅에서 시작해 끝까지
    const page = await phone("syn-1");
    await say(page, FIRST); await sleep(8000);
    await say(page, "사업자등록 해 줘");
    await until("[시작하기]", () => page.$("[data-agent-turn] [data-agent-remote=start] button"));
    await summary(page);
    assert.equal(await page.$$eval("[data-agent-turn]:last-of-type button, [data-agent-turn]:last-of-type a", (els) => els.length), 1, "답 아래 단추는 하나");
    assert.equal(await page.$eval("[data-agent-turn] [data-agent-remote=start] button", (el) => el.textContent?.trim()), "시작하기");
    assert.deepEqual(await page.evaluate(async () => (await fetch("/api/agent/status")).json()), { remote: true, why: "ok" });
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
    await check(page, "01-chat-start");
    const keyLeaks: string[] = [];
    page.on("response", (response) => { if (/\/api\/agent\//.test(response.url())) void response.text().then((text) => { if (text.includes(key)) keyLeaks.push(response.url()); }).catch(() => undefined); });
    const address = page.url();
    await clickButton(page, "시작하기");
    await waitPopup(page, true);
    // 팝업 — 화면 전체를 덮고, dialog 이고, 초점이 팝업 안에 있다
    const sheet = await page.$eval("dialog[data-agent-run-dialog]", (el) => { const box = el.getBoundingClientRect(); return { x: box.left, y: box.top, w: box.width, h: box.height, role: el.getAttribute("role"), modal: el.matches(":modal"), named: Boolean(document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent), focusInside: el.contains(document.activeElement) }; });
    assert.deepEqual(sheet, { x: 0, y: 0, w: W, h: H, role: "dialog", modal: true, named: true, focusInside: true }, "휴대폰에서는 화면 전체를 덮는 팝업");
    await waitStatus(page, "needs_human"); await sleep(1200);
    const login = await guide(page);
    assert.equal(login.title, "홈택스에 직접 로그인해 주세요");
    assert.equal(login.steps.length, 4, "로그인 안내 단계가 보인다"); assert.match(login.steps[0], /인증 회사/); assert.match(login.steps[3], /\[다 했어요\]/);
    assert.ok((await page.$eval("dialog[open]", (el) => el.textContent ?? "")).includes("오늘창업은 이 화면에 넣는 글자를 저장하지 않아요"));
    assert.deepEqual(await page.$$eval("dialog[open] footer button", (els) => els.map((el) => el.textContent?.trim())), ["다 했어요"], "맨 아래 주 단추 하나");
    await check(page, "02-popup-login");
    // 서버 브라우저는 팝업 자리에 맞춘 크기로 뜬다(가짜 작업 서버가 받은 화면 크기)
    assert.deepEqual(live().driver.size, { width: W - 32, height: 480 }, "서버 화면 크기는 팝업 가운데 자리에 맞춘다");
    await tapInScreen(page, (label) => label === "아이디");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "화면에 입력", "입력칸을 누르면 키보드 자리에 초점");
    await page.keyboard.type("sonnim01", { delay: 30 });
    await tapInScreen(page, (_label, _kind, type) => type === "password");
    await page.keyboard.type("remote-shot-pw", { delay: 30 });
    await sleep(500);
    await check(page, "02b-popup-login-typed");
    await tapInScreen(page, (label, kind) => kind === "button" && label === "로그인");
    await sleep(700);
    assert.equal(runner.inner.fake!.logins.count, 1, "팝업에서 누르고 친 것이 입장권 연결로 작업 서버에 닿아 로그인됐다(누른 자리 비율이 맞다)");
    await clickButton(page, "다 했어요");
    await waitStatus(page, "running"); await sleep(1200);
    assert.match((await guide(page)).title, /서버에서 진행하고 있어요\. 앱을 닫아도 이어져요/);
    assert.deepEqual(await page.$$eval("dialog[open] footer button", (els) => els.map((el) => el.textContent?.trim())), ["멈추기"]);
    await check(page, "03-popup-running");
    // 닫기 — 작업은 계속되고 채팅에는 작은 카드가 남는다
    await clickButton(page, "닫기");
    await waitPopup(page, false); await sleep(400);
    assert.equal(page.url(), address, "닫아도 주소는 그대로");
    assert.ok(["running", "needs_human"].includes((await status(page)) ?? ""), "닫아도 작업은 계속된다");
    assert.ok(await page.$("[data-agent-turn] [data-agent-run-card] [data-agent-run-open]"), "작은 카드에 [화면 보기]");
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
    await check(page, "04-chat-small-card-running");
    const [saved] = await savedRun(page);
    assert.ok(saved && !saved.raw.includes(key) && !/token/.test(saved.raw), "이 기기에는 작업 번호와 그 말만 적는다(열쇠 · 입장권 없음)");
    // 사람이 필요해지면 작은 카드가 눈에 띄게 바뀐다
    await waitStatus(page, "needs_human"); await sleep(600);
    assert.match(await cardText(page), /직접 하실 차례예요/);
    assert.equal(await page.$eval("[data-agent-run-card]", (el) => el.hasAttribute("data-turn")), true);
    assert.equal(await page.$eval("[data-agent-run-card] [data-agent-run-open]", (el) => el.getAttribute("data-variant")), "primary", "손님 차례에는 [화면 보기]가 주 단추");
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
    await check(page, "05-chat-small-card-your-turn");
    // 화면을 껐다 켠다 — 그 말과 작은 카드가 되살아나고 같은 작업에 다시 붙는다(새 입장권). 팝업은 저절로 뜨지 않는다
    await page.reload({ waitUntil: "networkidle2", timeout: 120_000 });
    await until("되살아난 카드", () => page.$("[data-agent-turn] [data-agent-run-card][data-status]"), 60_000);
    await waitStatus(page, "needs_human");
    assert.equal(runner.inner.runs.size, 1, "새 작업을 만들지 않는다");
    assert.equal(await popupOpen(page), false, "다시 열었을 때 팝업이 저절로 뜨지 않는다");
    // [화면 보기] → Esc 로 닫기 → 다시 열고 뒤로 가기로 닫기 → 다시 열기
    await clickButton(page, "화면 보기"); await waitPopup(page, true);
    await page.keyboard.press("Escape"); await waitPopup(page, false);
    await clickButton(page, "화면 보기"); await waitPopup(page, true);
    await page.goBack(); await waitPopup(page, false); await sleep(300);
    assert.equal(page.url(), address, "뒤로 가기는 팝업만 닫는다");
    assert.equal(await status(page), "needs_human", "Esc · 뒤로 가기로 닫아도 작업은 그대로");
    await clickButton(page, "화면 보기"); await waitPopup(page, true); await sleep(1200);
    const submit = await guide(page);
    assert.equal(submit.title, "내용을 확인하고 직접 제출해 주세요");
    assert.match(submit.steps.join(" "), /맞으면 화면의 \[제출\]을 직접 눌러요.*\[다 했어요\]/);
    await check(page, "06-popup-submit");
    await tapInScreen(page, (label, kind) => kind === "button" && label === "제출");
    await sleep(700);
    assert.equal(runner.inner.fake!.submissions.length, 1, "손님이 팝업에서 제출을 눌렀다");
    // 준비 화면과 같은 값이 서버 작업에 갔다 — 가짜 신청서에 들어간 값(칸 순서는 작업 설명서 순서: f1 상호 · f2 개업일 · f3 주소 · f7 종업원 수)
    const sent = runner.inner.fake!.submissions[0].values;
    assert.equal(sent.f2, todayKorea.map((part, index) => String(part).padStart(index ? 2 : 4, "0")).join("-"), `신청서의 개업일이 준비한 값(오늘, 한국 시간)이다 — ${JSON.stringify(sent)}`);
    assert.equal(sent.f7, "0명(혼자)", "신청서의 종업원 수가 준비한 값이다"); assert.ok(sent.f1, "상호가 들어갔다");
    assert.equal(sent.f3 ?? "", "", "주소는 지어내 넣지 않는다");
    await clickButton(page, "다 했어요");
    await waitStatus(page, "done"); await sleep(600);
    assert.ok((await page.$eval("dialog[open]", (el) => el.textContent ?? "")).includes(runner.inner.fake!.submissions[0].receipt), "접수 번호가 팝업에 보인다");
    await check(page, "07-popup-done");
    await clickButton(page, "확인"); await waitPopup(page, false); await sleep(400);
    assert.ok((await cardText(page)).includes(runner.inner.fake!.submissions[0].receipt), "접수 번호가 작은 카드에 남는다");
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "center" })); await sleep(300);
    await check(page, "08-chat-done");
    assert.deepEqual(await savedRun(page), [], "끝난 작업 번호는 이 기기에서 지운다");

    // ③ 준비 화면 — 아래 고정 단추 [서버에서 진행하기](주) · [홈택스 열기](보조) → 팝업 → 닫기 → 작은 카드 → 다시 붙기 → 멈추기
    const taskUrl = `${APP}/plan/agent/biz-registration?planId=${encodeURIComponent(saved.planId)}`;
    await page.goto(taskUrl, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("준비 화면의 서버 단추", () => page.$("button[data-agent-remote=start]"));
    assert.equal(await page.$eval("button[data-agent-remote=start]", (el) => el.getAttribute("data-variant")), "primary");
    assert.equal(await page.$eval("[data-agent-open]", (el) => el.getAttribute("data-variant")), "secondary");
    assert.equal(await page.$$eval("[data-field-state] input, [data-field-state] select, [data-field-state] textarea", (els) => els.length), 0, "확인 화면 — 입력칸이 없다");
    await check(page, "09-task-start");
    await clickButton(page, "서버에서 진행하기");
    await waitPopup(page, true); await waitStatus(page, "needs_human"); await sleep(1000);
    assert.equal((await guide(page)).steps.length, 4);
    await clickButton(page, "닫기"); await waitPopup(page, false); await sleep(500);
    assert.ok(await page.$("[data-agent-remote=run] [data-agent-run-card][data-turn]"), "준비 화면 맨 위에 작은 카드(직접 하실 차례)");
    assert.equal(await page.$("button[data-agent-remote=start]"), null, "진행 중에는 시작 단추가 없다");
    await check(page, "10-task-small-card");
    // 이 기기의 기록이 없어져도(다른 기기 · 저장소 지움) 다시 누르면 새 작업을 만들지 않고 돌고 있는 작업에 붙는다(작업 서버의 409 owner_active)
    const runId = JSON.parse((await savedRun(page))[0].raw).runId as string;
    await page.evaluate(() => { for (const name of Object.keys(localStorage)) if (name.startsWith("oneulstart.agent.run.")) localStorage.removeItem(name); });
    await page.reload({ waitUntil: "networkidle2", timeout: 120_000 });
    await until("준비 화면의 서버 단추", () => page.$("button[data-agent-remote=start]"));
    await clickButton(page, "서버에서 진행하기");
    await waitPopup(page, true); await waitStatus(page, "needs_human");
    assert.equal(runner.inner.runs.size, 2, "돌고 있는 작업에 다시 붙는다 — 세 번째 작업을 만들지 않는다");
    assert.equal(JSON.parse((await savedRun(page))[0].raw).runId, runId, "같은 작업 번호");
    await clickButton(page, "닫기"); await waitPopup(page, false);
    // 남의 작업 — 없는 작업 번호는 404, 내 작업은 200. 멈추기는 오늘창업 서버를 거친다
    assert.equal(await page.evaluate(async () => (await fetch("/api/agent/runs/run-000000000000")).status), 404, "없는 작업");
    assert.equal(await page.evaluate(async (id) => (await fetch(`/api/agent/runs/${id}`)).status, runId), 200, "내 작업");
    assert.equal(await page.evaluate(async (id) => (await fetch(`/api/agent/runs/${id}/stop`, { method: "POST" })).status, runId), 200);
    await waitStatus(page, "stopped"); await sleep(400);
    await check(page, "11-task-stopped");
    assert.deepEqual(await savedRun(page), [], "멈춘 작업 번호도 지운다");
    assert.deepEqual(keyLeaks, [], "손님에게 온 응답에 열쇠가 없다");

    // ④ PC(1440px) — 휴대폰 틀 안에서 같은 팝업
    {
      const wide = await open("syn-1", `/plan/agent/biz-registration?planId=${saved.planId}`, true);
      await until("준비 화면의 서버 단추", () => wide.$("button[data-agent-remote=start]"));
      await check(wide, "12-pc-task", 1440);
      await clickButton(wide, "서버에서 진행하기");
      await waitPopup(wide, true); await waitStatus(wide, "needs_human"); await sleep(1200);
      const box = await wide.$eval("dialog[open]", (el) => { const rect = el.getBoundingClientRect(); return { w: rect.width, left: rect.left, right: innerWidth - rect.right, top: rect.top, bottom: innerHeight - rect.bottom }; });
      // PC 도 휴대폰 틀 안(폭 430px 이하)이라 팝업이 휴대폰과 같은 모양이다(2026-12-04 — 가운데 큰 창은 없앴다)
      assert.ok(box.w <= 430 && box.left >= -0.5 && box.right >= -0.5, `PC 도 틀 안 휴대폰 폭 팝업 — ${JSON.stringify(box)}`);
      await check(wide, "13-pc-popup-login", 1440);
      await wide.keyboard.press("Escape"); await waitPopup(wide, false);
      const id = JSON.parse((await savedRun(wide))[0].raw).runId as string;
      assert.equal(await wide.evaluate(async (run) => (await fetch(`/api/agent/runs/${run}/stop`, { method: "POST" })).status, id), 200);
    }
    console.log("확인 통과: 375px · 채팅(답 + 핵심 값 → [시작하기] → 팝업 로그인 안내 → 넘겨받기 → 진행 → 닫기 → 작은 카드 → 새로 열기 → [화면 보기] → Esc · 뒤로 가기 → 제출 안내 → 끝) · 준비 화면(확인 화면 → 팝업 → 작은 카드 → 다시 붙기 → 멈추기) · PC 팝업 · 운영자 아님은 서버 단추 없이");
  } catch (error) {
    // 멈춘 자리의 화면을 남긴다(저장소 밖 폴더)
    if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); for (const [index, page] of pages.entries()) await page.screenshot({ path: `${SHOTS}/failed-${index}.png` }).catch(() => undefined); }
    throw error;
  } finally {
    await browser.close().catch(() => {});
    app.kill("SIGTERM");
    await runner.close().catch(() => {});
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
