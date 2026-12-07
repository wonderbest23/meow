/*
 * 화면 규칙 talk-big-text — 375px · 글자 200%에서 로그인 · 대화 화면이 잘리거나 넘치지 않는다(2026-12-07 사이트 점검 A-61 · 62).
 *   a) 로그인: 링크 '회원가입' · '비밀번호 재설정'이 낱말 가운데서 끊기지 않는다(한 낱말 = 한 줄) · SNS 단추 글이 단추 밖으로 넘치지 않는다 · 화면 폭을 넘지 않는다
 *   b) 대화: 빈 입력창은 한 줄 칸(data-multi 없음) · [+] 가 입력칸과 같은 줄 · 입력줄이 화면 폭을 넘지 않는다
 *   c) 대화 [+] 메뉴 글자도 커진다(뿌리 글자를 따라 — px 고정이면 그대로였다)
 * 소스 쪽 규칙 시험: scripts/rule-talk-text-scales.test.ts
 */
const LOGIN = `(() => {
  const out = [], vw = document.documentElement.clientWidth;
  const inside = (el, name) => { const r = el.getBoundingClientRect(); if (r.left < -0.5 || r.right > vw + 0.5) out.push(name + " 이 화면 폭을 넘어요"); };
  const links = [...document.querySelectorAll('nav[aria-label="계정 메뉴"] > *')];
  if (!links.length) out.push("계정 메뉴 링크가 없어요");
  for (const link of links) {
    const name = link.textContent.trim();
    inside(link, "'" + name + "'");
    for (const word of name.split(/\\s+/).filter(Boolean)) {
      const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.data.indexOf(word);
        if (at < 0) continue;
        const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + word.length);
        const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (lines.size > 1) out.push("'" + word + "' 이 낱말 가운데서 줄이 끊겨요");
        break;
      }
    }
  }
  const sns = [...document.querySelectorAll('section[aria-label="SNS 간편 로그인"] :is(button, div[class*="google"])')];
  if (!sns.length) out.push("SNS 단추가 없어요");
  for (const button of sns) {
    const name = (button.textContent || "").trim() || "SNS 단추", box = button.getBoundingClientRect();
    inside(button, "'" + name + "'");
    for (const label of button.querySelectorAll('[class*="snsLabel"]')) {
      const r = label.getBoundingClientRect();
      if (r.width && (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)) out.push("'" + name + "' 단추 글이 단추 밖으로 넘쳐요");
    }
  }
  return out;
})()`;

const TALK = `(() => {
  const out = [], vw = document.documentElement.clientWidth;
  const form = document.querySelector("[data-talk-composer]"), box = form && form.querySelector("textarea"), plus = form && form.querySelector('button[aria-label="첨부"]');
  if (!form || !box || !plus) return ["입력줄이 없어요"];
  if (box.value === "" && form.hasAttribute("data-multi")) out.push("빈 입력창인데 여러 줄 칸으로 바뀌었어요([+] 가 아래 줄로 밀려요)");
  const t = box.getBoundingClientRect(), p = plus.getBoundingClientRect(), f = form.getBoundingClientRect();
  if (p.bottom <= t.top + 0.5 || p.top >= t.bottom - 0.5) out.push("[+] 가 입력칸과 다른 줄에 있어요");
  if (f.left < -0.5 || f.right > vw + 0.5) out.push("입력줄이 화면 폭을 넘어요");
  return out;
})()`;

/** 글자 배율 — 200% */
const BIG = 2;

export default async function talkBigText({ page: shared, BASE, width, mobile, violations, sleep }) {
  if (!mobile || width > 400) return;
  const fail = (where, text) => violations.push(`${width}px · 글자 200% · ${where} · ${text}`);
  const scale = async (page, k) => { await page.evaluate(`document.documentElement.style.fontSize = (${k} * 16) + "px"`); await sleep(400); };

  // a) 로그인 — 깨끗한 맥락(로그인 전)
  const browser = shared.browser?.();
  const context = browser?.createBrowserContext ? await browser.createBrowserContext() : null;
  if (context) {
    const page = await context.newPage();
    try {
      await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.96.${width % 250}.2` });
      await page.goto(`${BASE}/account`, { waitUntil: "networkidle2", timeout: 120000 });
      await sleep(800);
      await scale(page, BIG);
      for (const line of await page.evaluate(LOGIN)) fail("로그인", line);
    } catch (error) { fail("로그인", `검사 못 함: ${String(error?.message ?? error).slice(0, 120)}`); }
    finally { await context.close().catch(() => {}); }
  }

  // b) c) 대화 — 로그인 · AI 동의 뒤
  const page = shared;
  let big = null;
  try {
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 });
    await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
    const ready = async () => { const end = Date.now() + 60000; while (!(await page.$("[data-talk-composer] textarea"))) { if (Date.now() > end) return false; await sleep(200); } await sleep(1200); return true; };
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    if (!(await ready())) { fail("대화", "검사 못 함: 입력칸이 없어요"); return; }
    const base = await page.evaluate(`(() => { const el = document.querySelector("[data-talk-composer] textarea"); return parseFloat(getComputedStyle(el).fontSize); })()`);
    // 큰 글씨로 '처음부터' 연다(기기 설정이 큰 손님 — 화면이 그려진 뒤 키우면 입력창 한 줄 판단이 다시 돌지 않아 재현되지 않는다)
    big = await page.evaluateOnNewDocument((size) => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = size; }); try { document.documentElement.style.fontSize = size; } catch {} }, `${BIG * 16}px`);
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    if (!(await ready())) { fail("대화", "검사 못 함: 큰 글씨에서 입력칸이 없어요"); return; }
    for (const line of await page.evaluate(TALK)) fail("대화 입력줄", line);
    const grew = await page.evaluate(`parseFloat(getComputedStyle(document.querySelector("[data-talk-composer] textarea")).fontSize)`);
    if (!(grew >= base * 1.9)) fail("대화 입력줄", `입력칸 글자가 커지지 않아요(${base} → ${grew})`);
    await page.evaluate(`document.querySelector('[data-talk-composer] button[aria-label="첨부"]')?.click()`);
    await sleep(500);
    const menu = await page.evaluate(`(() => { const items = [...document.querySelectorAll("[data-talk-attach] :is(a, button)")]; return items.map((el) => ({ name: el.textContent.trim(), size: parseFloat(getComputedStyle(el).fontSize), over: el.scrollWidth > el.clientWidth + 1, right: el.getBoundingClientRect().right })); })()`);
    if (!menu.length) fail("[+] 메뉴", "검사 못 함: 메뉴가 열리지 않았어요");
    const vw = await page.evaluate("document.documentElement.clientWidth");
    for (const item of menu) {
      if (!(item.size >= 2 * 15 * 0.9)) fail("[+] 메뉴", `'${item.name}' 글자가 커지지 않아요(${item.size}px)`);
      if (item.over) fail("[+] 메뉴", `'${item.name}' 글이 잘려요`);
      if (item.right > vw + 0.5) fail("[+] 메뉴", `'${item.name}' 이 화면 폭을 넘어요`);
    }
  } catch (error) { fail("대화", `검사 못 함: ${String(error?.message ?? error).slice(0, 120)}`); }
  finally {
    if (big) await page.removeScriptToEvaluateOnNewDocument(big.identifier).catch(() => {});
    await page.evaluate(`document.documentElement.style.fontSize = ""`).catch(() => {});
  }
}
