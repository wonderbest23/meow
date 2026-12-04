import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import TalkCardsFixture from "./TalkCardsFixture";

export const metadata: Metadata = { title: "대화 카드 확인 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 대화 카드 확인 화면 — 합성 미리보기 전용(운영에서는 404). PR 검사 scripts/ui-rules.mjs ⑪ 이 375px(손님이 보는 휴대폰 폭)에서 실제 계산된 값(getComputedStyle)을 참고 앱 실측과 견준다.
 * 자율 채팅과 같은 화면 틀(TalkFrame — 그 틀의 버튼 규칙이 카드 색을 덮지 않는지까지 본다) 안에 승인 · 선택지 · 서버 브라우저 카드를 상태마다 하나씩 놓는다. 값은 모두 가짜다.
 */
export default function TalkCardsPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  return <TalkCardsFixture />;
}
