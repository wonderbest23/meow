/*
 * 누르는 느낌 · 간격 · 정렬 — 진짜 대화 화면에서 잰다(가짜 AI 미리보기 · 실제 AI 0 · 휴대폰 폭). 2026-12-22 사장님 캡처 둘에서 나온 일반 규칙:
 *   ① 아이콘 + 글 띠 — 글이 두 줄 넘게 되면 모든 줄이 같은 왼쪽에서 시작하고(가운데 맞춤 아님) 아이콘은 첫 줄 높이 · 화면 밖으로 넘치지 않는다(320 · 375 · 430)
 *   ② 상태 줄('전송 안 됨')은 늘 제 말풍선에 더 가깝다 — 말풍선 → 상태 줄(실측 8) < 상태 줄 → 다음 말풍선(쪽 바뀜 12) · 사이에 상태 줄이 낀 말풍선은 모서리를 잇지 않는다
 *   ③ 동의 안 함으로 거절된 띠에는 [동의하기] 링크(내 설정의 AI 동의 화면) · 누르는 자리는 글보다 넓다 · 동의한 뒤 다시 열면 '동의하지 않아' 띠가 없다
 *   ④ 한 줄 띠는 그대로 — 높이 실측 37 · 아이콘 + 글 덩어리가 가운데(같은 띠의 글만 잠깐 짧게 바꿔 잰다 — 지금 띠 글은 휴대폰 폭에서 모두 두 줄을 넘는다)
 *      같은 규칙을 주요 화면 전체에서도 — 아이콘 옆(같은 줄)에 놓인 글이 두 줄을 넘으면 가운데 맞춤이 아니다(탭 화면들 · 카드 미리보기 · 알림 틀 · 가장 좁은 320 에서)
 *   ⑤ 누르는 것은 표의 크기로 한 번만 줄어든다 — 누르고 있는 동안 보이는 크기 = 표의 누름 값(전역 누름과 부품 누름이 겹쳐 두 번 줄지 않는다) · transition 에 scale 이 있다.
 *      대화 화면(대화 안 단추 · 입력창 단추 · 탭 줄 · 띠 링크)과 카드 미리보기(/dev/talk-cards — 알약 단추 · 비교 카드 줄 · [모두 보기] · 승인 카드 단추)에서
 * 소스 쪽(값이 표에서 오는가 · 날 숫자 없음 · 실패 표의 링크)은 scripts/rule-press-feel.test.ts. PRESS_FEEL_SHOTS=폴더 를 주면 장면 캡처를 남긴다(보고용 — 저장소에 올리지 않는다).
 * 대화는 미리보기 운영자 계정(syn-1)에게만 열려 있어 그 계정으로. 끝나면 동의를 되돌려 놓는다.
 */
import { mv } from "../../lib/measured/index.mjs";

// 사업 전 대화를 다시 여는 주소(lib/talk/search.ts TALK_SEARCH — 화면 규칙은 .mjs 라 값만 같게 적는다. 같은지는 scripts/rule-press-feel.test.ts 8 이 본다)
const TALK_SEARCH = { threadParam: "thread", threadNew: "new" };

const SAYS = ["홈페이지 만들 수 있어?", "로고 만들어 줘", "명함도 만들어 줘"];
const SHORT = "보내지 못했어요.";
const BAND_WIDTHS = [320, 375, 430];
const CONSENT_SCREEN = "/plan/my/ai-consent";

