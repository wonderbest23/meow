/*
 * 사람끼리 · 프로필 저장 — 두 표(서비스 열쇠만):
 *   social_profiles  주인(가명) 하나에 한 줄 — 공개 번호(public_id · 남에게 보이는 번호) · 핸들(유일) · 확인한 전화번호 해시 · 문서(이름 · 소개 · 사진 · 설정)
 *   social_edges     둘 사이 한 줄 — 종류(friend · request · block · chat_request · report · meeting · room:<종류> · invite) · 값. (보낸 쪽, 받는 쪽, 종류)마다 하나
 * 가명(owner_hash)은 남에게 보내지 않는다 — 화면 · 응답에는 public_id · 핸들만.
 */
export type ProfileDoc = {
  displayName: string | null; bio: string | null; birthday: string | null; links: Record<string, string>; photo: string | null; region: string | null;
  discoverable: boolean;
  onboarding: { step: string; bioContinuedAt: string | null; regionOk: boolean | null; completedAt: string | null };
  invite: { usedCode: string | null; invitedBy: string | null; waitlistAt: string | null; offered: string | null; claimedAt: string | null; myCode: string | null };
  regionWaitlist: { region: string; phoneHash: string; at: string } | null;
  sharing: { shareStrangers: boolean; shareFriends: boolean; sharePlansFreeOnly: boolean; mapVisibility: "off" | "friends" | "everyone"; roamRadiusM: number; defaultInvited: number; defaultAddressBook: number; defaultUnknown: number };
  briefs: Record<string, string[]>;
  friendSettings: Record<string, { relation: string | null; speech: string | null }>;
  groups: Array<{ id: string; name: string; contactIds: string[] }>;
  contacts: Array<{ id: string; name: string; phoneHash: string | null }>;
  dismissed: { contacts: string[]; matches: string[] };
  bioDraft: string | null;
};
export type Profile = { owner: string; publicId: string; handle: string | null; phoneHash: string | null; doc: ProfileDoc };
export type Edge = { id: string; from: string; to: string; kind: string; data: Record<string, unknown>; createdAt: string };

export const freshProfileDoc = (): ProfileDoc => ({
  displayName: null, bio: null, birthday: null, links: {}, photo: null, region: null, discoverable: false,
  onboarding: { step: "login", bioContinuedAt: null, regionOk: null, completedAt: null },
  invite: { usedCode: null, invitedBy: null, waitlistAt: null, offered: null, claimedAt: null, myCode: null },
  regionWaitlist: null,
  // 공유 기본값은 가장 좁게(R-SHARE-1 · 명세 10 의 12-4 '기본 = 가장 적게')
  sharing: { shareStrangers: false, shareFriends: true, sharePlansFreeOnly: true, mapVisibility: "off", roamRadiusM: 0, defaultInvited: 1, defaultAddressBook: 1, defaultUnknown: 1 },
  briefs: {}, friendSettings: {}, groups: [], contacts: [], dismissed: { contacts: [], matches: [] }, bioDraft: null,
});
export function normalizeProfileDoc(raw: unknown): ProfileDoc {
  const base = freshProfileDoc();
  if (!raw || typeof raw !== "object") return base;
  const doc = raw as Partial<ProfileDoc>;
  return { ...base, ...doc, onboarding: { ...base.onboarding, ...(doc.onboarding ?? {}) }, invite: { ...base.invite, ...(doc.invite ?? {}) }, sharing: { ...base.sharing, ...(doc.sharing ?? {}) }, dismissed: { ...base.dismissed, ...(doc.dismissed ?? {}) } };
}

export class HandleTaken extends Error {}
export interface SocialStore {
  profile(owner: string): Promise<Profile>;
  save(profile: Profile): Promise<void>;
  find(by: { publicId?: string; handle?: string; phoneHash?: string }): Promise<Profile | null>;
  search(query: string, limit: number): Promise<Profile[]>;
  edges(filter: { from?: string; to?: string; kind?: string; kindPrefix?: string }): Promise<Edge[]>;
  put(edge: { from: string; to: string; kind: string; data?: Record<string, unknown> }): Promise<Edge>;
  drop(from: string, to: string, kind: string): Promise<number>;
}

