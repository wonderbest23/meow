import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";
import { startFakeRunner } from "../agent-remote-preview/fake-runner";
import { inPhoneFrame } from "../phone-frame-preview/view";

/*
 * 자율 채팅(/plan/talk)을 처음부터 끝까지 진짜로 누른다(크롬 필요 · PR 검사에는 넣지 않는다) — 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)와
 * 약속 모양의 가짜 작업 서버(scripts/agent-remote-preview/fake-runner.ts — 가짜 두뇌 · 가짜 신청 사이트)를 띄우고 375px 휴대폰 화면에서:
 *   빈 화면 → 사업을 한 문장으로 → (답을 기다리는 동안 딴 질문을 보내 줄 세우기) → AI 답 + 보기 칩 → 답하고 '다시 돌아와서' → 칩으로 답 →
 *   "사업자등록 해줄수있어?" → 값 요약 카드 → [시작하기] → 대화 안에서 브라우저 카드가 펼쳐짐(팝업 없음) → 카드 안에서 터치 · 글자 입력으로 로그인 →
 *   [다 했어요] → 진행 중 접힘(상태 한 줄 · [화면 보기]) → 제출 차례에 다시 펼침 → 제출 → 완료 카드 → 새로 열어도 이어짐 → 계획서 확인 카드 → 결과물 시트.
 *   그동안 입력창이 계속 쓸 수 있는지(막히거나 가려지지 않는지) 장면마다 본다. 작은 휴대폰(340px)에서는 [확대](1배) 상태로 눌러 좌표가 맞는지, 1440px 도 한 번.
 * 열쇠는 실행할 때마다 새로 만든 일회용 값을 자식 프로세스 환경으로만 넘긴다. 실제 AI · 유료 서비스 · 운영 서버를 부르지 않는다.
 *   SHOTS=<저장소 밖 폴더> [APP_MODE=start] node --import tsx scripts/talk-preview/shots.ts        (포트: 화면 60321 · 작업 서버 60322 · 속 서버 60323 · 가짜 사이트 60324, PORT_BASE 로 바꾼다)
 * .env.local 이 없고 node_modules 가 진짜 폴더인 작업 폴더에서 돌린다(scripts/preview/env.sh 가 막는다 · 링크면 개발 서버가 뜨지 않는다).
 */
const BASE = Number(process.env.PORT_BASE || 60321);
const APP_PORT = BASE, RUNNER_PORT = BASE + 1, INNER_PORT = BASE + 2, FAKE_SITE_PORT = BASE + 3, W = 375, H = 740;
const APP = `http://127.0.0.1:${APP_PORT}`;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 60_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(200); } };
const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";

