import { z } from "zod";
import { landingContactSchema } from "./contact-method";
import {
  createLandingPageData,
  landingPageDataSchema,
  type LandingPageData,
} from "./page-data";

const shortText = z.string().trim().min(1).max(120);
const LANDING_EMAIL_MESSAGE = "사업자 이메일 형식을 확인해 주세요 (예: hello@mybusiness.kr)";
const bodyText = z.string().trim().min(1).max(1000);
const landingImage = z.string().trim().max(900_000).refine(
  (value) => !value || /^https:\/\//.test(value) || /^data:image\/(?:png|jpeg|webp);base64,/.test(value),
  "이미지는 https 주소 또는 업로드한 이미지여야 합니다.",
);

export const landingTemplateIds = [
  "service",
  "local",
  "product",
  "class",
  "tech",
  "creator",
  "wellness",
  "editorial",
] as const;
export type LandingTemplateId = (typeof landingTemplateIds)[number];

export const landingDraftSchema = z.object({
  /* 안내 문구는 화면 칸 아래에 그대로 보인다 — 무엇을 고치면 되는지 이유별로(landingSlugIssue) */
  slug: z.string().trim().toLowerCase().superRefine((value, context) => {
    const issue = landingSlugIssue(value);
    if (issue) context.addIssue({ code: "custom", message: issue });
  }),
  businessName: shortText,
  pageMode: z.enum(["lead_validation", "transaction"]).default("lead_validation"),
  templateId: z.enum(landingTemplateIds).default("service"),
  leadCaptureEnabled: z.boolean().default(true),
  logoImageUrl: landingImage.default(""),
  heroImageUrl: landingImage.default(""),
  heroImageAlt: z.string().trim().max(200).default(""),
  pageData: landingPageDataSchema.nullable().default(null),
  heroLabel: z.string().trim().max(80).default("지금 사전 신청을 받고 있어요"),
  headline: shortText,
  subheadline: z.string().trim().min(5).max(300),
  ctaLabel: z.string().trim().min(2).max(40),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  backgroundTone: z.enum(["cream", "white", "dark"]),
  benefits: z.array(z.object({
    title: shortText,
    description: bodyText,
  })).min(1).max(6),
  offerTitle: shortText,
  offerDescription: bodyText,
  priceLabel: z.string().trim().max(100).default("가격 상담"),
  proofItems: z.array(z.string().trim().min(1).max(200)).max(8),
  faq: z.array(z.object({
    question: shortText,
    answer: bodyText,
  })).max(10),
  collectEmail: z.boolean(),
  collectPhone: z.boolean(),
  collectMessage: z.boolean(),
  privacyController: shortText,
  privacyContact: z.string().trim().max(200).default(""),
  privacyPurpose: z.string().trim().min(5).max(500),
  privacyRetentionPeriod: z.string().trim().min(2).max(120),
  privacyRefusalNotice: z.string().trim().max(500).default(""),
  privacyPolicy: z.string().trim().max(8000).default(""),
  marketingOptInEnabled: z.boolean(),
  legalNotice: z.string().trim().max(1000),
  analyticsEnabled: z.boolean(),
  analyticsNotice: z.string().trim().max(500).default(""),
  businessRepresentative: z.string().trim().max(100).default(""),
  businessAddress: z.string().trim().max(300).default(""),
  /* 영업시간 — 계획서에는 묻지 않는다. 홈페이지 에디터에서 직접 채운다 */
  openHours: z.string().trim().max(200).default(""),
  businessContact: z.string().trim().max(200).default(""),
  businessPhone: z.string().trim().max(50).default(""),
  // 형식이 틀리면 '홈페이지를 저장하지 못했어요'만 떴다 — 어느 칸이 틀렸는지 한국어로 알린다(publicErrorMessage가 첫 안내를 그대로 보여 준다)
  businessEmail: z.string().trim().refine(value => !landingEmailIssue(value), LANDING_EMAIL_MESSAGE).default(""),
  businessRegistrationNumber: z.string().trim().max(50).default(""),
  mailOrderSalesNumber: z.string().trim().max(100).default(""),
  hostingProvider: z.string().trim().max(120).default("오늘창업"),
  refundPolicy: z.string().trim().max(2000).default(""),
  termsUrl: z.string().refine(value => !value || z.string().url().safeParse(value).success, "이용약관 주소는 https://로 시작하는 전체 주소로 적어 주세요").default(""),
  /* 손님 연락 방법 — 문의·예약 버튼이 어디로 가는지(전화·카톡·예약 페이지…). 예전 초안에는 없다 */
  contact: landingContactSchema.optional(),
}).superRefine((value, context) => {
  if (!value.collectEmail && !value.collectPhone) {
    context.addIssue({
      code: "custom",
      path: ["collectEmail"],
      message: "이메일 또는 전화번호 중 하나는 수집해야 합니다.",
    });
  }
});

