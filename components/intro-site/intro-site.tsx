"use client";

/*
 * 새 소개 화면(첫 화면) — 참고 앱의 소개 사이트를 잰 값 그대로의 구조 · 순서 · 배치 · 크기(2026-12-04 실측, 표: lib/landing/intro-site-measured.json).
 * 스위치 뒤(lib/landing/intro-site.ts — 기본 꺼짐 · 운영자 또는 환경값). 꺼져 있으면 app/home-page.tsx 는 지금 첫 화면을 그대로 그린다.
 *   순서  머리줄(고정, 내리면 숨고 올리면 나옴 · 구간 색 따라 투명 → 흰 .78 → 검정 .62)
 *         → 첫 화면(영상 판 · 제목 2줄 · 부제 1줄 · 아래 화살표 — 단추 없음)
 *         → 소개(머리말 · 제목 2줄 · 단추 둘 · 흰 휴대폰 판 · 할 일 알약 띠)
 *         → 결과물(뒤판이 흐린 화면 + 어둡게 바뀜 · 글 → 화면 카드 · 출처 두 줄)
 *         → 요금과 질문(검정으로 넘어감 · 그림 → 제목 → 부제 → 타일 셋 → 자주 묻는 질문, 처음엔 다 접힘). 참고 앱의 알약 링크 셋 자리는 비운다 —
 *           우리 것은 이용약관 · 환불 · 개인정보 링크라 바닥글과 겹쳤다(2026-12-05 사장님). 법적 링크는 바닥글 하나에만 한 번씩.
 *         → 흰 판이 둥근 아래 모서리 + 큰 그림자로 끝나면 뒤에 고정된 마지막 시작 단추(큰 제목 · 검은 알약)가 드러난다
 *         → 그 아래 바닥글은 법정 바닥글(app/home-page.tsx — 로고 · 링크 · 사업자 정보 · ©) 하나뿐. 참고 앱 바닥의 로고 · © · 링크 2열은 이 바닥글이 맡는다
 *   글자색: 어두운 구간의 제목은 흰색(실측 — 스크롤 등장 효과 없음). 전역 :where(h1, h2, h3, h4) 글자색이 물려 오지 않게 .site 에서 inherit.
 *   참고 앱의 글 · 이름 · 캐릭터 · 그림 · 영상은 쓰지 않는다. 글은 우리 말, 첫 화면 영상은 우리 우주 영상, 휴대폰 · 카드 화면은 우리 앱을 합성 미리보기(가짜 AI)로 찍은 것.
 *   시작 단추(2026-12-25 사장님 "첫로딩부터 가입, 및 사용환경 … 쉽게 사용가능한지") — 누른 기기에서 실제로 시작되는 곳 하나로(lib/landing/app-download.ts startDoor):
 *     앱이 있는 기기(아이폰)는 가게 링크, 앱이 없는 기기(PC · Play 등록 전 안드로이드)는 웹 대화. PC 에는 앱 받기(App Store 단추 → QR 카드 실측 358 · r35 · QR 223)도 옆에 둔다.
 *   폭 — PC 도 휴대폰 틀(430px) 안에서 이 휴대폰 배치 그대로. 701px 부터의 넓은 배치는 휴대폰을 가로로 돌렸을 때만 쓰인다.
 *   언어 칩 KR(실측 칩 · 메뉴 값, 우리는 한국어 하나) · 사업자 · 약관 정보(/business-info — 참고 사이트의 '도움말 전체 보기' 자리).
 * 가격은 lib/payments/domain.ts 값을 그대로 쓴다(화면에 숫자를 적어 두지 않는다). 링크는 실제로 열리는 곳으로만.
 */
