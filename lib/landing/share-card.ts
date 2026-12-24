import type { Metadata } from "next";
import { BUSINESS_TEMPLATE_PROFILES } from "./brainwave/business-content";
import { isFallbackSubheadline, isPlaceholderPhoto, type LandingDraft } from "./domain";
import { PHOTO_SLOTS } from "./photo-library";
import { aiPhotoShown, isStockPhoto } from "./photo-mix";
import { LANDING_THEMES } from "./themes";

/*
 * 공개 홈페이지를 카카오톡·문자·인스타그램에 붙였을 때 뜨는 미리보기 카드.
 *
 * 사장님이 첫 손님에게 보내는 건 대개 카톡 링크다. 카드가 없으면 주소만 덩그러니 보여
 * 누르기 전부터 수상해 보인다 — 가게 이름, 한 줄 소개, 첫 화면 사진이 뜨게 한다.
 * 사진 주소는 절대 주소여야 카톡이 가져간다(metadataBase = 지금 들어온 주소).
 */

export const SHARE_FALLBACK_ORIGIN = "https://oneulstart.com";

const clip = (value: string, max: number) => {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** 들어온 요청의 주소(연결한 도메인 포함). 알 수 없으면 오늘창업 주소 */
export function shareOrigin(host: string | null | undefined, proto: string | null | undefined): string {
  const name = (host ?? "").split(",")[0].trim().toLowerCase();
  if (!/^[a-z0-9.-]+(:\d+)?$/.test(name) || !name.includes(".") && !name.startsWith("localhost")) return SHARE_FALLBACK_ORIGIN;
  const scheme = (proto ?? "").split(",")[0].trim() === "http" && name.startsWith("localhost") ? "http" : "https";
  return `${scheme}://${name}`;
}

/** 첫 화면 한 줄 소개 — 디자인 페이지는 이름 아래 글, 없으면 부제 */
function shareTagline(config: LandingDraft): string {
  const bw = config.pageData?.brainwave;
  const id = bw ? BUSINESS_TEMPLATE_PROFILES[bw.page]?.description : undefined;
  const tagline = id ? bw?.texts[id]?.trim() : "";
  return tagline || config.subheadline;
}

/**
 * 카드 사진 — 첫 화면 사진, 없으면 페이지의 다른 사진. 템플릿 견본 사진은 쓰지 않는다.
 * AI 사진이 보이는 페이지에서는 대표 사진 칸(heroImageUrl)에 남은 고정 사진도 쓰지 않는다 — 대표 사진만 못 만든 페이지는 첫 화면의 고정 사진을 숨기는데(photo-mix.ts),
 * 그 칸에는 같은 고정 사진이 남아 카톡 카드에만 사업과 다른 사진이 떴다. 그때는 보이는 다른 사진(AI 사진 · 사장님 사진)을 쓴다.
 */
export function shareImage(config: LandingDraft): string | null {
  const bw = config.pageData?.brainwave;
  const hidden = new Set(bw?.hidden ?? []);
  const usable = (url: string | undefined): url is string => Boolean(url && url.trim() && !isPlaceholderPhoto(url.trim()));
  const hero = bw ? PHOTO_SLOTS[bw.page]?.hero : undefined;
  const candidates = [
    hero && !hidden.has(hero) ? bw?.images[hero] : undefined,
    aiPhotoShown(config.pageData) && isStockPhoto(config.heroImageUrl) ? undefined : config.heroImageUrl,
    ...Object.entries(bw?.images ?? {}).filter(([id]) => !hidden.has(id)).map(([, url]) => url),
  ];
  const url = candidates.find(usable)?.trim();
  if (!url) return null;
  // 업종 사진(Unsplash)은 카톡 카드 비율(1.91:1)로 잘라 받는다
  if (url.startsWith("https://images.unsplash.com/")) {
    const next = new URL(url);
    next.searchParams.set("w", "1200");
    next.searchParams.set("h", "630");
    next.searchParams.set("fit", "crop");
    return next.toString();
  }
  return url;
}

/*
 * 사진이 없는 홈페이지의 카드 그림(2026-11-20) — 꽃집·공방·온라인 판매처럼 업종 사진을 깔지 않는 사업은 사장님이 사진을 올리기 전까지
 * 카톡 카드에 그림이 없어 주소와 글만 떴다. 그때는 가게 이름과 한 줄 소개를 적은 그림을 서버가 그려 준다(app/api/public/share-card).
 * 색은 홈페이지에서 고른 분위기(없으면 강조색)를 따른다. 주소 끝의 v 는 이름·소개·색이 바뀌면 달라져, 카톡이 옛 그림을 붙들지 않게 한다.
 */
export const SHARE_CARD_SIZE = { width: 1200, height: 630 } as const;

export function shareCardView(config: LandingDraft): { name: string; tagline: string; ink: string; accent: string; paper: string } {
  const name = clip(config.businessName, 24);
  const raw = shareTagline(config).trim();
  const theme = LANDING_THEMES.find((item) => item.id === config.pageData?.theme)?.tokens;
  return {
    name,
    tagline: raw && raw !== config.businessName.trim() ? clip(raw, 56) : "",
    ink: theme?.ink ?? "#1c1c1c",
    accent: theme?.accent ?? config.accentColor,
    paper: theme?.paper ?? "#ffffff",
  };
}

export function shareCardPath(config: LandingDraft): string {
  const view = shareCardView(config);
  let sum = 0;
  for (const ch of `${view.name}|${view.tagline}|${view.accent}|${view.paper}`) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) % 2147483647;
  return `/api/public/share-card/${encodeURIComponent(config.slug)}?v=${sum.toString(36)}`;
}

