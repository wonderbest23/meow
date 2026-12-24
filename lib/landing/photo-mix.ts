import { isSectorHeroImage, type LandingDraft } from "./domain";
import type { BrainwaveData, LandingPageData } from "./page-data";
import { PHOTO_SLOTS, applyPhotoSet, photoSetContaining } from "./photo-library";

/*
 * 규칙: AI 사진이 쓰이는 홈페이지에는 사업 내용을 모르는 고정 사진이 섞여 보이지 않는다.
 *
 * 고정 사진 = 업종 사진 모음(photo-library.ts) · 업종 대표 사진(domain.ts SECTOR_HERO_IMAGES) — 업종 낱말만 보고 깔려 그 가게가 무엇을 파는지 모른다.
 * 운영에서 본 것(2026-12-24): 소형견 미용실 메뉴 셋 가운데 한 칸만 고양이 사진 · 분식집 '사진' 구역에 고깃집 반찬상 —
 * AI 사진은 대표 · 메뉴 자리에만 들어가고, AI 가 못 채운 자리와 사진 일이 없는 자리(띠 · 마무리 · 첫 화면 사진을 복사해 둔 자리)에는 고정 사진이 남았다.
 *
 * 그래서 사진을 바꾸는 길(AI 사진 넣기 applyAiPhotos · 글 채우기 applyHomepageCopy · 디자인 바꾸기 carryDesignPhotos)의 끝에서 이 한 곳(settlePhotoMix)을 지난다:
 *   AI 사진이 한 장이라도 보이면 → 보이는 고정 사진 자리를 숨긴다(주소는 지우지 않는다 — 다시 만들면 그 자리부터 AI 사진으로 채우고 연다).
 *   AI 사진이 한 장도 안 보이면 → 아무것도 바꾸지 않는다(동의 안 함 · 한도 · 실패 · 의료 업종은 예전처럼 고정 사진).
 * AI 사진을 한 장도 못 만든 '다시 만들기'도 아무것도 바꾸지 않는다(applyAiPhotos 가 받은 초안을 그대로 돌려주고 서버는 저장하지 않는다).
 *
 * 사장님 것 판정은 기록 하나다(ownerPhoto) — 짐작하지 않는다:
 *   pageData.ownerPhotos 에 그 자리 → 지금 주소가 적혀 있을 때만 사장님이 고른 고정 사진이다. 숨기지도(여기) 덮지도(ai-photos.ts slotOpen) 않는다.
 *   적는 곳은 사장님의 행동뿐이다 — 편집기에서 추천 사진 고르기(pickEditorPhoto) · '숨긴 것'에서 되살리기(reviveEditorHidden). lib/landing/editor-async.ts
 *   기록이 없으면 어떤 고정 사진이든 저절로 깔린 것으로 본다(사진 일을 만들고, AI 사진이 보이면 숨긴다). 올린 사진은 고정 사진이 아니라 애초에 대상이 아니다.
 *   예전에는 기록 없는 초안에서 '저절로 깔리는 값과 다른가' · '숨겼던 자리가 다시 보이는가'로 짐작했다 — 두 모음에 같이 든 사진 · 디자인 바꾸기 · 낡은 숨김 기록에서
 *   짐작이 틀려, 손대지 않은 가게의 사진 일이 빠지고 고정 사진이 AI 사진 옆에 보였다(두 번째 독립 대조 2026-12-24). 출시 전이라 옛 초안을 위한 짐작은 두지 않는다.
 * 숨김 기록(aiPhotos.stockHidden)은 판정에 쓰지 않는다 — 지금 페이지에서 매번 새로 계산해 적는 값일 뿐이다(숨겨진 · 사장님 것이 아닌 고정 사진 자리).
 * 사진 자리 목록은 PHOTO_SLOTS 가 아니라 그 페이지의 사진 전부(brainwave.images)를 본다 — 템플릿이 첫 화면 사진을 복사해 둔 자리도 같은 규칙.
 * 규칙 시험: scripts/rule-ai-photos-no-stock-mix.test.ts
 */

/** 고정 사진인가(사진 모음 · 업종 대표 사진) — 주소의 ? 앞만 본다 */
export const isStockPhoto = (url: string | undefined): boolean => Boolean(url) && (Boolean(photoSetContaining([url!])) || isSectorHeroImage(url!));