export function memorySocialStore(random: () => string = () => crypto.randomUUID(), now: () => Date = () => new Date()): SocialStore {
  const profiles = new Map<string, Profile>();
  const edges: Edge[] = [];
  const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  return {
    async profile(owner) { return clone(profiles.get(owner) ?? { owner, publicId: random(), handle: null, phoneHash: null, doc: freshProfileDoc() }); },
    async save(profile) {
      if (profile.handle && [...profiles.values()].some((p) => p.owner !== profile.owner && p.handle === profile.handle)) throw new HandleTaken(profile.handle);
      profiles.set(profile.owner, clone(profile));
    },
    async find(by) { const found = [...profiles.values()].find((p) => (by.publicId && p.publicId === by.publicId) || (by.handle && p.handle === by.handle) || (by.phoneHash && p.phoneHash === by.phoneHash)); return found ? clone(found) : null; },
    async search(query, limit) { const q = query.toLowerCase(); return [...profiles.values()].filter((p) => p.handle?.startsWith(q) || p.doc.displayName?.toLowerCase().includes(q)).slice(0, limit).map(clone); },
    async edges(filter) { return edges.filter((e) => (!filter.from || e.from === filter.from) && (!filter.to || e.to === filter.to) && (!filter.kind || e.kind === filter.kind) && (!filter.kindPrefix || e.kind.startsWith(filter.kindPrefix))).map(clone); },
    async put(edge) {
      const at = edges.findIndex((e) => e.from === edge.from && e.to === edge.to && e.kind === edge.kind);
      const row: Edge = { id: at >= 0 ? edges[at]!.id : random(), from: edge.from, to: edge.to, kind: edge.kind, data: edge.data ?? {}, createdAt: at >= 0 ? edges[at]!.createdAt : now().toISOString() };
      if (at >= 0) edges[at] = row; else edges.push(row);
      return clone(row);
    },
    async drop(from, to, kind) { let n = 0; for (let i = edges.length - 1; i >= 0; i--) if (edges[i]!.from === from && edges[i]!.to === to && edges[i]!.kind === kind) { edges.splice(i, 1); n++; } return n; },
  };
}

type Db = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const MISSING = new Set(["PGRST205", "42P01"]);
export class SocialTableMissing extends Error {}
const check = (error: { code?: string; message?: string } | null, what: string) => {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new SocialTableMissing(what);
  if (error.code === "23505") throw new HandleTaken(what);
  throw Object.assign(new Error(`social ${what} ${error.code ?? "error"}`), { code: error.code });
};
const toProfile = (row: Record<string, unknown>): Profile => ({ owner: String(row.owner_hash), publicId: String(row.public_id), handle: (row.handle as string | null) ?? null, phoneHash: (row.phone_hash as string | null) ?? null, doc: normalizeProfileDoc(row.doc) });
const toEdge = (row: Record<string, unknown>): Edge => ({ id: String(row.id), from: String(row.from_owner), to: String(row.to_owner), kind: String(row.kind), data: (row.data as Record<string, unknown>) ?? {}, createdAt: String(row.created_at) });

export function supabaseSocialStore(db: Db, random: () => string = () => crypto.randomUUID()): SocialStore {
  return {
    async profile(owner) {
      const found = await db.from("social_profiles").select("*").eq("owner_hash", owner).maybeSingle();
      check(found.error, "profile");
      return found.data ? toProfile(found.data) : { owner, publicId: random(), handle: null, phoneHash: null, doc: freshProfileDoc() };
    },
    async save(profile) {
      const saved = await db.from("social_profiles").upsert({ owner_hash: profile.owner, public_id: profile.publicId, handle: profile.handle, phone_hash: profile.phoneHash, doc: profile.doc, updated_at: new Date().toISOString() }, { onConflict: "owner_hash" });
      check(saved.error, "save");
    },
    async find(by) {
      let query = db.from("social_profiles").select("*");
      if (by.publicId) query = query.eq("public_id", by.publicId); else if (by.handle) query = query.eq("handle", by.handle); else if (by.phoneHash) query = query.eq("phone_hash", by.phoneHash); else return null;
      const found = await query.limit(1).maybeSingle();
      check(found.error, "find");
      return found.data ? toProfile(found.data) : null;
    },
    async search(text, limit) {
      const q = text.replace(/[%_,()]/g, "");
      const found = await db.from("social_profiles").select("*").or(`handle.ilike.${q}%,doc->>displayName.ilike.%${q}%`).limit(limit);
      check(found.error, "search");
      return ((found.data ?? []) as Record<string, unknown>[]).map(toProfile);
    },
    async edges(filter) {
      let query = db.from("social_edges").select("*");
      if (filter.from) query = query.eq("from_owner", filter.from);
      if (filter.to) query = query.eq("to_owner", filter.to);
      if (filter.kind) query = query.eq("kind", filter.kind);
      if (filter.kindPrefix) query = query.like("kind", `${filter.kindPrefix}%`);
      const found = await query.order("created_at", { ascending: true }).limit(500);
      check(found.error, "edges");
      return ((found.data ?? []) as Record<string, unknown>[]).map(toEdge);
    },
    async put(edge) {
      const saved = await db.from("social_edges").upsert({ from_owner: edge.from, to_owner: edge.to, kind: edge.kind, data: edge.data ?? {} }, { onConflict: "from_owner,to_owner,kind" }).select("*").single();
      check(saved.error, "put");
      return toEdge(saved.data);
    },
    async drop(from, to, kind) {
      const removed = await db.from("social_edges").delete({ count: "exact" }).eq("from_owner", from).eq("to_owner", to).eq("kind", kind);
      check(removed.error, "drop");
      return removed.count ?? 0;
    },
  };
}
/** 탈퇴 — 그 계정의 프로필과 그 계정이 낀 줄을 모두 지운다(표가 없으면 0) */
export async function removeSocialRows(db: Db, owner: string): Promise<number> {
  let removed = 0;
  for (const [table, column] of [["social_edges", "from_owner"], ["social_edges", "to_owner"], ["social_profiles", "owner_hash"]] as const) {
    const result = await db.from(table).delete({ count: "exact" }).eq(column, owner);
    if (result.error && !MISSING.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed += result.count ?? 0;
  }
  return removed;
}
