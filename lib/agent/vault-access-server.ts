import { isEditorPreviewAccount } from "../landing/editor-preview";
import { getServerSupabase } from "../persistence";
import { supabaseAccessStore, type AccessDeps, type AccessStore } from "./vault-access";

/* 서버 금고 접근 허락의 서버 준비물 — 운영 DB(표 agent_vault_delegation, 서비스 열쇠) · 운영자 판정(기존 운영자 계정 목록 한 곳). DB 가 없으면 null */
export function vaultAccessStore(): AccessStore | null {
  const db = getServerSupabase();
  return db ? supabaseAccessStore(db) : null;
}
export const vaultAccessDeps = (): AccessDeps => ({ isOperator: (email) => isEditorPreviewAccount(email), store: vaultAccessStore() });
