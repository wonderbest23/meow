import { cookies } from "next/headers";
import { getServerSupabase } from "../persistence";
import { isEditorPreviewAccount } from "../landing/editor-preview";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { OPEN_PREVIEW_COOKIE, openBusinessesOn } from "./open-config";
import type { OpenDeps } from "./open-businesses";
import { memoryOpenStore, supabaseOpenStore, type OpenStore } from "./open-store";

/*
 * 열린 사업의 서버 연결 한 곳 — 저장소(운영 DB 가 있으면 표 open_businesses · open_suggestions · open_closed, 미리보기는 프로세스 메모리) · 하루 한도 · 시험 쿠키.
 * 판단은 lib/open/open-businesses.ts. 스위치가 꺼져 있으면 저장소를 부르지 않는다.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const MEMORY_KEY = "__oneulstartOpenBusinesses";

function openStore(): OpenStore | null {
  const supabase = getServerSupabase();
  if (supabase) return supabaseOpenStore(supabase);
  if (!syntheticPreviewEnabled()) return null;
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: OpenStore };
  return (holder[MEMORY_KEY] ??= memoryOpenStore());
}
async function previewCookie(): Promise<boolean> {
  if (!syntheticPreviewEnabled()) return false;
  try { return (await cookies()).get(OPEN_PREVIEW_COOKIE)?.value === "1"; } catch { return false; }
}
/** '사람들' 칸 · 올리기 화면이 보여도 되는가 */
export const openPageOn = async () => openBusinessesOn({ previewCookie: await previewCookie() });

export const openDeps: OpenDeps = {
  previewCookie,
  store: openStore,
  // 모두에게 연 기능 스위치(OPEN_ALL_TO_SIGNED_IN)와 상관없이 진짜 운영자 계정만
  operator: (identity) => isEditorPreviewAccount(identity.email),
  admit: async (kind, owner, limit) => (await checkRateLimit(`open-business-${kind}`, owner, { limit, windowMs: DAY_MS })).ok,
};
