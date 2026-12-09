import { randomUUID } from "node:crypto";
import { nicepayConfigured } from "../payments/nicepay-client";
import { getServerSupabase } from "../persistence";
import { fundingKeyRing } from "./billkey-vault";
import { fundingChargeMode, fundingFeeBps, fundingFirstPayoutBps, fundingMaxGoal, fundingSellerModel } from "./config";
import { nicepayFundingPayments } from "./nicepay-port";
import { manualPayouts } from "./ports";
import { forgetOwner } from "./service";
import { SupabaseFundingStore } from "./store";

/*
 * 회원 탈퇴 때 펀딩 줄 — lib/account-delete.ts 가 부른다. 스위치와 상관없이 표가 있으면 지운다(표가 없으면 0).
 * 무엇을 지우고 무엇을 남기는지는 lib/funding/service.ts forgetOwner(결제된 참여 · 끝난 모집은 계정 해시만 끊어 법정 보관).
 * 대화 · 로그인 연결(lib/talk/server)을 들이지 않는 가벼운 파일 — 탈퇴 길이 무거운 모듈을 끌어오지 않게.
 */
export async function removeFundingRowsFor(ownerHash: string) {
  const supabase = getServerSupabase();
  if (!supabase) return { removed: 0, kept: 0 };
  return forgetOwner({
    store: new SupabaseFundingStore(supabase), payments: nicepayConfigured() ? nicepayFundingPayments : null, payout: manualPayouts, ring: await fundingKeyRing(),
    feeBps: fundingFeeBps(), mode: fundingChargeMode(), model: fundingSellerModel(), firstPayoutBps: fundingFirstPayoutBps(), maxGoal: fundingMaxGoal(), operator: null, now: () => new Date(), newId: () => randomUUID(),
  }, ownerHash);
}