export type LandingDraft = z.infer<typeof landingDraftSchema>;

export const landingTemplateOptions: Array<{
  id: LandingTemplateId;
  name: string;
  description: string;
  accentColor: string;
  backgroundTone: LandingDraft["backgroundTone"];
  heroImageUrl: string;
}> = [
  {
    id: "service",
    name: "신뢰형 서비스",
    description: "상담·돌봄·전문 서비스",
    accentColor: "#176b4d",
    backgroundTone: "white",
    heroImageUrl: "https://images.unsplash.com/photo-1522202176988-66273c2fd55f?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "local",
    name: "동네 매장",
    description: "매장·공방·지역 예약",
    accentColor: "#a04435",
    backgroundTone: "cream",
    heroImageUrl: "https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "product",
    name: "상품 판매",
    description: "온라인 상품·정기 배송",
    accentColor: "#2457a6",
    backgroundTone: "white",
    heroImageUrl: "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "class",
    name: "수업·예약",
    description: "교육·체험·예약 서비스",
    accentColor: "#6d4ca3",
    backgroundTone: "cream",
    heroImageUrl: "https://images.unsplash.com/photo-1524178232363-1fb2b075b655?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "tech",
    name: "앱·플랫폼",
    description: "기술 서비스·구독·소프트웨어",
    accentColor: "#0f766e",
    backgroundTone: "dark",
    heroImageUrl: "https://images.unsplash.com/photo-1551434678-e076c223a692?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "creator",
    name: "작가·전문가",
    description: "포트폴리오·콘텐츠·개인 브랜드",
    accentColor: "#c03f55",
    backgroundTone: "white",
    heroImageUrl: "https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "wellness",
    name: "뷰티·웰니스",
    description: "케어·건강·라이프스타일",
    accentColor: "#7d5a50",
    backgroundTone: "cream",
    heroImageUrl: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?auto=format&fit=crop&w=1800&q=82",
  },
  {
    id: "editorial",
    name: "브랜드 스토리",
    description: "브랜드 소개·제작 철학·스튜디오",
    accentColor: "#232323",
    backgroundTone: "white",
    heroImageUrl: "https://images.unsplash.com/photo-1497366811353-6870744d04b2?auto=format&fit=crop&w=1800&q=82",
  },
];

/*
 * 업종에 맞는 대표 사진.
 *
 * 템플릿마다 사진이 하나뿐이라, 같은 '동네 매장' 템플릿을 쓰는 카페와
 * 미용실과 꽃집이 모두 같은 가방 가게 사진을 썼다. 업종이 잡히면
 * 그 업종의 사진을 쓴다(전부 직접 확인한 사진이다).
 */
const SECTOR_HERO_IMAGES: Array<{ test: RegExp; url: string }> = [
  { test: /(카페|커피|음식점|식당|베이커리|외식|주점|디저트|반찬|도시락|밀키트|음식|요리)/, url: "https://images.unsplash.com/photo-1554118811-1e0d58224f24?auto=format&fit=crop&w=1800&q=82" },
  { test: /(미용|뷰티|헤어|네일|피부|왁싱|살롱)/, url: "https://images.unsplash.com/photo-1560066984-138dadb4c035?auto=format&fit=crop&w=1800&q=82" },
  { test: /(교육|수업|클래스|체험|학원|코칭|과외)/, url: "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=1800&q=82" },
  /*
   * 꽃집·공방·소매에는 사진을 깔지 않는다.
   *
   * 여기 걸려 있던 사진은 소파와 안락의자가 놓인 라운지였다. 꽃은 탁자 위
   * 화병 하나뿐이라, 무인꽃집 예시 첫 화면에 남의 거실이 깔린 꼴이었다.
   *
   * 이 줄이 맡는 업종이 꽃집부터 잡화점·편집숍까지 너무 넓어서 한 장으로
   * 감당할 수 없다. 어설픈 사진을 까느니 색만 두고, 사진은 가게 주인이
   * 자기 매장 사진으로 채우게 한다(홈페이지 편집기에 올리는 자리가 있다).
   */
  { test: /(꽃|플라워|공방|소품|잡화|편집숍|소매|매장)/, url: "" },
];