/*
 * 대표 주소(canonical) — 같은 홈페이지가 ?뒤에 붙은 값·www 주소로도 열려 검색에 여러 개로 잡히지 않게 한 주소를 알린다(점검 r42-B).
 * www.oneulstart.com 은 oneulstart.com 으로 모은다. 연결한 내 도메인은 들어온 그 도메인 그대로(그 주소가 손님에게 알린 주소다).
 */
export function landingCanonicalUrl(origin: string, path: string): string {
  const base = origin === "https://www.oneulstart.com" ? SHARE_FALLBACK_ORIGIN : origin;
  return `${base}${path}`;
}

/** cardOrigin — 그려 주는 카드 그림을 받을 주소. 연결한 내 도메인에서는 오늘창업 주소로 받는다(그림 주소는 오늘창업 서버에 있다) */
export function landingShareMetadata(config: LandingDraft, origin: string, path = "/", cardOrigin = origin): Metadata {
  const name = config.businessName.trim();
  const tagline = shareTagline(config);
  const lead = config.headline.trim() && config.headline.trim() !== name ? config.headline.trim() : tagline;
  const title = clip(lead ? `${name} | ${lead}` : name, 70);
  /*
   * 첫 화면 제목이 비었거나 가게 이름과 같으면 제목이 '가게 이름 | 한 줄 소개'라, 설명까지 한 줄 소개면 같은 문장이 두 번 보였다.
   * 그때는 설명을 첫 화면 부제목으로 — 부제목도 없거나 같으면 지금처럼 한 줄 소개(대표 결정 r41).
   * 부제목이 계획서 내용이 모자라 채운 자동 문장('고객을 위한 서비스입니다.' 등)이면 바꾸지 않는다 — 사장님·AI가 쓴 문장일 때만(대표 결정 r41-2).
   */
  const subheadline = config.subheadline.trim();
  const repeated = !!tagline && lead === tagline;
  const written = !!subheadline && subheadline !== tagline && !isFallbackSubheadline(subheadline);
  const description = clip(repeated && written ? subheadline : tagline || config.subheadline, 150);
  const photo = shareImage(config);
  // 사진이 없으면 이름과 소개를 적은 카드 그림 — 주소(slug)가 아직 없는 초안은 그림 없이
  const image = photo ?? (config.slug ? `${cardOrigin}${shareCardPath(config)}` : null);
  const sized = !photo || photo.startsWith("https://images.unsplash.com/") ? SHARE_CARD_SIZE : {};
  const images = image ? [{ url: image, ...sized, alt: name }] : undefined;
  const url = landingCanonicalUrl(origin, path);
  return {
    metadataBase: new URL(origin),
    title,
    description,
    robots: { index: true, follow: true },
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: name, locale: "ko_KR", title, description, url, ...(images ? { images } : {}) },
    twitter: { card: image ? "summary_large_image" : "summary", title, description, ...(image ? { images: [image] } : {}) },
  };
}
