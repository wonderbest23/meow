/*
 * 첫 화면 블랙홀 — 누르고 끌면 빛이 중력에 끌려 휘는 것처럼(중력 렌즈) 화면이 손가락 · 커서를 따라 휘고, 떼면 가운데로 부드럽게 돌아온다(2026-12-05 사장님).
 * 그리는 쪽은 components/intro-site/hero-lens.tsx(WebGL 조각 셰이더 · 지금 NASA 영상 프레임을 그대로 바탕으로). 여기는 화면 없이 시험할 수 있는 계산만 둔다.
 *   - 영상 좌표 ↔ 판 좌표(object-fit: cover · object-position 50% 46% 와 같은 식)
 *   - 렌즈 상태(위치 · 세기)를 용수철로 한 걸음
 *   - 손가락 첫 움직임이 세로면 스크롤에 양보(touch-action: pan-y 와 같은 편)
 *   - 그리기 고리: 탭이 숨었거나 첫 화면이 화면 밖이면 멈춘다(누르고 있지 않거나 돌아오는 중이 아니면 처음부터 돌지 않는다)
 */

/** 영상 안 블랙홀 그림자 가운데(blackhole-poster.jpg 1920×1080 에서 잰 자리 — 가로 가운데 · 위에서 46%) */
export const LENS_REST_VIDEO = { x: 0.5, y: 0.46 } as const;
/** 영상의 object-position(intro-site.module.css .heroVideo 와 같아야 한다) */
export const VIDEO_POSITION = { x: 0.5, y: 0.46 } as const;
/** 기기 화소 비율 상한 — 휴대폰 375px 에서 60fps 를 지키려고 */
export const MAX_DPR = 2;

export type Cover = { sx: number; sy: number; ox: number; oy: number };

/** object-fit: cover — 판 uv(0~1) → 영상 uv: video = frame × s + o */
export function coverMap(frameW: number, frameH: number, videoW: number, videoH: number, pos: { x: number; y: number } = VIDEO_POSITION): Cover {
  if (!(frameW > 0 && frameH > 0 && videoW > 0 && videoH > 0)) return { sx: 1, sy: 1, ox: 0, oy: 0 };
  const frameAspect = frameW / frameH, videoAspect = videoW / videoH;
  if (frameAspect > videoAspect) {
    // 판이 더 넓다 → 가로를 꽉 채우고 세로를 자른다
    const sy = videoAspect / frameAspect;
    return { sx: 1, sy, ox: 0, oy: (1 - sy) * pos.y };
  }
  const sx = frameAspect / videoAspect;
  return { sx, sy: 1, ox: (1 - sx) * pos.x, oy: 0 };
}

/** 영상 uv → 판 uv(coverMap 의 거꾸로) */
export function videoToFrame(cover: Cover, point: { x: number; y: number }) {
  return { x: (point.x - cover.ox) / cover.sx, y: (point.y - cover.oy) / cover.sy };
}

export type LensState = { x: number; y: number; vx: number; vy: number; strength: number };
export type LensInput = { pressed: boolean; target: { x: number; y: number }; rest: { x: number; y: number } };

/** 쉬는 상태 — 블랙홀 자리 · 세기 0(이때 화면은 영상과 똑같다) */
export function restingLens(rest: { x: number; y: number }): LensState {
  return { x: rest.x, y: rest.y, vx: 0, vy: 0, strength: 0 };
}

/*
 * 한 걸음 — 위치는 용수철(누르는 동안 손가락으로, 떼면 블랙홀 자리로), 세기는 누르면 1 로 · 떼면 0 으로 부드럽게.
 * 누를 때는 살짝 덜 감쇠해 손가락을 따라 출렁이고, 뗄 때는 거의 임계 감쇠로 넘치지 않게 돌아온다. dt 는 초(탭 전환 뒤 큰 값은 1/20 초로 자른다).
 */
