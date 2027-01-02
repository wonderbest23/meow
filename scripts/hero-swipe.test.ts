import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { PUBLIC_SAMPLE } from "../lib/plan-builder/sample-id";

/*
 * 첫 화면 — 손가락으로 위로 밀면 블랙홀이 떠오르며 받게 될 것(홈페이지 · 사업계획서 · 대화)이 튀어나온다.
 * 2027-01-02 사장님: "처럼 우리 첫 로딩이나 시작점 그록처럼 디자인가능할까?" → 시안 → "첫 화면에 넣어". NASA 영상 + 끌면 휘는 렌즈(hero-lens)를 이것으로 바꿨다 —
 * 그 시험이 지키던 것(대체 길 · 넘침 · 글과 단추가 위 · 숨으면 멈춤 · 스크롤을 막지 않음)은 아래에 모두 이어 있고, 새 화면이 어길 수 있는 것을 더했다.
 * 실제 화면에서 손가락으로 밀어 보는 것은 scripts/ui-rules.d/hero-swipe.mjs.
 *
 *   a) 누구도 갇히지 않는다 — 스크립트가 오기 전 · 펼친 뒤에는 평소처럼 스크롤된다. 손가락을 붙드는 것은 '닫힘' 표시가 있을 때뿐이고 그 표시는 스크립트만 단다
 *   b) 밀지 않아도 열린다 — 글을 눌러도 · 휠 · 글쇠로도. 움직임 줄이기 · 전에 연 사람 · 아래 구간 주소로 온 사람은 처음부터 펼친 모습
 *   c) 살짝 건드리면 돌아오고, 튕기거나 끝까지 밀면 열린다. 아래로 당겨서는 열리지 않는다
 *   d) 어떤 휴대폰 크기 · 큰 글자에서도 제목 · 카드 · 단추가 겹치지 않는다
 *   e) 대체 길 — 그래픽 장치가 없거나 느리거나 잃으면 정지 그림 한 장
 *   f) 배터리 — 숨거나 화면 밖이거나 한참 그대로 두면 그리기를 멈춘다. 버거운 기기는 그리는 칸을 줄인다(배터리 절약으로 30장인 기기는 줄이지 않는다)
 *   g) 시작 단추는 다른 단추와 같은 문(startDoor) 하나 · 카드는 그 카드의 예시로 간다
 *   h) 생김새 값은 우리 것 표(lib/look/ours.json heroSwipe) 한 곳 · 글은 말 표(lib/i18n)
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => { try { return readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); } catch { return ""; } };
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const src = bare(read("components/intro-site/hero-swipe.tsx"));
const sky = read("components/intro-site/hero-sky.ts");
const intro = bare(read("components/intro-site/intro-site.tsx"));
const css = bare(read("components/intro-site/hero-swipe.module.css"));
const siteCss = bare(read("components/intro-site/intro-site.module.css"));
const ours = (JSON.parse(read("lib/look/ours.json")) as { heroSwipe?: { vars: Record<string, string> } }).heroSwipe?.vars ?? {};

/** CSS 규칙 모두 — @media 안은 media 에 그 조건을 적는다 */
function rules(text: string) {
  const out: Array<{ media: string; selector: string; decl: Record<string, string> }> = [];
  const walk = (body: string, media: string) => {
    for (let at = 0; at < body.length;) {
      const open = body.indexOf("{", at); if (open < 0) break;
      let depth = 1, end = open + 1;
      while (end < body.length && depth) { if (body[end] === "{") depth += 1; if (body[end] === "}") depth -= 1; end += 1; }
      const head = body.slice(at, open).trim(), inner = body.slice(open + 1, end - 1);
      if (head.startsWith("@media")) walk(inner, head.slice(6).trim());
      else if (!head.startsWith("@")) out.push({ media, selector: head, decl: Object.fromEntries(inner.split(";").map(p => p.trim()).filter(Boolean).map(p => [p.slice(0, p.indexOf(":")).trim(), p.slice(p.indexOf(":") + 1).trim()])) });
      at = end;
    }
  };
  walk(text, "");
  return out;
}
const R = rules(css);
const decl = (selector: string, media = "") => Object.assign({}, ...R.filter(r => r.media === media && r.selector.split(",").map(s => s.trim()).includes(selector)).map(r => r.decl)) as Record<string, string>;

