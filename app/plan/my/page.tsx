import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { listConnections } from "../../../lib/agent/connections-service";
import { agentDeps, agentVaultStore } from "../../../lib/agent/remote/server";
import { autonomyStore } from "../../../lib/prefs/autonomy-server";
import { usageSummary } from "../../../lib/prefs/usage";
import { readTalkUsage } from "../../../lib/prefs/usage-server";
import { serverWorkPrefsStore, workNoticeOwner } from "../../../lib/prefs/work-notice-prefs-server";
import { talkPageGate } from "../../../lib/talk/server";
import My, { MY_TITLE } from "./My";

export const metadata: Metadata = { title: "내 설정 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 — 자율 채팅을 쓰는 방식: 오늘 사용량 · 어디까지 알아서 할지 · 연결한 서비스 · 알림 · 계정 · 도움 · 개인정보 · 보안 안내 · 본인 정보 지우기(준비 중).
 * 계정 · 결제 · 탈퇴 · 알림 번호는 기존 화면(/plan/me · /plan/settings/*)에 그대로 있고 여기서는 그리로 가는 줄만 둔다(lib/prefs/settings-menu.ts). 문은 자율 채팅과 같다(lib/talk/gate.ts).
 * 값은 서버에서 한 번에 읽어 넘긴다 — 사용량(lib/prefs/usage-server.ts) · 단계(lib/prefs/autonomy-server.ts) · 작업 알림 설정(lib/prefs/work-notice-prefs-server.ts) · 연결한 서비스(기존 lib/agent/connections-service.ts — 이름만 넘긴다).
 */
export default async function MyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_TITLE} next="/plan/my" />; notFound(); }
  const { identity } = gate;
  const [usage, level, connections, workAlerts] = await Promise.all([
    readTalkUsage(identity.userId, { operator: gate.operator }),
    autonomyStore().read(identity.ownerHash),
    // 금고를 읽지 못하면 목록을 지어내지 않는다(null → 이름 없이 '앱 · 서비스 연결' 줄만 보인다)
    listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).then((result) => ("items" in result.body ? result.body.items.filter((item) => item.connected).map((item) => ({ id: item.id, name: item.name })) : null)).catch(() => null),
    // 대신 하는 일 알림 — 작업 서버 가명이 없거나(꺼진 서버) 읽지 못하면 null(스위치를 잠그고 왜인지 보인다)
    workNoticeOwner(identity.userId).then(async (owner) => { if (!owner) return null; const prefs = await serverWorkPrefsStore().read(owner); return { enabled: prefs.enabled, progress: prefs.progress, hidden: prefs.hidden }; }).catch(() => null),
  ]);
  return <My usage={usageSummary(usage, new Date())} level={level} connections={connections} workAlerts={workAlerts} />;
}
