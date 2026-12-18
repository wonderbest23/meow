import { connectKeyRingFromEnv } from "../connect/config";
import { LANDING_IMAGE_BUCKET, putLandingImage, removeLandingImages } from "../landing/image-store";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { KeyRing } from "../agent/vault-sealed/crypto";
import { INSTAGRAM_CALLBACK_PATH, INSTAGRAM_PENDING_COOKIE, INSTAGRAM_PENDING_TTL_MS, INSTAGRAM_PREVIEW_FAKE_ENV } from "./config";
import { FAKE_INSTAGRAM_CLIENT, FAKE_INSTAGRAM_ENDS, fakeInstagram, type FakeInstagram } from "./fake";
import type { IgImages, InstagramDeps } from "./service";
import { MemoryInstagramStore, SupabaseInstagramStore, type InstagramDb, type InstagramStore } from "./store";

/*
 * /api/instagram/* · 예약 실행이 같이 쓰는 서버 쪽 연결 — 운영은 DB(서비스 역할) + 공개 사진 보관소(landing-images 의 "계정/ig-….jpg").
 * 합성 미리보기(이 Mac · DB 없음)에서만 서버 메모리. 그 밖에 DB 가 없으면 저장소 없음 = 기능 꺼짐.
 * 봉인 열쇠는 연결된 앱과 같은 워커 비밀값(CONNECT_VAULT_KEY) — 값을 기록하지 않는다. 가짜 인스타그램은 합성 미리보기에서 INSTAGRAM_PREVIEW_FAKE=1 일 때만.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

let ringCache: { raw: string | undefined; ring: Promise<KeyRing | null> } | null = null;
function keyRing(): Promise<KeyRing | null> {
  const raw = process.env.CONNECT_VAULT_KEY;
  if (!ringCache || ringCache.raw !== raw) ringCache = { raw, ring: connectKeyRingFromEnv() };
  return ringCache.ring;
}
const memory = globalThis as typeof globalThis & { __instagramPreview?: { store: MemoryInstagramStore; images: Map<string, number>; fake: FakeInstagram } };
const preview = () => (memory.__instagramPreview ??= { store: new MemoryInstagramStore(), images: new Map(), fake: fakeInstagram() });
const previewOn = () => serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled();
const fakeOn = () => previewOn() && process.env[INSTAGRAM_PREVIEW_FAKE_ENV] === "1";

function store(): InstagramStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseInstagramStore(supabase as unknown as InstagramDb);
  return previewOn() ? preview().store : null;
}
const OWNER_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** 사진 보관 — 공개 버킷의 "계정/ig-….jpg". 올린 뒤(또는 실패 · 취소 뒤) 지운다 */
function images(): IgImages | null {
  const supabase = getServerSupabase();
  if (supabase) return {
    async put(userId, bytes) {
      if (!OWNER_ID.test(userId)) return null;
      const path = `${userId}/ig-${crypto.randomUUID()}.jpg`;
      const put = await putLandingImage(supabase as unknown as Parameters<typeof putLandingImage>[0], path, bytes, "image/jpeg");
      return put.ok ? { url: put.url, path } : null;
    },
    remove: (paths) => removeLandingImages(paths),
  };
  if (!previewOn()) return null;
  const kept = preview().images;
  return {
    async put(userId, bytes) { const path = `${userId}/ig-${crypto.randomUUID()}.jpg`; kept.set(path, bytes.length); return { url: `https://preview.invalid/${path}`, path }; },
    async remove(paths) { for (const path of paths) kept.delete(path); },
  };
}

export const instagramDeps: InstagramDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  fetch: (input, init) => (fakeOn() ? preview().fake.fetch(input, init) : fetch(input, init)),
  now: () => new Date(),
  store,
  keyRing,
  images,
  admit: async (ownerHash, limit) => (await checkRateLimit("instagram-post-daily", ownerHash, { limit, windowMs: DAY_MS })).ok,
  get client() { return fakeOn() ? FAKE_INSTAGRAM_CLIENT : undefined; },
  get ends() { return fakeOn() ? FAKE_INSTAGRAM_ENDS : undefined; },
  get fakeConsent() { return fakeOn(); },
};

/** 탈퇴 길(lib/account-delete.ts)이 쓰는 사진 보관 — 버킷 이름은 한 곳 */
export const INSTAGRAM_IMAGE_BUCKET = LANDING_IMAGE_BUCKET;
/** 진행 쪽지 쿠키 — 돌아오는 길에만 · 10분 · 자바스크립트로 못 읽음 · 인스타그램에서 돌아오는 첫 이동(GET)에 붙도록 Lax */
export const instagramPendingCookie = (value: string) => ({ name: INSTAGRAM_PENDING_COOKIE, value, httpOnly: true, secure: true, sameSite: "lax" as const, path: INSTAGRAM_CALLBACK_PATH, maxAge: Math.floor(INSTAGRAM_PENDING_TTL_MS / 1000) });
export const clearInstagramPendingCookie = () => ({ name: INSTAGRAM_PENDING_COOKIE, value: "", httpOnly: true, secure: true, sameSite: "lax" as const, path: INSTAGRAM_CALLBACK_PATH, maxAge: 0 });
