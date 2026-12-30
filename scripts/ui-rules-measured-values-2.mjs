/*
 * 화면 규칙 — 실측 값 맞추기 2: 내 설정 · AI 국외 이전 동의(14 문서 3장 X-09 · X-17 · Y-42, 표 lib/talk/measured-values-2.json). 소스 쪽은 scripts/measured-values-2.test.ts.
 * 운영자 계정(syn-1)으로 열고 계산된 값(getComputedStyle · 상자)으로 잰다. 375 · 412px. 실제 AI 를 부르지 않는다(동의 기록만 바꿨다가 처음 상태로 되돌린다).
 *   X-17  내 설정 'AI 국외 이전 동의' 줄 = 다른 줄과 같은 줄(높이 같음 · 단추 없음) + 오른쪽 회색 값 15 #7D7D7D + › → /plan/my/ai-consent
 *         하위 화면 = 2차 시안 대표 카드 스위치 줄(사장님 2026-12-17 남은 화면 맞추기 — 표 switchRow 의 설명 13 #7F7F7F · 안쪽 좌우 16 · 위 18 은 대입 값 · 제목은 대표 카드 값 lib/look/sub-v2-my.json seen.alerts(18 굵게) · 스위치 52)
 *   Y-42  꺼진 스위치 #DCDCDC · 켜진 스위치 #5693F0
 *   X-09  동의 시트 — 위 r32 · 아래 붙음 · 그림자 없음 · 막 30% · 손잡이 28×6(위 7) · 좌우 16 · 제목 21 굵게 · 설명 14 #7F7F7F(한 줄) · '자세히'를 편 이름 15 #7F7F7F / 값 16 #000
 *         단추 둘 · [확인] = 동의 단계 화면과 같은 값(lib/look/consent-ask.json — 거절 위 · 동의 아래, 같은 크기. 2026-12-30 사장님)
 *         '아니요' 뒤: 번호 원 20 #F2F2F2. 시트 · 문서 가로 넘침 없음
 * 혼자 돌리기: node scripts/ui-rules-measured-values-2.mjs http://127.0.0.1:60207
 */
import { CORNER_PX, EDITORIAL, SHEET_CORNER } from "../lib/look/editorial.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const V = JSON.parse(readFileSync(new URL("../lib/talk/measured-values-2.json", import.meta.url), "utf8"));
const ASK = JSON.parse(readFileSync(new URL("../lib/look/consent-ask.json", import.meta.url), "utf8"));
const HERO = JSON.parse(readFileSync(new URL("../lib/look/sub-v2-my.json", import.meta.url), "utf8")).seen.alerts;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** 새 모양의 색 — 줄 오른쪽 값 · 설명 글은 한 단계 진하게(대비 4.5 이상), 켠 스위치는 짙은 초록. 크기 · 자리만 실측 표 */
const VALUE_LOOK = EDITORIAL.tokens["--ui-sub"], SWITCH_ON = EDITORIAL.tokens["--ui-accent"];
const near = (a, b, d = 0.6) => typeof a === "number" && Math.abs(a - b) <= d;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`; };
const flat = (value) => (value || "").replace(/\s+/g, "");

async function settingsRow(page, base, at, where, violations) {
  await page.goto(`${base}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-my-row=ai-consent]", { timeout: 20000 }).catch(() => {});
  await page.waitForFunction(`(document.querySelector("[data-my-row=ai-consent] [data-ai-consent-setting]")?.textContent || "").trim().length > 0`, { timeout: 10000 }).catch(() => {});
  const row = await page.evaluate(() => {
    const node = document.querySelector("[data-my-row=ai-consent]");
    if (!node) return null;
    const other = document.querySelector("[data-my-row=autonomy]"), value = node.querySelector("[data-ai-consent-setting]"), cs = (el) => getComputedStyle(el);
    return {
      tag: node.tagName, href: node.getAttribute("href"), buttons: node.querySelectorAll("button").length, chev: !!node.querySelector("[data-my-chev]"),
      height: node.getBoundingClientRect().height, otherHeight: other ? other.getBoundingClientRect().height : null,
      value: value ? { text: (value.textContent || "").trim(), size: cs(value).fontSize, color: cs(value).color } : null,
    };
  });
  if (!row) { violations.push(`${where} · X-17 내 설정에 AI 동의 줄이 없어요`); return; }
  if (row.tag !== "A" || row.href !== "/plan/my/ai-consent" || row.buttons || !row.chev) violations.push(`${where} · X-17 동의 줄이 다른 줄과 같은 줄(→ 하위 화면 · 단추 없음 · ›)이 아니에요(${JSON.stringify({ tag: row.tag, href: row.href, buttons: row.buttons, chev: row.chev })})`);
  if (!near(row.height, row.otherHeight ?? -1)) violations.push(`${where} · X-17 동의 줄 높이 ${row.height} ≠ 다른 줄 ${row.otherHeight}`);
  if (!row.value?.text || row.value.size !== `${V.valueRow.value}px` || flat(row.value.color) !== rgb(VALUE_LOOK)) violations.push(`${where} · X-17 줄 오른쪽 값 ${JSON.stringify(row.value)} ≠ ${V.valueRow.value} · ${VALUE_LOOK}`);
}

