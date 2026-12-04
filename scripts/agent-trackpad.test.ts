import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HandoverClock } from "../lib/agent/remote/handover";
import { LEGACY_INPUTS, LIVE_INPUTS } from "../lib/agent/remote/input";
import { readTrackpadMode, TRACKPAD_KEY, writeTrackpadMode } from "../lib/agent/remote/storage";
import { createGestures, fullscreenBox, GESTURE, type GestureMode, type GestureOut, type GestureView } from "../lib/agent/remote/trackpad";

/*
 * 넘겨받기 전체 화면의 손짓 · 생김새 — 실제 AI · 브라우저 · 네트워크 0(가짜 시계 · 가짜 손가락).
 * 근거: 참고 앱 코드 실측(02 문서 6-2: 트랙패드 · 가장자리 48dp · 오므려 확대 · 끝나면 mouseup) · 화면 실측(10 문서 2-9: 단추 자리 · 크기 · 색 · 사용법 몸짓).
 * 1) 숫자: 48px · 1~4배 · 손 떨림 8px · 길게 누름 400ms(안드로이드 기본), 그림 상자 = 가로 꽉 · 세로 가운데
 * 2) 보통: 톡 = 그 자리 누르기 · 밀기 = 포인터가 손가락을 따라감 · 길게 누른 뒤 = 끌기(down → move → up)
 * 3) 두 손가락: 밀기 = 서버 화면 스크롤(손가락을 따라) · 오므리기 = 1~4배, 손가락 사이 점 아래 내용은 그 자리 · 확대 중에는 보이는 영역을 먼저 옮김
 * 4) 트랙패드: 상대 이동(화면에서 1:1) · 톡/끌기는 포인터 자리 · 가장자리 48px 에서 보이는 영역을 민다(1배면 밀 것이 없다)
 * 5) down 은 반드시 up — 무작위 손짓 2천 걸음 · 두 번째 손가락 · 취소 · 닫힘
 * 6) 예전 작업 서버: down/move/up 을 보내지 않는다(밀기 = 스크롤, 톡 = 누르기) · [포인터 가운데로]
 * 7) 트랙패드 켜짐은 기기에 기억(글 · 화면은 담지 않음)
 * 8) 전체 화면 생김새: 실측 값 그대로 · 단추는 실측된 것만 · 붙여넣은 글 · 화면 그림을 남기지 않음
 * 9) 키보드 초점: 서버 화면을 누르는 손짓은 키보드 초점을 빼앗지 않는다 · 입력칸을 누르면 손가락 · 마우스 모두 키보드가 뜬다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

const SCREEN = { width: 412, height: 915 }, MEDIA = { width: 412, height: 640 };
const BOX = fullscreenBox(SCREEN, MEDIA);

function rig(opts: { caps?: readonly string[] | null; mode?: GestureMode } = {}) {
  let at = 0;
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const item = { fn, at: at + ms, off: false }; timers.push(item); return () => { item.off = true; }; } };
  const advance = (ms: number) => { const end = at + ms; for (;;) { const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; at = due.at; due.off = true; due.fn(); } at = end; };
  const sent: GestureOut[] = [], taps: Array<{ x: number; y: number }> = [];
  let view: GestureView | null = null, presses = 0;
  const caps = opts.caps === null ? null : { inputs: [...(opts.caps ?? LIVE_INPUTS)] };
  const g = createGestures({ clock, send: (input) => sent.push(input), tap: (x, y) => taps.push({ x, y }), caps: () => caps, layout: () => ({ box: BOX, media: MEDIA }), onView: (next) => { view = next; }, onPress: () => { presses++; }, ...(opts.mode ? { mode: opts.mode } : {}) });
  /** 화면 점(그림 상자 안 0~1) */
  const p = (u: number, v: number) => ({ x: BOX.left + u * BOX.width, y: BOX.top + v * BOX.height });
  const types = () => sent.map((item) => item.type);
  return { g, sent, taps, advance, p, types, view: () => view ?? g.view(), presses: () => presses };
}

