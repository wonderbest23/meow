import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { APPS_TITLE } from "../../../../lib/connect/apps";
import { readAppItems } from "../../../../lib/connect/apps-server";
import { agentIdentity } from "../../../../lib/agent/remote/server";
import { integrationsConnectEnabled } from "../../../../lib/integrations/config";
import { integrationDeps } from "../../../../lib/integrations/server";
import { listIntegrations, type IntegrationView } from "../../../../lib/integrations/service";
import { talkPageGate } from "../../../../lib/talk/server";
import { appsBackOf, appsRedirectHref, vaultTransferId } from "../../../../lib/connect/apps-entry";
import { AppsScreen } from "./AppsScreen";

export const metadata: Metadata = { title: "앱 · 서비스 연결 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 나 탭 › 앱 · 서비스 연결 — 참고 앱 '앱 및 서비스 연결하기' 한 화면(lib/connect/apps.ts 머리 주석). 문은 내 설정과 같다(lib/talk/gate.ts).
 * 연결 · 끊기는 이 화면과 연결 상세에서만 한다 — AI 는 바꾸지 못한다. 규칙 시험: scripts/connect-apps.test.ts · 화면 규칙 ⑯
 * 앱 · 서비스 연결 화면은 이것 하나 — 옛 실행판 연결 목록 주소는 값을 그대로 들고 여기로 온다(← · 금고 옮기기 알림 번호는 주소에서 읽는다 — scripts/rule-apps-one-screen.test.ts)
 */
export default async function AppsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={appsRedirectHref(await searchParams)} />; notFound(); }
  const [{ items }, params, integrations] = await Promise.all([readAppItems(gate.identity), searchParams, readIntegrations()]);
  const open = typeof params.integration === "string" ? params.integration : null;
  return <AppsScreen items={items} focusSearch={params.search === "1"} integrations={integrations} openIntegration={open} back={appsBackOf(params)} transferId={vaultTransferId(params)} />;
}

/** 문자 · 알림톡 · 전자서명 열쇠 연결(lib/integrations) — 스위치가 꺼졌거나 연결 열쇠가 없으면 묶음을 그리지 않는다 */
async function readIntegrations(): Promise<{ items: IntegrationView[]; send: boolean; signLink: boolean } | null> {
  if (!integrationsConnectEnabled(process.env)) return null;
  const listed = await listIntegrations(await agentIdentity(), integrationDeps).catch(() => null);
  return listed && "items" in listed.body ? listed.body : null;
}
