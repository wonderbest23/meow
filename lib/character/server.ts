import { getServerSupabase } from "../persistence";
import { memoryDocs, supabaseDocs, withDocFallback, type DocStore } from "../system-actions/core";
import type { TalkIdentity } from "../talk/gate";
import { freshCharacter, normalizeCharacter, type CharacterCtx, type CharacterDoc } from "./actions";

/* AI 캐릭터의 서버 쪽(서버 전용) — 표 character_docs(없으면 이 서버의 메모리) */
const MEMORY = globalThis as typeof globalThis & { __characterMemory?: DocStore<CharacterDoc> };
export const characterStore = (): DocStore<CharacterDoc> => {
  const db = getServerSupabase();
  return withDocFallback(db ? supabaseDocs(db, "character_docs", freshCharacter, normalizeCharacter) : null, (MEMORY.__characterMemory ??= memoryDocs(freshCharacter, normalizeCharacter)));
};
export const characterContext = (identity: TalkIdentity): CharacterCtx => ({ owner: identity.ownerHash, now: new Date(), store: characterStore(), random: Math.random });
