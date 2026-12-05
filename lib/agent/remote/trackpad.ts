import type { Cancel, HandoverClock } from "./handover";
import { LIVE_INPUT_LIMITS, supports, type LiveCaps } from "./input";
import { pointInMedia } from "./screen-fit";

/*
 * 넘겨받기 전체 화면의 손짓 — DOM 을 쓰지 않는 상태 기계(가짜 시계 · 가짜 손가락으로 시험한다: scripts/agent-trackpad.test.ts).
 * 근거: 참고 앱 코드 실측(저장소 밖 명세 02 문서 6-2 — 트랙패드 모드 · 가장자리 48dp · 오므리기 확대 · 끝나면 mouseup)과
 *       화면 실측(10 문서 2-9 — 사용법 시트의 몸짓: 포인터 이동 · 누르기 · 길게 눌러 끌기 · 두 손가락 스크롤/오므려 확대 · 트랙패드 모드).
 *
 *   보통(직접)   한 손가락으로 밀기 = 포인터가 손가락을 따라감(move) · 톡 = 그 자리 누르기(tap)
 *                길게 누른 뒤(400ms) 움직이기 = 끌기(down → move → up)
 *   트랙패드     한 손가락으로 밀기 = 포인터가 민 만큼 따라감(상대 이동, 화면에서 1:1) — 포인터가 보이는 영역 가장자리 48px 안에 들어오면 보이는 영역을 그쪽으로 민다
 *                톡 = 포인터 자리 누르기 · 길게 누른 뒤 움직이기 = 포인터 자리에서 끌기
 *   두 손가락    밀기 = 서버 화면 스크롤(확대해 있으면 먼저 보이는 영역을 옮기고 끝에 닿은 몫만 스크롤) · 오므리기/벌리기 = 이 화면에서 확대 1~4배(손가락 사이 점을 기준으로)
 *                톡(두 손가락을 함께 댔다가 움직이지 않고 400ms 안에 뗌) = 오른쪽 클릭(참고 앱 웹 도움말 tasks/take-over-browser '두 손가락 탭 = 오른쪽 클릭'). 보통은 손가락 사이 점, 트랙패드는 포인터 자리
 *                대입: 톡의 시간 · 거리 = 이 파일의 길게 누름 400ms · 손 떨림 8px(안드로이드 기본값)
 *   손을 떼거나 손짓이 끊기면(두 번째 손가락 · 취소 · 화면 닫힘) 누른 것(down)은 반드시 뗀다(up)
 *   예전 작업 서버(down/move/up 을 모름): 한 손가락 밀기 = 스크롤, 톡 = 누르기(예전 그대로)
 * 숫자: 48px · 1~4배 = 참고 앱 실측. 손 떨림 허용 8px · 길게 누름 400ms = 안드로이드 기본값(참고 앱이 쓰는 손짓 감지기의 기본) — 지어낸 값이 없다.
 * 좌표는 서버 화면 안의 0~1 비율(lib/agent/remote/input.ts). 스크롤 양은 서버 화면의 px. 손님이 넣는 글자는 여기를 지나지 않는다.
 */
export const GESTURE = { edgePx: 48, zoomMin: 1, zoomMax: 4, touchSlopPx: 8, longPressMs: 400 } as const;

export type GestureMode = "direct" | "trackpad";
/** 그림 상자 — 확대 1배일 때 서버 화면이 놓이는 자리(화면 좌표). 상자 밖은 잘린다 */
export type GestureBox = { left: number; top: number; width: number; height: number };
export type GestureView = { mode: GestureMode; zoom: number; pan: { x: number; y: number }; cursor: { x: number; y: number } | null; pressing: boolean };
export type GestureOut =
  | { type: "down" | "move" | "up" | "context"; x: number; y: number }
  | { type: "scroll"; dx: number; dy: number; x: number; y: number };
export type Gestures = {
  down(id: number, point: Point): void;
  move(id: number, point: Point): void;
  up(id: number, point: Point): void;
  cancel(id: number): void;
  /** 붙인 마우스의 휠 — 가리킨 자리에서 */
  wheel(point: Point, dx: number, dy: number): void;
  setMode(mode: GestureMode): void;
  /** [포인터 가운데로] — 포인터를 보이는 영역 가운데로 */
  recenter(): void;
  view(): GestureView;
  /** 화면이 닫힘 — 누른 것이 있으면 떼고 시계를 끈다 */
  dispose(): void;
};
type Point = { x: number; y: number };
type Phase = "idle" | "pending" | "pointing" | "dragging" | "scrolling" | "two" | "rest";

