/*
 * 규칙 시험 — 시안 그림의 [크게 보기]는 홈페이지가 화면 폭을 채운다(2026-12-18 사장님 "시안 크게 보기 작게 나오는 것도 고쳐").
 * 그림 AI 는 긴 홈페이지 한 장을 9:16 그림에 다 넣느라 양옆에 빈 여백을 남긴다 — 운영에서 홈페이지가 화면 폭의 3분의 1 로 나와 글을 읽을 수 없었다.
 *  a) 여백 찾기(lib/landing/mockup-trim.ts mockupContentBounds): 양옆 단색 여백 사이의 홈페이지 폭을 찾는다 — 압축 잡티가 있어도, 여백 색이 종이 색과 비슷해도
 *  b) 자를 것이 없으면(여백 없음 · 전부 한 색 · 구석 색이 서로 다름 · 너무 좁음) 그대로 둔다(null) — 잘못 잘라 홈페이지를 가리지 않는다
 *  c) 보이는 폭(mockupTrimStyle): 자른 뒤 홈페이지 폭 = 틀 폭(100%), 왼쪽 여백만큼 당긴다
 *  d) 배선 — 크게 보기의 시안 그림은 이 자르기를 지난다(틀은 넘치는 부분을 가린다)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MOCKUP_TRIM_PAD as PAD, mockupContentBounds, mockupTrimStyle } from "../lib/landing/mockup-trim";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Rgb = [number, number, number];

/** 그림 한 장 — 바탕색 위에 [from, to) 열의 홈페이지(위쪽은 사진 띠, 아래는 종이 색에 글 줄). noise 는 압축 잡티(±) */
function picture(width: number, height: number, bg: Rgb, page: { from: number; to: number; paper: Rgb } | null, noise = 0): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const jitter = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return noise ? (seed % (noise * 2 + 1)) - noise : 0; };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let color: Rgb = bg;
      if (page && x >= page.from && x < page.to) {
        const hero = y < height * 0.2;
        const textLine = y % 12 === 6 && x > page.from + 4 && x < page.to - 4;
        color = hero ? [90, 60, 40] : textLine ? [30, 30, 30] : page.paper;
      }
      const i = (y * width + x) * 4;
      data[i] = color[0] + jitter(); data[i + 1] = color[1] + jitter(); data[i + 2] = color[2] + jitter(); data[i + 3] = 255;
    }
  }
  return data;
}
const near = (got: number, want: number, slack: number, label: string) => assert.ok(Math.abs(got - want) <= slack, `${label}: ${got} ≠ ${want}(±${slack})`);