/** 업종 대표 고정 사진인가 — 사장님이 올린 사진과 가르는 데 쓴다(lib/landing/ai-photos.ts). 주소의 ? 앞만 본다. */
export function isSectorHeroImage(url: string): boolean {
  const bare = url.split("?")[0];
  return Boolean(bare) && SECTOR_HERO_IMAGES.some((entry) => entry.url !== "" && entry.url.split("?")[0] === bare);
}

/*
 * 사업 홈페이지에 싣지 않는 사진 — 킷 견본(/brainwave/…)과 템플릿 기본 사진.
 *
 * 둘 다 사장님이 고른 적 없는 남의 사진이다(노트북 앞 외국인, 손목시계, 가구).
 * 예전에 만든 페이지에는 이 사진들이 저장돼 있어 반찬가게 첫 화면에 시계가 깔렸다.
 * 업종에 맞춰 고른 사진(SECTOR_HERO_IMAGES)과 사장님이 올린 사진은 그대로 쓴다.
 */
const TEMPLATE_STOCK_PHOTOS = new Set(landingTemplateOptions.map((item) => item.heroImageUrl));
/*
 * 개인정보처리방침 본문의 '6. 개인정보 문의' 줄을 지금 적힌 개인정보 문의처로 맞춘다.
 * 본문은 홈페이지를 만들 때 계정 이메일로 한 번 채워지고, 킷 편집 화면에는 본문 칸이 없다.
 * 사장님이 문의처를 전화번호로 바꿔도 본문에는 이메일이 남아, 손님 화면의 법정 안내가
 * 서로 다른 연락처를 가리켰다(운영 점검). 본문의 그 줄은 늘 문의처 칸을 따른다.
 */
export function privacyPolicyWithContact(policy: string, contact: string): string {
  const value = contact.trim();
  return value ? policy.replace(/^6\. 개인정보 문의: .*$/m, `6. 개인정보 문의: ${value}`) : policy;
}

export function isPlaceholderPhoto(url: string): boolean {
  return url.startsWith("/brainwave/") || TEMPLATE_STOCK_PHOTOS.has(url);
}

export function heroImageForSector(sector: string, fallback: string): string {
  const hit = SECTOR_HERO_IMAGES.find((item) => item.test.test(sector));
  return hit ? hit.url : fallback;
}

export function inferLandingTemplate(sector: string): LandingTemplateId {
  if (/(앱|플랫폼|소프트웨어|SaaS|인공지능|AI|데이터|개발)/i.test(sector)) return "tech";
  if (/(콘텐츠|디자인|작가|사진|영상|크리에이터|마케팅)/.test(sector)) return "creator";
  if (/(뷰티|웰니스|건강|헬스|피부|테라피|마사지)/.test(sector)) return "wellness";
  if (/(브랜드|스튜디오|에이전시|제작)/.test(sector)) return "editorial";
  /* 동네 먹거리·가게는 '판매'·'제조'가 섞여 있어도 매장 디자인으로 — 빵집이 '상담 서비스' 디자인을 받아 메뉴·영업시간·오시는 길이 없었다(2026-10-17 점검) */
  if (/(빵집|제과|베이커리|디저트|케이크|떡집|반찬|도시락|정육|꽃집|플라워|분식|한식|카페|커피|식당|음식점|주점|밀키트)/.test(sector)) return "local";
  if (/(쇼핑|상품|유통|커머스|제조|판매)/.test(sector)) return "product";
  if (/(교육|수업|체험|클래스|코칭)/.test(sector)) return "class";
  if (/(매장|공방|외식|카페|지역|방문|미용|네일|식당|음식점|베이커리|숙박|스튜디오|세탁|수리|운동|피트니스|필라테스|요가)/.test(sector)) return "local";
  return "service";
}

