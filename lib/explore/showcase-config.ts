/*
 * 사업 구경의 '실제 결제로 이어지는 자리' — SHOWCASE_REAL_PAY_SLOT "1" + 운영자 계정일 때만 보인다. 기본 꺼짐.
 * 켜도 눌리지 않는 '준비 중' 자리 하나만 그린다(결제 · 약관 · DB 로 이어지는 길은 없다). 실제 모집은 법률 검토와 등록 · 제휴가 먼저다.
 */
type Env = Record<string, string | undefined>;
export const SHOWCASE_REAL_PAY_SLOT_ENV = "SHOWCASE_REAL_PAY_SLOT";
export const showcaseRealPaySlot = (env: Env = process.env) => env[SHOWCASE_REAL_PAY_SLOT_ENV]?.trim() === "1";
