import type { LandingPageData } from "./page-data";
import { isStockPhoto, settleOwnerPhotos, stockHiddenOf } from "./photo-mix";
import { carryEditedTexts, switchDesignData } from "./ai-fill";
import { createBusinessTemplate } from "./brainwave/business-content";

export type EditorOverrides = {
  texts: Record<string, string>;
  images: Record<string, string>;
  links: Record<string, string>;
  sizes: Record<string, number>;
  hidden: string[];
  order: string[];
  /**
   * 사장님이 고른 사진(자리 → 주소) — 저장하면 pageData.ownerPhotos 가 된다(editorPageData). 고른 적이 없으면 칸이 없다.
   * 늘 지금 사진과 같은 주소만 든다(아래 withPicked) — 낡은 기록이 남으면 편집기의 변경 지문이 저장본과 달라진다.
   */
  picked?: Record<string, string>;
};

/** 고른 사진 기록을 바꾼다 — 남는 것이 없으면 칸을 두지 않는다(저장본을 다시 연 모습과 같게) */
function withPicked<T extends EditorOverrides>(current: T, picked: Record<string, string>): T {
  const { picked: _before, ...rest } = current;
  void _before;
  return (Object.keys(picked).length ? { ...rest, picked } : rest) as T;
}

/*
 * 편집기에서 사진 자리에 사진이 들어가는 한 길 — 추천 사진 고르기(pickEditorPhoto) · 올린 사진(mergeEditorAsyncPatch · 충돌에서 새 사진 쓰기)이 모두 지난다.
 * 새로 넣은 사진은 보여야 한다: 숨겨진 자리(사진이 없어 기본으로 숨긴 자리 · AI 사진과 섞이지 않게 숨긴 고정 사진 자리 photo-mix.ts)에 넣으면
 * 숨김이 그대로 남아, 넣었는데 화면에 안 나오는 것처럼 보였다.
 * 그 자리의 '고른 사진' 기록은 지운다 — 추천 사진을 고른 자리에 내 사진을 올리면 기록이 옛 주소로 남았다(다시 적는 것은 pickEditorPhoto 뿐).
 */
export function placeEditorPhoto<T extends EditorOverrides>(current: T, id: string, url: string): T {
  const { [id]: _replaced, ...picked } = current.picked ?? {};
  void _replaced;
  return withPicked({ ...current, images: { ...current.images, [id]: url }, hidden: current.hidden.includes(id) ? current.hidden.filter((item) => item !== id) : current.hidden }, picked);
}

/**
 * 추천(고정) 사진을 고른다 — 자리를 열고, 사장님이 고른 것이라고 적는다(자리 → 주소).
 * 추천 사진은 저절로 깔리는 업종 사진과 주소가 같아, 이 기록이 없으면 'AI 사진 옆 고정 사진 숨기기'가 사장님이 고른 사진까지 숨긴다(규칙 시험 rule-ai-photos-no-stock-mix ④⑦⑧).
 */
export function pickEditorPhoto<T extends EditorOverrides>(current: T, id: string, url: string): T {
  const placed = placeEditorPhoto(current, id, url);
  return withPicked(placed, { ...(placed.picked ?? {}), [id]: url });
}

/**
 * '숨긴 것'에서 되살린다(하나씩 · 모두) — 숨김을 풀고, 그 자리에 고정 사진이 있으면 사장님이 고른 것이라고 적는다(추천 사진 고르기와 같은 기록).
 * 'AI 사진 옆 고정 사진 숨기기'(photo-mix.ts)가 숨긴 자리를 사장님이 다시 열었다는 뜻이다 — 이 기록이 없으면 다음 사진 만들기가 또 숨기거나 덮는다.
 * 예전에는 '숨겼던 자리가 다시 보인다'로 짐작했다 — 숨김 기록이 낡거나(디자인을 오간 뒤) 빠지면(편집기 안 디자인 바꾸기) 틀렸다. 행동을 적는다.
 */
export function reviveEditorHidden<T extends EditorOverrides>(current: T, ids: string[]): T {
  const open = new Set(ids.filter((id) => current.hidden.includes(id)));
  if (!open.size) return current;
  const revived = Object.fromEntries([...open].filter((id) => isStockPhoto(current.images[id])).map((id) => [id, current.images[id]]));
  return withPicked({ ...current, hidden: current.hidden.filter((id) => !open.has(id)) }, { ...(current.picked ?? {}), ...revived });
}

/** 편집기를 열 때의 모습 — 저장된 사장님 사진 기록(pageData.ownerPhotos) 가운데 지금도 그 자리에 그 사진이 있는 것을 함께 든다 */
export function editorOverridesOf(data: LandingPageData): EditorOverrides {
  const init = data.brainwave!;
  const picked = settleOwnerPhotos(data.ownerPhotos, init.images ?? {});
  return {
    texts: { ...init.texts }, images: { ...init.images }, links: { ...(init.links ?? {}) }, sizes: { ...(init.sizes ?? {}) }, hidden: [...(init.hidden ?? [])], order: [...(init.order ?? [])],
    ...(picked ? { picked } : {}),
  };
}

