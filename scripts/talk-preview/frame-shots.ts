import { mkdirSync } from "node:fs";
import puppeteer, { type HTTPRequest, type Page } from "puppeteer-core";
import { CHROME_PATH } from "../agent-runner/local-chrome-driver";

/*
 * 자율 채팅 틀 · 대화 부품 캡처(참고 앱 실측 대조용 · 크롬 필요 · PR 검사에는 넣지 않는다) — 이미 떠 있는 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)를 412px 휴대폰 폭으로 눌러
 * 장면마다 저장소 밖 폴더에 저장한다. 파일 이름 앞의 숫자는 참고 앱 실측 문서의 절 번호(2-1 틀 · 3-2 타자 중 · 3-7 길게 누르기 …).
 *   bash scripts/preview/build.sh && bash scripts/preview/start.sh 60331 &
 *   APP=http://127.0.0.1:60331 SHOTS=<저장소 밖 폴더> node --import tsx scripts/talk-preview/frame-shots.ts
 * 실제 AI · 유료 서비스 · 운영 서버를 부르지 않는다. 생각 중 장면은 /api/talk 요청을 브라우저에서 몇 초 붙잡아 만든다(서버는 그대로).
 */
const APP = process.env.APP || "http://127.0.0.1:60331";
const SHOTS = process.env.SHOTS;
const W = 412, H = 915;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async <T,>(what: string, probe: () => Promise<T | null | false | undefined>, ms = 30_000): Promise<T> => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다렸지만 안 됨: ${what}`); await sleep(250); } };

async function main() {
  if (!SHOTS) throw new Error("SHOTS=<저장소 밖 폴더> 가 필요해요");
  mkdirSync(SHOTS, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true, args: ["--lang=ko-KR"] });
  const notes: string[] = [];
  try {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setUserAgent("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36");
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 });
    const shot = async (name: string, target: Page = page) => { await sleep(350); await target.screenshot({ path: `${SHOTS}/${name}.png` }); notes.push(name); console.log(`찍음 ${name}`); };
    const overflow = async (name: string) => { const [wide, view] = await page.evaluate(() => [document.scrollingElement!.scrollWidth, window.innerWidth]); if (wide > view + 1) console.log(`넘침! ${name} ${wide}px > ${view}px`); };
    // 커서를 글 끝에 두고 친다(칸 가운데를 누르면 커서가 글 중간으로 간다)
    const say = async (text: string) => { await page.evaluate(() => { const box = document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea")!; box.focus(); box.setSelectionRange(box.value.length, box.value.length); }); await page.keyboard.type(text, { delay: 2 }); };
    const clear = () => page.evaluate(() => { const box = document.querySelector<HTMLTextAreaElement>("[data-talk-composer] textarea")!; const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!; set.call(box, ""); box.dispatchEvent(new Event("input", { bubbles: true })); });
    const sendNow = () => page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-talk-composer] button[type=submit]")!.click());
    const users = () => page.evaluate(() => document.querySelectorAll("[data-talk-message=user]").length);
    const settle = () => until("답이 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-thinking][data-state=live]")) && (await page.evaluate(() => !document.querySelector("[data-talk-receipt]")?.textContent?.includes("전송됨"))), 30_000).catch(() => undefined);

    // 2-1 · 3-12 첫 대화 — 빈 화면 대신 인사 · 할 수 있는 일 · 자율 단계 선택지
    await page.goto(`${APP}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120_000 });
    await until("첫 대화", () => page.$("[data-talk-choice] button"));
    await overflow("첫 대화"); await shot("2-1-틀-3-12-첫대화");
    // 3-10 입력창 — 한 줄 · 여러 줄
    await say("동네 아파트 상가에서 반찬가게를 열고 싶어요");
    await shot("3-10-입력창-글있음");
    await page.keyboard.down("Shift"); await page.keyboard.press("Enter"); await page.keyboard.up("Shift");
    await say("혼자 하고, 하루 매출 50만 원이 목표예요. 포장 위주로 팔 거예요.");
    await shot("3-10-입력창-여러줄");
    await clear();
    // 3-11 첨부(+)
    await page.click("[data-talk-composer] button[aria-label='첨부']"); await shot("3-11-첨부");
    await page.keyboard.press("Escape"); await sleep(200);
    // 2-3 서랍
    await page.click("[data-talk-menu-button]"); await until("서랍", () => page.$("[data-talk-drawer]")); await shot("2-3-서랍");
    await page.keyboard.press("Escape"); await sleep(300);
    // 4-2 · 3-12 선택지 고르기(내 설정과 같은 곳에 저장)
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>("[data-talk-choice] button")][1]?.click());
    await until("고른 단계가 말풍선으로", async () => (await users()) === 1);
    await shot("3-12-선택지-고른뒤");

    // 3-2 · 3-1 생각 중 — /api/talk 요청을 몇 초 붙잡아 타자 중 말풍선 · 머리줄 상태 한 줄을 본다
    await page.setRequestInterception(true);
    let hold = true;
    const held: HTTPRequest[] = [];
    const onRequest = (request: HTTPRequest) => { if (hold && request.method() === "POST" && new URL(request.url()).pathname === "/api/talk") held.push(request); else void request.continue(); };
    page.on("request", onRequest);
    // 동의 기록이 없는 계정이면 대화 화면 대신 동의 단계(/account/ai-consent)가 먼저 뜬다(2026-12-06) — 체크하고 동의하면 대화 화면으로 돌아온다
    if (await page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 6000 }).catch(() => null)) {
      await shot("참고-AI동의단계");
      await page.evaluate(() => document.querySelector<HTMLInputElement>("[data-ai-consent-step] input[type=checkbox]")?.click());
      await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-ai-consent-step-agree]")?.click());
      await until("대화 화면으로 돌아옴", () => page.evaluate(() => location.pathname.startsWith("/plan/talk") && !!document.querySelector("[data-talk-composer] textarea")));
    }
    await say("동네 아파트 상가에서 반찬가게를 열고 싶어요"); await sendNow();
    await until("붙잡은 요청", async () => held.length > 0, 15_000);
    await until("생각하는 중 덩어리(답 글 앞)", () => page.$("[data-talk-thinking][data-state=live]"));
    await shot("3-2-타자중-3-1-상태한줄-3-5-전송됨");
    hold = false; for (const request of held.splice(0)) void request.continue();
    page.off("request", onRequest); await page.setRequestInterception(false);
    await settle();
    await shot("2-2-대화중-3-4-시간-3-5-읽음");
    // 몇 차례 더 — 위로 올려 '최신으로' 원
    for (const text of ["가게 이름은 아직 없어요", "예산은 3천만 원 정도예요"]) { await say(text); await sendNow(); await settle(); await sleep(400); }
    await shot("2-2-대화중-여러차례");
    await page.evaluate(() => { const node = document.querySelector("[data-talk-thread]")!; node.scrollTop = 0; node.dispatchEvent(new Event("scroll")); });
    await until("최신으로 원", () => page.$("[data-talk-latest]"), 5000).catch(() => notes.push("최신으로 원 없음(대화가 짧아 올릴 곳이 없음)"));
    await shot("3-12-최신으로");
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-talk-latest]")?.click()); await sleep(800);

    // 3-7 길게 누르기 — 손님 말 · AI 말
    const press = async (selector: string) => { const box = await page.evaluate((sel) => { const list = document.querySelectorAll(sel); const el = list[list.length - 1]; if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector); if (!box) throw new Error(`없음 ${selector}`); await sleep(300); await page.mouse.move(box.x, box.y); await page.mouse.down(); await sleep(650); await page.mouse.up(); await until("상자", () => page.$("[data-talk-menu]")); };
    await press("[data-talk-message=user]");
    await shot("3-7-길게누르기-손님말");
    // 3-8 되돌리기 확인
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-talk-menu-item=rewind]")?.click());
    await until("되돌리기 확인창", () => page.$("[data-talk-rewind-ask]"), 3000).then(() => shot("3-8-되돌리기확인")).catch(() => notes.push("마지막 손님 말 뒤에 대화가 없어 되돌리기 줄이 없음"));
    await page.evaluate(() => (document.querySelector<HTMLButtonElement>("[data-talk-rewind-no]") ?? document.querySelector<HTMLButtonElement>("[aria-label='닫기']"))?.click()); await sleep(300);
    if (!(await page.$("[data-talk-rewind-ask]")) && (await page.$("[data-talk-menu]"))) await page.keyboard.press("Escape");
    await sleep(300);
    // 앞 손님 말(뒤에 대화가 있는 말)로 되돌리기 상자
    await page.evaluate(() => { const list = document.querySelectorAll("[data-talk-message=user]"); list[list.length - 2]?.setAttribute("data-shot-target", ""); });
    await press("[data-shot-target]");
    await shot("3-7-길게누르기-되돌리기줄");
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-talk-menu-item=rewind]")?.click());
    if (await until("되돌리기 확인창", () => page.$("[data-talk-rewind-ask]"), 3000).catch(() => null)) { await shot("3-8-되돌리기확인"); await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-talk-rewind-no]")?.click()); }
    await sleep(300);
    await press("[data-talk-message=assistant] [data-talk-bubble]");
    await shot("3-7-길게누르기-AI말");
    await page.keyboard.press("Escape"); await sleep(300);

    // 3-9 보내기 실패 — 연결을 끊고 보낸다 → 띠 · '전송 안 됨' → 연결되면 저절로
    await page.setOfflineMode(true);
    await say("연결이 끊긴 채 보낸 말이에요"); await sendNow();
    await until("띠", () => page.$("[data-talk-band]"), 10_000);
    await shot("3-9-보내기실패");
    await page.setOfflineMode(false);
    await until("저절로 다시 보냄", async () => !(await page.$("[data-talk-band]")), 20_000);
    await settle();
    await shot("3-9-연결뒤-저절로보냄");
    await overflow("대화 중");

    // 375px 도 한 장(넘침 확인)
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await sleep(600);
    await overflow("375 대화 중"); await shot("참고-375-대화중");
    await page.setViewport({ width: W, height: H, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 }); await sleep(400);

    // 2-1 둘러보기 · 내 설정 — 같은 틀(머리줄 · 탭 줄)
    await page.goto(`${APP}/plan/explore`, { waitUntil: "networkidle2" }); await until("탭 줄", () => page.$("[data-talk-tabs]")); await overflow("둘러보기"); await shot("2-1-틀-둘러보기");
    await page.goto(`${APP}/plan/my`, { waitUntil: "networkidle2" }); await until("탭 줄", () => page.$("[data-talk-tabs]")); await overflow("내 설정"); await shot("2-1-틀-내설정");
    await context.close();
  } finally {
    await browser.close();
  }
  console.log(`\n${notes.length}장 · ${SHOTS}\n${notes.filter((note) => / /.test(note)).join("\n")}`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
