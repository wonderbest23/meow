"use client";

/*
 * 첫 화면 블랙홀 렌즈 — 누르고 끌면(휴대폰 손가락 · PC 마우스) 빛이 중력에 끌려 휘듯 화면이 손가락을 따라 휘고, 떼면 블랙홀 자리로 부드럽게 돌아온다.
 * 블렌더 렌더는 손에 반응하지 못해 웹에서 바로 그린다 — 맨 WebGL 조각 셰이더 하나(three.js 없이 · 추가 내려받기 없음), 바탕은 지금 NASA 영상의 그 순간 프레임.
 *   휘는 식 · 용수철 · 세로 끌기 양보 · 멈춤 고리는 lib/landing/hero-lens.ts(시험 scripts/hero-lens.test.ts · 화면 규칙 scripts/ui-rules.d/hero-lens.mjs).
 *   쉬는 동안은 그리지 않는다 — 캔버스는 투명(data-lens="rest"), 영상이 그대로 보인다. 누를 때만 그리기 고리가 돌고(data-lens="active") 돌아오면 다시 멈춘다.
 *   대체 길: WebGL 이 없거나 · 움직임 줄이기 설정이거나 · 셰이더가 실패하거나 · 그래픽 장치를 잃으면 data-lens="off" — 아무것도 그리지 않고 영상 그대로.
 *   캔버스는 누르기를 받지 않는다(pointer-events: none) — 글 · 화살표 · 출처 · 상담 단추는 캔버스 위에서 그대로 눌린다. 누르기는 판(부모)에서 듣고 기본 동작을 막지 않는다.
 *   세로 스크롤은 막지 않는다: 판은 touch-action: pan-y, 손가락 첫 움직임이 세로면 렌즈를 켜지 않는다.
 *   멈춤: 탭이 숨으면(visibilitychange) · 첫 화면이 화면 밖이면(IntersectionObserver) 그리기 고리를 취소한다. 기기 화소 비율은 2 까지.
 */
import { useEffect, useRef } from "react";
import { coverMap, createLensLoop, LENS_REST_VIDEO, lensAtRest, lensUniforms, MAX_DPR, restingLens, stepLens, touchIntent, videoToFrame, type LensState } from "../../lib/landing/hero-lens";
import styles from "./intro-site.module.css";

