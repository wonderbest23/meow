import { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } from "../platform-legal/domain";
import { TALK_CUSTOMER, fillTalk } from "./copy";

/*
 * 톡톡 손님에게 한 번 보내는 AI 답 초안 안내 — 홈페이지 처리방침 줄(lib/cs-reply/transfer.ts)과 같은 자료(받는 곳 · 연락처 · 보관)에서 읽는다.
 * 개인정보 보호법 28조의8 ② 의 항목(보내는 글 · 나라 · 때와 방법 · 받는 곳과 연락처 · 목적과 보관 · 거부 방법과 효과)을 한 메시지에 다 적는다.
 */
const ANTHROPIC = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;

export function talkNoticeText(businessName: string): string {
  const name = businessName.trim() || "이 가게";
  return [
    TALK_CUSTOMER.noticeTitle,
    fillTalk(TALK_CUSTOMER.noticeLead, { name }),
    TALK_CUSTOMER.noticeItems,
    fillTalk(TALK_CUSTOMER.noticeTo, { to: ANTHROPIC.to, country: ANTHROPIC.country, contact: ANTHROPIC.contact }),
    TALK_CUSTOMER.noticeWhen,
    fillTalk(TALK_CUSTOMER.noticePurpose, { retention: defaultPlatformLegalSettings.overseasRetention }),
    TALK_CUSTOMER.noticeRefuse,
  ].join("\n");
}
