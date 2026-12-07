"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BRAINWAVE_CREDIT } from "../lib/landing/brainwave/catalog";
import { HOME_LOGO } from "../lib/landing/home-logo";
import type { RankedOpportunity } from "../lib/opportunity-engine";
import type { ProjectRecord } from "../lib/service-domain";
import { SiteHeader, SiteLogo, useSignedIn } from "../components/site-header";
import { HomePromptHero } from "../components/home-prompt-hero";
import { HomeClosing, HomePromptSections } from "../components/home-prompt-sections";
import { HomeCopyChrome } from "../components/home-copy-chrome";
import { IntroSite } from "../components/intro-site/intro-site";
import type { IntroSiteChoice } from "../lib/landing/intro-site";
import homeLanding from "../components/home-landing.module.css";
import { formatRoadAddress, LEGAL_PENDING_TEXT, mailOrderStatusLabels } from "../lib/platform-legal/domain";
import { ftcBusinessCheckUrl, type HomeFooterBusiness } from "../lib/platform-legal/footer";
import { SITE_COPY_FIELDS } from "../lib/site-copy/domain";
import { fetchWithTransientRetry } from "../lib/client/fetch-with-retry";
import { PHONE_FRAME_WIDE_HOME } from "../lib/client/phone-frame";
import { TALK_HOME } from "../lib/talk/entry";
import dynamic from "next/dynamic";

/*
 * 첫 화면(클라이언트 부분) — 메타·구조화 데이터는 서버 파일 app/page.tsx 가 붙인다.
 * 예전 결과물 화면(?view=project)은 문서·PPT 편집기·재무표 코드가 커서 그 주소일 때만 받는다(점검 r42-B 결정 2).
 * 받는 동안은 예전과 같은 '예전 결과물을 불러오고 있어요'를 보인다.
 */
const ProjectWorkspace = dynamic(() => import("./legacy-project-workspace"), {
  ssr: false,
  loading: () => <div role="status">예전 결과물을 불러오고 있어요.</div>,
});

type Screen = "home" | "start" | "project";

/*
 * 예전 흐름(진단·탐색·미리보기·계좌이체 결제·샘플)은 더 이상 열지 않는다.
 * 지금 서비스는 대화 탭(/plan/talk — TALK_HOME)으로 시작하고 카드로만 결제한다(약관 2026-10-05).
 * [시작하기]가 옛 대화 주소(/plan/chat — 서버가 옛 스튜디오로 보낸다)로 가면 앱의 대화 탭과 다른 두 번째 대화 화면이 열렸다(2026-12-07 사이트 점검 A-2).
 *   규칙 시험: scripts/rule-no-studio-links.test.ts
 * 그 화면 코드는 지웠고, 주소로 열 수 있는 것은 예전에 결제한 결과물(project)과 새 대화로 넘기는 start 뿐.
 */
const legacyStorageKeys = [
  "venture-current-screen",
  "venture-dna",
  "venture-selected-opportunity",
  "venture-sample-return",
  "venture-sample-view",
  "venture-conversation-draft",
  "venture-direct-plan-job",
];
const Header = SiteHeader;
const Logo = SiteLogo;

