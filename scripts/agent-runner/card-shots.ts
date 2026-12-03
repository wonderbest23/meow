import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import puppeteer, { type Page } from "puppeteer-core";
import { CHROME_PATH } from "./local-chrome-driver";
import { startRunner } from "./server";

/*
 * 카드 확인(크롬 + 개발 서버 필요 · PR 검사에는 넣지 않는다) — 375px 휴대폰 화면에서 카드를 진짜로 눌러 전체 흐름을 돈다.
 *   먼저: bash scripts/preview/dev.sh 60313   (다른 터미널, .env.local 없는 작업 폴더에서)
 *   SHOTS=<저장소 밖 폴더> node --import tsx scripts/agent-runner/card-shots.ts [http://127.0.0.1:60313]
 * 손님 역할: 카드 안 화면을 손가락으로 누르고(터치), 휴대폰 키보드 자리(보이지 않는 입력칸)에 글자를 친다.
 * 상태마다 캡처하고, 옆으로 넘침이 없는지 · 버튼이 카드 밖으로 나가지 않는지 본다.
 */
const APP = (process.argv[2] || "http://127.0.0.1:60313").replace(/\/$/, "");
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const W = 375;

async function main() {
  const runner = await startRunner({ stepDelayMs: 500 });
  const phoneBrowser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true });
  try {
    const phone = await phoneBrowser.newPage();
    await phone.setViewport({ width: W, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await phone.goto(`${APP}/dev/agent-run`, { waitUntil: "networkidle2", timeout: 120_000 });
    const status = () => phone.$eval("[data-agent-run-card]", (el) => el.getAttribute("data-status")).catch(() => null);
    const waitStatus = async (want: string, ms = 60_000) => { const end = Date.now() + ms; while ((await status()) !== want) { if (Date.now() > end) throw new Error(`카드가 '${want}' 상태가 되지 않았어요(지금 ${await status()})`); await sleep(150); } };
    // 시제품 화면은 팝업을 열어 둔 채로 본다 — 지금 할 일 안내(제목 · 단계 · 지금 하는 일)는 팝업 안에 있다
    const line = () => phone.$eval("[data-agent-run-card] [data-agent-run-guide]", (el) => el.textContent ?? "");
    const check = async (name: string) => {
      const problems = await phone.evaluate((width) => {
        const out: string[] = [];
        if (document.scrollingElement!.scrollWidth > width + 1) out.push(`옆으로 넘침 ${document.scrollingElement!.scrollWidth}px`);
        const card = document.querySelector("[data-agent-run-card]");
        if (card) {
          const box = card.getBoundingClientRect();
          if (box.right > width + 0.5 || box.left < -0.5) out.push("카드가 화면 밖으로");
          const kids = [...card.children].filter((el) => el.tagName !== "DIALOG").map((el) => el.getBoundingClientRect()).filter((rect) => rect.height > 0);
          kids.forEach((rect, index) => { if (rect.right > box.right + 0.5) out.push("카드 안 요소가 카드 밖으로"); if (index && rect.top < kids[index - 1].bottom - 0.5) out.push("카드 안 요소가 겹침"); });
        }
        return out;
      }, W);
      assert.deepEqual(problems, [], `${name}: ${problems.join(" · ")}`);
      if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await phone.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); console.log(`  캡처: ${SHOTS}/${name}.png`); }
    };
    const clickButton = async (text: string) => { const done = await phone.evaluate((label) => { const button = [...document.querySelectorAll("button")].find((el) => el.textContent?.trim() === label); button?.click(); return Boolean(button); }, text); assert.ok(done, `버튼 없음: ${text}`); };
    /** 카드 안 서버 화면에서 이름으로 찾아 손가락으로 누른다 */
    const live = () => [...runner.runs.values()].at(-1)!;
    const tapInScreen = async (page: Page, find: (label: string, kind: string, type?: string) => boolean) => {
      for (let i = 0; i < 10; i++) {
        const { elements } = await live().driver.read();
        const target = elements.find((el) => find(el.label, el.kind, el.inputType));
        // 화면을 가운데로 옮긴 뒤(부드러운 스크롤이 끝난 뒤) 자리를 잰다
        await page.$eval("[data-agent-run-card] [data-live]", (el) => el.scrollIntoView({ block: "center", behavior: "instant" })); await sleep(250);
        const box = await page.$eval("[data-agent-run-card] [data-live]", (el) => { const rect = el.getBoundingClientRect(); return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }; });
        const size = live().driver.size;
        if (target) { await page.touchscreen.tap(box.x + (target.rect.x + target.rect.w / 2) / size.width * box.w, box.y + (target.rect.y + target.rect.h / 2) / size.height * box.h); await sleep(350); return; }
        // 안 보이면 손가락으로 밀어 올린다
        await page.touchscreen.touchStart(box.x + box.w / 2, box.y + box.h * 0.7); await page.touchscreen.touchMove(box.x + box.w / 2, box.y + box.h * 0.3); await page.touchscreen.touchEnd(); await sleep(400);
      }
      throw new Error("서버 화면에서 찾지 못했어요");
    };

    await check("card-0-start");
    await clickButton("가짜 신청 사이트");
    // 사람 필요: 로그인
    await waitStatus("needs_human");
    await sleep(900);
    assert.match(await line(), /로그인/);
    await check("card-2-needs-human-login");
    await tapInScreen(phone, (label) => label === "아이디");
    assert.equal(await phone.evaluate(() => document.activeElement?.getAttribute("aria-label")), "화면에 입력", "입력칸을 누르면 키보드 자리에 초점");
    await phone.keyboard.type("sonnim01", { delay: 30 });
    await tapInScreen(phone, (_label, _kind, type) => type === "password");
    assert.equal(await phone.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type), "password", "비밀번호 칸은 가려지는 입력으로");
    await phone.keyboard.type("card-shot-pw", { delay: 30 });
    await sleep(500);
    assert.equal(await phone.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value.replace("​", "")), "", "친 글자는 화면에 남지 않는다");
    await tapInScreen(phone, (label, kind) => kind === "button" && label === "로그인");
    await sleep(700);
    assert.equal(runner.fake!.logins.count, 1, "카드에서 누르고 친 것으로 로그인됐다");
    await phone.evaluate(() => (document.querySelector("[data-agent-run-card] input[type=checkbox]") as HTMLInputElement).click());
    await clickButton("다 했어요");
    // 진행 중: 칸을 채우는 동안
    await waitStatus("running");
    await sleep(1800);
    assert.match(await line(), /칸을/);
    await check("card-1-running");
    // 화면을 껐다 켠다 — 같은 작업에 다시 붙는다
    await phone.reload({ waitUntil: "networkidle2" });
    await sleep(800);
    assert.ok(["running", "needs_human"].includes((await status()) ?? ""), "다시 열면 같은 작업이 보인다");
    // 사람 필요: 제출
    await waitStatus("needs_human");
    await sleep(900);
    assert.match(await line(), /제출/);
    assert.equal(await phone.$("[data-agent-run-card] input[type=checkbox]"), null, "제출 앞에서는 저장을 묻지 않는다");
    await check("card-3-needs-human-submit");
    await tapInScreen(phone, (label, kind) => kind === "button" && label === "제출");
    await sleep(700);
    assert.equal(runner.fake!.submissions.length, 1, "손님이 카드에서 제출을 눌렀다");
    await clickButton("다 했어요");
    await waitStatus("done");
    await sleep(400);
    assert.ok((await phone.$eval("[data-agent-run-card]", (el) => el.textContent ?? "")).includes(runner.fake!.submissions[0].receipt), "접수 번호가 카드에 보인다");
    await check("card-4-done");
    console.log("카드 확인 통과: 375px 에서 시작 → 로그인 넘겨받기 → 진행 중 → 제출 넘겨받기 → 끝");
  } finally {
    await phoneBrowser.close().catch(() => {});
    await runner.close();
  }
}
main().then(() => process.exit(0)).catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