type Data = LandingPageData | null | undefined;

/**
 * AI 가 만든 사진인가 — 자리 이름이 아니라 주소로 본다: 디자인을 바꾸면 자리 이름이 달라지고, 템플릿이 첫 화면 사진을 복사해 둔 자리도 같은 사진이다.
 * AI 사진의 주소는 만든 것마다 하나뿐이고 사장님이 다른 자리에 고를 길이 없다(추천 사진은 고정 사진, 올린 사진은 새 주소). 로고는 사진이 아니다.
 */
export function isAiPhoto(data: Data, url: string | undefined): boolean {
  return Boolean(url) && Object.values(data?.aiPhotos?.images ?? {}).includes(url!);
}

/** AI 가 만든 사진이 지금 보이는가 */
export function aiPhotoShown(data: Data): boolean {
  const bw = data?.brainwave;
  const made = new Set(Object.values(data?.aiPhotos?.images ?? {}).filter(Boolean));
  if (!bw || !made.size) return false;
  const hidden = new Set(bw.hidden);
  return Object.entries(bw.images).some(([id, url]) => made.has(url) && !hidden.has(id));
}

/**
 * 사장님이 고른 사진인가 — 숨기기(settlePhotoMix)와 덮기(ai-photos.ts slotOpen)가 같이 보는 한 곳.
 * 기록(pageData.ownerPhotos)에 그 자리 → 지금 주소가 적혀 있을 때만 참이다. 다른 것으로 짐작하지 않는다.
 */
export function ownerPhoto(data: Data, id: string): boolean {
  const url = data?.brainwave?.images[id];
  return Boolean(url) && data?.ownerPhotos?.[id] === url;
}

/**
 * 사장님 사진 기록 — 지금도 그 자리에 그 사진이 있는 것만 남긴다(되돌리거나 다른 사진으로 바꾼 자리는 뺀다). 남는 것이 없으면 칸을 두지 않는다.
 */