function main() {
  const W = 240; const H = 426;
  // a) 여백 찾기 — 운영에서 본 모양(홈페이지가 가운데 3분의 1)
  for (const [label, bg, paper, noise] of [
    ["연한 파랑 여백 · 흰 종이", [232, 238, 248], [255, 255, 255], 0],
    ["압축 잡티", [232, 238, 248], [255, 255, 255], 5],
    ["여백 색 = 종이 색(사진 띠 · 글 줄로 찾는다)", [255, 255, 255], [255, 255, 255], 3],
    ["어두운 여백", [20, 24, 30], [250, 248, 244], 4],
  ] as Array<[string, Rgb, Rgb, number]>) {
    const bounds = mockupContentBounds(picture(W, H, bg, { from: 80, to: 160, paper }, noise), W, H);
    assert.ok(bounds, `${label}: 여백을 찾는다`);
    near(bounds.left, 80 / W - PAD, 2 / W, `${label} 왼쪽`);
    near(bounds.right, 160 / W + PAD, 2 / W, `${label} 오른쪽`);
  }
  // 한쪽으로 치우친 홈페이지도
  {
    const bounds = mockupContentBounds(picture(W, H, [232, 238, 248], { from: 20, to: 110, paper: [255, 255, 255] }, 3), W, H);
    assert.ok(bounds); near(bounds.left, 20 / W - PAD, 2 / W, "치우침 왼쪽"); near(bounds.right, 110 / W + PAD, 2 / W, "치우침 오른쪽");
  }
  // 여백과 같은 색 바탕 · 본문보다 바깥에 있는 작은 로고(키가 작아 열 판정에 안 걸림)도 잘리지 않는다 — 구간 바깥 여유
  {
    const white: Rgb = [255, 255, 255];
    const data = picture(W, H, white, { from: 100, to: 140, paper: white });
    for (let y = 0; y < 8; y += 1) for (let x = 97; x < 100; x += 1) { const i = (y * W + x) * 4; data[i] = 20; data[i + 1] = 20; data[i + 2] = 20; }
    const bounds = mockupContentBounds(data, W, H);
    assert.ok(bounds && bounds.left <= 97 / W, "본문 바로 바깥의 작은 로고가 구간 안에 든다");
    assert.ok(PAD >= 0.01 && PAD <= 0.05, "여유는 작게(홈페이지가 다시 작아지지 않게)");
  }
  // 끝에 닿아도 0~1 을 넘지 않는다
  {
    const bounds = mockupContentBounds(picture(W, H, [232, 238, 248], { from: 2, to: 120, paper: [255, 255, 255] }), W, H);
    assert.ok(bounds && bounds.left >= 0 && bounds.right <= 1, "구간은 그림 안");
  }

  // b) 자를 것이 없으면 그대로
  assert.equal(mockupContentBounds(picture(W, H, [232, 238, 248], { from: 0, to: W, paper: [255, 255, 255] }, 3), W, H), null, "여백 없음 → 그대로");
  assert.equal(mockupContentBounds(picture(W, H, [232, 238, 248], { from: 6, to: W - 6, paper: [255, 255, 255] }, 3), W, H), null, "여백이 아주 얇음 → 그대로");
  assert.equal(mockupContentBounds(picture(W, H, [120, 130, 140], null, 4), W, H), null, "전부 한 색(가짜 엔진 그림) → 그대로");
  assert.equal(mockupContentBounds(picture(W, H, [232, 238, 248], { from: 118, to: 124, paper: [255, 255, 255] }, 0), W, H), null, "너무 좁음(잘못 찾음) → 그대로");
  {
    const split = picture(W, H, [232, 238, 248], { from: 80, to: 160, paper: [255, 255, 255] });
    for (let y = 0; y < H; y += 1) for (let x = 200; x < W; x += 1) { const i = (y * W + x) * 4; split[i] = 10; split[i + 1] = 10; split[i + 2] = 10; }
    assert.equal(mockupContentBounds(split, W, H), null, "양쪽 구석 색이 다름(여백이 아님) → 그대로");
  }
  assert.equal(mockupContentBounds(new Uint8ClampedArray(0), 0, 0), null, "빈 그림 → 그대로");
  assert.equal(mockupContentBounds(new Uint8ClampedArray(8), W, H), null, "크기가 안 맞는 자료 → 그대로");

  // c) 보이는 폭 — 홈페이지가 틀 폭을 채운다
  assert.equal(mockupTrimStyle(null), null, "자를 것이 없으면 꾸밈도 없다(예전 그대로 폭 100%)");
  for (const bounds of [{ left: 1 / 3, right: 2 / 3 }, { left: 0.1, right: 0.5 }, { left: 0.4, right: 0.9 }]) {
    const style = mockupTrimStyle(bounds)!;
    const widthPct = parseFloat(style.width); const shiftPct = parseFloat(style.marginLeft);
    near(widthPct * (bounds.right - bounds.left), 100, 0.01, "홈페이지 폭 = 틀 폭");
    near(-shiftPct, widthPct * bounds.left, 0.01, "왼쪽 여백만큼 당김");
    assert.ok(style.width.endsWith("%") && style.marginLeft.endsWith("%"), "틀 폭에 대한 비율(화면이 좁아도 넓어도 같다)");
    assert.equal(style.maxWidth, "none", "그림 폭이 틀을 넘어야 한다");
  }

  // d) 배선
  const screen = read("app/plan/homepage/HomepagePickThree.tsx");
  const css = read("app/plan/homepage/HomepagePickThree.module.css");
  assert.ok(/\{fullImage\s*\?\s*<TrimmedMockup src=\{fullImage\} \/>/.test(screen), "크게 보기의 시안 그림은 TrimmedMockup(여백 자르기)으로 그린다");
  assert.ok(screen.includes("mockupContentBounds(") && screen.includes("mockupTrimStyle("), "화면은 한 곳(lib/landing/mockup-trim.ts)의 판정 · 꾸밈을 쓴다");
  const frame = css.match(/\.mockupFull\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(/overflow:\s*hidden/.test(frame) && /width:\s*100%/.test(frame), "틀은 폭 100% · 넘치는 여백을 가린다");
  console.log("homepage-mockup-trim: 시안 그림 크게 보기는 양옆 여백을 잘라 홈페이지가 화면 폭을 채움 · 자를 것이 없으면 그대로 — 통과");
}
main();
