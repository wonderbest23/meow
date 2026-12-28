"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, LayoutGrid, Menu, MessageCircle, PanelLeft, SquarePen, UserRound, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import drawer from "./AppDrawer.module.css";
import styles from "./chat/page.module.css";
import shell from "./PlanShell.module.css";
import RailMenu from "./RailMenu";
import SettingsMenu from "./SettingsMenu";
import type { DocumentToc } from "./BusinessRailTree";
import { planSyncStatus, subscribePlanSync, pushToServer, type PlanSyncStatus } from "../../lib/plan-builder/plan-store";
import { useDialogFocus } from "../../components/use-dialog-focus";
import { useStudioPane } from "./studio/StudioContext";
import studio from "./studio/Studio.module.css";
import { STUDIO_CLASSIC_PARAM, STUDIO_ENABLED, studioEntryHref } from "../../lib/plan-builder/studio";
import chrome from "./AppChrome.module.css";
import ProfileMenu from "./ProfileMenu";
import { accountInitial, useAccount } from "./use-account";
import { unansweredCount, useInquiries } from "./inquiries/use-inquiries";
import { TALK_ENTRY_LABEL, TALK_HOME } from "../../lib/talk/entry";
import { useTalkEntry } from "./use-talk-entry";

/*
 * 휴대폰 아래 막대는 지금 5칸 막대(대화 · 둘러보기 · 사람 · 보관함 · 나 — app/plan/talk/TalkNav.tsx TalkTabBar) 하나뿐이다. 이 틀(예전 화면)은 아래 막대를 그리지 않는다.
 * 예전 2칸 막대(홈 · 내 사업 — app/plan/MobileTabBar.tsx)는 2026-12-07 점검 C-27 로 뺐다: 내 설정에서 연 화면 테마 · 약관 화면에 떠서 지금 앱과 다른 앱처럼 보였다
 * (규칙 시험 scripts/site-check-doors.test.ts — 어떤 화면도 옛 2칸 막대를 그리지 않는다).
 */

/*
 * 예전 4개 화면(대화·계획서·홈페이지·사업 관리)에서 같은 사업의 작업실로 가는 작은 링크 — 플래그를 켰을 때, 예전 화면을
 * 일부러 연 경우(?classic=1)에만. 그 밖에는 예전 화면 감싸기가 작업실로 바로 보내므로(StudioRedirect) 링크가 필요 없다.
 */
const STUDIO_ENTRY_PATHS = ["/plan/chat", "/plan/document", "/plan/homepage", "/plan/workspace"];
/* withActions — 머리줄에 저장·공개 같은 단추가 함께 있으면 좁은 화면(560px 이하)에서는 접는다(제목 자리가 0이 되었다) */
function StudioEntryLink({ withActions }: { withActions: boolean }) {
  const pathname = (usePathname() || "").replace(/\/$/, "");
  const params = useSearchParams();
  const query = params.toString();
  if (!STUDIO_ENTRY_PATHS.includes(pathname) || params.get(STUDIO_CLASSIC_PARAM) !== "1") return null;
  const href = studioEntryHref(`${pathname}?${query}`);
  return href ? <Link className={studio.entryLink} href={href} data-with-actions={withActions || undefined}>작업실에서 보기</Link> : null;
}

/**
 * 머리줄을 화면이 직접 그릴 때(작업실 PC 의 한 줄 머리줄) 넘겨받는 메뉴 — 서랍은 여기서 그대로 연다.
 * button 은 메뉴 단추(서랍을 닫으면 초점이 돌아오는 단추), open 은 다른 곳(사업명 ⌄)에서 서랍을 여는 것.
 */
export type ChromeMenu = { button: (className: string, size?: number) => ReactNode; open: () => void; isOpen: boolean };

