/*
 * 첫 화면 — 위로 밀면 블랙홀이 떠오르며 받게 될 것(홈페이지 · 사업계획서 · 대화)이 튀어나온다(2027-01-02 사장님 "첫 화면에 넣어").
 * 그리는 쪽은 components/intro-site/hero-swipe.tsx(화면) · hero-sky.ts(블랙홀 셰이더). 여기는 화면 없이 시험할 수 있는 셈만 둔다.
 * 규칙 시험: scripts/hero-swipe.test.ts · 화면 scripts/ui-rules.d/hero-swipe.mjs
 */

/** 블랙홀을 보는 자리 — cy 는 첫 화면 위에서 몇 %, f 는 당겨 보기, inc 는 내려다보는 각도 */
export const HERO = {
  rest: { cy: 54, f: 1.78, inc: 7, dim: 1 },
  open: { cy: 33.5, f: 1.5, inc: 17, dim: 0.9 },
  roll: -7,
  /** 화면 높이의 이만큼 밀면 끝까지 */
  pull: 0.3,
  /** 밀다가 여기를 넘으면 손을 떼지 않아도 열린다 */
  fire: 0.62,
  /** 튕겨 올린 빠르기(px/ms) */
  flick: 0.45,
} as const;

/** 카드 자리 — 앞 · 왼쪽 뒤 · 오른쪽 뒤(폭 375 기준 px) */
export const SLOTS = [
  { x: 0, y: 18, r: 0, s: 1.09, ry: 0, z: 3 },
  { x: -103, y: -8, r: -11, s: 0.93, ry: 16, z: 2 },
  { x: 101, y: -4, r: 10, s: 0.92, ry: -16, z: 1 },
] as const;

/** 카드 셋 — 처음엔 이 차례로 앞 · 왼쪽 · 오른쪽. spin · swirl 은 블랙홀에서 나올 때 도는 정도 */
export const CARDS = [
  { id: "homepage", w: 170, h: 322, round: 20, spin: 70, swirl: -1.5 },
  { id: "plan", w: 190, h: 269, round: 7, spin: -150, swirl: 1.9 },
  { id: "talk", w: 150, h: 305, round: 19, spin: 160, swirl: -2.1 },
] as const;

/** 카드를 보는 거리(px) — hero-swipe.module.css .cards 의 perspective 와 같다 */
export const VIEW = 1100;
/** 손가락 · 마우스를 끝까지 옮겼을 때 — 앞 카드 · 옆 카드가 밀리는 px, 옆으로 · 위아래로 기우는 각도 */
export const TILT = { front: 10, side: 5, turn: 7, nod: 5 } as const;
/** 카드 모서리와 화면 끝 사이 — 끝까지 기울여도 잘리지 않는 만큼 */
const EDGE = 9;

/**
 * 카드가 앉는 가로 자리(SLOTS 와 같은 단위) — 정한 자리로 가되, 기운 모서리가 화면 밖으로 잘리면 그만큼 안으로 당긴다.
 * 카드마다 폭 · 높이가 달라 같은 자리라도 당기는 정도가 다르다.
 */
export function seatX(card: { w: number; h: number }, slot: { x: number; r: number; s: number; ry: number }, { w, k }: { w: number; k: number }): number {
  if (!slot.x) return 0;
  const side = Math.sign(slot.x), rad = Math.PI / 180, half = card.w / 2 * slot.s * k, tall = card.h / 2 * slot.s * k;
  const near = VIEW / (VIEW + side * half * Math.sin(slot.ry * rad)); // 바깥쪽 모서리가 앞으로 나와 커 보이는 만큼
  const reach = half * Math.cos(slot.ry * rad) * Math.cos(slot.r * rad) + tall * Math.abs(Math.sin(slot.r * rad));
  return side * Math.min(Math.abs(slot.x), ((w / 2 - EDGE) / near - reach) / k);
}

/** 그래픽 장치가 없을 때의 정지 그림 — 셰이더로 그린 장면 하나, 블랙홀은 그림 한가운데(만드는 법: scripts/preview/shoot-hero-still.mjs) */
export const STILL = { src: "/home/hero-sky.webp", size: 1000 } as const;