export function settleOwnerPhotos(picked: Record<string, string> | undefined, images: Record<string, string>): Record<string, string> | undefined {
  const kept = Object.entries(picked ?? {}).filter(([id, url]) => url && images[id] === url);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** 사장님이 고른 사진 자리 전부 — 고정 사진을 까는 길(photo-library.ts applyPhotoSet)이 건드리지 않을 자리 */
export function ownerPhotoIds(data: Data): string[] {
  return Object.keys(data?.ownerPhotos ?? {}).filter((id) => ownerPhoto(data, id));
}

/** 숨김 기록 — 지금 페이지에서 숨겨져 있고 사장님 것이 아닌 고정 사진 자리. 저장된 값을 읽지 않고 매번 새로 센다 */
export function stockHiddenOf(data: LandingPageData): string[] {
  const bw = data.brainwave;
  if (!bw) return [];
  const hidden = new Set(bw.hidden);
  return Object.entries(bw.images).filter(([id, url]) => hidden.has(id) && isStockPhoto(url) && !ownerPhoto(data, id)).map(([id]) => id);
}

function settleData(data: LandingPageData, auto: Set<string>): LandingPageData {
  const bw = data.brainwave;
  const record = data.aiPhotos;
  if (!bw || !record || !aiPhotoShown(data)) return data;
  const hidden = new Set(bw.hidden);
  const drop = Object.entries(bw.images)
    .filter(([id, url]) => !hidden.has(id) && isStockPhoto(url) && (auto.has(id) || !ownerPhoto(data, id)))
    .map(([id]) => id);
  const brainwave = drop.length ? { ...bw, hidden: [...bw.hidden, ...drop] } : bw;
  /* 방금 저절로 깔린 자리(auto)는 기록이 있어도 사장님 것이 아니다 — 숨긴 자리로 센다 */
  const stockHidden = [...new Set([...stockHiddenOf({ ...data, brainwave }), ...drop])];
  const before = record.stockHidden ?? [];
  if (!drop.length && before.length === stockHidden.length && before.every((id, index) => id === stockHidden[index])) return data;
  return { ...data, brainwave, aiPhotos: { ...record, stockHidden } };
}

/**
 * 규칙을 지킨 초안을 돌려준다 — 바꿀 것이 없으면 받은 초안 그대로(같은 객체).
 * auto: 방금 저절로 깔린 자리(글 채우기가 넣은 고정 사진) — 사장님이 고른 것이 아니다.
 */
export function settlePhotoMix<T extends Pick<LandingDraft, "pageData">>(draft: T, options: { auto?: Iterable<string> } = {}): T {
  const data = draft.pageData;
  if (!data) return draft;
  const next = settleData(data, new Set(options.auto ?? []));
  return next === data ? draft : { ...draft, pageData: next };
}

/** 디자인을 바꿀 때 사진이 옮겨 가는 자리 — [새 자리, 옛 자리](같은 역할끼리: 첫 화면 · 카드 차례대로 · 띠 · 마무리) */
function photoSlotPairs(fromPage: string, toPage: string): Array<[string, string]> {
  const fromSlots = PHOTO_SLOTS[fromPage], toSlots = PHOTO_SLOTS[toPage];
  if (!fromSlots || !toSlots) return [];
  const pairs: Array<[string | undefined, string | undefined]> = [[toSlots.hero, fromSlots.hero], ...toSlots.cards.map((id, index): [string, string | undefined] => [id, fromSlots.cards[index]]), [toSlots.band, fromSlots.band], [toSlots.closing, fromSlots.closing]];
  return pairs.filter((pair): pair is [string, string] => Boolean(pair[0] && pair[1]));
}
/**
 * 같은 사진 — 새 디자인의 사진 자리(첫 화면 · 카드 · 띠 · 마무리)에 지금 사진을 역할대로 옮기고, 빈 자리는 지금 깔린 업종 사진 모음으로 채운다.
 * 새 템플릿에 딸려 온 사진(첫 화면 사진을 복사해 둔 자리 포함)은 남기지 않는다. 모음은 깔린 사진에서 되찾는다 — 업종 글을 몰라도 같은 한 벌이 깔린다.
 * keep: 사장님이 고른 사진이 옮겨 온 자리 — 빈 자리를 채울 때 덮지 않는다(고른 사진이 첫 화면 사진과 같은 주소여도).
 */
function carryPhotos(from: BrainwaveData, to: BrainwaveData, keep: Iterable<string> = []): Record<string, string> {
  const toSlots = PHOTO_SLOTS[to.page];
  if (!toSlots) return to.images;
  const images = { ...to.images };
  const templateHero = images[toSlots.hero];
  const slots = [toSlots.hero, ...toSlots.cards, toSlots.band, toSlots.closing].filter((id): id is string => Boolean(id));
  for (const id of slots) delete images[id];
  for (const [target, source] of photoSlotPairs(from.page, to.page)) if (from.images[source]) images[target] = from.images[source];
  const set = photoSetContaining(Object.values(from.images));
  const filled = set ? applyPhotoSet(images, to.page, set, keep) : images;
  /* 템플릿이 첫 화면 사진을 복사해 둔 다른 자리도 새 첫 화면 사진으로 */
  const hero = filled[toSlots.hero];
  if (templateHero && hero) for (const [id, url] of Object.entries(filled)) if (url === templateHero && !slots.includes(id)) filled[id] = hero;
  return filled;
}

/** 디자인을 바꾸기 전에 뗄 것 — 사진 기록(사장님 사진 · AI 사진)의 자리 이름은 옛 디자인 것이다. 새 디자인에는 carryDesignPhotos 가 새 자리 이름으로 다시 적는다 */
export function withoutPhotoRecords(data: LandingPageData): LandingPageData {
  const { ownerPhotos: _owner, aiPhotos: _made, ...rest } = data;
  void _owner; void _made;
  return rest;
}

/**
 * 디자인 바꾸기의 사진 — 디자인을 바꾸는 길 셋(패널 switchHomepageDesign · 편집기 안 switchDesignData · 시안 고르기 draftForOption)이 모두 지나는 한 곳.
 * from: 바꾸기 전 페이지(옛 디자인의 사진 · 숨김 · 기록) · to: 새 디자인에 글을 옮겨 담은 페이지(사진 기록 없이 — withoutPhotoRecords).
 *   사진        같은 역할 자리로 옮긴다(carryPhotos). 옛 디자인에서 보이던 사진은 새 자리에서도 보인다(새 템플릿이 그 자리를 숨겨 두었어도 연다)
 *   사장님 사진  옮겨 간 자리 이름으로 다시 적는다. 옮길 자리가 없으면 기록도 없다(사진이 없으니)
 *   AI 사진     옮겨 간 자리 이름으로 다시 적는다 — 새 자리에서도 '지난 AI 사진'이라 다시 만들 수 있다
 *   사장님 숨김  숨긴 사진은 옮겨 간 자리에서도 숨겨져 있다(AI 사진 · 올린 사진 · 고정 사진 모두). 사진 아닌 칸의 숨김은 여기서 다루지 않는다
 *   숨김 기록    버리고 지금 페이지에서 새로 계산한다(settlePhotoMix) — AI 사진이 보이면 새로 깔린 고정 사진 자리를 숨긴다
 */
export function carryDesignPhotos(from: LandingPageData, to: LandingPageData): LandingPageData {
  const old = from.brainwave, bw = to.brainwave;
  if (!old || !bw || old.page === bw.page) return to;
  const rest = withoutPhotoRecords(to);
  /* 사진 자리 표에 없는 디자인에서 오면 옮길 역할을 모른다 — 새 템플릿의 사진을 그대로 둔다 */
  const ownerTargets = photoSlotPairs(old.page, bw.page).filter(([, source]) => ownerPhoto(from, source)).map(([target]) => target);
  const images = PHOTO_SLOTS[old.page] ? carryPhotos(old, bw, ownerTargets) : bw.images;
  const moved = photoSlotPairs(old.page, bw.page).filter(([target, source]) => Boolean(old.images[source]) && images[target] === old.images[source]);
  const record = (keep: (source: string) => boolean) => Object.fromEntries(moved.filter(([, source]) => keep(source)).map(([target, source]) => [target, old.images[source]]));
  const ownerPhotos = record((source) => ownerPhoto(from, source));
  const wasHidden = new Set(old.hidden);
  const open = new Set(moved.filter(([, source]) => !wasHidden.has(source)).map(([target]) => target));
  /*
   * 사장님이 숨긴 사진은 새 자리에서도 숨긴다 — 옮기기만 하고 숨김을 안 옮기면 숨긴 사진이 공개 화면에 다시 나온다(세 번째 독립 대조 2026-12-24).
   * 규칙이 숨긴 자리(AI 사진이 보이는 페이지의, 사장님 것이 아닌 고정 사진)는 옮기지 않는다 — 아래 settleData 가 새 페이지에서 새로 센다.
   */
  const ruleHides = aiPhotoShown(from);
  const ownerHid = (source: string) => wasHidden.has(source) && !(ruleHides && isStockPhoto(old.images[source]) && !ownerPhoto(from, source));
  const shutSlots = moved.filter(([, source]) => ownerHid(source)).map(([target]) => target);
  /* 숨긴 것이 첫 화면 사진이면, 새 템플릿이 그 사진을 복사해 둔 자리(사진 자리 표 밖)도 함께 숨긴다 — 그 자리로 다시 나온다 */
  const toSlots = PHOTO_SLOTS[bw.page];
  const slotIds = toSlots ? [toSlots.hero, ...toSlots.cards, toSlots.band, toSlots.closing] : [];
  const heroCopies = toSlots && shutSlots.includes(toSlots.hero) ? Object.keys(images).filter((id) => images[id] === images[toSlots.hero] && !slotIds.includes(id)) : [];
  const shut = [...shutSlots, ...heroCopies].filter((id) => !bw.hidden.includes(id));
  const last = from.aiPhotos;
  const next: LandingPageData = {
    ...rest,
    brainwave: { ...bw, images, hidden: [...bw.hidden.filter((id) => !open.has(id)), ...shut] },
    ...(Object.keys(ownerPhotos).length ? { ownerPhotos } : {}),
    ...(last ? { aiPhotos: { at: last.at, images: record((source) => isAiPhoto(from, old.images[source])), logo: last.logo, model: last.model } } : {}),
  };
  return settleData(next, new Set());
}
