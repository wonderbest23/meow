/*
 * 화면 규칙 — 실측 값 맞추기(14 문서 3장 X- · Y- 행, 표 lib/talk/measured-values.json). 소스 쪽은 scripts/measured-values.test.ts.
 * 운영자 계정(syn-1)으로 연 자율 채팅에 결과물 카드가 든 대화를 이 기기 기록으로 넣고, 계산된 값(getComputedStyle · 상자)으로 잰다. 375 · 412px.
 *   Y-01  말풍선 → 카드 2
 *   X-10  결과물 보기 시트 — 위 r32 · 아래 0 · 막 30% · 손잡이 28×6(위 7) · 머리 구분선 없음 · 제목 19 굵게 가운데(위 48.4) · ✕ 원 44 #F4F4F4(위 30.9 · 오른쪽 24) · 내용 위 93
 *   Y-32 · Y-33  아래 시트(사람 추가) — 손잡이 28×6(위 7) · 제목 19 굵게
 *   가로 넘침 없음
 * 혼자 돌리기: node scripts/ui-rules-measured-values.mjs http://127.0.0.1:60207
 */
import { SHEET_CORNER } from "../lib/look/editorial.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tl } from "../lib/look/toss.mjs";

const V = JSON.parse(readFileSync(new URL("../lib/talk/measured-values.json", import.meta.url), "utf8"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const near = (a, b, d = 0.6) => Math.abs(a - b) <= d;

/** 결과물 카드가 든 대화 — 이 기기 기록(lib/talk/storage.ts 의 모양). 실제 AI 를 부르지 않는다 */
const SEEDED = (at) => [
  { id: "mv-user", role: "user", text: "할 일 목록 보여 줘", at: at - 2000 },
  { id: "mv-ai", role: "assistant", text: "할 일 목록을 정리해 두었어요.", at: at - 1000, cards: [{ kind: "result", id: "mv-result", planId: "mv-plan", what: "tasks", title: "할 일 목록", line: "이번 주에 할 일 3가지", href: "/plan/business-info" }] },
];

async function talkScene(page, base, at, where, violations) {
  // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.goto(`${base}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => {});
  // 기기 사본은 제품이 적는 모양 그대로 — 주인(지금 계정 · /api/plan/state 의 accountKey)과 함께(lib/talk/device-owner.ts). 주인 없는 사본은 화면이 읽지 않는다
  await page.evaluate(async (messages) => {
    const owner = await fetch("/api/plan/state", { cache: "no-store" }).then((response) => response.json()).then((body) => body.accountKey ?? null).catch(() => null);
    localStorage.removeItem("oneulstart.talk.last");
    localStorage.setItem("oneulstart.talk.new", JSON.stringify({ v: 1, owner, messages }));
  }, SEEDED(Date.now()));
  await page.goto(`${base}/plan/talk`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-card=result]", { timeout: 20000 }).catch(() => {});
  await sleep(400);
  const gap = await page.evaluate(() => {
    const card = document.querySelector("[data-talk-card=result]"), turn = card?.closest("[data-talk-message=assistant]");
    const bubble = turn ? [...turn.querySelectorAll("[data-talk-bubble]")].at(-1) : null;
    return card && bubble ? Math.round((card.getBoundingClientRect().top - bubble.getBoundingClientRect().bottom) * 10) / 10 : null;
  });
  if (gap === null) violations.push(`${where} · 결과물 카드가 든 대화가 뜨지 않았어요`);
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 흰 말풍선과 흰 카드 사이는 lib/look/ours.json toss --tl-bubble-card-gap(실측 2 는 measured-values 에 그대로)
  else if (!near(gap, parseFloat(tl("--tl-bubble-card-gap")))) violations.push(`${where} · Y-01 말풍선 → 카드 ${gap} ≠ ${tl("--tl-bubble-card-gap")}(토스식 2차 · 실측 ${V.cardGap.afterBubble})`);

  await page.evaluate(() => document.querySelector("[data-talk-card=result] button")?.click());
  await page.waitForSelector("[data-talk-sheet]", { timeout: 10000 }).catch(() => {});
  await sleep(500);
  const sheet = await page.evaluate(() => {
    const node = document.querySelector("[data-talk-sheet]");
    if (!node) return null;
    const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const r = box(node), head = node.querySelector("header"), title = head?.querySelector("strong"), close = head?.querySelector("button"), handle = node.querySelector("[data-talk-sheet-handle]");
    const frame = node.querySelector("iframe"), scrim = node.previousElementSibling, room = node.parentElement;
    return {
      radius: [cs(node).borderTopLeftRadius, cs(node).borderTopRightRadius, cs(node).borderBottomLeftRadius, cs(node).borderBottomRightRadius],
      bottomGap: room ? Math.round((box(room).bottom - r.bottom) * 10) / 10 : null, shadow: cs(node).boxShadow,
      scrim: scrim ? cs(scrim).backgroundColor.replace(/\s+/g, "") : null,
      handle: handle ? { w: box(handle).width, h: box(handle).height, top: box(handle).top - r.top, bg: cs(handle).backgroundColor.replace(/\s+/g, "") } : null,
      headBorder: head ? cs(head).borderBottomWidth : null,
      title: title ? { size: cs(title).fontSize, weight: cs(title).fontWeight, align: cs(title).textAlign, top: parseFloat(cs(title).paddingTop) + box(title).top - r.top } : null,
      close: close ? { w: box(close).width, h: box(close).height, radius: cs(close).borderTopLeftRadius, bg: cs(close).backgroundColor.replace(/\s+/g, ""), color: cs(close).color.replace(/\s+/g, ""), top: box(close).top - r.top, right: r.right - box(close).right, text: (close.textContent || "").trim() } : null,
      content: frame ? box(frame).top - r.top : null,
    };
  });
  const S = V.sheet, H = V.sheetHead, R = (n) => `${n}px`;
  if (!sheet) { violations.push(`${where} · X-10 [열기]를 눌러도 결과물 시트가 열리지 않았어요`); return; }
  if (sheet.radius.join(" ") !== [SHEET_CORNER, SHEET_CORNER, "0px", "0px"].join(" ")) violations.push(`${where} · X-10 시트 모서리 ${sheet.radius.join(" ")} ≠ 32 32 0 0`);
  if (sheet.bottomGap !== 0) violations.push(`${where} · X-10 시트 아래가 붙지 않았어요(틈 ${sheet.bottomGap})`);
  if (sheet.shadow !== "none") violations.push(`${where} · X-10 시트 그림자 ${sheet.shadow}`);
  if (sheet.scrim !== `rgba(0,0,0,${S.scrim})`) violations.push(`${where} · X-10 막 ${sheet.scrim} ≠ 30% 검정`);
  if (!sheet.handle || !near(sheet.handle.w, S.handleWidth) || !near(sheet.handle.h, S.handleHeight) || !near(sheet.handle.top, S.handleTop) || sheet.handle.bg !== "rgb(229,229,229)") violations.push(`${where} · X-10 손잡이 ${JSON.stringify(sheet.handle)} ≠ 28×6 · 위 7 · #E5E5E5`);
  if (sheet.headBorder !== "0px") violations.push(`${where} · X-10 머리 구분선 ${sheet.headBorder}`);
  if (!sheet.title || sheet.title.size !== R(S.title) || sheet.title.weight !== String(S.titleWeight) || sheet.title.align !== "center" || !near(sheet.title.top, H.titleTop, 1)) violations.push(`${where} · X-10 제목 ${JSON.stringify(sheet.title)} ≠ 19 · 700 · 가운데 · 위 48.4`);
  if (!sheet.close || !near(sheet.close.w, H.close) || !near(sheet.close.h, H.close) || sheet.close.radius !== "50%" && parseFloat(sheet.close.radius) < H.close / 2 - 0.5 || sheet.close.bg !== "rgb(244,244,244)" || sheet.close.color !== "rgb(76,76,76)" || !near(sheet.close.top, H.closeTop, 1) || !near(sheet.close.right, H.closeRight, 1) || sheet.close.text) violations.push(`${where} · X-10 ✕ 원 ${JSON.stringify(sheet.close)} ≠ 44 · #F4F4F4 · #4C4C4C · 위 30.9 · 오른쪽 24 · 글 없음`);
  if (sheet.content === null || !near(sheet.content, H.contentTop, 1)) violations.push(`${where} · X-10 내용 위 ${sheet.content} ≠ 93`);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
  if (scroll > at) violations.push(`${where} · 가로 넘침(문서 폭 ${scroll}px)`);
  await page.evaluate(() => document.querySelector("[data-talk-sheet] header button")?.click());
  await sleep(300);
}

async function peopleSheet(page, base, at, where, violations) {
  await page.goto(`${base}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-people-add]", { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.querySelector("[data-people-add]")?.click());
  await page.waitForSelector("[data-people-sheet]", { timeout: 5000 }).catch(() => {});
  await sleep(400);
  const found = await page.evaluate(() => {
    const sheet = document.querySelector("[data-people-sheet]");
    if (!sheet) return null;
    const box = (el) => el.getBoundingClientRect(), handle = sheet.querySelector("span"), title = sheet.querySelector("h2");
    return { handle: handle ? { w: box(handle).width, h: box(handle).height, top: box(handle).top - box(sheet).top } : null, title: title ? { size: getComputedStyle(title).fontSize, weight: getComputedStyle(title).fontWeight } : null };
  });
  const S = V.sheet;
  if (!found) { violations.push(`${where} · Y-32 사람 추가 시트가 열리지 않았어요`); return; }
  if (!found.handle || !near(found.handle.w, S.handleWidth) || !near(found.handle.h, S.handleHeight) || !near(found.handle.top, S.handleTop)) violations.push(`${where} · Y-32 시트 손잡이 ${JSON.stringify(found.handle)} ≠ 28×6 · 위 7`);
  if (!found.title || found.title.size !== `${S.title}px` || found.title.weight !== String(S.titleWeight)) violations.push(`${where} · Y-33 시트 제목 ${JSON.stringify(found.title)} ≠ 19 · 700`);
  await page.keyboard.press("Escape").catch(() => {});
}

/** violations 에 문장을 더한다(휴대폰 폭에서만) */
export async function measuredValues(page, base, width, mobile, violations) {
  if (!mobile) return; // PC(1440)는 같은 화면을 430 틀 안에 그린다 — 휴대폰 두 폭에서만 잰다
  for (const at of [375, 412]) {
    await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    const where = `${at}px · 실측 값(14 X- · Y-)`;
    await talkScene(page, base, at, where, violations);
    await peopleSheet(page, base, at, where, violations);
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: puppeteer } = await import("puppeteer-core");
  const base = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, "");
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
  const page = await browser.newPage();
  const violations = [];
  await measuredValues(page, base, 375, true, violations);
  await browser.close();
  console.log(violations.length ? violations.join("\n") : "실측 값 규칙 통과");
  process.exit(violations.length ? 1 : 0);
}