const VERTEX = `attribute vec2 a_pos;
varying vec2 v_uv;
void main() { v_uv = vec2((a_pos.x + 1.0) * 0.5, (1.0 - a_pos.y) * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

/*
 * 판 uv(y 아래로) 한 점이 영상의 어디를 보는가:
 *   1) 부드럽게 한 점 질량 렌즈 — 먼 빛이 렌즈 가운데로 끌려 들어온다(가운데는 크게, 고리 밖 별은 둥글게 늘어남). 가운데에서 뒤집히지 않게 R² 로 무디게.
 *   2) 고무판 — 영상 속 블랙홀 그림자를 렌즈 자리로 끌어 온다(접히지 않게 폭 σ ≥ 끈 거리 × 1.25).
 *   3) 빨강 · 파랑은 조금 다르게 휘어 가장자리에 색 번짐(색수차), 아인슈타인 고리 자리에 밝은 테.
 */
const FRAGMENT = `precision mediump float;
uniform sampler2D u_tex;
uniform vec4 u_cover;
uniform vec2 u_lens;
uniform vec2 u_rest;
uniform float u_aspect;
uniform float u_radius;
uniform float u_pull;
uniform float u_ring;
uniform float u_chroma;
varying vec2 v_uv;
vec2 bend(vec2 uv, float k) {
  vec2 p = vec2(uv.x * u_aspect, uv.y);
  vec2 L = vec2(u_lens.x * u_aspect, u_lens.y);
  vec2 d = p - L;
  float R2 = u_radius * u_radius;
  vec2 q = L + d * (1.0 - k * u_pull * R2 / (dot(d, d) + R2));
  vec2 D = L - vec2(u_rest.x * u_aspect, u_rest.y);
  float sig = max(u_radius * 2.2, length(D) * 1.25);
  vec2 e = q - L;
  q -= D * exp(-dot(e, e) / (sig * sig));
  return vec2(q.x / u_aspect, q.y);
}
vec4 tap(vec2 uv) { return texture2D(u_tex, clamp(uv, 0.0, 1.0) * u_cover.xy + u_cover.zw); }
void main() {
  float r = tap(bend(v_uv, 1.0 + u_chroma)).r;
  vec4 g = tap(bend(v_uv, 1.0));
  float b = tap(bend(v_uv, 1.0 - u_chroma)).b;
  vec3 col = vec3(r, g.g, b);
  float dist = length(vec2((v_uv.x - u_lens.x) * u_aspect, v_uv.y - u_lens.y));
  float w = u_radius * 0.12;
  float rim = exp(-pow((dist - u_radius) / w, 2.0)) * u_ring;
  col += col * rim * 0.9 + vec3(1.0, 0.86, 0.66) * rim * 0.32;
  gl_FragColor = vec4(col, 1.0);
}`;

type Gl = WebGLRenderingContext;
type Program = { gl: Gl; prog: WebGLProgram; tex: WebGLTexture; u: Record<string, WebGLUniformLocation | null> };

function compile(gl: Gl): Program | null {
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src); gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  };
  const vs = shader(gl.VERTEX_SHADER, VERTEX), fs = shader(gl.FRAGMENT_SHADER, FRAGMENT), prog = gl.createProgram(), tex = gl.createTexture(), buf = gl.createBuffer();
  if (!vs || !fs || !prog || !tex || !buf) return null;
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  // 판 전체를 덮는 큰 삼각형 하나
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  // 2의 거듭제곱이 아닌 영상 크기 — 가장자리 고정 · 밉맵 없음(WebGL1)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const u: Program["u"] = {};
  for (const name of ["u_tex", "u_cover", "u_lens", "u_rest", "u_aspect", "u_radius", "u_pull", "u_ring", "u_chroma"]) u[name] = gl.getUniformLocation(prog, name);
  gl.uniform1i(u.u_tex, 0);
  return { gl, prog, tex, u };
}

export function HeroLens({ poster }: { poster: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current, frame = canvas?.parentElement;
    if (!canvas || !frame) return;
    const off = () => { canvas.dataset.lens = "off"; };
    // 대체 길 ① 움직임 줄이기 — 그리지 않고 영상(또는 정지 그림) 그대로
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return off();
    // 대체 길 ② WebGL 없음 · 셰이더 실패
    let gl: Gl | null = null;
    try { gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: "low-power" }) as Gl | null; } catch { gl = null; }
    if (!gl) return off();
    const program = compile(gl);
    if (!program) return off();

    const posterImage = new Image();
    posterImage.decoding = "async";
    posterImage.src = poster;
    let dead = false, pressed = false, last = 0;
    let target = { x: 0.5, y: 0.5 }, rest = { x: 0.5, y: 0.5 }, cover = coverMap(1, 1, 1, 1);
    let lens: LensState = restingLens(rest);

    /** 지금 바탕으로 쓸 것 — 재생 중인 영상 프레임, 아직 없으면(데이터 절약 · 로딩 중) 정지 그림 */
    const source = (): { el: TexImageSource; w: number; h: number } | null => {
      const video = frame.querySelector("video");
      if (video && video.readyState >= 2 && video.videoWidth > 0) return { el: video, w: video.videoWidth, h: video.videoHeight };
      if (posterImage.complete && posterImage.naturalWidth > 0) return { el: posterImage, w: posterImage.naturalWidth, h: posterImage.naturalHeight };
      return null;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const w = Math.max(1, Math.round(frame.clientWidth * dpr)), h = Math.max(1, Math.round(frame.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    };

    const draw = (now: number) => {
      if (dead || !gl) return false;
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      const src = source();
      if (!src) return pressed; // 그림이 아직 없으면 다음 장면에 다시
      cover = coverMap(frame.clientWidth, frame.clientHeight, src.w, src.h);
      rest = videoToFrame(cover, LENS_REST_VIDEO);
      lens = stepLens(lens, { pressed, target, rest }, dt);
      if (lensAtRest(lens)) { canvas.dataset.lens = "rest"; last = 0; return false; }
      resize();
      const { u } = program;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, program.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src.el);
      const lu = lensUniforms(lens, frame.clientWidth, frame.clientHeight);
      gl.uniform4f(u.u_cover, cover.sx, cover.sy, cover.ox, cover.oy);
      gl.uniform2f(u.u_lens, lens.x, lens.y);
      gl.uniform2f(u.u_rest, rest.x, rest.y);
      gl.uniform1f(u.u_aspect, lu.aspect);
      gl.uniform1f(u.u_radius, lu.radius);
      gl.uniform1f(u.u_pull, lu.pull);
      gl.uniform1f(u.u_ring, lu.ring);
      gl.uniform1f(u.u_chroma, lu.chroma);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.dataset.lens = "active";
      return true;
    };

    const loop = createLensLoop({ raf: cb => requestAnimationFrame(cb), caf: id => cancelAnimationFrame(id), frame: draw });

    // 멈춤 ① 탭이 숨으면
    const onVisibility = () => { loop.setVisible(document.visibilityState === "visible"); if (document.visibilityState !== "visible") last = 0; };
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();
    // 멈춤 ② 첫 화면이 화면 밖이면
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => { for (const entry of entries) { loop.setOnScreen(entry.isIntersecting); if (!entry.isIntersecting) last = 0; } }) : null;
    io?.observe(frame);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    ro?.observe(frame);

    // 누르기 — 판에서 듣는다(캔버스는 pointer-events: none). 링크 · 단추 위에서 시작한 누르기는 렌즈를 켜지 않는다
    const at = (event: PointerEvent) => { const r = frame.getBoundingClientRect(); return { x: (event.clientX - r.left) / r.width, y: (event.clientY - r.top) / r.height }; };
    let touch: { id: number; x: number; y: number; t: number; timer: number } | null = null;
    const press = (event: PointerEvent) => { pressed = true; target = at(event); loop.setActive(true); };
    const release = () => { if (touch) { clearTimeout(touch.timer); touch = null; } if (pressed) { pressed = false; loop.setActive(true); } };
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary || (event.target as Element | null)?.closest?.("a, button, input, textarea, select, label")) return;
      if (event.pointerType === "mouse") {
        if (event.button !== 0) return;
        try { frame.setPointerCapture(event.pointerId); } catch { /* 이미 놓친 포인터 */ }
        press(event);
        return;
      }
      // 손가락 — 첫 움직임이 세로면 스크롤에 양보, 가로거나 잠깐 가만히 누르면 렌즈
      const timer = window.setTimeout(() => { if (touch && touch.id === event.pointerId) { press(event); touch = null; } }, 140);
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now(), timer };
    };
    const onMove = (event: PointerEvent) => {
      if (touch && touch.id === event.pointerId) {
        const intent = touchIntent(event.clientX - touch.x, event.clientY - touch.y, performance.now() - touch.t);
        if (intent === "scroll") { clearTimeout(touch.timer); touch = null; return; }
        if (intent === "lens") { clearTimeout(touch.timer); touch = null; press(event); }
        return;
      }
      if (pressed) target = at(event);
    };
    frame.addEventListener("pointerdown", onDown);
    frame.addEventListener("pointermove", onMove);
    frame.addEventListener("pointerup", release);
    frame.addEventListener("pointercancel", release);
    frame.addEventListener("lostpointercapture", release);

    // 대체 길 ③ 그래픽 장치를 잃거나 · 도중에 움직임 줄이기로 바뀌면 영상 그대로
    const onLost = (event: Event) => { event.preventDefault(); dead = true; loop.stop(); off(); };
    canvas.addEventListener("webglcontextlost", onLost);
    const onMotion = () => { if (motion.matches) { dead = true; loop.stop(); off(); } };
    motion.addEventListener("change", onMotion);

    canvas.dataset.lens = "rest";
    return () => {
      dead = true;
      loop.stop();
      if (touch) clearTimeout(touch.timer);
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect(); ro?.disconnect();
      frame.removeEventListener("pointerdown", onDown);
      frame.removeEventListener("pointermove", onMove);
      frame.removeEventListener("pointerup", release);
      frame.removeEventListener("pointercancel", release);
      frame.removeEventListener("lostpointercapture", release);
      canvas.removeEventListener("webglcontextlost", onLost);
      motion.removeEventListener("change", onMotion);
    };
  }, [poster]);

  return <canvas ref={canvasRef} className={styles.heroLens} data-lens="off" aria-hidden="true" />;
}
