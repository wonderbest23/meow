import Link from "next/link";
import { ChevronRight, Plug } from "lucide-react";
import type { ReactNode } from "react";
import { APP_GROUPS, APPS_ADD_HREF, appHref, appInitial, type MyApp } from "../../../../lib/connect/apps";
import styles from "../my.module.css";

/*
 * 연결된 앱 화면들의 부품 — 참고 앱 연결된 앱 화면은 못 봤다(명세 10 의 2-7-5). 그래서 이미 잰 부품만 잇는다(설계 13 의 2-3):
 *   묶음        라벨 14 #949494 + 흰 카드 r20(2-7)
 *   앱 줄       사람 탭의 줄 56 · 동그란 얼굴 40 + 이름(2-5). 얼굴 자리는 이름 첫 글자(로고 그림을 가져오지 않는다) · 오른쪽 › #B2B2B2(2-7)
 *   빈 상태     사람 탭 빈 상태 카드(2-5: 그림 + 굵은 제목 + 회색 설명 + 검정 알약 단추) — 그림 자리는 선 아이콘
 *   검정 알약   둘러보기 상세 시트 아래 줄의 검정 알약 48(2-4)
 * 실측 없는 값(얼굴 원 바탕 · 글자 크기 · 얼굴 → 이름 사이 · 빈 상태 안쪽 여백)은 내 설정 값을 그대로 쓰고 PR 본문 '실측 없음'에 적었다.
 */
export const Chevron = () => <ChevronRight className={styles.chev} size={20} aria-hidden="true" data-my-chev="" />;
export const AppFace = ({ name }: { name: string }) => <span className={styles.appFace} aria-hidden="true" data-my-app-face="">{appInitial(name)}</span>;

/** 앱 한 줄 — 얼굴 원 + 이름(+ 오른쪽 상태 글) + › */
export function AppRow({ href, name, side, data }: { href: string; name: string; side?: ReactNode; data?: Record<string, string> }) {
  return <Link className={styles.appRow} href={href} {...data}>
    <AppFace name={name} />
    <span className={styles.appName} data-my-app-name="">{name}</span>
    {side ? <span className={styles.appSide} data-my-app-side="">{side}</span> : null}
    <Chevron />
  </Link>;
}

/** 연결된 앱을 묶음 순서대로 — 연결이 없는 묶음은 그리지 않는다 */
export function AppGroups({ apps }: { apps: ReadonlyArray<MyApp> }) {
  return <>{APP_GROUPS.map((group) => {
    const rows = apps.filter((app) => app.group === group.id);
    if (!rows.length) return null;
    return <section key={group.id} className={styles.group} aria-labelledby={`my-apps-${group.id}`} data-my-app-group={group.id}>
      <h2 id={`my-apps-${group.id}`} className={styles.groupLabel} data-my-group-label="">{group.label}</h2>
      <div className={`${styles.card} ${styles.rows}`} data-my-group-rows="">
        {rows.map((app) => <AppRow key={app.key} href={appHref(app.key)} name={app.name} data={{ "data-my-app": app.key }} />)}
      </div>
    </section>;
  })}</>;
}

/** 빈 상태 — 굵은 제목 + 회색 설명 + 검정 알약 [연결 추가] */
export function AppsEmpty() {
  return <section className={`${styles.card} ${styles.appsEmpty}`} data-my-apps-empty="">
    <Plug className={styles.appsEmptyIcon} size={28} strokeWidth={1.75} aria-hidden="true" />
    <h2>아직 연결한 앱이 없어요</h2>
    <p>한 번 연결해 두면 다음부터 로그인 없이 이어서 해요.</p>
    <Link className={styles.blackPill} href={APPS_ADD_HREF} data-my-apps-add="">연결 추가</Link>
  </section>;
}
