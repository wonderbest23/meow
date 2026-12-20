import { AI_TRANSFER_RECIPIENTS } from "../platform-legal/domain";
import { TALK_CUSTOMER, fillTalk } from "../cs-talktalk/copy";
import { talkRetentionDays } from "../cs-talktalk/notice";
import { KAKAO_CUSTOMER, kakaoNoticeHead } from "./copy";

/*
 * 카카오 손님에게 한 번 보내는 AI 답 초안 안내 — 톡톡 안내와 같은 표(lib/cs-talktalk/copy.ts TALK_CUSTOMER — 보내는 글 · 받는 곳과 나라 · 때와 방법 · 쓰는 곳과 보관)와
 * 같은 자료(받는 곳 · 연락처 — lib/platform-legal/domain.ts, 보관 날 수 — 처리방침의 '최대 N일')에서 만든다.
 * 개인정보 보호법 28조의8 ② 의 다섯 가지(옮기는 항목 · 나라 · 때와 방법 · 받는 자 · 거부 방법과 결과)를 한 말풍선에 다 적는다.
 * 카카오만 다른 줄: 머리(동의해 주시면) · 고르기(누르지 않거나 [AI 빼고]면 사장님이 직접 — 답은 똑같이) · 민감한 내용.
 * 안내 아래에는 바로가기 단추 둘([14세 이상 · AI 동의] · [AI 빼고] — events.ts kakaoNoticeReplies).
 */
const ANTHROPIC = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;

export function kakaoNoticeText(businessName: string): string {
  return [
    kakaoNoticeHead(businessName),
    TALK_CUSTOMER.noticeItems,
    fillTalk(TALK_CUSTOMER.noticeTo, { to: ANTHROPIC.to, country: ANTHROPIC.country, contact: ANTHROPIC.contact }),
    TALK_CUSTOMER.noticeWhen,
    fillTalk(TALK_CUSTOMER.noticePurpose, { days: talkRetentionDays() }),
    KAKAO_CUSTOMER.noticeChoose,
    KAKAO_CUSTOMER.noticeSensitive,
  ].join("\n");
}