async function main() {
  await rule("1) 숫자 — 가장자리 48px · 확대 1~4배(참고 앱 실측) · 손 떨림 8px · 길게 누름 400ms(안드로이드 기본)", () => {
    assert.deepEqual({ ...GESTURE }, { edgePx: 48, zoomMin: 1, zoomMax: 4, touchSlopPx: 8, longPressMs: 400 });
  });

  await rule("1) 그림 상자 — 가로 꽉 · 세로 가운데(실측: 16:9 영상 411.4×231 이 화면 914.3 의 가운데) · 세로로 길면 높이에 맞춤", () => {
    const wide = fullscreenBox({ width: 411.4, height: 914.3 }, { width: 1280, height: 720 });
    assert.ok(near(wide.width, 411.4) && near(wide.height, 231.4125) && near(wide.left, 0) && near(wide.top, (914.3 - 231.4125) / 2), JSON.stringify(wide));
    assert.ok(Math.abs(wide.top - 341.3) < 0.6, "실측 영상 위끝 341.3dp");
    assert.deepEqual(BOX, { left: 0, top: 137.5, width: 412, height: 640 });
    const tall = fullscreenBox({ width: 412, height: 600 }, MEDIA);
    assert.ok(near(tall.height, 600) && near(tall.width, 386.25) && near(tall.left, 12.875) && tall.top === 0);
  });

  await rule("2) 보통 — 톡 = 그 자리 누르기(서버로 가는 것은 tap 하나 · 입력칸 처리는 손짓 안에서 곧바로)", () => {
    const r = rig();
    r.g.down(1, r.p(0.25, 0.5)); r.g.move(1, { x: r.p(0.25, 0.5).x + 5, y: r.p(0.25, 0.5).y }); r.g.up(1, r.p(0.25, 0.5));
    assert.equal(r.taps.length, 1); assert.ok(near(r.taps[0].x, 0.25) && near(r.taps[0].y, 0.5));
    assert.equal(r.sent.length, 0, "누르기는 부르는 쪽이 보낸다(입력칸이면 키보드부터)");
  });

  await rule("2) 보통 — 밀기 = 포인터가 손가락을 따라감(move) · 누르지 않음", () => {
    const r = rig();
    r.g.down(1, r.p(0.2, 0.2)); r.g.move(1, r.p(0.3, 0.2)); r.g.move(1, r.p(0.4, 0.3)); r.g.up(1, r.p(0.4, 0.3));
    assert.deepEqual(r.types(), ["move", "move"]);
    const lastMove = r.sent.at(-1)!; assert.ok(near(lastMove.x, 0.4) && near(lastMove.y, 0.3), "손가락 자리 그대로");
    assert.equal(r.taps.length, 0);
    assert.ok(r.view().cursor && near(r.view().cursor!.x, 0.4), "포인터를 그린다");
  });

  await rule("2) 보통 — 길게 누른 뒤(400ms) 움직이면 끌기: down → move → up, 399ms 는 아직", () => {
    const r = rig();
    r.g.down(1, r.p(0.1, 0.1));
    r.advance(399); assert.equal(r.sent.length, 0);
    r.advance(1); assert.deepEqual(r.types(), ["down"]); assert.ok(near(r.sent[0].x, 0.1)); assert.equal(r.presses(), 1); assert.equal(r.view().pressing, true);
    r.g.move(1, r.p(0.5, 0.1)); r.g.up(1, r.p(0.5, 0.1));
    assert.deepEqual(r.types(), ["down", "move", "up"]); assert.ok(near(r.sent[2].x, 0.5), "뗀 자리에서 뗀다");
    assert.equal(r.taps.length, 0, "끌기는 누르기가 아니다"); assert.equal(r.view().pressing, false);
  });

  await rule("3) 두 손가락 — 밀기 = 스크롤(손가락을 따라: 위로 밀면 아래로) · 초당 60번까지 모음", () => {
    const r = rig();
    r.g.down(1, r.p(0.4, 0.5)); r.g.down(2, r.p(0.6, 0.5));
    for (let i = 1; i <= 10; i++) { r.g.move(1, { x: r.p(0.4, 0.5).x, y: r.p(0.4, 0.5).y - i * 10 }); r.g.move(2, { x: r.p(0.6, 0.5).x, y: r.p(0.6, 0.5).y - i * 10 }); }
    r.advance(20);
    r.g.up(1, r.p(0.4, 0.4)); r.g.up(2, r.p(0.6, 0.4));
    const scrolls = r.sent.filter((item): item is Extract<GestureOut, { type: "scroll" }> => item.type === "scroll");
    assert.ok(scrolls.length >= 1 && scrolls.length <= 3, `모아서 보낸다 — ${scrolls.length}`);
    assert.equal(scrolls.reduce((sum, item) => sum + item.dy, 0), 100, "100px 위로 밀면 서버 화면이 100px 내려간다(1배)");
    assert.ok(!r.types().includes("down") && r.taps.length === 0);
  });

  await rule("3) 오므리기/벌리기 — 1~4배에서 멈춤 · 손가락 사이 점 아래 내용은 제자리", () => {
    const r = rig();
    const c = r.p(0.3, 0.4);
    r.g.down(1, { x: c.x - 50, y: c.y }); r.g.down(2, { x: c.x + 50, y: c.y });
    r.g.move(1, { x: c.x - 55, y: c.y }); r.g.move(2, { x: c.x + 55, y: c.y });
    assert.equal(r.view().zoom, 1, "간격이 16px 안으로 흔들리면 확대하지 않는다(두 손가락 스크롤 중 흔들림)");
    for (let i = 6; i <= 100; i++) { r.g.move(1, { x: c.x - 50 - i, y: c.y }); r.g.move(2, { x: c.x + 50 + i, y: c.y }); }
    const v = r.view();
    assert.ok(near(v.zoom, 300 / 117, 1e-9), `벌리면 커진다 — 시작한 간격(117px) 기준 300/117 배: ${v.zoom}`);
    // 손가락 사이 점 아래의 서버 화면 자리 = 0.3, 0.4 그대로
    const u = (c.x - BOX.left + v.pan.x) / (BOX.width * v.zoom), w = (c.y - BOX.top + v.pan.y) / (BOX.height * v.zoom);
    assert.ok(Math.abs(u - 0.3) * BOX.width * v.zoom < 2 && Math.abs(w - 0.4) * BOX.height * v.zoom < 2, `손가락 사이 점 아래 내용이 2px 안에 머문다 — ${u} ${w}`);
    r.g.move(1, { x: c.x - 900, y: c.y }); r.g.move(2, { x: c.x + 900, y: c.y });
    assert.equal(r.view().zoom, 4, "4배에서 멈춘다");
    r.g.move(1, { x: c.x - 1, y: c.y }); r.g.move(2, { x: c.x + 1, y: c.y });
    assert.equal(r.view().zoom, 1, "1배 밑으로는 줄지 않는다"); assert.deepEqual(r.view().pan, { x: 0, y: 0 });
  });

  await rule("3) 확대 중 두 손가락 밀기 — 보이는 영역을 먼저 옮기고, 끝에 닿은 몫만 스크롤", () => {
    const r = rig();
    const c = r.p(0.5, 0.5);
    r.g.down(1, { x: c.x - 50, y: c.y }); r.g.down(2, { x: c.x + 50, y: c.y });
    for (let i = 1; i <= 100; i++) { r.g.move(1, { x: c.x - 50 - i, y: c.y }); r.g.move(2, { x: c.x + 50 + i, y: c.y }); }
    const zoomed = r.view(); assert.ok(zoomed.zoom > 1.5);
    const before = r.sent.length;
    // 아래로 100px 밀기 — 보이는 영역이 위로(pan.y 줄어듦), 아직 끝이 아니면 스크롤 없음
    r.g.move(1, { x: c.x - 100, y: c.y + 100 }); r.g.move(2, { x: c.x + 100, y: c.y + 100 }); r.advance(20);
    assert.ok(r.view().pan.y < zoomed.pan.y, "보이는 영역을 옮김");
    assert.equal(r.sent.slice(before).filter((item) => item.type === "scroll").length, 0, "끝에 닿기 전에는 서버 화면을 스크롤하지 않는다");
    r.g.move(1, { x: c.x - 100, y: c.y + 2000 }); r.g.move(2, { x: c.x + 100, y: c.y + 2000 }); r.advance(20);
    assert.equal(r.view().pan.y, 0); assert.ok(r.sent.slice(before).some((item) => item.type === "scroll" && item.dy < 0), "끝에 닿은 몫은 서버 화면을 위로 스크롤");
  });

  await rule("4) 트랙패드 — 상대 이동(화면에서 1:1) · 톡은 포인터 자리 · 길게 누른 뒤 끌기도 포인터 자리", () => {
    const r = rig({ mode: "trackpad" });
    r.g.setMode("trackpad");
    r.g.down(1, r.p(0.9, 0.9)); r.g.move(1, { x: r.p(0.9, 0.9).x + 41.2, y: r.p(0.9, 0.9).y }); r.g.up(1, { x: 0, y: 0 });
    const moved = r.sent.at(-1)!;
    assert.equal(moved.type, "move"); assert.ok(near(moved.x, 0.5 + 41.2 / 412) && near(moved.y, 0.5), `손가락 자리가 아니라 민 만큼 — ${moved.x}`);
    r.g.down(1, r.p(0.1, 0.1)); r.g.up(1, r.p(0.1, 0.1));
    assert.ok(near(r.taps[0].x, 0.6) && near(r.taps[0].y, 0.5), "톡 = 포인터 자리 누르기");
    r.g.down(1, r.p(0.2, 0.8)); r.advance(400);
    assert.equal(r.sent.at(-1)!.type, "down"); assert.ok(near(r.sent.at(-1)!.x, 0.6), "포인터 자리에서 잡는다");
    r.g.move(1, { x: r.p(0.2, 0.8).x, y: r.p(0.2, 0.8).y - 64 }); r.g.up(1, r.p(0.2, 0.7));
    assert.deepEqual(r.types().slice(-3), ["down", "move", "up"]); assert.ok(near(r.sent.at(-1)!.y, 0.4), "64px 위로 = 0.1");
    // 끝을 넘지 않는다
    r.g.down(1, r.p(0.5, 0.5)); r.g.move(1, { x: 5000, y: -5000 }); r.g.up(1, { x: 5000, y: -5000 });
    assert.deepEqual({ x: r.sent.at(-1)!.x, y: r.sent.at(-1)!.y }, { x: 1, y: 0 });
  });

  await rule("4) 트랙패드 가장자리 48px — 확대해 있으면 보이는 영역을 밀어 포인터가 48px 선에 머문다 · 1배면 밀 것이 없다", () => {
    const flat = rig({ mode: "trackpad" });
    flat.g.down(1, flat.p(0.5, 0.5)); flat.g.move(1, { x: flat.p(0.5, 0.5).x + 200, y: flat.p(0.5, 0.5).y }); flat.g.up(1, flat.p(0.5, 0.5));
    assert.deepEqual(flat.view().pan, { x: 0, y: 0 }, "1배는 밀지 않는다");
    const r = rig({ mode: "trackpad" });
    const c = r.p(0.5, 0.5);
    r.g.down(1, { x: c.x - 50, y: c.y }); r.g.down(2, { x: c.x + 50, y: c.y });
    for (let i = 1; i <= 100; i++) { r.g.move(1, { x: c.x - 50 - i, y: c.y }); r.g.move(2, { x: c.x + 50 + i, y: c.y }); }
    r.g.up(1, c); r.g.up(2, c);
    const z = r.view(); assert.ok(z.zoom > 1.5);
    r.g.recenter();
    r.g.down(1, { x: 100, y: 500 });
    for (let i = 1; i <= 30; i++) r.g.move(1, { x: 100 + i * 10, y: 500 });
    const v = r.view(), screenX = BOX.left + v.cursor!.x * BOX.width * v.zoom - v.pan.x;
    assert.ok(v.pan.x > z.pan.x, "오른쪽으로 밀었다");
    assert.ok(near(screenX, BOX.left + BOX.width - GESTURE.edgePx, 1e-6), `포인터는 오른쪽 48px 선 — ${screenX}`);
    for (let i = 31; i <= 400; i++) r.g.move(1, { x: 100 + i * 10, y: 500 });
    const end = r.view();
    assert.ok(near(end.pan.x, BOX.width * (end.zoom - 1)), "더 밀 수 없으면 멈춘다"); assert.equal(end.cursor!.x, 1, "포인터는 서버 화면 끝까지");
    r.g.up(1, { x: 0, y: 0 });
  });

  await rule("5) down 은 반드시 up — 무작위 손짓 2천 걸음(손가락 1~3 · 취소 · 모드 바꿈 · 닫힘)", () => {
    let seed = 7;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let round = 0; round < 20; round++) {
      const r = rig({ mode: rand() < 0.5 ? "trackpad" : "direct" });
      const down = new Set<number>();
      for (let step = 0; step < 100; step++) {
        const roll = rand(), id = 1 + Math.floor(rand() * 3), pt = { x: rand() * 412, y: 100 + rand() * 700 };
        if (roll < 0.25 && !down.has(id)) { r.g.down(id, pt); down.add(id); }
        else if (roll < 0.6 && down.has(id)) r.g.move(id, pt);
        else if (roll < 0.75 && down.has(id)) { r.g.up(id, pt); down.delete(id); }
        else if (roll < 0.8 && down.has(id)) { r.g.cancel(id); down.delete(id); }
        else if (roll < 0.83) r.g.setMode(rand() < 0.5 ? "trackpad" : "direct");
        else r.advance(Math.floor(rand() * 600));
        // 걸음마다: down 이 연달아 두 번 오지 않는다
        let pressed = false;
        for (const item of r.sent) { if (item.type === "down") { assert.equal(pressed, false, "down 두 번"); pressed = true; } if (item.type === "up") { assert.equal(pressed, true, "누르지 않은 up"); pressed = false; } }
      }
      r.g.dispose();
      const downs = r.sent.filter((item) => item.type === "down").length, ups = r.sent.filter((item) => item.type === "up").length;
      assert.equal(downs, ups, `round ${round}: down ${downs} · up ${ups}`);
      assert.equal(r.g.view().pressing, false);
    }
  });

  await rule("5) 끌던 중 두 번째 손가락 · 취소 · 닫힘 — 곧바로 up", () => {
    for (const end of ["second", "cancel", "dispose"] as const) {
      const r = rig();
      r.g.down(1, r.p(0.3, 0.3)); r.advance(400); r.g.move(1, r.p(0.4, 0.3));
      if (end === "second") r.g.down(2, r.p(0.6, 0.6)); else if (end === "cancel") r.g.cancel(1); else r.g.dispose();
      assert.deepEqual(r.types(), ["down", "move", "up"], end);
    }
  });

  await rule("6) 예전 작업 서버 — down/move/up 을 보내지 않는다(밀기 = 스크롤 · 톡 = 누르기 · 길게 눌러도 누르기)", () => {
    const r = rig({ caps: LEGACY_INPUTS });
    r.g.down(1, r.p(0.5, 0.5)); r.g.move(1, { x: r.p(0.5, 0.5).x, y: r.p(0.5, 0.5).y - 50 }); r.advance(20); r.g.up(1, r.p(0.5, 0.4));
    assert.deepEqual(r.types(), ["scroll"]); assert.equal((r.sent[0] as { dy: number }).dy, 50);
    r.g.down(1, r.p(0.2, 0.2)); r.advance(1000); r.g.up(1, r.p(0.2, 0.2));
    assert.equal(r.taps.length, 1); assert.ok(!r.types().some((type) => type === "down" || type === "move" || type === "up"));
    const none = rig({ caps: null });
    none.g.down(1, none.p(0.5, 0.5)); none.g.move(1, none.p(0.5, 0.2)); none.g.up(1, none.p(0.5, 0.2)); none.g.recenter();
    assert.ok(!none.types().some((type) => type === "down" || type === "move" || type === "up"), "hello 없는 서버");
  });

  await rule("6) [포인터 가운데로] — 포인터를 보이는 영역 가운데로 옮겨 알린다", () => {
    const r = rig({ mode: "trackpad" });
    r.g.down(1, r.p(0.5, 0.5)); r.g.move(1, r.p(0.9, 0.9)); r.g.up(1, r.p(0.9, 0.9));
    r.g.recenter();
    const last = r.sent.at(-1)!; assert.equal(last.type, "move"); assert.ok(near(last.x, 0.5) && near(last.y, 0.5));
  });

  await rule("7) 트랙패드 켜짐은 기기에 기억 — '1'/'0' 만", () => {
    const store = new Map<string, string>();
    const g = globalThis as unknown as { window?: unknown };
    const before = g.window;
    g.window = { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } } };
    try {
      assert.equal(readTrackpadMode(), false, "처음은 꺼짐");
      writeTrackpadMode(true); assert.equal(store.get(TRACKPAD_KEY), "1"); assert.equal(readTrackpadMode(), true);
      writeTrackpadMode(false); assert.equal(store.get(TRACKPAD_KEY), "0"); assert.equal(readTrackpadMode(), false);
      assert.equal(TRACKPAD_KEY, "oneulstart.agent.trackpad");
    } finally { g.window = before; }
  });

  const ui = (() => { try { return { tsx: read("components/agent-handover-screen.tsx"), css: read("components/agent-handover-screen.module.css"), card: read("components/agent-run-card.tsx") }; } catch { return null; } })();
  await rule("8) 전체 화면 생김새 — 실측 값 그대로(10 문서 2-9 · 캡처 경계)", () => {
    assert.ok(ui, "components/agent-handover-screen.tsx 가 있다");
    const { css } = ui!;
    const block = (selector: string) => { const at = css.indexOf(`${selector} {`); assert.ok(at >= 0, `${selector} 규칙`); return css.slice(at, css.indexOf("}", at)); };
    assert.match(block(".screen"), /position: fixed/); assert.match(block(".screen"), /background: #000000/);
    for (const name of [".round"]) { const b = block(name); assert.match(b, /width: 44px/); assert.match(b, /height: 44px/); assert.match(b, /background: #ffffff/); }
    assert.match(block(".top"), /calc\(env\(safe-area-inset-top, 0px\) \+ 16px\)/); assert.match(block(".top"), /padding: 0 16px/);
    assert.match(block(".topRight"), /gap: 10px/);
    const bottom = block(".dock"); assert.match(bottom, /padding: 0 16px/); assert.match(bottom, /calc\(env\(safe-area-inset-bottom, 0px\) \+ 12px\)/);
    const big = block(".roundBig"); assert.match(big, /width: 48px/); assert.match(big, /height: 48px/);
    const pill = block(".done"); assert.match(pill, /width: 135px/); assert.match(pill, /height: 54px/); assert.match(pill, /font-size: 17px/); assert.match(pill, /font-weight: 700/); assert.match(pill, /background: #ffffff/); assert.match(pill, /color: #000000/);
    const wait = block(".waitText"); assert.match(wait, /font-size: 16px/); assert.match(wait, /color: #b2b2b2/);
    assert.match(block(".spinner"), /width: 37px/);
    const menu = block(".menu"); assert.match(menu, /width: 154px/); assert.match(menu, /background: #000000/);
    const item = block(".menuItem"); assert.match(item, /height: 36px/); assert.match(item, /color: #b3b3b3/); assert.match(item, /font-size: 16px/); assert.match(item, /padding-left: 32px/);
    assert.match(block(".scrim"), /rgb\(0 0 0 \/ \.3\)/);
    const sheet = block(".sheet"); assert.match(sheet, /background: #1c1c1e/); assert.match(sheet, /border-radius: 32px 32px 0 0/); assert.match(sheet, /height: 50%/);
    const handle = block(".handle"); assert.match(handle, /width: 28px/); assert.match(handle, /height: 6px/); assert.match(handle, /background: #333335/);
    assert.match(block(".sheetTitle"), /font-size: 19px/); assert.match(block(".sheetTitle"), /color: #e8e8e8/);
    assert.match(block(".sheetClose"), /background: #333335/);
    assert.match(block(".helpName"), /font-size: 16px/); assert.match(block(".helpLine"), /font-size: 14px/); assert.match(block(".helpLine"), /color: #99999a/);
    assert.match(block(".helpList"), /padding: 0 24px/);
  });

  await rule("8) 단추는 실측된 것만 — 위 ← · 사용법 · 더 보기, 아래 붙여넣기 · [다 했어요] · 키보드, 메뉴 2줄, 시트 닫기", () => {
    const { tsx } = ui!;
    const buttons = [...tsx.matchAll(/data-handover="([a-z-]+)"/g)].map((hit) => hit[1]).sort();
    assert.deepEqual(buttons, ["back", "done", "help", "help-close", "keyboard", "menu", "paste", "recenter", "trackpad"].sort());
    assert.equal((tsx.match(/<button/g) ?? []).length, buttons.length, "그 밖의 단추는 없다");
    assert.ok(!/<dialog|showModal/.test(tsx), "대화 화면에 dialog 를 쓰지 않는다(전체 화면은 자리 고정 층)");
    assert.doesNotMatch(tsx, /localStorage|sessionStorage|console\.|fetch\(/, "기록 · 서버 호출은 이 부품에 없다(기억은 storage.ts)");
    assert.match(tsx, /touch-action|touchAction/, "손짓을 브라우저가 가로채지 않게");
  });

  await rule("8) 카드 — [크게 보기]가 전체 화면을 연다 · 닫힘(상태 기계) 때 함께 닫는다 · 붙여넣기 단추는 전체 화면 아래 왼쪽(실측 자리)", () => {
    const { card } = ui!;
    assert.match(card, /<AgentHandoverScreen\b/);
    assert.match(card, /shut\.current = \(\) => \{[^}]*setBig\(false\)/, "넘겨받기가 끝나면 전체 화면도 닫는다");
    assert.doesNotMatch(card, /data-agent-run-paste/, "펼친 카드의 지어낸 [붙여넣기] 자리는 없앴다 — 실측 자리는 전체 화면 아래 왼쪽");
  });

  await rule("9) 키보드 초점 — 서버 화면을 누르는 손짓은 초점을 빼앗지 않고, 입력칸을 누르면 손가락이든 마우스든 키보드가 뜬다", () => {
    const screen = read("components/agent-handover-screen.tsx");
    const box = screen.slice(screen.indexOf("<div ref={boxNode}"), screen.indexOf("<img ref={props.attachImage}"));
    // 손가락을 뗀 뒤 브라우저가 흉내 내는 마우스 누름 · 붙인 마우스의 누름은 초점을 몸통(body)으로 옮긴다 — 막는다
    assert.match(box, /onMouseDown=\{keep\}/, "서버 화면 상자는 마우스 누름의 초점 이동을 막는다");
    const down = screen.slice(screen.indexOf("const onPointerDown"), screen.indexOf("const onPointerMove"));
    assert.match(down, /if \(!isMouse\(event\)\) event\.preventDefault\(\);/, "손가락 · 펜 누름은 흉내 마우스 사건을 만들지 않는다");
    const up = screen.slice(screen.indexOf("const onPointerUp"), screen.indexOf("const onPointerCancel"));
    assert.match(up, /props\.sendPointer\(\{ type: "up", \.\.\.unit \}\); props\.focusAt\(unit\.x, unit\.y\);/, "마우스로 뗀 자리가 입력칸이면 키보드(보이지 않는 입력칸)에 초점");
    assert.match(screen, /focusAt\(x: number, y: number\): void;/);
    assert.match(screen, /tap: \(x, y\) => latest\.current\.tapAt\(x, y\)/, "손가락 톡은 tapAt(입력칸이면 초점 + 누르기)");
    const card = read("components/agent-run-card.tsx");
    assert.match(card, /tapAt=\{tapAt\} focusAt=\{focusField\}/, "카드는 같은 입력칸 판단(focusField)을 넘긴다");
  });

  if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("agent-trackpad: 숫자 · 보통 · 두 손가락 · 트랙패드 · 48px · down/up 짝 · 예전 서버 · 가운데로 · 기억 · 생김새 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
