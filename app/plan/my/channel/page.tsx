import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { CHANNEL_HREF, CHANNEL_TITLE } from "../../../../lib/channel/posts";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { Channel } from "./Channel";

export const metadata: Metadata = { title: CHANNEL_TITLE };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 내 채널 — 가게 인스타그램 글 만들기: 올릴 글 목록 → 사진 고치기(제목 글자 먼저 · 자르기 · 필터 · 조정) → 글과 올릴 날.
 * 걸음마다 주소가 있다(./[id] · ./[id]/text) — 휴대폰 뒤로 가기와 ← 단추가 한 걸음씩 돌아간다.
 * 저장은 이 기기에만(lib/channel/posts.ts). 인스타그램에 대신 올리는 연결은 아직 없어 사진 저장 · 글 복사까지 한다. 규칙 시험: scripts/rule-my-channel.test.ts
 */
export default async function ChannelPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={CHANNEL_TITLE} next={CHANNEL_HREF} />; notFound(); }
  return <SubScreen id="channel" title={CHANNEL_TITLE} tone="white"><Channel postId="" step="list" /></SubScreen>;
}