/* ── 처음 모습 ── */

export const SWIPED_KEY = "oneul-hero-swiped";
/** 이만큼 내려가 있으면 이미 읽던 사람 */
const READING_PX = 40;

/** 닫힌 모습(밀어 여는 첫 화면)은 처음 온 사람에게만. 움직임 줄이기면 밀기 없이 펼친 모습 */
export function heroStart({ seen, hash, scrollY, reduced }: { seen: boolean; hash: string; scrollY: number; reduced: boolean }): "open" | "closed" {
  return seen || reduced || hash.length > 1 || scrollY > READING_PX ? "open" : "closed";
}
export const passedBy = (scrollY: number) => scrollY > READING_PX;

/** 첫 HTML 과 함께 도는 작은 스크립트 — 펼친 모습으로 시작할 사람에게 닫힌 모습이 비치지 않게(heroStart 와 같은 답) */
export const HERO_BOOT = `(function(){var s=false;try{s=!!localStorage.getItem(${JSON.stringify(SWIPED_KEY)})}catch(e){}if(s||location.hash.length>1||matchMedia("(prefers-reduced-motion: reduce)").matches)document.currentScript.parentElement.setAttribute("data-swipe","open")})()`;

/* ── 밀기 ── */

/** 손가락이 올라간 px → 민 정도(0~1 넘게). 아래로는 살짝만 눌린다 */
export function pullOf(up: number, height: number): number {
  const pull = up / (Math.max(1, height) * HERO.pull);
  return pull < 0 ? Math.max(-0.22, pull * 0.25) : pull;
}
/** 손을 뗀 순간 — 짧게 밀었어도 튕겼으면 연다 */
export const flicked = (speed: number, pull: number) => speed > HERO.flick && pull > 0.1;
export const opensByKey = (key: string) => key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === " ";

/* ── 용수철 ── */