export default async function pressFeelSpacing({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 누름 · 간격 · 정렬 · ${text}`);
  const shots = process.env.PRESS_FEEL_SHOTS;
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }).catch(() => {}); };
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const say = async (text) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.select()); await page.keyboard.press("Backspace"); await box.type(text, { delay: 1 }); await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click()); };
  const consent = (method) => page.evaluate(`${method === "DELETE" ? `fetch("/api/consent/ai", { method: "DELETE" })` : `fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`}.then(r => r.ok)`).catch(() => false);
  const path = () => { try { return new URL(page.url()).pathname; } catch { return ""; } };
  const height = 812;
  const PRESS = Number(mv("tokens/motion.press-dim.scalars.scale")), TURN = Number(mv("talk/bubble.turnGap")), BELOW = Number(mv("talk/receipt.below")), OUTER = Number(mv("mv5/bubbleGroup.outer")), BAND_H = Number(mv("talk/fail.band"));

  /**
   * 누른 동안 보이는 크기를 잰다 — 고른 것마다 화면 가운데로 옮기고, 누른 채(마우스 내림) 폭을 재고, 밖으로 옮겨 뗀다(눌림 · 이동은 일어나지 않는다).
   * 보이는 크기 = 누른 동안의 폭 ÷ 누르기 전 폭 = 표의 누름 값이어야 한다(전역 누름과 부품 누름이 겹치면 더 작아진다). picks = [고르는 말, 몇 개까지][] · least = 적어도 이만큼은 재야 한다
   */
  const pressScene = async (scene, picks, least) => {
    const targets = await page.evaluate((list) => {
      const usable = (el) => { const b = el.getBoundingClientRect(); return b.width > 8 && b.height > 8 && !el.disabled && getComputedStyle(el).pointerEvents !== "none" && getComputedStyle(el).visibility !== "hidden"; };
      const found = list.flatMap(([selector, max]) => [...document.querySelectorAll(selector)].filter(usable).slice(0, max));
      return [...new Set(found)].map((el, index) => { el.setAttribute("data-press-probe", String(index)); return { index, name: (el.getAttribute("aria-label") || el.innerText || el.tagName).trim().replace(/\s+/g, " ").slice(0, 16) }; });
    }, picks);
    const done = [];
    for (const target of targets) {
      // 누르기 바로 앞에 자리 · 폭을 다시 잰다(앞의 누름 · 옮김으로 화면이 움직였을 수 있다). 그 자리 맨 위에 그 요소(또는 그 안쪽)가 있을 때만 누른다
      const at = await page.evaluate((index) => {
        const el = document.querySelector(`[data-press-probe="${index}"]`);
        if (!el) return null;
        let b = el.getBoundingClientRect();
        if (b.top < 60 || b.bottom > innerHeight - 60) { el.scrollIntoView({ block: "center" }); b = el.getBoundingClientRect(); }
        const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2, hit = document.elementFromPoint(x, y);
        return { x, y, wide: b.width, onTop: Boolean(hit && (el === hit || el.contains(hit))) };
      }, target.index);
      if (!at?.onTop) continue;
      await page.mouse.move(at.x, at.y); await page.mouse.down(); await sleep(450);
      const pressed = await page.evaluate((index) => {
        const el = document.querySelector(`[data-press-probe="${index}"]`);
        return el ? { active: el.matches(":active"), wide: el.getBoundingClientRect().width, props: getComputedStyle(el).transitionProperty } : null;
      }, target.index);
      await page.mouse.move(2, 2); await page.mouse.up(); await sleep(350);
      if (!pressed || !pressed.active) { fail(`${scene}: 검사 못 함 — '${target.name}' 을 누른 상태로 만들지 못했어요`); continue; }
      const shown = pressed.wide / at.wide;
      done.push(`${target.name} ${shown.toFixed(3)}`);
      if (Math.abs(shown - PRESS) > 0.006) fail(`${scene}: '${target.name}' 을 누르면 ${shown.toFixed(3)}배가 돼요 — 표의 누름 값은 ${PRESS}(두 규칙이 겹쳤거나 줄어들지 않아요)`);
      if (!/(?:^|,\s*)(?:scale|all)(?:,|$)/.test(pressed.props)) fail(`${scene}: '${target.name}' 의 누름이 뚝 바뀌어요 — transition 에 scale 이 없어요(${pressed.props})`);
    }
    await page.evaluate(() => document.querySelectorAll("[data-press-probe]").forEach((el) => el.removeAttribute("data-press-probe")));
    if (done.length < least) fail(`${scene}: 검사 못 함 — 눌러 잰 것이 ${done.length}개뿐이에요(찾은 것 ${targets.length}개 · 적어도 ${least}개)`);
    if (shots) console.log(`누름(${scene}) ${done.length}/${targets.length}: ${done.join(" · ")}`);
  };

  /** 아이콘 옆(가로로 나란한 flex · grid 줄)에 놓인 글 가운데 두 줄을 넘는데 가운데 맞춤인 것 — 줄마다 따로 가운데로 가 아이콘과 어긋난다 */
  const centeredIconRows = () => page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const kids = [...el.children];
      if (kids.length < 2 || kids.length > 3) continue;
      const style = getComputedStyle(el);
      if (!/flex|grid/.test(style.display) || (style.display.includes("flex") && style.flexDirection.startsWith("column"))) continue;
      const icon = kids.find((kid) => kid.tagName.toLowerCase() === "svg");
      const text = kids.find((kid) => kid !== icon && kid.tagName.toLowerCase() !== "svg" && kid.innerText?.trim());
      if (!icon || !text) continue;
      const i = icon.getBoundingClientRect(), t = text.getBoundingClientRect();
      if (i.width < 8 || t.width < 8 || i.right > t.left + 1) continue;
      const line = Number.parseFloat(getComputedStyle(text).lineHeight) || 0;
      if (!line || t.height < line * 1.8) continue;
      if (getComputedStyle(text).textAlign === "center") out.push(`${String(el.className?.baseVal ?? el.className).split(/\s+/)[0] || el.tagName} '${text.innerText.trim().slice(0, 18)}…'`);
    }
    return out;
  });

  /** 띠 · 말풍선 간격을 화면에서 잰다 */
  const measure = () => page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const band = document.querySelector("[data-talk-band]"), span = band?.querySelector("span"), icon = band?.querySelector("svg"), link = band?.querySelector("[data-talk-band-link]");
    let bandOut = null;
    if (band && span && icon) {
      // 줄마다 왼쪽 시작점 — 글 노드의 줄 상자를 위끝으로 묶는다(링크는 글 끝에 이어진다)
      const range = document.createRange(); range.selectNodeContents(span);
      const rows = new Map();
      for (const rect of range.getClientRects()) { if (rect.width < 1) continue; const key = Math.round(rect.top / 4); const row = rows.get(key) ?? { left: Infinity, right: -Infinity, top: rect.top, bottom: rect.bottom }; row.left = Math.min(row.left, rect.left); row.right = Math.max(row.right, rect.right); rows.set(key, row); }
      const lines = [...rows.values()].sort((a, b) => a.top - b.top);
      const b = box(band), i = box(icon), first = lines[0];
      const above = link ? document.elementFromPoint((box(link).left + box(link).right) / 2, box(link).top - 9) : null;
      bandOut = {
        text: span.innerText.trim(), height: b.height, left: b.left, right: b.right, view: document.documentElement.clientWidth,
        lines: lines.map((row) => ({ left: row.left, right: row.right })), align: getComputedStyle(span).textAlign,
        iconMid: (i.top + i.bottom) / 2, firstMid: first ? (first.top + first.bottom) / 2 : null, iconLeft: i.left, iconRight: i.right,
        link: link ? { href: link.getAttribute("href"), text: link.innerText.trim(), inside: band.contains(link), wideHit: above === link } : null,
      };
    }
    const mine = [...document.querySelectorAll("[data-talk-thread] [data-side=me]")];
    const gaps = mine.map((row, index) => {
      const bubble = row.querySelector("[data-talk-bubble]"), receipt = row.querySelector("[data-talk-receipt]"), next = mine[index + 1]?.querySelector("[data-talk-bubble]");
      if (!bubble) return null;
      const style = getComputedStyle(bubble);
      return { receipt: receipt?.innerText.trim() ?? null, toReceipt: receipt ? box(receipt).top - box(bubble).bottom : null, toNext: receipt && next ? box(next).top - box(receipt).bottom : null, corners: [style.borderTopRightRadius, style.borderBottomRightRadius].map((value) => Number.parseFloat(value)) };
    }).filter(Boolean);
    return { band: bandOut, gaps };
  });

  // 동의하지 않은 손님으로 — 철회하고 대화 화면에 들어간다(동의 단계가 뜨면 [동의하지 않고 계속])
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("대화 화면이나 동의 단계", async () => path() === "/plan/talk" || path() === "/account/ai-consent", 60000).catch(() => null);
  await sleep(500);
  if (!(await consent("DELETE"))) { fail("검사 못 함: 동의 철회가 되지 않았어요"); return; }
  try {
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await until("대화 화면이나 동의 단계", async () => (await page.$("[data-talk-composer] textarea")) || (await page.$("[data-ai-consent-step=ask]")), 60000);
    if (await page.$("[data-ai-consent-step=ask]")) {
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-decline]")?.click());
      await until("'AI 없이' 안내", () => page.$("[data-ai-consent-step=declined]"), 15000);
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-continue]")?.click());
    }
    await until("입력칸", () => page.$("[data-talk-composer] textarea"), 60000);
    await sleep(1200);
    for (const [index, text] of SAYS.entries()) { await say(text); await until(`'${text}' 가 거절된다`, async () => (await page.$$("[data-talk-receipt]")).length > index && (await page.$("[data-talk-band]")), 20000); await sleep(300); }

    // ① ② ③ — 폭 셋에서
    for (const at of BAND_WIDTHS) {
      await page.setViewport({ width: at, height, isMobile: true, hasTouch: true });
      await sleep(500);
      const seen = await measure();
      const where = `${at}px 띠`;
      if (!seen.band) { fail(`${where}: 검사 못 함 — 거절 띠가 없어요`); continue; }
      const { band } = seen;
      if (band.lines.length < 2) fail(`${where}: 검사 못 함 — 동의 안내가 한 줄이에요(줄바꿈 장면이 아니에요)`);
      const lefts = band.lines.map((row) => row.left);
      if (Math.max(...lefts) - Math.min(...lefts) > 1) fail(`${where}: 줄마다 시작점이 달라요(${lefts.map(Math.round).join(" · ")}) — 넘친 글은 같은 왼쪽에서 시작해야 해요`);
      if (!["start", "left"].includes(band.align)) fail(`${where}: 글이 ${band.align} 맞춤이에요`);
      if (band.firstMid === null || Math.abs(band.iconMid - band.firstMid) > 1.5) fail(`${where}: 아이콘이 첫 줄 높이가 아니에요(아이콘 가운데 ${Math.round(band.iconMid)} · 첫 줄 가운데 ${Math.round(band.firstMid ?? -1)})`);
      if (band.iconRight > lefts[0] + 0.5) fail(`${where}: 아이콘이 글과 겹쳐요`);
      if (band.left < -0.5 || band.right > band.view + 0.5 || Math.max(...band.lines.map((row) => row.right)) > band.right + 0.5) fail(`${where}: 띠나 글이 화면 밖으로 넘쳐요`);
      if (!band.link) fail(`${where}: 동의 안 함 띠에 [동의하기] 링크가 없어요`);
      else {
        if (band.link.href !== CONSENT_SCREEN || band.link.text !== "동의하기" || !band.link.inside) fail(`${where}: 링크가 내 설정의 AI 동의 화면이 아니에요(${band.link.text} → ${band.link.href})`);
        if (!band.link.wideHit) fail(`${where}: 링크 누르는 자리가 글 높이뿐이에요(위아래로 넓혀야 해요)`);
      }
      const stacked = seen.gaps.filter((row) => row.receipt === "전송 안 됨");
      if (stacked.length < SAYS.length) fail(`${where}: 검사 못 함 — '전송 안 됨' 말풍선이 ${stacked.length}개뿐이에요`);
      for (const [index, row] of stacked.entries()) {
        if (row.toReceipt === null || Math.abs(row.toReceipt - BELOW) > 0.6) fail(`${at}px 상태 줄 ${index + 1}: 제 말풍선과의 사이가 실측(${BELOW})과 달라요(${row.toReceipt?.toFixed(1)})`);
        if (row.toNext !== null && !(row.toNext > (row.toReceipt ?? 0))) fail(`${at}px 상태 줄 ${index + 1}: 제 말풍선(${row.toReceipt?.toFixed(1)})보다 아래 말풍선(${row.toNext.toFixed(1)})에 더 붙어 있어요`);
        if (row.toNext !== null && Math.abs(row.toNext - TURN) > 0.6) fail(`${at}px 상태 줄 ${index + 1}: 다음 말풍선과의 사이가 쪽 바뀜 간격(${TURN})이 아니에요(${row.toNext.toFixed(1)})`);
        if (row.corners.some((value) => Math.abs(value - OUTER) > 0.5)) fail(`${at}px 상태 줄 ${index + 1}: 상태 줄을 사이에 둔 말풍선의 모서리를 이었어요(${row.corners.join(" · ")})`);
      }
      for (const found of await centeredIconRows()) fail(`${where}: 아이콘 옆 글이 두 줄을 넘는데 가운데 맞춤이에요 — ${found}`);
      await shot(`band-receipt-${at}`);
      if (at === width) await check(page, "자율 채팅(동의 안 함 띠 · 못 보낸 말 셋)", width);
    }
    await page.setViewport({ width, height, isMobile: true, hasTouch: true });
    await sleep(300);

    // ④ 한 줄 띠는 그대로 — 같은 띠의 글만 잠깐 짧게 바꿔(지금 띠 글은 휴대폰 폭에서 모두 두 줄 넘는다) 높이 실측 · 아이콘 + 글 덩어리 가운데를 잰다. 재고 나서 글을 되돌린다
    const kept = await page.evaluate((short) => { const node = document.querySelector("[data-talk-band] span")?.firstChild; if (!node || node.nodeType !== Node.TEXT_NODE) return null; const text = node.textContent; node.textContent = short; return text; }, SHORT);
    if (kept === null) fail("검사 못 함: 띠 글을 찾지 못했어요");
    else {
      await sleep(150);
      const { band } = await measure();
      await page.evaluate((text) => { const node = document.querySelector("[data-talk-band] span")?.firstChild; if (node) node.textContent = text; }, kept);
      if (!band || band.lines.length !== 1) fail(`검사 못 함: 짧은 글인데 띠가 ${band?.lines.length ?? 0}줄이에요`);
      else {
        if (Math.abs(band.height - BAND_H) > 0.6) fail(`한 줄 띠 높이가 실측(${BAND_H})과 달라요(${band.height.toFixed(1)})`);
        const leftRoom = band.iconLeft - band.left, rightRoom = band.right - band.lines[0].right;
        if (Math.abs(leftRoom - rightRoom) > 1.5) fail(`한 줄 띠의 아이콘 + 글이 가운데가 아니에요(왼쪽 ${leftRoom.toFixed(1)} · 오른쪽 ${rightRoom.toFixed(1)})`);
        if (band.firstMid === null || Math.abs(band.iconMid - band.firstMid) > 1.5) fail("한 줄 띠의 아이콘이 글 높이 가운데가 아니에요");
      }
    }

    // ⑤ 누르는 것은 표의 크기로 한 번만 — 대화 안 단추 · 입력창 단추 · 탭 줄 · 띠 링크
    const touch = await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches);
    if (!touch) fail("검사 못 함: 터치 화면으로 열리지 않았어요(전역 누름 규칙이 걸리지 않아요)");
    // 입력칸에 초점이 있으면 탭 줄이 숨는다 — 초점을 빼고 화면이 자리 잡은 뒤 고른다
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await sleep(400);
    await pressScene("대화 화면", [["[data-talk-thread] button", 2], ["[data-talk-composer] button:not([type=submit])", 1], ["[data-talk-tabs] a[href]", 2], ["[data-talk-band-link]", 1]], 4);
    if (path() !== "/plan/talk") fail(`누른 채 재다가 화면이 바뀌었어요(${path()})`);
  } finally {
    // 다음 규칙을 위해 다시 동의해 둔다
    await consent("POST");
  }

  // ③ 동의한 뒤 다시 열면 — '동의하지 않아' 띠가 다시 뜨지 않는다(못 보낸 말은 남는다). 같은 대화(사업 전 대화)를 다시 연다 — 그냥 /plan/talk 는 마지막 사업 대화로 간다
  await page.goto(`${BASE}/plan/talk?${TALK_SEARCH.threadParam}=${TALK_SEARCH.threadNew}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea"), 60000).catch(() => null);
  await sleep(2500);
  const after = await page.evaluate(() => ({ band: document.querySelector("[data-talk-band]")?.innerText.trim() ?? "", unsent: [...document.querySelectorAll("[data-talk-receipt]")].filter((el) => el.innerText.trim() === "전송 안 됨").length, here: location.pathname }));
  if (after.here !== "/plan/talk") { fail(`검사 못 함: 동의한 뒤 대화 화면이 열리지 않았어요(${after.here})`); return; }
  const tabPaths = await page.evaluate(() => [...document.querySelectorAll("[data-talk-tabs] a[href]")].map((a) => a.getAttribute("href")).filter((href) => href?.startsWith("/")));
  if (after.unsent < SAYS.length) fail(`검사 못 함: 다시 연 화면에 못 보낸 말이 ${after.unsent}개뿐이에요(같은 대화가 아니에요)`);
  if (/동의/.test(after.band)) fail(`동의한 뒤 다시 열었는데 '동의하지 않아' 띠가 그대로예요('${after.band.slice(0, 24)}…')`);

  // ⑤ 이어서 — 카드 미리보기(/dev/talk-cards · 값은 가짜)의 알약 단추 · 비교 카드 줄 · 승인 카드 단추도 같은 크기로 한 번만 줄어든다
  await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("카드 미리보기", () => page.$("[data-talk-cards-preview] [data-talk-pill]"), 60000).catch(() => null);
  await sleep(1200);
  await pressScene("카드 미리보기", [["[data-talk-pill]", 3], ["a[data-talk-compare-item]", 2], ["[data-talk-compare-all-open]", 1], ["[data-agent-approval] button", 2]], 5);

  // ① 이어서 — 주요 화면 전체에서: 아이콘 옆 글이 두 줄을 넘으면 가운데 맞춤이 아니다(가장 좁은 폭에서 — 줄이 가장 많이 넘친다)
  if (tabPaths.length < 4) fail(`검사 못 함: 탭 화면 주소를 ${tabPaths.length}개밖에 찾지 못했어요`);
  await page.setViewport({ width: BAND_WIDTHS[0], height, isMobile: true, hasTouch: true });
  for (const at of [...new Set([...tabPaths, "/dev/talk-cards", "/dev/notice-frames"])]) {
    await page.goto(`${BASE}${at}`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
    await sleep(1500);
    for (const found of await centeredIconRows().catch(() => [])) fail(`${at}(${BAND_WIDTHS[0]}px): 아이콘 옆 글이 두 줄을 넘는데 가운데 맞춤이에요 — ${found}`);
  }
  await page.setViewport({ width, height, isMobile: true, hasTouch: true });
}
