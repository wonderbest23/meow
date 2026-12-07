import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 첫 화면 블랙홀 렌즈(2026-12-05 사장님: "블랙홀 누르면 마우스에 따라 움직이게 왜곡되게") — PR 마다 크롬 없이 지키는 규칙.
 * 실제 화면에서 다시 재는 것(375 넘침 · 글 · 단추 · 출처가 캔버스 위에서 눌림 · 끌면 켜지고 떼면 돌아옴 · 움직임 줄이기면 꺼짐)은 scripts/ui-rules.d/hero-lens.mjs.
 *   a) 대체 길: WebGL 없음 · 셰이더 실패 · 그래픽 장치 잃음 · 움직임 줄이기 → data-lens="off", 영상은 그대로 그려져 있고 캔버스는 투명
 *   b) 넘침 없음: 캔버스는 판 안(absolute · inset 0 · 100%), 판이 overflow: hidden
 *   c) 글 · 화살표 · 출처는 캔버스 위 · 캔버스는 누르기를 받지 않는다 · 누르기는 판에서 듣고 링크 · 단추에서 시작한 것은 건너뛴다
 *   d) 멈춤: 탭이 숨거나(visibilitychange) 첫 화면이 화면 밖(IntersectionObserver)이면 그리기 고리를 취소한다 — 가짜 raf 로 실제로 돌려 본다
 *   e) 세로 스크롤을 막지 않는다: 판 touch-action: pan-y · 첫 움직임이 세로면 렌즈를 켜지 않는다
 *   f) 셈: 쉬면 영상과 똑같고(세기 0 · 블랙홀 자리) · 떼면 블랙홀 자리로 돌아와 멈춘다 · cover 좌표가 CSS 와 같다 · 화소 비율 상한 2
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => { try { return readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); } catch { return ""; } };
const lensSrc = read("components/intro-site/hero-lens.tsx");
const introSrc = read("components/intro-site/intro-site.tsx");
const cssRaw = read("components/intro-site/intro-site.module.css");
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, "");
/** 한 선택자(글자 그대로)의 선언 — 휴대폰 기본(맨 위 단계) */
function decl(selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `CSS 에 ${selector} 가 없다`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries(body.split(";").map(part => part.trim()).filter(Boolean).map(part => [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1).trim()]));
}
let lib: typeof import("../lib/landing/hero-lens") | null = null;
void (async () => {
try { lib = await import("../lib/landing/hero-lens"); } catch { lib = null; }
const need = () => { assert.ok(lib, "lib/landing/hero-lens.ts 가 없다"); return lib!; };

await rule("첫 화면 판 안에 렌즈 캔버스가 영상 바로 뒤 · 가림막 앞에 있다", () => {
  assert.ok(lensSrc, "components/intro-site/hero-lens.tsx 가 없다");
  const frame = introSrc.slice(introSrc.indexOf("styles.heroFrame"), introSrc.indexOf("styles.heroCredit"));
  const video = frame.indexOf("<video"), lens = frame.indexOf("<HeroLens"), veil = frame.indexOf("styles.heroVeil"), text = frame.indexOf("styles.heroText");
  assert.ok(video >= 0, "첫 화면 영상(<video>)이 없어졌다 — 대체 길은 영상 그대로여야 한다");
  assert.ok(lens > video && lens < veil && veil < text, `순서 영상 ${video} → 렌즈 ${lens} → 가림막 ${veil} → 글 ${text} 가 아니다`);
  assert.match(lensSrc, /<canvas[^>]*className=\{styles\.heroLens\}[^>]*data-lens="off"[^>]*aria-hidden="true"/, "캔버스는 처음에 data-lens=\"off\" · 화면 읽기에서 숨김");
});

await rule("a) 대체 길 — WebGL 없음 · 셰이더 실패 · 장치 잃음 · 움직임 줄이기면 off(그리지 않음), 영상은 손대지 않는다", () => {
  assert.match(lensSrc, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/, "움직임 줄이기 확인이 없다");
  assert.match(lensSrc, /if \(motion\.matches\) return off\(\)/, "움직임 줄이기면 바로 off 로 끝나야 한다");
  assert.match(lensSrc, /getContext\("webgl"/, "WebGL 맥락을 열지 않는다");
  assert.match(lensSrc, /if \(!gl\) return off\(\)/, "WebGL 이 없으면 off");
  assert.match(lensSrc, /if \(!program\) return off\(\)/, "셰이더가 실패하면 off");
  assert.match(lensSrc, /webglcontextlost[\s\S]{0,40}onLost|"webglcontextlost", onLost/, "그래픽 장치를 잃으면 off");
  assert.match(lensSrc, /const off = \(\) => \{ canvas\.dataset\.lens = "off"; \}/, "off 는 캔버스 표시만 바꾼다");
  // 렌즈는 영상 요소를 숨기거나 멈추거나 바꾸지 않는다(읽기만 — 프레임을 바탕으로 쓴다)
  assert.doesNotMatch(lensSrc, /video\.(pause|play|remove|style|src\s*=|hidden)|\.heroVideo/, "렌즈가 영상 요소를 건드린다");
  const lens = decl(".heroLens"), active = decl(`.heroLens[data-lens="active"]`);
  assert.equal(lens.opacity, "0", "쉬는 동안 · 대체 길에서 캔버스는 투명(영상이 그대로 보임)");
  assert.equal(active.opacity, "1");
  assert.doesNotMatch(css, /\.heroLens\[data-lens="(off|rest)"\]/, "off · rest 에서 캔버스를 보이게 하는 규칙이 있다");
});

await rule("b) 넘침 없음 — 캔버스는 판 안을 꽉 채우고 판은 overflow: hidden", () => {
  const lens = decl(".heroLens"), frame = decl(".heroFrame");
  assert.equal(lens.position, "absolute"); assert.equal(lens.inset, "0");
  assert.equal(lens.width, "100%"); assert.equal(lens.height, "100%");
  assert.equal(frame.overflow, "hidden", "판이 overflow: hidden 이 아니다");
});

await rule("c) 글 · 단추 · 출처는 캔버스 위 · 캔버스는 누르기를 받지 않는다 · 링크 · 단추에서 시작한 누르기는 건너뛴다", () => {
  const lens = decl(".heroLens"), veil = decl(".heroVeil"), video = decl(".heroVideo");
  assert.equal(lens["pointer-events"], "none", "캔버스가 누르기를 가로챈다");
  assert.ok(Number(lens["z-index"]) >= Number(video["z-index"]) && Number(lens["z-index"]) < Number(veil["z-index"]), `z-index 영상 ${video["z-index"]} ≤ 렌즈 ${lens["z-index"]} < 가림막 ${veil["z-index"]} 이 아니다`);
  for (const sel of [".heroText", ".heroChevron", ".heroCredit"]) assert.ok(!decl(sel)["z-index"] || Number(decl(sel)["z-index"]) > Number(lens["z-index"]), `${sel} 가 캔버스 아래로 갔다`);
  assert.match(lensSrc, /closest\?\.\("a, button/, "링크 · 단추에서 시작한 누르기를 렌즈가 가져간다");
  assert.match(lensSrc, /frame\.addEventListener\("pointerdown"/, "누르기는 판(부모)에서 듣는다");
  // preventDefault 는 그래픽 장치 잃음(onLost)에서만 — 누르기 · 스크롤의 기본 동작은 막지 않는다
  const blocks = lensSrc.split("\n").filter(line => line.includes("preventDefault") && !line.includes("onLost"));
  assert.deepEqual(blocks, [], "누르기 기본 동작(클릭 · 스크롤)을 막는다");
  assert.doesNotMatch(lensSrc, /passive: false|touchstart|touchmove/, "터치 기본 동작을 막을 수 있는 듣기가 있다");
});

await rule("d) 멈춤 — visibilitychange · IntersectionObserver 가 그리기 고리를 멈춘다(소스 연결)", () => {
  assert.match(lensSrc, /addEventListener\("visibilitychange", onVisibility\)/);
  assert.match(lensSrc, /loop\.setVisible\(document\.visibilityState === "visible"\)/);
  assert.match(lensSrc, /new IntersectionObserver\([^]*?loop\.setOnScreen\(entry\.isIntersecting\)/);
  assert.match(lensSrc, /cancelAnimationFrame/);
  assert.match(lensSrc, /removeEventListener\("visibilitychange", onVisibility\)[^]*io\?\.disconnect\(\)/, "닫을 때 듣기를 풀지 않는다");
});

await rule("d) 멈춤 — 가짜 raf 로 돌려 본다: 숨으면 취소 · 다시 보이면 이어서 · 화면 밖이면 취소 · 쉬면 저절로 멈춤", () => {
  const { createLensLoop } = need();
  let next = 1; const queued = new Map<number, (t: number) => void>(); let frames = 0, restAfter = Infinity;
  const loop = createLensLoop({ raf: cb => { const id = next++; queued.set(id, cb); return id; }, caf: id => { queued.delete(id); }, frame: () => { frames++; return frames < restAfter; } });
  const flush = () => { const list = [...queued.entries()]; queued.clear(); for (const [, cb] of list) cb(frames * 16); };
  assert.equal(loop.running(), false, "누르기 전에는 돌지 않는다");
  loop.setActive(true); assert.equal(loop.running(), true);
  flush(); flush(); assert.equal(frames, 2);
  loop.setVisible(false); assert.equal(loop.running(), false, "탭이 숨었는데 다음 장면이 예약돼 있다"); assert.equal(queued.size, 0);
  flush(); assert.equal(frames, 2, "숨은 동안 그렸다");
  loop.setVisible(true); assert.equal(loop.running(), true, "다시 보이는데 이어지지 않는다");
  loop.setOnScreen(false); assert.equal(queued.size, 0, "화면 밖인데 다음 장면이 예약돼 있다");
  loop.setOnScreen(true); flush();
  restAfter = frames + 2; flush(); flush(); flush();
  assert.equal(loop.running(), false, "쉬는 자리로 돌아왔는데 계속 돈다");
  loop.setActive(true); loop.stop(); assert.equal(queued.size, 0, "닫았는데 예약이 남았다");
});

await rule("e) 세로 스크롤 — 판 touch-action: pan-y · 첫 움직임이 세로면 렌즈를 켜지 않는다", () => {
  const { touchIntent } = need();
  assert.equal(decl(".heroFrame")["touch-action"], "pan-y");
  assert.equal(touchIntent(2, 30, 20), "scroll");
  assert.equal(touchIntent(-30, 6, 20), "lens");
  assert.equal(touchIntent(1, 2, 20), "wait");
  assert.equal(touchIntent(1, 2, 400), "lens", "가만히 누르고 있으면 렌즈");
  assert.match(lensSrc, /intent === "scroll"\) \{ clearTimeout\(touch\.timer\); touch = null; return; \}/, "세로면 손가락을 놓아 준다");
  assert.match(lensSrc, /addEventListener\("pointercancel", release\)/, "브라우저가 스크롤로 가져가면(pointercancel) 렌즈를 놓는다");
});

await rule("f) 셈 — 쉬면 영상 그대로 · 떼면 블랙홀 자리로 돌아와 멈춤 · cover 좌표 · 화소 비율 2", () => {
  const { coverMap, videoToFrame, stepLens, restingLens, lensAtRest, lensUniforms, LENS_REST_VIDEO, VIDEO_POSITION, MAX_DPR } = need();
  assert.equal(MAX_DPR, 2);
  assert.match(lensSrc, /Math\.min\(window\.devicePixelRatio \|\| 1, MAX_DPR\)/, "화소 비율 상한을 쓰지 않는다");
  assert.equal(decl(".heroVideo")["object-position"], `${VIDEO_POSITION.x * 100}% ${VIDEO_POSITION.y * 100}%`, "셰이더 cover 좌표가 CSS object-position 과 다르다");
  // 375 × 796 판 · 1280 × 720 영상: 세로를 꽉 채우고 가로 가운데를 자른다 → 블랙홀 자리 = 판 (0.5, 0.46)
  const c = coverMap(351, 796, 1280, 720), rest = videoToFrame(c, LENS_REST_VIDEO);
  assert.ok(Math.abs(rest.x - 0.5) < 1e-9 && Math.abs(rest.y - 0.46) < 1e-9, `휴대폰 블랙홀 자리 ${rest.x},${rest.y}`);
  const wide = coverMap(1600, 700, 1920, 1080);
  assert.ok(Math.abs(wide.sx - 1) < 1e-9 && wide.sy < 1 && wide.oy > 0, "넓은 판은 가로를 채우고 세로를 자른다");
  // 쉬는 상태 = 세기 0 → 셰이더 세기 값 0(영상과 똑같이 보임)
  const still = restingLens(rest), u0 = lensUniforms(still, 351, 796);
  assert.equal(u0.pull, 0); assert.equal(u0.ring, 0); assert.equal(u0.chroma, 0);
  // 끌기: 왼쪽으로 끌면 렌즈가 따라가고 세기가 1 쪽으로
  let s = still;
  for (let i = 0; i < 60; i++) s = stepLens(s, { pressed: true, target: { x: 0.18, y: 0.55 }, rest }, 1 / 60);
  assert.ok(Math.abs(s.x - 0.18) < 0.03 && s.strength > 0.95, `1초 끌었는데 렌즈 ${s.x.toFixed(3)} · 세기 ${s.strength.toFixed(2)}`);
  // 떼면 넘치지 않고(판 밖으로 튀지 않고) 블랙홀 자리로 돌아와 정확히 쉰다
  let minX = s.x, maxX = s.x, frames = 0;
  while (!lensAtRest(s) && frames < 600) { s = stepLens(s, { pressed: false, target: { x: 0.18, y: 0.55 }, rest }, 1 / 60); minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); frames++; }
  assert.ok(lensAtRest(s), "10초가 지나도 쉬는 자리로 돌아오지 않는다");
  assert.equal(s.x, rest.x); assert.equal(s.y, rest.y);
  assert.ok(maxX <= rest.x + 0.02, `돌아올 때 블랙홀 자리를 ${(maxX - rest.x).toFixed(3)} 넘쳤다`);
  assert.ok(frames < 180, `돌아오는 데 ${frames} 장면(3초 넘음)`);
  // 탭 전환 뒤 큰 dt 에도 튀지 않는다
  const jump = stepLens(restingLens(rest), { pressed: true, target: { x: 0.9, y: 0.1 }, rest }, 5);
  assert.ok(jump.x > 0 && jump.x < 1 && jump.y > 0 && jump.y < 1, "큰 dt 한 걸음에 렌즈가 판 밖으로 튀었다");
});

if (failures.length) { console.log(`\n${failures.length} 규칙 실패: ${failures.join(" · ")}`); process.exitCode = 1; }
})();