export function applyLandingTemplate(
  draft: LandingDraft,
  templateId: LandingTemplateId,
): LandingDraft {
  const template = landingTemplateOptions.find((item) => item.id === templateId) ?? landingTemplateOptions[0];
  const next = {
    ...draft,
    templateId,
    accentColor: template.accentColor,
    backgroundTone: template.backgroundTone,
    // 템플릿을 바꿔 고를 때는 그 템플릿의 사진으로 — 업종 추정은 처음 만들 때만 한다
    heroImageUrl: template.heroImageUrl,
    heroImageAlt: draft.heroImageAlt || `${draft.businessName} 대표 이미지`,
  };
  return {
    ...next,
    pageData: createLandingPageData(next, templateId),
  };
}

export function ensureLandingPageData(draft: LandingDraft): LandingDraft & { pageData: LandingPageData } {
  return {
    ...draft,
    pageData: draft.pageData ?? createLandingPageData(draft, draft.templateId),
  };
}

export type LandingVersion = {
  sourceUpdatedAt?: string | null;
  id: string;
  version: number;
  config: LandingDraft;
  createdAt: string;
  publishedAt: string | null;
};

export type LandingSiteRecord = {
  publishedSlug?: string | null;
  id: string;
  projectId: string;
  slug: string;
  status: "draft" | "published" | "unpublished";
  draft: LandingDraft;
  publishedVersion: number | null;
  versions: LandingVersion[];
  customDomain: string | null;
  createdAt: string;
  updatedAt: string;
  metrics: {
    pageViews: number;
    ctaClicks: number;
    leads: number;
    conversionRate: number;
  };
};

export const landingLeadSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(200).or(z.literal("")),
  phone: z.string().trim().max(30),
  message: z.string().trim().max(2000),
  privacyAgreed: z.literal(true),
  marketingAgreed: z.boolean().default(false),
  source: z.string().trim().max(100).default("landing"),
}).superRefine((value, context) => {
  if (!value.email && !value.phone) {
    context.addIssue({
      code: "custom",
      path: ["email"],
      message: "이메일 또는 전화번호를 입력해주세요.",
    });
  }
});

export type LandingLeadInput = z.infer<typeof landingLeadSchema>;

export type LandingLeadRecord = LandingLeadInput & {
  id: string;
  siteId: string;
  createdAt: string;
  /** 사장님이 '처리 완료'를 누른 시각. null 이면 처리 전, undefined 면 칸이 아직 없다(마이그레이션 전 — 단추를 숨긴다) */
  handledAt?: string | null;
};

export const landingEventSchema = z.object({
  eventType: z.enum(["page_view", "cta_click"]),
  visitorId: z.string().trim().min(8).max(100),
  path: z.string().trim().max(300),
  referrer: z.string().trim().max(500).default(""),
  analyticsConsent: z.literal(true),
});

export type LandingEventInput = z.infer<typeof landingEventSchema>;

/*
 * 한글 음절 → 로마자(국어의 로마자 표기법, 음절 단위).
 *
 * 한글 상호는 예전에 전부 지워져 "launch-95ec6f59" 같은 주소가 붙었다. 사장님도
 * 손님도 읽을 수 없는 주소다. 소리 나는 대로 옮기면 "카페피드" → "kapepideu"처럼
 * 적어도 누구네 주소인지는 알아본다. 받침 뒤 연음 같은 발음 규칙은 따르지 않는다 —
 * 주소가 글자와 한 칸씩 맞아야 사장님이 보고 고치기 쉽다.
 */
const ROMAN_INITIAL = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const ROMAN_MEDIAL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
const ROMAN_FINAL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];

export function romanizeHangul(value: string): string {
  return value.replace(/[\uAC00-\uD7A3]/g, (syllable) => {
    const code = syllable.charCodeAt(0) - 0xac00;
    return ROMAN_INITIAL[Math.floor(code / 588)] + ROMAN_MEDIAL[Math.floor((code % 588) / 28)] + ROMAN_FINAL[code % 28];
  });
}

/*
 * 무료 주소 끝부분(/launch/…)에서 고칠 점 — 없으면 null. 화면(입력 칸 아래)과 서버 저장이 같은 문구를 쓴다.
 * 예전엔 '영문 소문자, 숫자, 하이픈만…' 한 문장뿐이라 'ab'(짧음)·'-bad-'(맨 앞뒤 -)에서 무엇이 틀렸는지 몰랐다.
 */
