import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { CHANNEL_HREF, CHANNEL_STEPS, postHref } from "../../../../../lib/channel/posts";
import { talkPageGate } from "../../../../../lib/talk/server";
import { SubScreen } from "../../SubScreen";
import { Channel } from "../Channel";

export const metadata: Metadata = { title: CHANNEL_STEPS.photo.title };
export const dynamic = "force-dynamic";

/* 내 채널 › 사진 고치기 — 글 하나의 사진(제목 글자 · 자르기 · 필터 · 조정). ← 는 내 채널 목록으로 */
export default async function ChannelPhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id).slice(0, 64);
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={CHANNEL_STEPS.photo.title} next={postHref(id)} />; notFound(); }
  return <SubScreen id="channel-photo" title={CHANNEL_STEPS.photo.title} tone="white" back={{ href: CHANNEL_HREF, label: CHANNEL_STEPS.photo.back }}><Channel postId={id} step="photo" /></SubScreen>;
}
