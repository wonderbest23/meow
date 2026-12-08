/*
 * 문자 · 알림톡 업체를 끼우는 자리 — 업체를 바꿔 끼워도 흐름(lib/integrations/text.ts)은 그대로다. 열쇠(keys)는 부를 때마다 받고 들고 있지 않는다.
 *   check      열쇠가 맞는지 — 돈이 들지 않는 조회 하나(솔라피: 잔액)
 *   status     공개 값만 — 잔액(원) · 활성 발신번호 · 연결된 카카오 채널(이름 · 번호)
 *   templates  알림톡을 보낼 수 있는(검수 승인 · 휴면 아님) 템플릿 — 본문 · 변수 이름
 *   send       보내기. 받는 사람마다 한 건. 업체 응답에서 접수 성공 · 실패 수만 고른다(번호 · 글을 돌려주지 않는다)
 * 업체가 거절하면 IntegrationError(코드 + 우리 글) — 업체 응답 원문 · 열쇠는 오류에 싣지 않는다.
 */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
export type SmsKeys = Readonly<Record<string, string>>;
export type SmsTemplate = { id: string; name: string; channelId: string; content: string; variables: string[] };
export type SmsStatus = { balance: number | null; senders: string[]; channels: Array<{ id: string; name: string }> };
export type TextMessage =
  | { kind: "SMS" | "LMS"; from: string; to: readonly string[]; text: string }
  | { kind: "ATA"; from: string; to: readonly string[]; channelId: string; templateId: string; variables: Readonly<Record<string, string>> };
export type SendOutcome = { accepted: number; failed: number };

export class IntegrationError extends Error {
  constructor(readonly code: "bad_key" | "vendor_down" | "vendor_refused", message: string) { super(message); }
}

export interface SmsPort {
  id: string;
  check(keys: SmsKeys): Promise<void>;
  status(keys: SmsKeys): Promise<SmsStatus>;
  templates(keys: SmsKeys): Promise<SmsTemplate[]>;
  send(keys: SmsKeys, message: TextMessage): Promise<SendOutcome>;
}

/** 업체 HTTP 답 → 우리 오류(원문은 버린다) */
export async function vendorJson(response: Response): Promise<unknown> {
  if (response.status === 401 || response.status === 403) throw new IntegrationError("bad_key", "열쇠가 맞지 않아요. 다시 확인해 주세요.");
  if (response.status >= 500) throw new IntegrationError("vendor_down", "업체가 지금 답하지 않아요. 잠시 뒤 다시 해 주세요.");
  if (!response.ok) throw new IntegrationError("vendor_refused", "업체가 요청을 받지 않았어요.");
  return response.json().catch(() => { throw new IntegrationError("vendor_down", "업체 답을 읽지 못했어요."); });
}
