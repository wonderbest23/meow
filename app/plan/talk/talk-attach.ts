"use client";

import { ATTACH_REFUSED, attachTypeOf, cleanAttachName, TALK_ATTACH, type AttachRefusal, type TalkAttachment } from "../../../lib/talk/attach";

/*
 * 기기에서 고른 사진 · 파일을 보낼 모양(TalkAttachment)으로 — 규칙은 lib/talk/attach.ts 한 곳(서버도 같은 함수로 다시 본다).
 *   사진   긴 변 1568px 이하 JPEG(품질 0.85)로 줄인다 — 투명한 곳은 흰 바탕. 줄이지 못하면(디코딩 실패) 원본 형식 그대로 크기만 본다
 *   파일   pdf · txt · md · csv · docx 그대로(하나 5MB)
 *   개수   지금 붙어 있는 것 + 새로 고른 것이 20개를 넘으면 넘는 것은 받지 않고 까닭 한 줄
 * 규칙 시험: scripts/talk-extras.test.ts
 */
export type PickedAttachment = TalkAttachment & { id: string; size: number };

const readBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => { const url = String(reader.result ?? ""); resolve(url.slice(url.indexOf(",") + 1)); };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function shrink(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, TALK_ATTACH.imageEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const draw = canvas.getContext("2d");
    if (!draw) return null;
    draw.fillStyle = "#ffffff"; draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  } catch { return null; }
}

/** 고른 파일들을 읽는다 — 받은 것과 받지 못한 까닭(첫 하나) */
export async function readPicked(files: readonly File[], have: readonly PickedAttachment[]): Promise<{ items: PickedAttachment[]; refused: string | null }> {
  const items: PickedAttachment[] = [];
  let refused: AttachRefusal | null = null, total = have.reduce((sum, item) => sum + item.size, 0);
  for (const file of files) {
    if (have.length + items.length >= TALK_ATTACH.count) { refused ??= "count"; break; }
    const name = cleanAttachName(file.name) || "첨부", type = attachTypeOf(name, file.type);
    if (!type) { refused ??= "type"; continue; }
    const blob = type.kind === "image" ? (await shrink(file)) ?? file : file;
    const mediaType = type.kind === "image" && blob !== file ? "image/jpeg" : type.mediaType;
    if (blob.size > TALK_ATTACH.fileBytes) { refused ??= "size"; continue; }
    if (total + blob.size > TALK_ATTACH.totalBytes) { refused ??= "total"; continue; }
    const data = await readBase64(blob).catch(() => "");
    if (!data) { refused ??= "shape"; continue; }
    total += blob.size;
    items.push({ id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, kind: type.kind, name: mediaType === "image/jpeg" && type.mediaType !== "image/jpeg" ? name.replace(/\.[a-z0-9]{2,5}$/i, ".jpg") : name, mediaType, data, size: blob.size });
  }
  return { items, refused: refused ? ATTACH_REFUSED[refused] : null };
}
