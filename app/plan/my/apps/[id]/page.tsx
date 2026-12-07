import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { APPS_TITLE, appHref } from "../../../../../lib/connect/apps";
import { readAppItems } from "../../../../../lib/connect/apps-server";
import { paramsOf, talkReturnOf } from "../../../../../lib/connect/talk-return";
import { connectionIdFor } from "../../../../../lib/talk/connect-need";
import { talkPageGate } from "../../../../../lib/talk/server";
import { AppDetail } from "./AppDetail";

export const metadata: Metadata = { title: "앱 · 서비스 연결 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 앱 · 서비스 연결 › 한 앱(연결 상세) — 03 사실: 서비스를 누르면 그 연결 관리 · [연결 끊기] → '○○ 연결을 끊을까요?' 한 번 더 → 지운다.
 * 우리 서비스 표에 없는 키는 404(목록 밖 주소로 화면을 지어내지 않는다).
 * 대화 카드에서 열었으면(?from=talk — lib/connect/talk-return.ts) 뒤로 · 닫기 · 연결 끝남이 그 대화로 간다. 카드가 보인 서비스 이름(asked)은
 *   우리 연결 표에서 이 서비스로 읽힐 때만 쓴다(남이 만든 링크로 아무 글이나 '할 수 있는 일' 줄에 넣지 못하게).
 */
export default async function AppDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const ret = talkReturnOf(paramsOf(await searchParams));
  const key = decodeURIComponent(id);
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={appHref(key)} />; notFound(); }
  const item = (await readAppItems(gate.identity)).items.find((candidate) => candidate.key === key);
  if (!item) notFound();
  const back = ret ? { ...ret, asked: ret.asked && connectionIdFor(ret.asked) === item.key ? ret.asked : null } : null;
  return <AppDetail item={item} back={back} />;
}
