import { createBusinessTemplate } from "./brainwave/business-content";
import { isSectorHeroImage, type LandingDraft } from "./domain";
import type { LandingPageData } from "./page-data";
import { PHOTO_SLOTS, applyPhotoSet, photoSetContaining } from "./photo-library";

/*
 * 규칙: AI 사진이 쓰이는 홈페이지에는 사업 내용을 모르는 고정 사진이 섞여 보이지 않는다.
 *
 * 고정 사진 = 업종 사진 모음(photo-library.ts) · 업종 대표 사진(domain.ts SECTOR_HERO_IMAGES) — 업종 낱말만 보고 깔려 그 가게가 무엇을 파는지 모른다.
 * 운영에서 본 것(2026-12-24): 소형견 미용실 메뉴 셋 가운데 한 칸만 고양이 사진 · 분식집 '사진' 구역에 고깃집 반찬상 —
 * AI 사진은 대표 · 메뉴 자리에만 들어가고, AI 가 못 채운 자리와 사진 일이 없는 자리(띠 · 마무리 · 첫 화면 사진을 복사해 둔 자리)에는 고정 사진이 남았다.
 *
 * 그래서 사진을 바꾸는 길(AI 사진 넣기 applyAiPhotos · 글 채우기 applyHomepageCopy · 시안 고르기 draftForOption)의 끝에서 이 한 곳을 지난다:
 *   AI 사진이 한 장이라도 보이면 → 보이는 고정 사진 자리를 숨긴다(주소는 지우지 않는다 — 다시 만들면 그 자리부터 AI 사진으로 채우고 연다).
 *   AI 사진이 한 장도 안 보이면 → 아무것도 바꾸지 않는다(동의 안 함 · 한도 · 실패 · 의료 업종은 예전처럼 고정 사진).
 * AI 사진을 한 장도 못 만든 '다시 만들기'도 아무것도 바꾸지 않는다(applyAiPhotos 가 받은 초안을 그대로 돌려주고 서버는 저장하지 않는다).
 * 사장님 사진은 건드리지 않는다: 올린 사진은 고정 사진이 아니라 애초에 대상이 아니고,
 * 사장님이 고른 고정 사진(추천 사진)은 아래 ownerPhoto 한 곳에서 가른다 — 숨기지도(여기) 덮지도(ai-photos.ts slotOpen) 않는다.
 * 사진 자리 목록은 PHOTO_SLOTS 가 아니라 그 페이지의 사진 전부(brainwave.images)를 본다 — 템플릿이 첫 화면 사진을 복사해 둔 자리도 같은 규칙.
 * 규칙 시험: scripts/rule-ai-photos-no-stock-mix.test.ts
 */

/** 고정 사진인가(사진 모음 · 업종 대표 사진) — 주소의 ? 앞만 본다 */
export const isStockPhoto = (url: string | undefined): boolean => Boolean(url) && (Boolean(photoSetContaining([url!])) || isSectorHeroImage(url!));

type Data = LandingPageData | null | undefined;

/** AI 가 만든 사진이 지금 보이는가 — 주소로 본다(디자인을 바꾸면 자리 id 가 달라져도 같은 사진이다). 로고는 사진이 아니다 */
export function aiPhotoShown(data: Data): boolean {
  const bw = data?.brainwave;
  const made = new Set(Object.values(data?.aiPhotos?.images ?? {}).filter(Boolean));
  if (!bw || !made.size) return false;
  const hidden = new Set(bw.hidden);
  return Object.entries(bw.images).some(([id, url]) => made.has(url) && !hidden.has(id));
}

const bare = (url: string | undefined) => (url ?? "").split("?")[0];
const samePhoto = (a: string | undefined, b: string | undefined) => Boolean(a) && bare(a) === bare(b);

/**
 * 그 자리의 지금 고정 사진이 저절로 깔리는 값인가 — 기록이 없는 초안에서 사장님이 고른 것과 가르는 데 쓴다.
 *   추천 사진 목록(사진 모음)에 없는 고정 사진(업종 대표 사진)  사장님이 고를 길이 없다 — 늘 저절로 깔린 것
 *   글 채우기가 그 자리에 넣은 값(aiFill.images)                 저절로 깔린 것
 *   사진 자리 표(PHOTO_SLOTS)의 자리                             업종 사진 한 벌의 자리 배치(applyPhotoSet — 만들기 · 글 채우기 · 시안 고르기가 같이 쓴다)와 같을 때만.
 *                                                                템플릿이 복사해 둔 첫 화면 사진은 한 벌을 깔 때 바뀌므로 이 자리에 남지 않는다
 *   표 밖의 자리(템플릿이 첫 화면 사진을 복사해 둔 자리)          지금 첫 화면 사진 · 글 채우기가 깐 첫 화면 사진 · 모음의 대표 사진 · 템플릿 기본 사진과 같을 때
 */
