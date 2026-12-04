import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { listConnections } from "../../../lib/agent/connections-service";
import { agentDeps, agentVaultStore } from "../../../lib/agent/remote/server";
import { autonomyStore } from "../../../lib/prefs/autonomy-server";
import { usageSummary } from "../../../lib/prefs/usage";
import { readTalkUsage } from "../../../lib/prefs/usage-server";
import { talkPageGate } from "../../../lib/talk/server";
import My, { MY_TITLE } from "./My";

export const metadata: Metadata = { title: "내 설정 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 — 자율 채팅을 쓰는 방식: 오늘 사용량 · 어디까지 알아서 할지 · 연결 요약 · 개인정보 · 보안 안내 · 본인 정보 지우기(자리).
 * 계정 · 결제 내역은 기존 마이페이지(/plan/me)에 그대로 있다. 문은 자율 채팅과 같다(lib/talk/gate.ts).
 * 값은 서버에서 한 번에 읽어 넘긴다 — 사용량(lib/prefs/usage-server.ts) · 단계(lib/prefs/autonomy-server.ts) · 연결 수(기존 lib/agent/connections-service.ts).
 */
export default async function MyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_TITLE} next="/plan/my" />; notFound(); }
  const { identity } = gate;
  const [usage, level, connections] = await Promise.all([
    readTalkUsage(identity.userId),
    autonomyStore().read(identity.ownerHash),
    // 금고를 읽지 못하면 수를 지어내지 않는다(null → 수 없이 줄만 보인다)
    listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).then((result) => ("items" in result.body ? result.body.items.filter((item) => item.connected).length : null)).catch(() => null),
  ]);
  return <My usage={usageSummary(usage, new Date())} level={level} connected={connections} />;
}
