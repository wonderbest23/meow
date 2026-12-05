/*
 * 화면 규칙 hero-lens — 새 소개 화면 첫 화면의 블랙홀 렌즈(components/intro-site/hero-lens.tsx). 휴대폰 폭(375)에서 운영과 같은 빌드로 잰다.
 * 소스 쪽 규칙(대체 길 · z 순서 · 멈춤 고리 · 셈)은 scripts/hero-lens.test.ts.
 *   b) 375 가로 넘침 없음(쉬는 때 · 끄는 중) — check + 캔버스가 판 밖으로 나가지 않음
 *   c) 제목 · 부제 · 아래 화살표 · 출처(· 떠 있는 상담 단추가 보이면 그것도)는 캔버스 위 — 그 자리를 찍으면 캔버스가 아니라 그 요소가 잡힌다 · 캔버스 pointer-events: none
 *   끌기  왼쪽으로 끄는 동안 data-lens="active"(WebGL 이 있는 창에서) · 떼면 3초 안에 "rest"(투명 → 영상 그대로) · 화살표를 눌러도 렌즈가 켜지지 않는다
 *   a) 움직임 줄이기면 data-lens="off" · 영상은 그대로 보임(투명 아님 · 숨김 아님)
 */
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

const STATE = `(() => {
  const c = document.querySelector("[data-intro-tone=clear] canvas"), v = document.querySelector("[data-intro-tone=clear] video");
  if (!c) return null;
  const f = c.parentElement.getBoundingClientRect(), b = c.getBoundingClientRect(), vs = v && getComputedStyle(v);
  return { lens: c.dataset.lens, pe: getComputedStyle(c).pointerEvents, op: getComputedStyle(c).opacity,
    inside: b.left >= f.left - 0.5 && b.right <= f.right + 0.5 && b.top >= f.top - 0.5 && b.bottom <= f.bottom + 0.5,
    video: v ? { op: vs.opacity, vis: vs.visibility, disp: vs.display, w: Math.round(v.getBoundingClientRect().width) } : null,
    frame: { x: f.left, y: f.top, w: f.width, h: f.height }, sw: document.documentElement.scrollWidth, iw: innerWidth };
})()`;

/* 글 · 단추 · 출처가 캔버스 위인가 — 그 요소 가운데를 찍어 본다 */
const ON_TOP = `(() => {
  const frame = document.querySelector("[data-intro-tone=clear]").firstElementChild, out = [];
  const items = [["제목", frame.querySelector("h1")], ["부제", frame.querySelector("h1 + p")], ["아래 화살표", frame.querySelector("a[href='#intro']")], ["출처", [...frame.querySelectorAll("p")].find(p => /NASA/.test(p.textContent))]];
  const support = document.querySelector(".support-chat-toggle");
  if (support && support.getBoundingClientRect().width > 0 && getComputedStyle(support).visibility !== "hidden") items.push(["상담 단추", support]);
  for (const [name, el] of items) {
    if (!el) { out.push(name + " 없음"); continue; }
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (y < 0 || y > innerHeight) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(el === hit || el.contains(hit))) out.push(name + " 자리를 찍으면 " + (hit ? hit.tagName.toLowerCase() + (hit.className ? "." + String(hit.className).split(" ")[0] : "") : "아무것도 없음") + " 가 잡혀요");
  }
  return out;
})()`;

