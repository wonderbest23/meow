import { withEunNeun } from "../josa";
import { AI_TRANSFER_RECIPIENTS, defaultPlatformLegalSettings } from "../platform-legal/domain";
import { CS_REPLY_BASIS, noticeVersionFor, type ReplyBasis } from "./config";
import { VISITOR_NOTICE } from "./copy";

/*
 * 손님 홈페이지 개인정보처리방침에 붙는 AI 답 초안 줄 — 홈페이지 주인(가게)이 개인정보 처리자, 오늘창업은 수탁자, Anthropic 은 다시 맡는 곳(국외).
 * 개인정보 보호법 28조의8 ② 의 다섯 가지(항목 · 나라 · 시기와 방법 · 받는 자와 연락처 · 목적과 보유 기간 · 거부 방법과 효과)를 모두 적는다.
 * 사장님이 켠 홈페이지에만, 공개 화면이 그릴 때 코드가 붙인다(사장님이 처리방침 칸을 고치지 않아도 된다 · 끄면 바로 빠진다).
 * 받는 곳 · 연락처 · 보관은 오늘창업 처리방침과 같은 자료(lib/platform-legal/domain.ts)에서 읽는다 — 두 곳의 말이 갈라지지 않게.
 * 이 파일은 AI 를 부르는 코드를 가져오지 않는다(공개 홈페이지 · 문의 접수 길이 읽는다).
 */
const ANTHROPIC = AI_TRANSFER_RECIPIENTS.find((item) => item.id === "anthropic")!;
/*
 * 4번 줄(보유 기간) — 이 일(문의 답 초안)의 말만. 플랫폼 처리방침의 AI 보관 글(lib/platform-legal/domain.ts overseasRetention)은 여러 기능(이미지 생성 등)을 함께 적은 글이라 그대로 가져오지 않는다.
 *   우리 쪽: 초안은 문의 기록(inquiry_replies → landing_leads, 외래 키 on delete cascade — supabase/migrations/20261220034829_cs_reply.sql)과 함께 지워진다.
 *   Anthropic 쪽: 오남용 방지 기록 '최대 30일'과 '법적 의무가 있으면 더 길어질 수 있음'은 overseasRetention 에 적힌 것만 쓴다(새 숫자 없음 — scripts/rule-inquiry-flow.test.ts F4 가 대조).
 */
const ANTHROPIC_ABUSE_LOG = "최대 30일";

/** 공개 홈페이지가 문의 양식 · 처리방침에 싣는 것 — 서버가 만들어 넘긴다(화면 묶음에 법 문서 자료를 싣지 않는다) */
export type PublicReplyNotice = { version: string; basis: ReplyBasis; policyLines: string[] };

/** 사장님이 켠 홈페이지에만(아니면 null) */
export function publicReplyNotice(siteOn: boolean, businessName: string, basis: ReplyBasis = CS_REPLY_BASIS): PublicReplyNotice | null {
  return siteOn ? { version: noticeVersionFor(basis), basis, policyLines: replyTransferPolicyLines(businessName, basis) } : null;
}

export function replyTransferPolicyLines(businessName: string, basis: ReplyBasis = CS_REPLY_BASIS): string[] {
  const who = businessName.trim() || "이 사업자";
  const refusal = basis === "consent"
    ? `문의 양식의 '${VISITOR_NOTICE.optIn}'를 고르지 않으면 보내지 않습니다. 동의하지 않아도 문의 접수와 답변은 똑같습니다.`
    : `문의 양식에서 '${VISITOR_NOTICE.optOut}'를 고르면 보내지 않습니다. 거부해도 문의 접수와 답변은 똑같습니다.`;
  const sensitiveChoice = basis === "consent" ? "동의하지 마세요." : `'${VISITOR_NOTICE.optOut}'를 골라 주세요.`;
  return [
    "[문의 답변 초안 작성을 위한 처리 위탁과 국외 이전]",
    `${withEunNeun(who)} 문의에 빨리 답하려고 홈페이지 제작 · 운영 서비스 ${defaultPlatformLegalSettings.serviceName}에 문의 접수와 답변 초안 작성을 맡기고, ${withEunNeun(defaultPlatformLegalSettings.serviceName)} 답변 초안 작성을 아래 받는 자에게 다시 맡깁니다.`,
    "1. 이전 항목: 문의 내용(이름 · 연락처 칸은 보내지 않고, 글 속 전화번호 · 이메일 · 주소 같은 정보는 자동으로 가립니다. 자동으로 가리는 것이라 글에 적은 이름 같은 정보가 일부 남을 수 있습니다)과 홈페이지에 공개한 사업 정보",
    `2. 이전 국가 · 시기 · 방법: ${ANTHROPIC.country} / 사업자가 접수된 문의를 열 때 / 암호화된 통신망으로 전송`,
    `3. 이전받는 자: ${ANTHROPIC.to} (${ANTHROPIC.contact})`,
    `4. 이용 목적 · 보유 기간: 문의 답변 초안 작성 / 만든 초안은 문의 기록과 함께 보관하고 문의가 지워지면 함께 지웁니다. ${withEunNeun(ANTHROPIC.to)} 오남용 방지 기록을 기본 정책에 따라 ${ANTHROPIC_ABUSE_LOG} 보관할 수 있으며, 법적 의무가 있으면 더 길어질 수 있습니다.`,
    `5. 거부 방법과 효과: ${refusal}`,
    `6. 건강처럼 민감한 내용이 든 문의는 자동으로 골라 보내지 않고 사업자가 직접 답합니다. 자동으로 고르는 것이라 놓칠 수 있으니, 민감한 내용을 적으실 때는 ${sensitiveChoice}`,
  ];
}

