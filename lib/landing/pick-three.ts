import { switchHomepageDesign } from "./ai-fill";
import { offersAiPhotos, wantsAiPhotos } from "./ai-fill-auto";
import { BRAINWAVE_DEFAULT_FOR_TEMPLATE, designPageForSector } from "./brainwave/catalog";
import { BUSINESS_DESIGNED_PAGES, createBusinessTemplate } from "./brainwave/business-content";
import type { LandingDraft, LandingSiteRecord } from "./domain";
import type { MessageKey } from "../i18n/messages/ko";
import { PHOTO_SLOTS, applyPhotoSet, photoSetContaining } from "./photo-library";
import type { BrainwaveData } from "./page-data";
import { themeForSector, type LandingThemeId } from "./themes";

/*
 * 홈페이지 시안 셋 고르기(2026-12-18 사장님 결정 — "사용자가 복잡하게 느껴지면 안 돼").
 *
 * 처음 만든 홈페이지는 디자인 하나를 몰래 정해 주지 않고, 진짜 시안 셋을 보여 주고 한 번 눌러 고르게 한다.
 * 색 · 글꼴 · 디자인 고르기를 앞에 늘어놓지 않는다 — 셋은 모두 같은 AI 글 · 같은 사진이고 디자인과 색만 다르다.
 *
 *   첫째  오늘 주던 그 디자인 · 색(업종으로 고른 디자인 → 없으면 템플릿 기본, 업종 색) — 고르지 않고 넘어가도 예전과 같다
 *   둘째 · 셋째  다음으로 어울리는 디자인 · 색. 병원이 아닌 사업에 병원 디자인은 넣지 않는다(병원 글자리 · 진료 안내가 어색하다).
 *               병원은 병원 디자인 그대로 색만 바꾼다. '작업 사례' 칸이 있는 갤러리형은 대신 넣지 않는다(사진 업종만 첫째로 받는다).
 *   이름  문구 표 열쇠 둘(분위기 + 디자인) — "따뜻한 동네 가게"
 *
 * 같은 입력이면 늘 같은 셋(무작위 없음). 규칙 시험: scripts/homepage-pick-three.test.ts
 */

export const HOMEPAGE_PICK_MEDICAL = "0-2385";
export type HomepagePickTheme = LandingThemeId | undefined;
export type HomepageDraftOption = { page: string; theme: HomepagePickTheme };

/** 디자인마다 다음으로 어울리는 디자인 둘 — 병원 디자인은 병원만, 갤러리형은 대신 넣지 않는다 */
const NEXT_PAGES: Record<string, [string, string]> = {
  "0-2226": ["1-2226", "0-1102"],
  "1-2226": ["0-2226", "0-1102"],
  "0-1102": ["1-2226", "0-290"],
  "0-290": ["1-2226", "0-1102"],
  "0-421": ["0-290", "1-2226"],
  [HOMEPAGE_PICK_MEDICAL]: [HOMEPAGE_PICK_MEDICAL, HOMEPAGE_PICK_MEDICAL],
};
/** 색마다 다음으로 어울리는 색 둘 — 첫째 색은 들어 있지 않아 셋이 늘 서로 다르다 */
const NEXT_THEMES: Record<string, [HomepagePickTheme, HomepagePickTheme]> = {
  warm: ["vivid", undefined],
  fresh: [undefined, "modern"],
  luxe: ["modern", undefined],
  vivid: ["warm", undefined],
  modern: [undefined, "luxe"],
  base: ["modern", "warm"],
};

/** 오늘 처음 주던 디자인 · 색 — lib/landing/from-plan.ts landingDraftFromPlan 과 같은 규칙 */
export function todaysHomepageDesign(sectorText: string, templateId: string): HomepageDraftOption {
  return { page: designPageForSector(sectorText) ?? BRAINWAVE_DEFAULT_FOR_TEMPLATE[templateId] ?? "0-290", theme: themeForSector(sectorText) };
}

