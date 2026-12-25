"use client";

import { DrawerCalls } from "./DrawerCalls";
import { DrawerMiniapps } from "./DrawerMiniapps";
import Link from "next/link";
import { Brain, CreditCard, FileText, Globe, LayoutGrid, Search } from "lucide-react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { MY_LABEL, TALK_ENTRY_LABEL, TALK_HOME } from "../../../lib/talk/entry";
import { TALK_PARTNER } from "./talk-partner";
import { TALK_PROFILE_HREF } from "./talk-memory";
import { useTalkProfile } from "./talk-profile";
import { useT } from "../../../lib/i18n/client";
import { useAwayState } from "./away-store";
import { TALK_SEARCH, TALK_SEARCH_TEXT } from "../../../lib/talk/search";
import styles from "./frame.module.css";

/*
 * 아래 탭 줄 · ☰ 서랍 — 참고 앱 실측(10 문서 2-1 · 2-3, 값은 lib/talk/measured.json · frame.module.css).
 *   탭 줄  참고 앱과 같은 다섯 칸 · 같은 순서(대화 · 찾아보기 · 사람 · 모음함 · 내 설정 — 2026-12-04 21시 사장님 "하단바도 그렇고 다 가져와").
 *          우리 모양(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json tabs.*): 아이콘 아래 작은 이름 글자(참고 앱은 아이콘만) · 이름 '찾아보기' · '모음함'.
 *          고른 칸은 검정 채운 아이콘 + 검정 글자 · 나머지는 회색. 아이콘은 직접 그린 선 아이콘(사람 · 모음함은 lucide 의 users · inbox 모양 — ISC), 참고 앱 그림 파일은 쓰지 않는다.
 *   서랍   탭 목록이 먼저(고른 줄 회색 바탕). 새로 시작하기 · 대화 목록은 없다 — 대화는 하나로 이어진다.
 *          우리에게만 있는 화면(사업 목록 · 사업계획서 · 홈페이지 · 결제 내역)은 그 아래 '내 사업' 묶음으로 — 계획서 · 홈페이지는 지금 대화의 사업이 있을 때만.
 * '대화' 입구는 한 화면에 한 벌: 대화 틀 안에서는 이 탭 줄 · 서랍, 기존 화면(BusinessAppChrome)에서는 위 메뉴 · 프로필 시트 첫 줄 '대화'(#579).
 *   대화 틀에는 기존 메뉴가 없어 둘이 같이 나오지 않는다. 이름 · 주소는 둘 다 lib/talk/entry.ts 한 곳에서 쓴다.
 * 규칙 시험: scripts/talk-frame-measured.test.ts · scripts/five-tabs-measured.test.ts · scripts/talk-entry.test.ts · scripts/ui-rules.mjs 규칙 ⑨ · ⑫
 */
/** 칸 주소는 lib/talk/entry.ts TALK_FRAME_PATHS 와 같은 순서(규칙 시험이 맞춰 본다) */
export const TALK_TABS = [
  { id: "talk", label: TALK_ENTRY_LABEL, href: TALK_HOME },
  { id: "explore", label: "찾아보기", href: "/plan/explore" },
  { id: "people", label: "사람", href: "/plan/people" },
  { id: "files", label: "모음함", href: "/plan/files" },
  { id: "my", label: MY_LABEL, href: "/plan/my" },
] as const;
export type TalkTabId = (typeof TALK_TABS)[number]["id"];

