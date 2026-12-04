import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { TalkIdentity } from "../talk/gate";
import type { SmsPort, SocialCtx, XProfilePort } from "./actions";
import { memorySocialStore, supabaseSocialStore, SocialTableMissing, type SocialStore } from "./store";

/* 사람끼리의 서버 쪽(서버 전용) — 표 social_profiles · social_edges(없으면 이 서버의 메모리) */
const MEMORY = globalThis as typeof globalThis & { __socialMemory?: SocialStore };
const memory = () => (MEMORY.__socialMemory ??= memorySocialStore());
function fallbackStore(primary: SocialStore): SocialStore {
  const wrap = <K extends keyof SocialStore>(key: K) => (async (...args: unknown[]) => {
    try { return await (primary[key] as (...a: unknown[]) => unknown)(...args); }
    catch (error) { if (error instanceof SocialTableMissing) return (memory()[key] as (...a: unknown[]) => unknown)(...args); throw error; }
  }) as SocialStore[K];
  return { profile: wrap("profile"), save: wrap("save"), find: wrap("find"), search: wrap("search"), edges: wrap("edges"), put: wrap("put"), drop: wrap("drop") };
}
export const socialStore = (): SocialStore => { const db = getServerSupabase(); return db ? fallbackStore(supabaseSocialStore(db)) : memory(); };

/** 전화번호 해시 — 계정 보안(휴대폰 확인)과 같은 식(sha256('oneul-phone:' + 번호)) — 그래야 확인한 번호로 서로 찾는다 */
export async function hashPhone(phone: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`oneul-phone:${phone}`)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** 확인한 전화번호 해시 — 계정 보안 표(account_security_docs)에 있으면 프로필에 옮긴다(표가 없으면 그대로) */
async function verifiedPhoneHash(owner: string): Promise<string | null> {
  const db = getServerSupabase();
  if (!db) return null;
  const found = await db.from("account_security_docs").select("doc").eq("owner_hash", owner).maybeSingle();
  if (found.error) return null;
  const hash = (found.data?.doc as { phoneHash?: unknown } | undefined)?.phoneHash;
  return typeof hash === "string" ? hash : null;
}
/* 가짜 업체 — 시험 미리보기에서만(실제 사람에게 문자를 보내지 않는다) */
const fakeSms: SmsPort = { async send() { return { ok: true }; } };
const fakeX: XProfilePort = { async read() { return { bio: "가게를 운영하고 있어요. 새 메뉴를 준비 중이에요.", photo: null }; } };
export const socialSmsPort = (): SmsPort | null => (syntheticPreviewEnabled() ? fakeSms : null);
export const socialXPort = (): XProfilePort | null => (syntheticPreviewEnabled() ? fakeX : null);

export async function socialContext(identity: TalkIdentity, request?: Request): Promise<SocialCtx> {
  const store = socialStore();
  const origin = request ? new URL(request.url).origin : "https://oneulstart.com";
  const ctx: SocialCtx = { owner: identity.ownerHash, now: new Date(), store, origin, random: () => crypto.randomUUID(), sms: socialSmsPort(), x: socialXPort(), hashPhone };
  const phoneHash = await verifiedPhoneHash(identity.ownerHash);
  if (phoneHash) { const profile = await store.profile(identity.ownerHash); if (profile.phoneHash !== phoneHash) { profile.phoneHash = phoneHash; await store.save(profile); } }
  return ctx;
}