/** 첫 디자인 · 색에서 시안 셋 — 화면은 막 만든 초안의 디자인 · 색을 넘긴다 */
export function homepageDraftOptionsFrom(first: HomepageDraftOption): HomepageDraftOption[] {
  const page = BUSINESS_DESIGNED_PAGES.has(first.page) ? first.page : "0-290";
  const pages = NEXT_PAGES[page] ?? NEXT_PAGES["0-290"];
  const themes = NEXT_THEMES[first.theme ?? "base"] ?? NEXT_THEMES.base;
  return [{ page: first.page, theme: first.theme }, { page: pages[0], theme: themes[0] }, { page: pages[1], theme: themes[1] }];
}

/** 업종 글 · 템플릿으로 시안 셋 */
export function homepageDraftOptions(sectorText: string, templateId: string): HomepageDraftOption[] {
  return homepageDraftOptionsFrom(todaysHomepageDesign(sectorText, templateId));
}

const DESIGN_NAME: Record<string, string> = { "0-2226": "local", "1-2226": "local2", "0-1102": "shop", "0-290": "consult", "0-421": "gallery", [HOMEPAGE_PICK_MEDICAL]: "clinic" };
/** 시안 이름 — 문구 표 열쇠 둘(분위기 · 디자인). 화면은 homepage.pick.name 으로 잇는다 */
export function homepagePickNameKeys(option: HomepageDraftOption): { mood: MessageKey; design: MessageKey } {
  return { mood: `homepage.pick.mood.${option.theme ?? "base"}` as MessageKey, design: `homepage.pick.design.${DESIGN_NAME[option.page] ?? "consult"}` as MessageKey };
}

/** 사업 정보 — 디자인 바꾸기(components/homepage-kit-panel.tsx pickTemplate)와 같은 원천 */
function contentOf(draft: LandingDraft) {
  return {
    businessName: draft.businessName.trim() || draft.pageData?.businessContent?.businessName || "",
    ...(draft.pageData?.businessContent?.headline ? { headline: draft.pageData.businessContent.headline } : {}),
    offer: draft.offerTitle, description: draft.offerDescription, customer: draft.pageData?.businessContent?.customer ?? "",
    price: draft.priceLabel, cta: draft.ctaLabel, image: draft.heroImageUrl,
  };
}

/**
 * 같은 사진 — 새 디자인의 사진 자리(첫 화면 · 카드 · 띠 · 마무리)에 지금 사진을 역할대로 옮기고, 빈 자리는 같은 업종 사진 모음으로 채운다.
 * 새 템플릿에 딸려 온 견본 사진(첫 화면 사진을 복사해 둔 자리 포함)은 남기지 않는다 — 셋이 모두 같은 사진이어야 한다.
 */
function carryPhotos(from: BrainwaveData, to: BrainwaveData): Record<string, string> {
  const fromSlots = PHOTO_SLOTS[from.page], toSlots = PHOTO_SLOTS[to.page];
  if (!toSlots) return to.images;
  const images = { ...to.images };
  const templateHero = images[toSlots.hero];
  const slots = [toSlots.hero, ...toSlots.cards, toSlots.band, toSlots.closing].filter((id): id is string => Boolean(id));
  for (const id of slots) delete images[id];
  if (fromSlots) {
    const take = (target: string | undefined, source: string | undefined) => { if (target && source && from.images[source]) images[target] = from.images[source]; };
    take(toSlots.hero, fromSlots.hero);
    toSlots.cards.forEach((id, index) => take(id, fromSlots.cards[index]));
    take(toSlots.band, fromSlots.band);
    take(toSlots.closing, fromSlots.closing);
  }
  const set = photoSetContaining(Object.values(from.images));
  const filled = set ? applyPhotoSet(images, to.page, set) : images;
  /* 템플릿이 첫 화면 사진을 복사해 둔 다른 자리도 새 첫 화면 사진으로 */
  const hero = filled[toSlots.hero];
  if (templateHero && hero) for (const [id, url] of Object.entries(filled)) if (url === templateHero && !slots.includes(id)) filled[id] = hero;
  return filled;
}

