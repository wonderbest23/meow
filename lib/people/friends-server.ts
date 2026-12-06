import { cookies } from "next/headers";
import { getServerSupabase } from "../persistence";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { PEOPLE_FRIENDS_PREVIEW_COOKIE, peopleFriendsOn } from "./friends-config";
import { memoryLinkStore, supabaseLinkStore, type FriendsDeps, type LinkStore } from "./friends";

/*
 * 친구 기능의 서버 연결 한 곳 — 저장소(운영 DB 가 있으면 표 people_links, 없으면 프로세스 메모리) · 비밀값 · 하루 요청 수 · 시험 쿠키.
 * 판단은 lib/people/friends.ts. 규칙 시험: scripts/people-friends.test.ts
 */
export const NO_STORE = { "Cache-Control": "no-store" } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const MEMORY_KEY = "__oneulstartPeopleLinks";

/** 초대 링크 · 줄 번호 비밀값 — 따로 둔 값 › 기존 계정 비밀값. 운영에서 하나도 없으면 null(준비 중) */
export function friendsSecret(env: Record<string, string | undefined> = process.env): string | null {
  const base = env.PEOPLE_INVITE_SECRET?.trim() || env.AUTH_PROJECT_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (base) return `people-v1|${base}`;
  return env.NODE_ENV === "production" ? null : "people-v1|local-preview-only";
}
function linkStore(): LinkStore {
  const supabase = getServerSupabase();
  if (supabase) return supabaseLinkStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: LinkStore };
  return (holder[MEMORY_KEY] ??= memoryLinkStore());
}
/** 합성 미리보기의 시험 쿠키 syn_friends=1(운영에서는 늘 false) */
export async function friendsPreviewCookie(): Promise<boolean> {
  if (!syntheticPreviewEnabled()) return false;
  try { return (await cookies()).get(PEOPLE_FRIENDS_PREVIEW_COOKIE)?.value === "1"; } catch { return false; }
}
/** 사람 탭의 친구 칸 · 초대 받는 화면이 보여도 되는가 — 스위치(또는 미리보기 쿠키). 로그인 · 화면 문은 사람 탭 문(talkPageGate)이 먼저 본다 */
export async function friendsPageOn(): Promise<boolean> {
  return peopleFriendsOn({ previewCookie: await friendsPreviewCookie() });
}

export const friendsDeps: FriendsDeps = {
  synthetic: syntheticPreviewEnabled,
  previewCookie: friendsPreviewCookie,
  store: linkStore,
  secret: () => friendsSecret(),
  admitRequest: async (owner, limit) => (await checkRateLimit("people-friend-request", owner, { limit, windowMs: DAY_MS })).ok,
};