function autoLaidStock(data: LandingPageData, id: string): boolean {
  const bw = data.brainwave!;
  const url = bw.images[id];
  const set = photoSetContaining([url]);
  if (!set) return true;
  if (url === data.aiFill?.images[id]) return true;
  const slots = PHOTO_SLOTS[bw.page];
  if (slots && [slots.hero, ...slots.cards, slots.band, slots.closing].includes(id)) return samePhoto(applyPhotoSet({}, bw.page, set)[id], url);
  if (samePhoto(set.hero, url)) return true;
  if (slots && (samePhoto(bw.images[slots.hero], url) || samePhoto(data.aiFill?.images[slots.hero], url))) return true;
  try {
    return Boolean(data.businessContent) && samePhoto(createBusinessTemplate(data.businessContent!, bw.page).images[id], url);
  } catch { return false; }
}

/**
 * 사장님이 고른 사진인가 — 숨기기(settlePhotoMix)와 덮기(ai-photos.ts slotOpen)가 같이 보는 한 곳.
 *   ① 기록: 편집기에서 고른 자리(pageData.ownerPhotos)이고 지금 주소가 기록과 같다 — 저절로 깔린 값과 같은 추천 사진을 골랐어도 사장님 것
 *   ② 되살림: 이 규칙이 숨긴 자리(aiPhotos.stockHidden)에 고정 사진이 다시 보인다 — 편집기 '숨긴 것'에서 되살렸다
 *   ③ 기록이 없는 예전 초안: 그 자리에 저절로 깔리는 값과 다른 고정 사진 — 편집기에서 고르지 않고는 올 수 없다
 * 올린 사진(고정 사진이 아닌 주소)은 여기서 묻지 않아도 숨기기 · 덮기의 대상이 아니다.
 */
export function ownerPhoto(data: Data, id: string): boolean {
  const bw = data?.brainwave;
  const url = bw?.images[id];
  if (!data || !bw || !url) return false;
  if (data.ownerPhotos?.[id] === url) return true;
  if (!isStockPhoto(url)) return false;
  if (data.aiPhotos?.stockHidden?.includes(id) && !bw.hidden.includes(id)) return true;
  return !autoLaidStock(data, id);
}

/**
 * 편집기에서 고른 사진 기록 — 지금도 그 자리에 그 사진이 있는 것만 남긴다(되돌리거나 다른 사진으로 바꾼 자리는 뺀다). 남는 것이 없으면 칸을 두지 않는다.
 */
export function settleOwnerPhotos(picked: Record<string, string> | undefined, images: Record<string, string>): Record<string, string> | undefined {
  const kept = Object.entries(picked ?? {}).filter(([id, url]) => url && images[id] === url);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/**
 * 디자인을 바꿔 사진을 같은 역할 자리로 옮길 때(pick-three.ts carryPhotos) — 사장님이 고른 사진은 새 자리에서도 사장님 것이다.
 * pairs: [새 자리, 옛 자리]. 옛 초안에서 사장님 것이던 사진이 새 자리에 그대로 옮겨졌을 때만 적는다.
 */
export function carryOwnerPhotos(from: Data, images: Record<string, string>, pairs: Array<[string, string]>): Record<string, string> | undefined {
  const carried: Record<string, string> = {};
  for (const [target, source] of pairs) {
    const url = from?.brainwave?.images[source];
    if (url && images[target] === url && ownerPhoto(from, source)) carried[target] = url;
  }
  return Object.keys(carried).length ? carried : undefined;
}

/**
 * 규칙을 지킨 초안을 돌려준다 — 바꿀 것이 없으면 받은 초안 그대로(같은 객체).
 * auto: 방금 저절로 깔린 자리(글 채우기가 넣은 고정 사진) — 사장님이 고른 것이 아니다.
 */
export function settlePhotoMix<T extends Pick<LandingDraft, "pageData">>(draft: T, options: { auto?: Iterable<string> } = {}): T {
  const data = draft.pageData;
  const bw = data?.brainwave;
  const record = data?.aiPhotos;
  if (!data || !bw || !record || !aiPhotoShown(data)) return draft;
  const hidden = new Set(bw.hidden);
  const auto = new Set(options.auto ?? []);
  const before = record.stockHidden ?? [];
  const drop = Object.entries(bw.images)
    .filter(([id, url]) => !hidden.has(id) && isStockPhoto(url) && (auto.has(id) || !ownerPhoto(data, id)))
    .map(([id]) => id);
  /* 기록에는 아직 고정 사진인 자리만 남긴다(AI 사진 · 사장님 사진으로 바뀐 자리, 다른 디자인의 자리는 뺀다) */
  const stockHidden = [...new Set([...before.filter((id) => isStockPhoto(bw.images[id])), ...drop])];
  if (!drop.length && stockHidden.length === before.length) return draft;
  return { ...draft, pageData: { ...data, brainwave: { ...bw, hidden: [...bw.hidden, ...drop] }, aiPhotos: { ...record, stockHidden } } };
}
