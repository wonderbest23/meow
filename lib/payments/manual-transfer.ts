/*
 * 계좌이체 입금 계좌 — 운영 비밀값(MANUAL_TRANSFER_BANK_NAME · _ACCOUNT_NUMBER · _ACCOUNT_HOLDER)에서만 읽는다.
 * 공개 저장소에 계좌번호 · 예금주가 기본값으로 적혀 있었다(2026-12-01 사장님 확인 뒤 뺌). 값이 없으면 계좌이체는 꺼진 것으로 본다.
 * 계좌이체 길은 오픈 때 열지 않기로 했다(2026-12-01 사장님 결정, HANDOFF 7장).
 */
export const MANUAL_TRANSFER_BANK = {
  bankName: process.env.MANUAL_TRANSFER_BANK_NAME?.trim() || "",
  accountNumber: process.env.MANUAL_TRANSFER_ACCOUNT_NUMBER?.trim() || "",
  accountHolder: process.env.MANUAL_TRANSFER_ACCOUNT_HOLDER?.trim() || "",
} as const;

export const MANUAL_TRANSFER_DEPOSIT_HOURS = 24;

export function manualTransferConfigured() {
  return Object.values(MANUAL_TRANSFER_BANK).every((value) => value.length > 0);
}

export function manualTransferPaymentConfigured() {
  return manualTransferConfigured()
    && Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}
