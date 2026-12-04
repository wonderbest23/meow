import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { APPS_ADD_HREF, APPS_ADD_TITLE, APPS_HREF, APPS_TITLE, myApps } from "../../../../lib/connect/apps";
import { readConnectedApps } from "../../../../lib/connect/apps-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { AppGroups, AppsEmpty, Chevron } from "./AppParts";
import styles from "../my.module.css";

export const metadata: Metadata = { title: "연결된 앱 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 나 탭 › 연결된 앱 — 지금 우리에게 있는 연결을 한 목록으로(lib/connect/apps.ts 의 묶음 순서). 줄을 누르면 연결 상세(끊기 · 사용 기록), 맨 아래 [연결 추가] → 검색.
 * 문은 내 설정과 같다(lib/talk/gate.ts). 연결 추가 · 끊기는 이 화면들에서만 한다 — AI 는 바꾸지 못한다.
 * 규칙 시험: scripts/connect-apps.test.ts · scripts/ui-rules.mjs 규칙 ⑬
 */
export default async function AppsPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APPS_TITLE} next={APPS_HREF} />; notFound(); }
  const data = await readConnectedApps(gate.identity);
  const apps = myApps(data);
  return <SubScreen id="apps" title={APPS_TITLE} tone="gray">
    <div className={styles.apps} data-my-apps="">
      {apps.length ? <>
        <AppGroups apps={apps} />
        <div className={`${styles.card} ${styles.rows} ${styles.appsAddCard}`}>
          <Link className={styles.row} href={APPS_ADD_HREF} data-my-apps-add="">
            <Plus className={styles.rowIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className={styles.rowLabel} data-my-row-label="">{APPS_ADD_TITLE}</span>
            <Chevron />
          </Link>
        </div>
      </> : <AppsEmpty />}
      <p className={styles.appsNote} data-my-apps-note="">비밀번호는 받지 않아요. 로그인 상태와 맡긴 정보는 잠가서 두고, 여기서 언제든 끊을 수 있어요.</p>
    </div>
  </SubScreen>;
}