function Home({
  onStart,
  business,
  intro,
}: {
  onStart: () => void;
  business: HomeFooterBusiness | null;
  /** 새 소개 화면 스위치(app/page.tsx 가 정한다) — 꺼져 있으면 아래 지금 첫 화면 그대로 */
  intro: IntroSiteChoice;
}) {
  /*
   * 바닥글 사업자 정보 — 서버(app/page.tsx)가 읽어 첫 HTML 에 바로 그린다. 예전엔 화면이 뜬 뒤 운영 상태 API 를 따로 불러
   * 처음엔 안내 한 줄만 보였다(점검 2026-11-16). null 은 서버가 읽지 못한 것 — 사업자 정보 화면 링크를 보인다.
   * 빈 값은 /business-info 와 같은 말(LEGAL_PENDING_TEXT)로 적는다.
   */
  const ftcUrl = business ? ftcBusinessCheckUrl(business.businessRegistrationNumber) : null;
  /** 빈 값은 사업자 정보 화면과 같은 말로 */
  const legalValue = (value: string | null | undefined) => value?.trim() || LEGAL_PENDING_TEXT;
  /* 로그인했으면 첫 화면의 '로그인해도 이어져요'·'로그인·계정 복구'를 빼고, 머리말은 '내 사업'을 보인다 */
  const signedIn = useSignedIn();
  /*
   * 로그인한 사람은 소개 화면 대신 바로 내 사업(/plan)으로(lovable 처럼, 2026-11-02 사장님). 어드민 홈 편집 미리보기(iframe ?copyEdit=1)만 그대로 둔다.
   * 새 소개 화면을 살펴보는 운영자(intro.keepSignedIn)도 그대로 둔다.
   */
  const router = useRouter();
  useEffect(() => {
    if (signedIn !== true || intro.keepSignedIn || new URL(window.location.href).searchParams.get("copyEdit") === "1") return;
    router.replace("/plan");
  }, [signedIn, router, intro.keepSignedIn]);
  /* 새 소개 화면이 남긴 '첫 화면 넓게' 표시(lib/client/phone-frame.ts)는 지금 첫 화면이 보이면 지운다 — 다음에 열 때 다시 휴대폰 틀 */
  useEffect(() => {
    if (intro.on) return;
    try { window.sessionStorage.removeItem(PHONE_FRAME_WIDE_HOME); } catch { /* 저장소를 못 쓰면 그대로 */ }
  }, [intro.on]);
  /*
   * 어드민이 고친 홈 문구(/admin/homepage). 코드의 기본 문구로 먼저 그려지고,
   * 오버라이드가 오면 바꿔 끼운다 — 실패하면 그냥 기본 문구다.
   */
  const [siteCopy, setSiteCopy] = useState<{ texts: Record<string, string>; hidden: string[] }>({ texts: {}, hidden: [] });
  useEffect(() => {
    fetch("/api/site-copy", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { texts?: Record<string, string>; hidden?: string[] }) => { if (j && typeof j === "object") setSiteCopy({ texts: j.texts ?? {}, hidden: j.hidden ?? [] }); })
      .catch(() => {});
  }, []);
  /*
   * 어드민 편집 미리보기(/admin/homepage 의 iframe, ?copyEdit=1) — 저장 전 초안을 받아 바로 그리고,
   * 섹션 테두리(HomeCopyChrome)를 얹어 누르면 어드민 쪽 입력칸으로 간다.
   * 예전엔 이 연결이 빠져 있어 미리보기가 저장 전에는 바뀌지 않고 눌러도 아무 일이 없었다.
   */
  const [copyEdit, setCopyEdit] = useState(false);
  const [copySelected, setCopySelected] = useState<string | null>(null);
  useEffect(() => {
    if (window.parent === window || new URL(window.location.href).searchParams.get("copyEdit") !== "1") return;
    setCopyEdit(true);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as { type?: string; id?: string; texts?: Record<string, string>; hidden?: string[] } | null;
      if (data?.type === "sc-draft") setSiteCopy({ texts: data.texts ?? {}, hidden: data.hidden ?? [] });
      if (data?.type === "sc-selected" && data.id) {
        setCopySelected(data.id);
        document.querySelector(`[data-sc-section="${data.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "sc-ready" }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  /*
   * 상단 서리(점진 블러): 맨 위에서는 헤더가 투명하고, 내려가면 헤더 뒤가 밝게 흐려진다.
   * 세기는 스크롤 0~120px 구간에서 0→1로 오르는 --frost 하나로 정한다(home-landing.module.css).
   */
  const headerShell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = headerShell.current;
    if (!shell) return;
    let frame = 0;
    let lastY = window.scrollY;
    const apply = () => {
      frame = 0;
      /* 우주 첫 화면(data-home-space) 위에서는 머리말이 투명·흰 글자다 — 그 아래 끝이 머리말(64px)에 닿기 전 120px 동안 밝은 띠로 바뀐다 */
      const space = document.querySelector<HTMLElement>("[data-home-space]");
      const frost = space ? 1 - (space.getBoundingClientRect().bottom - 64) / 120 : window.scrollY / 120;
      shell.style.setProperty("--frost", Math.min(1, Math.max(0, frost)).toFixed(3));
      /*
       * 내려 읽는 동안은 머리말이 위로 숨고, 조금이라도 올리면 다시 나온다(2026-12-04 참고 사이트 구조 — 실측 기록 3장).
       * 맨 위 200px 안 · 메뉴가 열려 있을 때 · 머리말 안에 커서가 있을 때는 숨기지 않는다.
       */
      const y = window.scrollY;
      const busy = !!shell.querySelector('[aria-expanded="true"]') || shell.contains(document.activeElement);
      if (y < 200 || busy || y < lastY - 4) delete shell.dataset.hidden;
      else if (y > lastY + 4) shell.dataset.hidden = "";
      if (Math.abs(y - lastY) > 4) lastY = y;
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(apply); };
    /* 숨은 머리말로 키보드 초점이 들어가면 바로 보인다 */
    const onFocus = () => { delete shell.dataset.hidden; };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    shell.addEventListener("focusin", onFocus);
    return () => { window.removeEventListener("scroll", onScroll); shell.removeEventListener("focusin", onFocus); if (frame) window.cancelAnimationFrame(frame); };
  }, []);
  /* 기본 문구는 lib/site-copy/domain.ts 의 def 와 같다 — 어드민이 고친 값이 있으면 그것으로 */
  const copyDefault = (id: string) => SITE_COPY_FIELDS.find((field) => field.id === id)?.def ?? "";
  const sc = (id: string) => siteCopy.texts[id] ?? copyDefault(id);
  /** \n 을 <br/> 로 */
  const scBr = (id: string) => sc(id).split("\n").map((line, i, all) => <Fragment key={i}>{line}{i < all.length - 1 ? <br /> : null}</Fragment>);

  /*
   * 2026-12-04 참고 사이트 구조 — 머리말과 본문을 한 장의 판(.sheet, 바탕은 .page 바탕을 그대로 물려받음)에 올리고,
   * 판이 둥근 아래 모서리로 끝나면 그 뒤에 깔려 있던 마지막 시작 단추(HomeClosing)가 드러난다. 바닥글(법정 표기)은 그 아래 그대로.
   * 예전 검정 첫 화면(HomeOpening·HomeServiceOverview)은 여기서 그리지 않는다(다른 시험 화면이 아직 쓴다).
   */
  /*
   * 푸터 — 가는 선으로 나눈 세 구획.
   * ① 로고와 안내 링크 ② 상세(사업자 정보 항목표 · 이용 안내 · 디자인 출처) ③ 저작권 줄.
   * 상세는 처음부터 펼쳐 둔다 — 사업자 법정 표기(전자상거래법 제10조)는 눌러야 보이는 자리에 두지 않는다(점검 2026-11-16).
   * 디자인이 어떻게 바뀌어도 지우지 않는다. 새 소개 화면(스위치)에서도 같은 바닥글을 그 아래에 그대로 둔다.
   */
  const legalFooter = (
      <footer className="home-footer">
        <div className="home-footer-head">
          <Logo logo={HOME_LOGO} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
          <nav aria-label="하단 안내">
            {/* 마이알고리즘 — 오늘창업 안의 기능(코드·배포는 따로, wonderbest23/myalgo). 주소 /myalgo 는 그쪽 워커가 받는다 */}
            <a href="/myalgo">마이알고리즘</a>
            <a href="/business-info">사업자·통신판매 정보</a>
            <a href="/privacy">개인정보처리방침</a>
            <a href="/ai-notice">인공지능·국외 처리</a>
            <a href="/terms">이용약관</a>
            <a href="/refund">취소·환불 기준</a>
            {signedIn === true ? null : <a href="/account">로그인·계정 복구</a>}
          </nav>
        </div>
        <details className="home-footer-details" open>
          <summary>
            <span>사업자 정보 · 이용 안내</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </summary>
          <div className="home-footer-body">
            <div aria-labelledby="footer-business-heading">
              <strong className="home-footer-title" id="footer-business-heading">사업자 정보</strong>
              {business ? (
                <dl className="home-footer-info">
                  <dt>상호</dt><dd>{legalValue(business.operatorName)}</dd>
                  <dt>대표</dt><dd>{legalValue(business.representativeName)}</dd>
                  <dt>사업자등록번호</dt><dd>{legalValue(business.businessRegistrationNumber)}{ftcUrl ? <> · <a href={ftcUrl} target="_blank" rel="noopener noreferrer">사업자정보 확인</a></> : null}</dd>
                  {/* 상태 문구가 '통신판매업 신고 완료'처럼 항목명을 되풀이하므로 값에서는 뗀다 */}
                  <dt>통신판매업</dt><dd>{(mailOrderStatusLabels[business.mailOrderStatus] ?? mailOrderStatusLabels.preparing).replace(/^통신판매업\s*/, "")}{business.mailOrderSalesNumber ? ` · ${business.mailOrderSalesNumber}` : ""}</dd>
                  <dt>주소</dt><dd>{legalValue(formatRoadAddress(business.businessAddress))}</dd>
                  {business.supportPhone && <><dt>전화</dt><dd><a href={`tel:${business.supportPhone.replace(/[^\d+]/g, "")}`}>{business.supportPhone}</a></dd></>}
                  {business.supportEmail && <><dt>이메일</dt><dd><a href={`mailto:${business.supportEmail}`}>{business.supportEmail}</a></dd></>}
                  <dt>사이트</dt><dd>{legalValue(business.internetDomainName)}</dd>
                  <dt>호스팅</dt><dd>{legalValue(business.hostingProvider)}</dd>
                </dl>
              ) : (
                <p className="home-footer-empty">사업자 정보를 불러오지 못했어요. <a href="/business-info">사업자 정보 보기</a></p>
              )}
            </div>
            <div aria-labelledby="footer-notes-heading">
              <strong className="home-footer-title" id="footer-notes-heading">이용 안내</strong>
              <ul className="home-footer-notes">
                <li>인공지능 생성 내용은 반드시 원문과 현장 자료로 확인해 주세요.</li>
                <li>사진과 화면 예시는 AI로 만든 브랜드 이미지와 가상 사업 예시이며 실제 고객이나 실적이 아니에요.</li>
                <li>전체 문서 생성과 파일 내려받기는 결제 후 이용할 수 있어요.</li>
              </ul>
            </div>
            <p className="home-footer-credits">
              {/* 화면 골격 값(Neuros Lite, CC BY 4.0)과 홈페이지 틀(Brainwave)은 지금도 쓰고 있어 출처 표기는 남긴다 */}
              디자인 출처 · BRIX Templates의 ‘Website Wireframes UI Kit’ · Khoa(JAK)의 ‘Neuros Lite’ · <a href={BRAINWAVE_CREDIT.url} target="_blank" rel="noopener noreferrer">{BRAINWAVE_CREDIT.text}</a> · <a href="https://creativecommons.org/licenses/by/4.0/deed.ko" target="_blank" rel="noopener noreferrer">저작자표시 4.0 국제 라이선스(CC BY 4.0)</a>
            </p>
          </div>
        </details>
        <div className="home-footer-legal">
          <small>© 2026 오늘창업</small>
        </div>
      </footer>
  );

  /* 새 소개 화면(참고 앱 소개 사이트 실측판) — 스위치가 켜졌을 때만. 제목은 같은 어드민 문구, 바닥글은 같은 법정 바닥글 */
  if (intro.on) return (
    <main className={homeLanding.page}>
      <IntroSite title={sc("promptHome.title")} device={intro.device} play={intro.play ?? null} />
      {legalFooter}
    </main>
  );

  return (
    <main className={homeLanding.page}>
      <div className={homeLanding.sheet}>
        <div className={homeLanding.headerShell} ref={headerShell}>
          <Header homeNav logo={HOME_LOGO} onStart={onStart} onHome={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
        </div>
        <div className={homeLanding.content}>
          <HomePromptHero title={sc("promptHome.title")} subtitle={scBr("promptHome.subtitle")} hidden={siteCopy.hidden} signedIn={signedIn} />
          <HomePromptSections signedIn={signedIn} />
        </div>
      </div>
      <div className={homeLanding.reveal}>
        <HomeClosing />
      </div>
      {copyEdit ? <HomeCopyChrome hidden={siteCopy.hidden} selected={copySelected} /> : null}

      {legalFooter}
    </main>
  );
}

const INTRO_OFF: IntroSiteChoice = { on: false, keepSignedIn: false };

export default function HomePage({ business = null, intro = INTRO_OFF }: { business?: HomeFooterBusiness | null; intro?: IntroSiteChoice }) {
  const router = useRouter();
  const [screen, setScreen] = useState<Screen>("home");
  const [selectedProject, setSelectedProject] = useState<RankedOpportunity | null>(null);
  const [serverProject, setServerProject] = useState<ProjectRecord | null>(null);

  const navigate = useCallback((next: Screen, options?: { replace?: boolean; projectId?: string }) => {
    const url = new URL(window.location.href);
    if (next === "home") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    if (next === "project" && options?.projectId) url.searchParams.set("project", options.projectId);
    else url.searchParams.delete("project");
    const method = options?.replace ? "replaceState" : "pushState";
    window.history[method]({ screen: next }, "", `${url.pathname}${url.search}${url.hash}`);
    setScreen(next);
  }, []);

  useEffect(() => {
    // 예전 흐름이 남긴 기기 저장값 — 더 읽지 않으니 지운다
    for (const key of legacyStorageKeys) window.localStorage.removeItem(key);
    const screenFromLocation = (): Screen => {
      const requested = new URL(window.location.href).searchParams.get("view");
      return requested === "start" || requested === "project" ? requested : "home";
    };
    const initial = screenFromLocation();
    const url = new URL(window.location.href);
    // 지워진 예전 화면 주소(?view=explore 등)로 들어오면 주소도 첫 화면으로 정리한다
    if (initial === "home") url.searchParams.delete("view");
    window.history.replaceState({ screen: initial }, "", `${url.pathname}${url.search}${url.hash}`);
    setScreen(initial);
    const handlePopState = () => setScreen(screenFromLocation());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const currentUrl = new URL(window.location.href);
    if (currentUrl.searchParams.get("view") !== "project") return;
    const linkedProjectId = currentUrl.searchParams.get("project");
    const projectId = linkedProjectId ?? window.localStorage.getItem("venture-project-id");
    if (!projectId) {
      navigate("start", { replace: true });
      return;
    }
    void fetchWithTransientRetry(`/api/projects/${projectId}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("저장된 프로젝트를 불러오지 못했습니다.");
        return response.json();
      })
      .then((payload: { project: ProjectRecord }) => {
        setServerProject(payload.project);
        setSelectedProject(payload.project.opportunity as unknown as RankedOpportunity);
        window.localStorage.setItem("venture-project-id", payload.project.id);
        navigate("project", { replace: true, projectId: payload.project.id });
      })
      .catch(() => {
        if (!linkedProjectId) window.localStorage.removeItem("venture-project-id");
        navigate("start", { replace: true });
      });
  }, [navigate]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (screen === "start") router.replace(TALK_HOME);
  }, [screen, router]);

  if (screen === "start") return <div role="status">사업 기획 대화를 열고 있어요.</div>;
  if (screen === "project") {
    if (selectedProject) return <ProjectWorkspace opportunity={selectedProject} serverProject={serverProject} setServerProject={setServerProject} onHome={() => navigate("home")} />;
    return <div role="status">예전 결과물을 불러오고 있어요.</div>;
  }
  // 새 기획은 대화로 시작하고, 이미 작성한 예전 결과물 경로(?view=project)는 유지한다.
  return <Home business={business} intro={intro} onStart={() => router.push(TALK_HOME)} />;
}
