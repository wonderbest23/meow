import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { characterScreen } from "../../../../lib/character/actions";
import { characterEnabled } from "../../../../lib/character/config";
import { characterContext } from "../../../../lib/character/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { CharacterPanel } from "./CharacterPanel";

export const metadata: Metadata = { title: "AI 캐릭터 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › AI 캐릭터 — 23 문서 C-11 '캐릭터 화면'(안드로이드 = 3D 없이 그림 + 이름 칸 + 색 견본) 자리. 운영자만 + CHARACTER_ENABLED(기본 꺼짐) */
export default async function CharacterPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="AI 캐릭터" next="/plan/my/character" />; notFound(); }
  if (!gate.operator || !characterEnabled()) notFound();
  const ctx = characterContext(gate.identity);
  return <SubScreen id="character" title="AI 캐릭터" tone="gray"><CharacterPanel initial={characterScreen(await ctx.store.read(ctx.owner))} /></SubScreen>;
}
