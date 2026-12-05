import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { appPrefsScreen } from "../../../../lib/app-prefs/actions";
import { appPrefsEnabled } from "../../../../lib/app-prefs/config";
import { appPrefsContext } from "../../../../lib/app-prefs/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { AppPrefsPanel } from "./AppPrefsPanel";

export const metadata: Metadata = { title: "앱 설정 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 앱 설정(언어 · 탭 순서 · 안내 · 대화방 · 문제 신고) — 23 문서 C-11 설정 계열 틀(회색 바탕 · 흰 묶음 r20 · 줄). 운영자만 + APP_PREFS_ENABLED(기본 꺼짐) */
export default async function AppPrefsPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="앱 설정" next="/plan/my/app-prefs" />; notFound(); }
  if (!gate.operator || !appPrefsEnabled()) notFound();
  const ctx = appPrefsContext(gate.identity);
  return <SubScreen id="app-prefs" title="앱 설정" tone="gray"><AppPrefsPanel initial={appPrefsScreen(await ctx.store.read(ctx.owner))} /></SubScreen>;
}
