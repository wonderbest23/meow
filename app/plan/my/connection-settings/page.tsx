import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { CONNECTION_AUDIENCES } from "../../../../lib/agent/connection-settings";
import { readConnectionSettingsList } from "../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../lib/agent/connection-settings-server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import styles from "../settings-detail.module.css";

export const metadata: Metadata = { title: "연결 권한 · 공유 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 연결 권한 · 공유 목록 — 연결마다 한 줄(아이콘 타일 40 r10 · 이름 16 medium · 바꾼 권한 수 · 공유 단계 14 · ›). 줄을 누르면 연결 상세.
 * 대입: 명세 23 C-11 '연결된 앱 화면 가운데'(row_group 안 줄). 운영자 + 스위치일 때만.
 */
export default async function ConnectionSettingsListPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="연결 권한 · 공유" next="/plan/my/connection-settings" />; notFound(); }
  const result = await readConnectionSettingsList(gate.identity, { ...agentDeps, store: connectionPrefsStore() });
  if (result.status === 404) notFound();
  return <SubScreen id="connection-settings" title="연결 권한 · 공유" tone="gray">
    {"items" in result.body ? <>
      <div className={`${styles.card} ${styles.rows}`} data-connection-settings-list="">
        {result.body.items.map((item) => <Link key={item.id} href={`/plan/my/connection-settings/${item.id}`} className={styles.row} data-connection-row={item.id}>
          <span className={styles.tile} aria-hidden="true">{item.name.slice(0, 1)}</span>
          <span className={styles.two}><b>{item.name}</b><span>{item.changed ? `직접 정한 묶음 ${item.changed}개` : "모두 먼저 묻기"} · {CONNECTION_AUDIENCES.find((entry) => entry.id === item.audience)!.label}</span></span>
          <ChevronRight className={styles.chev} aria-hidden="true" />
        </Link>)}
      </div>
      <p className={styles.note}>연결마다 읽기 · 쓰기와 지우기를 바로 할지 · 먼저 물을지 · 하지 않을지 정해요. 오늘창업 AI 는 이 설정을 바꿀 수 없어요.</p>
    </> : <p className={styles.empty} role="alert">{result.body.error.message}</p>}
  </SubScreen>;
}
