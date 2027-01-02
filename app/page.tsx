import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import HomePage from "./home-page";
import { getAuthenticatedUser } from "../lib/account-auth";
import { isEditorPreviewAccount } from "../lib/landing/editor-preview";
import { deviceOf, isAppRequest, playStoreUrl, webAppOnlyEnabled } from "../lib/landing/app-download";
import { INTRO_SITE_PREVIEW_COOKIE, introSiteChoice, introSiteEnabled, type IntroSiteChoice } from "../lib/landing/intro-site";
import { homepageWorkOpen } from "../lib/payments/homepage-work-orders";
import { getPlatformLegalSettings } from "../lib/platform-legal/repository";
import { homeFooterBusiness, type HomeFooterBusiness } from "../lib/platform-legal/footer";
import { syntheticPreviewEnabled } from "../lib/synthetic-preview";

/*
 * 첫 화면 — 서버 파일은 대표 주소(canonical)·구조화 데이터만 붙이고, 화면은 app/home-page.tsx(클라이언트)가 그린다.
 * 대표 주소는 루트 layout 에 두지 않는다(아래 모든 화면이 물려받아 홈을 가리키게 된다) — 첫 화면에만 둔다.
 * www.oneulstart.com·?… 주소로 열려도 검색에는 https://oneulstart.com/ 하나로 잡히게 한다(점검 r42-B 결정 4).
 * 제목·설명·공유 카드는 layout 의 기본값(홈 문구)을 그대로 쓴다.
 * 바닥글 사업자 정보는 여기서 읽어 첫 HTML 에 바로 그린다(사업자 정보 화면 /business-info 와 같은 운영 설정, 같은 force-dynamic).
 * 운영자가 어드민에서 고친 값이 바로 보이게 요청마다 읽는다 — 미리 구워 두면 빌드 때 값(운영 변수 없음)이 박힌다.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  alternates: { canonical: "https://oneulstart.com/" },
};

/* 검색에 오늘창업이 어떤 곳인지 알리는 Organization — 사업자 정보처럼 바뀔 수 있는 값은 넣지 않는다 */
const ORGANIZATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "오늘창업",
  url: "https://oneulstart.com/",
  logo: "https://oneulstart.com/icon.png",
};

async function footerBusiness(): Promise<HomeFooterBusiness | null> {
  try {
    return homeFooterBusiness(await getPlatformLegalSettings());
  } catch {
    return null; // 읽지 못하면 바닥글이 '사업자 정보 보기' 링크를 보인다
  }
}

/*
 * 새 소개 화면 스위치(lib/landing/intro-site.ts) — 꺼져 있으면(기본) 로그인을 읽지도 않고 지금 첫 화면 그대로.
 * 켜졌을 때만 운영자인지 본다. 합성 미리보기의 시험 쿠키(syn_intro=1)는 운영에서 보지 않는다.
 * 웹은 앱으로만(WEB_APP_ONLY)이 켜지면 웹 브라우저는 모두 이 화면(앱 내려받기). 앱 안은 언제나 지금 첫 화면.
 */
async function introSite(): Promise<IntroSiteChoice> {
  const off = { on: false, keepSignedIn: false };
  try {
    const preview = syntheticPreviewEnabled() && (await cookies()).get(INTRO_SITE_PREVIEW_COOKIE)?.value === "1";
    if (!preview && !introSiteEnabled() && !webAppOnlyEnabled()) return off;
    const userAgent = (await headers()).get("user-agent");
    const inApp = isAppRequest(userAgent);
    // 운영자 판별은 그것이 결과를 바꿀 때만(미리보기 · 웹은 앱으로만 · 앱 안이면 묻지 않는다)
    const user = preview || inApp || webAppOnlyEnabled() ? null : await getAuthenticatedUser().catch(() => null);
    const choice = introSiteChoice({ operator: isEditorPreviewAccount(user?.email), preview, inApp });
    return { ...choice, device: deviceOf(userAgent), play: playStoreUrl(), webOpen: !webAppOnlyEnabled() };
  } catch {
    return off;
  }
}

export default async function Page() {
  const [business, intro, agent] = await Promise.all([footerBusiness(), introSite(), headers()]);
  /* 요금에 홈페이지 제작 · 관리를 넣을지 — 파는 날(요청마다 본다)부터, 앱 밖에서만 */
  const sells = homepageWorkOpen() && !isAppRequest(agent.get("user-agent"));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORGANIZATION_JSON_LD) }} />
      <HomePage business={business} intro={intro} sells={sells} />
    </>
  );
}
