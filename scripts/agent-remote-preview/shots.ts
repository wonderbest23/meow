import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { startFakeRunner } from "./fake-runner";

/*
 * 켜진 상태의 화면 확인(크롬 필요 · PR 검사에는 넣지 않는다) — 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)를 띄우고,
 * 약속 모양의 가짜 작업 서버(fake-runner.ts — 가짜 두뇌 · 가짜 신청 사이트)에 붙여 375px 휴대폰 화면에서 진짜로 누른다.
 *   채팅 '사업자등록 해 줘' → [서버에서 진행하기] → 카드(진행 중 → 로그인 넘겨받기 → 진행 중 → 화면 새로 열기 → 제출 넘겨받기 → 끝)
 *   준비 화면 아래 고정 단추 [서버에서 진행하기](주) · [홈택스 열기](보조) → 카드 → [멈추기]
 *   운영자가 아닌 계정 · 기능이 꺼진 서버에는 지금 화면 그대로
 * 열쇠는 실행할 때마다 새로 만든 일회용 값을 자식 프로세스 환경으로만 넘긴다(파일 · 출력에 쓰지 않는다). 실제 AI · 유료 서비스를 부르지 않는다.
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/agent-remote-preview/shots.ts     (포트 60241 화면 · 60242 작업 서버 · 60243 속 서버 · 60312 가짜 사이트)
 * .env.local 이 없는 작업 폴더에서 돌린다(scripts/preview/env.sh 가 막는다).
 */
