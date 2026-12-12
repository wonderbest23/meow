"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { TalkDrawer, TalkTabBar, type TalkTabId } from "./TalkNav";
import { TalkAwayNotice } from "./TalkAwayNotice";
import Link from "next/link";
import { TALK_PARTNER, TALK_PILL_LABEL, TALK_SETTINGS_HREF } from "./talk-partner";
import { TALK_PROFILE_HREF, useMemoryArchiveBeacon, useTalkMemory } from "./talk-memory";
import { ScreenBackdrop } from "../../../components/screen-backdrop";
import { useTalkProfile } from "./talk-profile";
import { useT } from "../../../lib/i18n/client";
import { useFrameViewport } from "./use-frame-viewport";
import { talkLinkAction } from "../../../lib/talk/talk-links";
import { goTalkAction } from "./use-talk-extras";
import styles from "./frame.module.css";
import { oursScopeCss } from "../../../lib/look/ours";

/* 토스식 2차(lib/look/ours.json toss · 2026-12-12 사장님) — 화면 · 카드 · 표 변수를 틀([data-look=toss])에 깐다(어두운 화면은 varsDark). 빼면 카드 CSS 가 예전 값으로 돌아간다 */
const LOOK_CSS = oursScopeCss("toss", '[data-look="toss"]');

export { TALK_PARTNER };

/*
 * 자율 채팅 · 둘러보기 · 내 설정의 화면 틀 — 참고 앱 실측(10 문서 2-1 공통 틀 · 2-3 서랍 · 3-1 상태 한 줄)대로 다시 만들었다(2026-12-04 사장님: "레이아웃도 그대로 따라가고, 없는 건 냅두고").
 *   머리줄  떠 있는 ☰ 원(서랍) · 가운데 이름 알약(일하는 동안만) · 위 100 흐림.
 *           쉬는 동안 가운데는 비우고(눌리지 않는 단추 모양을 두지 않는다 — 2026-12-05), 일하는 동안만 눌리는 이름 알약. 진행 글은 머리줄에 없다 —
 *           대화 안 '생각하는 중' 덩어리에 단계가 쌓인다(2026-12-06 사장님: "우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"). 새로 시작하는 단추는 없다
 *   아래    탭 줄(대화 · 둘러보기 · 내 설정 — 아이콘만)
 *   서랍    탭 목록 + 우리에게만 있는 화면(내 사업 · 계획서 · 홈페이지)
 * 값은 frame.module.css 머리 주석 · lib/talk/measured.json. 이름은 사업 이름이 아니라 대화 상대 이름(TALK_PARTNER — 우리 이름 · 우리 로고).
 * 진짜 화면(Talk) · 들어가는 동안(loading) · 로그인 안내(TalkLogin) · 둘러보기 · 내 설정(components/talk-side-screen.tsx)이 같은 틀을 쓴다.
 * 규칙 시험: scripts/talk-frame-measured.test.ts · scripts/ui-rules.mjs 규칙 ⑨
 */
const TAB_OF: Record<string, TalkTabId> = { "/plan/talk": "talk", "/plan/explore": "explore", "/plan/people": "people", "/plan/files": "files", "/plan/my": "my" };

/** 머리줄 오른쪽 원 하나(실측 2-1 · 12-2: 화면에 따라 초대 · 사람 추가 · 없음) — 왼쪽 ☰ 원과 같은 44 원. data 는 화면 규칙이 찾는 이름표(data-<data>) */
export type TalkHeadAction = { label: string; icon: ReactNode; onClick(): void; data: string };

