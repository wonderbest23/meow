import type { PhoneOutcome } from "./outcome";
import type { PhoneScript } from "./script";
import type { PhoneAnalysis, PhoneSummary } from "./summary";
import type { PhoneLine, PhoneTranscriptPiece } from "./transcript";

/*
 * 전화 업체를 끼우는 자리 — 업체를 바꿔 끼워도 흐름(lib/phone/service.ts)은 그대로다.
 * 참고 앱 코드 사실(명세 05 1-1): 전화는 손님 폰이 아니라 서버가 걸고, 앱은 진행(연결 대기 → 통화 중 + 실시간 받아쓰기 → 끝남 + 결과)을 보여 주기만 한다. 끊기는 end_phone_call(call_id).
 *   place    번호 · 대본으로 건다 → 업체 통화 번호
 *   status   지금 상태(거는 중 · 통화 중 · 끝) · 받은 때 · 끝난 때 · 결과 · 받아쓰기 조각 전부 · (끝났으면) 업체 AI 의 정리. 표를 저장하지 않으므로 늘 처음부터 다 준다
 *   hangup   끊는다(여러 번 불러도 된다)
 * 업체 이름표의 keys 는 필요한 환경 변수 이름(값은 다루지 않는다), wired 는 연결 코드가 들어 있는지(false 면 열쇠가 있어도 꺼짐).
 */
export type PhoneVendorInfo = { id: string; label: string; keys: readonly string[]; wired: boolean; docs: string; /** 보고서용 — 공개 가격표에서 읽은 분당 비용(확인한 날 포함) */ cost: string };
export type PhoneVendorStatus = { phase: "dialing" | "live" | "ended"; answeredAt?: number; endedAt?: number; outcome?: string; transcript: PhoneTranscriptPiece[]; analysis?: PhoneAnalysis };
export type PhoneVendor = {
  info: PhoneVendorInfo;
  place(input: { callId: string; to: string; script: PhoneScript }): Promise<{ vendorCallId: string }>;
  status(input: { vendorCallId: string; script: PhoneScript; startedAt: number; hangupAt?: number; now: number }): Promise<PhoneVendorStatus>;
  hangup(input: { vendorCallId: string }): Promise<void>;
};

/** 화면이 그리는 통화 한 통(소리 · 녹음 주소 없음) — 참고 앱 코드의 통화 기록 자료(명세 05 1-1 사실)와 같은 칸 */
export type PhoneCallView = {
  callId: string; title: string; counterpart: string; live: boolean; hangupRequested: boolean;
  startedAt?: number; answeredAt?: number; endedAt?: number; outcome?: PhoneOutcome; lines: PhoneLine[]; summary?: PhoneSummary | null;
};
