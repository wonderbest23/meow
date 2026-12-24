import type { ImageRequest } from "../artifacts/image";
import { isPlaceholderPhoto, type LandingDraft } from "./domain";
import { landingPageDataSchema } from "./page-data";
import { businessPhotoSet, PHOTO_SLOTS } from "./photo-library";
import { isAiPhoto, isStockPhoto, ownerPhoto, settlePhotoMix } from "./photo-mix";
import { AI_PHOTO_PREVIEW_DATA_URL_MAX, isPreviewDataUrl } from "./ai-photo-notice";
import { homepageCopyOf, medicalPhotoReason, photoGuardContext, sanitizeLogoScene, sanitizeScene, type MedicalPhotoReason, type PhotoPlan } from "./ai-fill";
import { readCoach } from "../plan-builder/coach";
import { specificIndustryLabel } from "../plan-builder/business-launch";

/*
 * 홈페이지 사진 · 로고를 그림 AI 로 만들기 — 순수 함수만(AI · DB · 저장소를 부르지 않는다. 부르는 길은 lib/landing/ai-photos-run.ts).
 *   planPhotoJobs   디자인마다 만들 일 목록(사진 자리 id 는 PHOTO_SLOTS) — 병원 디자인 · 의료 업종은 0장
 *   planPhotoMood   모든 사진에 공통인 분위기 한 줄(같은 규칙으로 거른다)
 *   photoPrompt     일 하나 → 그림 엔진에 넘길 부탁(영어 틀 + 한국어 장면). 상호는 넣지 않는다
 *   openPhotoJobs   그 가운데 지금 넣을 수 있는 일만(사장님 사진 자리는 만들지 않는다)
 *   applyAiPhotos   만든 사진을 초안에 넣는다 — 비었거나 견본이거나 지난 AI 사진인 자리만. 사장님이 올린 사진은 절대 바꾸지 않는다.
 *                   넣은 뒤 AI 사진이 보이는 페이지에 남은 고정 사진 자리는 숨긴다(lib/landing/photo-mix.ts — 사업을 모르는 사진이 섞여 보이지 않게)
 *   aiCardSlots     디자인마다 AI 카드 사진이 들어가는 자리(화면에 그려지는 카드 사진 칸 · 지시문 줄 수만큼)
 * 지시문(PhotoPlan)은 채우기 AI 가 쓰고(lib/landing/ai-fill.ts photos) cleanPhotoPlan 이 다듬는다.
 * 구글로 나가는 한국어 줄은 모두 sanitizeScene(ai-fill.ts)을 거친다 — 저장할 때(cleanPhotoPlan)와 일을 만들 때(planPhotoJobs · planPhotoMood) 양쪽.
 * 규칙 시험: scripts/landing-ai-photos.test.ts
 */
export const AI_PHOTO_LOGO_ID = "logo";
export type PhotoJobKind = "hero" | "menu" | "card" | "logo";
/** id: 사진 자리(노드 id) 또는 AI_PHOTO_LOGO_ID · scene: 한국어 장면(로고는 도형 설명) · color: 로고 색 이름 */
export type PhotoJob = { id: string; kind: PhotoJobKind; scene: string; color?: string };

type PlanLike = { title?: string; answers: Record<string, Record<string, unknown>> };

/*
 * 디자인마다 카드 사진을 몇 장 만들고 어느 지시문을 쓰는가 — 자리 id 는 PHOTO_SLOTS[page].cards 의 앞쪽부터, 모자라면 more 를 잇는다.
 * 장수는 화면에 그려지는 카드 사진 칸 수와 지시문 줄 수(메뉴 3 · 카드 4) 가운데 작은 쪽이다 — 그보다 적으면 사진 없는 카드 칸에 고정 사진이 남았다.
 * 규칙 시험(scripts/rule-ai-photos-no-stock-mix.test.ts ①)이 템플릿 원본의 카드 구역 사진 칸과 대조한다.
 */
