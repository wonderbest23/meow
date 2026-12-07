/*
 * 화면 규칙 big-text-settings — 375px 휴대폰 폭 · 뿌리 글자 200%(큰 글씨)에서 내 설정 쪽 화면이 옆으로 넘치거나 겹치지 않는다(줄바꿈은 괜찮다).
 * 까닭(2026-12-07 사이트 점검 C-43 · 44 · 45): 문의 화면 '문의하기 / 문의 내역' 알약 묶음이 화면 밖으로 잘림, 약관 화면 문서 탭 · 제목이 오른쪽에서 잘림,
 *   '어디까지 알아서 할까요' 단계 이름 셋이 서로 겹침. 소스 쪽 규칙은 scripts/site-check-doors.test.ts 6).
 * 화면마다 1배 · 2배로 잰다:
 *   a) 문서가 옆으로 넘치지 않는다(scrollWidth ≤ 창 폭)
 *   b) 보이는 글 · 단추 · 링크가 창 오른쪽 · 왼쪽 밖으로 나가지 않는다
 *   c) 단계 이름(data-autonomy-option)끼리 상자가 겹치지 않는다
 */
const SCREENS = [
  { path: "/plan/my/autonomy", name: "어디까지 알아서 할까요" },
  { path: "/account/support", name: "문의 · 문제 알리기" },
  { path: "/plan/info?doc=business", name: "약관(앱 안)" },
  { path: "/terms", name: "이용약관(바깥)" },
  { path: "/business-info", name: "사업자 정보(바깥)" },
];

const MEASURE = `(() => {
  const out = [], w = window.innerWidth;
  if (document.documentElement.scrollWidth > w + 1) out.push("문서가 옆으로 넘쳐요(" + document.documentElement.scrollWidth + " > " + w + ")");
  const seen = new Set();
  for (const el of document.querySelectorAll("main a, main button, main h1, main h2, main p, main li, main span, main label, main nav")) {
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || el.closest("[aria-hidden=true]") && !el.closest("[data-autonomy-option]")) continue;
    if (el.closest("[style*='overflow-x'], [data-scroll-x]")) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.right > w + 1 || r.left < -1) {
      const name = (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 24);
      if (!seen.has(name)) { seen.add(name); out.push("'" + name + "' 이(가) 화면 밖으로 나가요(" + Math.round(r.left) + "~" + Math.round(r.right) + ")"); }
    }
  }
  const stops = [...document.querySelectorAll("[data-autonomy-option]")].map((el) => ({ name: el.textContent.trim(), r: el.getBoundingClientRect() }));
  for (let i = 0; i < stops.length; i += 1) for (let j = i + 1; j < stops.length; j += 1) {
    const a = stops[i].r, b = stops[j].r;
    if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) out.push("단계 이름 '" + stops[i].name + "' · '" + stops[j].name + "' 이 겹쳐요");
  }
  return out.slice(0, 6);
})()`;

export default async function bigTextSettings({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || width !== 375) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fmy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  try {
    for (const screen of SCREENS) {
      const res = await page.goto(`${BASE}${screen.path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() >= 400) { violations.push(`${width}px · ${screen.name} · 화면이 열리지 않아요(${res?.status() ?? "응답 없음"})`); continue; }
      await sleep(800);
      for (const scale of [1, 2]) {
        await page.evaluate(`document.documentElement.style.fontSize = "${scale * 100}%"`);
        await sleep(300);
        for (const line of await page.evaluate(MEASURE)) violations.push(`${width}px · ${screen.name}(글씨 ${scale}배) · ${line}`);
      }
      await page.evaluate(`document.documentElement.style.fontSize = ""`);
    }
  } finally { await page.evaluate(`document.documentElement.style.fontSize = ""`).catch(() => {}); }
}
