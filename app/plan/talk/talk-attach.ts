"use client";

import { ATTACH_REFUSED, attachTypeOf, cleanAttachName, frameName, TALK_ATTACH, TALK_VIDEO, TALK_VIDEO_NAME, TALK_VIDEO_REFUSED, type AttachRefusal, type TalkAttachment, type TalkFileMeta } from "../../../lib/talk/attach";

/*
 * 기기에서 고른 사진 · 파일을 보낼 모양(TalkAttachment)으로 — 규칙은 lib/talk/attach.ts 한 곳(서버도 같은 함수로 다시 본다).
 *   사진   긴 변 1568px 이하 JPEG(품질 0.85)로 줄인다 — 투명한 곳은 흰 바탕. 줄이지 못하면(디코딩 실패) 원본 형식 그대로 크기만 본다
 *   파일   pdf · txt · md · csv · docx 그대로(하나 5MB)
 *   동영상 구현(다른 길) 기기에서 장면 TALK_VIDEO.frames 장을 고르게 뽑아 사진으로(lib/talk/attach.ts 머리 주석) — 대기 줄에는 동영상 한 칸(첫 장면 + 길이)
 *   미리보기 보낸 뒤 말풍선에 보일 작은 그림(thumb, 긴 변 480 JPEG)은 이 기기에만 남긴다(app/plan/talk/talk-media.ts)
 *   개수   지금 붙어 있는 것 + 새로 고른 것이 20개를 넘으면 넘는 것은 받지 않고 까닭 한 줄
 * 규칙 시험: scripts/talk-extras.test.ts
 */
