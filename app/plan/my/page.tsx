import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { listConnections } from "../../../lib/agent/connections-service";
import { agentDeps, agentVaultStore } from "../../../lib/agent/remote/server";
import { usageSummary } from "../../../lib/prefs/usage";
import { readTalkUsage } from "../../../lib/prefs/usage-server";
import { talkPageGate } from "../../../lib/talk/server";
import My, { MY_TITLE } from "./My";
import { creditConfig } from "../../../lib/credits/config";
import { creditHeads } from "../../../lib/credits/heads";
import { talkCreditMeter } from "../../../lib/credits/server";
import { creditCardView } from "../../../lib/credits/view";

export const metadata: Metadata = { title: "내 설정 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 — 참고 앱 실측 순서(lib/prefs/settings-menu.ts 의 MY_LAYOUT): 사용량 카드 → 연결 카드 → 개인정보 · 보안 → 앱 사용 → 고객 지원 → 계정 카드.
 * '어디까지 알아서 할까요'(/plan/my/autonomy) · 알림(/plan/my/alerts) · 개인정보 안내(/plan/my/privacy)는 줄을 누르면 가는 하위 화면이다.
 * 계정 · 결제 · 탈퇴 · 알림 번호는 기존 화면(/plan/me · /plan/settings/*)에 그대로 있고 여기서는 그리로 가는 줄만 둔다. 문은 자율 채팅과 같다(lib/talk/gate.ts).
 * 값은 서버에서 한 번에 읽어 넘긴다 — 사용량(lib/prefs/usage-server.ts) · 연결한 서비스(기존 lib/agent/connections-service.ts — 이름만 넘긴다) · 계정 이메일(계정 카드).
 */
export default async function MyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_TITLE} next="/plan/my" />; notFound(); }
  const { identity } = gate;
  const readCreditCard = async (operator: boolean) => {
    const meter = talkCreditMeter(operator), config = creditConfig();
    const loaded = meter && config ? await meter.state(identity.userId) : null;
    return loaded && config ? creditCardView(creditHeads(loaded.state, loaded.settings, config, new Date())) : null;
  };
  const [usage, connections] = await Promise.all([
    readTalkUsage(identity.userId, { operator: gate.operator }),
    // 금고를 읽지 못하면 목록을 지어내지 않는다(null → 이름 없이 '앱 · 서비스 연결' 카드만 보인다)
    listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).then((result) => ("items" in result.body ? result.body.items.filter((item) => item.connected).map((item) => ({ id: item.id, name: item.name })) : null)).catch(() => null),
  ]);
  // 대화 크레딧(TALK_CREDITS_ENABLED · 숫자 설정 · 운영자) — 켜져 있고 장부를 읽으면 카드가 크레딧 % + 쿠폰 줄(lib/credits/view.ts), 아니면 지금 카드 그대로
  const credits = await readCreditCard(gate.operator).catch(() => null);
  return <My usage={usageSummary(usage, new Date())} credits={credits} connections={connections} email={identity.email} />;
}
