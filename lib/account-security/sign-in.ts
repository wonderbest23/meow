import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { DocStore } from "../system-actions/core";
import type { AccountSecurityDoc, PhoneSignInDeps, SealPort, SmsPort } from "./actions";

/*
 * 전화번호 로그인의 서버 쪽 — 번호 찾기는 표 account_security_docs 의 doc->>phoneHash(번호 원문 없음 · 색인 있음).
 * 로그인 마치기는 그 계정의 일회용 로그인 주소(Supabase 관리자 generateLink magiclink — 이메일 로그인 링크와 같은 길, 메일은 보내지 않는다).
 * 합성 미리보기는 메모리 저장의 주인을 그대로 찾고, 로그인 주소는 가짜 로그인(/api/dev/synthetic-login)으로.
 */
export async function phoneSignInDeps(input: { store: DocStore<AccountSecurityDoc>; sms: SmsPort | null; sealerFor(owner: string): SealPort }): Promise<PhoneSignInDeps> {
  const db = getServerSupabase();
  const synthetic = syntheticPreviewEnabled();
  return {
    now: new Date(), random: () => crypto.randomUUID(), sms: input.sms, sealerFor: input.sealerFor, store: input.store,
    async findByPhone(phoneHash) {
      if (!db || synthetic) return null;
      const { data, error } = await db.from("account_security_docs").select("owner_hash, doc").eq("doc->>phoneHash", phoneHash).limit(1).maybeSingle();
      if (error || !data) return null;
      const row = data as { owner_hash: string; doc: { userId?: unknown } | null };
      return typeof row.doc?.userId === "string" ? { owner: row.owner_hash, userId: row.doc.userId } : null;
    },
    async signInLink(userId) {
      if (!db) return null;
      const user = await db.auth.admin.getUserById(userId);
      const email = user.data.user?.email;
      if (!email) return null;
      const link = await db.auth.admin.generateLink({ type: "magiclink", email });
      return link.data.properties?.action_link ?? null;
    },
  };
}
