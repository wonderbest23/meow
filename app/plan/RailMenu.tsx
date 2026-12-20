"use client";

import { Suspense, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronRight, ChevronsUpDown, LayoutGrid, MessageCircle, SquarePen } from "lucide-react";
import { unansweredCount, useInquiries } from "./inquiries/use-inquiries";
import menu from "./RailMenu.module.css";
import { DEFAULT_LOGO } from "../../components/site-header";
import BusinessRailTree, { type DocumentToc } from "./BusinessRailTree";
import ProfileMenu, { type ProfileAnchor } from "./ProfileMenu";
import { accountInitial, accountName, useAccount } from "./use-account";
import { PLAN_VIEW_ALL } from "./MobileTabBar";
import { newChatHref } from "../../lib/plan-builder/studio";
import { onTalkScreen, TALK_ENTRY_LABEL, TALK_HOME } from "../../lib/talk/entry";
import { useTalkEntry } from "./use-talk-entry";

/*
 * 왼쪽 메뉴 하나(시안 Main.dc.html — lovable 배치) — 대화·내 사업 화면(BusinessAppChrome)과 예전 문서 화면(PlanShell)이 같이 쓴다.
 * 256px(안쪽 8) · 로고 줄 32 → 계정 단추 240×32 → 메뉴 칸 240×32 r8 14px 아이콘 20(새 대화 · 검색 · 내 사업 · 손님 문의)
 * → '내 사업' 묶음(사업 → 목차) → 맨 아래 고객센터 카드 + 아바타(알림 점) · 받은 알림.
 * 대화를 쓸 수 있는 계정(지금은 운영자 — lib/talk/entry.ts)이면 메뉴 칸 맨 위에 '대화'(같은 칸 모양, 2026-12-04 사장님: "대화 기능도 API는 다 추가해 놓고 왜 없냐").
 * 예전 아래쪽 줄(약관·정책 · 고객센터 · 내 계정)은 프로필 메뉴(아바타·계정 단추)로 모았다 — 주소는 예전 그대로.
 */
export type RailActive = "new" | "chat" | "plans" | "info" | "support" | "me" | "inquiries" | "talk";

function activeFor(pathname: string, view: string | null): RailActive | undefined {
  if (onTalkScreen(pathname)) return "talk";
  if (pathname.startsWith("/plan/info")) return "info";
  if (pathname.startsWith("/plan/me")) return "me";
  if (pathname.startsWith("/plan/inquiries")) return "inquiries";
  if (pathname.startsWith("/account/support")) return "support";
  /* 첫 화면(/plan)은 큰 입력칸이 새 대화의 입구다 — '새 대화'를 켠다. 사업 카드만 보는 화면(view=all)은 '내 사업' */
  if (pathname === "/plan" || pathname === "/plan/") return view === PLAN_VIEW_ALL ? "plans" : "new";
  if (pathname.startsWith("/plan")) return "plans";
  return undefined;
}

/* 주소의 view(첫 화면 / 사업 카드만)를 따라간다 — useSearchParams 는 정적 빌드에서 Suspense 가 필요해 이 조각만 감싼다 */
function ViewWatcher({ onChange }: { onChange: (view: string | null) => void }) {
  const view = useSearchParams().get("view");
  useEffect(() => { onChange(view); }, [view, onChange]);
  return null;
}