const CARD_PLAN: Record<string, { count: number; menuFirst: boolean; /** PHOTO_SLOTS.cards(고정 사진 한 벌이 깔리는 자리 — 늘리면 고정 사진 길이 달라진다) 뒤에 잇는 카드 사진 자리 */ more?: string[] }> = {
  // 동네 가게 · 동네 가게 2: 카드 사진 자리가 메뉴 카드다 — 메뉴 지시문, 메뉴가 없으면 카드 지시문
  "0-2226": { count: 3, menuFirst: true },
  "1-2226": { count: 3, menuFirst: true },
  // 상담 서비스: 카드 넷
  "0-290": { count: 4, menuFirst: false },
  // 흐름형: 카드는 여섯까지 그려지고 지시문은 넷 — 넷째 카드 사진까지 만든다
  "0-1102": { count: 4, menuFirst: false, more: ["0:1347/0/0"] },
  // 갤러리형: 카드 자리가 '작업 사례'다 — 지어낸 사례가 되므로 만들지 않는다(대표 사진 · 로고만)
  "0-421": { count: 0, menuFirst: false },
  // 병원(0-2385)은 표에 없다 — 한 장도 만들지 않는다
};

/** AI 카드 사진이 들어가는 자리(차례대로) — 표에 없는 디자인 · 만들지 않는 디자인은 빈 목록 */
export function aiCardSlots(page: string): string[] {
  const plan = CARD_PLAN[page];
  const slots = PHOTO_SLOTS[page];
  return plan && slots ? [...slots.cards, ...(plan.more ?? [])].slice(0, plan.count) : [];
}

/** 사진 고르기(applyHomepageCopy)와 같은 글로 업종 사진 모음을 찾는다 — 영어 업종 말이 쓴다 */
function photoSetKey(draft: LandingDraft, plan: PlanLike): string {
  const coach = readCoach(plan.answers);
  const content = draft.pageData?.businessContent;
  const detail = `${specificIndustryLabel(plan)} ${content?.businessName ?? draft.businessName ?? ""} ${(coach?.business.description ?? "").slice(0, 200)} ${content?.offer ?? ""}`;
  return businessPhotoSet(detail, coach?.business.industry ?? "")?.key ?? "";
}

/**
 * 의료 업종인가 — 업종 · 상호 · 사업 설명(전체) · 대표 상품 글 어디에든 의료 말이 있으면 참(넓은 판정: ai-fill.ts isMedicalPhotoTexts).
 * '시술'만은 글 채우기 AI 의 판정(photos.beautyOnly)이 true 일 때 푼다 — 낱말 규칙으로는 미용 시술과 의료 시술을 가를 수 없어서다.
 * 사진 묶음 고르기(photoSetKey)와 따로 본다: 그쪽은 '동물병원'을 반려동물로, '산부인과'를 못 알아보는 좁은 판정이다.
 */
function medicalPhotoTextsOf(draft: LandingDraft, plan: PlanLike): Array<string | null | undefined> {
  const coach = readCoach(plan.answers);
  const content = draft.pageData?.businessContent;
  return [
    specificIndustryLabel(plan), coach?.business.industry,
    content?.businessName, draft.businessName, coach?.business.name, plan.title,
    coach?.business.description, content?.description,
    content?.offer, ...(coach?.fields ?? []).filter((field) => field.key === "offer" || field.key === "business").map((field) => field.value),
  ];
}
export function isMedicalPhotoBusiness(draft: LandingDraft, plan: PlanLike, photos?: PhotoPlan | null): boolean {
  return medicalPhotoReason(medicalPhotoTextsOf(draft, plan), { beautyOnly: photos?.beautyOnly === true, shopKind: photos?.shopKind }) !== null;
}
/**
 * 사진 일이 하나도 안 나오는 까닭 — 낱말 하나(글 · 이름은 싣지 않는다). 사진 일이 있으면 null.
 *   의료 판정 탓이면 그 까닭(medicalPhotoReason) · 아니면 no-open-jobs(AI 가 사진 줄을 비웠다 · 다듬다 다 빠졌다 · 사진 자리가 없거나 사장님 사진뿐)
 * 글 채우기 길이 서버 기록에 한 줄 남긴다 — 운영에서 '왜 사진이 0장인가'를 답을 다시 사지 않고 볼 수 있게(2026-12-24 네일숍: 볼 길이 없어 까닭을 확정하지 못했다).
 */
