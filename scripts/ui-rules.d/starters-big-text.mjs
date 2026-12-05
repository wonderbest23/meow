/*
 * 화면 규칙 starters-big-text — 첫 화면(로그인 전) 입력 카드의 시작 단추(예시 칩)가 큰 글씨에서도 보내기(↑) 단추와 겹치지 않는다.
 * 까닭(2026-12-05 모의 기기 점검): 아이폰 큰 글씨(Dynamic Type XXXL)에서 세 번째 칩 '아직 없어요'가 보내기 단추 밑으로 들어갔다.
 *   칩이 줄바꿈 없이(nowrap · flex 0 0 auto) 한 줄로만 놓여 카드 폭을 넘었다.
 * 375px 휴대폰 폭에서 글씨 1 · 1.3 · 1.6배(뿌리 글자 크기)로 잰다:
 *   a) 어떤 칩도 보내기 단추와 상자가 겹치지 않는다
 *   b) 칩 · 보내기 단추가 입력 카드 밖으로 나가지 않는다
 *   c) 칩 글씨가 칩 안에서 잘리지 않는다(scrollWidth/Height ≤ 상자)
 *   d) 보통 글씨(1배)에서는 칩 셋이 한 줄 — 큰 글씨 대비가 보통 화면을 두 줄로 만들지 않는다
 */
const MEASURE = (scale) => `(() => {
  const form = document.querySelector('form[aria-label="사업 아이디어로 대화 시작"]');
  if (!form) return null;
  const send = form.querySelector('button[type="submit"]');
  const chips = [...form.querySelectorAll('[data-home-starters] button')];
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const card = box(form), s = send && box(send);
  const out = [];
  if (!s) out.push("보내기 단추가 없어요");
  if (!chips.length) out.push("시작 단추가 없어요");
  for (const chip of chips) {
    const c = box(chip), name = chip.textContent.trim();
    if (s && c.l < s.r - 0.5 && c.r > s.l + 0.5 && c.t < s.b - 0.5 && c.b > s.t + 0.5) out.push("'" + name + "' 칩이 보내기 단추와 겹쳐요");
    if (c.l < card.l - 0.5 || c.r > card.r + 0.5) out.push("'" + name + "' 칩이 입력 카드 밖으로 나가요");
    if (chip.scrollWidth > chip.clientWidth + 1 || chip.scrollHeight > chip.clientHeight + 1) out.push("'" + name + "' 칩 글씨가 잘려요");
  }
  if (${scale} === 1 && new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size > 1) out.push("보통 글씨인데 칩이 두 줄로 나뉘어요");
  if (s && (s.l < card.l - 0.5 || s.r > card.r + 0.5)) out.push("보내기 단추가 입력 카드 밖으로 나가요");
  return out;
})()`;

/* 앞 규칙이 남긴 상태(로그인 · 시험 쿠키 syn_intro)를 피해 — 깨끗한 맥락(로그인 전 첫 화면)에서 잰다 */
export default async function startersBigText({ page: shared, BASE, width, mobile, violations, sleep }) {
  if (!mobile) return;
  const browser = shared.browser?.();
  const context = browser?.createBrowserContext ? await browser.createBrowserContext() : null;
  const page = context ? await context.newPage() : shared;
  try {
    if (context) {
      await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
      await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${width % 250}.1` });
    }
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
    await sleep(1200);
    const base = await page.evaluate(`parseFloat(getComputedStyle(document.documentElement).fontSize) || 16`);
    for (const scale of [1, 1.3, 1.6]) {
      await page.evaluate(`document.documentElement.style.fontSize = "${base * scale}px"`);
      await sleep(300);
      const found = await page.evaluate(MEASURE(scale));
      if (found === null) { violations.push(`${width}px · 첫 화면 시작 단추(글씨 ${scale}배) · 검사 못 함: 입력 카드가 없어요`); break; }
      for (const line of found) violations.push(`${width}px · 첫 화면 시작 단추(글씨 ${scale}배) · ${line}`);
    }
  } finally {
    if (context) await context.close().catch(() => {});
    else await page.evaluate(`document.documentElement.style.fontSize = ""`).catch(() => {});
  }
}
