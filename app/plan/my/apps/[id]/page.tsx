import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { APPS_TITLE, appHref } from "../../../../../lib/connect/apps";
import { readAppItems } from "../../../../../lib/connect/apps-server";
import { talkPageGate } from "../../../../../lib/talk/server";
import { AppDetail } from "./AppDetail";

export const metadata: Metadata = { title: "앱 · 서비스 연결 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 앱 · 서비스 연결 › 한 앱(연결 상세) — 03 사실: 서비스를 누르면 그 연결 관리 · [연결 끊기] → '○○ 연결을 끊을까요?' 한 번 더 → 지운다.
 * 우리 서비스 표에 없는 키는 404(목록 밖 주소로 화면을 지어내지 않는다).
 */
export default async function AppDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = decodeURIComponent(id);
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={appHref(key)} />; notFound(); }
  const item = (await readAppItems(gate.identity)).items.find((candidate) => candidate.key === key);
  if (!item) notFound();
  return <AppDetail item={item} />;
}
