import { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } from "../platform-legal/domain";
import { TALK_CUSTOMER, fillTalk, talkNoticeHead } from "./copy";

/*
 * 톡톡 손님에게 한 번 보내는 AI 답 초안 안내 — 홈페이지 처리방침 줄(lib/cs-reply/transfer.ts)과 같은 자료(받는 곳 · 연락처 · 보관)에서 읽는다.
 * 개인정보 보호법 28조의8 ② 의 항목(보내는 글 · 나라 · 때와 방법 · 받는 곳과 연락처 · 목적과 보관 · 거부 방법과 효과)을 한 메시지에 다 적는다.
 * 보관 줄은 처리방침 문장을 그대로 붙이지 않고 그 문장의 '최대 N일'만 읽어 해요체 한 줄로(이미지 생성 얘기는 톡톡 손님과 상관없다).
 * 안내 아래에는 [AI 빼고] 빠른 답 단추를 단다(events.ts talkNoticeBody).
 */
const ANTHROPIC = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;

/** 처리방침의 받는 곳 기록 보관 날 수('최대 30일') — 못 읽으면 시험이 막는다(scripts/rule-talktalk.test.ts 7) */
export function talkRetentionDays(policy: string = defaultPlatformLegalSettings.overseasRetention): string {
  return /최대\s*(\d+)\s*일/.exec(policy)?.[1] ?? "";
}

export function talkNoticeText(businessName: string): string {
  return [
    talkNoticeHead(businessName),
    TALK_CUSTOMER.noticeItems,
    fillTalk(TALK_CUSTOMER.noticeTo, { to: ANTHROPIC.to, country: ANTHROPIC.country, contact: ANTHROPIC.contact }),
    TALK_CUSTOMER.noticeWhen,
    fillTalk(TALK_CUSTOMER.noticePurpose, { days: talkRetentionDays() }),
    TALK_CUSTOMER.noticeRefuse,
  ].join("\n");
}
