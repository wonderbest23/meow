/*
 * 화면 규칙 hero-swipe — 밀어 여는 첫 화면(components/intro-site/hero-swipe.tsx)을 진짜 손가락 누르기로 민다. 셈 · 소스 규칙은 scripts/hero-swipe.test.ts.
 *   a) 처음 온 사람: 닫힌 모습 · 가로 넘침 없음 · 글은 캔버스 위 · 살짝 밀면 돌아오고 화면이 딸려 스크롤되지 않는다
 *   b) 위로 밀면 펼쳐진다 — 둘째 제목 · 카드 셋 · 시작 단추가 보이고, 채운 단추는 화면에 하나. 제목 · 앞 카드 · 예시 글이 겹치지 않는다(보통 · 200% 글자 · 낮은 화면)
 *   c) 펼친 뒤에는 평소 화면 — 다시 밀면 아래로 스크롤된다
 *   d) 옆 카드를 누르면 떠나지 않고 앞으로 온다
 *   e) 다시 온 사람 · 움직임 줄이기: 닫힌 모습이 한 번도 비치지 않고 펼친 모습 · 제목과 시작 단추는 어느 장면에서도 흐려지지 않는다(2027-01-02 독립 대조: 올 때마다 .1 까지 흐려졌다) · 글쇠로도, 한 칸씩 천천히 돌린 휠로도 열린다
 *   f) 그래픽 장치가 없으면 정지 그림으로 같은 흐름 · 스크립트가 오지 않아도 제목이 보이고 스크롤된다
 */
const KEY = "oneul-hero-swiped";
const LOOK = `(() => {
  const f = document.querySelector("[data-swipe]"); if (!f) return null;
  const el = n => f.querySelector("[data-hero=" + n + "]"), r = n => { const b = (typeof n === "string" ? el(n) : n).getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
  const shown = n => { const s = getComputedStyle(el(n)); return s.visibility === "visible" && Number(s.opacity) > .9; };
  const canvas = el("sky"), cb = canvas.getBoundingClientRect(), fb = f.getBoundingClientRect();
  const solid = [...document.querySelectorAll("[data-intro-site] a, [data-intro-site] button")].filter(b => { const s = getComputedStyle(b), q = b.getBoundingClientRect(); return s.backgroundColor === "rgb(255, 255, 255)" && s.visibility === "visible" && Number(s.opacity) > .05 && q.bottom > 0 && q.top < innerHeight && q.width > 60 && !["homepage", "plan", "talk"].includes(b.dataset.hero); }).map(b => b.innerText.trim());
  const cards = ["homepage", "plan", "talk"].map(n => ({ n, z: Number(el(n).style.zIndex), op: Number(getComputedStyle(el(n)).opacity), ...r(n) }));
  const first = cards.slice().sort((a, b) => b.z - a.z)[0];
  return { swipe: f.dataset.swipe, sky: f.dataset.sky, y: scrollY, over: document.documentElement.scrollWidth - innerWidth, pe: getComputedStyle(canvas).pointerEvents,
    inside: cb.left >= fb.left - .5 && cb.right <= fb.right + .5 && cb.top >= fb.top - .5 && cb.bottom <= fb.bottom + .5,
    first: shown("first"), second: shown("second"), start: shown("start"), hint: shown("hint"), solid, cards, front: first.n, frontBox: first, secondBox: r("second"), startBox: r("start"), path: location.pathname };
})()`;
const HIT = name => `(() => { const e = document.querySelector("[data-hero=${name}]"), b = e.getBoundingClientRect(), h = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!h && (e === h || e.contains(h)); })()`;