import { withIeyo } from "../../lib/josa";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Play, ReceiptText, Smartphone } from "lucide-react";
import { paidPrices } from "../../lib/marketing/new-customer-offers";
import { DOMAIN_PRODUCT_AMOUNT, HOMEPAGE_AI_FILL_DAILY_LIMIT, PLAN_FREE_DAILY_LIMIT } from "../../lib/payments/domain";
import { PPT_GENERATION_VERIFIED } from "../../lib/plan-builder/deck-availability";
import { PUBLIC_SAMPLE } from "../../lib/plan-builder/sample-id";
import { introLayerOpacity, type IntroTone } from "../../lib/landing/intro-site";
import { HOME_LOGO } from "../../lib/landing/home-logo";
import { APP_STORE_URL, DOWNLOAD_QR, startDoor, storeFor, type Device, type StartDoor } from "../../lib/landing/app-download";
import { TaskShowcase } from "../home-prompt-sections";
import { SPACE_VIDEO } from "../home-prompt-hero";
import { HeroLens } from "./hero-lens";
import styles from "./intro-site.module.css";
import { useBackLayer } from "../../lib/client/back-stack";

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
/* 예시의 주소 · 그림 · 이름은 PUBLIC_SAMPLE 한 곳 — 그림은 링크가 여는 그 예시를 찍은 것이다. 결과물 카드 그림은 흐린 뒤판에도 같이 쓴다(참고 사이트도 카드 영상을 크게 흐려 뒤판에 깐다) */

/* 머리줄 링크(넓은 화면 2개) · ☰ 메뉴(3줄) — 같은 쪽 구간으로 */
const NAV = [{ href: "#results", label: "결과물" }, { href: "#price", label: "요금" }];
/*
 * 이름 = 가는 곳(규칙 시험 scripts/site-check-doors.test.ts). 로그인 전에 열리는 자주 묻는 질문 · 도움말 화면은 없다(문의 화면의 자주 묻는 질문은 로그인 뒤) —
 * 그래서 사업자 · 약관 화면(/business-info)으로 가는 줄은 그 이름으로 둔다(2026-12-07 점검 C-59: '도움말'이라 적고 사업자 정보로 갔다)
 */
export const BUSINESS_INFO_LINK = { href: "/business-info", label: "사업자 · 약관 정보" } as const;
const MENU = [...NAV, BUSINESS_INFO_LINK];

type Faq = { q: string; a: ReactNode; links: Array<{ href: string; label: string; external?: boolean }> };
/** 이 화면을 연 기기 · Play 주소(서버가 사용자 에이전트 · 환경값으로 정해 준다 — app/page.tsx) */
type Stores = { device: Device; play: string | null };
/** 휴대폰 · 데스크톱 표시 — 휴대폰은 링크, PC 는 QR 카드(참고 앱 실측: 사용자 에이전트로 가른다) */
const onPhone = (device: Device) => device !== "desktop";

/*
 * QR 카드 — 실측(1440): 판 358 · 안쪽 38 30 41 · r35 · 흰 바탕 · 그림자 0 1px 24px rgba(0,0,0,.12) · QR 223 → 27 → 안내 14px(줄높이 19.6 · −0.14) → 14 → 가게 열기 링크(14px · 검정 .5 · 사이 4 8).
 * 머리줄: 단추 바로 아래(위 48 + 8) 가운데 · 닫힘 투명 · −8 → 열림 .16초. 가운데 가게 단추: 카드가 단추 왼쪽 −4 · 단추 가운데 높이에 겹쳐 뜬다. 바닥 단추: 대입(가게 단추 카드와 같게).
 * Esc · 바깥 누르기로 닫힌다.
 */
function QrCard({ id, play }: { id: string; play: string | null }) {
  return <div id={id} className={styles.qrPanel} role="dialog" aria-label="앱 받기 QR">
    <img className={styles.qr} src={DOWNLOAD_QR.src} width={DOWNLOAD_QR.size} height={DOWNLOAD_QR.size} alt="오늘창업 앱 받기 QR 코드" />
    <p className={styles.qrCaption}>휴대폰 카메라로 찍으면 앱을 받을 수 있어요.</p>
    <div className={styles.qrLinks}>
      <a className={styles.qrOpen} href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">App Store 열기</a>
      {play && <a className={styles.qrOpen} href={play} target="_blank" rel="noopener noreferrer">Play 스토어 열기</a>}
    </div>
  </div>;
}

