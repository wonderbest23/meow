import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { APPS_ADD_HREF, APPS_ADD_TITLE, APPS_HREF, addableApps } from "../../../../../lib/connect/apps";
import { readConnectedApps } from "../../../../../lib/connect/apps-server";
import { talkPageGate } from "../../../../../lib/talk/server";
import { SubScreen } from "../../SubScreen";
import { AppSearch } from "./AppSearch";

export const metadata: Metadata = { title: "연결 추가 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 연결된 앱 › 연결 추가 — 우리 서비스 표(lib/connect/apps.ts addableApps)를 검색한다. 목록에 없으면 대화 초안으로 */
export default async function AppsAddPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_ADD_TITLE} next={APPS_ADD_HREF} />; notFound(); }
  const data = await readConnectedApps(gate.identity);
  return <SubScreen id="apps-add" title={APPS_ADD_TITLE} tone="gray" back={{ href: APPS_HREF, label: "연결된 앱으로 돌아가기" }}>
    <AppSearch list={addableApps({ browser: data.browser ?? [], canConnect: data.canConnect, allowed: data.allowedCatalog })} />
  </SubScreen>;
}
