import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { readConnectionSettings } from "../../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../../lib/agent/connection-settings-server";
import { agentDeps } from "../../../../../lib/agent/remote/server";
import { talkPageGate } from "../../../../../lib/talk/server";
import { ConnectionSettingsDetail } from "../../ConnectionSettingsDetail";
import { SubScreen } from "../../SubScreen";
import styles from "../../settings-detail.module.css";

export const metadata: Metadata = { title: "연결 권한 · 공유 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 연결 상세(권한 · 공유 · 2차 시안 2026-12-17 남은 화면 맞추기 — 흰 바탕) — 운영자 + AGENT_CONNECTION_SETTINGS_ENABLED 일 때만(아니면 없는 화면). 값은 서버에서 한 번 읽어 넘긴다 */
export default async function ConnectionSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="연결 권한 · 공유" next={`/plan/my/connection-settings/${encodeURIComponent(id)}`} />; notFound(); }
  const result = await readConnectionSettings(gate.identity, id, { ...agentDeps, store: connectionPrefsStore() });
  if (result.status === 404) notFound();
  return <SubScreen id="connection-settings" title="연결 권한 · 공유" tone="white" back={{ href: "/plan/my/connection-settings", label: "연결 목록으로 돌아가기" }}>
    {"connection" in result.body ? <ConnectionSettingsDetail initial={result.body} /> : <p className={styles.empty} role="alert">{result.body.error.message}</p>}
  </SubScreen>;
}
