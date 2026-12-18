import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { AI_PHOTO_PREVIEW_DATA_URL_MAX } from "./ai-photo-notice";

/*
 * 홈페이지 사진 저장소(Supabase Storage 의 공개 버킷 landing-images) — 올리기 · 공개 주소 · 지우기 한 곳.
 *   putLandingImage        이름을 정해 온 파일 하나를 올리고 공개 주소를 받는다(사진 올리기 라우트 app/api/uploads 가 쓴다 — 동작은 예전 그대로)
 *   storeLandingImage      그림 AI 가 만든 바이트를 `${계정}/ai-${uuid}.{jpg|png}` 로 올린다 → { url, path } | null(홈페이지 사진 AI 만들기)
 *   removeLandingImages    올린 파일 지우기(저장 충돌 · 쓰이지 않은 파일 정리). 오류는 삼킨다
 *   landingImageHostAllowed 주소가 우리 버킷의 공개 주소인가(applyAiPhotos 의 allowHost)
 * 합성 미리보기에는 저장소가 없다 — storeLandingImage 는 그때만 작은 PNG 를 data URL 로 돌려준다(길이 한도 AI_PHOTO_PREVIEW_DATA_URL_MAX).
 * 저장소가 있으면(운영 · 스테이징) 언제나 저장소에 올리고, 저장소도 없고 합성 미리보기도 아니면 null 이다 — 운영에서 data URL 이 생기는 길이 없다.
 * 규칙 시험: scripts/landing-ai-photos-route.test.ts ① ② ⑦
 */
export const LANDING_IMAGE_BUCKET = "landing-images";

type StorageError = { message?: string } | null;
/** 여기서 쓰는 만큼의 Storage 모양 — Supabase 클라이언트가 그대로 맞고, 시험은 가짜를 넘긴다 */
export type LandingImageStorage = {
  storage: {
    from(bucket: string): {
      upload(path: string, body: Blob | Uint8Array, options: { contentType: string; upsert: boolean }): PromiseLike<{ error: StorageError }>;
      getPublicUrl(path: string): { data: { publicUrl: string } | null };
      remove(paths: string[]): PromiseLike<{ error: StorageError }>;
    };
  };
};
type StoreDeps = { /** 넘기지 않으면 서버 저장소(getServerSupabase). null 은 '저장소 없음' */ client?: LandingImageStorage | null };
const clientOf = (deps: StoreDeps): LandingImageStorage | null => deps.client === undefined ? getServerSupabase() as unknown as LandingImageStorage | null : deps.client;

export type PutLandingImage = { ok: true; url: string } | { ok: false; reason: "upload_failed"; message: string } | { ok: false; reason: "url_failed" };

/** 파일 하나 올리기 — 덮어쓰지 않는다(upsert false). 공개 주소를 못 만들면 올린 파일을 지운다 */
export async function putLandingImage(client: LandingImageStorage, path: string, body: Blob | Uint8Array, contentType: string): Promise<PutLandingImage> {
  const bucket = client.storage.from(LANDING_IMAGE_BUCKET);
  const { error } = await bucket.upload(path, body, { contentType, upsert: false });
  if (error) return { ok: false, reason: "upload_failed", message: error.message ?? "" };
  const { data } = bucket.getPublicUrl(path);
  if (!data?.publicUrl) {
    await bucket.remove([path]);
    return { ok: false, reason: "url_failed" };
  }
  return { ok: true, url: data.publicUrl };
}

/* 그림 AI 가 돌려주는 두 형식만 — 엔진(lib/artifacts/image.ts geminiImageEngine)이 바이트 머리로 형식을 이미 확인했다 */
const AI_IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png" };
/* 경로 첫 칸이 되는 계정 이름 — 경로를 거슬러 오르거나 칸을 늘리는 글자는 받지 않는다 */
const OWNER_ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * 그림 AI 가 만든 그림 하나를 저장한다. 실패(받지 않는 형식 · 올리기 실패 · 주소 없음 · 저장소 오류)는 모두 null — 던지지 않는다.
 * path 는 지울 때 쓰는 저장소 경로(합성 미리보기의 data URL 은 지울 파일이 없어 빈 글).
 */