async function switchScreen(page, base, at, where, violations) {
  await page.goto(`${base}/plan/my/ai-consent`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-ai-consent-switch] input:not(:disabled)", { timeout: 20000 }).catch(() => {});
  const found = await page.evaluate(() => {
    const label = document.querySelector("[data-ai-consent-switch]");
    if (!label) return null;
    const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const input = label.querySelector("input"), title = label.querySelector("span > span:first-child"), text = label.querySelector("span > span:last-child");
    return {
      checked: input?.checked ?? null, track: input ? cs(input).backgroundColor : null, width: input ? box(input).width : null,
      padTop: parseFloat(cs(label).paddingTop), padLeft: parseFloat(cs(label).paddingLeft), right: input ? box(label).right - box(input).right - parseFloat(cs(label).borderRightWidth) : null,
      title: title ? { size: cs(title).fontSize, color: cs(title).color, weight: cs(title).fontWeight } : null,
      text: text ? { size: cs(text).fontSize, color: cs(text).color } : null,
      scroll: document.documentElement.scrollWidth,
    };
  });
  const R = V.switchRow;
  if (!found) { violations.push(`${where} · X-17 동의 하위 화면에 스위치 줄이 없어요`); return null; }
  if (!near(found.width, V.switch.width) || flat(found.track) !== rgb(found.checked ? SWITCH_ON : V.switch.off)) violations.push(`${where} · Y-42 스위치(${found.checked ? "켜짐" : "꺼짐"}) ${found.track} · 폭 ${found.width} ≠ ${found.checked ? SWITCH_ON : V.switch.off} · 52`);
  if (!near(found.padTop, R.padY) || !near(found.padLeft, R.padX) || !near(found.right ?? -1, R.padX)) violations.push(`${where} · X-17 스위치 줄 안쪽 위 ${found.padTop} · 왼 ${found.padLeft} · 스위치 오른 ${found.right} ≠ ${R.padY} · ${R.padX} · ${R.padX}`);
  if (!found.title || found.title.size !== HERO.heroTitle || flat(found.title.color) !== rgb(R.titleColor) || found.title.weight !== HERO.heroTitleWeight) violations.push(`${where} · X-17 스위치 줄 제목 ${JSON.stringify(found.title)} ≠ ${HERO.heroTitle} ${HERO.heroTitleWeight} · ${R.titleColor}`);
  if (!found.text || found.text.size !== `${R.text}px` || flat(found.text.color) !== rgb(VALUE_LOOK)) violations.push(`${where} · X-17 스위치 줄 설명 ${JSON.stringify(found.text)} ≠ ${R.text} · ${VALUE_LOOK}`);
  if (found.scroll > at) violations.push(`${where} · 동의 하위 화면 가로 넘침(문서 폭 ${found.scroll}px)`);
  return found.checked;
}

