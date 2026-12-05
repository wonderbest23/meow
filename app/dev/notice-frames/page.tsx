import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import NoticeFramesFixture from "./NoticeFramesFixture";

export const metadata: Metadata = { title: "알림 틀 확인 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 알림 틀 확인 화면 — 합성 미리보기 전용(운영에서는 404). 알림 자료 표(lib/notice/table.ts)의 모든 줄 + 표에 없는 열쇠를
 * 대화 틀(TalkFrame) 안에서 세 틀로 그린다. PR 검사 scripts/ui-rules-notice-frames.mjs 가 375 · 412px 에서 넘침을 잰다. 칸 값은 모두 가짜다.
 */
export default function NoticeFramesPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  return <NoticeFramesFixture />;
}