/**
 * 시안 하나의 모습 — 디자인이 다르면 디자인 바꾸기와 같은 길(switchHomepageDesign: AI 글을 새 디자인의 같은 역할 자리로)로 옮기고,
 * 지금 깔린 사진 모음을 새 디자인의 사진 자리에 그대로 깐다(셋 모두 같은 사진). 색은 pageData.theme.
 */
export function draftForOption(draft: LandingDraft, option: HomepageDraftOption): LandingDraft {
  const data = draft.pageData;
  const bw = data?.brainwave;
  if (!data || !bw) return draft;
  let next = draft;
  if (option.page !== bw.page) {
    const businessContent = contentOf(draft);
    const base: LandingDraft = { ...draft, pageData: { ...data, businessContent } };
    /* sourceSnapshot 의 칸 이름(노드 id)은 옛 디자인 것이다 — 디자인 바꾸기(components/homepage-kit-panel.tsx pickTemplate)와 같다 */
    next = switchHomepageDesign(base, option.page, () => createBusinessTemplate(businessContent, option.page));
    const nextBw = next.pageData?.brainwave;
    if (nextBw) next = { ...next, pageData: { ...next.pageData!, brainwave: { ...nextBw, images: carryPhotos(bw, nextBw) } } };
  }
  const pageData = { ...next.pageData! };
  if (option.theme) pageData.theme = option.theme; else delete pageData.theme;
  return { ...next, pageData };
}

/** 고르기 — 시안의 모습 + 고른 때(pickedAt), '고르기 전' 표시는 지운다. 저장은 화면의 기존 저장 길(saveDraft · expectedUpdatedAt) */
export function chooseHomepageDraft(draft: LandingDraft, option: HomepageDraftOption, now: string): LandingDraft {
  const chosen = draftForOption(draft, option);
  const pageData = { ...chosen.pageData!, pickedAt: now };
  delete pageData.pickPending;
  return { ...chosen, pageData };
}

/**
 * 고르는 화면을 보일까 — 이 흐름에서 막 만든 홈페이지(pickPending)이고, 아직 고르지 않았고, 공개한 적이 없을 때만.
 * 표시가 없는 옛 초안은 이미 고른 것으로 본다. 예시 홈페이지 · 남의 홈페이지는 화면이 따로 거른다(editable · isSamplePlan).
 */
export function needsHomepagePick(site: LandingSiteRecord | null | undefined): boolean {
  const data = site?.draft.pageData;
  if (!site || !data?.brainwave || data.pickPending !== true || data.pickedAt) return false;
  if (site.status !== "draft" || site.publishedVersion !== null || site.versions.length > 0) return false;
  return untouchedSinceMade(site);
}

/*
 * 손대지 않은 그대로인가 — 마지막 저장이 만든 때(채우기 전) 또는 글 채우기 때와 같다(몇 초 안).
 * 저장소가 모든 저장에서 표시를 지우지만(clearPickPending), 그 앞에 남은 초안까지 막는 두 번째 울타리(검토 B1):
 * 사장님이 고친 초안을 시안으로 바꾸면 손으로 고친 글 · 숨긴 칸 · 다른 사진이 사라진다.
 */
const UNTOUCHED_MS = 5000;
function untouchedSinceMade(site: LandingSiteRecord): boolean {
  const updated = Date.parse(site.updatedAt);
  const stamp = site.draft.pageData?.aiFill?.at ?? site.createdAt;
  const made = Date.parse(stamp);
  return Number.isFinite(updated) && Number.isFinite(made) && updated - made < UNTOUCHED_MS;
}

/** 고른 뒤 사진 단계 — 동의를 받은 계정만 저절로 만든다(make) · 아직이면 묻는다(ask) · 꺼짐 · 거절은 건너뛴다(skip) */
export function photoStepAfterPick(reply: Parameters<typeof wantsAiPhotos>[0]): "make" | "ask" | "skip" {
  if (wantsAiPhotos(reply)) return "make";
  if (offersAiPhotos(reply)) return "ask";
  return "skip";
}