/** 앱 받기 단추 하나 — 휴대폰: 가게 링크(새 창) · PC: 단추 → QR 카드. place 로 카드 자리를 고른다 */
function GetApp({ stores, store, place, className, children }: { stores: Stores; store?: "apple" | "play"; place: "top" | "store" | "bottom"; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = `intro-qr-${place}-${store ?? "device"}`;
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);
  if (onPhone(stores.device)) {
    const href = store === "play" ? stores.play ?? APP_STORE_URL : store === "apple" ? APP_STORE_URL : storeFor(stores.device, stores.play);
    return <a className={className} href={href} target="_blank" rel="noopener noreferrer" data-get-app={place}>{children}<span className={styles.srOnly}> (새 창)</span></a>;
  }
  return <div ref={root} className={styles.getApp} data-place={place} data-open={open || undefined}>
    <button type="button" className={className} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)} data-get-app={place}>{children}</button>
    <div className={styles.qrDrop} inert={!open}><QrCard id={id} play={stores.play} /></div>
  </div>;
}

/** 시작 단추 하나 — 웹에서 시작하는 기기는 대화로 바로, 앱이 있는 기기는 앱 받기(startDoor 가 정한다) */
function StartButton({ door, stores, place, className, children }: { door: StartDoor; stores: Stores; place: "top" | "store" | "bottom"; className: string; children?: ReactNode }) {
  if (door.kind === "store") return <GetApp stores={stores} place={place} className={className}>{children ?? door.label}</GetApp>;
  return <Link className={className} href={door.href} data-start-web={place}>{children ?? door.label}</Link>;
}

function useFaqs(door: StartDoor): Faq[] {
  const formats = PPT_GENERATION_VERIFIED ? "PDF·Word·PPT" : "PDF·Word";
  return [
    { q: "아이디어가 없거나 이미 사업 중이어도 되나요?", a: "네. 관심 있는 일, 해 본 일, 지금 사업에서 바꾸고 싶은 점을 이야기해 주세요. 사업자등록 없이도 사업안을 기획할 수 있어요.", links: [door.kind === "web" ? { href: door.href, label: "지금 시작하기" } : { href: door.href, label: "앱에서 시작하기", external: true }] },
    { q: "어디까지 무료이고, 언제 결제하나요?", a: <>대화와 사업 방향 정리, 사업계획서 작성과 {formats} 다운로드, 홈페이지를 만들고 고치고 공개하는 것이 모두 무료예요(로그인 필요). 사업계획서는 한 사람당 하루 {PLAN_FREE_DAILY_LIMIT}편까지 만들 수 있어요. 결제는 도메인 연결 같은 유료 상품을 신청할 때만 해요.{!PPT_GENERATION_VERIFIED && " PPT 자동 생성은 아직 준비 중이에요."} 취소·환불 기준은 화면 맨 아래에서 볼 수 있어요.</>, links: [{ href: PUBLIC_SAMPLE.href.plan, label: "예시 사업계획서" }] },
    { q: "완성한 내용을 그대로 제출해도 되나요?", a: "내용과 수치를 직접 확인한 뒤 사용해 주세요. 시장 조사나 전문가 검토를 대신하지 않으며, 지원사업 제출 적합성이나 사업 성공을 보장하지 않아요.", links: [{ href: "/ai-notice", label: "인공지능 이용 안내" }, { href: PUBLIC_SAMPLE.href.pdf, label: "완성 예시 PDF", external: true }] },
    { q: "홈페이지·사업자등록도 자동인가요?", a: <>사업계획서에 정리한 내용으로 홈페이지 초안을 자동 생성해요. 만들기·수정·공개는 무료이고, AI로 다시 채우기는 하루 {HOMEPAGE_AI_FILL_DAILY_LIMIT}번까지예요. 사업자등록·세무·계약이 자동으로 완료되는 서비스는 아니에요.</>, links: [{ href: PUBLIC_SAMPLE.href.homepage, label: "예시 홈페이지" }, { href: PUBLIC_SAMPLE.href.operations, label: "예시 유지보수" }] },
    { q: "홈페이지 주소(도메인) 비용은 따로 있나요?", a: <>홈페이지는 추가 비용 없이 무료 주소로 공개돼요. 이미 가진 도메인을 연결하면 1년 {withIeyo(won(DOMAIN_PRODUCT_AMOUNT))}. 도메인이 없으면 가비아 · 카페24 같은 등록 업체에서 직접 산 뒤 연결해요.</>, links: [] },
  ];
}

