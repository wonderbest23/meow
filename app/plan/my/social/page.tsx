import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { socialScreen } from "../../../../lib/social/actions";
import { socialEnabled } from "../../../../lib/social/config";
import { socialContext } from "../../../../lib/social/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { SocialPanel } from "./SocialPanel";

export const metadata: Metadata = { title: "친구 · 프로필 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 친구 · 프로필 — 23 문서 C-11 '사람 프로필' · '사람끼리' · '가입' 자리. 운영자만 + SOCIAL_ENABLED(기본 꺼짐) */
export default async function SocialPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="친구 · 프로필" next="/plan/my/social" />; notFound(); }
  if (!gate.operator || !socialEnabled()) notFound();
  return <SubScreen id="social" title="친구 · 프로필" tone="gray"><SocialPanel initial={await socialScreen(await socialContext(gate.identity))} /></SubScreen>;
}
