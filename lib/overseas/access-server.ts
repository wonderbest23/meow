import { getServerSupabase } from "../persistence";
import type { ServerPlan } from "../plan-builder/plan-server-store";
import { storedCountryBy, verifiedCountryAnswers } from "./access";
import { overseasEnabled } from "./switch";

/*
 * 계획서 쓰는 쪽(lib/plan-builder/section-service.ts)의 나라 칸 다시 검사 — 작업에는 사업 주인 가명(ownerHash)만 있으므로
 * 저장된 확인 계정 번호(countryBy)로 지금 메일을 찾아 운영자인지 본다(확인된 메일만). 나라 칸이 없으면 DB 를 부르지 않는다.
 */
async function confirmedEmail(userId: string): Promise<string | null> {
  const db = getServerSupabase();
  if (!db) return null;
  const found = await db.auth.admin.getUserById(userId).catch(() => null);
  const user = found?.data?.user;
  return user?.email && user.email_confirmed_at ? user.email : null;
}

export async function overseasAnswersFor(answers: ServerPlan["answers"], ownerHash: string): Promise<ServerPlan["answers"]> {
  const by = storedCountryBy(answers);
  const email = by && overseasEnabled() ? await confirmedEmail(by) : null;
  return verifiedCountryAnswers(answers, ownerHash, email);
}
