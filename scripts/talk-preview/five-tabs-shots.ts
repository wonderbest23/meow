import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 아래 탭 줄 5칸 · 사람 · 보관함 캡처(참고 앱 실측 대조용 · 크롬 필요 · PR 검사에는 넣지 않는다 — 같은 값은 ui-rules ⑫ · ⑬ 이 PR 마다 잰다).
 * 이미 떠 있는 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)를 412px 로 눌러 저장소 밖 폴더에 저장한다. 파일 이름 앞 숫자 = 참고 앱 실측 문서의 절 번호.
 *   bash scripts/preview/build.sh && bash scripts/preview/start.sh 60331 &
 *   APP=http://127.0.0.1:60331 SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/five-tabs-shots.ts
 * 실제 AI · 유료 서비스 · 운영 서버를 부르지 않는다(초안은 입력창에 넣기만 하고 보내지 않는다). 375px 에서도 넘침을 본다.
 */
const APP = process.env.APP || "http://127.0.0.1:60331";
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  if (!SHOTS) throw new Error("SHOTS=<저장소 밖 폴더> 가 필요해요");
  mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const problems: string[] = [];
  try {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
    const size = (width: number) => page.setViewport({ width, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 });
    await size(412);
    const overflow = async (name: string) => {
      for (const width of [375, 412]) {
        await size(width); await sleep(250);
        const [wide, view] = await page.evaluate(() => [document.scrollingElement!.scrollWidth, window.innerWidth]);
        if (wide > view + 1) problems.push(`넘침 ${name} ${width}px: ${wide}px`);
      }
    };
    const shot = async (name: string) => { await overflow(name); await sleep(300); await page.screenshot({ path: `${SHOTS}/${name}.png` }); console.log(`찍음 ${name}`); };
    const go = async (path: string, ready: string) => { await page.goto(`${APP}${path}`, { waitUntil: "networkidle2", timeout: 120_000 }); await page.waitForSelector(ready, { timeout: 30_000 }); };
    const draft = () => page.evaluate(() => document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea")?.value ?? "");

    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk")}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await page.waitForSelector("[data-talk-tabs]", { timeout: 30_000 });
    await shot("2-1-탭줄5칸-대화");
    await go("/plan/explore", "[data-explore-task]"); await shot("2-1-탭줄5칸-둘러보기");

    await go("/plan/people", "[data-people]"); await shot("2-5-사람-빈상태");
    for (const [name, group] of [["김민지", "staff"], ["한빛상회", "partner"]] as const) {
      await page.click("[data-people-add]"); await page.waitForSelector("[data-people-form] input[name=name]");
      await page.focus("[data-people-form] input[name=name]"); await page.keyboard.type(name, { delay: 2 });
      await page.click(`[data-people-pick=${group}]`);
      if (name === "김민지") await shot("2-5-사람-추가시트");
      await page.click("[data-people-form] button[type=submit]"); await sleep(300);
    }
    await shot("2-5-사람-두명");
    await page.click("[data-people-group=partner] [data-people-fold]"); await shot("2-5-사람-거래처접음");
    await page.click("[data-people-empty] a"); await page.waitForSelector("[data-talk-composer] textarea"); await sleep(600);
    if ((await draft()) !== "직원 업무를 이어받고 싶어") problems.push(`직원 연결 초안이 다름: ${await draft()}`);
    await shot("2-5-직원연결-대화초안");

    await go("/plan/files", "[data-files]"); await page.waitForFunction(() => !document.querySelector("[data-files][aria-busy]"), { timeout: 20_000 });
    await shot("2-6-보관함-파일");
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[data-files-segment] button")][1]?.click()); await shot("2-6-보관함-미디어");
    await page.click("[data-files-plus]"); await page.waitForSelector("[data-files-sheet]"); await shot("2-6-만들기시트");
    await page.click("[data-files-kind=documents]"); await page.waitForSelector("[data-talk-composer] textarea"); await sleep(600);
    if ((await draft()) !== "필요한 서류 챙겨 줘") problems.push(`서류 초안이 다름: ${await draft()}`);
    await shot("2-6-만들기-서류-대화초안");

    await go("/plan/files", "[data-files]");
    await page.click("[data-talk-menu-button]"); await page.waitForSelector("[data-talk-drawer]"); await shot("2-3-서랍-결제내역");
    await page.keyboard.press("Escape"); await sleep(200);
    await go("/plan/my", "[data-my-autonomy]"); await shot("2-7-나");
  } finally { await browser.close(); }
  if (problems.length) { console.log(`문제 ${problems.length}개:\n  ${problems.join("\n  ")}`); process.exitCode = 1; }
  else console.log("넘침 없음(375 · 412) · 초안 둘 맞음");
}
main().catch((error) => { console.error(error); process.exit(1); });
