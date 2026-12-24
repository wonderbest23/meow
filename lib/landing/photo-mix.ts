import { isSectorHeroImage, type LandingDraft } from "./domain";
import type { LandingPageData } from "./page-data";
import { photoSetContaining } from "./photo-library";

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
 * 사장님 사진은 건드리지 않는다: 올린 사진은 고정 사진이 아니라 애초에 대상이 아니고,
 * 이 규칙이 숨긴 자리(aiPhotos.stockHidden)에 고정 사진이 다시 보이면 사장님이 편집기에서 고르거나 되살린 것이라 그대로 둔다.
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

/** 사장님이 고른 고정 사진인가 — 규칙이 숨겼던 자리에 고정 사진이 다시 보인다(편집기에서 고르거나 되살렸다) */
export function ownerPickedStock(data: Data, id: string): boolean {
  const bw = data?.brainwave;
  return Boolean(bw && data?.aiPhotos?.stockHidden?.includes(id) && !bw.hidden.includes(id) && isStockPhoto(bw.images[id]));
}

/**
 * 규칙을 지킨 초안을 돌려준다 — 바꿀 것이 없으면 받은 초안 그대로(같은 객체).
 * auto: 방금 저절로 깔린 자리(글 채우기가 넣은 고정 사진) — 예전에 숨겼던 자리여도 사장님이 고른 것이 아니다.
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
    .filter(([id, url]) => !hidden.has(id) && isStockPhoto(url) && (auto.has(id) || !before.includes(id)))
    .map(([id]) => id);
  /* 기록에는 아직 고정 사진인 자리만 남긴다(AI 사진 · 사장님 사진으로 바뀐 자리, 다른 디자인의 자리는 뺀다) */
  const stockHidden = [...new Set([...before.filter((id) => isStockPhoto(bw.images[id])), ...drop])];
  if (!drop.length && stockHidden.length === before.length) return draft;
  return { ...draft, pageData: { ...data, brainwave: { ...bw, hidden: [...bw.hidden, ...drop] }, aiPhotos: { ...record, stockHidden } } };
}
