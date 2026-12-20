import type { LandingLeadRecord } from "../landing/domain";
import type { ReplyState } from "./server";

/*
 * 손님 문의 AI 답 초안 확인 화면(/dev/inquiry-reply — 합성 미리보기 전용)의 장면. 값은 모두 가짜다.
 * 화면 규칙 scripts/ui-rules.d/inquiry-reply.mjs 가 375 · 320px 에서 넘침 · 잘림 · 문자 링크 본문을 잰다.
 */
export const REPLY_FIXTURE_TITLE = "문의 답 초안 확인 | 오늘창업";
export const REPLY_FIXTURE_BUSINESS = "달빛 베이커리";
/** 손님 양식 장면의 개인정보 동의 줄 — 실제 문의 양식(components/public-landing-client.tsx)과 같은 말 */
export const REPLY_FIXTURE_PRIVACY = { allLabel: "전체 동의", label: "개인정보 수집·이용 동의" } as const;

const lead = (id: string, over: Partial<LandingLeadRecord> = {}): LandingLeadRecord => ({
  id, siteId: "fixture-site", createdAt: "2026-12-20T03:00:00.000Z", name: "박민수", email: "minsu@example.com", phone: "010-1234-5678",
  message: "다음 주 토요일에 생일 케이크 하나 주문하고 싶어요. 2호 크기로 가능할까요? 가격도 알려 주세요.",
  privacyAgreed: true, marketingAgreed: false, source: "public_landing", handledAt: null, ...over,
});

const DRAFT = "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다.\n주문 케이크는 3일 전까지 예약해 주시면 원하시는 날짜에 맞춰 준비해 드려요. 2호 크기 가격은 확인해서 바로 안내해 드릴게요. 받으실 시간도 함께 알려 주세요.";

export const REPLY_SCENES: ReadonlyArray<{ id: string; lead: LandingLeadRecord; state: ReplyState }> = [
  { id: "ready-sms", lead: lead("fixture-1"), state: { kind: "ready", draft: DRAFT, need: "owner", reasons: ["booking", "price", "not_in_facts", "numbers"], unknown: ["2호 케이크 가격", "받으실 시간", "초 · 메시지 판 필요 여부와 아주 긴 확인 줄이 와도 줄바꿈"], regenLeft: 3, retryFailed: false, sentVia: null } },
  { id: "ready-mail", lead: lead("fixture-2", { phone: "" }), state: { kind: "ready", draft: DRAFT, need: "none", reasons: [], unknown: [], regenLeft: 0, retryFailed: false, sentVia: null } },
  { id: "off", lead: lead("fixture-3"), state: { kind: "off" } },
  { id: "failed", lead: lead("fixture-4"), state: { kind: "failed", regenLeft: 2 } },
  { id: "refused", lead: lead("fixture-5"), state: { kind: "refused" } },
  { id: "sensitive", lead: lead("fixture-6"), state: { kind: "skipped", why: "sensitive" } },
  { id: "writing", lead: lead("fixture-7"), state: { kind: "drafting" } },
];