export function TalkFrame({ title, state, sheet, busy, working = false, planId, tone = "white", action, variant, right, heading, children }: {
  /** 이 화면의 이름(문서 제목 · 낭독용) — 머리줄에는 대화 상대 이름이 놓인다 */
  title: string; state: "empty" | "thread" | "loading" | "login"; sheet?: boolean; busy?: boolean;
  /** 일하는 중 — 이름 알약만 뜬다. 진행 글은 머리줄에 두지 않는다(대화 안 '생각하는 중' 덩어리 — 2026-12-06 사장님 결정, app/plan/talk/TalkThinking.tsx) */ working?: boolean;
  /** 지금 대화의 사업 — 서랍의 계획서 · 홈페이지 줄 */ planId?: string | null;
  /** 화면 바탕(위 흐림 · 앱 상태 표시줄 · 홈 막대 자리도 이 색) — 실측 흰(대화 · 둘러보기 · 보관함) / 회색 #F7F7F7(사람 · 나) */ tone?: "white" | "gray";
  /** 머리줄 오른쪽 원(없으면 없음) */ action?: TalkHeadAction;
  /** 미니앱 화면(참고 앱 실측 12-8): 아래 탭 줄 없음 · 가운데 캐릭터 44(이름 알약 없음) · 오른쪽 원 단추(right)
   *  통화 방(2026-12-06 실측 — lib/talk/call-rooms.ts): 아래 탭 줄 없음 · 가운데 제목 두 줄(heading) */ variant?: "miniapp" | "room";
  /** 통화 방 머리줄 가운데 두 줄 */ heading?: { title: string; sub: string };
  /** 머리줄 오른쪽 단추(미니앱 화면의 ⋯ 원 44) */ right?: ReactNode;
  children?: ReactNode;
}) {
  const path = (usePathname() || "").replace(/\/$/, "");
  const current = TAB_OF[path] ?? null;
  const [drawer, setDrawer] = useState(false);
  const router = useRouter();
  /*
   * 틀 안의 옛 화면 주소 링크(☰ 서랍 '사업계획서' · '홈페이지' 등 — 서버가 옛 스튜디오로 보낸다)는 따라가지 않고 대화에서 그 일을 시작한다(lib/talk/talk-links.ts 표 한 곳).
   * 2026-12-07 사이트 점검 A-48 · 49. 새 탭 · 수정 키를 누른 클릭은 그대로 둔다.
   */
  const onLink = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.("a[href]");
    if (!(anchor instanceof HTMLAnchorElement) || (anchor.target && anchor.target !== "_self")) return;
    const action = talkLinkAction(anchor.getAttribute("href") ?? "", window.location.origin);
    if (!action) return;
    goTalkAction(action, event, (href) => router.push(href));
    setDrawer(false);
  };
  const mini = variant === "miniapp", room = variant === "room";
  // 아래 탭 줄이 없는 변형 — 미니앱 화면(실측 12-8) · 통화 방(실측 — lib/talk/call-rooms.ts)
  const noTabs = mini || room;
  useEffect(() => { setDrawer(false); }, [path]);
  // 키보드가 뜨면 아래 탭 줄을 걷고 · 앱 웹 화면이 홈 막대 자리를 잃으면 틀 아래를 띄운다(use-frame-viewport.ts — 규칙 시험 scripts/tab-bar-place.test.ts)
  const frameRef = useRef<HTMLElement>(null);
  const keyboard = useFrameViewport(frameRef);
  // 기억이 켜진 계정(talk-memory.tsx): 대화 화면을 떠날 때 한 덩어리 정리 · 프로필이 켜진 계정(talk-profile.tsx — 로그인 + 기억 또는 예약 스위치): 프로필(3칸)은 ☰ 메뉴 한 줄 · 일하는 동안의 알약
  const memory = useTalkMemory(), profile = useTalkProfile();
  useMemoryArchiveBeacon(memory && current === "talk" && state === "thread", planId);
  /*
   * 가운데(2026-12-05 사장님: "중앙에 … 오늘창업 같은버튼이 필요한게맞아? 필요한일이없을것같은데") — 단추처럼 생긴 것은 눌러서 무언가 될 때만 둔다.
   *   손님 모두(기억이 켜진 계정도) 쉬는 동안은 비운다. 일하는 동안만 이름 알약이 뜬다(안 비치는 바탕 — 밑으로 지나가는 대화와 겹치지 않는다).
   *   진행 글(상태 한 줄)은 알약에 넣지 않는다 — 대화 안 덩어리로(2026-12-06 사장님 결정). 알약은 눌리는 링크다(프로필이 켜진 계정은 프로필 · 그 밖은 내 설정)
   *   프로필이 켜진 계정의 프로필(한 일 · 예약한 작업 · 기억)은 ☰ 메뉴의 한 줄로 들어간다(TalkNav.tsx TalkDrawer)
   *   미니앱 화면        가운데 캐릭터 원(그림만 — 단추 모양이 아니다, 실측 12-8)
   *   통화 방            가운데 제목 두 줄(글만 — 단추 모양이 아니다, 2026-12-06 실측)
   * 규칙 시험: scripts/ui-rules.d/head-button-look.mjs(머리줄의 단추 모양 = 링크 · 단추)
   */
  const center = mini ? <div className={styles.who}><span className={`${styles.logo} ${styles.logoMini}`} data-talk-logo=""><img src="/today-startup-mark-2026-128.webp" width="30" height="30" alt="" /></span></div>
    : room && heading ? <div className={`${styles.who} ${styles.whoPlain}`} data-talk-room-head=""><b className={styles.roomTitle}>{heading.title}</b><span className={styles.roomSub}>{heading.sub}</span></div>
    : working ? <div className={`${styles.who} ${styles.whoPlain}`} data-talk-plain-status=""><Link href={profile ? TALK_PROFILE_HREF : TALK_SETTINGS_HREF} className={styles.pill} aria-label={profile ? TALK_PILL_LABEL.profile : TALK_PILL_LABEL.settings} data-talk-work-pill=""><b>{TALK_PARTNER}</b></Link></div> : null;
  return <main className={styles.page} ref={frameRef} data-look="toss" data-talk={state} data-talk-frame="" data-talk-variant={variant} data-sheet={sheet ? "" : undefined} aria-busy={busy || undefined} aria-label={title} data-screen-bg={tone} data-keyboard={keyboard ? "up" : undefined} onClickCapture={onLink}>
    <style>{LOOK_CSS}</style>
    <ScreenBackdrop tone={tone} />
    <div className={styles.body} inert={drawer}>{children}</div>
    <div className={styles.fade} aria-hidden="true" />
    <TalkHead drawer={drawer} onMenu={() => setDrawer(true)} inert={drawer} center={center} action={action} right={right} />
    {!noTabs && <TalkTabBar current={current} />}
    {/* 다른 화면에 있을 때 온 맡긴 일 · 예약한 일 결과 — 머리줄 자리에 약 4초(대화 화면 · 로그인 안내에서는 없음, TalkAwayNotice.tsx) */}
    {state !== "login" && <TalkAwayNotice />}
    <TalkDrawer open={drawer} current={current} planId={planId} onClose={() => setDrawer(false)} />
  </main>;
}