const toggle = async (page) => { await page.evaluate(() => document.querySelector("[data-ai-consent-switch] input")?.click()); };

async function consentSheet(page, at, where, violations, startedOn) {
  // 켜져 있으면 한 번 꺼서(철회) 시트를 열 수 있게 한다 — 끝에 다시 켠다
  if (startedOn) { await toggle(page); await page.waitForFunction(`document.querySelector("[data-ai-consent-switch] input")?.checked === false && !document.querySelector("[data-ai-consent-switch] input")?.disabled`, { timeout: 10000 }).catch(() => {}); }
  await toggle(page);
  await page.waitForSelector("dialog[data-ai-consent=ask]", { timeout: 10000 }).catch(() => {});
  await sleep(400);
  const S = V.consentSheet;
  // 접힌 채로 — 한 줄이 정말 한 줄인지(375 기준), 그다음 '자세히'를 펴서 이름–값을 잰다
  const line = await page.evaluate(() => { const el = document.querySelector("dialog[data-ai-consent=ask] [data-ai-consent-line]"); return el ? Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)) : 0; });
  if (at >= 375 && line !== 1) violations.push(`${where} · 동의 시트의 설명이 한 줄이 아니에요(${line}줄)`);
  await page.evaluate(() => document.querySelector("dialog[data-ai-consent=ask] [data-ai-consent-more]")?.click());
  await sleep(200);
  const ask = await page.evaluate(() => {
    const node = document.querySelector("dialog[data-ai-consent=ask]");
    if (!node) return null;
    const cs = (el, pseudo) => getComputedStyle(el, pseudo), box = (el) => el.getBoundingClientRect(), r = box(node);
    const body = node.firstElementChild, handle = node.querySelector("[data-ai-consent-handle]"), title = node.querySelector("h2"), lead = node.querySelector("h2 + p");
    const dt = node.querySelector("dl dt"), dd = node.querySelector("dl dd"), no = node.querySelector("[data-ai-consent-decline]"), yes = node.querySelector("[data-ai-consent-agree]");
    const btn = (el) => el ? { h: box(el).height, w: box(el).width, left: box(el).left, bg: cs(el).backgroundColor, color: cs(el).color, weight: cs(el).fontWeight, size: cs(el).fontSize, radius: parseFloat(cs(el).borderTopLeftRadius) } : null;
    return {
      radius: [cs(node).borderTopLeftRadius, cs(node).borderTopRightRadius, cs(node).borderBottomLeftRadius, cs(node).borderBottomRightRadius].join(" "),
      bottom: Math.round((innerHeight - r.bottom) * 10) / 10, shadow: cs(node).boxShadow, backdrop: cs(node, "::backdrop").backgroundColor,
      side: body ? parseFloat(cs(body).paddingLeft) : null,
      handle: handle ? { w: box(handle).width, h: box(handle).height, top: box(handle).top - r.top } : null,
      title: title ? { size: cs(title).fontSize, weight: cs(title).fontWeight } : null,
      lead: lead ? { size: cs(lead).fontSize, color: cs(lead).color } : null,
      dt: dt ? { size: cs(dt).fontSize, color: cs(dt).color } : null, dd: dd ? { size: cs(dd).fontSize, color: cs(dd).color } : null,
      tone: Object.fromEntries(["--ui-fill", "--ui-on-fill", "--app-text"].map((name) => { const probe = node.appendChild(document.createElement("i")); probe.style.color = `var(${name})`; const color = cs(probe).color; probe.remove(); return [name, color]; })),
      no: btn(no), yes: btn(yes), gap: no && yes ? box(yes).top - box(no).bottom : null,
      overflow: node.scrollWidth - node.clientWidth,
    };
  });
  if (!ask) { violations.push(`${where} · X-09 스위치를 켜도 동의 시트가 열리지 않았어요`); return; }
  if (ask.radius !== `${SHEET_CORNER} ${SHEET_CORNER} 0px 0px` || !near(ask.bottom, 0) || ask.shadow !== "none") violations.push(`${where} · X-09 시트 모서리 ${ask.radius} · 아래 틈 ${ask.bottom} · 그림자 ${ask.shadow} ≠ 32 32 0 0 · 0 · 없음`);
  if (flat(ask.backdrop) !== `rgba(0,0,0,${S.scrim})`) violations.push(`${where} · X-09 막 ${ask.backdrop} ≠ 30% 검정`);
  if (!ask.handle || !near(ask.handle.w, S.handleWidth) || !near(ask.handle.h, S.handleHeight) || !near(ask.handle.top, S.handleTop)) violations.push(`${where} · X-09 손잡이 ${JSON.stringify(ask.handle)} ≠ ${S.handleWidth}×${S.handleHeight} · 위 ${S.handleTop}`);
  if (!near(ask.side ?? -1, S.side)) violations.push(`${where} · X-09 좌우 ${ask.side} ≠ ${S.side}`);
  if (!ask.title || ask.title.size !== `${S.title}px` || ask.title.weight !== "700") violations.push(`${where} · X-09 제목 ${JSON.stringify(ask.title)} ≠ ${S.title} · 700`);
  if (!ask.lead || ask.lead.size !== `${S.lead}px` || flat(ask.lead.color) !== rgb(S.leadColor)) violations.push(`${where} · X-09 설명 ${JSON.stringify(ask.lead)} ≠ ${S.lead} · ${S.leadColor}`);
  if (!ask.dt || ask.dt.size !== `${S.pairName}px` || flat(ask.dt.color) !== rgb(S.pairNameColor) || !ask.dd || ask.dd.size !== `${S.pairValue}px` || flat(ask.dd.color) !== rgb(S.pairValueColor)) violations.push(`${where} · X-09 이름–값 ${JSON.stringify({ dt: ask.dt, dd: ask.dd })} ≠ ${S.pairName} ${S.pairNameColor} / ${S.pairValue} ${S.pairValueColor}`);
  // 단추 둘 = 동의 단계 화면과 같은 값(lib/look/consent-ask.json): 폭 가득 · 거절 위 · 동의 아래 · 크기 · 글이 같다
  const B = ASK.button, pill = (b) => b && near(b.h, parseFloat(B.height), 1) && b.radius >= b.h / 2 && b.size === B.size && b.weight === B.weight;
  if (!pill(ask.no) || !pill(ask.yes) || !near(ask.no.left, ask.yes.left) || !near(ask.no.w, ask.yes.w, 1) || !near(ask.gap ?? -1, parseFloat(B.gap))) violations.push(`${where} · X-09 단추 둘 ${JSON.stringify({ no: ask.no, yes: ask.yes, gap: ask.gap })} ≠ ${B.height} 알약 · 글 ${B.size}/${B.weight} · 같은 폭 · 사이 ${B.gap}`);
  // 색 — 동의는 채운 단추, 거절은 가는 테만(표 값이 아니라 그 화면의 토큰과 견준다)
  if (!ask.no || !ask.yes || ask.tone["--ui-fill"] === ask.tone["--ui-on-fill"] || ask.yes.bg !== ask.tone["--ui-fill"] || ask.yes.color !== ask.tone["--ui-on-fill"] || flat(ask.no.bg) !== "rgba(0,0,0,0)" || ask.no.color !== ask.tone["--app-text"]) violations.push(`${where} · X-09 단추 색 ${JSON.stringify({ no: ask.no, yes: ask.yes, tone: ask.tone })}`);
  if (ask.overflow > 0) violations.push(`${where} · X-09 시트 안 가로 넘침 ${ask.overflow}px`);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
  if (scroll > at) violations.push(`${where} · 동의 시트 열린 채 가로 넘침(문서 폭 ${scroll}px)`);

  await page.evaluate(() => document.querySelector("[data-ai-consent-decline]")?.click());
  await page.waitForSelector("dialog[data-ai-consent=declined]", { timeout: 5000 }).catch(() => {});
  await sleep(300);
  const declined = await page.evaluate(() => {
    const node = document.querySelector("dialog[data-ai-consent=declined]");
    if (!node) return null;
    const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const no = node.querySelector("ol li span"), single = node.querySelector("[data-ai-consent-close]");
    return {
      steps: node.querySelectorAll("ol li").length,
      no: no ? { w: box(no).width, h: box(no).height, bg: cs(no).backgroundColor } : null,
      single: single ? { h: box(single).height, bg: cs(single).backgroundColor, radius: parseFloat(cs(single).borderTopLeftRadius) } : null,
    };
  });
  if (!declined) violations.push(`${where} · X-09 [동의하지 않음] 뒤 안내가 뜨지 않았어요`);
  else {
    if (declined.steps < 2 || !declined.no || !near(declined.no.w, S.step) || !near(declined.no.h, S.step) || flat(declined.no.bg) !== rgb(S.stepBackground)) violations.push(`${where} · X-09 번호 단계 ${JSON.stringify(declined)} ≠ 번호 원 ${S.step} ${S.stepBackground}`);
    if (!declined.single || !near(declined.single.h, parseFloat(ASK.button.height), 1) || declined.single.radius < declined.single.h / 2 || declined.single.bg !== ask.tone["--ui-fill"]) violations.push(`${where} · X-09 [확인] ${JSON.stringify(declined.single)} ≠ ${ASK.button.height} 알약`);
  }
  await page.evaluate(() => document.querySelector("[data-ai-consent-close]")?.click());
  await sleep(500);
  // 처음 상태로 — 켜져 있었으면 다시 동의(다른 장면이 '이미 동의한 계정'을 본다)
  if (startedOn) {
    await page.waitForFunction(`!document.querySelector("[data-ai-consent-switch] input")?.disabled`, { timeout: 10000 }).catch(() => {});
    await toggle(page);
    await page.waitForSelector("dialog[data-ai-consent=ask]", { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click());
    await page.waitForFunction(`document.querySelector("[data-ai-consent-switch] input")?.checked === true`, { timeout: 10000 }).catch(() => {});
    if (!(await page.evaluate(`document.querySelector("[data-ai-consent-switch] input")?.checked === true`))) violations.push(`${where} · X-17 스위치를 다시 켜(동의) 처음 상태로 돌리지 못했어요`);
  }
}

/** violations 에 문장을 더한다(휴대폰 폭에서만) */
export async function measuredValues2(page, base, width, mobile, violations) {
  if (!mobile) return; // PC(1440)는 같은 화면을 430 틀 안에 그린다 — 휴대폰 두 폭에서만 잰다
  for (const at of [375, 412]) {
    await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    const where = `${at}px · 실측 값 2(14 X-09 · X-17 · Y-42)`;
    await settingsRow(page, base, at, where, violations);
    const startedOn = await switchScreen(page, base, at, where, violations);
    if (startedOn !== null) await consentSheet(page, at, where, violations, startedOn);
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { default: puppeteer } = await import("puppeteer-core");
  const base = (process.argv[2] || "http://127.0.0.1:60207").replace(/\/$/, "");
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox", "--lang=ko-KR"] });
  const page = await browser.newPage();
  const violations = [];
  await measuredValues2(page, base, 375, true, violations);
  await browser.close();
  console.log(violations.length ? violations.join("\n") : "실측 값 2 규칙 통과");
  process.exit(violations.length ? 1 : 0);
}