let lib: typeof import("../lib/landing/hero-swipe") | null = null;
void (async () => {
try { lib = await import("../lib/landing/hero-swipe"); } catch { lib = null; }
const need = () => { assert.ok(lib, "lib/landing/hero-swipe.ts 가 없다"); return lib!; };

await rule("첫 화면에 이 부품 하나 — 영상 · 렌즈는 남아 있지 않고, 큰 제목(h1)은 하나다", () => {
  assert.ok(src, "components/intro-site/hero-swipe.tsx 가 없다");
  const hero = intro.slice(intro.indexOf("<section className={styles.hero}"), intro.indexOf("<div className={styles.flow}>"));
  assert.match(hero, /<HeroSwipe\b/, "첫 화면에 HeroSwipe 가 없다");
  assert.ok(!/<video|HeroLens|SPACE_VIDEO/.test(intro), "소개 화면이 예전 영상 · 렌즈를 아직 받는다(영상은 수 MB)");
  for (const gone of ["components/intro-site/hero-lens.tsx", "lib/landing/hero-lens.ts"]) assert.ok(!existsSync(new URL(`../${gone}`, import.meta.url)), `${gone} 이 남아 있다`);
  assert.equal((src + intro).match(/<h1\b/g)?.length, 1, "h1 이 하나가 아니다");
  assert.match(src, /<canvas[^>]*aria-hidden="true"/, "캔버스는 화면 읽기에서 숨긴다");
});

await rule("a) 갇히지 않는다 — 손가락 붙들기는 닫힘 표시가 있을 때만 · 서버 그림에는 그 표시가 없다 · 두 손가락 확대는 늘 된다", () => {
  const holding = R.filter(r => r.decl["touch-action"] && r.decl["touch-action"] !== "auto" && r.decl["touch-action"] !== "manipulation");
  assert.ok(holding.length, "닫혀 있을 때 손가락을 붙드는 규칙이 없다(밀면 화면이 그냥 스크롤된다)");
  for (const r of holding) {
    assert.match(r.selector, /\[data-swipe="closed"\]/, `${r.selector} 가 닫힘 표시 없이 손가락을 붙든다`);
    assert.equal(r.decl["touch-action"], "pinch-zoom", "두 손가락 확대까지 막는다");
  }
  assert.match(src, /data-swipe="wait"/, "서버가 그린 첫 모습은 wait(평소처럼 스크롤) 여야 한다");
  assert.doesNotMatch(src, /touchstart|touchmove|overscroll|document\.body\.style|documentElement\.style\.overflow/, "문서 스크롤을 직접 건드린다");
  // 기본 동작을 막는 곳은 그래픽 장치 잃음 · 휠 · 글쇠 · 옆 카드 누르기뿐이고, 휠 듣기는 펼친 뒤 풀린다(풀지 않으면 펼친 뒤 스크롤이 느려진다)
  assert.equal(src.match(/passive: false/g)?.length, 1, "passive: false 는 휠 하나뿐");
  assert.match(src, /addEventListener\("wheel", onWheel, \{ passive: false \}\)/);
  assert.match(src, /const freeWheel = \(\) => [^\n]*removeEventListener\("wheel", onWheel\)/, "펼친 뒤 휠 듣기를 풀지 않는다");
  assert.match(src, /freeWheel\(\)/);
});

await rule("b) 처음 온 사람만 닫힌 모습 — 전에 연 사람 · 아래 구간 주소 · 이미 내려 읽던 사람 · 움직임 줄이기는 펼친 모습", () => {
  const { heroStart } = need();
  const base = { seen: false, hash: "", scrollY: 0, reduced: false };
  assert.equal(heroStart(base), "closed");
  assert.equal(heroStart({ ...base, seen: true }), "open");
  assert.equal(heroStart({ ...base, hash: "#price" }), "open");
  assert.equal(heroStart({ ...base, scrollY: 300 }), "open");
  assert.equal(heroStart({ ...base, scrollY: 2 }), "closed", "손가락이 살짝 스친 것은 내려 읽은 것이 아니다");
  assert.equal(heroStart({ ...base, reduced: true }), "open");
});

await rule("b) 깜빡이지 않는다 — 그리기 전에 도는 작은 스크립트가 부품과 같은 답을 낸다(닫힌 모습이 비쳤다가 펼쳐지지 않게)", () => {
  const { heroStart, HERO_BOOT, SWIPED_KEY } = need();
  assert.match(src, /dangerouslySetInnerHTML=\{\{ __html: HERO_BOOT \}\}/);
  assert.match(src, /suppressHydrationWarning/, "스크립트가 바꾼 표시를 React 가 경고한다");
  for (const seen of [false, true]) for (const hash of ["", "#price"]) for (const reduced of [false, true]) for (const storage of [true, false]) {
    let mark = "wait";
    const frame = { setAttribute: (name: string, value: string) => { assert.equal(name, "data-swipe"); mark = value; } };
    const world = {
      document: { currentScript: { parentElement: frame } },
      localStorage: storage ? { getItem: (key: string) => { assert.equal(key, SWIPED_KEY); return seen ? "1" : null; } } : { getItem: () => { throw new Error("저장이 막힌 창"); } },
      location: { hash },
      matchMedia: () => ({ matches: reduced }),
    };
    new Function(...Object.keys(world), HERO_BOOT)(...Object.values(world));
    const want = heroStart({ seen: storage && seen, hash, scrollY: 0, reduced }) === "open" ? "open" : "wait";
    assert.equal(mark, want, `연 적 ${seen} · 주소 '${hash}' · 줄이기 ${reduced} · 저장 ${storage} → ${mark}, 부품은 ${want}`);
  }
});

await rule("b) 밀지 않아도 열린다 — 글 단추 · 휠 · 글쇠, 열면 기억한다(저장이 막혀도 열린다)", () => {
  assert.match(src, /<button type="button"[^>]*className=\{styles\.hint\}[^>]*>/, "'위로 쓸어올리세요' 가 누를 수 있는 단추가 아니다");
  assert.match(src, /hint\.addEventListener\("click", nudge\)/);
  const { opensByKey } = need();
  for (const key of ["ArrowDown", "ArrowUp", "PageDown", " "]) assert.ok(opensByKey(key), `${key} 로 열리지 않는다`);
  for (const key of ["Tab", "Enter", "Escape", "Home", "End", "a"]) assert.ok(!opensByKey(key), `${key} 를 가로챈다`);
  assert.match(src, /try \{ localStorage\.setItem\(SWIPED_KEY, "1"\); \} catch/, "연 것을 기억하지 않거나, 저장이 막힌 창에서 멈춘다");
});

await rule("c) 밀기 — 살짝은 돌아오고 · 끝까지 밀면 열리고 · 짧아도 튕기면 열리고 · 아래로는 열리지 않는다", () => {
  const { HERO, pullOf, flicked } = need();
  const h = 812;
  /** 손가락이 지나간 길 [시간ms, y] → 열렸나 */
  const swipe = (path: Array<[number, number]>, height = h) => {
    let v = 0, [at, last] = path[0], pull = 0;
    for (const [t, y] of path.slice(1)) {
      v = v + ((last - y) / Math.max(1, t - at) - v) * .5; last = y; at = t;
      pull = pullOf(path[0][1] - y, height);
      if (pull > HERO.fire) return true;
    }
    return flicked(v, pull);
  };
  const line = (from: number, to: number, ms: number) => Array.from({ length: 13 }, (_, i) => [i * ms / 12, from + (to - from) * i / 12] as [number, number]);
  assert.equal(swipe(line(600, 560, 400)), false, "40px 살짝 민 것에 열린다");
  assert.equal(swipe(line(600, 596, 20)), false, "톡 건드린 것에 열린다");
  assert.equal(swipe(line(650, 430, 1200)), true, "천천히 220px 밀어도 열리지 않는다");
  assert.equal(swipe(line(600, 520, 90)), true, "빠르게 80px 튕겨도 열리지 않는다");
  assert.equal(swipe(line(300, 700, 200)), false, "아래로 당겼는데 열린다");
  for (const height of [553, 664, 932]) assert.equal(swipe(line(height * .8, height * .55, 900), height), true, `높이 ${height} 에서 화면 1/4 을 밀어도 열리지 않는다`);
  assert.ok(pullOf(-500, h) >= -.23 && pullOf(-500, h) < 0, "아래로 당기면 살짝만 눌린다");
});

/* 사파리 · 크롬 주소 줄을 뺀 실제 높이까지 */
const PHONES: Array<[number, number]> = [[320, 560], [360, 560], [375, 560], [360, 640], [375, 667], [390, 664], [393, 660], [375, 812], [412, 750], [430, 740], [430, 932]];
await rule("d) 겹치지 않는다 — 제목 아래에 빛, 그 아래에 카드, 카드는 예시 글 위에서 끝난다(휴대폰 크기 전부 · 큰 글자 · 가로 · PC)", () => {
  const { openLayout, heroUnit, CARDS, SLOTS } = need();
  for (const [w, h] of [...PHONES, [844, 560], [1440, 900]] as Array<[number, number]>) for (const text of [1, 2]) {
    const title = 84 + (w < 400 && text === 2 ? 3 : 2) * 37 * text, foot = h - 30 - 54 * Math.min(1.6, text) - 16 - 20 * text - 16;
    const first = openLayout({ w, h, title, foot });
    const H = Math.max(h, first.need), grown = openLayout({ w, h: H, title, foot: foot + H - h });
    const tall = CARDS[0].h * SLOTS[0].s * grown.k, top = grown.mid + SLOTS[0].y * grown.k - tall / 2, bottom = top + tall, where = `${w}×${h} 글자 ${text * 100}%`;
    assert.ok(grown.hole > title, `${where}: 블랙홀(${Math.round(grown.hole)})이 제목(${title}) 위다`);
    assert.ok(top >= title, `${where}: 앞 카드 위(${Math.round(top)})가 제목(${title})을 덮는다`);
    assert.ok(bottom <= foot + H - h + .5, `${where}: 앞 카드 아래(${Math.round(bottom)})가 예시 글(${foot + H - h})을 덮는다`);
    assert.ok(grown.k >= .5, `${where}: 카드가 너무 작다(${grown.k.toFixed(2)})`);
    if (text === 1 && w < 500) assert.equal(first.need <= h, true, `${where}: 보통 글자인데 화면보다 길어진다(${first.need})`);
    assert.ok(heroUnit(w, H) <= w);
  }
});

/* 2027-01-02 PR 검사: 기운 옆 카드의 모서리가 375 · 412 폭에서 7px 넘게 잘렸다. 어느 카드가 어느 자리에 앉아도(눌러서 바꾼다) · 마우스로 기울여도 화면 안 */
await rule("d) 카드는 화면 안에 앉는다 — 모서리 넷을 원근까지 셈해서(모든 폭 · 모든 카드 · 모든 자리 · 기울기 끝까지)", () => {
  const { CARDS, SLOTS, TILT, VIEW, seatX, heroUnit } = need(), rad = Math.PI / 180;
  for (const w of [320, 360, 375, 393, 412, 430]) for (const h of [560, 664, 812, 932]) for (const k of [heroUnit(w, h) / 375, .5]) for (const card of CARDS) for (const slot of SLOTS) for (const tilt of [-1, 0, 1]) for (const nod of [-1, 0, 1]) {
    const mid = seatX(card, slot, { w, k }) * k + tilt * (slot === SLOTS[0] ? TILT.front : TILT.side), ry = (slot.ry + tilt * TILT.turn) * rad, r = slot.r * rad;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      /* CSS 차례 그대로 — rotateX → rotateY → rotateZ → 옮기기 → 원근 */
      const rx = nod * TILT.nod * rad, px = sx * card.w / 2 * slot.s * k, y = sy * card.h / 2 * slot.s * k, py = y * Math.cos(rx), pz = y * Math.sin(rx);
      const across = (mid + (px * Math.cos(ry) + pz * Math.sin(ry)) * Math.cos(r) - py * Math.sin(r)) * VIEW / (VIEW + px * Math.sin(ry) - pz * Math.cos(ry));
      assert.ok(Math.abs(across) <= w / 2, `폭 ${w} · ${card.id} 카드가 자리 ${SLOTS.indexOf(slot)} 에서 ${(Math.abs(across) - w / 2).toFixed(1)}px 잘린다(기울기 ${tilt})`);
    }
    if (slot.x) assert.ok(Math.sign(seatX(card, slot, { w, k })) === Math.sign(slot.x) && Math.abs(seatX(card, slot, { w, k })) > 50, `폭 ${w} · ${card.id} 가 앞 카드 뒤로 숨는다`);
  }
  assert.equal(seatX(CARDS[2], SLOTS[2], { w: 1440, k: 1 }), SLOTS[2].x, "넓은 화면에서는 정한 자리 그대로");
  assert.match(src, /seatX\(/, "그리는 쪽이 정한 자리를 그대로 쓴다 — seatX 로 앉힌다");
  assert.ok(css.includes(`perspective: ${VIEW}px`), "셈한 원근(VIEW)과 화면의 perspective 가 다르다");
});

await rule("d) 쉬는 중에 화면을 돌려도 새 자리로 간다 — 크기가 바뀌면 그리기 고리를 깨운다", () => {
  assert.match(src, /new ResizeObserver\(\(\) => \{ measure\(\); if \(calm\) settle\(\); else \{ paint\(\); wake\(\); \} \}\)/);
});

await rule("d) 카드는 제자리에 멈춘다 — 2.5초 안에 · 크게 넘치지 않고 · 탭을 바꿨다 와도 튀지 않는다", () => {
  const { spring, move } = need();
  for (const [k, z] of [[92, .66], [150, .8], [260, .62], [46, .78]]) {
    const s = spring(0, k, z); s.to = 1; let peak = 0;
    for (let i = 0; i < 2.5 * 120; i++) { move(s, 1 / 120); peak = Math.max(peak, s.x); }
    assert.ok(Math.abs(s.x - 1) < .004 && Math.abs(s.v) < .02, `용수철(${k},${z})이 2.5초에 ${s.x.toFixed(3)}`);
    assert.ok(peak < 1.12, `용수철(${k},${z})이 ${peak.toFixed(2)} 까지 넘친다`);
    const big = spring(0, k, z); big.to = 1; move(big, 5);
    assert.ok(big.x >= 0 && big.x < 1.3 && Number.isFinite(big.v), `5초 건너뛰자 ${big.x}`);
  }
});

await rule("e) 대체 길 — 그래픽 장치 없음 · 소프트웨어 그리기 · 정밀도 낮음 · 셰이더 실패 · 장치 잃음이면 정지 그림", () => {
  const { STILL } = need();
  assert.match(sky, /failIfMajorPerformanceCaveat: true/, "그래픽 장치가 없는 기기에서 CPU 로 그린다(뜨거워지고 버벅인다)");
  assert.match(sky, /getShaderPrecisionFormat\(\w+\.FRAGMENT_SHADER, \w+\.HIGH_FLOAT\)/, "정밀도가 낮은 기기를 가리지 않는다(검은 화면 · 깨진 그림)");
  assert.match(sky, /COMPILE_STATUS|LINK_STATUS/);
  assert.match(src, /webglcontextlost/);
  const still = R.filter(r => /background-image|url\(/.test(JSON.stringify(r.decl)));
  assert.ok(still.length, "정지 그림이 CSS 에 없다");
  for (const r of still) assert.match(r.selector, /\[data-sky="still"\]/, `${r.selector} 가 쓰지 않는 사람에게도 정지 그림을 받게 한다`);
  assert.ok(css.includes(`url("${STILL.src}")`), `CSS 정지 그림이 ${STILL.src} 가 아니다`);
  const file = new URL(`../public${STILL.src}`, import.meta.url);
  assert.ok(existsSync(file), `정지 그림 ${STILL.src} 이 없다`);
  assert.ok(statSync(file).size < 90_000, `정지 그림이 무겁다(${statSync(file).size})`);
});

await rule("f) 멈춤 — 가짜 시계로 돌려 본다: 숨으면 취소 · 다시 보이면 이어서 · 화면 밖이면 취소 · 쉬면 저절로 멈춤", () => {
  const { createHeroLoop } = need();
  let next = 1; const queued = new Map<number, (t: number) => void>(); let frames = 0, restAfter = Infinity;
  const loop = createHeroLoop({ raf: cb => { const id = next++; queued.set(id, cb); return id; }, caf: id => { queued.delete(id); }, frame: () => { frames++; return frames < restAfter; } });
  const flush = () => { const list = [...queued.entries()]; queued.clear(); for (const [, cb] of list) cb(frames * 16); };
  assert.equal(loop.running(), false);
  loop.setActive(true); assert.equal(loop.running(), true); flush(); flush(); assert.equal(frames, 2);
  loop.setVisible(false); assert.equal(loop.running(), false, "탭이 숨었는데 다음 장면이 예약돼 있다"); flush(); assert.equal(frames, 2, "숨은 동안 그렸다");
  loop.setVisible(true); assert.equal(loop.running(), true, "다시 보이는데 이어지지 않는다");
  loop.setOnScreen(false); assert.equal(queued.size, 0, "화면 밖인데 다음 장면이 예약돼 있다");
  loop.setOnScreen(true); flush();
  restAfter = frames + 2; flush(); flush(); flush(); assert.equal(loop.running(), false, "쉬는데 계속 돈다");
  loop.setActive(true); loop.stop(); assert.equal(queued.size, 0, "닫았는데 예약이 남았다");
  assert.match(src, /addEventListener\("visibilitychange", onVisibility\)/);
  assert.match(src, /new IntersectionObserver\(/);
  assert.match(src, /removeEventListener\("visibilitychange", onVisibility\)/, "닫을 때 듣기를 풀지 않는다");
});

await rule("f) 그대로 두면 천천히 멎는다 — 12초까지는 그대로, 15초 안에 멈춤", () => {
  const { coast } = need();
  assert.equal(coast(0), 1); assert.equal(coast(12), 1); assert.equal(coast(15), 0); assert.equal(coast(600), 0);
  let before = 1; for (let s = 12; s <= 15; s += .1) { const now = coast(s); assert.ok(now <= before && before - now < .12, `${s.toFixed(1)}초에 툭 멈춘다`); before = now; }
});

await rule("f) 기기에 맞춰 — 빠르면 그대로 · 느리면 칸을 줄이고 · 배터리 절약(늘 30장)이면 줄이지 않고 · 그래도 못 그리면 정지 그림", () => {
  const { createGovernor } = need();
  const run = (ms: (scale: number) => number, start = 1.6) => { const g = createGovernor(start); let still = false; for (let i = 0; i < 900 && !still; i++) still = g.frame(ms(g.scale())) === "still"; return { scale: g.scale(), still }; };
  assert.deepEqual(run(() => 16.7), { scale: 1.6, still: false });
  assert.deepEqual(run(() => 8.3), { scale: 1.6, still: false });
  assert.deepEqual(run(() => 33.3), { scale: 1.6, still: false }, "배터리 절약 기기의 그림을 괜히 흐리게 만든다");
  const mid = run(scale => Math.max(16.7, 20 * scale * scale)); assert.ok(!mid.still && mid.scale < 1.6 && mid.scale >= .7, `중간 기기 ${JSON.stringify(mid)}`);
  assert.equal(run(scale => 200 * scale * scale + 60).still, true, "아주 느린 기기가 버벅이는 채로 남는다");
  const g = createGovernor(1.6); for (let i = 0; i < 400; i++) g.frame(i % 40 === 0 ? 900 : 16.7); assert.equal(g.scale(), 1.6, "가끔 멈칫한 것에 그림이 흐려진다");
});

await rule("g) 단추 — 펼치면 채운 단추는 이 하나(머리줄 알약은 잠시 숨음) · 다른 시작 단추와 같은 문 · 카드는 제 예시로", () => {
  assert.match(intro, /<HeroSwipe[\s\S]*?start=\{<StartButton door=\{door\} stores=\{stores\} place="hero" className=\{styles\.heroPill\} \/>\}/, "첫 화면 단추가 startDoor 를 쓰지 않는다");
  assert.match(intro, /data-quiet=\{[^}]*heroStart[^}]*\}/, "펼친 첫 화면에서 채운 단추가 둘이다(머리줄 알약 + 아래 단추)");
  assert.match(siteCss, /\.topbar\[data-tone="clear"\]\[data-quiet\] \.topbarPill \{[^}]*visibility: hidden/);
  assert.match(src, /href: PUBLIC_SAMPLE\.href\.homepage/); assert.match(src, /href: PUBLIC_SAMPLE\.href\.plan/);
  for (const image of [PUBLIC_SAMPLE.image.homepage, PUBLIC_SAMPLE.pages.plan[1]]) assert.ok(existsSync(new URL(`../public${image.src}`, import.meta.url)), `${image.src} 그림이 없다`);
  assert.match(src, /event\.detail === 0/, "글쇠 · 읽기 프로그램으로 누른 카드가 링크로 가지 않는다");
});

await rule("h) 글 · 단추는 캔버스와 카드 위 · 판 밖으로 넘치지 않음 · 가려진 것은 눌리지도 읽히지도 않음", () => {
  const z = (selector: string) => Number(decl(selector)["z-index"]);
  assert.ok(z(".sky") < z(".cards") && z(".cards") < z(".text") && z(".text") <= z(".start"), `층 순서 하늘 ${z(".sky")} < 카드 ${z(".cards")} < 글 ${z(".text")} ≤ 단추 ${z(".start")}`);
  assert.equal(decl(".sky")["pointer-events"], "none");
  assert.match(decl(".frame").overflow ?? "", /^(hidden|clip)$/);
  assert.equal(decl(".later").visibility, "hidden", "펼치기 전 단추 · 카드가 탭 글쇠에 잡힌다");
  assert.equal(decl('.frame[data-swipe="open"] .later').visibility, "visible");
  assert.equal(decl(".hint").visibility, "hidden", "스크립트가 오기 전 · 펼친 뒤에도 밀라는 글이 보인다");
  assert.equal(decl('.frame[data-swipe="closed"] .hint').visibility, "visible");
});

await rule("h) 생김새 값은 우리 것 표 한 곳 — CSS 의 --hs-… 가 모두 표에 있고 표의 값은 모두 쓰인다 · 색 · 글자 크기를 직접 적지 않는다", () => {
  const used = new Set([...`${css}${siteCss}`.matchAll(/var\((--hs-[\w-]+)/g)].map(m => m[1]));
  assert.ok(used.size >= 8, `우리 것 표를 쓰지 않는다(${used.size})`);
  for (const name of used) assert.ok(name in ours, `${name} 이 lib/look/ours.json heroSwipe 에 없다`);
  for (const name of Object.keys(ours)) assert.ok(used.has(name), `${name} 은 표에만 있고 쓰이지 않는다`);
  for (const r of R) for (const [prop, value] of Object.entries(r.decl)) {
    if (/^(color|background|background-color|font-size)$/.test(prop) && !/^(none|transparent|inherit|currentColor)$/.test(value)) assert.match(value, /var\(--hs-/, `${r.selector} ${prop}: ${value} 를 직접 적었다`);
  }
  assert.match(src, /oursVars\("heroSwipe"\)/);
  assert.equal(/body:has\(\.topbar\[data-tone="clear"\]\) \{ background: (#\w+); \}/.exec(siteCss)?.[1], ours["--hs-bg"], "첫 화면 위의 상태 줄(쪽 바탕)이 첫 화면과 다른 색이다");
  // 묶음 스크립트가 늦거나 오지 않으면 카드는 아직 안 보인다 — 안 보이는 링크가 눌리지 않게
  assert.equal(decl(".card").visibility, "hidden", "스크립트가 오기 전에 투명한 카드가 눌린다");
  assert.match(src, /card\.node\.style\.visibility = s > \.01 \? "inherit" : "hidden"/, "카드가 나온 만큼만 보이고 눌려야 한다");
  // 다른 화면에서 이동해 오면 HERO_BOOT 가 돌지 않는다 — 그리기 전에 같은 판단을 한다
  assert.match(src, /useLayoutEffect\(\(\) => \{[\s\S]{0,160}heroStart\(/, "전에 연 사람에게 닫힌 모습이 한 장면 비친다");
  for (const media of ["", ...new Set(R.map(r => r.media).filter(one => /max-height/.test(one)))]) for (const selector of [".first", ".second"]) assert.match(decl(selector, media).top ?? "", /var\(--bar, 68px\) \+ \d+px/, `${media} ${selector}: 머리줄이 두 줄이 되는 좁은 폰 · 큰 글자에서 제목이 머리줄에 가린다`);
  assert.match(src, /setProperty\("--bar", `\$\{document\.querySelector<HTMLElement>\("\[data-intro-topbar\]"\)\?\.offsetHeight/, "머리줄의 실제 높이를 재지 않는다");
  assert.match(decl(".frame::after").height ?? "", /100lvh - 100svh/, "떠 있는 도구 막대 뒤로 흰 띠가 비친다(아이폰 사파리)");
  assert.doesNotMatch(src, /[가-힣]/, "화면 글은 말 표(lib/i18n)에서 읽는다");
});

await rule("h) 글자가 보인다 — 글 뒤 어둠 판 덕에 뒤가 흰색이어도 대비 4.5 이상 · 판은 번짐의 두 배보다 넓다 · 글자색을 스크립트 · 움직임으로 바꾸지 않는다", () => {
  const nums = (value: string) => value.startsWith("#") ? [1, 3, 5].map(at => parseInt(value.slice(at, at + 2), 16)) : (value.match(/[\d.]+/g) ?? []).map(Number);
  const lin = (v: number) => { const c = v / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]: number[]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
  const over = (top: number[], under: number[]) => under.map((u, i) => u * (1 - (top[3] ?? 1)) + top[i] * (top[3] ?? 1));
  const ground = over(nums(ours["--hs-plate"]), [255, 255, 255]);
  for (const ink of ["--hs-ink", "--hs-sub"]) {
    const ratio = (lum(over(nums(ours[ink]), ground)) + .05) / (lum(ground) + .05);
    assert.ok(ratio >= 4.5, `${ink} 대비 ${ratio.toFixed(2)}`);
  }
  for (const selector of [".text::before", ".hint::before", ".note::before"]) {
    const plate = decl(selector), blur = Number(/blur\((\d+)px\)/.exec(plate.filter)?.[1]), sides = plate.inset.split(" ");
    assert.equal(plate.background, "var(--hs-plate)");
    for (const side of sides) assert.ok(-parseFloat(side) >= blur * 2, `${selector} 가 번짐(${blur})의 두 배보다 좁다(${side})`);
  }
  // 첫 화면의 흰 카드가 머리줄 밑으로 지나가도 흰 로고 · 글자가 읽힌다 — 글자가 놓인 높이(위 75%)까지 진한 판
  const bar = /\.topbar\[data-tone="clear"\]::before \{[^}]*inset: 0;[^}]*linear-gradient\(180deg, (rgba\([^)]*\)) 0%, \1 75%,/.exec(siteCss)?.[1];
  assert.ok(bar, "머리줄 뒤에 어둠 판이 없다");
  assert.ok(1.05 / (lum(over(nums(bar!), [255, 255, 255])) + .05) >= 4.5, `머리줄 글자가 흰 카드 위에서 안 보인다(${bar})`);
  assert.ok(!/\.style\.color|style=\{\{[^}]*\bcolor\s*:/.test(src), "글자색을 스크립트로 바꾼다");
  for (const [frames] of css.matchAll(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g)) assert.ok(!/(^|[\s;{])color\s*:/.test(frames), "글자색이 바뀌는 움직임이 있다");
});

await rule("h) 움직임 줄이기 — 되풀이하는 움직임은 모두 멈춘다", () => {
  const moving = R.filter(r => !r.media && r.decl.animation && r.decl.animation !== "none").flatMap(r => r.selector.split(",").map(s => s.trim()));
  assert.ok(moving.length, "움직임이 없다(시험이 헛돈다)");
  const off = R.filter(r => /prefers-reduced-motion: reduce/.test(r.media) && r.decl.animation === "none").flatMap(r => r.selector.split(",").map(s => s.trim()));
  for (const selector of moving) assert.ok(off.includes(selector), `${selector} 가 움직임 줄이기에서 멈추지 않는다`);
});

if (failures.length) { console.log(`\n${failures.length} 규칙 실패: ${failures.join(" · ")}`); process.exitCode = 1; }
else console.log("\nhero-swipe: 모든 규칙 통과");
})();
