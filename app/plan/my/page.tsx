import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { listConnections } from "../../../lib/agent/connections-service";
import { agentDeps, agentVaultStore } from "../../../lib/agent/remote/server";
import { t } from "../../../lib/i18n";
import { requestLocale } from "../../../lib/i18n/server";
import { usageSummaryIn } from "../../../lib/i18n/settings";
import { readTalkUsage } from "../../../lib/prefs/usage-server";
import { accountLimits } from "../../../lib/account-limits";
import { talkPageGate } from "../../../lib/talk/server";
import { planOwnerKey } from "../../../lib/plan-builder/account-linking";
import My from "./My";
import { MY_TITLE } from "./MyHead";
import type { MenuRow } from "../../../lib/prefs/settings-menu";
import { connectionSettingsEnabled } from "../../../lib/agent/connection-settings";
import { vaultActivityDoor } from "../../../lib/agent/vault-log-api";
import { agentVaultLogStore } from "../../../lib/agent/vault-log-server";
import { accountProtectionEnabled } from "../../../lib/account-protection";
import { LocaleCookieClear, LocalePicker } from "./LocalePicker";

export const metadata: Metadata = { title: "내 설정 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 — 참고 앱 실측 순서(lib/prefs/settings-menu.ts 의 MY_LAYOUT): 사용량 카드 → 연결 카드 → 개인정보 · 보안 → 앱 사용 → 고객 지원 → 계정 카드.
 * '어디까지 알아서 할까요'(/plan/my/autonomy) · 알림(/plan/my/alerts) · 개인정보 안내(/plan/my/privacy)는 줄을 누르면 가는 하위 화면이다.
 * 계정 · 결제 · 탈퇴 · 알림 번호는 기존 화면(/plan/me · /plan/settings/*)에 그대로 있고 여기서는 그리로 가는 줄만 둔다. 문은 자율 채팅과 같다(lib/talk/gate.ts).
 * 값은 서버에서 한 번에 읽어 넘긴다 — 사용량(lib/prefs/usage-server.ts) · 이 계정의 하루 한도(lib/account-limits.ts — 막는 곳과 같은 표, 운영자인지 함께) · 연결한 서비스(기존 lib/agent/connections-service.ts — 이름만 넘긴다) · 계정 이메일(계정 카드).
 * account: 이 화면의 주인(서버가 지금 확인한 계정 — 대화 화면이 받는 값과 같다). '지우기' 줄이 함께 실어 보내, 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면이 지금 계정의 기록을 지우지 않게 한다(lib/talk/owner-refusal.ts)
 */
export default async function MyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_TITLE} next="/plan/my" />; notFound(); }
  const { identity } = gate;
  const [usage, connections] = await Promise.all([
    readTalkUsage(identity.userId, { operator: gate.operator }),
    // 금고를 읽지 못하면 목록을 지어내지 않는다(null → 이름 없이 '앱 · 서비스 연결' 카드만 보인다)
    listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).then((result) => ("items" in result.body ? result.body.items.filter((item) => item.connected).map((item) => ({ id: item.id, name: item.name })) : null)).catch(() => null),
  ]);
  // 새 스위치일 때만 생기는 줄(참고 앱 개인정보 · 보안 묶음의 권한 · 계정 보호 자리)
  // 권한 · 금고 기록 줄은 모두에게 열기(gate.sees)로 열리고, 계정 보호(2단계 인증) 줄은 진짜 운영자만(강제가 운영자에게만 걸린다 — lib/account-auth.ts)
  const operatorRows: MenuRow[] = [
    ...(gate.sees && connectionSettingsEnabled() ? [{ id: "connection-settings", label: t("ko", "my.row.connection-settings"), icon: "plug" as const, href: "/plan/my/connection-settings" }] : []),
    ...(vaultActivityDoor(gate.sees, agentVaultLogStore() !== null) ? [{ id: "vault-activity", label: t("ko", "my.row.vault-activity"), icon: "doc" as const, href: "/plan/my/activity" }] : []),
    ...(gate.operator && accountProtectionEnabled() ? [{ id: "protection", label: t("ko", "my.row.protection"), icon: "shield" as const, href: "/plan/my/protection" }] : []),
  ];
  // 화면 언어 — 운영자 + I18N_ENABLED=1 일 때만 고른 언어 → 브라우저 언어 → 한국어(lib/i18n/server.ts). 꺼져 있으면 한국어 · 언어 줄 없음 · 남은 고른 언어는 지운다
  const { locale, enabled, setting } = await requestLocale({ operator: gate.sees });
  return <>
    <My account={planOwnerKey(identity.ownerHash)} usage={usageSummaryIn(locale, usage, new Date())} limits={accountLimits(gate.operator)} operator={gate.operator} connections={connections} email={identity.email} operatorRows={operatorRows} locale={locale} localeRow={enabled ? <LocalePicker locale={locale} setting={setting} /> : undefined} servedAt={Date.now()} />
    {!enabled && setting !== null && <LocaleCookieClear />}
  </>;
}