/** 접었다 펴는 질문 하나 — 처음엔 접힘. 펴면 › 가 90° 돌고 답 칸이 0 → 제 높이로(실측 .32s · .26s) */
function FaqItem({ faq, index }: { faq: Faq; index: number }) {
  const [open, setOpen] = useState(false);
  const id = `intro-faq-${index}`;
  return <li className={styles.faqItem}>
    <button type="button" className={styles.question} aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <span className={styles.questionText}>{faq.q}</span>
      <span className={styles.questionChevron} aria-hidden="true"><ChevronRight size={18} strokeWidth={2} /></span>
    </button>
    <div id={id} className={styles.panel} data-open={open || undefined} role="region" aria-label={faq.q} inert={!open}>
      <div className={styles.panelInner}>
        <p className={styles.answer}>{faq.a}</p>
        <div className={styles.answerLinks}>
          {faq.links.map(link => <a key={link.href} href={link.href} {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{link.label}{link.external ? <span className={styles.srOnly}> (새 창)</span> : null}<ChevronRight size={18} aria-hidden="true" /></a>)}
        </div>
      </div>
    </div>
  </li>;
}

/*
 * 언어 칩 — 실측: 26 높이 · 16/18px 500 · 흐리게 .6 · 꺾쇠 칸 26(18) → 메뉴 168 · r18 · 안쪽 8 · 칩 아래 12 · 그림자 0 1px 24px rgba(0,0,0,.12) · 줄 152 × 40 r12.
 * 우리는 한국어 하나 — 고른 줄에 ✓.
 */
function LangChip() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);
  return <div ref={root} className={styles.lang} data-open={open || undefined}>
    <button type="button" className={styles.chip} aria-expanded={open} aria-controls="intro-lang" aria-label="언어 · 한국어" onClick={() => setOpen(value => !value)}>KR<span className={styles.chipChevron} aria-hidden="true"><ChevronDown size={18} strokeWidth={2} /></span></button>
    <div id="intro-lang" className={styles.langMenu} role="menu" inert={!open}>
      <a className={styles.langItem} role="menuitemradio" aria-checked="true" href="/" onClick={event => { event.preventDefault(); setOpen(false); }}><span className={styles.langCode}>KR</span><span className={styles.langName}>한국어</span><Check size={16} aria-hidden="true" /></a>
    </div>
  </div>;
}