export type Spring = { x: number; v: number; to: number; k: number; c: number };
export const spring = (x: number, stiffness: number, damping: number): Spring => ({ x, v: 0, to: x, k: stiffness, c: 2 * Math.sqrt(stiffness) * damping });
/** dt 초만큼 — 탭을 바꿨다 온 큰 값은 1/20 초로 자르고 잘게 나눠 걷는다 */
export function move(s: Spring, dt: number): void {
  const total = Math.min(Math.max(dt, 0), 0.05), steps = Math.max(1, Math.ceil(total / 0.008)), h = total / steps;
  for (let i = 0; i < steps; i += 1) { s.v += (s.k * (s.to - s.x) - s.c * s.v) * h; s.x += s.v * h; }
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ── 자리 ── */

/** 그림의 기준 길이 — 휴대폰은 폭, 옆으로 넓으면 높이에 맞춘다 */
export const heroUnit = (w: number, h: number) => Math.min(w, h * 0.6);

export type OpenLayout = { /** 블랙홀 가운데(위에서 px) */ hole: number; /** 블랙홀을 줄이는 정도 */ zoom: number; /** 카드 크기 배수 */ k: number; /** 카드 묶음 가운데(위에서 px) */ mid: number; /** 이보다 낮은 첫 화면이면 늘려야 한다 */ need: number };
const SMALLEST_CARD = 0.5;
/**
 * 펼친 자리 — 제목(title = 아래 끝) 밑에 빛, 그 밑에 카드, 카드는 예시 글(foot = 위 끝)에 닿지 않는 만큼만 크게.
 * 낮은 화면에서는 블랙홀부터 줄이고(zoom), 그래도 카드가 너무 작아지면 첫 화면을 need 만큼 늘린다.
 */
export function openLayout({ w, h, title, foot }: { w: number; h: number; title: number; foot: number }): OpenLayout {
  const tall = CARDS[0].h * SLOTS[0].s;
  const at = (height: number) => {
    const unit = heroUnit(w, height), end = foot + height - h;
    let zoom = 1, hole = 0, top = 0, k = 0;
    for (; ; zoom -= 0.05) {
      hole = Math.max(zoom < 1 ? 0 : height * HERO.open.cy / 100, title + unit * 0.3 * zoom);
      top = hole + unit * 0.045 * zoom;
      k = Math.min(unit / 375, (end - top) / tall);
      if (k >= 0.62 || zoom <= 0.7) return { zoom, hole, top, k, end };
    }
  };
  let need = h;
  while (at(need).k < SMALLEST_CARD && need < h + 3000) need += 8;
  const { zoom, hole, top, k: fit, end } = at(h), k = Math.max(SMALLEST_CARD, fit);
  return { hole, zoom, k, mid: top + tall * k / 2 + Math.min(14, Math.max(0, end - top - tall * k) * 0.25) - SLOTS[0].y * k, need };
}

/* ── 배터리 · 느린 기기 ── */

/** 그대로 둔 지 idle 초 — 하늘이 흐르는 빠르기(1 → 0). 0 이 되면 그리기를 멈춘다 */
export const coast = (idle: number) => 1 - smooth(12, 15, idle);

/*
 * 그리는 칸(캔버스 화소)을 기기에 맞춘다 — 장면 사이 시간이 24ms 를 넘으면 줄여 보고,
 *   빨라지면 그대로, 빨라지지 않고 30장쯤이면 배터리 절약이 막은 것이라 되돌리고 그만둔다. 끝까지 줄여도 20장이 안 되면 정지 그림.
 */
const FLOOR = 0.7;
export function createGovernor(start: number): { scale(): number; frame(ms: number): "same" | "resize" | "still" } {
  let scale = start, sum = 0, count = 0, before = 0, long = 0, first = true, done = false;
  return {
    scale: () => scale,
    frame(ms) {
      if (done) return "same";
      // 한두 번 멈칫한 것(다른 일 · 탭 전환)은 세지 않는다
      if (ms > 250) { long += 1; if (long < 3) return "same"; } else long = 0;
      sum += Math.min(ms, 250); count += 1;
      if (count < 24 && sum < 900) return "same";
      const avg = sum / count; sum = 0; count = 0;
      if (first) { first = false; if (avg < 50) return "same"; } // 처음 묶음에는 그림을 읽는 시간이 섞인다
      if (avg <= 24) { before = 0; return "same"; }
      if (before && avg > before * 0.88 && avg <= 36) { done = true; if (scale === start) return "same"; scale = start; return "resize"; }
      if (scale > FLOOR) { before = avg; scale = Math.max(FLOOR, scale * 0.75); return "resize"; }
      done = true;
      return avg > 50 ? "still" : "same";
    },
  };
}

/*
 * 그리기 고리 — requestAnimationFrame 을 직접 받지 않고 넣어 받아(raf · caf) 시험에서 가짜로 돌린다.
 * 돌아도 되는 때 = 탭이 보이고(visible) · 첫 화면이 화면 안이고(onScreen) · 움직일 것이 있음(active). 하나라도 아니면 예약한 다음 장면을 취소한다.
 */
export type HeroLoop = { setVisible(value: boolean): void; setOnScreen(value: boolean): void; setActive(value: boolean): void; running(): boolean; stop(): void };
export function createHeroLoop(opts: { raf: (cb: (t: number) => void) => number; caf: (id: number) => void; /** false 면 쉰다 */ frame: (t: number) => boolean }): HeroLoop {
  let visible = true, onScreen = true, active = false, id: number | null = null, stopped = false;
  const may = () => !stopped && visible && onScreen && active;
  const tick = (t: number) => {
    id = null;
    if (!may()) return;
    if (!opts.frame(t)) { active = false; return; }
    if (may()) id = opts.raf(tick);
  };
  const sync = () => {
    if (may()) { if (id === null) id = opts.raf(tick); }
    else if (id !== null) { opts.caf(id); id = null; }
  };
  return {
    setVisible(value) { visible = value; sync(); },
    setOnScreen(value) { onScreen = value; sync(); },
    setActive(value) { active = value; sync(); },
    running: () => id !== null,
    stop() { stopped = true; sync(); },
  };
}