export default function RailMenu({ active, children, documentToc }: { active?: RailActive; children?: ReactNode; documentToc?: DocumentToc }) {
  const pathname = usePathname() || "";
  const [view, setView] = useState<string | null>(null);
  /* 사업 대화 화면(chat)은 그 사업이 속한 '내 사업'을 켠다 */
  const picked = active ?? activeFor(pathname, view);
  const current = picked === "chat" ? "plans" : picked;
  /*
   * 로그인 여부는 로그인 전용 주소로 확인한다(사이트 머리말과 같은 곳). 확인하지 못했으면 직전 상태를 둔다.
   */
  const account = useAccount(pathname);
  /* 대화 입구(lib/talk/entry.ts) — 대화를 쓸 수 있는 계정(지금은 운영자)에게만 첫 줄 '대화'. 모르는 동안 · 손님은 그리지 않는다 */
  const talk = useTalkEntry(account);
  const here = (key: RailActive) => (current === key ? "page" as const : undefined);
  const loginNext = encodeURIComponent(pathname || "/plan");
  /* 손님 문의 — 답할 문의 수(로그인했을 때만 센다) */
  const inquiries = useInquiries(account?.authenticated === true);
  /* 사업 수 — 모르는 동안(null)은 손님 문의를 막지 않는다 */
  const [planCount, setPlanCount] = useState<number | null>(null);
  /* '내 사업'을 누르면 아래에 사업 목록이 나온다(다시 누르면 접힌다) — 이 기기에 기억한다 */
  /* 사업 목록은 Claude 의 '최근 항목'처럼 늘 펼쳐 두고, 묶음 제목 '사업'을 누르면 접힌다(2026-11-27 사장님) — 이 기기에 기억한다 */
  const [plansOpen, setPlansOpen] = useState(true);
  useEffect(() => { try { if (localStorage.getItem("oneulstart:rail-plans-shown") === "0") setPlansOpen(false); } catch { /* 펼친 채로 */ } }, []);
  const togglePlans = () => setPlansOpen(open => { try { localStorage.setItem("oneulstart:rail-plans-shown", open ? "0" : "1"); } catch { /* 이번 화면에서만 */ } return !open; });
  const openInquiries = inquiries.items ? unansweredCount(inquiries.items, inquiries.talk, inquiries.kakao) : 0;
  /* 손님 문의 닫힘 — 사업이 없거나 공개한 홈페이지가 없고 답할 문의도 없을 때. 세지 못한 동안(null)은 막지 않는다 */
  const inquiriesClosed = (planCount === 0 || inquiries.published === 0) && !openInquiries;
  /* 프로필 메뉴 — 위 계정 단추에서 열면 그 아래, 아래 아바타에서 열면 그 위에 */
  const [profile, setProfile] = useState<ProfileAnchor | null>(null);
  useEffect(() => { setProfile(null); }, [pathname]);
  const name = accountName(account);

  /* data-app-rail: 화면 로딩 표시(PlanLoading)가 메뉴 폭만큼 본문 가운데로 옮겨 가는 기준 */
  return <div className={menu.menu} data-app-rail>
    <Suspense fallback={null}><ViewWatcher onChange={setView} /></Suspense>
    <Link href="/" className={menu.brand} title="오늘창업 홈" aria-label="오늘창업 홈">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={menu.logoFull} src={DEFAULT_LOGO.src} alt="" width={DEFAULT_LOGO.width} height={DEFAULT_LOGO.height} />
    </Link>
    {/* 위쪽 계정 단추는 뺐다(2026-11-15 사장님) — 아래 동그라미 하나로 프로필 메뉴를 연다 */}
    <div className={menu.nav}>
      {talk?.open && <Link href={TALK_HOME} className={menu.item} title={TALK_ENTRY_LABEL} aria-current={here("talk")} data-talk-entry="">
        <MessageCircle aria-hidden="true" /><span>{TALK_ENTRY_LABEL}</span>
      </Link>}
      <Link href="/plan" className={menu.item} title="새 대화" aria-current={here("new")}>
        <SquarePen aria-hidden="true" /><span>새 대화</span>
      </Link>
      <Link href={`/plan?view=${PLAN_VIEW_ALL}`} className={menu.item} title="내 사업" aria-current={here("plans") && (pathname === "/plan" || pathname === "/plan/") ? "page" : undefined}>
        <LayoutGrid aria-hidden="true" /><span>내 사업</span>
      </Link>
      {/* 검색 · 손님 문의는 왼쪽 메뉴에서 뺐다(2026-11-15 사장님) — 손님 문의는 홈페이지를 공개한 사업의 유지보수 화면 '문의 접수'로 연다 */}
    </div>
    {/* 내 사업 묶음(사업 → 그 사업의 목차) */}
    <BusinessRailTree documentToc={documentToc} onPlanCount={setPlanCount} grouped open={plansOpen} onToggle={togglePlans} />
    {/* 예전 문서 화면이면 그 목차가 여기 붙는다 */}
    {children}
    <div className={menu.spring} />
    {/* 고객센터 안내 카드는 뺐다(2026-11-15 사장님: 새 대화 · 내 사업 둘만) — 고객센터는 프로필 메뉴와 오른쪽 아래 상담 단추에 있다 */}
    {account === null ? null : account.authenticated ? (
      <div className={menu.foot}>
        <button type="button" className={menu.footAvatar} aria-haspopup="dialog" aria-expanded={profile === "bottom"} aria-label={`프로필 메뉴 열기 (${account.email ?? "로그인됨"})${openInquiries ? ` · 답할 문의 ${openInquiries}건` : ""}`} onClick={() => setProfile(profile === "bottom" ? null : "bottom")}>
          <span className={menu.avatar} aria-hidden="true">{accountInitial(account)}{openInquiries ? <em>{openInquiries > 9 ? "9+" : openInquiries}</em> : null}</span><span className={menu.footName}>{name}</span><ChevronDown className={menu.footCaret} aria-hidden="true" />
        </button>
      </div>
    ) : (
      /* /account?next= 는 로그인 팝업이 받아 이 화면에서 연다 */
      <div className={menu.auth}>
        <a className={menu.login} href={`/account?next=${loginNext}`}>로그인<ChevronRight aria-hidden="true" /></a>
        <a className={menu.signup} href={`/account?mode=register&next=${loginNext}`}>회원가입<ChevronRight aria-hidden="true" /></a>
      </div>
    )}
    <ProfileMenu open={profile !== null} anchor={profile ?? "bottom"} onClose={() => setProfile(null)} account={account} unanswered={openInquiries} inquiriesClosed={inquiriesClosed} />
  </div>;
}