export function createGestures(opts: {
  clock: HandoverClock;
  /** 서버로 — move 는 부르는 쪽이 초당 60번으로 합친다(moveCoalescer) */
  send(input: GestureOut): void;
  /** 누르기 — 부르는 쪽이 입력칸이면 키보드를 띄우고(이 손짓 안에서 곧바로 불러야 한다) 서버로 보낸다 */
  tap(x: number, y: number): void;
  caps(): LiveCaps | null;
  layout(): { box: GestureBox; media: { width: number; height: number } };
  onView(view: GestureView): void;
  /** 길게 눌러 잡았을 때(끌기 시작) — 진동 등 */
  onPress?(): void;
  mode?: GestureMode;
}): Gestures {
  const { clock } = opts;
  let mode: GestureMode = opts.mode ?? "direct";
  let zoom = 1, pan = { x: 0, y: 0 }, cursor: Point | null = null;
  let phase: Phase = "idle", pressed = false;
  const fingers = new Map<number, Point>();
  let start: Point = { x: 0, y: 0 }, last: Point = { x: 0, y: 0 };
  let hold: Cancel | null = null;
  let two = { dist: 1, zoom: 1, center: { x: 0, y: 0 }, scaling: false };
  /** 두 손가락 톡 — 둘째 손가락이 닿은 시각 · 첫 사이 점 · 움직였는가 */
  let twoTap: { at: number; center: Point; moved: boolean } | null = null;
  let wheelAcc = { dx: 0, dy: 0, at: { x: 0.5, y: 0.5 } }, wheelTimer: Cancel | null = null, wheelLast = -Infinity;

  const mouse = () => supports(opts.caps(), "down");
  const show = () => opts.onView({ mode, zoom, pan: { ...pan }, cursor: cursor && { ...cursor }, pressing: pressed });
  const geometry = () => opts.layout();
  const maxPan = (box: GestureBox) => ({ x: box.width * (zoom - 1), y: box.height * (zoom - 1) });
  const clampPan = (box: GestureBox) => { const max = maxPan(box); pan = { x: Math.min(Math.max(pan.x, 0), max.x), y: Math.min(Math.max(pan.y, 0), max.y) }; };
  const unitAt = (point: Point) => { const { box, media } = geometry(); const hit = pointInMedia(point, box, media, "fill", pan, zoom); return { x: hit.x, y: hit.y }; };
  const onScreen = (unit: Point) => { const { box } = geometry(); return { x: box.left + unit.x * box.width * zoom - pan.x, y: box.top + unit.y * box.height * zoom - pan.y }; };
  const viewCenter = () => { const { box } = geometry(); return unitAt({ x: box.left + box.width / 2, y: box.top + box.height / 2 }); };
  /** 서버 화면 px / 이 화면 px — 끈 거리를 서버 화면의 스크롤 양으로 */
  const ratio = () => { const { box, media } = geometry(); return { x: media.width / (box.width * zoom), y: media.height / (box.height * zoom) }; };
  const clampUnit = (unit: Point) => ({ x: Math.min(Math.max(unit.x, 0), 1), y: Math.min(Math.max(unit.y, 0), 1) });

  /* 트랙패드: 포인터가 보이는 영역 가장자리 48px 안이면 보이는 영역을 그쪽으로 민다(포인터가 48px 선에 머물도록 — 더 밀 수 없으면 거기서 멈춘다) */
  const edgePush = () => {
    if (!cursor) return;
    const { box } = geometry(), at = onScreen(cursor), edge = GESTURE.edgePx;
    const max = maxPan(box);
    if (max.x <= 0 && max.y <= 0) return;
    let dx = 0, dy = 0;
    if (at.x < box.left + edge) dx = at.x - (box.left + edge); else if (at.x > box.left + box.width - edge) dx = at.x - (box.left + box.width - edge);
    if (at.y < box.top + edge) dy = at.y - (box.top + edge); else if (at.y > box.top + box.height - edge) dy = at.y - (box.top + box.height - edge);
    if (dx || dy) { pan = { x: pan.x + dx, y: pan.y + dy }; clampPan(box); }
  };

  const sendAt = (type: "down" | "move" | "up", unit: Point) => opts.send({ type, x: unit.x, y: unit.y });
  const release = () => { if (!pressed) return; pressed = false; sendAt("up", cursor ?? viewCenter()); };
  const stopHold = () => { hold?.(); hold = null; };

  /* 휠(두 손가락 스크롤 · 마우스 휠) — 초당 60번까지 모아서 보낸다 */
  const flushWheel = () => {
    wheelTimer = null;
    const { dx, dy, at } = wheelAcc;
    wheelAcc = { dx: 0, dy: 0, at };
    const ix = Math.round(dx), iy = Math.round(dy);
    if (!ix && !iy) return;
    wheelLast = clock.now();
    const limit = LIVE_INPUT_LIMITS.scroll;
    opts.send({ type: "scroll", dx: Math.max(-limit, Math.min(limit, ix)), dy: Math.max(-limit, Math.min(limit, iy)), x: at.x, y: at.y });
  };
  const queueWheel = (dx: number, dy: number, at: Point) => {
    wheelAcc = { dx: wheelAcc.dx + dx, dy: wheelAcc.dy + dy, at };
    if (wheelTimer) return;
    const wait = wheelLast + 1000 / LIVE_INPUT_LIMITS.moveHz - clock.now();
    if (wait <= 0) flushWheel(); else wheelTimer = clock.after(flushWheel, wait);
  };
  /** 끈 거리(이 화면 px) — 확대해 있으면 먼저 보이는 영역을 옮기고, 끝에 닿아 남은 몫만 서버 화면을 스크롤한다(손가락을 따라 내용이 움직이게) */
  const slide = (delta: Point, at: Point) => {
    const { box } = geometry();
    const before = { ...pan };
    pan = { x: pan.x - delta.x, y: pan.y - delta.y }; clampPan(box);
    const rest = { x: delta.x + (pan.x - before.x), y: delta.y + (pan.y - before.y) };
    const r = ratio();
    if (Math.abs(rest.x) + Math.abs(rest.y) > 0) queueWheel(-rest.x * r.x, -rest.y * r.y, at);
  };

  const pointerTo = (point: Point) => {
    if (mode === "direct") cursor = unitAt(point);
    else {
      const { box } = geometry();
      const base = cursor ?? viewCenter();
      cursor = clampUnit({ x: base.x + (point.x - last.x) / (box.width * zoom), y: base.y + (point.y - last.y) / (box.height * zoom) });
      edgePush();
    }
    sendAt("move", cursor);
  };

  const twoState = () => {
    const [a, b] = [...fingers.values()];
    return { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  return {
    down(id, point) {
      fingers.set(id, point);
      if (fingers.size === 1) {
        phase = "pending"; start = point; last = point;
        stopHold();
        hold = clock.after(() => {
          hold = null;
          if (phase !== "pending" || !mouse()) return;
          // 길게 눌렀다 — 그 자리(트랙패드는 포인터 자리)를 누른 채로 잡는다
          cursor = mode === "direct" ? unitAt(start) : cursor ?? viewCenter();
          pressed = true; phase = "dragging";
          sendAt("down", cursor);
          opts.onPress?.();
          show();
        }, GESTURE.longPressMs);
        return;
      }
      if (fingers.size === 2) {
        stopHold();
        release();
        const now = twoState();
        two = { dist: now.dist, zoom, center: now.center, scaling: false };
        twoTap = phase === "pending" || phase === "idle" ? { at: clock.now(), center: now.center, moved: false } : null;
        phase = "two";
        show();
      }
    },
    move(id, point) {
      if (!fingers.has(id)) return;
      fingers.set(id, point);
      if (phase === "pending") {
        if (Math.hypot(point.x - start.x, point.y - start.y) <= GESTURE.touchSlopPx) return;
        stopHold();
        phase = mouse() ? "pointing" : "scrolling";
      }
      if (phase === "pointing" || phase === "dragging") { pointerTo(point); last = point; show(); return; }
      if (phase === "scrolling") { slide({ x: point.x - last.x, y: point.y - last.y }, unitAt(point)); last = point; show(); return; }
      if (phase === "two" && fingers.size >= 2) {
        const { box } = geometry();
        const now = twoState();
        if (twoTap && (Math.hypot(now.center.x - twoTap.center.x, now.center.y - twoTap.center.y) > GESTURE.touchSlopPx || Math.abs(now.dist - two.dist) > GESTURE.touchSlopPx)) twoTap.moved = true;
        // 오므리기/벌리기 — 간격이 손 떨림의 2배를 넘으면 시작(안드로이드 확대 감지기와 같다), 그때 간격을 기준으로. 손가락 사이 점 아래의 내용이 그 자리에 머물게 확대한다
        if (!two.scaling && Math.abs(now.dist - two.dist) > GESTURE.touchSlopPx * 2) two = { ...two, dist: now.dist, zoom, scaling: true };
        const nextZoom = !two.scaling ? zoom : Math.min(GESTURE.zoomMax, Math.max(GESTURE.zoomMin, two.zoom * (now.dist / two.dist)));
        if (nextZoom !== zoom) {
          const cx = (two.center.x - box.left + pan.x) / zoom, cy = (two.center.y - box.top + pan.y) / zoom;
          zoom = nextZoom;
          pan = { x: cx * zoom - (two.center.x - box.left), y: cy * zoom - (two.center.y - box.top) };
          clampPan(box);
        }
        // 손가락 사이 점이 움직인 만큼 — 스크롤
        slide({ x: now.center.x - two.center.x, y: now.center.y - two.center.y }, cursor && mode === "trackpad" ? cursor : unitAt(now.center));
        two = { ...two, center: now.center };
        show();
      }
    },
    up(id, point) {
      if (!fingers.has(id)) return;
      fingers.delete(id);
      const was = phase;
      if (was === "two" || was === "rest") {
        // 두 손가락 톡 → 오른쪽 클릭(첫 손가락이 떨어질 때 한 번)
        if (was === "two" && twoTap && !twoTap.moved && !two.scaling && clock.now() - twoTap.at <= GESTURE.longPressMs && supports(opts.caps(), "context")) {
          const at = mode === "trackpad" ? cursor ?? viewCenter() : unitAt(twoTap.center);
          opts.send({ type: "context", x: at.x, y: at.y });
        }
        twoTap = null;
        if (fingers.size === 0) { if (wheelTimer) { wheelTimer(); flushWheel(); } phase = "idle"; }
        else phase = "rest"; // 두 손가락 뒤 남은 손가락은 뗄 때까지 무시한다
        return;
      }
      if (fingers.size > 0) return;
      stopHold();
      phase = "idle";
      if (was === "dragging") { release(); show(); return; }
      if (was === "scrolling") { if (wheelTimer) { wheelTimer(); flushWheel(); } return; }
      if (was === "pending") {
        // 톡 — 보통은 손가락 자리, 트랙패드는 포인터 자리
        const at = mode === "direct" ? unitAt(point) : cursor ?? viewCenter();
        if (mode === "direct" && mouse()) cursor = at;
        opts.tap(at.x, at.y);
        show();
      }
    },
    cancel(id) {
      if (!fingers.has(id)) return;
      fingers.delete(id);
      if (fingers.size > 0 && phase !== "dragging") return;
      stopHold();
      release();
      phase = fingers.size ? "rest" : "idle";
      show();
    },
    wheel(point, dx, dy) { queueWheel(dx, dy, unitAt(point)); },
    setMode(next) {
      if (next === mode) return;
      release();
      mode = next;
      if (mode === "trackpad" && !cursor) cursor = viewCenter();
      show();
    },
    recenter() {
      cursor = viewCenter();
      if (mouse()) sendAt("move", cursor);
      show();
    },
    view: () => ({ mode, zoom, pan: { ...pan }, cursor: cursor && { ...cursor }, pressing: pressed }),
    dispose() { stopHold(); release(); wheelTimer?.(); wheelTimer = null; fingers.clear(); phase = "idle"; },
  };
}

/**
 * 전체 화면 안의 그림 상자 — 서버 화면을 가로 꽉 채우고 비율을 지켜 세로 가운데(화면 실측 2-9: 16:9 영상 411×231dp 가 화면 세로 가운데).
 * 서버 화면이 세로로 길어 높이가 넘치면 높이에 맞춰 가로 가운데.
 */
export function fullscreenBox(screen: { width: number; height: number }, media: { width: number; height: number }): GestureBox {
  if (!(screen.width > 0 && screen.height > 0 && media.width > 0 && media.height > 0)) return { left: 0, top: 0, width: 0, height: 0 };
  let width = screen.width, height = screen.width * (media.height / media.width);
  if (height > screen.height) { height = screen.height; width = screen.height * (media.width / media.height); }
  return { left: (screen.width - width) / 2, top: (screen.height - height) / 2, width, height };
}