export function stepLens(state: LensState, input: LensInput, dtSeconds: number): LensState {
  const dt = Math.min(Math.max(dtSeconds, 0), 0.05);
  const goal = input.pressed ? input.target : input.rest;
  const k = input.pressed ? 140 : 70;
  const c = input.pressed ? 2 * Math.sqrt(k) * 0.72 : 2 * Math.sqrt(k) * 0.98;
  const ax = k * (goal.x - state.x) - c * state.vx, ay = k * (goal.y - state.y) - c * state.vy;
  const vx = state.vx + ax * dt, vy = state.vy + ay * dt;
  const x = state.x + vx * dt, y = state.y + vy * dt;
  const want = input.pressed ? 1 : 0;
  const rate = input.pressed ? 7 : 3.2;
  let strength = state.strength + (want - state.strength) * (1 - Math.exp(-rate * dt));
  if (!input.pressed && strength < 0.002 && Math.hypot(x - goal.x, y - goal.y) < 0.002) return restingLens(input.rest);
  if (input.pressed && strength > 0.998) strength = 1;
  return { x, y, vx, vy, strength };
}

/** 쉬는 중인가 — 그리기 고리를 멈추고 캔버스를 숨겨도 되는가(영상 그대로) */
export function lensAtRest(state: LensState) {
  return state.strength === 0 && state.vx === 0 && state.vy === 0;
}

/*
 * 손가락(터치) 첫 움직임 판정 — 세로로 분명하면 스크롤에 양보(렌즈는 켜지지 않는다), 가로거나 가만히 누르고 있으면 렌즈.
 * 마우스는 누르는 즉시 렌즈. 브라우저는 touch-action: pan-y 라 세로 끌기에서 pointercancel 을 보낸다 — 그때도 렌즈를 놓는다.
 */
export const TOUCH_SLOP_PX = 8;
export const TOUCH_HOLD_MS = 140;
export function touchIntent(dx: number, dy: number, elapsedMs: number): "lens" | "scroll" | "wait" {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.max(ax, ay) >= TOUCH_SLOP_PX) return ay > ax ? "scroll" : "lens";
  return elapsedMs >= TOUCH_HOLD_MS ? "lens" : "wait";
}

/** 렌즈 셰이더 세기 값(판 짧은 변 기준) — 화면 크기가 달라도 같은 모양 */
export function lensUniforms(state: LensState, frameW: number, frameH: number) {
  const aspect = frameW > 0 && frameH > 0 ? frameW / frameH : 1;
  const s = state.strength;
  return {
    aspect,
    /* 아인슈타인 고리 반지름 — 판 높이 기준. 좁은 휴대폰은 짧은 변(가로)에 맞춰 줄인다 */
    radius: (0.17 * Math.min(1, aspect) + 0.02) * (0.55 + 0.45 * s),
    pull: 0.76 * s,
    ring: 0.55 * s,
    chroma: 0.05 * s,
  };
}

/*
 * 그리기 고리 — requestAnimationFrame 을 직접 받지 않고 넣어 받아(raf · caf) 시험에서 가짜로 돌린다.
 * 돌아도 되는 때 = 탭이 보이고(visible) · 첫 화면이 화면 안이고(onScreen) · 렌즈가 움직이는 중(active).
 * 하나라도 아니면 예약한 다음 장면을 취소한다. 다시 돌 수 있게 되면 kick() 로 한 장면 예약.
 */
export type LensLoop = {
  setVisible(value: boolean): void;
  setOnScreen(value: boolean): void;
  setActive(value: boolean): void;
  kick(): void;
  running(): boolean;
  stop(): void;
};
export function createLensLoop(opts: { raf: (cb: (t: number) => void) => number; caf: (id: number) => void; frame: (t: number) => boolean }): LensLoop {
  let visible = true, onScreen = true, active = false, id: number | null = null, stopped = false;
  const may = () => !stopped && visible && onScreen && active;
  const cancel = () => { if (id !== null) { opts.caf(id); id = null; } };
  const tick = (t: number) => {
    id = null;
    if (!may()) return;
    // frame 이 false 면 렌즈가 쉬는 자리로 돌아온 것 — 고리를 멈춘다
    if (!opts.frame(t)) { active = false; return; }
    if (may()) id = opts.raf(tick);
  };
  const kick = () => { if (id === null && may()) id = opts.raf(tick); };
  const sync = () => { if (may()) kick(); else cancel(); };
  return {
    setVisible(value) { visible = value; sync(); },
    setOnScreen(value) { onScreen = value; sync(); },
    setActive(value) { active = value; sync(); },
    kick,
    running: () => id !== null,
    stop() { stopped = true; cancel(); },
  };
}
