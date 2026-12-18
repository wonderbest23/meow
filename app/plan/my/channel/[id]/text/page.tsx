import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../../components/talk-side-screen";
import { CHANNEL_STEPS, postHref } from "../../../../../../lib/channel/posts";
import { talkPageGate } from "../../../../../../lib/talk/server";
import { SubScreen } from "../../../SubScreen";
import { Channel } from "../../Channel";

export const metadata: Metadata = { title: CHANNEL_STEPS.text.title };
export const dynamic = "force-dynamic";

/* 내 채널 › 글과 올릴 날 — 본문 · 해시태그 · 올릴 날, 그리고 사진 저장 · 글 복사. ← 는 사진 고치기로 */
export default async function ChannelTextPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id).slice(0, 64);
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={CHANNEL_STEPS.text.title} next={postHref(id, "text")} />; notFound(); }
  return <SubScreen id="channel-text" title={CHANNEL_STEPS.text.title} tone="white" back={{ href: postHref(id), label: CHANNEL_STEPS.text.back }}><Channel postId={id} step="text" /></SubScreen>;
}
