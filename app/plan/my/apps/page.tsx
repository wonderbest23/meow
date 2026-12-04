import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { APPS_HREF, APPS_TITLE } from "../../../../lib/connect/apps";
import { readAppItems } from "../../../../lib/connect/apps-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { AppsScreen } from "./AppsScreen";

export const metadata: Metadata = { title: "앱 · 서비스 연결 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 나 탭 › 앱 · 서비스 연결 — 참고 앱 '앱 및 서비스 연결하기' 한 화면(lib/connect/apps.ts 머리 주석). 문은 내 설정과 같다(lib/talk/gate.ts).
 * 연결 · 끊기는 이 화면과 연결 상세에서만 한다 — AI 는 바꾸지 못한다. 규칙 시험: scripts/connect-apps.test.ts · 화면 규칙 ⑯
 */
export default async function AppsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={APPS_HREF} />; notFound(); }
  const [{ items }, params] = await Promise.all([readAppItems(gate.identity), searchParams]);
  return <AppsScreen items={items} focusSearch={params.search === "1"} />;
}