export default async function heroSwipe({ page, BASE, width, mobile, check, violations, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  if (!mobile) return;
  if (typeof page.waitForSelector !== "function" || !page.touchscreen?.touchStart) return;
  const at = `${width}px · 밀어 여는 첫 화면`, say = text => violations.push(`${at} · ${text}`);
  const look = () => page.evaluate(LOOK);
  const until = async (ok, ms) => { let s = await look(); for (let t = 0; t < ms && !ok(s); t += 100) { await sleep(100); s = await look(); } return s; };
  /** seen — 전에 연 사람인가. 부품이 지나온 모습(wait → closed · open)을 모두 적는다 */
  const visit = async (seen, height = 812) => {
    await page.setViewport({ width, height, isMobile: true, hasTouch: true });
    await page.evaluate((key, on) => { if (on) localStorage.setItem(key, "1"); else localStorage.removeItem(key); }, KEY, seen);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-swipe]", { timeout: 20000 }).catch(() => {});
    return until(s => s && s.swipe !== "wait" && (s.sky !== "wait"), 5000);
  };
  const swipe = async (from, to, steps = 12, gap = 16) => {
    const h = await page.evaluate("innerHeight"), t = page.touchscreen;
    await t.touchStart(width / 2, h * from);
    for (let i = 1; i <= steps; i++) { await t.touchMove(width / 2, h * (from + (to - from) * i / steps)); await sleep(gap); }
    await t.touchEnd();
  };
  const apart = (s, where) => {
    const nose = 2;
    if (s.secondBox.b > s.frontBox.t + nose) say(`${where}: 제목 아래(${Math.round(s.secondBox.b)})와 앞 카드 위(${Math.round(s.frontBox.t)})가 겹쳐요`);
    if (s.frontBox.b > s.startBox.t + nose) say(`${where}: 앞 카드 아래(${Math.round(s.frontBox.b)})와 예시 글(${Math.round(s.startBox.t)})이 겹쳐요`);
  };
  /* 공통 넘침 검사는 오른쪽만 본다 — 카드는 양쪽 모두, 자리를 바꾼 뒤에도 */
  const within = (s, where) => { for (const c of s.cards) if (c.l < 0 || c.r > width) say(`${where}: ${c.n} 카드가 화면 밖으로 잘려요(${Math.round(c.l)} ~ ${Math.round(c.r)} / ${width})`); };
  const isOpen = s => s?.swipe === "open" && s.second && s.start && s.cards.every(c => c.op > .95);

  const marks = await page.evaluateOnNewDocument(`window.__swipes = []; new MutationObserver(() => { const f = document.querySelector("[data-swipe]"); if (f && window.__swipes.at(-1) !== f.dataset.swipe) window.__swipes.push(f.dataset.swipe); }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-swipe"] });
    window.__dim = 1; (function tick() { const f = document.querySelector("[data-swipe=open]"); if (f) for (const n of ["second", "start"]) { const e = f.querySelector("[data-hero=" + n + "]"); if (e) window.__dim = Math.min(window.__dim, Number(getComputedStyle(e).opacity)); } requestAnimationFrame(tick); })();`);
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
  try {
    /* a) 처음 온 사람 */
    let s = await visit(false);
    if (!s) { say("검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 첫 화면이 없어요"); return; }
    s = await until(one => one.hint && one.first, 4000);
    if (s.swipe !== "closed" || !s.first || !s.hint) say(`처음 온 사람의 첫 화면이 이상해요(${s.swipe} · 제목 ${s.first} · 밀라는 글 ${s.hint})`);
    if (s.pe !== "none" || !s.inside) say(`캔버스가 누르기를 가로채거나 판 밖으로 나가요(${s.pe} · ${s.inside})`);
    for (const name of ["hint"]) if (!(await page.evaluate(HIT(name)))) say("'위로 쓸어올리세요' 자리를 찍으면 다른 것이 잡혀요");
    await check(page, "밀기 전 첫 화면", width);
    await swipe(.8, .76, 6, 40); await sleep(900); s = await look();
    if (s.swipe !== "closed" || s.y !== 0) say(`살짝 밀었는데 ${s.swipe} · 스크롤 ${s.y}`);

    /* b) 밀어 연다 */
    await swipe(.82, .5); s = await until(isOpen, 4000);
    if (!isOpen(s)) say(`위로 밀었는데 펼쳐지지 않아요(${s.swipe} · 제목 ${s.second} · 단추 ${s.start} · 카드 ${s.cards.map(c => c.op).join("/")})`);
    await sleep(1400); s = await look();
    if (s.y !== 0) say(`미는 동안 화면이 ${s.y} 만큼 딸려 내려갔어요`);
    if (s.solid.length !== 1) say(`펼친 첫 화면에 채운 단추가 ${s.solid.length}개예요(${s.solid.join(" · ")}) — 하나여야 해요`);
    apart(s, "펼친 뒤"); within(s, "펼친 뒤"); await check(page, "펼친 첫 화면", width);

    /* d) 옆 카드 */
    const side = s.cards.find(c => c.n === "plan");
    await page.touchscreen.tap(Math.max(8, side.l + 20), (side.t + side.b) / 2); s = await until(one => one.front === "plan", 1500);
    if (s.front !== "plan" || s.path !== "/") say(`옆 카드를 눌러도 앞으로 오지 않아요(앞 ${s.front} · ${s.path})`);

    /* c) 다시 밀면 스크롤 */
    await swipe(.8, .35, 10); await sleep(500); s = await look();
    if (s.y < 100) say(`펼친 뒤 밀어도 아래로 내려가지 않아요(스크롤 ${s.y}) — 첫 화면에 갇혀요`);

    /* e) 다시 온 사람 · 글쇠 · 움직임 줄이기 */
    s = await visit(true); s = await until(isOpen, 4000);
    const path = await page.evaluate("window.__swipes");
    if (!isOpen(s) || path.includes("closed")) say(`전에 연 사람인데 ${s.swipe} · 지나온 모습 ${path.join(" → ")}`);
    await sleep(1200); const dim = await page.evaluate("window.__dim");
    if (dim < .95) say(`전에 연 사람인데 제목이나 시작 단추가 ${dim} 까지 흐려졌다가 돌아와요`);
    await visit(false); await page.mouse.move(width / 2, 400);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel({ deltaY: 100 }); await sleep(450); }
    s = await until(isOpen, 3000); if (!isOpen(s)) say("마우스 휠을 한 칸씩 천천히 돌리면 열리지 않아요 — 첫 화면에 갇혀요");
    await visit(false); await page.focus("[data-hero=hint]"); await page.keyboard.press("Enter"); s = await until(isOpen, 4000);
    if (!isOpen(s)) say("'위로 쓸어올리세요' 를 글쇠로 눌러도 열리지 않아요");
    else if (!(await page.evaluate(`!!document.activeElement.closest("[data-hero=start]")`))) say("글쇠로 연 뒤 초점이 시작 단추로 가지 않아요");
    if (typeof page.emulateMediaFeatures === "function") {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      s = await visit(false); const calm = await page.evaluate("window.__swipes"), before = await look(); await page.mouse.move(width - 20, 300); await sleep(350); await page.mouse.move(20, 600); await sleep(350); const after = await look();
      if (!isOpen(s) || calm.includes("closed")) say(`움직임 줄이기인데 밀어야 열려요(${s.swipe} · ${calm.join(" → ")})`);
      if (JSON.stringify(before.cards) !== JSON.stringify(after.cards)) say("움직임 줄이기인데 카드가 계속 움직여요");
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    }

    /* b) 낮은 화면 · 큰 글자 */
    for (const height of [560, 664]) {
      s = await visit(true, height); s = await until(isOpen, 4000); await sleep(1200); s = await look();
      apart(s, `높이 ${height}`); if (s.startBox.b > height) say(`높이 ${height}: 시작 단추가 첫 화면 밖이에요(${Math.round(s.startBox.b)})`);
    }
    await visit(true); await until(isOpen, 4000);
    await page.evaluate(`document.querySelectorAll("[data-hero=second] *, [data-hero=start] *").forEach(e => { const s = getComputedStyle(e); e.dataset.fs = parseFloat(s.fontSize) * 2; }); document.querySelectorAll("[data-fs]").forEach(e => { e.style.fontSize = e.dataset.fs + "px"; });`);
    await sleep(1500); s = await look(); apart(s, "글자 200%"); if (s.over > 1) say(`글자 200%: 가로 넘침 ${s.over}`);

    /* f) 그래픽 장치 없음 · 스크립트 없음 */
    const off = await page.evaluateOnNewDocument(`const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest); };`);
    s = await visit(false); const picture = await page.evaluate(`getComputedStyle(document.querySelector("[data-hero=still]")).backgroundImage`);
    if (s.sky !== "still" || !/hero-sky/.test(picture)) say(`그래픽 장치가 없는데 정지 그림이 없어요(${s.sky} · ${picture})`);
    await swipe(.82, .5); s = await until(isOpen, 4000); if (!isOpen(s)) say("그래픽 장치가 없으면 밀어도 열리지 않아요");
    if (off?.identifier) await page.removeScriptToEvaluateOnNewDocument(off.identifier);
  } finally {
    if (marks?.identifier) await page.removeScriptToEvaluateOnNewDocument(marks.identifier).catch(() => {});
    await page.evaluate(`localStorage.removeItem("${KEY}"); document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
    await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
  }
}
