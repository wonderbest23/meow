#!/usr/bin/env node
/*
 * 둘러보기(/plan/explore) · 내 설정(/plan/my)을 375px 휴대폰 화면에서 눌러 보고 캡처한다(크롬 필요 · PR 검사에는 넣지 않는다 — PR 마다 도는 것은 scripts/ui-rules.mjs 의 두 장면).
 * 합성 미리보기(가짜 로그인 · 가짜 AI · 메모리 DB)에 붙어 돈다. 실제 AI · 운영 서버를 부르지 않는다.
 *   bash scripts/preview/build.sh && bash scripts/preview/start.sh 60411
 *   SHOTS=<저장소 밖 폴더> node scripts/explore-preview/shots.mjs http://127.0.0.1:60411
 * 캡처는 저장소 밖 폴더에만 둔다(공개 저장소).
 */
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const BASE = (process.argv[2] || "http://127.0.0.1:60411").replace(/\/$/, "");
const SHOTS = process.env.SHOTS;
if (!SHOTS) { console.error("SHOTS=<저장소 밖 폴더> 를 주세요"); process.exit(1); }
mkdirSync(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/google-chrome");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const problems = [];
const expect = (ok, what) => { if (!ok) problems.push(what); };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
try {
  const open = async (width, height, uid) => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    if (width < 800) { await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"); await page.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); }
    else await page.setViewport({ width, height });
    if (uid) await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 });
    return page;
  };
  const shot = async (page, name, full = false) => {
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((el) => el.remove())).catch(() => undefined);
    // 길게 찍을 때는 화면 높이만 늘려 한 장에 담는다(폭은 그대로 — 안쪽 스크롤 칸이 있어 fullPage 로는 잘린다). 찍은 뒤 되돌린다
    const view = page.viewport();
    if (full) { const tall = await page.evaluate(() => { const scroll = document.querySelector("[data-side-screen]"); return scroll ? scroll.scrollHeight + (innerHeight - scroll.clientHeight) : innerHeight; }); await page.setViewport({ ...view, height: Math.min(Math.max(tall, view.height), 6000) }); await sleep(250); }
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
    if (full) { await page.setViewport(view); await sleep(150); }
    const wide = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
    expect(wide <= 1, `${name}: 옆으로 ${wide}px 넘쳐요`);
    console.log(`찍음: ${name}`);
  };

  // 375px — 운영자 계정
  const page = await open(375, 740, "syn-1");
  await page.waitForSelector("[data-explore-task]", { timeout: 30000 });
  await shot(page, "01-둘러보기-추천-375");
  await shot(page, "02-둘러보기-추천-전체길이-375", true);
  for (const [chip, name] of [["start", "03-둘러보기-창업준비-375"], ["paper", "04-둘러보기-서류세금-375"], ["buy", "05-둘러보기-장보기주문-375"], ["all", "06-둘러보기-전체-375"]]) {
    await page.evaluate((id) => document.querySelector(`[data-explore-chip=${id}]`)?.click(), chip); await sleep(250);
    await shot(page, name, true);
  }
  const cards = await page.evaluate(() => [...document.querySelectorAll("[data-explore-task]")].map((card) => ({ id: card.getAttribute("data-explore-task"), state: card.getAttribute("data-state"), links: [...card.querySelectorAll("a")].map((a) => a.getAttribute("href")), buttons: card.querySelectorAll("button").length })));
  expect(cards.length >= 24, `일감이 ${cards.length}개뿐이에요`);
  for (const card of cards) expect(card.state === "ready" ? card.links.length === 1 && card.links[0] === `/plan/talk?task=${card.id}` : !card.links.length && !card.buttons, `${card.id}: 단추가 규칙과 달라요(${card.state} · ${card.links.join(",")})`);
  // 준비 중인 카드를 눌러도 아무 데도 가지 않는다
  const before = page.url();
  await page.evaluate(() => document.querySelector("[data-explore-task][data-state=soon]")?.click()); await sleep(400);
  expect(page.url() === before, "준비 중인 카드를 눌렀더니 다른 화면으로 갔어요");
  // [시작] → 자율 채팅이 열린다
  await page.evaluate(() => document.querySelector("[data-explore-chip=featured]")?.click()); await sleep(250);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 60000 }).catch(() => undefined), page.evaluate(() => document.querySelector("[data-explore-start]")?.click())]);
  await page.waitForSelector("[data-talk-composer] textarea", { timeout: 30000 }).catch(() => undefined);
  expect(new URL(page.url()).pathname === "/plan/talk" && Boolean(await page.$("[data-talk-composer] textarea")), `[시작]을 눌렀는데 자율 채팅이 열리지 않았어요(${page.url().replace(BASE, "")})`);
  await sleep(1500);
  await shot(page, "07-시작-누른-뒤-채팅-375");

  // 내 설정
  await page.goto(`${BASE}/plan/my`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("[data-my-autonomy]", { timeout: 30000 });
  await shot(page, "08-내설정-375");
  await shot(page, "09-내설정-전체길이-375", true);
  await page.evaluate(() => document.querySelector("[data-autonomy-option=max_auto] input")?.click());
  await page.waitForFunction(() => document.querySelector("[data-my-autonomy] [role=status]")?.textContent, { timeout: 10000 }).catch(() => undefined);
  expect(await page.evaluate(() => document.querySelector("[data-my-autonomy]")?.getAttribute("data-my-autonomy")) === "max_auto", "단계를 눌러도 바뀌지 않았어요");
  await page.evaluate(() => document.querySelector("[data-my-section=autonomy]")?.scrollIntoView({ block: "start" })); await sleep(200);
  await shot(page, "10-내설정-최대한-알아서-저장-375");
  await page.reload({ waitUntil: "networkidle2" }); await page.waitForSelector("[data-my-autonomy]", { timeout: 30000 });
  expect(await page.evaluate(() => document.querySelector("[data-my-autonomy]")?.getAttribute("data-my-autonomy")) === "max_auto", "새로 연 뒤 단계가 남지 않았어요");
  await page.evaluate(() => document.querySelector("[data-autonomy-option=ask_irreversible] input")?.click()); await sleep(800);
  // 연결 줄 → '앱 · 서비스 연결' 한 화면(나 탭 › 앱 · 서비스 연결)
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 60000 }).catch(() => undefined), page.evaluate(() => document.querySelector("[data-my-connections]")?.click())]);
  await page.waitForSelector("[data-my-apps] [data-apps-row]", { timeout: 30000 }).catch(() => undefined);
  expect(new URL(page.url()).pathname === "/plan/my/apps", `연결 줄이 앱 · 서비스 연결 화면으로 가지 않았어요(${page.url().replace(BASE, "")})`);
  await shot(page, "11-연결-줄-누른-뒤-앱-서비스-연결-375");

  // 작은 휴대폰(340px)
  const small = await open(340, 680, "syn-1");
  await small.waitForSelector("[data-explore-task]", { timeout: 30000 });
  await small.evaluate(() => document.querySelector("[data-explore-chip=all]")?.click()); await sleep(250);
  await shot(small, "12-둘러보기-전체-340", true);
  await small.goto(`${BASE}/plan/my`, { waitUntil: "networkidle2" }); await small.waitForSelector("[data-my-autonomy]", { timeout: 30000 });
  await shot(small, "13-내설정-340", true);

  // 문 — 로그인 전에는 로그인 안내, 운영자가 아닌 계정에는 없는 화면(404)
  const guest = await open(375, 740, null);
  for (const [path, name] of [["/plan/explore", "14-둘러보기-로그인-전-375"], ["/plan/my", "15-내설정-로그인-전-375"]]) {
    await guest.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 });
    expect(await guest.evaluate(() => /로그인하면 볼 수 있어요/.test(document.body.innerText) && !document.querySelector("[data-explore-task], [data-my-autonomy]")), `${path}: 로그인 전에 내용이 보여요`);
    await shot(guest, name);
  }
  const other = await open(375, 740, "syn-902");
  for (const path of ["/plan/explore", "/plan/my"]) {
    const res = await other.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 });
    // 들어가는 동안 틀을 먼저 흘려보내는 화면이라 응답 번호는 200 이다(자율 채팅도 같다) — 내용으로 본다
    expect(Boolean(res) && await other.evaluate(() => /페이지를 찾을 수 없어요/.test(document.body.innerText) && !document.querySelector("[data-explore-task], [data-my-autonomy]")), `${path}: 운영자가 아닌 계정에 열렸어요`);
  }
  await shot(other, "16-운영자-아닌-계정-없는-화면-375");

  // PC(1440px) — 손님 화면은 휴대폰이 기준이지만 깨지지 않는지 한 장씩
  const wide = await open(1440, 900, "syn-1");
  await wide.waitForSelector("[data-explore-task]", { timeout: 30000 });
  await wide.screenshot({ path: `${SHOTS}/17-둘러보기-1440.png` });
  await wide.goto(`${BASE}/plan/my`, { waitUntil: "networkidle2" }); await wide.waitForSelector("[data-my-autonomy]", { timeout: 30000 });
  await wide.screenshot({ path: `${SHOTS}/18-내설정-1440.png` });
} finally { await browser.close(); }

if (problems.length) { console.error(`문제 ${problems.length}개:\n  ${problems.join("\n  ")}`); process.exit(1); }
console.log("explore · my 눌러 보기: 문제 없음");
