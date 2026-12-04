import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { agentConnectionsHref } from "../../../../lib/agent/links";
import { autonomyStore } from "../../../../lib/prefs/autonomy-server";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { talkPageGate } from "../../../../lib/talk/server";
import { AutonomySlider } from "../AutonomySlider";
import { MenuIcon } from "../MenuIcon";
import { SubScreen } from "../SubScreen";
import styles from "../my.module.css";

export const metadata: Metadata = { title: "어디까지 알아서 할까요 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 어디까지 알아서 할까요 — 참고 앱 '권한 설정' 화면 실측(2-7-2): 회색 바탕 · 3칸 슬라이더 카드 · 아래 안내 + '말로 조정' 링크 · 연결 줄 카드.
 * 단계는 같은 저장(표 account_prefs 먼저 · 없으면 쿠키 — lib/prefs/autonomy-server.ts)에서 읽고, 슬라이더가 같은 길(PUT /api/prefs/autonomy)로 저장한다.
 * 문은 자율 채팅과 같다(lib/talk/gate.ts).
 */
export default async function AutonomyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.autonomy.title} next={MY_SUB_SCREENS.autonomy.href} />; notFound(); }
  const { identity } = gate;
  const level = await autonomyStore().read(identity.ownerHash);
  return <SubScreen id="autonomy" title={MY_SUB_SCREENS.autonomy.title} tone="gray">
    <AutonomySlider initial={level} />
    <div className={`${styles.card} ${styles.levelConn}`}>
      <Link className={styles.row} href={agentConnectionsHref()} data-my-autonomy-connections="">
        <MenuIcon name="plug" className={styles.rowIcon} />
        <span className={styles.rowLabel}>앱 · 서비스 연결</span>
        <ChevronRight className={styles.chev} size={20} aria-hidden="true" />
      </Link>
    </div>
  </SubScreen>;
}