async function main() {
  const key = randomBytes(32).toString("base64url");
  const runner = await startFakeRunner({ key, port: RUNNER_PORT, innerPort: INNER_PORT, fakeSitePort: FAKE_SITE_PORT, stepDelayMs: 900 });
  // 글자가 흘러나오는 것 · 줄 서기를 볼 수 있게 가짜 AI 를 조금 늦춘다
  // APP_MODE=start 면 운영과 같은 빌드(bash scripts/preview/build.sh 로 먼저 만든다)를 띄운다 — 개발 서버에서만 나는 일(새 화면을 처음 엮을 때 전체 새로 고침)을 걸러 본다
  const serve = process.env.APP_MODE === "start" ? "export NODE_ENV=production && exec node node_modules/next/dist/bin/next start" : "exec node node_modules/next/dist/bin/next dev";
  const app = spawn("bash", ["-c", `source scripts/preview/env.sh && ${serve} --hostname 127.0.0.1 --port ${APP_PORT}`], { env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: "45" }, stdio: "ignore" });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  try {
    await until("화면 서버가 뜬다", async () => (await fetch(`${APP}/api/agent/status`)).ok, 240_000);
    const open = async (uid: string, next: string, size: { width: number; height: number } = { width: W, height: H }, dark = false) => {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      if (size.width > 800) await page.setViewport(size);
      else {
        await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
        await page.setViewport({ ...size, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      }
      if (dark) await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      await page.goto(`${APP}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(next)}`, { waitUntil: "networkidle2", timeout: 240_000 });
      // PC(넓은 화면)에서는 손님 화면이 휴대폰 틀 안(iframe)에서 돈다 — 화면 안을 보는 일은 그 안으로 보낸다
      return size.width > 800 ? inPhoneFrame(page) : page;
    };
    /** 장면마다 보는 화면 규칙 — 옆으로 넘치지 않고, 입력창이 보이고 쓸 수 있고(막히거나 가려지지 않음), 팝업(dialog)이 없고, 카드마다 단추가 하나다 */
    const check = async (page: Page, name: string, width = W) => {
      await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
      const problems = await page.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        for (const el of document.querySelectorAll("[data-talk-card], [data-talk-card] button, [data-talk-card] a, [data-agent-run-card], [data-agent-run-card] button, [data-talk-choices] button, [data-talk-message], [data-talk-composer], [data-talk-resume]")) {
          const box = el.getBoundingClientRect();
          if (box.width && (box.right > width + 0.5 || box.left < -0.5)) out.push(`화면 밖으로: ${(el.textContent ?? "").trim().slice(0, 14)}`);
        }
        const big = document.querySelector("[data-agent-run-card][data-big]");
        const box = document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea");
        if (!box) out.push("입력창이 없다");
        else if (!big) {
          const rect = box.getBoundingClientRect(), style = getComputedStyle(box);
          if (box.disabled || box.readOnly) out.push("입력창이 막혀 있다");
          if (!rect.width || !rect.height || style.visibility === "hidden" || rect.bottom > innerHeight + 0.5 || rect.top < 0) out.push("입력창이 화면에 보이지 않는다");
          const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          if (top !== box) out.push(`입력창이 가려져 있다(${top?.tagName ?? "?"})`);
          const sendButton = document.querySelector("[data-talk-composer] button[type=submit]")!, sendBox = sendButton.getBoundingClientRect(), over = document.elementFromPoint(sendBox.left + sendBox.width / 2, sendBox.top + sendBox.height / 2);
          if (!over || !sendButton.contains(over)) out.push(`보내기 단추가 가려져 있다(${over?.tagName ?? "?"})`);
        }
        if (document.querySelector("dialog[open]")) out.push("팝업(dialog)이 떠 있다");
        for (const card of document.querySelectorAll("[data-talk-card]:not([data-running])")) { const buttons = [...card.querySelectorAll("button, a")].filter((el) => el.getBoundingClientRect().width > 0); if (buttons.length > 1) out.push(`카드에 단추가 ${buttons.length}개: ${(card.textContent ?? "").slice(0, 12)}`); for (const button of buttons) if (button.getBoundingClientRect().height < 36) out.push(`단추 높이 ${button.getBoundingClientRect().height}px`); }
        const run = document.querySelector("[data-agent-run-card][data-layout=inline]:not([data-big])");
        if (run) { const footer = [...run.querySelectorAll("footer button")].filter((el) => el.getBoundingClientRect().width > 0); if (footer.length > 1) out.push(`작업 카드 주 단추가 ${footer.length}개`); const kids = [...run.children].map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0); kids.forEach((rect, index) => { if (index && rect.top < kids[index - 1].bottom - 0.5) out.push("작업 카드 안 요소가 겹침"); }); }
        return out;
      }, width);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const say = async (page: Page, text: string) => {
      const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"));
      assert.equal(await box.evaluate((el) => (el as HTMLTextAreaElement).disabled), false, "입력창은 언제나 열려 있다");
      await box.click(); await box.type(text, { delay: 1 }); await sleep(120);
      await page.$eval("[data-talk-composer] button[type=submit]", (el) => (el as HTMLElement).click());
    };
    const turns = (page: Page) => page.$$eval("[data-talk-message=assistant]", (els) => els.map((el) => (el as HTMLElement).innerText.trim()));
    const settled = (page: Page, count: number) => until(`AI 답 ${count}개가 끝남`, async () => { const state = await page.evaluate(() => ({ answers: document.querySelectorAll("[data-talk-message=assistant]").length, typing: Boolean(document.querySelector("[data-talk-message=assistant] p[aria-label]")), queued: document.querySelectorAll("[data-queued]").length })); if (state.answers < count || state.typing || state.queued) return null; const before = (await turns(page)).join("|"); await sleep(450); return (await turns(page)).join("|") === before; }, 60_000);
    const choices = (page: Page) => page.$$eval("[data-talk-choices] button", (els) => els.map((el) => el.textContent?.trim() ?? ""));
    const clickText = async (page: Page, text: string, root = "body") => assert.ok(await page.evaluate((label, root) => { const button = [...document.querySelectorAll(`${root} button, ${root} a`)].find((el) => el.textContent?.trim() === label && el.getBoundingClientRect().width > 0) as HTMLElement | undefined; button?.scrollIntoView({ block: "center" }); button?.click(); return Boolean(button); }, text, root), `단추 없음: ${text}`);
    const runStatus = (page: Page) => page.$eval("[data-agent-run-card]", (el) => el.getAttribute("data-status")).catch(() => null);
    const waitStatus = (page: Page, want: string) => until(`작업 상태 '${want}'`, async () => (await runStatus(page)) === want, 90_000);
    const live = () => [...runner.inner.runs.values()].at(-1)!;
    /** 대화 안 서버 화면에서 이름으로 찾아 손가락으로 누른다 — 창 밖에 있으면 한 손가락으로 밀어 창 안으로 가져온 뒤 누른다(밀어도 · 확대해도 같은 자리여야 한다) */
    const tapInScreen = async (page: Page, find: (label: string, kind: string, type?: string) => boolean) => {
      for (let i = 0; i < 14; i++) {
        const { elements } = await live().driver.read();
        const target = elements.find((el) => find(el.label, el.kind, el.inputType));
        const box = await page.$eval("[data-agent-run-card] [data-live] img", (el) => { const image = el.getBoundingClientRect(), room = el.closest("[data-live-room]")!.getBoundingClientRect(); return { x: image.left, y: image.top, w: image.width, h: image.height, room: { x: room.left, y: room.top, w: room.width, h: room.height } }; });
        const size = live().driver.size, room = box.room;
        const drag = async (dx: number, dy: number) => { const sx = room.x + room.w / 2, sy = room.y + room.h / 2; await page.touchscreen.touchStart(sx, sy); for (let step = 1; step <= 6; step++) await page.touchscreen.touchMove(sx + dx * step / 6, sy + dy * step / 6); await page.touchscreen.touchEnd(); await sleep(350); };
        if (!target) { await drag(0, -room.h * 0.5); continue; }
        const px = box.x + (target.rect.x + target.rect.w / 2) / size.width * box.w, py = box.y + (target.rect.y + target.rect.h / 2) / size.height * box.h;
        const inside = px > room.x + 12 && px < room.x + room.w - 12 && py > room.y + 12 && py < room.y + room.h - 12;
        if (inside) { await page.touchscreen.tap(px, py); await sleep(350); return; }
        await drag(Math.max(-room.w * 0.6, Math.min(room.w * 0.6, room.x + room.w / 2 - px)), Math.max(-room.h * 0.6, Math.min(room.h * 0.6, room.y + room.h / 2 - py)));
      }
      throw new Error("서버 화면에서 찾지 못했어요");
    };
    const cardShape = (page: Page) => page.$eval("[data-agent-run-card]", (el) => { const box = el.getBoundingClientRect(), composer = document.querySelector("[data-talk-composer]")!.getBoundingClientRect(); return { layout: el.getAttribute("data-layout"), open: el.hasAttribute("data-open"), ratio: box.height / innerHeight, width: box.width, top: box.top, bottom: box.bottom, composerTop: composer.top, dialogs: document.querySelectorAll("dialog[open]").length + el.querySelectorAll("dialog").length, inThread: Boolean(el.closest("[data-talk-thread]")) }; });

    // ── 운영자 계정 · 375px — 처음부터 끝까지 ──
    const page = await open("syn-1", "/plan/talk?new=1");
    await until("빈 화면", () => page.$("[data-talk=empty] h1"));
    assert.equal(await page.$eval("[data-talk=empty] h1", (el) => el.textContent), "어떤 사업을 하고 싶으세요? 대충 말해도 돼요.");
    assert.equal((await page.$$("[data-talk-starters] button")).length, 4, "예시 칩 네 개");
    await check(page, "01-empty");

    // 사업을 한 문장으로 — 답을 기다리는 동안에도 입력창이 열려 있고, 보낸 말은 줄을 선다
    await say(page, FIRST);
    await until("답이 흘러나오기 시작", () => page.$("[data-talk-message=assistant]"));
    await say(page, "근데 사업자등록은 언제 해요?");
    await until("줄 선 말", () => page.$("[data-queued]"), 5000);
    await check(page, "02-first-streaming-queued");
    await settled(page, 2);
    const planUrl = page.url();
    assert.match(planUrl, /\/plan\/talk\?planId=plan_/, "사업이 생기면 주소에 사업 번호가 붙는다(대화방을 떠나지 않고)");
    const [firstAnswer, aside] = await turns(page);
    assert.ok(/\?/.test(firstAnswer) && /정해 둘게요/.test(firstAnswer), `첫 답: 알아들은 것 + 질문 하나 — ${firstAnswer}`);
    assert.ok(aside.includes("다시 돌아와서"), `딴 질문에 답하고 돌아온다 — ${aside}`);
    const asked = await choices(page);
    assert.ok(asked.length >= 3 && asked.at(-1) === "잘 모르겠어요", `질문 아래 보기 칩 — ${asked.join(" / ")}`);
    assert.equal(await page.$$eval("[data-talk-card]", (els) => els.length), 0, "질문은 카드가 아니다(막는 카드 없음)");
    await check(page, "03-question-chips-after-side-question");

    // 칩으로 답 → 다음 질문 → 모르겠어요
    await clickText(page, asked[1], "[data-talk-choices]");
    await settled(page, 3);
    assert.ok((await turns(page))[2].includes("적어 둘게요"), "칩으로 답하면 그 말이 보내지고 저장된다");
    await check(page, "04-answered-by-chip");
    await clickText(page, "잘 모르겠어요", "[data-talk-choices]");
    await settled(page, 4);
    assert.ok(/정해 둘게요/.test((await turns(page))[3]));

    // 사업자등록 해줄수있어? → 값 요약 카드 + [시작하기]
    await say(page, "사업자등록 해줄수있어?");
    await until("작업 카드", () => page.$("[data-talk-card=task] [data-talk-start]"));
    await settled(page, 5);
    const rows = await page.$$eval("[data-talk-card=task] dl > div", (els) => els.map((el) => ({ name: el.querySelector("dt")?.textContent ?? "", value: el.querySelector("dd")?.textContent ?? "" })));
    assert.deepEqual(rows.map((row) => row.name), ["상호", "업종", "개업일"], "값 요약 세 줄");
    assert.ok(rows[2].value.includes("짐작"), "짐작한 값에 표시");
    assert.equal(runner.inner.runs.size, 0, "카드를 보여 준 것만으로는 아무 작업도 시작되지 않는다");
    await check(page, "05-task-card");

    // [시작하기] → 팝업이 아니라 대화 안에서 브라우저 카드가 펼쳐진다
    await clickText(page, "시작하기", "[data-talk-card=task]");
    await waitStatus(page, "needs_human"); await sleep(1500);
    const shape = await cardShape(page);
    assert.equal(shape.layout, "inline"); assert.ok(shape.open && shape.inThread, "카드가 대화 흐름 안에서 펼쳐진다");
    assert.equal(shape.dialogs, 0, "팝업(dialog)은 없다");
    assert.ok(shape.width > W - 60, `폭은 대화 폭 가득(${shape.width}px)`);
    assert.ok(shape.ratio > 0.5 && shape.ratio < 0.72, `카드 높이는 화면의 절반 남짓(${Math.round(shape.ratio * 100)}%) — 큰 휴대폰에서는 64%쯤`);
    assert.ok(shape.bottom <= shape.composerTop + 1 && shape.top > 40, "대화 위쪽이 조금 보이고, 카드는 입력창 위에서 끝난다");
    assert.equal(page.url(), planUrl, "주소는 그대로(대화방을 떠나지 않는다)");
    const guide = await page.$eval("[data-agent-run-card] [data-agent-run-guide]", (el) => ({ title: el.querySelector("p")?.textContent ?? "", steps: [...el.querySelectorAll("ol li")].map((li) => li.textContent ?? "") }));
    assert.equal(guide.title, "홈택스에 직접 로그인해 주세요"); assert.equal(guide.steps.length, 4, "번호 붙은 안내가 카드 맨 위에");
    assert.deepEqual(await page.$$eval("[data-agent-run-card] footer button", (els) => els.map((el) => el.textContent?.trim())), ["다 했어요"]);
    await check(page, "06-inline-browser-login");

    // 카드가 펼쳐져 있어도 대화는 된다
    await say(page, "이거 얼마나 걸려요?");
    await settled(page, 6);
    assert.equal(await runStatus(page), "needs_human", "대화를 해도 작업은 그대로");
    await page.$eval("[data-agent-run-card]", (el) => el.scrollIntoView({ block: "end" })); await sleep(400);

    // 카드 안에서 터치 · 글자 입력으로 로그인(입력칸을 누르면 휴대폰 키보드 자리에 초점)
    await tapInScreen(page, (label) => label === "아이디");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "화면에 입력");
    await page.keyboard.type("sonnim01", { delay: 30 });
    await tapInScreen(page, (_label, _kind, type) => type === "password");
    await page.keyboard.type("talk-shot-pw", { delay: 30 });
    await sleep(500);
    await check(page, "07-inline-browser-typed");
    await tapInScreen(page, (label, kind) => kind === "button" && label === "로그인");
    await sleep(700);
    assert.equal(runner.inner.fake!.logins.count, 1, "대화 안 카드에서 누르고 친 것이 작업 서버에 닿아 로그인됐다(밀어 옮긴 뒤에도 누른 자리가 맞다)");
    await clickText(page, "다 했어요", "[data-agent-run-card]");
    await waitStatus(page, "running"); await sleep(1200);
    const running = await cardShape(page);
    assert.ok(!running.open && running.ratio < 0.25, `진행 중에는 작게 접힌다(${Math.round(running.ratio * 100)}%)`);
    assert.ok(await page.$("[data-agent-run-card] [data-agent-run-open]") && !(await page.$("[data-agent-run-card] img")), "접힌 카드: 상태 한 줄 + [화면 보기](서버 화면 그림은 없다)");
    await check(page, "08-running-collapsed");

    // 제출 차례 — 다시 펼쳐지고 대화가 그 카드로 스크롤된다
    await page.$eval("[data-talk-thread]", (el) => { el.scrollTop = 0; });
    await waitStatus(page, "needs_human"); await sleep(1500);
    const again = await cardShape(page);
    assert.ok(again.open && again.bottom <= again.composerTop + 1 && again.bottom > H * 0.5, "사람 차례가 되면 다시 펼쳐지고 그 카드가 보이게 스크롤된다");
    assert.equal(await page.$eval("[data-agent-run-card] [data-agent-run-guide] p", (el) => el.textContent), "내용을 확인하고 직접 제출해 주세요");
    await check(page, "09-inline-browser-submit");
    // [크게 보기]는 선택 — 화면 전체로 키웠다가 돌아온다(dialog 아님)
    await page.$eval("[data-agent-run-big]", (el) => (el as HTMLElement).click()); await sleep(400);
    assert.ok(await page.$eval("[data-agent-run-card]", (el) => { const box = el.getBoundingClientRect(); return el.hasAttribute("data-big") && box.width >= innerWidth - 1 && box.height >= innerHeight - 1 && !document.querySelector("dialog[open]"); }), "크게 보기는 같은 카드를 화면 전체로");
    await check(page, "09b-big-view");
    await tapInScreen(page, (label, kind) => kind === "button" && label === "제출");
    await sleep(700);
    assert.equal(runner.inner.fake!.submissions.length, 1, "손님이 카드 안에서 제출을 눌렀다");
    await page.$eval("[data-agent-run-big]", (el) => (el as HTMLElement).click()); await sleep(300);
    await clickText(page, "다 했어요", "[data-agent-run-card]");
    await waitStatus(page, "done"); await sleep(800);
    assert.ok((await page.$eval("[data-agent-run-card]", (el) => el.textContent ?? "")).includes(runner.inner.fake!.submissions[0].receipt), "접수 번호가 완료 카드에 남는다");
    await page.$eval("[data-agent-run-card]", (el) => el.scrollIntoView({ block: "end" })); await sleep(300);
    await check(page, "10-done-card");

    // 새로 열어도 이어진다 — 지난 대화 + "여기까지 했어요 / 다음은 ○○" + 단추 하나
    await page.goto(`${APP}/plan/talk`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("지난 대화", () => page.$("[data-talk-message=user]"));
    assert.equal(page.url(), planUrl, "사업 번호 없이 들어와도 이야기하던 사업으로 이어진다");
    assert.ok((await turns(page)).length >= 6, "지난 대화가 그대로");
    const kept = await page.$eval("[data-talk-card=task][data-outcome=done]", (el) => ({ text: (el as HTMLElement).innerText, buttons: el.querySelectorAll("button").length }));
    assert.ok(kept.text.includes(runner.inner.fake!.submissions[0].receipt) && kept.text.includes("완료") && kept.buttons === 0, `끝난 작업은 완료 카드로 남는다(접수 번호 포함, 다시 시작 단추 없음) — ${kept.text}`);
    const resume = await until("이어 하기 줄", () => page.$eval("[data-talk-resume]", (el) => ({ text: (el as HTMLElement).innerText, buttons: el.querySelectorAll("button").length })));
    assert.ok(resume.text.includes("여기까지 했어요") && resume.text.includes("다음은") && resume.buttons === 1, `여기까지 / 다음 + 단추 하나 — ${resume.text}`);
    await check(page, "11-return");

    // 계획서 — 확인 카드([만들기]를 누르기 전에는 아무것도 시작하지 않는다)
    await say(page, "사업계획서 만들어 줘");
    await until("확인 카드", () => page.$("[data-talk-card=confirm-plan]"));
    assert.equal(await page.$eval("[data-talk-card=confirm-plan]", (el) => (el as HTMLElement).innerText.includes("사업계획서를 지금 만들까요?")), true);
    assert.deepEqual(await page.$$eval("[data-talk-card=confirm-plan] button", (els) => els.map((el) => el.textContent?.trim())), ["만들기"]);
    await sleep(600);
    await check(page, "12-confirm-plan");
    // [만들기] — 미리보기에서는 사업 방향 정리(가짜 AI)까지 돌고, 작성 시작은 서버 작업이 없어 정직하게 '시작하지 못했어요'
    await clickText(page, "만들기", "[data-talk-card=confirm-plan]");
    await until("사업 방향 정리 중", () => page.$("[data-talk-card=confirm-plan][data-step=direction]"), 20_000);
    await say(page, "기다리는 동안 하나만 더 물어볼게요");
    await check(page, "13-plan-working-input-open");
    await until("만들기 결과", () => page.$("[data-talk-card=confirm-plan]:is([data-step=failed], [data-step=started], [data-step=pay])"), 180_000);
    await sleep(500);
    await check(page, "14-plan-after-make");

    // 결과물 시트 — 대화 위로 올라오고 입력창은 남는다
    await say(page, "할 일 목록 보여 줘");
    const result = await until("결과물 카드", () => page.$("[data-talk-card=result] button"));
    await sleep(800);
    await result.evaluate((el) => (el as HTMLElement).click());
    await until("시트", () => page.$("[data-talk-sheet] iframe")); await sleep(3500);
    assert.equal(page.url(), planUrl, "시트를 열어도 주소는 그대로(대화방을 떠나지 않는다)");
    await check(page, "15-sheet");
    await say(page, "시트를 보면서도 말할 수 있어요");
    await clickText(page, "닫기", "[data-talk-sheet]"); await sleep(300);
    assert.equal(await page.$("[data-talk-sheet]"), null);
    await page.browserContext().close();

    // ── 작은 휴대폰(340px) — 서버 화면이 카드보다 넓다: [확대](1배)로 바꾸고, 밀어 옮긴 뒤 눌러도 좌표가 맞는다 ──
    {
      const small = await open("syn-1", "/plan/talk?new=1", { width: 340, height: 700 });
      await until("빈 화면", () => small.$("[data-talk=empty] h1"));
      await say(small, "동네 반찬가게를 하고 싶어요"); await settled(small, 1);
      await say(small, "사업자등록 해 줘");
      await until("작업 카드", () => small.$("[data-talk-card=task] [data-talk-start]"));
      await clickText(small, "시작하기", "[data-talk-card=task]");
      await waitStatus(small, "needs_human"); await sleep(1500);
      const zoom = await until("[확대] 토글", () => small.$("[data-agent-run-zoom]"), 10_000);
      const before = await small.$eval("[data-agent-run-card] [data-live] img", (el) => el.getBoundingClientRect().width);
      await check(small, "20-small-phone-fit", 340);
      await zoom.evaluate((el) => (el as HTMLElement).click()); await sleep(300);
      const after = await small.$eval("[data-agent-run-card] [data-live] img", (el) => el.getBoundingClientRect().width);
      assert.equal(Math.round(after), live().driver.size.width, "1배: 서버 화면의 점 하나가 화면의 점 하나");
      assert.ok(after > before + 20, `확대하면 그림이 커진다(${Math.round(before)} → ${Math.round(after)}px)`);
      assert.equal(await small.$eval("[data-agent-run-zoom]", (el) => el.textContent?.trim()), "폭 맞춤");
      const logins = runner.inner.fake!.logins.count;
      await tapInScreen(small, (label) => label === "아이디"); await small.keyboard.type("sonnim02", { delay: 30 });
      await tapInScreen(small, (_label, _kind, type) => type === "password"); await small.keyboard.type("zoom-pw", { delay: 30 });
      await check(small, "21-small-phone-zoomed", 340);
      await tapInScreen(small, (label, kind) => kind === "button" && label === "로그인"); await sleep(700);
      assert.equal(runner.inner.fake!.logins.count, logins + 1, "확대하고 밀어 옮긴 상태에서도 누른 좌표가 정확하다(로그인 성공)");
      await small.$eval("[data-agent-run-zoom]", (el) => (el as HTMLElement).click()); await sleep(200);
      assert.equal(await small.$eval("[data-agent-run-zoom]", (el) => el.textContent?.trim()), "확대");
      // 이 작업을 멈춘다 — 같은 계정의 작업이 돌고 있으면 다음 [시작하기]는 그 작업에 다시 붙는다(한 계정에 작업 하나)
      await fetch(`http://127.0.0.1:${INNER_PORT}/runs/${[...runner.inner.runs.keys()].at(-1)}/stop`, { method: "POST" });
      await waitStatus(small, "stopped");
      await small.browserContext().close();
    }

    // ── 운영자가 아닌 계정 · 로그인 전 — 화면이 열리지 않는다 ──
    {
      const other = await open("syn-2", "/plan/talk");
      assert.ok(!(await other.$("[data-talk-composer]")) && (await other.evaluate(() => document.body.innerText)).length > 0, "운영자가 아닌 계정에는 없는 화면");
      assert.equal((await fetch(`${APP}/api/talk`, { method: "POST", headers: { "content-type": "application/json", origin: APP }, body: JSON.stringify({ message: "안녕", history: [] }) })).status, 401, "로그인하지 않고 부르면 401");
      await check(other, "30-not-operator").catch(async () => { if (SHOTS) await other.screenshot({ path: `${SHOTS}/30-not-operator.png` }); });
      await other.browserContext().close();
    }

    // ── PC(1440px) · 다크 테마 ──
    {
      const wide = await open("syn-1", "/plan/talk?new=1", { width: 1440, height: 900 });
      await until("빈 화면", () => wide.$("[data-talk=empty] h1"));
      await check(wide, "40-pc-empty", 1440);
      await say(wide, FIRST); await settled(wide, 1);
      await say(wide, "사업자등록 해 줘");
      await until("작업 카드", () => wide.$("[data-talk-card=task] [data-talk-start]"));
      await check(wide, "41-pc-task-card", 1440);
      await clickText(wide, "시작하기", "[data-talk-card=task]");
      await waitStatus(wide, "needs_human"); await sleep(1500);
      assert.equal((await cardShape(wide)).dialogs, 0, "PC 에서도 팝업 없이 대화 안에서");
      const fill = await wide.$eval("[data-agent-run-card] [data-live] img", (el) => { const image = el.getBoundingClientRect(), room = el.closest("[data-live-room]")!.getBoundingClientRect(); return { image: Math.round(image.width), room: Math.round(room.width), natural: (el as HTMLImageElement).naturalWidth }; });
      assert.ok(fill.image >= fill.room - 4 && live().driver.size.width === 480, `PC: 서버 화면이 창 폭을 채운다 — ${JSON.stringify(fill)} · 서버 ${JSON.stringify(live().driver.size)}`);
      await check(wide, "42-pc-inline-browser", 1440);
      await wide.browserContext().close();
      const dark = await open("syn-1", "/plan/talk?new=1", { width: W, height: H }, true);
      await until("빈 화면", () => dark.$("[data-talk=empty] h1"));
      await dark.evaluate(() => { document.documentElement.setAttribute("data-app-theme", "dark"); document.querySelectorAll("[data-workspace-theme]").forEach((el) => el.setAttribute("data-workspace-theme", "dark")); });
      await sleep(400);
      await check(dark, "50-dark-empty");
      await say(dark, FIRST); await settled(dark, 1);
      await say(dark, "사업자등록 해 줘");
      await until("작업 카드", () => dark.$("[data-talk-card=task] [data-talk-start]")); await settled(dark, 2);
      await check(dark, "51-dark-thread");
      await dark.browserContext().close();
    }
    console.log("talk shots: 처음부터 끝까지 눌렀어요");
  } finally {
    await browser.close().catch(() => undefined);
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
