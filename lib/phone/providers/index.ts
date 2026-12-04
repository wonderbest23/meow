import type { PhoneVendor, PhoneVendorInfo } from "../types";

/*
 * 전화 업체 후보 — 모두 자리만(wired: false · 가입 · 결제 · 열쇠 없음). 연결 코드가 들어오기 전에는 스위치를 켜도 AI 에게 '전화 걸기'를 주지 않는다(livePhoneVendor → null).
 * 참고 앱은 어느 업체를 쓰는지 앱 코드에 이름이 없다(명세 05 1-1: LiveKit SIP 로 서버에서 건다는 것은 [추정]).
 * 분당 비용은 각 업체 공개 가격표에서 읽은 값(2026-12-04 확인) — 한국 번호로 거는 값이 따로 붙는다(아래 telephony).
 *   Vapi      플랫폼 $0.05/분 + 받아쓰기 · AI · 말소리 업체 값(가격표 계산기 기준 합계 약 $0.08~0.13/분) + 전화망(Twilio 등) 따로
 *   Retell    $0.07~0.31/분(음성 기반 $0.055 + AI $0.02~0.16 + 말소리 $0.015~0.10), 기본 예시 $0.11/분 + 전화망 따로(미국 기본 $0.015)
 *   Twilio    한국으로 거는 값 휴대폰 $0.0524/분 · 일반 전화 $0.0552/분(전화망만 — AI · 받아쓰기는 위 업체와 묶는다). 한국 발신 번호를 살 수 있는지는 확인 필요
 * 한국 번호에서 걸려면 발신 번호(070 · 대표번호) 준비와 통신 사업자 규정 확인이 먼저다(사장님 결정 · 법 검토).
 */
const vendor = (info: PhoneVendorInfo) => info;
export const PHONE_VENDOR_LIST: readonly PhoneVendorInfo[] = [
  vendor({ id: "vapi", label: "Vapi", keys: ["VAPI_API_KEY", "VAPI_PHONE_NUMBER_ID"], wired: false, docs: "https://docs.vapi.ai/calls/outbound-calling", cost: "플랫폼 $0.05/분 + 받아쓰기 · AI · 말소리(합계 약 $0.08~0.13/분) + 전화망 따로" }),
  vendor({ id: "retell", label: "Retell AI", keys: ["RETELL_API_KEY", "RETELL_FROM_NUMBER"], wired: false, docs: "https://docs.retellai.com/api-references/create-phone-call", cost: "$0.07~0.31/분(기본 예시 $0.11/분) + 전화망 따로" }),
  vendor({ id: "twilio", label: "Twilio(전화망)", keys: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"], wired: false, docs: "https://www.twilio.com/docs/voice/api/call-resource", cost: "한국 휴대폰 $0.0524/분 · 일반 전화 $0.0552/분(전화망만)" }),
];

/** 운영에서 쓸 전화 업체 — 연결 코드가 든 업체가 아직 없어 언제나 null(스위치를 켜도 전화는 꺼짐) */
export function livePhoneVendor(_env: Record<string, string | undefined> = process.env): PhoneVendor | null {
  return null;
}
