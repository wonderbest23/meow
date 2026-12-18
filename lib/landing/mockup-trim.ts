/*
 * 시안 그림의 양옆 여백 자르기 — [크게 보기]에서 홈페이지가 화면 폭을 채우게(2026-12-18 사장님 "시안 크게 보기 작게 나오는 것도 고쳐").
 * 그림 AI 는 긴 홈페이지 한 장을 9:16 그림에 다 넣느라(lib/landing/design-mockup.ts) 양옆에 단색 여백을 남긴다 — 그 폭은 그림마다 다르다.
 * 그래서 폭을 정해 두지 않고 그림을 읽어 찾는다: 양쪽 끝 열이 같은 단색이면 그 색이 여백이고, 그 색에서 벗어난 점이 있는 첫 열 ~ 마지막 열이 홈페이지다.
 * 확실하지 않으면 자르지 않는다(null) — 잘못 잘라 홈페이지를 가리는 것보다 작게 보이는 편이 낫다.
 * 순수 함수(화면 · 캔버스 없음). 규칙 시험: scripts/homepage-mockup-trim.test.ts
 */
export type MockupBounds = { left: number; right: number };

/** 같은 색으로 보는 차이(채널마다) — JPEG 잡티보다 크고, 연한 여백과 흰 종이의 차이(20 안팎)보다 작게 */
const SAME = 16;
/** 한 열에서 여백 색을 벗어난 점이 이만큼 넘으면 홈페이지 열 */
const CONTENT_SHARE = 0.03;
/** 끝 열이 단색인가 — 벗어난 점이 이만큼 안쪽 */
const FLAT_SHARE = 0.01;
/** 자른 폭이 이보다 넓으면 여백이 거의 없는 것 · 이보다 좁으면 잘못 찾은 것 */
const MAX_SHARE = 0.9;
const MIN_SHARE = 0.15;
/** 찾은 구간 바깥으로 두는 여유(그림 폭의 비율) — 여백과 같은 색 바탕의 끝에 있는 작은 로고 · 아이콘이 잘리지 않게(독립 대조 2026-12-18) */
export const MOCKUP_TRIM_PAD = 0.02;

type Rgb = [number, number, number];

function columnMean(data: Uint8ClampedArray, width: number, height: number, x: number): Rgb {
  let r = 0, g = 0, b = 0;
  for (let y = 0; y < height; y += 1) { const i = (y * width + x) * 4; r += data[i]; g += data[i + 1]; b += data[i + 2]; }
  return [r / height, g / height, b / height];
}
function offShare(data: Uint8ClampedArray, width: number, height: number, x: number, color: Rgb): number {
  let off = 0;
  for (let y = 0; y < height; y += 1) {
    const i = (y * width + x) * 4;
    if (Math.abs(data[i] - color[0]) > SAME || Math.abs(data[i + 1] - color[1]) > SAME || Math.abs(data[i + 2] - color[2]) > SAME) off += 1;
  }
  return off / height;
}

/** 홈페이지가 차지하는 가로 구간(0~1). 자를 것이 없거나 확실하지 않으면 null. data 는 RGBA(캔버스 getImageData) */
export function mockupContentBounds(data: Uint8ClampedArray, width: number, height: number): MockupBounds | null {
  if (width < 8 || height < 8 || data.length !== width * height * 4) return null;
  const leftEdge = columnMean(data, width, height, 0);
  const rightEdge = columnMean(data, width, height, width - 1);
  if (leftEdge.some((value, i) => Math.abs(value - rightEdge[i]) > SAME)) return null;
  if (offShare(data, width, height, 0, leftEdge) > FLAT_SHARE || offShare(data, width, height, width - 1, rightEdge) > FLAT_SHARE) return null;
  const margin: Rgb = [(leftEdge[0] + rightEdge[0]) / 2, (leftEdge[1] + rightEdge[1]) / 2, (leftEdge[2] + rightEdge[2]) / 2];
  let first = -1, last = -1;
  for (let x = 0; x < width; x += 1) {
    if (offShare(data, width, height, x, margin) > CONTENT_SHARE) { if (first < 0) first = x; last = x; }
  }
  if (first < 0) return null;
  const share = (last + 1 - first) / width;
  if (share > MAX_SHARE || share < MIN_SHARE) return null;
  return { left: Math.max(0, first / width - MOCKUP_TRIM_PAD), right: Math.min(1, (last + 1) / width + MOCKUP_TRIM_PAD) };
}

/** 틀(폭 100% · 넘치는 부분 가림) 안의 그림 꾸밈 — 홈페이지 구간이 틀 폭을 채운다. 비율이라 화면 폭과 상관없다 */
export function mockupTrimStyle(bounds: MockupBounds | null): { width: string; marginLeft: string; maxWidth: "none" } | null {
  if (!bounds) return null;
  const share = bounds.right - bounds.left;
  if (!(share > 0)) return null;
  return { width: `${100 / share}%`, marginLeft: `${(-bounds.left / share) * 100}%`, maxWidth: "none" };
}
