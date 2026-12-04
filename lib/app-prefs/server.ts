import { getServerSupabase } from "../persistence";
import { sendCustomerMessageOnce } from "../support-chat/repository";
import { memoryDocs, supabaseDocs, withDocFallback, type DocStore } from "../system-actions/core";
import type { TalkIdentity } from "../talk/gate";
import { talkHistoryServer } from "../talk/history-server";
import { freshAppPrefs, normalizeAppPrefs, type AppPrefsCtx, type AppPrefsDoc } from "./actions";

/* 앱 설정의 서버 쪽(서버 전용) — 표 app_prefs_docs(없으면 메모리) · 신고는 1:1 문의에 · 대화 지우기는 서버 대화 기록(켜져 있을 때) */
const MEMORY = globalThis as typeof globalThis & { __appPrefsMemory?: DocStore<AppPrefsDoc> };
export const appPrefsStore = (): DocStore<AppPrefsDoc> => {
  const db = getServerSupabase();
  return withDocFallback(db ? supabaseDocs(db, "app_prefs_docs", freshAppPrefs, normalizeAppPrefs) : null, (MEMORY.__appPrefsMemory ??= memoryDocs(freshAppPrefs, normalizeAppPrefs)));
};
export function appPrefsContext(identity: TalkIdentity): AppPrefsCtx {
  const history = talkHistoryServer();
  return {
    owner: identity.ownerHash, now: new Date(), store: appPrefsStore(), random: () => crypto.randomUUID(),
    report: { send: ({ id, body }) => sendCustomerMessageOnce(identity.ownerHash, body, id).then(() => true, () => false) },
    history: history ? { clear: async (planKey) => Number(await history.clear(identity.ownerHash, planKey === "new" ? null : planKey)) || 0 } : null,
  };
}
