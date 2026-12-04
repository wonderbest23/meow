import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { APPS_ADD_HREF, APPS_ADD_TITLE, APPS_HREF, addableApps } from "../../../../../lib/connect/apps";
import { readConnectedApps } from "../../../../../lib/connect/apps-server";
import { talkPageGate } from "../../../../../lib/talk/server";
import { SubScreen } from "../../SubScreen";
import { AppSearch } from "./AppSearch";
import { McpUrlCard } from "./McpUrlCard";
import styles from "../../my.module.css";

export const metadata: Metadata = { title: "연결 추가 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 연결된 앱 › 연결 추가 — 우리 서비스 표(lib/connect/apps.ts addableApps)를 검색한다. 목록에 없으면 대화 초안으로.
 * MCP 문이 열린 계정(운영자 · 스위치 · 연결 열쇠)에게는 목록 서버(앱에 허락받은 연결)가 맨 위에, 주소 넣기 스위치가 켜졌으면 '주소로 연결' 카드가 아래에 보인다.
 */
/** 허락 화면에서 돌아왔는데 연결하지 못했을 때(주소에는 코드만 — 글은 여기서 고른다) */
const CONNECT_ERRORS: Record<string, string> = {
  CONNECT_DENIED: "허락하지 않아 연결하지 않았어요.",
  CONNECT_STATE: "연결 시간이 지났어요. 다시 해 주세요.",
};

export default async function AppsAddPage({ searchParams }: { searchParams: Promise<{ connect_error?: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_ADD_TITLE} next={APPS_ADD_HREF} />; notFound(); }
  const [data, query] = await Promise.all([readConnectedApps(gate.identity), searchParams]);
  const failed = data.mcp && typeof query.connect_error === "string" ? CONNECT_ERRORS[query.connect_error] ?? "연결하지 못했어요. 잠시 후 다시 해 주세요." : null;
  return <SubScreen id="apps-add" title={APPS_ADD_TITLE} tone="gray" back={{ href: APPS_HREF, label: "연결된 앱으로 돌아가기" }}>
    {failed && <p className={styles.connectError} role="alert" data-my-connect-error="">{failed}</p>}
    <AppSearch list={addableApps({ browser: data.browser ?? [], canConnect: data.canConnect, allowed: data.allowedCatalog })} />
    {data.mcp?.custom && <McpUrlCard />}
  </SubScreen>;
}
