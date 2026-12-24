import { switchHomepageDesign } from "./ai-fill";
import { offersAiPhotos, wantsAiPhotos } from "./ai-fill-auto";
import { BRAINWAVE_DEFAULT_FOR_TEMPLATE, designPageForSector } from "./brainwave/catalog";
import { BUSINESS_DESIGNED_PAGES, createBusinessTemplate } from "./brainwave/business-content";
import type { LandingDraft, LandingSiteRecord } from "./domain";
import type { MessageKey } from "../i18n/messages/ko";
import { PHOTO_SLOTS, applyPhotoSet, photoSetContaining } from "./photo-library";
import { carryOwnerPhotos, settlePhotoMix } from "./photo-mix";
import type { BrainwaveData } from "./page-data";
import { themeForSector, type LandingThemeId } from "./themes";
import { LOOK_PAGE, type DesignLook } from "./design-look";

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
/** look — AI 시안(설계도 · 시안 그림 주소). 있으면 디자인은 동네 가게 2(LOOK_PAGE), 색 · 모양은 설계도(lib/landing/design-look.ts) */
export type HomepageDraftOption = { page: string; theme: HomepagePickTheme; look?: DesignLook; image?: string };

/** AI 시안 셋 — 초안에 그려 둔 설계도(pageData.lookDrafts)가 셋이면 그것, 아니면 빈 목록(화면은 예전 시안 셋을 쓴다) */
export function homepageLookOptions(draft: LandingDraft | null | undefined): HomepageDraftOption[] {
  const items = draft?.pageData?.lookDrafts?.items ?? [];
  if (items.length !== 3 || !draft?.pageData?.brainwave) return [];
  return items.map(({ look, image }) => ({ page: LOOK_PAGE, theme: undefined, look, ...(image ? { image } : {}) }));
}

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
  if (option.look) return { mood: `homepage.pick.look.${option.look.direction}` as MessageKey, design: "homepage.pick.look.design" as MessageKey };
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
/** 디자인을 바꿀 때 사진이 옮겨 가는 자리 — [새 자리, 옛 자리](같은 역할끼리: 첫 화면 · 카드 차례대로 · 띠 · 마무리) */
function photoSlotPairs(fromPage: string, toPage: string): Array<[string, string]> {
  const fromSlots = PHOTO_SLOTS[fromPage], toSlots = PHOTO_SLOTS[toPage];
  if (!fromSlots || !toSlots) return [];
  const pairs: Array<[string | undefined, string | undefined]> = [[toSlots.hero, fromSlots.hero], ...toSlots.cards.map((id, index): [string, string | undefined] => [id, fromSlots.cards[index]]), [toSlots.band, fromSlots.band], [toSlots.closing, fromSlots.closing]];
  return pairs.filter((pair): pair is [string, string] => Boolean(pair[0] && pair[1]));
}
function carryPhotos(from: BrainwaveData, to: BrainwaveData): Record<string, string> {
  const toSlots = PHOTO_SLOTS[to.page];
  if (!toSlots) return to.images;
  const images = { ...to.images };
  const templateHero = images[toSlots.hero];
  const slots = [toSlots.hero, ...toSlots.cards, toSlots.band, toSlots.closing].filter((id): id is string => Boolean(id));
  for (const id of slots) delete images[id];
  for (const [target, source] of photoSlotPairs(from.page, to.page)) if (from.images[source]) images[target] = from.images[source];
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
    if (nextBw) {
      const images = carryPhotos(bw, nextBw);
      /* 사장님이 고른 사진은 새 자리에서도 사장님 것 — 기록의 자리 이름을 새 디자인의 것으로 옮긴다(옛 디자인의 자리 이름은 버린다). 옮겨 온 자리는 연다(고른 사진은 보여야 한다) */
      const { ownerPhotos: _old, ...rest } = next.pageData!;
      void _old;
      const ownerPhotos = carryOwnerPhotos(data, images, photoSlotPairs(bw.page, nextBw.page));
      const hidden = ownerPhotos ? nextBw.hidden.filter((id) => !(id in ownerPhotos)) : nextBw.hidden;
      next = { ...next, pageData: { ...rest, brainwave: { ...nextBw, images, hidden }, ...(ownerPhotos ? { ownerPhotos } : {}) } };
    }
  }
  const pageData = { ...next.pageData! };
  if (option.theme) pageData.theme = option.theme; else delete pageData.theme;
  /* AI 시안 — 설계도를 걸고, 구역 순서도 설계도대로(편집기의 '순서 바꾸기'와 같은 칸). 예전 시안이면 설계도를 뗀다 */
  if (option.look && pageData.brainwave) {
    pageData.look = option.look;
    pageData.brainwave = { ...pageData.brainwave, order: [...option.look.order] };
  } else delete pageData.look;
  /* 옮겨 온 사진에 AI 사진이 있으면 새 디자인에 새로 깔린 고정 사진 자리는 숨긴다(lib/landing/photo-mix.ts) */
  return settlePhotoMix({ ...next, pageData });
}

/** 고르기 — 시안의 모습 + 고른 때(pickedAt), '고르기 전' 표시는 지운다. 저장은 화면의 기존 저장 길(saveDraft · expectedUpdatedAt) */
export function chooseHomepageDraft(draft: LandingDraft, option: HomepageDraftOption, now: string): LandingDraft {
  const chosen = draftForOption(draft, option);
  const pageData = { ...chosen.pageData!, pickedAt: now };
  delete pageData.pickPending;
  /* 시안 그림 주소는 고르는 화면에서만 쓴다 — 공개 페이지 자료에 딸려 가지 않게 뗀다(검토) */
  delete pageData.lookDrafts;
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
  /* AI 시안 셋을 그려 적은 저장(lookDrafts.at)도 사장님 손이 아니다 — 글 채우기 뒤 그림을 그리느라 몇십 초 늦게 저장된다 */
  const stamp = site.draft.pageData?.lookDrafts?.at ?? site.draft.pageData?.aiFill?.at ?? site.createdAt;
  const made = Date.parse(stamp);
  return Number.isFinite(updated) && Number.isFinite(made) && updated - made < UNTOUCHED_MS;
}

/** 고른 뒤 사진 단계 — 동의를 받은 계정만 저절로 만든다(make) · 아직이면 묻는다(ask) · 꺼짐 · 거절은 건너뛴다(skip) */
/** AI 시안을 그리기 전 — 그림 엔진을 쓸 수 있는데 아직 동의하지 않았으면 먼저 묻는다(ask). 그 밖(동의 · 거절 · 엔진 없음)은 바로 그린다(서버가 동의 없으면 그림 없이 설계도만) */
export function draftsStepBeforePick(reply: Parameters<typeof wantsAiPhotos>[0]): "ask" | "draw" {
  return offersAiPhotos(reply) ? "ask" : "draw";
}

export function photoStepAfterPick(reply: Parameters<typeof wantsAiPhotos>[0]): "make" | "ask" | "skip" {
  if (wantsAiPhotos(reply)) return "make";
  if (offersAiPhotos(reply)) return "ask";
  return "skip";
}
