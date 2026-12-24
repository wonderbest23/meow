import type { LandingPageData } from "./page-data";
import { settleOwnerPhotos } from "./photo-mix";

export type EditorOverrides = {
  texts: Record<string, string>;
  images: Record<string, string>;
  links: Record<string, string>;
  sizes: Record<string, number>;
  hidden: string[];
  order: string[];
  /** 사장님이 편집기에서 고른 사진(자리 → 주소) — 저장하면 pageData.ownerPhotos 가 된다(editorPageData). 고른 적이 없으면 칸이 없다 */
  picked?: Record<string, string>;
};

/*
 * 편집기에서 사진 자리에 사진이 들어가는 한 길 — 추천 사진 고르기(pickEditorPhoto) · 올린 사진(mergeEditorAsyncPatch · 충돌에서 새 사진 쓰기)이 모두 지난다.
 * 새로 넣은 사진은 보여야 한다: 숨겨진 자리(사진이 없어 기본으로 숨긴 자리 · AI 사진과 섞이지 않게 숨긴 고정 사진 자리 photo-mix.ts)에 넣으면
 * 숨김이 그대로 남아, 넣었는데 화면에 안 나오는 것처럼 보였다.
 */
export function placeEditorPhoto<T extends EditorOverrides>(current: T, id: string, url: string): T {
  return { ...current, images: { ...current.images, [id]: url }, hidden: current.hidden.includes(id) ? current.hidden.filter((item) => item !== id) : current.hidden };
}

/**
 * 추천(고정) 사진을 고른다 — 자리를 열고, 사장님이 고른 것이라고 적는다(자리 → 주소).
 * 추천 사진은 저절로 깔리는 업종 사진과 주소가 같아, 이 기록이 없으면 'AI 사진 옆 고정 사진 숨기기'가 사장님이 고른 사진까지 숨긴다(규칙 시험 rule-ai-photos-no-stock-mix ④⑦⑧).
 */
export function pickEditorPhoto<T extends EditorOverrides>(current: T, id: string, url: string): T {
  return { ...placeEditorPhoto(current, id, url), picked: { ...(current.picked ?? {}), [id]: url } };
}

/** 편집기를 열 때의 모습 — 저장된 사장님 사진 기록(pageData.ownerPhotos)을 함께 든다 */
export function editorOverridesOf(data: LandingPageData): EditorOverrides {
  const init = data.brainwave!;
  return {
    texts: { ...init.texts }, images: { ...init.images }, links: { ...(init.links ?? {}) }, sizes: { ...(init.sizes ?? {}) }, hidden: [...(init.hidden ?? [])], order: [...(init.order ?? [])],
    ...(data.ownerPhotos && Object.keys(data.ownerPhotos).length ? { picked: { ...data.ownerPhotos } } : {}),
  };
}

export type EditorPage = { page: string; contentMode: NonNullable<LandingPageData["brainwave"]>["contentMode"]; businessContent: LandingPageData["businessContent"]; sourceSnapshot: LandingPageData["sourceSnapshot"] };
/** 편집기가 저장 · 임시 보관하는 페이지 — 고른 사진 기록은 지금도 그 자리에 그 사진이 있는 것만 싣는다(되돌리기 · 다른 사진으로 바꾸기 · 디자인 바꾸기 뒤에는 빠진다) */
export function editorPageData(data: LandingPageData, at: EditorPage, final: EditorOverrides): LandingPageData {
  const { ownerPhotos: _before, ...rest } = data;
  void _before;
  const ownerPhotos = settleOwnerPhotos(final.picked, final.images);
  return {
    ...rest, businessContent: at.businessContent, sourceSnapshot: at.sourceSnapshot,
    brainwave: { page: at.page, contentMode: at.contentMode, texts: final.texts, images: final.images, links: final.links, sizes: final.sizes, hidden: final.hidden, order: final.order },
    ...(ownerPhotos ? { ownerPhotos } : {}),
    content: [],
  };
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