export type PhotoZeroReason = MedicalPhotoReason | "no-open-jobs";
export function photoZeroReason(draft: LandingDraft, plan: PlanLike): PhotoZeroReason | null {
  if (photoJobsToMake(draft, plan).length > 0) return null;
  const photos = homepageCopyOf(draft.pageData)?.photos;
  return medicalPhotoReason(medicalPhotoTextsOf(draft, plan), { beautyOnly: photos?.beautyOnly === true, shopKind: photos?.shopKind }) ?? "no-open-jobs";
}

export function planPhotoJobs(draft: LandingDraft, plan: PlanLike, photos: PhotoPlan | null | undefined): PhotoJob[] {
  const page = draft.pageData?.brainwave?.page ?? "";
  const slots = PHOTO_SLOTS[page];
  const cardPlan = CARD_PLAN[page];
  if (!photos || !slots || !cardPlan) return [];
  if (isMedicalPhotoBusiness(draft, plan, photos)) return [];
  /*
   * 지시문은 여기서 한 번 더 거른다(cleanPhotoPlan 을 거치지 않은 옛 photos · 손으로 고친 값이 와도) —
   * 상호는 빼고, 연락처 · 주소 · 숫자열 · 이름 · 금지어가 걸린 줄은 일을 만들지 않는다(그 자리는 고정 사진).
   */
  const guard = photoGuardContext(plan, draft);
  const scene = (text: string | undefined) => sanitizeScene(text, guard);
  const jobs: PhotoJob[] = [];
  const hero = scene(photos.hero);
  if (hero) jobs.push({ id: slots.hero, kind: "hero", scene: hero });
  const useMenu = cardPlan.menuFirst && photos.menu.some((line) => scene(line));
  const lines = useMenu ? photos.menu : photos.cards;
  aiCardSlots(page).forEach((id, index) => {
    const text = scene(lines[index]);
    if (text) jobs.push({ id, kind: useMenu ? "menu" : "card", scene: text });
  });
  const symbol = sanitizeLogoScene(photos.logo?.symbol, guard);
  if (symbol) jobs.push({ id: AI_PHOTO_LOGO_ID, kind: "logo", scene: symbol, color: sanitizeLogoScene(photos.logo?.color, guard) });
  return jobs;
}

/** photoPrompt 에 넘길 공통 분위기 — 지시문과 같은 규칙으로 거른다(걸리면 빈 값 · 의료 업종도 빈 값) */
export function planPhotoMood(draft: LandingDraft, plan: PlanLike, photos: PhotoPlan | null | undefined): string {
  if (!photos || isMedicalPhotoBusiness(draft, plan, photos)) return "";
  return sanitizeScene(photos.mood, photoGuardContext(plan, draft));
}

/* 업종 사진 모음 이름(photo-library.ts) → 그림 AI 에게 줄 영어 업종 말 */
const INDUSTRY_EN: Record<string, string> = {
  bakery: "a small neighborhood bakery", cafe: "a small neighborhood cafe", food: "a small neighborhood food shop",
  flower: "a small neighborhood flower shop", pet: "a small neighborhood pet care shop", beauty: "a small neighborhood beauty salon",
  fitness: "a small neighborhood exercise studio", education: "a small neighborhood study classroom", interior: "a small local interior finishing business",
  repair: "a small local repair service", cleaning: "a small local cleaning service", auto: "a small local car care garage",
  photo: "a small local photo studio", stay: "a small local guesthouse", office: "a small local professional office",
};
export function photoIndustryEn(draft: LandingDraft, plan: PlanLike): string {
  return INDUSTRY_EN[photoSetKey(draft, plan)] ?? "a small neighborhood business";
}

