import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { APPS_HREF } from "../../../../lib/connect/apps";
import { autonomyStore } from "../../../../lib/prefs/autonomy-server";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { talkPageGate } from "../../../../lib/talk/server";
import { AutonomySlider } from "../AutonomySlider";
import { MenuIcon } from "../MenuIcon";
import { SubScreen } from "../SubScreen";
import styles from "../my.module.css";

export const metadata: Metadata = { title: "얼마나 맡기실래요 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 얼마나 맡기실래요(옛 이름 어디까지 알아서 할까요) — 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json · 규칙 시험 scripts/rule-sub-v2-rest-my.test.ts):
 *   흰 바탕 · 3칸 슬라이더 대표 카드(테두리) · 아래 안내 + 파란 '대화에서 말하기' 링크 · 선으로 나눈 연결 줄(파란 선 아이콘 · ›). 예전 모양은 참고 앱 '권한 설정' 실측(2-7-2: 회색 바탕 · 흰 카드). 얼개 · 막대는 그대로.
 * 단계는 같은 저장(표 account_prefs 먼저 · 없으면 쿠키 — lib/prefs/autonomy-server.ts)에서 읽고, 슬라이더가 같은 길(PUT /api/prefs/autonomy)로 저장한다.
 * 문은 자율 채팅과 같다(lib/talk/gate.ts).
 */
export default async function AutonomyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.autonomy.title} next={MY_SUB_SCREENS.autonomy.href} />; notFound(); }
  const { identity } = gate;
  const level = await autonomyStore().read(identity.ownerHash);
  return <SubScreen id="autonomy" title={MY_SUB_SCREENS.autonomy.title} tone="white">
    <AutonomySlider initial={level} />
    <div className={`${styles.v2} ${styles.v2Group}`}>
      <div className={styles.v2List}>
        <Link className={styles.v2Row} href={APPS_HREF} data-my-autonomy-connections="">
          <MenuIcon name="plug" className={styles.v2Icon} />
          <span className={styles.v2Text}><span className={styles.v2Title}>앱 · 서비스 연결</span></span>
          <ChevronRight className={styles.v2Chev} aria-hidden="true" />
        </Link>
      </div>
    </div>
  </SubScreen>;
}