const APP_PORT = 60241, RUNNER_PORT = 60242, INNER_PORT = 60243, W = 375;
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
  const runner = await startFakeRunner({ key, port: RUNNER_PORT, innerPort: INNER_PORT, stepDelayMs: 600 });
  const app = startApp({ AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const pages: Page[] = [];
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const phone = async (uid: string) => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
      await page.setViewport({ width: W, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await page.goto(`${APP}/api/dev/synthetic-login?uid=${uid}&next=%2Fplan%2Fstudio%3Fnew%3D1`, { waitUntil: "networkidle2", timeout: 240_000 });
      pages.push(page);
      return page;
    };
    const check = async (page: Page, name: string) => {
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-agent-run-card], [data-agent-remote], [data-agent-remote] button, [data-agent-run-card] button, [data-agent-open]")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 12)}`);
        }
        const card = document.querySelector("[data-agent-run-card]");
        if (card) { const box = card.getBoundingClientRect(); const kids = [...card.children].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0); kids.forEach((rect, index) => { if (rect.right > box.right + 0.5) out.push("카드 안 요소가 카드 밖으로"); if (index && rect.top < kids[index - 1].bottom - 0.5) out.push("카드 안 요소가 겹침"); }); }
        const bar = [...document.querySelectorAll("[data-agent-open], button[data-agent-remote=start]")].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0).sort((a, b) => a.top - b.top);
        bar.forEach((rect, index) => { if (index && rect.top < bar[index - 1].bottom - 0.5 && rect.left < bar[index - 1].right - 0.5) out.push("단추가 겹침"); if (rect.height < 40) out.push(`단추 높이 ${rect.height}px`); });
        return out;
      }, W);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const say = async (page: Page, text: string) => { const box = await until("입력칸", () => page.$("textarea")); await box.click(); await box.type(text, { delay: 2 }); await sleep(200);
      // 휴대폰에서는 엔터가 줄바꿈이다 — 보내기 단추를 누른다
      const sent = await page.evaluate(() => { const button = [...document.querySelectorAll("button")].find((el) => !el.disabled && el.getBoundingClientRect().width > 0 && ((el.innerText || el.getAttribute("aria-label") || "").trim() === "보내기")); button?.click(); return Boolean(button); });
      if (!sent) await page.keyboard.press("Enter");
    };
    const clickButton = async (page: Page, text: string) => assert.ok(await page.evaluate((label) => { const button = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === label && el.getBoundingClientRect().width > 0); button?.scrollIntoView({ block: "center" }); button?.click(); return Boolean(button); }, text), `단추 없음: ${text}`);
    const status = (page: Page) => page.$eval("[data-agent-run-card]", (el) => el.getAttribute("data-status")).catch(() => null);
    const waitStatus = (page: Page, want: string) => until(`카드 '${want}'`, async () => (await status(page)) === want, 90_000);
    const line = (page: Page) => page.$eval("[data-agent-run-card] [role=status]", (el) => el.textContent ?? "");
    const live = () => [...runner.inner.runs.values()].at(-1)!;
    /** 카드 안 서버 화면에서 이름으로 찾아 손가락으로 누른다 */
    const tapInScreen = async (page: Page, find: (label: string, kind: string, type?: string) => boolean) => {
      for (let i = 0; i < 10; i++) {
        const { elements } = await live().driver.read();
        const target = elements.find((el) => find(el.label, el.kind, el.inputType));
        await page.$eval("[data-agent-run-card] [data-live]", (el) => el.scrollIntoView({ block: "center", behavior: "instant" })); await sleep(250);
        const box = await page.$eval("[data-agent-run-card] [data-live]", (el) => { const rect = el.getBoundingClientRect(); return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }; });
        const size = live().driver.size;
        if (target) { await page.touchscreen.tap(box.x + (target.rect.x + target.rect.w / 2) / size.width * box.w, box.y + (target.rect.y + target.rect.h / 2) / size.height * box.h); await sleep(350); return; }
        await page.touchscreen.touchStart(box.x + box.w / 2, box.y + box.h * 0.7); await page.touchscreen.touchMove(box.x + box.w / 2, box.y + box.h * 0.3); await page.touchscreen.touchEnd(); await sleep(400);
      }
      throw new Error("서버 화면에서 찾지 못했어요");
    };
    const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";
    const savedRun = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((name) => name.startsWith("oneulstart.agent.run.")).map((name) => ({ planId: name.slice("oneulstart.agent.run.".length), raw: localStorage.getItem(name) ?? "" })));

    // ① 운영자가 아닌 계정 — 지금 화면 그대로('넣을 내용 보기' 하나, 서버 단추 없음). 준비 화면도 [홈택스 열기] 하나
    {
      const page = await phone("syn-2");
      await say(page, FIRST); await sleep(8000);
      await say(page, "사업자등록 해 줘");
      const href = await until("실행 부탁 답", () => page.$eval("[data-agent-turn] a", (el) => el.getAttribute("href")));
      await sleep(1500);
      assert.equal(await page.$("[data-agent-remote]"), null, "운영자가 아니면 서버 단추가 없다");
      assert.match(href!, /^\/plan\/agent\/biz-registration\?planId=/);
      await check(page, "00-chat-not-operator");
      const planId = new URL(href!, APP).searchParams.get("planId")!;
      const refused = await page.evaluate(async (id) => (await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: id, recipeId: "biz-registration" }) })).status, planId);
      assert.equal(refused, 403, "운영자가 아닌 계정은 주소를 직접 불러도 시작하지 못한다");
      await page.goto(`${APP}${href}`, { waitUntil: "networkidle2", timeout: 120_000 });
      await until("준비 화면", () => page.$("[data-agent-open]")); await sleep(1500);
      assert.equal(await page.$("[data-agent-remote]"), null);
      assert.equal(await page.$eval("[data-agent-open]", (el) => el.getAttribute("data-variant")), "primary");
      await check(page, "00-task-not-operator");
      await page.browserContext().close();
    }

    // ② 운영자 계정 — 채팅에서 시작해 끝까지
    const page = await phone("syn-1");
    await say(page, FIRST); await sleep(8000);
    await say(page, "사업자등록 해 줘");
    await until("[서버에서 진행하기]", () => page.$("[data-agent-turn] [data-agent-remote=start] button"));
    assert.equal(await page.$$eval("[data-agent-turn]:last-of-type button, [data-agent-turn]:last-of-type a", (els) => els.length), 1, "답 한 줄 아래 단추는 하나");
    await check(page, "01-chat-start");
    const keyLeaks: string[] = [];
    page.on("response", (response) => { if (/\/api\/agent\//.test(response.url())) void response.text().then((text) => { if (text.includes(key)) keyLeaks.push(response.url()); }).catch(() => undefined); });
    await clickButton(page, "서버에서 진행하기");
    await until("카드", () => page.$("[data-agent-turn] [data-agent-run-card]"));
    await waitStatus(page, "needs_human"); await sleep(900);
    assert.match(await line(page), /로그인/);
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "start" })); await sleep(300);
    await check(page, "02-chat-needs-human-login");
    await tapInScreen(page, (label) => label === "아이디");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "화면에 입력", "입력칸을 누르면 키보드 자리에 초점");
    await page.keyboard.type("sonnim01", { delay: 30 });
    await tapInScreen(page, (_label, _kind, type) => type === "password");
    await page.keyboard.type("remote-shot-pw", { delay: 30 });
    await sleep(500);
    await tapInScreen(page, (label, kind) => kind === "button" && label === "로그인");
    await sleep(700);
    assert.equal(runner.inner.fake!.logins.count, 1, "카드에서 누르고 친 것이 입장권 연결로 작업 서버에 닿아 로그인됐다");
    await clickButton(page, "다 했어요");
    await waitStatus(page, "running"); await sleep(1500);
    await page.$eval("[data-agent-turn]:last-of-type", (el) => el.scrollIntoView({ block: "start" })); await sleep(300);
    await check(page, "03-chat-running");
    const [saved] = await savedRun(page);
    assert.ok(saved && !saved.raw.includes(key) && !/token/.test(saved.raw), "이 기기에는 작업 번호와 그 말만 적는다(열쇠 · 입장권 없음)");
    // 화면을 껐다 켠다 — 그 말과 카드가 되살아나고 같은 작업에 다시 붙는다(새 입장권)
    await page.reload({ waitUntil: "networkidle2", timeout: 120_000 });
    await until("되살아난 카드", () => page.$("[data-agent-turn] [data-agent-run-card][data-status]"), 60_000);
    assert.ok(["running", "needs_human"].includes((await status(page)) ?? ""), "다시 열면 같은 작업이 보인다");
    assert.equal(runner.inner.runs.size, 1, "새 작업을 만들지 않는다");
    await waitStatus(page, "needs_human"); await sleep(900);
    assert.match(await line(page), /제출/);
    await page.$eval("[data-agent-run-card]", (el) => el.scrollIntoView({ block: "start" }));
    await check(page, "04-chat-reopened-needs-human-submit");
    await tapInScreen(page, (label, kind) => kind === "button" && label === "제출");
    await sleep(700);
    assert.equal(runner.inner.fake!.submissions.length, 1, "손님이 카드에서 제출을 눌렀다");
    await clickButton(page, "다 했어요");
    await waitStatus(page, "done"); await sleep(500);
    assert.ok((await page.$eval("[data-agent-run-card]", (el) => el.textContent ?? "")).includes(runner.inner.fake!.submissions[0].receipt), "접수 번호가 카드에 보인다");
    await page.$eval("[data-agent-run-card]", (el) => el.scrollIntoView({ block: "center" }));
    await check(page, "05-chat-done");
    assert.deepEqual(await savedRun(page), [], "끝난 작업 번호는 이 기기에서 지운다");

    // ③ 준비 화면 — 아래 고정 단추 [서버에서 진행하기](주) · [홈택스 열기](보조) → 카드 → 멈추기
    await page.goto(`${APP}/plan/agent/biz-registration?planId=${encodeURIComponent(saved.planId)}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("준비 화면의 서버 단추", () => page.$("button[data-agent-remote=start]"));
    assert.equal(await page.$eval("button[data-agent-remote=start]", (el) => el.getAttribute("data-variant")), "primary");
    assert.equal(await page.$eval("[data-agent-open]", (el) => el.getAttribute("data-variant")), "secondary");
    await check(page, "06-task-start");
    await clickButton(page, "서버에서 진행하기");
    await until("준비 화면의 카드", () => page.$("[data-agent-remote=run] [data-agent-run-card][data-status]"));
    assert.equal(await page.$("button[data-agent-remote=start]"), null, "진행 중에는 시작 단추가 없다");
    await sleep(1200);
    await check(page, "07-task-card");
    // 남의 작업 — 다른 운영자 계정 흉내 대신, 없는 작업 번호와 다른 계정(운영자 아님)으로 불러 본다
    const runId = JSON.parse((await savedRun(page))[0].raw).runId as string;
    assert.equal(await page.evaluate(async () => (await fetch("/api/agent/runs/run-000000000000")).status), 404, "없는 작업");
    assert.equal(await page.evaluate(async (id) => (await fetch(`/api/agent/runs/${id}`)).status, runId), 200, "내 작업");
    // 멈추기는 오늘창업 서버를 거친다 — 카드의 [멈추기](진행 중일 때) 또는 같은 주소
    if (await status(page) === "running") await clickButton(page, "멈추기");
    else assert.equal(await page.evaluate(async (id) => (await fetch(`/api/agent/runs/${id}/stop`, { method: "POST" })).status, runId), 200);
    await waitStatus(page, "stopped"); await sleep(400);
    await check(page, "08-task-stopped");
    assert.deepEqual(await savedRun(page), [], "멈춘 작업 번호도 지운다");
    assert.deepEqual(keyLeaks, [], "손님에게 온 응답에 열쇠가 없다");
    console.log("확인 통과: 375px · 채팅(시작 → 로그인 넘겨받기 → 진행 → 새로 열기 → 제출 넘겨받기 → 끝) · 준비 화면(주 단추 → 카드 → 멈추기) · 운영자 아님은 지금 화면 그대로");
  } catch (error) {
    // 멈춘 자리의 화면을 남긴다(저장소 밖 폴더)
    if (SHOTS) for (const [index, page] of pages.entries()) await page.screenshot({ path: `${SHOTS}/failed-${index}.png` }).catch(() => undefined);
    throw error;
  } finally {
    await browser.close().catch(() => {});
    app.kill("SIGTERM");
    await runner.close().catch(() => {});
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