/** 한 장의 크기 상한(바이트) — 2K 대표 사진은 넉넉하게. 엔진 기본(보관함 그림 상한)보다 크다 */
export const AI_PHOTO_MAX_BYTES = { hero: 6_000_000, square: 3_000_000 } as const;

const NO_PEOPLE_NO_TEXT = "No people, no faces, no portraits. No text, no letters, no numbers, no signs, no labels, no logos, no price tags, no watermarks anywhere in the image.";
const PLAIN_LOOK = "Realistic everyday photograph with natural light, the modest real look of a small neighborhood shop in Korea, not styled for advertising, slightly imperfect and lived-in.";

export function photoPrompt(job: PhotoJob, context: { industryEn: string; mood: string }): ImageRequest {
  if (job.kind === "logo") {
    const color = job.color?.trim();
    return {
      title: "",
      prompt: [
        `A minimal flat logo symbol for ${context.industryEn}: one simple geometric shape, centered, generous empty margin.`,
        `Shape (described in Korean): ${job.scene}`,
        `Single flat color${color ? ` (color name in Korean: ${color})` : ""} on a pure white background, no gradients, no shadows, no photo texture, no frame.`,
        "Symbol only: no letters, no characters, no numbers, no words in any language, no watermarks.",
      ].join("\n"),
      shape: "square", size: "1K", format: "png", maxBytes: AI_PHOTO_MAX_BYTES.square,
    };
  }
  /* 부르는 쪽이 planPhotoMood 를 거치지 않고 넘겨도 연락처 · 주소 · 숫자열 · 금지어가 든 분위기는 싣지 않는다 */
  const mood = sanitizeScene(context.mood);
  const framing = job.kind === "hero"
    ? "Wide landscape photograph for the top of a homepage, one clear scene with some calm empty space."
    : job.kind === "menu"
      ? "Square close-up photograph of a single item as it is served or packed, seen from slightly above."
      : "Square photograph of a single clear subject, simple composition.";
  return {
    title: "",
    prompt: [
      `${framing} Subject area: ${context.industryEn}.`,
      `Scene (described in Korean): ${job.scene}`,
      ...(mood ? [`Shared mood for the whole set (in Korean): ${mood}`] : []),
      PLAIN_LOOK,
      NO_PEOPLE_NO_TEXT,
      "If a hand is needed, show hands only, never a face or body.",
    ].join("\n"),
    shape: job.kind === "hero" ? "landscape" : "square",
    size: job.kind === "hero" ? "2K" : "1K",
    format: "jpeg",
    maxBytes: job.kind === "hero" ? AI_PHOTO_MAX_BYTES.hero : AI_PHOTO_MAX_BYTES.square,
  };
}

/** 만든 결과 하나 — url 은 우리 저장소에 올린 뒤의 https 주소(저장은 부르는 쪽) */
export type PhotoResult = { id: string; ok: boolean; url?: string };

const usableUrl = (url: string | undefined): url is string => typeof url === "string" && /^https:\/\/\S+$/.test(url) && url.length <= 2000;

/* 합성 미리보기 전용 주소(작은 PNG data URL)의 한도 · 판정 — 가벼운 모듈(ai-photo-notice.ts)에 두고 여기서 다시 내보낸다(저장 쪽 image-store.ts 가 이 파일을 가져오지 않게) */
export { AI_PHOTO_PREVIEW_DATA_URL_MAX, isPreviewDataUrl };