/** 사업자 이메일 칸 바로 아래 안내 — 비어 있으면 괜찮다(선택 칸) */
export function landingEmailIssue(raw: string): string {
  const value = raw.trim();
  return value && !z.string().email().safeParse(value).success ? LANDING_EMAIL_MESSAGE : "";
}

export function landingSlugIssue(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return "주소 끝부분을 적어 주세요";
  if (/[\u3131-\u318E\uAC00-\uD7A3\s]/.test(value)) return "한글·띄어쓰기는 쓸 수 없어요 · 영어 소문자와 숫자로 적어 주세요";
  if (/[^a-z0-9-]/.test(value)) return "영어 소문자, 숫자, - 만 쓸 수 있어요";
  if (value.length < 3) return "3글자 이상 적어 주세요";
  if (value.length > 60) return "60글자까지 쓸 수 있어요";
  if (/^-|-$/.test(value)) return "맨 앞·뒤에는 - 를 쓸 수 없어요";
  if (/--/.test(value)) return "- 를 두 번 이어 쓸 수 없어요";
  return null;
}

/*
 * 주소는 짧게 — 계획서 제목이 길면 'cheot-dal-sibeom-unyeong-gijunui-hapseon-24bf' 처럼 손님에게 보내기 힘든 주소가 됐다.
 * 앞에서부터 낱말을 이어 붙이되 글자 수(한글 20·영문 30) 안에서 멈춘다. 첫 낱말이 길면 그 안에서 자른다.
 */
function shortSlug(latin: string, budget: number) {
  let short = "";
  for (const word of latin.split("-").filter(Boolean)) {
    const next = short ? `${short}-${word}` : word;
    if (short && next.length > budget) break;
    short = next;
  }
  return (short.length >= 3 ? short : latin).slice(0, budget).replace(/-+$/, "");
}

