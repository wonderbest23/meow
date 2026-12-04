import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { APPS_HREF, APPS_TITLE, IDENTITY_KEY, addableApps, appHref, findAddable, myApps } from "../../../../../lib/connect/apps";
import { readConnectedApps } from "../../../../../lib/connect/apps-server";
import { MCP_KEY_PREFIX, findMcpEntry } from "../../../../../lib/connect/mcp-catalog";
import { talkPageGate } from "../../../../../lib/talk/server";
import { SubScreen } from "../../SubScreen";
import { AppDetail, type DetailApp } from "./AppDetail";

export const metadata: Metadata = { title: "연결된 앱 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 연결된 앱 › 한 앱 — 연결한 것이면 연결 방식 · 할 수 있는 일 · 사용 기록 · [연결 끊기], 아니면 상태 + (지금 시작할 수 있으면) [연결하기].
 * 우리 표에 없는 키 · 맡기지 않은 본인확인 정보는 404(목록 밖 주소로 화면을 지어내지 않는다). MCP 키(mcp-…)는 문이 열린 계정(운영자 · 스위치 · 연결 열쇠)에게만 있다.
 */
export default async function AppDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = decodeURIComponent(id);
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={appHref(key)} />; notFound(); }
  const data = await readConnectedApps(gate.identity);
  const mine = myApps(data).find((app) => app.key === key);
  const item = findAddable(addableApps({ browser: data.browser ?? [], canConnect: data.canConnect, allowed: data.allowedCatalog }), key);
  // 앱에 허락받은 연결(MCP) — 문이 열린 계정에게만 data.mcp 가 있다. 내 연결이면 연결 번호 · 보이는 도구, 목록 서버면 목록 번호
  const linked = data.mcp?.connections.find((view) => view.key === key) ?? null;
  const mcp = data.mcp && (linked || item?.group === "allowed")
    ? { connectionId: linked?.id ?? null, catalogId: linked ? null : findMcpEntry(key.slice(MCP_KEY_PREFIX.length))?.id ?? null, tools: linked?.tools ?? [], status: linked?.status ?? null }
    : undefined;
  let app: DetailApp | null = null;
  if (key === IDENTITY_KEY) app = mine ? { key, group: "vault", name: mine.name, summary: mine.line, state: "connected", reason: null, connectedAt: null, lastUsedAt: null } : null;
  else if (linked && mine) app = { key, group: "allowed", name: mine.name, summary: findMcpEntry(linked.provider)?.summary ?? "주소로 연결한 MCP 서버예요.", state: "connected", reason: null, connectedAt: mine.connectedAt, lastUsedAt: mine.lastUsedAt, mcp };
  else if (item) app = { key, group: item.group, name: item.name, summary: item.summary, state: item.state, reason: item.reason, connectedAt: mine?.connectedAt ?? null, lastUsedAt: mine?.lastUsedAt ?? null, mcp };
  if (!app) notFound();
  return <SubScreen id="app" title={app.name} tone="gray" back={{ href: APPS_HREF, label: "연결된 앱으로 돌아가기" }}>
    <AppDetail app={app} />
  </SubScreen>;
}