/** group: 같은 동영상에서 뽑은 장면들(대기 줄 · 말풍선에서는 한 칸) · thumb: 보낸 뒤 이 기기 말풍선에 보일 작은 그림 */
export type PickedAttachment = TalkAttachment & { id: string; size: number; thumb?: string; group?: { id: string; name: string; seconds: number; size: number } };
const THUMB_EDGE = 480;
const newId = () => `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const readBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => { const url = String(reader.result ?? ""); resolve(url.slice(url.indexOf(",") + 1)); };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function draw(source: CanvasImageSource, width: number, height: number, edge: number): HTMLCanvasElement | null {
  const scale = Math.min(1, edge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  pen.fillStyle = "#ffffff"; pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const blobOf = (canvas: HTMLCanvasElement, quality = 0.85) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
async function thumbOf(blob: Blob): Promise<string | undefined> {
  try { const bitmap = await createImageBitmap(blob); const canvas = draw(bitmap, bitmap.width, bitmap.height, THUMB_EDGE); bitmap.close(); return canvas?.toDataURL("image/jpeg", 0.7); } catch { return undefined; }
}

/** 동영상 → 장면 사진들(시간 순서). 못 열면 unreadable, 너무 길면 long */
async function framesOf(file: File): Promise<{ frames: { blob: Blob; at: number }[]; seconds: number } | "long" | "unreadable"> {
  const url = URL.createObjectURL(file), video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto"; video.src = url;
  const once = (event: string) => new Promise<boolean>((resolve) => { const ok = () => { done(); resolve(true); }, bad = () => { done(); resolve(false); }; const done = () => { video.removeEventListener(event, ok); video.removeEventListener("error", bad); }; video.addEventListener(event, ok); video.addEventListener("error", bad); window.setTimeout(bad, 15000); });
  try {
    if (!(await once("loadeddata")) || !Number.isFinite(video.duration) || !video.videoWidth) return "unreadable";
    if (video.duration > TALK_VIDEO.maxSeconds) return "long";
    const frames: { blob: Blob; at: number }[] = [];
    for (let n = 0; n < TALK_VIDEO.frames; n++) {
      const at = Math.min(video.duration - 0.05, (video.duration * (n + 0.5)) / TALK_VIDEO.frames);
      video.currentTime = Math.max(0, at);
      if (!(await once("seeked"))) return "unreadable";
      const canvas = draw(video, video.videoWidth, video.videoHeight, TALK_VIDEO.edge), blob = canvas && await blobOf(canvas);
      if (!blob) return "unreadable";
      frames.push({ blob, at: Math.max(0, at) });
    }
    return { frames, seconds: video.duration };
  } finally { URL.revokeObjectURL(url); video.removeAttribute("src"); }
}

async function shrink(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = draw(bitmap, bitmap.width, bitmap.height, TALK_ATTACH.imageEdge);
    bitmap.close();
    return canvas ? await blobOf(canvas) : null;
  } catch { return null; }
}

/** 고른 파일들을 읽는다 — 받은 것과 받지 못한 까닭(첫 하나) */
export async function readPicked(files: readonly File[], have: readonly PickedAttachment[]): Promise<{ items: PickedAttachment[]; refused: string | null }> {
  const items: PickedAttachment[] = [];
  let refused: AttachRefusal | null = null, videoRefused: string | null = null, total = have.reduce((sum, item) => sum + item.size, 0);
  for (const file of files) {
    if (have.length + items.length >= TALK_ATTACH.count) { refused ??= "count"; break; }
    if (file.type.startsWith("video/")) {
      if (have.length + items.length + TALK_VIDEO.frames > TALK_ATTACH.count) { refused ??= "count"; continue; }
      const read = await framesOf(file);
      if (read === "long" || read === "unreadable") { videoRefused ??= TALK_VIDEO_REFUSED[read]; continue; }
      const size = read.frames.reduce((sum, frame) => sum + frame.blob.size, 0);
      if (total + size > TALK_ATTACH.totalBytes) { refused ??= "total"; continue; }
      const name = cleanAttachName(file.name) || TALK_VIDEO_NAME, group = { id: newId(), name, seconds: read.seconds, size: file.size };
      const thumb = await thumbOf(read.frames[0].blob);
      for (const [n, frame] of read.frames.entries()) {
        const data = await readBase64(frame.blob).catch(() => "");
        if (!data) { videoRefused ??= TALK_VIDEO_REFUSED.unreadable; break; }
        items.push({ id: newId(), kind: "image", name: frameName(name, n + 1, read.frames.length, frame.at), mediaType: "image/jpeg", data, size: frame.blob.size, group, ...(n === 0 && thumb ? { thumb } : {}) });
      }
      total += size;
      continue;
    }
    const name = cleanAttachName(file.name) || "첨부", type = attachTypeOf(name, file.type);
    if (!type) { refused ??= "type"; continue; }
    const blob = type.kind === "image" ? (await shrink(file)) ?? file : file;
    const mediaType = type.kind === "image" && blob !== file ? "image/jpeg" : type.mediaType;
    if (blob.size > TALK_ATTACH.fileBytes) { refused ??= "size"; continue; }
    if (total + blob.size > TALK_ATTACH.totalBytes) { refused ??= "total"; continue; }
    const data = await readBase64(blob).catch(() => "");
    if (!data) { refused ??= "shape"; continue; }
    total += blob.size;
    const thumb = type.kind === "image" ? await thumbOf(blob) : undefined;
    items.push({ id: newId(), ...(thumb ? { thumb } : {}), kind: type.kind, name: mediaType === "image/jpeg" && type.mediaType !== "image/jpeg" ? name.replace(/\.[a-z0-9]{2,5}$/i, ".jpg") : name, mediaType, data, size: blob.size });
  }
  return { items, refused: videoRefused ?? (refused ? ATTACH_REFUSED[refused] : null) };
}

/** 대기 줄 · 말풍선의 칸 — 같은 동영상의 장면은 한 칸 */
export type PickedTile = { id: string; kind: TalkFileMeta["kind"]; name: string; size: number; seconds?: number; thumb?: string; ids: string[] };
export function tilesOf(items: readonly PickedAttachment[]): PickedTile[] {
  const tiles: PickedTile[] = [];
  for (const item of items) {
    if (item.group) {
      const have = tiles.find((tile) => tile.id === item.group!.id);
      if (have) { have.ids.push(item.id); if (!have.thumb && item.thumb) have.thumb = item.thumb; continue; }
      tiles.push({ id: item.group.id, kind: "video", name: item.group.name, size: item.group.size, seconds: item.group.seconds, thumb: item.thumb, ids: [item.id] });
    } else tiles.push({ id: item.id, kind: item.kind, name: item.name, size: item.size, thumb: item.thumb, ids: [item.id] });
  }
  return tiles;
}
/** 대화 기록에 남길 첨부 이름표 — 동영상은 한 줄(이름 · 크기 · 길이) */
export const pickedMeta = (items: readonly PickedAttachment[]): TalkFileMeta[] => tilesOf(items).map((tile) => ({ kind: tile.kind, name: tile.name, size: tile.size, ...(tile.seconds !== undefined ? { seconds: Math.round(tile.seconds) } : {}) }));