/** title — 첫 화면 큰 제목(어드민 문구 promptHome.title, 줄바꿈 = 제목 줄바꿈) · device · play — 앱 받기 단추가 갈 가게 */
export function IntroSite({ title, device = "desktop", play = null, webOpen = false, sells = false }: { title: string; device?: Device; play?: string | null; webOpen?: boolean; /** 홈페이지 제작 · 관리를 지금 파는지(서버가 정한다) */ sells?: boolean }) {
  const stores: Stores = { device, play };
  const door = startDoor(device, play, webOpen);
  const faqs = useFaqs(door);
  const [tone, setTone] = useState<IntroTone>("clear");
  const [hidden, setHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [spaceVideo, setSpaceVideo] = useState("");
  const menuRef = useRef(false);
  const topbar = useRef<HTMLElement>(null);
  const research = useRef<HTMLElement>(null);
  const price = useRef<HTMLElement>(null);
  const researchLayer = useRef<HTMLDivElement>(null);
  const priceLayer = useRef<HTMLDivElement>(null);

  /* 첫 화면 영상 — 지금 첫 화면과 같은 파일 · 같은 조건(움직임 줄이기 · 데이터 절약이면 정지 그림만) */
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (!reduced && !saveData) setSpaceVideo(window.innerWidth < 700 ? SPACE_VIDEO.narrow : SPACE_VIDEO.wide);
  }, []);

  /*
   * 스크롤 하나로 세 가지를 맞춘다 — 뒤판 색 층의 진하기(introLayerOpacity), 머리줄 바탕(그 아래 구간의 data-intro-tone),
   * 머리줄 숨김(내리면 숨고 조금이라도 올리면 나옴 · 맨 위 200 안 · 메뉴가 열려 있으면 숨기지 않음).
   */
  useEffect(() => {
    let frame = 0, lastY = window.scrollY;
    const apply = () => {
      frame = 0;
      const vh = window.innerHeight;
      for (const [section, layer] of [[research.current, researchLayer.current], [price.current, priceLayer.current]] as const) {
        if (section && layer) layer.style.opacity = introLayerOpacity(section.getBoundingClientRect().top, vh).toFixed(3);
      }
      const mid = (topbar.current?.offsetHeight ?? 68) / 2;
      let next: IntroTone = "light";
      for (const element of document.querySelectorAll<HTMLElement>("[data-intro-tone]")) {
        const box = element.getBoundingClientRect();
        if (box.top <= mid && box.bottom > mid) { next = element.dataset.introTone as IntroTone; break; }
      }
      setTone(next);
      const y = window.scrollY;
      if (y < 200 || menuRef.current || y < lastY - 4) setHidden(false);
      else if (y > lastY + 4) setHidden(true);
      if (Math.abs(y - lastY) > 4) lastY = y;
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(apply); };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) window.cancelAnimationFrame(frame); };
  }, []);

  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(menuOpen, () => setMenuOpen(false));
  /* ☰ — 열면 ✕ · 흰 판, Esc · 링크 누르면 닫힘 */
  useEffect(() => {
    menuRef.current = menuOpen;
    if (!menuOpen) return;
    setHidden(false);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const titleLines = title.split("\n");
  const toTop = () => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  return <div className={`${styles.site} plan-ui`} data-intro-site="">
    {/* 머리줄 — 지금 첫 화면의 머리말 대신. 알약은 시작 단추 하나(기기마다 시작되는 곳) */}
    <header ref={topbar} className={styles.topbar} data-tone={menuOpen ? "menu" : tone} data-hidden={hidden || undefined} data-intro-topbar="">
      <div className={styles.topbarColumn}>
        <a className={styles.logo} href="/" aria-label="오늘창업 처음으로" onClick={event => { event.preventDefault(); setMenuOpen(false); toTop(); }}>
          <img src={HOME_LOGO.src} width={HOME_LOGO.width} height={HOME_LOGO.height} alt="오늘창업" />
        </a>
        <nav className={styles.topbarNav} aria-label="소개 구간">
          {NAV.map(link => <a key={link.href} className={styles.topbarLink} href={link.href}>{link.label}</a>)}
          <StartButton door={door} stores={stores} place="top" className={styles.topbarPill}><span data-intro-start="">{door.label}</span></StartButton>
        </nav>
        <LangChip />
        <button type="button" className={styles.menuButton} aria-label={menuOpen ? "메뉴 닫기" : "메뉴 열기"} aria-expanded={menuOpen} aria-controls="intro-menu" onClick={() => setMenuOpen(value => !value)}>
          <span className={styles.menuIcon} aria-hidden="true"><span /><span /></span>
        </button>
      </div>
      <nav id="intro-menu" className={styles.menuPanel} data-open={menuOpen || undefined} aria-label="메뉴" inert={!menuOpen}>
        {MENU.map(link => <a key={link.href} className={styles.menuLink} href={link.href} onClick={() => setMenuOpen(false)}>{link.label}</a>)}
      </nav>
    </header>

    <div className={styles.stage}>
      <div className={styles.white}>
        <section className={styles.hero} data-intro-tone="clear" aria-labelledby="intro-hero-title">
          <div className={styles.heroFrame}>
            <video key={spaceVideo} className={styles.heroVideo} src={spaceVideo || undefined} poster={SPACE_VIDEO.poster} autoPlay muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} />
            {/* 누르고 끌면 블랙홀이 손가락을 따라 휘는 렌즈(WebGL) — 없거나 움직임 줄이기면 영상 그대로 */}
            <HeroLens poster={SPACE_VIDEO.poster} />
            <div className={styles.heroVeil} aria-hidden="true" />
            <div className={styles.heroText}>
              <h1 id="intro-hero-title" className={styles.heroTitle}>{titleLines.map((line, index) => <span key={index}>{line}{index < titleLines.length - 1 ? <br /> : null}</span>)}</h1>
              <p className={styles.heroSubtitle}>말하면 계획서부터 개업 준비까지</p>
            </div>
            <a className={styles.heroChevron} href="#intro" aria-label="아래로"><ChevronDown size={21} strokeWidth={2.2} aria-hidden="true" /></a>
            <p className={styles.heroCredit}>영상 NASA/JPL-Caltech/R. Hurt (IPAC)</p>
          </div>
        </section>

        <div className={styles.flow}>
          {/* 뒤판 — 흰 바탕 위에 흐린 결과물 화면 층 · 검정 층이 구간 위치에 따라 드러난다(introLayerOpacity) */}
          <div className={styles.backdrop} aria-hidden="true">
            <div ref={researchLayer} className={styles.backdropResearch} style={{ opacity: 0 }}>
              <img className={styles.backdropMedia} {...PUBLIC_SAMPLE.image.plan} alt="" loading="lazy" decoding="async" />
              <div className={styles.backdropDim} />
            </div>
            <div ref={priceLayer} className={styles.backdropPrice} style={{ opacity: 0 }} />
          </div>

          <section id="intro" className={styles.intro} data-intro-tone="light" aria-labelledby="intro-intro-title">
            <p className={styles.introEyebrow}>오늘창업</p>
            <h2 id="intro-intro-title" className={styles.introTitle}>계획부터 개업까지.<br />따로 찾지 않아도 돼요.</h2>
            {/* 가게 단추 — 실측: App Store → Play 순서. Play 는 등록 주소(NEXT_PUBLIC_PLAY_STORE_URL)가 있을 때만, 안드로이드에는 설치할 수 없는 App Store 를 두지 않는다. 앱이 없는 기기는 맨 앞에 [시작하기] */}
            <div className={styles.storeRow}>
              {door.kind === "web" && <StartButton door={door} stores={stores} place="store" className={`${styles.storeButton} ${styles.storeStart}`} />}
              {device !== "android" && <GetApp stores={stores} store="apple" place="store" className={styles.storeButton}><span className={styles.storeIcon} aria-hidden="true"><Smartphone /></span>App Store</GetApp>}
              {play && <GetApp stores={stores} store="play" place="store" className={styles.storeButton}><span className={styles.storeIcon} aria-hidden="true"><Play /></span>Google Play</GetApp>}
            </div>
            <TaskShowcase skin={{ root: styles.showcase, phoneWrap: styles.phoneStage, phone: styles.phone, screen: styles.screen, viewport: styles.pillViewport, track: styles.pillTrack, pill: styles.pill }} />
          </section>

          <section id="results" ref={research} className={styles.research} data-intro-tone="dark" aria-labelledby="intro-results-title">
            <div className={styles.researchInner}>
              <div className={styles.researchBox} aria-hidden="true">
                <div className={styles.researchCard}><img {...PUBLIC_SAMPLE.image.plan} alt="" loading="lazy" decoding="async" /></div>
              </div>
              <div className={styles.researchText}>
                <p className={styles.researchEyebrow}>결과물</p>
                <h2 id="intro-results-title" className={styles.researchTitle}>읽고, 고치고,<br />바로 쓰는 결과물</h2>
                <a className={styles.researchMore} href={PUBLIC_SAMPLE.href.plan}>예시 사업계획서 보기<ChevronRight size={18} strokeWidth={1.8} aria-hidden="true" /></a>
              </div>
              {/* 출처 줄은 researchInner 의 바로 아래 칸(grid-area: credit) — 글 묶음 안에 두면 칸이 먹지 않아 휴대폰에서 '예시 사업계획서 보기' 와 16px 겹쳤다 */}
              <p className={styles.researchCredit}>{PUBLIC_SAMPLE.name} <span>(예시)</span></p>
            </div>
          </section>

          <section id="price" ref={price} className={styles.price} data-intro-tone="dark" aria-labelledby="intro-price-title">
            <div className={styles.priceHead}>
              <span className={styles.priceIcon} aria-hidden="true"><ReceiptText strokeWidth={1.6} /></span>
              <h2 id="intro-price-title" className={styles.priceTitle}>사업계획서도 홈페이지도<br />무료예요</h2>
              <p className={styles.priceLead}>로그인하면 바로 만들 수 있어요.<br />사업계획서는 하루 {PLAN_FREE_DAILY_LIMIT}편까지예요.</p>
            </div>
            <div className={styles.tiles}>
              <a className={styles.tile} href={door.href} {...(door.kind === "store" ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                {/* 지금 앱 대화 화면(소개 휴대폰 판 속 '계획서' 장면을 찍은 것 — 다시 찍기: scripts/preview/shoot-sample-media.mts). 옛 talk/plan-answer 는 머리줄 가운데 알약이 있던 화면이라 쓰지 않는다 */}
                <span className={styles.tileVisual}><img src="/home-media/intro/price-tile-chat.webp" width={780} height={1585} alt="" loading="lazy" decoding="async" /></span>
                <span className={styles.tileFoot}><span className={styles.tileText}><span className={styles.tileLabel}>대화·사업 방향 정리</span><span className={styles.tileTitle}>무료<br />사업 방향 한 장까지</span></span><span className={styles.tileArrow} aria-hidden="true"><ArrowUpRight size={24} strokeWidth={2} /></span></span>
              </a>
              <a className={styles.tile} href={PUBLIC_SAMPLE.href.plan}>
                <span className={styles.tileVisual}><img {...PUBLIC_SAMPLE.image.planCard} alt="" loading="lazy" decoding="async" /></span>
                <span className={styles.tileFoot}><span className={styles.tileText}><span className={styles.tileLabel}>사업계획서</span><span className={styles.tileTitle}>무료<br />{PPT_GENERATION_VERIFIED ? "PDF·Word·PPT" : "PDF·Word"} 다운로드</span></span><span className={styles.tileArrow} aria-hidden="true"><ArrowUpRight size={24} strokeWidth={2} /></span></span>
              </a>
              <a className={styles.tile} href={PUBLIC_SAMPLE.href.homepage}>
                <span className={styles.tileVisual}><img {...PUBLIC_SAMPLE.image.homepage} alt="" loading="lazy" decoding="async" /></span>
                <span className={styles.tileFoot}><span className={styles.tileText}><span className={styles.tileLabel}>홈페이지</span><span className={styles.tileTitle}>무료<br />AI 채우기 하루 {HOMEPAGE_AI_FILL_DAILY_LIMIT}번</span></span><span className={styles.tileArrow} aria-hidden="true"><ArrowUpRight size={24} strokeWidth={2} /></span></span>
              </a>
            </div>
            {/* 돈을 내는 상품 — 지금 파는 것만(lib/marketing/new-customer-offers.ts). 값은 결제 상수 그대로 */}
            <h3 className={styles.paidTitle}>유료 상품</h3>
            <dl className={styles.paid}>{paidPrices(sells).map(item => <div key={item.name}><dt>{item.name}{" "}<small>{item.unit}</small></dt><dd>{won(item.amount)}</dd></div>)}</dl>
            <p className={styles.paidNote}>부가세 포함 · 도메인 연결은 이미 가진 도메인만</p>
            <div id="faq" className={styles.faq}>
              <div className={styles.faqHeader}><h2 className={styles.faqTitle}>자주 묻는 질문</h2><a className={styles.faqAll} href={BUSINESS_INFO_LINK.href}>{BUSINESS_INFO_LINK.label}<ChevronRight size={18} aria-hidden="true" /></a></div>
              <ul className={styles.faqList}>{faqs.map((faq, index) => <FaqItem key={faq.q} faq={faq} index={index} />)}</ul>
            </div>
          </section>
        </div>
      </div>
      {/* 바닥(흰 판 뒤 · sticky) — 흰 판이 끝나면 드러난다. 높이는 내용이 정한다 */}
      {/*
        * 마지막 시작 단추(실측: 큰 제목 + 검은 알약). 바닥글이 아니다 — 바닥글은 이 아래 법정 바닥글(app/home-page.tsx) 하나뿐(2026-12-05 사장님: "아래약관하고 다있는데 위에또 왜존재하는거야?").
        * 참고 앱은 여기 로고 · © · SNS · 링크 2열이 있지만, 같은 것이 바로 아래 법정 바닥글(로고 · 링크 · ©)에 있어 두 번 보이지 않게 뺐다. 앱 받기는 이 알약, 사업자 · 약관 정보는 머리줄 메뉴 · 자주 묻는 질문 머리의 링크.
        */}
      <section className={styles.bottom} aria-labelledby="intro-bottom-title">
        <h2 id="intro-bottom-title" className={styles.bottomTitle}>내 사업의 첫날,<br />오늘 시작해요</h2>
        <StartButton door={door} stores={stores} place="bottom" className={styles.bottomPill} />
      </section>
    </div>
  </div>;
}
