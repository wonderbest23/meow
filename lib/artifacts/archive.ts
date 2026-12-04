import { ARTIFACT_LIMITS } from "./config";
import { artifactTitle } from "./service";
import type { ArtifactStore } from "./store";
import type { ArtifactContent, ArtifactSummary, CaptureMime, ChatFileKind } from "./types";

/*
 * 대화에서 나온 파일을 보관함에 — 참고 앱 R-FILE-1(명세 05 437행 '계획서 · 신청서 캡처 · 접수증 · 문서 · 대시보드가 대화에서 나오면 보관함에도 같은 줄이 생긴다').
 *   서류 묶음  도구 bundle_documents 가 zip 을 만든 그 걸음에(lib/talk/tools.ts 한 줄) — 서류 목록 번호(board)가 chatKey. 같은 목록을 다시 묶으면 같은 줄의 새 판
 *   화면 캡처  답한 승인 카드 · 끝난 브라우저 카드의 그림(화면이 /api/artifacts/captures 로 보낸다) — 카드 번호가 chatKey. 같은 카드가 두 번 오면 새 줄을 만들지 않는다
 * 그림은 바이트 머리로 png · jpeg · webp 인지 본다(이름표만 믿지 않는다 — SVG · HTML 은 받지 않는다). 크기 상한 ARTIFACT_LIMITS.chatFile.
 * 문(스위치 TALK_ARTIFACTS_ENABLED + 운영자)은 부르는 쪽이 지난다 — 도구는 context.artifacts 가 있을 때만, 길은 lib/artifacts/api.ts artifactApiGate.
 * 규칙 시험: scripts/artifacts-archive.test.ts
 */
export type ChatFileResult = { ok: true; summary: ArtifactSummary; created: boolean } | { ok: false; code: "invalid" | "full" | "store_failed" };

/** 대화 카드 번호 · 서류 목록 번호 모양 — 화면의 uid · lib/talk/documents.ts talkWorkId 둘 다 이 안에 든다 */
export const isChatKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value) && value.length <= ARTIFACT_LIMITS.chatKey;

/** 바이트 머리로 그림 형식 — png · jpeg · webp 만(나머지는 null) */
export function captureMime(bytes: Uint8Array): CaptureMime | null {
  const at = (index: number) => bytes[index];
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => at(index) === byte)) return "image/png";
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

const toBase64 = (bytes: Uint8Array) => {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
};

/** 화면이 보낸 그림(data 주소) → 바이트 · 형식. 이름표(data:image/…)와 바이트 머리가 같고 크기 안일 때만 */
export function captureFromDataUrl(value: unknown): { mime: CaptureMime; base64: string } | null {
  if (typeof value !== "string" || value.length > Math.ceil(ARTIFACT_LIMITS.chatFile * 4 / 3) + 64) return null;
  const hit = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!hit) return null;
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(hit[2]), (char) => char.charCodeAt(0)); } catch { return null; }
  if (!bytes.length || bytes.length > ARTIFACT_LIMITS.chatFile) return null;
  const mime = captureMime(bytes);
  return mime && mime === hit[1] ? { mime, base64: hit[2] } : null;
}

async function keep(store: ArtifactStore, ownerHash: string, input: { kind: ChatFileKind; chatKey: string; title: string; planId: string | null; content: ArtifactContent; note: string; again: "skip" | "version" }): Promise<ChatFileResult> {
  try {
    const same = (await store.list(ownerHash)).find((item) => item.kind === input.kind && item.chatKey === input.chatKey);
    if (same && input.again === "skip") return { ok: true, summary: same, created: false };
    if (same) {
      const next = await store.addVersion(ownerHash, same.id, { title: input.title, content: input.content, note: input.note });
      return next ? { ok: true, summary: next.summary, created: false } : { ok: false, code: "store_failed" };
    }
    const made = await store.create(ownerHash, { kind: input.kind, title: input.title, planId: input.planId, format: null, content: input.content, note: input.note, chatKey: input.chatKey });
    return made === "full" ? { ok: false, code: "full" } : { ok: true, summary: made.summary, created: true };
  } catch {
    return { ok: false, code: "store_failed" };
  }
}

/** 사업 번호 — 대화 API 와 같은 모양(lib/talk/service.ts PLAN_ID). 보관함은 '대화에서 보기' 주소에만 쓴다(대화 화면이 이 계정의 사업인지 다시 묻는다) */
const planOf = (value: unknown) => (typeof value === "string" && /^[^\s\u0000-\u001f\u007f]{1,120}$/.test(value) ? value : null);

/** 서류 묶음 zip — bundle_documents 가 묶은 그 걸음에. 실패해도 대화는 이어진다(부르는 쪽이 결과를 기다리되 오류를 던지지 않는다) */
export async function archiveBundle(deps: { store: ArtifactStore }, input: { ownerHash: string; planId: string | null; board: string; title: string; name: string; zip: Uint8Array }): Promise<ChatFileResult> {
  if (!isChatKey(input.board) || !input.zip.length || input.zip.length > ARTIFACT_LIMITS.chatFile) return { ok: false, code: "invalid" };
  const title = artifactTitle(input.title) || "서류 묶음";
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 120) || "서류묶음.zip";
  return keep(deps.store, input.ownerHash, { kind: "bundle", chatKey: input.board, title, planId: planOf(input.planId), content: { kind: "bundle", name, base64: toBase64(input.zip) }, note: "서류 묶음", again: "version" });
}

/** 화면 캡처 — 화면이 보낸 data 주소 그림. 모양이 틀리면 저장하지 않는다 */
export async function archiveCapture(deps: { store: ArtifactStore }, input: { ownerHash: string; planId: unknown; cardId: unknown; title: unknown; image: unknown }): Promise<ChatFileResult> {
  const image = captureFromDataUrl(input.image);
  if (!image || !isChatKey(input.cardId)) return { ok: false, code: "invalid" };
  const title = artifactTitle(input.title) || "화면 캡처";
  return keep(deps.store, input.ownerHash, { kind: "capture", chatKey: input.cardId, title, planId: planOf(input.planId), content: { kind: "capture", mime: image.mime, base64: image.base64 }, note: "화면 캡처", again: "skip" });
}