/* 바꿔도 되는 자리인가 — 비었거나, 견본 사진이거나, 지난 AI 채우기 · 지난 AI 사진이 넣은 값 그대로일 때(applyAiPhotos · openPhotoJobs 가 같이 쓴다) */
function slotOpen(draft: LandingDraft, id: string): boolean {
  const data = draft.pageData;
  const current = data?.brainwave?.images[id] ?? "";
  // 처음 만들 때 깔리는 업종 고정 사진(사진 모음)도 사장님 사진이 아니다 — 이것을 빼면 로고 말고는 만들 자리가 없다.
  if (!current || isPlaceholderPhoto(current)) return true;
  // 다만 사장님이 편집기에서 고른 · 되살린 사진(기록 pageData.ownerPhotos 하나로 가른다 — photo-mix.ts ownerPhoto)은 사장님 사진이다.
  if (ownerPhoto(data, id)) return false;
  // 지난 AI 사진은 주소로 본다(photo-mix.ts isAiPhoto) — 디자인을 바꿔 다른 자리 이름으로 옮겨 온 AI 사진도 다시 만들 수 있다.
  return isStockPhoto(current) || current === data?.aiFill?.images[id] || isAiPhoto(data, current);
}
const logoOpen = (draft: LandingDraft) => !draft.logoImageUrl || draft.logoImageUrl === draft.pageData?.aiPhotos?.logo;

/**
 * 만들 일 가운데 지금 넣을 수 있는 것만 — 사장님이 올린 사진 자리 · 사장님 로고의 일은 뺀다(만들어도 applyAiPhotos 가 넣지 않으니 값만 나간다).
 * 만드는 길(lib/landing/ai-photos-run.ts)이 AI 를 부르기 전에 거른다.
 */
export function openPhotoJobs(draft: LandingDraft, jobs: PhotoJob[]): PhotoJob[] {
  return jobs.filter((job) => job.id === AI_PHOTO_LOGO_ID ? logoOpen(draft) : slotOpen(draft, job.id));
}

/**
 * 만든 사진을 초안에 넣는다 — 성공한 것만. 바꿔도 되는 자리: 비었거나, 견본 사진이거나, 지난 AI 채우기(aiFill.images) ·
 * 지난 AI 사진(aiPhotos.images)이 넣은 값 그대로일 때. 그 밖의 사진은 사장님이 올린 것이라 그대로 둔다.
 * 로고는 logoImageUrl 이 비었거나 지난 AI 로고와 같을 때만. 하나도 넣지 못했으면 받은 초안을 그대로(같은 객체) 돌려준다 — 기록도 숨김도 바꾸지 않는다.
 * 끝에서 lib/landing/photo-mix.ts 를 지난다 — AI 사진이 보이는 페이지에 남은 고정 사진 자리는 숨긴다(AI 사진이 없으면 아무것도 바꾸지 않는다).
 */