function slugLatin(value: string) {
  return romanizeHangul(value)
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** 이름에서 만든 주소의 앞부분(겹침을 피하는 꼬리 없이) — 로마자로 3글자가 안 되면 빈 글 */
function slugStem(value: string) {
  const latin = slugLatin(value);
  if (latin.length < 3) return "";
  return shortSlug(latin, /[\uAC00-\uD7A3]/.test(value) ? 20 : 30);
}

function slugify(value: string) {
  const stem = slugStem(value);
  if (!stem) return `launch-${crypto.randomUUID().slice(0, 8)}`;
  /*
   * 한글 상호는 같은 이름이 흔하다("새벽커피"만 해도 여럿). 소리만 옮긴 주소는
   * 겹치기 쉬우니 짧은 꼬리를 붙여 둔다. 사장님은 '무료 주소 끝부분'에서 바꿀 수 있다.
   */
  return /[\uAC00-\uD7A3]/.test(value) ? `${stem}-${crypto.randomUUID().slice(0, 4)}` : stem;
}

/*
 * 사업 이름을 바꿨을 때 무료 주소 끝부분 — 아직 한 번도 공개하지 않았고, 주소가 옛 이름에서 저절로 만든 그대로일 때만 새 이름을 따라간다.
 * 예전엔 이름을 바꿔도 주소가 옛(잘린) 이름의 로마자로 남아 공개됐다(손님 여정 2026-11-30 장면 53).
 * 한 번 공개한 주소는 손님에게 보낸 링크·QR 이 깨지니 바꾸지 않고, 사장님이 직접 고친 주소도 그대로 둔다.
 */
export function landingSlugAfterRename(slug: string, oldName: string, newName: string, everPublished: boolean): string {
  if (everPublished) return slug;
  const stem = slugStem(oldName);
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const auto = stem ? slug === stem || new RegExp(`^${escaped}-[0-9a-f]{4}$`).test(slug) : /^launch-[0-9a-f]{8}$/.test(slug);
  if (!auto) return slug;
  const nextStem = slugStem(newName);
  if (nextStem && nextStem === stem) return slug;
  return slugify(newName);
}

export function landingCollectedItems(value: LandingDraft) {
  return [
    "이름",
    ...(value.collectEmail ? ["이메일"] : []),
    ...(value.collectPhone ? ["전화번호"] : []),
    ...(value.collectMessage ? ["문의 내용"] : []),
  ];
}

export function landingPublicationIssues(value: LandingDraft) {
  const issues: string[] = [];
  if (value.leadCaptureEnabled && value.privacyContact.trim().length < 3) issues.push("개인정보 문의 연락처");
  if (value.leadCaptureEnabled && value.privacyRefusalNotice.trim().length < 10) issues.push("동의 거부 권리와 불이익 안내");
  if (value.leadCaptureEnabled && value.privacyPolicy.trim().length < 100) issues.push("전체 개인정보처리방침");
  if (value.analyticsEnabled && value.analyticsNotice.trim().length < 20) issues.push("방문 분석 수집 안내");
  if (/(?:개인가|개인를|합니다\.를|하세요\.로)/.test(`${value.headline} ${value.subheadline}`)) {
    issues.push("공개 문구의 조사·문장 오류");
  }
  // 상호·업종에 '테스트'가 들어갈 수 있다(코딩테스트 학원, 테스트키친) — 자리표시 문구·예시 주소만 막는다
  if (/example\.(?:com|org|net)|\(테스트\)|\[테스트\]|테스트\s*(?:용|입니다|데이터|문구|계정|번호|중(?![가-힣]))|테스트로\s*\d+|"테스트"/i.test(JSON.stringify(value)) || /(?:^|\s)테스트$/.test(value.businessName.trim())) {
    issues.push("테스트·예시 데이터 제거");
  }
  if (value.pageMode === "transaction") {
    if (!value.businessRepresentative) issues.push("대표자 성명");
    if (!value.businessAddress) issues.push("사업장 주소");
    if (!(value.businessPhone || value.businessContact)) issues.push("사업자 전화번호");
    if (!(value.businessEmail || value.businessContact.includes("@"))) issues.push("사업자 이메일");
    if (!value.businessRegistrationNumber) issues.push("사업자등록번호");
    if (!value.mailOrderSalesNumber) issues.push("통신판매업 신고번호 또는 신고면제 근거");
    if (value.refundPolicy.trim().length < 20) issues.push("청약철회·교환·환불 조건");
    if (!value.termsUrl) issues.push("거래조건·약관 인터넷 주소");
  }
  return [...new Set(issues)];
}

/*
 * 계획서에 문제·해결 같은 내용이 모자랄 때 첫 화면 부제목을 채우는 자동 문장('고객을 위한 서비스입니다.' 등).
 * 사장님이나 AI가 쓴 문장이 아니라 빈자리를 메운 말이다 — 공유 카드 설명 같은 곳에 앞세우지 않는다(대표 결정 r41-2).
 */
export function fallbackSubheadline(customer: string, model: string): string {
  return `${customer || "고객"}을 위한 ${model || "서비스"}입니다.`;
}
/* 자동 문장 모양('○○을 위한 △△입니다.' 한 문장) — 고객·상품 칸 값은 사업마다 달라 모양으로 본다 */
const FALLBACK_SUBHEADLINE = /^[^.!?\n]+을 위한 [^.!?\n]+입니다\.$/;
export function isFallbackSubheadline(text: string | null | undefined): boolean {
  return FALLBACK_SUBHEADLINE.test((text ?? "").trim());
}

export function createLandingDraft(input: {
  title: string;
  oneLiner: string;
  customer: string;
  model: string;
  legalNotice?: string;
  sector?: string;
}): LandingDraft {
  const templateId = inferLandingTemplate(input.sector ?? "");
  const template = landingTemplateOptions.find((item) => item.id === templateId) ?? landingTemplateOptions[0];
  const draft: LandingDraft = {
    slug: slugify(input.title),
    businessName: input.title,
    pageMode: "lead_validation",
    templateId,
    leadCaptureEnabled: true,
    logoImageUrl: "",
    heroImageUrl: heroImageForSector(input.sector ?? "", template.heroImageUrl),
    heroImageAlt: `${input.title} 대표 이미지`,
    pageData: null,
    /*
     * 여기부터는 답변이 비었을 때 쓰는 기본 문구다.
     *
     * 예전 값들은 "가장 작은 실행부터", "…으로 검증합니다", "작게 시작",
     * "결과를 기록" 같은 창업 검증 어투였다. 이건 사장님이 자기 사업을
     * 점검할 때 쓰는 말이지, 손님에게 보여줄 홈페이지의 말이 아니다.
     * 싱크대 가게나 카페 페이지에 붙으면 그 자리에서 어색해진다.
     *
     * 손님 쪽에서 읽히는 말로 쓰되, 사용자가 답한 적 없는 사실(무료·최저가·
     * 수상 등)은 절대 넣지 않는다. 지킬 수 있는 응대 약속만 적는다.
     */
    heroLabel: "지금 문의를 받고 있습니다",
    headline: input.oneLiner || input.title,
    subheadline: fallbackSubheadline(input.customer, input.model),
    ctaLabel: "문의하기",
    accentColor: template.accentColor,
    backgroundTone: template.backgroundTone,
    benefits: [
      { title: "직접 상담합니다", description: "남겨주신 문의는 담당자가 직접 확인하고 답변드립니다." },
      { title: "필요한 만큼만", description: "무엇이 필요한지 먼저 확인하고, 그에 맞는 방법만 제안합니다." },
      { title: "일정을 미리 알려드립니다", description: "언제 무엇이 진행되는지 시작 전에 안내해 드립니다." },
    ],
    offerTitle: input.oneLiner ? input.oneLiner.slice(0, 60) : "상담 안내",
    offerDescription: input.oneLiner ? input.oneLiner.slice(0, 600) : "제공 내용은 문의로 확인해주세요.",
    /*
     * 예전 기본값은 "첫 상담 무료"였다. 무료인지 아닌지는 사용자가 답한 적이
     * 없는데 페이지가 먼저 약속하고 있었다 — 손님이 찾아와 따질 수 있는 말이다.
     */
    priceLabel: "문의 후 안내",
    proofItems: [],
    faq: [
      { question: "문의하면 언제 답변받을 수 있나요?", answer: "남겨주신 연락처로 확인한 뒤 순서대로 안내해 드립니다." },
      { question: "어떤 내용을 남기면 되나요?", answer: "필요하신 내용과 연락 가능한 시간을 함께 남겨주시면 더 빠르게 안내해 드립니다." },
    ],
    collectEmail: true,
    // 휴대폰을 받아야 사장님 문자에 연락처가 실리고 [전화]·[문자]로 바로 답할 수 있다
    collectPhone: true,
    collectMessage: true,
    privacyController: input.title,
    privacyContact: "",
    privacyPurpose: "문의 확인과 답변을 위한 연락",
    privacyRetentionPeriod: "문의 처리 완료 후 3개월 또는 동의 철회 시까지(처리 표시가 없으면 접수 후 1년)",
    privacyRefusalNotice: "동의하지 않을 수 있지만, 필수 연락처가 없으면 문의를 접수할 수 없어요.",
    privacyPolicy: [
      `${input.title}은 문의 처리를 위해 개인정보를 처리합니다.`,
      "1. 처리 목적: 문의 확인, 답변, 요청한 내용 안내",
      "2. 처리 항목: 이름, 휴대폰 번호, 이메일, 문의 내용 중 신청폼에 표시된 항목",
      "3. 보유 기간: 문의 처리 완료 후 3개월 또는 동의 철회 시까지(처리 표시가 없으면 접수 후 1년)",
      "4. 파기: 보유 목적 달성 또는 기간 종료 후 복구할 수 없는 방법으로 지체 없이 파기",
      "5. 정보주체 권리: 열람, 정정, 삭제, 처리정지를 요청할 수 있습니다.",
      "6. 개인정보 문의: 공개 전 담당 연락처를 입력해야 합니다.",
      "7. 처리 위탁·제3자 제공·자동 수집 도구를 사용하는 경우 실제 운영 내용에 맞게 별도 공개합니다.",
    ].join("\n"),
    marketingOptInEnabled: false,
    legalNotice: input.legalNotice ?? "가격과 제공 내용은 사정에 따라 바뀔 수 있어요. 자세한 내용은 문의해 주세요.",
    analyticsEnabled: false,
    analyticsNotice: "페이지 방문·버튼 클릭 측정을 위해 임의 방문자 ID, 방문 경로와 유입 주소를 저장합니다.",
    businessRepresentative: "",
    businessAddress: "",
    openHours: "",
    businessContact: "",
    businessPhone: "",
    businessEmail: "",
    businessRegistrationNumber: "",
    mailOrderSalesNumber: "",
    hostingProvider: "오늘창업",
    refundPolicy: "",
    termsUrl: "",
  };
  return {
    ...draft,
    pageData: createLandingPageData({ ...draft, customer: input.customer.slice(0, 600) }, templateId),
  };
}
