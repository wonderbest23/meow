/*
 * 화면 규칙 — 실측 값 맞추기 4: 로그인 안내 · 사람 탭(14 문서 3장 X-20 · X-21 · Y-47 · Y-55, 표 lib/talk/measured-values-4.json). 소스 쪽은 scripts/measured-values-4.test.ts.
 * 이 모듈은 자기 브라우저 맥락(context)을 따로 열고 닫는다 — ui-rules 의 화면(로그인 상태)을 건드리지 않는다. 375 · 412px.
 *   X-20  로그인 전 대화(/plan/talk) · 사람(/plan/people) — 가운데 제목 17 #4D4D4D + 검정 알약 45 × 158 · 흰 글 17 · 같은 부품
 *   Y-55  사람 탭 머리줄 오른쪽 = 사람 추가 원 44(오른쪽 16) · 큰 제목 줄에 파란 글 단추 없음
 *   X-21 · Y-47  사람 추가 시트 입력칸 — #F4F4F4 · 44 · r12 · 글 17 · 자리글 #929292
 *   가로 넘침 없음
 * 혼자 돌리기: node scripts/ui-rules-measured-values-4.mjs http://127.0.0.1:60207
 */
import { CORNER, CORNER_PX } from "../lib/look/editorial.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const V = JSON.parse(readFileSync(new URL("../lib/talk/measured-values-4.json", import.meta.url), "utf8"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, d = 0.6) => typeof a === "number" && Math.abs(a - b) <= d;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`; };
const flat = (value) => (value || "").replace(/\s+/g, "");

async function freshPage(browser, at) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.98.${at % 250}.4` });
  return { context, page };
}

async function loginGate(page, base, at, where, violations) {
  for (const path of ["/plan/talk", "/plan/people"]) {
    await page.goto(`${base}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-talk-login-gate]", { timeout: 20000 }).catch(() => {});
    const gate = await page.evaluate(() => {
      const node = document.querySelector("[data-talk-login-gate]");
      if (!node) return null;
      const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect(), title = node.querySelector("h1"), link = node.querySelector("a");
      return {
        title: title ? { size: cs(title).fontSize, color: cs(title).color } : null,
        link: link ? { h: box(link).height, w: box(link).width, bg: cs(link).backgroundColor, color: cs(link).color, size: cs(link).fontSize, radius: parseFloat(cs(link).borderTopLeftRadius), href: link.getAttribute("href") } : null,
        scroll: document.documentElement.scrollWidth,
      };
    });
    const G = V.loginGate;
    if (!gate) { violations.push(`${where} · X-20 로그인 전 ${path} 에 로그인 안내가 없어요`); continue; }
    if (!gate.title || gate.title.size !== `${G.title}px` || flat(gate.title.color) !== rgb(G.titleColor)) violations.push(`${where} · X-20 ${path} 안내 제목 ${JSON.stringify(gate.title)} ≠ 17 · #4D4D4D`);
    if (!gate.link || !near(gate.link.h, G.button) || !near(gate.link.w, G.buttonWidth) || flat(gate.link.bg) !== rgb(G.buttonBackground) || flat(gate.link.color) !== rgb(G.buttonColor) || gate.link.size !== `${G.buttonText}px` || !near(gate.link.radius, CORNER_PX) || !gate.link.href?.startsWith("/account?next=")) violations.push(`${where} · X-20 ${path} 로그인 단추 ${JSON.stringify(gate.link)} ≠ 검정 알약 45 × 158 · 흰 글 17`);
    if (gate.scroll > at) violations.push(`${where} · ${path} 로그인 안내 가로 넘침(문서 폭 ${gate.scroll}px)`);
  }
}