export type EditorPage = { page: string; contentMode: NonNullable<LandingPageData["brainwave"]>["contentMode"]; businessContent: LandingPageData["businessContent"]; sourceSnapshot: LandingPageData["sourceSnapshot"] };
/**
 * 편집기가 저장 · 임시 보관하는 페이지 — 고른 사진 기록은 지금도 그 자리에 그 사진이 있는 것만 싣는다(되돌리기 · 다른 사진으로 바꾸기 뒤에는 빠진다).
 * 숨김 기록(aiPhotos.stockHidden)도 지금 모습에서 새로 센다 — 편집기에서 숨기고 되살린 것이 그대로 반영된다(판정에는 쓰지 않는 값이다).
 */
export function editorPageData(data: LandingPageData, at: EditorPage, final: EditorOverrides): LandingPageData {
  const { ownerPhotos: _before, ...rest } = data;
  void _before;
  const ownerPhotos = settleOwnerPhotos(final.picked, final.images);
  const next: LandingPageData = {
    ...rest, businessContent: at.businessContent, sourceSnapshot: at.sourceSnapshot,
    brainwave: { page: at.page, contentMode: at.contentMode, texts: final.texts, images: final.images, links: final.links, sizes: final.sizes, hidden: final.hidden, order: final.order },
    ...(ownerPhotos ? { ownerPhotos } : {}),
    content: [],
  };
  return next.aiPhotos?.stockHidden ? { ...next, aiPhotos: { ...next.aiPhotos, stockHidden: stockHiddenOf(next) } } : next;
}

type BusinessSource = Parameters<typeof createBusinessTemplate>[0];
/**
 * 편집기 안에서 디자인 바꾸기 — 새 디자인의 편집 모습을 돌려준다. 글(AI 글 · 직접 고친 글)은 같은 역할 자리로,
 * 사진과 사진 기록은 패널 · 시안 고르기와 같은 한 곳(ai-fill.ts switchDesignData → photo-mix.ts carryDesignPhotos)으로 옮긴다 —
 * 사장님이 고르거나 되살린 사진은 새 자리에서도 사장님 것이다(고른 사진 기록이 새 자리 이름으로 온다).
 * 편집기는 초안의 AI 사진 기록(data.aiPhotos.images)을 바꾸지 않아 그 자리 이름은 옛 디자인 것으로 남는다 — AI 사진은 자리 이름이 아니라
 * 주소로 알아보므로(photo-mix.ts isAiPhoto) 틀리지 않는다. 숨김 기록은 저장할 때 새로 센다(editorPageData).
 */
export function switchEditorDesign(data: LandingPageData, at: EditorPage, current: EditorOverrides, nextPage: string, source: BusinessSource): EditorOverrides {
  const from = editorPageData({ ...data, businessContent: source }, { ...at, businessContent: source }, current);
  const moved = switchDesignData(from, createBusinessTemplate(source, nextPage));
  const next = editorOverridesOf(moved);
  const texts = at.contentMode === "business" && at.businessContent ? carryEditedTexts(at.page, current.texts, at.businessContent, data.aiFill?.texts ?? {}, nextPage, next.texts).texts : next.texts;
  return { ...next, texts };
}

export type EditorAsyncPatch = {
  session: number;
  kind: "texts" | "images";
  before: Record<string, string>;
  changes: Record<string, string>;
  versions?: Record<string, number>;
};

/** Merge only requested elements; an async response must never restore a whole snapshot. */
export function mergeEditorAsyncPatch(current: EditorOverrides, session: number, patch: EditorAsyncPatch, versions: Record<string, number> = {}) {
  if (session !== patch.session) return { state: current, applied: [] as string[], conflicts: [] as string[], stale: true };
  const values = { ...current[patch.kind] };
  const applied: string[] = [], conflicts: string[] = [];
  for (const [id, value] of Object.entries(patch.changes)) {
    if (values[id] === value) continue;
    if (values[id] !== patch.before[id] || (patch.versions && (versions[`${patch.kind}:${id}`] ?? 0) !== (patch.versions[`${patch.kind}:${id}`] ?? 0))) { conflicts.push(id); continue; }
    values[id] = value;
    applied.push(id);
  }
  if (!applied.length) return { state: current, applied, conflicts, stale: false };
  /* 올린 사진은 사진을 넣는 한 길(placeEditorPhoto)로 — 숨겨 둔 자리에 올려도 보인다 */
  const state = patch.kind === "images" ? applied.reduce((next, id) => placeEditorPhoto(next, id, values[id]), current) : { ...current, texts: values };
  return { state, applied, conflicts, stale: false };
}