export async function storeLandingImage(bytes: Uint8Array, mime: string, ownerId: string, deps: StoreDeps & { /** 합성 미리보기인가 — 넘기지 않으면 env 로 판정 */ synthetic?: boolean } = {}): Promise<{ url: string; path: string } | null> {
  const ext = AI_IMAGE_EXT[mime];
  if (!ext || !bytes.length || !OWNER_ID.test(ownerId)) return null;
  try {
    const client = clientOf(deps);
    if (!client) {
      if (!(deps.synthetic ?? syntheticPreviewEnabled()) || mime !== "image/png") return null;
      const url = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
      return url.length <= AI_PHOTO_PREVIEW_DATA_URL_MAX ? { url, path: "" } : null;
    }
    const path = `${ownerId}/ai-${crypto.randomUUID()}.${ext}`;
    const put = await putLandingImage(client, path, bytes, mime);
    return put.ok ? { url: put.url, path } : null;
  } catch {
    return null;
  }
}

/** 올린 파일 지우기 — 빈 경로는 빼고 한 번에. 저장소가 없거나 지우기에 실패해도 던지지 않는다(남은 파일은 버킷 청소가 맡는다) */
export async function removeLandingImages(paths: string[], deps: StoreDeps = {}): Promise<void> {
  const list = paths.filter((item) => typeof item === "string" && item.length > 0);
  if (!list.length) return;
  try {
    const client = clientOf(deps);
    if (!client) return;
    const { error } = await client.storage.from(LANDING_IMAGE_BUCKET).remove(list);
    if (error) console.error("[landing-image]", JSON.stringify({ event: "remove_failed", count: list.length }));
  } catch {
    console.error("[landing-image]", JSON.stringify({ event: "remove_failed", count: list.length }));
  }
}

/**
 * 이 주인이 AI 로 만든 그림 파일의 경로 — 우리 버킷 공개 주소이고 그 주인 폴더의 ai- 파일일 때만(storeLandingImage 가 쓰는 꼴 "주인/ai-….확장자").
 * 그 밖(남의 폴더 · 손으로 올린 사진 · 남의 주소 · 주인 없음)은 null — 초안에 남의 주소를 넣어 남의 파일을 지우게 할 수 없다.
 */
export function landingImagePathOf(url: string, ownerId: string | null | undefined, deps: StoreDeps = {}): string | null {
  try {
    if (!ownerId || !OWNER_ID.test(ownerId) || !landingImageHostAllowed(url, deps)) return null;
    const probe = clientOf(deps)!.storage.from(LANDING_IMAGE_BUCKET).getPublicUrl("x").data?.publicUrl ?? "";
    const path = url.slice(probe.length - 1);
    return path.startsWith(`${ownerId}/ai-`) && !path.slice(ownerId.length + 1).includes("/") ? path : null;
  } catch {
    return null;
  }
}

/** 주소가 우리 버킷의 공개 주소인가 — 버킷 공개 주소로 시작하고 그 아래 경로가 평범한 파일 이름일 때만. 저장소가 없으면 아무 주소도 아니다 */
export function landingImageHostAllowed(url: string, deps: StoreDeps = {}): boolean {
  try {
    const client = clientOf(deps);
    if (!client || typeof url !== "string") return false;
    const probe = client.storage.from(LANDING_IMAGE_BUCKET).getPublicUrl("x").data?.publicUrl ?? "";
    if (!/^https:\/\/[^/]+\/.*\/x$/.test(probe)) return false;
    const base = probe.slice(0, -1);
    if (!url.startsWith(base)) return false;
    return /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.[A-Za-z0-9]+$/.test(url.slice(base.length));
  } catch {
    return false;
  }
}