async function peopleHead(page, base, at, where, violations) {
  await page.goto(`${base}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/people")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-people]", { timeout: 20000 }).catch(() => {});
  const head = await page.evaluate(() => {
    const circle = document.querySelector("[data-talk-head] button[data-people-add]"), menu = document.querySelector("[data-talk-menu-button]");
    const box = (el) => el.getBoundingClientRect(), cs = (el) => getComputedStyle(el);
    const top = document.querySelector("[data-page-title]")?.parentElement;
    return {
      circle: circle ? { w: box(circle).width, h: box(circle).height, right: innerWidth - box(circle).right, top: box(circle).top, menuTop: menu ? box(menu).top : null, label: circle.getAttribute("aria-label"), radius: cs(circle).borderTopLeftRadius, bg: cs(circle).backgroundColor, menuBg: menu ? cs(menu).backgroundColor : null } : null,
      titleRowButtons: top ? top.querySelectorAll("button, a").length : -1,
    };
  });
  const H = V.headAction;
  if (!head.circle) violations.push(`${where} · Y-55 사람 탭 머리줄 오른쪽 사람 추가 원이 없어요`);
  else if (!near(head.circle.w, H.size) || !near(head.circle.h, H.size) || !near(head.circle.right, H.right, 1) || !near(head.circle.top, head.circle.menuTop ?? -99) || head.circle.label !== "사람 추가" || head.circle.bg !== head.circle.menuBg) violations.push(`${where} · Y-55 머리줄 사람 추가 원 ${JSON.stringify(head.circle)} ≠ 44 · 오른쪽 16 · ☰ 원과 같은 높이 · 같은 바탕`);
  if (head.titleRowButtons !== 0) violations.push(`${where} · Y-55 큰 제목 줄에 단추가 ${head.titleRowButtons}개 남아 있어요(파란 글 '+ 사람 추가' 없음)`);

  await page.evaluate(() => document.querySelector("[data-talk-head] button[data-people-add]")?.click());
  await page.waitForSelector("[data-people-sheet] input[name=name]", { timeout: 5000 }).catch(() => {});
  await sleep(400);
  const field = await page.evaluate(() => {
    const input = document.querySelector("[data-people-sheet] input[name=name]");
    if (!input) return null;
    const cs = getComputedStyle(input), r = input.getBoundingClientRect();
    return { h: r.height, bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, size: cs.fontSize, holder: getComputedStyle(input, "::placeholder").color, scroll: document.documentElement.scrollWidth };
  });
  const I = V.input;
  if (!field) violations.push(`${where} · X-21 머리줄 원을 눌러도 사람 추가 시트(입력칸)가 열리지 않았어요`);
  else {
    if (!near(field.h, I.height) || flat(field.bg) !== rgb(I.background) || field.radius !== CORNER || field.size !== `${I.text}px` || flat(field.holder) !== rgb(I.placeholder)) violations.push(`${where} · Y-47 사람 추가 입력칸 ${JSON.stringify(field)} ≠ #F4F4F4 · 44 · r12 · 17 · 자리글 #929292`);
    if (field.scroll > at) violations.push(`${where} · 사람 추가 시트 가로 넘침(문서 폭 ${field.scroll}px)`);
  }
}

/** violations 에 문장을 더한다(휴대폰 폭에서만). page 는 브라우저를 찾는 데만 쓴다 */
export async function measuredValues4(page, base, width, mobile, violations) {
  if (!mobile) return; // PC(1440)는 같은 화면을 430 틀 안에 그린다 — 휴대폰 두 폭에서만 잰다
  const browser = page.browser();
  for (const at of [375, 412]) {
    const where = `${at}px · 실측 값 4(14 X-20 · X-21 · Y-47 · Y-55)`;
    const { context, page: fresh } = await freshPage(browser, at);
    try {
      await loginGate(fresh, base, at, where, violations);
      await peopleHead(fresh, base, at, where, violations);
    } finally { await context.close().catch(() => {}); }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: puppeteer } = await import("puppeteer-core");
  const base = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, "");
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
  const page = await browser.newPage();
  const violations = [];
  await measuredValues4(page, base, 375, true, violations);
  await browser.close();
  console.log(violations.length ? violations.join("\n") : "실측 값 4 규칙 통과");
  process.exit(violations.length ? 1 : 0);
}
