import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Plug } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { CONNECTION_AUDIENCES, UNSET_LABEL } from "../../../../lib/agent/connection-settings";
import { readConnectionSettingsList } from "../../../../lib/agent/connection-settings-api";
import { EACH_TIME_LABEL } from "../../../../lib/connect/apps";
import { connectionPrefsStore } from "../../../../lib/agent/connection-settings-server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { EmptyState } from "../../BusinessEmptyState";
import { AppButton } from "../../../../components/app-button";
import { connectedConnectionIds } from "../../../../lib/connect/apps-server";
import { t } from "../../../../lib/i18n";
import styles from "../settings-detail.module.css";

export const metadata: Metadata = { title: "연결 권한 · 공유 | 오늘창업" };
export const dynamic = "force-dynamic";

/** 연결한 서비스가 하나도 없을 때 가운데 빈 화면 제목 — 단추가 연결 화면으로 간다(설명 줄 없음) */
const CONNECTION_SETTINGS_EMPTY = t("ko", "my.connections.none");

/*
 * 연결 권한 · 공유 목록 — 연결마다 한 줄(이름 첫 글자 원 · 이름 · 바꾼 권한 수 · 공유 단계 · ›). 로그인을 저장하지 않는 곳(홈택스 등)은 연결 상세와 같은 말 '사용할 때마다 인증'을 앞에 붙인다(연결된 것으로 읽히지 않게). 줄을 누르면 연결 상세. 운영자 + 스위치일 때만.
 * 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json · 규칙 시험 scripts/rule-sub-v2-rest-my.test.ts): 흰 바탕 · 계정 보호와 같은 테두리 줄 하나씩(파란 기운 원 40 · 이름 16 · 설명 13).
 *   예전 모양은 명세 23 C-11 대입(회색 바탕 · 흰 카드 row_group 안 줄).
 * 2026-12-20 마지막 다듬기: 연결한 서비스만 줄이 된다(연결하지 않은 아홉 곳의 권한 줄이 보였다). 하나도 없으면 가운데 빈 화면 하나 — 제목 + [앱 · 서비스 연결](/plan/my/apps).
 *   규칙 시험 scripts/rule-final-ui-pass.test.ts U3
 */
export default async function ConnectionSettingsListPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="연결 권한 · 공유" next="/plan/my/connection-settings" />; notFound(); }
  const result = await readConnectionSettingsList(gate.identity, { ...agentDeps, store: connectionPrefsStore(), connectedIds: () => connectedConnectionIds(gate.identity) });
  if (result.status === 404) notFound();
  return <SubScreen id="connection-settings" title="연결 권한 · 공유" tone="white">
    {"items" in result.body && result.body.items.length === 0 ? <EmptyState as="section" className={styles.emptyPlace} icon={Plug} heading="h2" title={CONNECTION_SETTINGS_EMPTY} actions={<AppButton variant="primary" href="/plan/my/apps">{t("ko", "my.connections.title")}</AppButton>} />
    : "items" in result.body ? <div className={styles.prot} data-connection-settings-list="">
      {result.body.items.map((item) => <Link key={item.id} href={`/plan/my/connection-settings/${item.id}`} className={styles.protRow} data-connection-row={item.id}>
        <span className={styles.protTile} aria-hidden="true">{item.name.slice(0, 1)}</span>
        <span className={styles.protText}><b className={styles.protName}>{item.name}</b><span className={styles.protSub}>{[item.eachTime && EACH_TIME_LABEL, item.changed ? `직접 설정 ${item.changed}개` : !item.eachTime && UNSET_LABEL, CONNECTION_AUDIENCES.find((entry) => entry.id === item.audience)!.label].filter(Boolean).join(" · ")}</span></span>
        <ChevronRight className={styles.protChev} aria-hidden="true" />
      </Link>)}
    </div>
    : <p className={styles.empty} role="alert">{result.body.error.message}</p>}
  </SubScreen>;
}