export default async function heroLens({ page, BASE, width, mobile, check, violations, sleep = sleepMs }) {
  if (!mobile) return;
  if (typeof page.waitForSelector !== "function" || !page.mouse) return;
  const at = `${width}px · 첫 화면 블랙홀 렌즈`;
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
  try {
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-intro-site]", { timeout: 20000 }).catch(() => {});
    if (!(await page.$("[data-intro-site]"))) { violations.push(`${at} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 새 소개 화면이 없어요`); return; }
    await sleep(1200);
    let s = await page.evaluate(STATE);
    if (!s) { violations.push(`${at} · 첫 화면 판 안에 렌즈 캔버스가 없어요`); return; }
    if (s.pe !== "none") violations.push(`${at} · 캔버스가 누르기를 가로채요(pointer-events: ${s.pe})`);
    if (!s.inside) violations.push(`${at} · 캔버스가 첫 화면 판 밖으로 나가요`);
    if (!["rest", "off"].includes(s.lens) || s.op !== "0") violations.push(`${at} · 누르기 전인데 렌즈가 켜져 있어요(${s.lens} · 진하기 ${s.op})`);
    if (!s.video || s.video.op !== "1" || s.video.vis !== "visible" || s.video.disp === "none" || s.video.w < 100) violations.push(`${at} · 첫 화면 영상이 보이지 않아요(${JSON.stringify(s.video)})`);
    for (const item of await page.evaluate(ON_TOP)) violations.push(`${at} · ${item}`);
    await check(page, "첫 화면 블랙홀(쉬는 때)", width);

    // 화살표를 눌러도 렌즈는 켜지지 않는다(링크에서 시작한 누르기는 건너뜀) — 누르기만 하고 떼지 않은 채로 본다
    const chev = await page.evaluate(`(() => { const r = document.querySelector("[data-intro-tone=clear] a[href='#intro']").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await page.mouse.move(chev.x, chev.y); await page.mouse.down(); await sleep(250);
    const onChevron = (await page.evaluate(STATE)).lens;
    await page.mouse.up(); await page.evaluate(`window.scrollTo(0, 0)`); await sleep(600);
    if (onChevron === "active") violations.push(`${at} · 아래 화살표를 눌렀는데 렌즈가 켜졌어요(링크 누르기를 렌즈가 가져감)`);

    // 끌기 — 블랙홀 자리에서 왼쪽 아래로
    s = await page.evaluate(STATE);
    const cx = s.frame.x + s.frame.w * 0.5, cy = s.frame.y + s.frame.h * 0.46;
    await page.mouse.move(cx, cy); await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(cx - (s.frame.w * 0.3) * i / 12, cy + 40 * i / 12); await sleep(30); }
    await sleep(500);
    const dragging = await page.evaluate(STATE);
    if (s.lens === "off") {
      // WebGL 이 없는 창 — 대체 길: 끌어도 투명 · 영상 그대로
      if (dragging.lens !== "off" || dragging.op !== "0") violations.push(`${at} · WebGL 이 없는데 렌즈가 그려져요(${dragging.lens})`);
    } else if (dragging.lens !== "active" || dragging.op !== "1") violations.push(`${at} · 끌고 있는데 렌즈가 켜지지 않아요(${dragging.lens} · 진하기 ${dragging.op})`);
    if (dragging.sw > dragging.iw + 1) violations.push(`${at} · 끄는 중 가로 넘침 ${dragging.sw} > ${dragging.iw}`);
    for (const item of await page.evaluate(ON_TOP)) violations.push(`${at} · 끄는 중: ${item}`);
    await page.mouse.up();
    let back = null;
    for (let i = 0; i < 30; i++) { await sleep(100); back = await page.evaluate(STATE); if (back.lens !== "active") break; }
    if (s.lens !== "off" && (back.lens !== "rest" || back.op !== "0")) violations.push(`${at} · 손을 뗐는데 3초 안에 블랙홀 자리로 돌아와 쉬지 않아요(${back.lens} · 진하기 ${back.op})`);

    // 움직임 줄이기 — 그리지 않고 영상 그대로
    if (typeof page.emulateMediaFeatures === "function") {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-intro-tone=clear] canvas", { timeout: 20000 }).catch(() => {});
      await sleep(800);
      const reduced = await page.evaluate(STATE);
      if (!reduced || reduced.lens !== "off" || reduced.op !== "0") violations.push(`${at} · 움직임 줄이기인데 렌즈가 꺼지지 않아요(${reduced?.lens})`);
      if (!reduced?.video || reduced.video.vis !== "visible" || reduced.video.disp === "none" || reduced.video.op !== "1") violations.push(`${at} · 움직임 줄이기에서 첫 화면 영상(정지 그림)이 사라졌어요`);
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    }
  } finally {
    await page.evaluate(`document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
  }
}
