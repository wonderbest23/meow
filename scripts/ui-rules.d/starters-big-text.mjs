/*
 * 화면 규칙 starters-big-text — 첫 화면(로그인 전) 입력 카드가 큰 글씨에서도 겹치지 않는다.
 * 까닭(2026-12-05 모의 기기 점검): 아이폰 큰 글씨(Dynamic Type XXXL)에서 세 번째 칩 '아직 없어요'가 보내기 단추 밑으로 들어갔다.
 *   이어서(같은 날 검토) 2배 글씨에서는 입력칸 예시 글(글자 치기)의 셋째 줄이 첫 칩 위로 내려왔다 — 입력칸 높이가 100px 로 고정이었다.
 * 375 · 360px 휴대폰 폭에서 글씨 1 · 1.3 · 1.6 · 2배(뿌리 글자 크기)로 잰다. 예시 글은 가장 긴 예시 문장을 다 친 상태로 놓고 잰다:
 *   a) 어떤 칩도 보내기 단추와 상자가 겹치지 않는다
 *   b) 칩 · 보내기 단추가 입력 카드 밖으로 나가지 않는다
 *   c) 칩 글씨가 칩 안에서 잘리지 않는다(scrollWidth/Height ≤ 상자)
 *   d) 375px 보통 글씨(1배)에서는 칩 셋이 한 줄 — 큰 글씨 대비가 보통 화면을 두 줄로 만들지 않는다(360px 은 줄바꿈 허용)
 *   e) 입력칸 글 · 예시 글이 입력칸 상자 안에 있고, 칩 · 보내기 단추와 겹치지 않는다
 *   예시 글이 보이기 전에는 재지 않는다 — 끝내 안 보이면 '검사 못 함' 위반(거짓 통과 없음)
 */
const TYPED = `(() => { const p = document.querySelector("#home-idea")?.parentElement?.querySelector('p[aria-hidden="true"]'); return Boolean(p && p.firstChild && p.firstChild.nodeType === Node.TEXT_NODE && p.textContent.trim()); })()`;
const LONGEST = "회사 근처에서 무인 김밥 가게를 해보고 싶어요.";
const MEASURE = (scale, width) => `(() => {
  const form = document.querySelector('form[aria-label="사업 아이디어로 대화 시작"]');
  if (!form) return null;
  const send = form.querySelector('button[type="submit"]');
  const chips = [...form.querySelectorAll('[data-home-starters] button')];
  const area = form.querySelector('#home-idea');
  const field = area && area.parentElement;
  const typing = field && field.querySelector('p[aria-hidden="true"]');
  // 예시 글이 없거나 비었으면 잴 것이 없다 — 통과로 넘기지 않고 '검사 못 함'(느린 CI 에서 글자 치기가 시작되기 전에 재면 거짓 통과)
  if (!typing || !typing.firstChild || typing.firstChild.nodeType !== Node.TEXT_NODE || !typing.textContent.trim()) return ["검사 못 함: 입력칸 예시 글(글자 치기)이 아직 없어요"];
  typing.firstChild.nodeValue = ${JSON.stringify(LONGEST)};
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const hit = (a, b) => a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;
  const card = box(form), s = send && box(send);
  const out = [];
  if (!s) out.push("보내기 단추가 없어요");
  if (!chips.length) out.push("시작 단추가 없어요");
  for (const chip of chips) {
    const c = box(chip), name = chip.textContent.trim();
    if (s && hit(c, s)) out.push("'" + name + "' 칩이 보내기 단추와 겹쳐요");
    if (c.l < card.l - 0.5 || c.r > card.r + 0.5) out.push("'" + name + "' 칩이 입력 카드 밖으로 나가요");
    if (chip.scrollWidth > chip.clientWidth + 1 || chip.scrollHeight > chip.clientHeight + 1) out.push("'" + name + "' 칩 글씨가 잘려요");
  }
  if (${scale} === 1 && ${width} === 375 && new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size > 1) out.push("보통 글씨인데 칩이 두 줄로 나뉘어요");
  if (s && (s.l < card.l - 0.5 || s.r > card.r + 0.5)) out.push("보내기 단추가 입력 카드 밖으로 나가요");
  if (field) {
    const f = box(field);
    for (const [name, el] of [["예시 글", typing], ["입력칸", area]]) {
      if (!el) continue;
      // 글이 차지한 자리 — 상자(예시 글은 입력칸에 겹쳐 그린 판이라 상자 크기가 입력칸과 같다)가 아니라 글 자체를 잰다
      const range = document.createRange(); range.selectNodeContents(el);
      const e = el === area ? box(el) : box(range);
      if (e.b > f.b + 0.5) out.push(name + "이 입력칸 상자 밖(아래)으로 나가요");
      for (const chip of chips) if (hit(e, box(chip))) { out.push(name + "이 '" + chip.textContent.trim() + "' 칩과 겹쳐요"); break; }
      if (s && hit(e, s)) out.push(name + "이 보내기 단추와 겹쳐요");
    }
  }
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
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.97.${width % 250}.1` });
    }
    for (const w of [width, 360]) {
      await page.setViewport({ width: w, height: 812, isMobile: true, hasTouch: true });
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
      await sleep(1200);
      const base = await page.evaluate(`parseFloat(getComputedStyle(document.documentElement).fontSize) || 16`);
      for (const scale of [1, 1.3, 1.6, 2]) {
        await page.evaluate(`document.documentElement.style.fontSize = "${base * scale}px"`);
        await sleep(300);
        // 예시 글이 한 글자라도 보일 때까지(최대 20초 — 글자 치기는 지웠다 다시 치므로 잴 때마다 기다린다)
        await page.waitForFunction(TYPED, { timeout: 20000 }).catch(() => {});
        const found = await page.evaluate(MEASURE(scale, w));
        if (found === null) { violations.push(`${w}px · 첫 화면 입력 카드(글씨 ${scale}배) · 검사 못 함: 입력 카드가 없어요`); break; }
        for (const line of found) violations.push(`${w}px · 첫 화면 입력 카드(글씨 ${scale}배) · ${line}`);
      }
      await page.evaluate(`document.documentElement.style.fontSize = ""`).catch(() => {});
    }
  } finally {
    if (context) await context.close().catch(() => {});
  }
}