export function applyAiPhotos(draft: LandingDraft, results: PhotoResult[], options: { now?: string; model?: string; allowHost?: (url: string) => boolean; /** 합성 미리보기 전용 — 작은 PNG data URL 도 받는다(위 AI_PHOTO_PREVIEW_DATA_URL_MAX). 운영 길은 넘기지 않는다 */ allowDataUrl?: boolean } = {}): LandingDraft {
  /*
   * allowHost — 받은 주소가 우리 저장소(허용 호스트)의 것인지 부르는 쪽이 판정해 넘긴다. 넘기지 않으면 https 꼴만 본다.
   * 만드는 길(app/api/projects/[projectId]/landing/ai-photos)은 반드시 넘긴다 — 올린 저장소의 공개 주소인지(lib/landing/image-store.ts landingImageHostAllowed).
   * 여기서는 저장소 설정을 읽지 않는다(순수 함수). data URL 은 allowHost 와 따로, allowDataUrl 을 켠 호출(합성 미리보기)에서만 받는다.
   */
  const allowedHost = (url: string) => {
    if (!options.allowHost) return true;
    try { return options.allowHost(url) === true; } catch { return false; }
  };
  const usable = (url: string | undefined): url is string => (usableUrl(url) && allowedHost(url)) || (options.allowDataUrl === true && isPreviewDataUrl(url));
  const data = draft.pageData;
  const bw = data?.brainwave;
  const slots = bw ? PHOTO_SLOTS[bw.page] : undefined;
  if (!data || !bw || !slots) return draft;
  const last = data.aiPhotos;
  const allowed = new Set([slots.hero, ...slots.cards, ...aiCardSlots(bw.page)]);
  const replaceable = (id: string) => slotOpen(draft, id);
  const written: Record<string, string> = {};
  let logo: string | undefined;
  for (const result of results) {
    if (!result.ok || !usable(result.url)) continue;
    if (result.id === AI_PHOTO_LOGO_ID) {
      if (logoOpen(draft)) logo = result.url;
      continue;
    }
    if (allowed.has(result.id) && replaceable(result.id)) written[result.id] = result.url;
  }
  /*
   * 하나도 넣지 못했다 — 받은 초안 그대로(같은 객체). 만든 사진이 0장이면 아무것도 바꾸지 않는다:
   * 여기서 숨김만 바꿔 돌려주면 서버는 저장하고 화면은 '만든 것 없음'으로 새 초안을 버려, 화면이 쥔 updatedAt 이 어긋나 다음 저장 · 공개가 충돌했다(독립 대조 2026-12-24).
   */
  if (!Object.keys(written).length && logo === undefined) return draft;
  /*
   * 초안의 대표 사진(heroImageUrl) — applyHomepageCopy 는 비어 있을 때만 넣는다. 여기서는 거기에 더해, 방금 바꾼 첫 화면 자리의
   * 옛 사진(견본 · 지난 AI 사진)과 같은 값이거나 견본 · 지난 AI 대표 사진일 때도 새 사진으로 맞춘다 — 사장님이 따로 정한 사진이면 그대로.
   */
  const oldHero = bw.images[slots.hero] ?? "";
  const newHero = written[slots.hero];
  const heroFollows = newHero !== undefined && (!draft.heroImageUrl || isPlaceholderPhoto(draft.heroImageUrl) || (oldHero !== "" && draft.heroImageUrl === oldHero) || draft.heroImageUrl === last?.images[slots.hero]);
  const opened = new Set(Object.keys(written));
  const pageData = landingPageDataSchema.parse({
    ...data,
    // 사진을 넣은 자리는 연다(사진 없이 만든 페이지는 사진 자리가 숨김으로 저장돼 있다 — applyHomepageCopy 와 같은 규칙)
    brainwave: { ...bw, images: { ...bw.images, ...written }, hidden: bw.hidden.filter((id) => !opened.has(id)) },
    aiPhotos: {
      at: options.now ?? new Date().toISOString(),
      images: { ...(last?.images ?? {}), ...written },
      logo: logo ?? last?.logo ?? "",
      model: options.model ?? last?.model ?? "",
      ...(last?.stockHidden ? { stockHidden: last.stockHidden } : {}),
    },
  });
  /* AI 사진이 보이는 페이지에 남은 고정 사진 자리(만들지 못한 카드 · 사진 일이 없는 띠 · 마무리 · 첫 화면 사진을 복사해 둔 자리)는 숨긴다 */
  return settlePhotoMix({
    ...draft,
    ...(heroFollows ? { heroImageUrl: newHero } : {}),
    ...(logo !== undefined ? { logoImageUrl: logo } : {}),
    pageData,
  });
}

/**
 * 지금 만들 수 있는 사진 일(사장님이 누른 만들기 기준) — 사진 지시문이 있고(글을 채운 초안), 사장님 사진이 아닌 자리만.
 * 만드는 길(runAiPhotos)과 화면에 알려 주는 수(lib/landing/ai-photos-status.ts · 글 채우기 답의 photoJobs)가 이 한 함수를 쓴다 —
 * 화면의 [사진 만들기] 줄(lib/landing/ai-photo-notice.ts aiPhotoOffer)이 '눌러도 못 만드는 단추'가 되지 않게.
 */
export function photoJobsToMake(draft: LandingDraft, plan: Parameters<typeof planPhotoJobs>[1]): PhotoJob[] {
  const photos = homepageCopyOf(draft.pageData)?.photos;
  return photos ? openPhotoJobs(draft, planPhotoJobs(draft, plan, photos)) : [];
}