/**
 * 머리줄 — 떠 있는 ☰ 원 · 가운데(center) · 오른쪽 원. 진짜 틀(위 TalkFrame)과 소개 화면 휴대폰 속 화면(components/intro-site/phone-screen.tsx)이 같은 것을 그린다.
 * onMenu 가 없으면(소개 화면의 그림 화면) ☰ 은 눌러도 아무 일 없다 — 그 화면은 통째로 inert 다.
 */
export function TalkHead({ drawer = false, onMenu, inert, center, action, right }: { drawer?: boolean; onMenu?(): void; inert?: boolean; center?: ReactNode; action?: TalkHeadAction; right?: ReactNode }) {
  const tr = useT();
  return <header className={styles.head} data-talk-head="" inert={inert}>
    <button type="button" className={styles.round} aria-label={tr("drawer.open")} aria-expanded={drawer} aria-haspopup="dialog" onClick={onMenu} data-talk-menu-button="">
      {/* 줄 두 개(참고 앱의 ☰ 은 두 줄) */}
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M5 9h14M5 15h14" /></svg>
    </button>
    {center}
    {action && <button type="button" className={`${styles.round} ${styles.roundRight}`} aria-label={action.label} onClick={action.onClick} {...{ [`data-${action.data}`]: "" }}>{action.icon}</button>}
    {right && <div className={styles.right}>{right}</div>}
  </header>;
}
