import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { PRIVACY_FACTS } from "../../../../lib/prefs/privacy";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import Link from "next/link";
import { ChevronRight, Lock } from "lucide-react";
import { APP_LOCK_TEXT, appLockOn } from "../../../../lib/app-lock";
import styles from "../my.module.css";

export const metadata: Metadata = { title: "개인정보 · 보안 안내 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 개인정보 · 보안 안내 — 개인정보 · 보안 묶음 맨 위 안내 카드를 누르면 오는 곳(실측: 안내 카드 › 가 하위 화면을 연다).
 * 참고 앱의 이 화면 안은 못 봤다 — 글은 우리 안내 표(lib/prefs/privacy.ts: 저장소의 실제 구현과 맞는 말만, 근거 파일이 시험으로 묶여 있다), 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 선으로 나눈 안내 줄(제목 16 + 설명 13) · 앱 잠금은 파란 선 아이콘 꺾쇠 줄.
 */
export default async function PrivacyPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.privacy.title} next={MY_SUB_SCREENS.privacy.href} />; notFound(); }
  return <SubScreen id="privacy" title={MY_SUB_SCREENS.privacy.title} tone="white">
    <dl className={`${styles.v2} ${styles.v2List} ${styles.v2Facts}`} data-my-privacy="">
      {PRIVACY_FACTS.map((fact) => <div key={fact.id} data-my-fact={fact.id}><dt>{fact.title}</dt><dd>{fact.line}</dd></div>)}
    </dl>
    {/* 앱 잠금(참고 앱 계정 보호 › 앱 잠금, 명세 10 §12-3) — 운영자 + APP_LOCK_ENABLED 일 때만 */}
    {appLockOn(gate.sees) && <div className={`${styles.v2} ${styles.v2Group}`}><div className={styles.v2List}>
      <Link className={styles.v2Row} href="/plan/my/lock" data-my-app-lock-link=""><Lock className={styles.v2Icon} aria-hidden="true" /><span className={styles.v2Text}><span className={styles.v2Title}>{APP_LOCK_TEXT.title}</span></span><ChevronRight className={styles.v2Chev} aria-hidden="true" /></Link>
    </div></div>}
  </SubScreen>;
}