/** 채운 그림 안을 파낸 자리 = 탭 줄 바탕색(어두운 화면에서는 frame.module.css 가 바꾼다) */
const CUT = "var(--tab-cut, #ffffff)";
/** 탭 아이콘 — 24 칸에 그린 선 아이콘. 고른 칸(on)은 같은 모양을 채운다 */
function TabIcon({ id, on }: { id: TalkTabId; on: boolean }) {
  const common = { viewBox: "0 0 24 24", "aria-hidden": true, fill: on ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (id === "talk") return <svg {...common}><path d="M12 3.5c4.97 0 9 3.36 9 7.5s-4.03 7.5-9 7.5c-.93 0-1.83-.12-2.67-.33L4.5 20l1.2-3.6C4.03 15.03 3 13.1 3 11c0-4.14 4.03-7.5 9-7.5z" /></svg>;
  if (id === "explore") return <svg {...common}><circle cx="12" cy="12" r="8.5" /><path d="m15.2 8.8-1.9 4.5-4.5 1.9 1.9-4.5z" fill={on ? CUT : "none"} stroke={on ? CUT : "currentColor"} /></svg>;
  if (id === "people") return <svg {...common}><circle cx="9" cy="8" r="3.6" /><path d="M2.6 20c.6-3.4 3.2-5.4 6.4-5.4s5.8 2 6.4 5.4z" /><path d="M15.6 4.7a3.4 3.4 0 0 1 0 6.6M18.2 14.8c1.8.8 3 2.6 3.2 5.2" fill="none" /></svg>;
  if (id === "files") return <svg {...common}><path d="M5.6 5.2 2.8 12v6a2 2 0 0 0 2 2h14.4a2 2 0 0 0 2-2v-6l-2.8-6.8A2 2 0 0 0 16.6 4H7.4a2 2 0 0 0-1.8 1.2z" /><path d="M2.8 12h5l1.8 3h4.8l1.8-3h5" fill="none" stroke={on ? CUT : "currentColor"} /></svg>;
  return <svg {...common}><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20c.7-3.6 3.8-5.8 7.5-5.8s6.8 2.2 7.5 5.8z" /></svg>;
}

/**
 * 탭 줄 링크는 화면 전체를 미리 받는다(prefetch 기본 true) — 탭 화면은 요청마다 서버가 그리는 화면이라, 들어가는 동안 모양까지만 받으면 누를 때마다 서버에 다시 물어
 * 본문이 1초쯤 하얗게 비었다(2026-12-06 운영). 미리 받은 화면은 최대 5분 묵을 수 있어, 서버 값을 그리는 탭(내 설정)은 보인 뒤 새로 받는다(components/fresh-after-show.tsx).
 * prefetch={false} — 소개 화면 휴대폰 속 그림 화면(components/intro-site/phone-screen.tsx)이 같은 탭 줄을 그릴 때 첫 화면이 대화 화면들을 미리 받지 않게.
 * 규칙 시험: scripts/tab-switch-skeleton.test.ts · scripts/ui-rules.d/tab-switch-skeleton.mjs
 */
export function TalkTabBar({ current, prefetch }: { current: TalkTabId | null; prefetch?: false }) {
  // 대화 탭 숫자 — 다른 화면에 있을 때 온 결과 수(TalkAwayNotice · lib/talk/away-notice.ts). 대화 화면에 들어올 때까지 남는다
  const { unseen } = useAwayState();
  const tr = useT();
  return <nav className={styles.tabs} aria-label={tr("tabs.nav")} data-talk-tabs="">
    {TALK_TABS.map((tab) => { const on = tab.id === current, count = tab.id === "talk" && !on ? unseen : 0; return <Link key={tab.id} href={tab.href} prefetch={prefetch ?? true} className={styles.tab} aria-label={tab.label} {...(count ? { "aria-description": tr("tabs.newResults", { n: count }) } : {})} aria-current={on ? "page" : undefined}>
      <TabIcon id={tab.id} on={on} />
      {/* 아이콘 아래 이름(우리 모양 — 참고 앱은 글자 없음). 읽는 이름은 aria-label 하나라 글자는 화면에만 */}
      <span className={styles.tabLabel} aria-hidden="true" data-talk-tab-label="">{tr(`tabs.${tab.id}`)}</span>
      {/* 숫자는 그림(CSS 가 data 값을 그린다) — 칸 이름은 aria-label, 숫자는 aria-description 으로 읽힌다 */}
      {count > 0 && <span className={styles.badge} aria-hidden="true" data-talk-badge={count > 9 ? "9+" : String(count)} />}
    </Link>; })}
  </nav>;
}

/** ☰ 서랍 — 화면을 덮는 창(초점은 서랍 안에서만 돈다 · Esc · 막을 누르면 닫힌다) */
export function TalkDrawer({ open, current, planId, onClose }: { open: boolean; current: TalkTabId | null; planId?: string | null; onClose(): void }) {
  const ref = useDialogFocus<HTMLElement>(open, { onEscape: onClose, initialFocus: (): HTMLElement | null => document.querySelector<HTMLElement>("[data-talk-drawer] a[aria-current]") });
  const profile = useTalkProfile();
  const tr = useT();
  if (!open) return null;
  const query = planId ? `?planId=${encodeURIComponent(planId)}` : "";
  return <>
    <button type="button" className={styles.drawerScrim} aria-label={tr("drawer.close")} onClick={onClose} />
    <aside ref={ref} className={styles.drawer} role="dialog" aria-modal="true" aria-label={tr("drawer.label")} data-talk-drawer="" onClickCapture={(event) => { if ((event.target as Element).closest("a[href]")) onClose(); }}>
      {/* 이름 오른쪽 돋보기 = 대화 찾기(실측 2026-12-06 002 · lib/talk/search.ts). 닫기는 막 누르기 · Esc */}
      <div className={styles.drawerHead}><strong className={styles.drawerTitle}>{TALK_PARTNER}</strong><Link href={TALK_SEARCH.path} className={styles.drawerSearch} aria-label={TALK_SEARCH_TEXT.open} data-talk-search-open=""><Search aria-hidden="true" /></Link></div>
      <nav className={styles.drawerList} aria-label={tr("drawer.screens")}>
        {TALK_TABS.map((tab) => <Link key={tab.id} href={tab.href} className={styles.drawerRow} aria-current={tab.id === current ? "page" : undefined}><TabIcon id={tab.id} on={false} />{tab.label}</Link>)}
        {/* 프로필이 켜진 계정만(talk-profile.tsx): 대화 상대 프로필(한 일 · 예약한 작업 · 기억) — 머리줄 가운데 알약을 걷어 내고 들어가는 길을 여기로(실측 12-2 들어가는 길 · 2026-12-05 사장님 결정) */}
        {profile && <Link href={TALK_PROFILE_HREF} className={styles.drawerRow} aria-label={tr("drawer.profileLabel", { name: TALK_PARTNER })} data-talk-profile-link=""><Brain aria-hidden="true" />{tr("drawer.profile")}</Link>}
      </nav>
      {/* 사용자 미니앱 줄 · 새 미니앱 만들기(실측 12-1-a — DrawerMiniapps.tsx) */}
      <DrawerMiniapps />
      {/* 전화한 일은 따로 한 칸(2026-12-06 실측 — DrawerCalls.tsx). 전화 기능이 꺼져 있거나 건 전화가 없으면 아무것도 없다 */}
      <DrawerCalls />
      <p className={styles.drawerLabel}>{tr("drawer.business")}</p>
      <nav className={styles.drawerList} aria-label={tr("drawer.business")}>
        <Link href="/plan?view=all" className={styles.drawerRow}><LayoutGrid aria-hidden="true" />{tr("drawer.plans")}</Link>
        {planId && <Link href={`/plan/document${query}`} className={styles.drawerRow}><FileText aria-hidden="true" />{tr("drawer.document")}</Link>}
        {planId && <Link href={`/plan/homepage${query}`} className={styles.drawerRow}><Globe aria-hidden="true" />{tr("drawer.homepage")}</Link>}
        <Link href="/plan/me#me-payments" className={styles.drawerRow}><CreditCard aria-hidden="true" />{tr("drawer.payments")}</Link>
      </nav>
    </aside>
  </>;
}
