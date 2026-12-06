/*
 * 직원 연결 2단계 · 업무 가르치기(lib/staff-learn · 스위치 STAFF_LEARN_ENABLED, 기본 꺼짐) — 휴대폰 폭. 소스 쪽 규칙: scripts/staff-learn.test.ts 마)
 *   · 스위치가 꺼져 있으면 사람 탭에 입구가 없고, 가르치기 주소 · 초안 주소는 없는 화면(notFound — 화면이 그려지지 않는다)
 *   · 스위치가 켜진 미리보기(서버가 STAFF_LEARN_ENABLED=1 로 떠 있을 때)면 사람 탭 입구 → 가르치기 화면의 시작 칸 · 목록이 화면 폭을 넘지 않는다(375 · 412)
 * 서버 브라우저(작업 서버) · 실제 AI 는 부르지 않는다 — [보여 주기 시작]은 누르지 않는다.
 */
export default async function staffLearn({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  const say = (width, what) => violations.push(`${width}px · 업무 가르치기 · ${what}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fpeople`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const people = await page.waitForSelector("[data-people]", { timeout: 20000 }).then(() => true).catch(() => false);
  if (!people) return; // 합성 로그인이 없는 서버 — 이 규칙을 돌 수 없다
  const width = await page.evaluate("document.documentElement.clientWidth");
  const entry = await page.evaluate(`Boolean(document.querySelector("[data-staff-learn-entry]"))`);
  await page.goto(`${BASE}/plan/people/learn`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await sleep(500);
  const screen = await page.evaluate(`Boolean(document.querySelector("[data-staff-learn]"))`).catch(() => false);
  // 입구와 화면은 같은 판정 — 하나만 보이면 문이 어긋났다
  if (entry !== screen) { say(width, `입구(${entry})와 가르치기 화면(${screen})이 어긋나요`); return; }
  // 없는 초안 번호는 언제나 없는 화면
  await page.goto(`${BASE}/plan/people/learn/not-a-uuid`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await sleep(500);
  if (await page.evaluate(`Boolean(document.querySelector("[data-staff-learn-item-screen]"))`).catch(() => false)) say(width, "모양이 틀린 번호인데 초안 화면이 열려요");
  if (!screen) return; // 꺼짐(기본) — 입구 · 화면 모두 없다

  for (const size of [375, 412]) {
    await page.setViewport({ width: size, height: 860, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/plan/people/learn`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-staff-learn-start]", { timeout: 20000 }).then(() => true).catch(() => false))) { say(size, "시작 칸이 없어요"); continue; }
    await check(page, `업무 가르치기(${size})`, size);
    const over = await page.evaluate(`(() => { const box = document.querySelector("[data-staff-learn]"); const limit = document.documentElement.clientWidth + 0.5; return [...box.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > limit || r.left < -0.5); }).slice(0, 3).map((el) => String(el.className || el.tagName)); })()`);
    if (over.length) say(size, `화면 폭을 넘는 것: ${over.join(", ")}`);
    // 칸 두 개(업무 이름 · 시작 주소)가 다 보인다 — 글자 크기 · 대비는 공통 check 가 잰다
    const fields = await page.evaluate(`["[data-staff-learn-name]", "[data-staff-learn-site]"].filter((sel) => { const el = document.querySelector(sel); return !el || el.getBoundingClientRect().width === 0; })`);
    if (fields.length) say(size, `보이지 않는 칸: ${fields.join(", ")}`);
  }
}
