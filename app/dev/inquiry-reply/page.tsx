import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { REPLY_FIXTURE_TITLE } from "../../../lib/cs-reply/fixture";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import InquiryReplyFixture from "./InquiryReplyFixture";

export const metadata: Metadata = { title: REPLY_FIXTURE_TITLE, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 손님 문의 AI 답 초안 확인 화면 — 합성 미리보기 전용(운영에서는 404). 손님 문의 상세(app/plan/inquiries)와 같은 격자 안에 초안 칸을 상태마다 하나씩,
 * 공개 홈페이지 문의 양식 안의 안내 칸(두 근거)을 놓는다. PR 검사 scripts/ui-rules.d/inquiry-reply.mjs 가 375 · 320px 에서 잰다. 값은 모두 가짜다(lib/cs-reply/fixture.ts).
 */
export default function InquiryReplyPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  return <InquiryReplyFixture />;
}