export default function BusinessAppChrome({ children, title, subtitle, actions, active, backHref = "/plan", onBack, showRail = true, documentToc, titleHeading = true, topBar, home = false, bare = false, hero = false, rail, settings }: {
  children: ReactNode; title: string; subtitle?: string; actions?: ReactNode; active?: "plans" | "chat" | "new" | "inquiries" | "talk"; backHref?: string; showRail?: boolean;
  /** 화면 안에서 한 단계 되돌리기(예: 내 문의 상세 → 목록) — 있으면 머리말 뒤로 단추가 주소 이동 대신 이것을 부른다 */
  onBack?: () => void;
  /** 문서 화면의 목차 — 왼쪽 메뉴의 그 사업 아래에 붙는다 */
  documentToc?: DocumentToc;
  /** 머리줄 제목을 이 화면의 h1로 둔다. 본문이 따로 h1을 갖는 화면(계획서의 사업명)은 false. */
  titleHeading?: boolean;
  /** 머리줄을 대신 그린다(작업실 PC) — 서랍 · 저장 실패 안내 · 본문 바로가기 자리는 그대로 */
  topBar?: (menu: ChromeMenu) => ReactNode;
  /** 로그인 뒤 첫 화면(/plan) — 머리줄 대신 휴대폰은 계정 알약 · 아바타(56px), PC 는 머리줄 없이 판 전체가 그라데이션 */
  home?: boolean;
  /** 작업 화면(PC) — 본문 판을 그리지 않고 페이지색 위에 바로 놓는다. 둥근 판(r16)은 화면 안 미리보기 판이 맡는다(시안 PcStudio) */
  bare?: boolean;
  /** 판에 첫 화면과 같은 그라데이션을 깐다 — 작업실의 한 칸 대화(계획서를 쓰기 전)가 첫 화면에서 그대로 이어지게(2026-11-14) */
  hero?: boolean;
  /** 왼쪽 메뉴를 아이콘만 남긴 좁은 줄로 — 안의 메뉴 단추가 전체 메뉴(서랍)를 편다. 넓은 화면에서만 보인다 */
  rail?: (menu: ChromeMenu) => ReactNode;
  /**
   * 설정 화면(lovable 구조 3단계 — 내 계정 · 고객센터 · 이용 안내 · 환경설정 …). PC 는 왼쪽 메뉴가 설정 메뉴(SettingsMenu)로 바뀌고
   * 머리줄 없이 판 안쪽 48px 에 화면 제목이 놓인다. 휴대폰은 위 56px(왼쪽 44 원 단추 · 가운데 제목 18/600) — "close" 는 ✕(계정 설정 목록), "back" 은 ‹
   */
  settings?: "close" | "back";
}) {
  /* 작업실 칸 안이면 머리줄·서랍·왼쪽 메뉴는 작업실이 한 번만 그린다 — 여기서는 칸 단추 줄(actions)과 본문만 */
  const pane = useStudioPane();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  /* 프로필 시트(휴대폰 아바타) — 로그인 상태·답할 문의 수는 왼쪽 메뉴와 같은 곳에서 읽는다(요청은 나눠 쓴다) */
  const [profile, setProfile] = useState(false);
  /* PC 좁은 줄 맨 아래 동그라미가 여는 프로필 메뉴(동그라미 위에 뜬다) — 휴대폰 시트(profile)와 따로 */
  const [railProfile, setRailProfile] = useState(false);
  /* 첫 화면 · 내 사업의 왼쪽 메뉴 — 기본은 넓게, 위쪽 단추로 56px 아이콘 줄로 접는다(이 기기에 기억). 그리기 전에 읽어 접힌 채로 깜빡이지 않게 */
  const [railCollapsed, setRailCollapsed] = useState(false);
  useLayoutEffect(() => { try { if (localStorage.getItem("oneulstart:rail-collapsed") === "1") setRailCollapsed(true); } catch { /* 넓은 채로 */ } }, []);
  const collapseRail = (value: boolean) => { setRailCollapsed(value); setRailProfile(false); try { localStorage.setItem("oneulstart:rail-collapsed", value ? "1" : "0"); } catch { /* 이번 화면에서만 */ } };
  const narrowRail = home && railCollapsed;
  const account = useAccount(pathname ?? "");
  /* 대화 입구(lib/talk/entry.ts) — 접은 왼쪽 줄의 첫 칸. 왼쪽 메뉴 · 서랍(RailMenu) · 프로필 시트(ProfileMenu)는 각자 같은 값을 읽는다 */
  const talk = useTalkEntry(account);
  const inquiries = useInquiries(account?.authenticated === true);
  const unanswered = inquiries.items ? unansweredCount(inquiries.items, inquiries.talk, inquiries.kakao) : 0;
  useEffect(() => { setProfile(false); }, [pathname]);
  const [sync, setSync] = useState<PlanSyncStatus>("idle");
  useEffect(() => { setSync(planSyncStatus());return subscribePlanSync(() => setSync(planSyncStatus())); }, []);
  /* 화면을 옮기면 서랍은 닫는다 */
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);
  /*
   * 서랍은 화면을 덮는 창이다 — 열면 '메뉴 닫기'로 초점을 옮기고, Tab은 서랍 안에서만 돌고, 뒤 화면은 inert로 막는다.
   * 닫히면 메뉴 단추로 초점을 돌려준다(예전엔 초점이 뒤 화면에 남아 낭독기가 서랍을 지나쳤다 · 접근성 점검 2026-10-22).
   */
  const toggle = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const drawerRef = useDialogFocus<HTMLElement>(open, { onEscape: () => setOpen(false), initialFocus: () => closeButton.current });
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    // Safari처럼 누른 단추에 초점을 주지 않는 브라우저에서도 body에 떨어지지 않게
    const active = document.activeElement;
    if (!active || active === document.body) toggle.current?.focus({ preventScroll: true });
  }, [open]);
  const menuButton = (className: string, size = 24) => <button ref={toggle} type="button" className={className} aria-label={open ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={open} aria-controls={open ? "app-drawer" : undefined} onClick={() => setOpen(!open)}><Menu size={size} /></button>;
  /*
   * 새 모양(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/frame-v2.json · 규칙 시험 scripts/rule-frame-v2.test.ts): 보통 화면의 판은 흰 바탕,
   * 머리줄은 내 설정 하위 화면(app/plan/my/SubScreen)과 같은 ← 원 단추 + 가운데 굵은 제목, 틀 안의 주 단추는 납작한 파랑. 첫 화면(home) · 작업실(topBar · hero · bare)은 그대로.
   */
  const framed = !home && !topBar && !hero && !bare;
  /* 휴대폰 가운데 제목 머리를 쓰는 화면 — 머리줄에 단추 줄이 없을 때(부제는 제목 아래 작은 한 줄로) */
  const simpleNarrow = !actions;
  const profileLabel = `프로필 메뉴 열기${unanswered ? ` · 답할 문의 ${unanswered}건` : ""}`;
  const avatarButton = <button type="button" className={chrome.avatar} data-guest={account?.authenticated ? undefined : ""} aria-haspopup="dialog" aria-expanded={profile} aria-label={profileLabel} onClick={() => setProfile(true)}>
    {account === null ? null : account.authenticated ? accountInitial(account) : <UserRound aria-hidden="true" />}{unanswered ? <em aria-hidden="true" /> : null}
  </button>;
  /* 머리줄 오른쪽 — 검은 글자 동그라미 대신 ← 단추와 같은 모양의 사람 원 단추. 누르면 전과 같이 프로필 시트(그 안에 '내 사업 메뉴') */
  const profileButton = <button type="button" className={chrome.headProfile} aria-haspopup="dialog" aria-expanded={profile} aria-label={profileLabel} onClick={() => setProfile(true)}>
    <UserRound size={22} strokeWidth={1.8} aria-hidden="true" />{unanswered ? <em aria-hidden="true" /> : null}
  </button>;
  const heading = titleHeading ? <h1 className={chrome.settingsTitle}>{title}</h1> : <strong className={chrome.settingsTitle}>{title}</strong>;
  if (pane) return <>
    {actions && <div className={studio.paneToolbar}>{actions}</div>}
    {children}
  </>;
  return <>
    {/*
      첫 화면 · 내 사업(home)의 PC 왼쪽 — 기본은 넓은 메뉴(새 대화 · 내 사업 · 사업 목록), 오른쪽 위 단추로 56px 아이콘 줄로 접었다 편다
      (2026-11-15 사장님 — 로그인 뒤 메타 AI 실측: 넓은 메뉴가 기본이고 단추로 접는다). 접힌 줄: 펴기 · 새 대화 · 내 사업, 맨 아래 프로필 동그라미(손님은 작은 '로그인').
    */}
    {narrowRail && <aside className={`${chrome.side} ${chrome.railSide} ${drawer.wideOnly}`} aria-label="작업 메뉴" inert={open || profile} data-app-side="">
      <button type="button" className={chrome.railTool} aria-label="메뉴 펼치기" title="메뉴 펼치기" aria-expanded={false} onClick={() => collapseRail(false)}><PanelLeft size={20} aria-hidden="true" /></button>
      {talk?.open && <Link className={chrome.railTool} href={TALK_HOME} aria-label={TALK_ENTRY_LABEL} title={TALK_ENTRY_LABEL} aria-current={active === "talk" ? "page" : undefined} data-talk-entry=""><MessageCircle size={20} aria-hidden="true" /></Link>}
      <Link className={chrome.railTool} href="/plan" aria-label="새 대화" title="새 대화" aria-current={active === "new" ? "page" : undefined}><SquarePen size={20} aria-hidden="true" /></Link>
      <Link className={chrome.railTool} href="/plan?view=all" aria-label="내 사업" title="내 사업" aria-current={active === "plans" ? "page" : undefined}><LayoutGrid size={20} aria-hidden="true" /></Link>
      <span className={chrome.railSpring} />
      {account === null ? null : account.authenticated
        ? <button type="button" className={chrome.railAvatar} aria-haspopup="dialog" aria-expanded={railProfile} aria-label="프로필 메뉴 열기" onClick={() => setRailProfile(value => !value)}>{accountInitial(account)}</button>
        : <a className={chrome.railLogin} href="/account?next=%2Fplan">로그인</a>}
    </aside>}
    {showRail && !narrowRail && <aside className={`${chrome.side} ${drawer.wideOnly}`} aria-label="작업 메뉴" inert={open || profile} data-app-side="">
      {home && <button type="button" className={`${chrome.railTool} ${chrome.railCollapse}`} aria-label="메뉴 접기" title="메뉴 접기" aria-expanded={true} onClick={() => collapseRail(true)}><PanelLeft size={18} aria-hidden="true" /></button>}
      {settings ? <SettingsMenu /> : <RailMenu active={active} documentToc={documentToc} />}
    </aside>}
    {!showRail && !home && rail && <aside className={`${chrome.side} ${chrome.railSide} ${drawer.wideOnly}`} aria-label="작업 메뉴" inert={open || profile}>{rail({ button: menuButton, open: () => setOpen(true), isOpen: open })}</aside>}
    {/*
      폰·좁은 화면 메뉴 — PC 왼쪽 메뉴와 똑같은 것(내 사업 → 사업 → 목차)을 서랍으로 연다.
      예전엔 여기만 따로 만든 링크 목록이어서 PC와 폰의 메뉴가 달랐다.
    */}
    {open && <div className={drawer.scrim} onClick={() => setOpen(false)} aria-hidden="true" />}
    {/* 서랍 안에서 다른 화면·사업으로 가는 링크나 홈페이지 칸 이동을 누르면 닫는다 — 같은 주소에 사업만 바뀌면 예전엔 서랍이 그대로 덮고 있었다 */}
    {open && <aside ref={drawerRef} id="app-drawer" className={`${shell.rail} ${shell.railOpen} ${drawer.drawer}`} data-rail-open="" role="dialog" aria-modal="true" aria-label="메뉴" onClickCapture={event => {
      const target = event.target as Element;
      if (target.closest("a[href]") || target.closest('ul[aria-label="홈페이지 목차"] button')) setOpen(false);
    }}>
      <button ref={closeButton} type="button" className={drawer.close} aria-label="메뉴 닫기" onClick={() => setOpen(false)}><X size={22} /></button>
      {/* 서랍에서 장을 고르면 서랍을 닫고 그 장을 보여 준다 */}
      <RailMenu active={active} documentToc={documentToc && { ...documentToc, onSelect: index => { setOpen(false); documentToc.onSelect(index); } }} />
    </aside>}
    <div className={`${styles.appSurface} ${chrome.surface} ${home || hero ? chrome.hero : ""}`} data-app-surface="" data-frame={framed ? "v2" : undefined} data-solo={showRail || rail ? undefined : ""} data-bare={bare || undefined} data-settings={settings ? "" : undefined} inert={open || profile}>
      {/* 휴대폰 첫 화면 머리 56px — 오른쪽에 아바타(프로필 시트) 하나 */}
      {home && <header className={chrome.homeBar}>
        {/* 왼쪽 계정 알약(내 사업 메뉴)은 뺐다(2026-11-15 사장님) — 아래 막대의 '내 사업'과 겹쳤다. 서랍은 프로필 시트의 '내 사업 메뉴'로 연다 */}
        {avatarButton}
      </header>}
      {/* 첫 화면은 위 머리(homeBar)만 — PC 는 머리줄 없이 판 전체가 첫 화면이다 */}
      {/* 설정 화면 휴대폰 머리 56px(시안 MSettings · MPref) — 44 원 단추(✕ 또는 ‹) · 제목 18/600 · 오른쪽 빈칸. PC 는 그리지 않는다(제목은 판 안) */}
      {settings ? <header className={chrome.settingsBar}>
        <Link className={chrome.circle} href={backHref} aria-label={settings === "close" ? "설정 닫기" : "이전 화면으로"}>{settings === "close" ? <X size={20} strokeWidth={2} aria-hidden="true" /> : <ArrowLeft size={24} strokeWidth={2} aria-hidden="true" />}</Link>
        <strong className={chrome.settingsTitle}>{title}</strong>
        <span className={chrome.circleSpace} aria-hidden="true" />
      </header> : home ? null : <>{topBar ? topBar({ button: menuButton, open: () => setOpen(true), isOpen: open }) : <>
        {/* 휴대폰 — 내 설정 하위 화면과 같은 머리(44 원 ← · 가운데 제목 · 사람 원 단추). 부제가 있으면 제목 아래 작은 한 줄. 단추 줄이 있는 화면만 한 줄 머리(← 제목 단추들) */}
        {simpleNarrow && <header className={`${chrome.settingsBar} ${drawer.narrowOnly}`}>
          {onBack
            ? <button type="button" className={chrome.circle} onClick={onBack} aria-label="이전 화면으로"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></button>
            : <Link className={chrome.circle} href={backHref} aria-label="이전 화면으로"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>}
          {subtitle ? <div className={chrome.headText}>{heading}<span className={chrome.headSub}>{subtitle}</span></div> : heading}
          {profileButton}
        </header>}
        <header className={`${styles.header} ${simpleNarrow ? drawer.wideOnly : ""}`}>
        {onBack
          ? <button type="button" className={`${styles.back} ${!showRail ? styles.backVisible : ""}`} onClick={onBack} aria-label="이전 화면으로" title="이전 화면으로"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></button>
          : <Link className={`${styles.back} ${!showRail ? styles.backVisible : ""}`} href={backHref} aria-label="이전 화면으로" title="이전 화면으로"><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>}
        {/* 부제는 화면이 따로 줄 때만(예: 질문 3/12) — 늘 붙던 '오늘창업'·'오늘창업 AI 파트너'는 왼쪽 로고와 겹쳐 뺐다 */}
        {/* 긴 사업명은 말줄임으로 잘린다 — 마우스를 올리면 전체 이름(title) */}
        <div className={styles.headerTitle}>{titleHeading ? <h1><strong title={title}>{title}</strong></h1> : <strong title={title}>{title}</strong>}{subtitle && <span>{subtitle}</span>}</div>
        {STUDIO_ENABLED && <Suspense fallback={null}><StudioEntryLink withActions={!!actions} /></Suspense>}
        {actions && <div className={styles.headerActions}>{actions}</div>}
        {/* PC — 왼쪽 메뉴가 없는 화면만 메뉴 단추. 휴대폰 — 메뉴 단추 대신 아바타(프로필 시트, 그 안에 '내 사업 메뉴') */}
        {!showRail && <div className={`${styles.headerMenu} ${drawer.wideOnly}`}>
          {menuButton(styles.menuToggle)}
        </div>}
        <div className={`${styles.headerMenu} ${drawer.narrowOnly}`}>
          {profileButton}
        </div>
      </header></>}</>}
      {sync === "offline" && <div className={styles.syncNotice} role="status">변경한 내용을 서버에 저장하지 못했어요.<button onClick={()=>void pushToServer()}>다시 저장</button></div>}
      {/* 본문 바로가기(SkipLink)가 데려오는 자리 — 머리줄 바로 아래 */}
      <span id="plan-content" tabIndex={-1} className="plan-content-anchor" />
      {children}
    </div>
    <ProfileMenu open={profile} onClose={() => setProfile(false)} account={account} unanswered={unanswered} inquiriesClosed={inquiries.published === 0 && !unanswered} anchor="sheet" onOpenMenu={() => setOpen(true)} />
    {narrowRail && <ProfileMenu open={railProfile} onClose={() => setRailProfile(false)} account={account} unanswered={unanswered} anchor="bottom" />}
  </>;
}
