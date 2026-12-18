/*
 * 내 채널 사진 그리기 — 미리 보기와 저장이 같은 함수(drawPhoto)를 쓴다. 너비만 다르다(미리 보기 540 · 저장 1080).
 * 자르기 계산은 기존 것(lib/landing/image-crop.ts imageCropRect), 색 계산은 lib/channel/posts.ts applyAdjust.
 * 사진 위 제목 글자는 첫 장에만 올린다(조사한 계정들의 표지 방식).
 */
import { imageCropRect } from "../landing/image-crop";
import { applyAdjust, autoAdjust, photoRatio, PHOTO_WIDTH, TITLE_PLACES, type ChannelPhoto, type PhotoAdjust, type PhotoRatioId, type TitlePlace } from "./posts";

export type PhotoSource = { image: CanvasImageSource; width: number; height: number; close: () => void };
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PHOTO_KEEP_EDGE = 2160;

/** 기기에서 고른 사진을 그릴 수 있게 연다. 못 여는 파일이면 null */
export async function openPhoto(blob: Blob): Promise<PhotoSource | null> {
  try {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    }
  } catch { /* 아래 길로 */ }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob), image = new Image();
    image.onload = () => resolve(image.naturalWidth && image.naturalHeight ? { image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) } : null);
    image.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    image.src = url;
  });
}

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));

/** 기기 저장소에 둘 사진 — 긴 쪽 2160 을 넘으면 줄인다(저장 칸을 아낀다. 내보내는 너비 1080 의 두 배라 확대해도 넉넉하다) */
export async function keepPhoto(file: Blob): Promise<Blob | null> {
  const source = await openPhoto(file);
  if (!source) return null;
  try {
    const scale = Math.min(1, PHOTO_KEEP_EDGE / Math.max(source.width, source.height));
    if (scale === 1 && file.size < 3_000_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale); canvas.height = Math.round(source.height * scale);
    canvas.getContext("2d")?.drawImage(source.image, 0, 0, canvas.width, canvas.height);
    return await toBlob(canvas, 0.9);
  } finally { source.close(); }
}

function wrapTitle(context: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = []; let line = "";
  for (const char of text) {
    if (context.measureText(line + char).width > max && line) { lines.push(line.trim()); line = char; } else line += char;
    if (lines.length === 2) break;
  }
  if (lines.length < 2 && line.trim()) lines.push(line.trim());
  return lines;
}

export type DrawOptions = { ratio: PhotoRatioId; width: number; title?: string; place?: TitlePlace; adjust?: PhotoAdjust };
/** 사진 한 장을 자르고 · 색을 고치고 · (있으면) 제목 글자를 올려 그린다 */
export function drawPhoto(canvas: HTMLCanvasElement, source: PhotoSource, photo: ChannelPhoto, options: DrawOptions): boolean {
  const ratio = photoRatio(options.ratio).ratio, width = Math.round(options.width), height = Math.round(width / ratio);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;
  const rect = imageCropRect({ width: source.width, height: source.height }, ratio, { x: photo.x, y: photo.y, zoom: photo.zoom });
  context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high";
  context.drawImage(source.image, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height);
  applyAdjust(frame.data, options.adjust ?? photo.adjust);
  context.putImageData(frame, 0, 0);
  const title = options.title?.trim();
  if (title) {
    const size = Math.round(width * 0.085), at = TITLE_PLACES.find((place) => place.id === options.place)?.at ?? TITLE_PLACES[0].at;
    context.font = `700 ${size}px "Apple SD Gothic Neo", "Pretendard", "Noto Sans KR", system-ui, sans-serif`;
    context.textAlign = "center"; context.textBaseline = "middle";
    const lines = wrapTitle(context, title, width * 0.86), top = height * at - ((lines.length - 1) * size * 1.25) / 2;
    context.shadowColor = "rgb(0 0 0 / .55)"; context.shadowBlur = size * 0.35; context.shadowOffsetY = size * 0.04;
    context.fillStyle = "white";
    lines.forEach((line, index) => context.fillText(line, width / 2, top + index * size * 1.25));
    context.shadowColor = "transparent"; context.shadowBlur = 0; context.shadowOffsetY = 0;
  }
  return true;
}

/** 저장할 사진(JPG · 너비 1080) */
export async function exportPhoto(source: PhotoSource, photo: ChannelPhoto, options: Omit<DrawOptions, "width">): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  return drawPhoto(canvas, source, photo, { ...options, width: PHOTO_WIDTH }) ? toBlob(canvas, 0.92) : null;
}
/** 목록에 보일 작은 사진(글 줄에 같이 저장할 만큼 작게) */
export function thumbPhoto(source: PhotoSource, photo: ChannelPhoto, options: Omit<DrawOptions, "width">): string | undefined {
  const canvas = document.createElement("canvas");
  if (!drawPhoto(canvas, source, photo, { ...options, width: 144 })) return undefined;
  try { return canvas.toDataURL("image/jpeg", 0.7); } catch { return undefined; }
}
/** 알아서 맞추기 — 자른 사진을 작게 그려 재고 값을 정한다 */
export function measurePhoto(source: PhotoSource, photo: ChannelPhoto, ratio: PhotoRatioId): PhotoAdjust {
  const canvas = document.createElement("canvas");
  if (!drawPhoto(canvas, source, photo, { ratio, width: 160, adjust: { bright: 0, contrast: 0, sat: 0, warm: 0 } })) return { bright: 0, contrast: 0, sat: 0, warm: 0 };
  const context = canvas.getContext("2d");
  return context ? autoAdjust(context.getImageData(0, 0, canvas.width, canvas.height).data) : { bright: 0, contrast: 0, sat: 0, warm: 0 };
}
