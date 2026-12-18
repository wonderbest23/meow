import { syntheticPreviewEnabled } from "../synthetic-preview";
import { isEditorPreviewAccount } from "./editor-preview";

/*
 * AI 시안(설계도 셋 + 시안 그림) 스위치 — 공개 페이지 묶음에 딸려 가지 않게 lib/landing/design-look.ts 와 따로 둔다.
 * — HOMEPAGE_AI_DRAFTS. 운영 기본은 꺼짐(예전 시안 셋 그대로).
 *   "operators"  운영자 계정에게만(lib/landing/editor-preview.ts 의 판정 하나)
 *   "1"          모두 — 합성 미리보기에서만 듣는다. 손님에게 여는 것은 구글 전송 동의 문구(홈페이지 글)를 사장님이 정한 뒤다.
 */
export const HOMEPAGE_AI_DRAFTS_ENV = "HOMEPAGE_AI_DRAFTS";
type Env = Record<string, string | undefined>;
export function homepageAiDraftsOpenTo(who: { email?: string | null } | null | undefined, env: Env = process.env): boolean {
  const value = env[HOMEPAGE_AI_DRAFTS_ENV]?.trim();
  if (value === "operators") return isEditorPreviewAccount(who?.email);
  if (value === "1") return syntheticPreviewEnabled(env);
  return false;
}
