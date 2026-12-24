import type { StartupProfile, MatchStage } from "../startup-info/match";
import type { ShowcaseCategoryId } from "./showcase-data";

/*
 * 찾아보기 맞춤 — 사람마다 다른 순서(2026-12-25 사장님 "개개인알고리즘으로 학습도되면서 보기편하게").
 *   배우는 것   손님이 고른 조건(단계 · 분야 · 지역 — 지원사업 '내 조건'과 같은 칸 하나) + 이 기기에서 누른 것(열어 봄 1 · 저장 3 · 시작 4)
 *   잊는 것     점수는 14일마다 반으로 준다 — 한 달 전에 본 것이 오늘 순서를 정하지 않는다
 *   섞는 것     다섯 번째 줄마다 아직 안 본 분야를 하나 넣는다 — 본 것만 계속 보이지 않게
 *   두는 곳     이 기기(localStorage) 하나. 서버로 보내지 않는다. 손님이 언제든 지운다(맞춤 시트의 [지우기])
 * 같은 입력이면 늘 같은 순서다(무작위 없음). 배운 것이 하나도 없으면 원래 순서 그대로.
 * 규칙 시험: scripts/explore-taste.test.ts
 */
export const TASTE_STORAGE_KEY = "oneul.explore-taste.v1";
export const TASTE_GAIN = { open: 1, save: 3, start: 4 } as const;
export type TasteAct = keyof typeof TASTE_GAIN;
export const TASTE_HALF_LIFE_DAYS = 14;
export const TASTE_EXPLORE_EVERY = 5;
const MAX_TAGS = 40, MAX_READ = 200, DAY = 86_400_000;
/** 이 아래로 식은 점수는 버린다 */
const COLD = 0.05;

export type Taste = { /** 꼬리표 → [점수, 점수를 적은 날(1970-01-01 부터 며칠)] */ t: Record<string, [number, number]>; /** 읽은 배우기 · 사례 번호 */ r: string[] };
export const emptyTaste = (): Taste => ({ t: {}, r: [] });
const dayOf = (now: Date) => Math.floor(now.getTime() / DAY);
const TAG = /^[a-z][a-z0-9:-]{0,40}$/;

/** 저장된 글(믿지 않는다) → 배운 것. 모양이 틀린 칸은 버린다 */
export function parseTaste(raw: string | null | undefined): Taste {
  if (!raw) return emptyTaste();
  try {
    const value = JSON.parse(raw) as { t?: unknown; r?: unknown };
    const out = emptyTaste();
    if (value && typeof value.t === "object" && value.t !== null) for (const [tag, cell] of Object.entries(value.t)) {
      if (Object.keys(out.t).length >= MAX_TAGS) break;
      if (TAG.test(tag) && Array.isArray(cell) && Number.isFinite(cell[0]) && cell[0] > 0 && cell[0] < 10_000 && Number.isInteger(cell[1])) out.t[tag] = [cell[0], cell[1]];
    }
    if (Array.isArray(value?.r)) out.r = [...new Set(value.r.filter((id): id is string => typeof id === "string" && TAG.test(id)))].slice(-MAX_READ);
    return out;
  } catch { return emptyTaste(); }
}

/** 지금 점수 — 14일마다 반 */
export function tasteOf(taste: Taste, tag: string, now: Date): number {
  const cell = taste.t[tag];
  return cell ? cell[0] * 0.5 ** (Math.max(0, dayOf(now) - cell[1]) / TASTE_HALF_LIFE_DAYS) : 0;
}
/** 누른 것 하나를 배운다 */
export function learnTaste(taste: Taste, tags: readonly string[], act: TasteAct, now: Date): Taste {
  const t: Taste["t"] = {};
  for (const tag of Object.keys(taste.t)) { const left = tasteOf(taste, tag, now); if (left >= COLD) t[tag] = [left, dayOf(now)]; }
  for (const tag of tags) if (TAG.test(tag)) t[tag] = [(t[tag]?.[0] ?? 0) + TASTE_GAIN[act], dayOf(now)];
  const kept = Object.entries(t).sort((a, b) => b[1][0] - a[1][0]).slice(0, MAX_TAGS);
  return { ...taste, t: Object.fromEntries(kept) };
}
export const readTaste = (taste: Taste, id: string): Taste => (taste.r.includes(id) ? taste : { ...taste, r: [...taste.r, id].slice(-MAX_READ) });

/* 손님이 고른 조건 → 꼬리표 */
const FIELDS: Record<NonNullable<StartupProfile["industry"]>, readonly ShowcaseCategoryId[]> = {
  food_beverage: ["food"], retail_commerce: ["online"], software: ["it"], education: ["edu"], manufacturing: ["craft"], local_service: ["local", "beauty", "pet", "care"],
  space_hospitality: ["unmanned", "local"], logistics: ["local", "online"], content_media: ["media"], b2b_service: ["agency"], general: [],
};
export type TasteStage = "idea" | "prep" | "open";
/** 지원사업 조건의 창업 기간 → 세 단계(고르지 않았으면 null) */
export const tasteStage = (stage: MatchStage | undefined): Exclude<TasteStage, "idea"> | null => (!stage ? null : stage === "pre" ? "prep" : "open");
export const fieldTag = (field: string) => `f:${field}`;
export const stageTag = (stage: TasteStage) => `s:${stage}`;
export const topicTag = (topic: string) => `k:${topic}`;
/** 고른 조건이 주는 점수 — 분야 3 · 단계 1.5 */
function chosen(profile: StartupProfile): Map<string, number> {
  const out = new Map<string, number>();
  for (const field of profile.industry ? FIELDS[profile.industry] : []) out.set(fieldTag(field), 3);
  const stage = tasteStage(profile.stage);
  if (stage) { out.set(stageTag(stage), 1.5); if (stage === "prep") out.set(stageTag("idea"), 0.75); }
  return out;
}
export const tasteIsEmpty = (taste: Taste, profile: StartupProfile, now: Date) => !chosen(profile).size && !Object.keys(taste.t).some((tag) => tasteOf(taste, tag, now) >= COLD);

/** 한 줄의 점수 — 고른 조건 + 누른 것(많이 눌러도 천천히 오른다) */
export function tasteScore(tags: readonly string[], taste: Taste, profile: StartupProfile, now: Date): number {
  const picked = chosen(profile);
  return tags.reduce((sum, tag) => sum + (picked.get(tag) ?? 0) + Math.log2(1 + tasteOf(taste, tag, now)), 0);
}
/** 맞춤 순서 — 배운 것이 없으면 받은 순서 그대로 */
export function orderByTaste<T>(items: readonly T[], tagsOf: (item: T) => readonly string[], taste: Taste, profile: StartupProfile, now: Date): T[] {
  if (tasteIsEmpty(taste, profile, now)) return [...items];
  const rows = items.map((item, index) => ({ item, index, tags: tagsOf(item), score: tasteScore(tagsOf(item), taste, profile, now) })).sort((a, b) => b.score - a.score || a.index - b.index);
  const out: T[] = [], seen = new Set<string>();
  const fieldOf = (tags: readonly string[]) => tags.find((tag) => tag.startsWith("f:")) ?? tags.find((tag) => tag.startsWith("k:")) ?? "";
  while (rows.length) {
    // 다섯 번째 줄마다 — 아직 안 나온 분야 가운데 원래 순서가 가장 앞선 것
    const turn = (out.length + 1) % TASTE_EXPLORE_EVERY === 0;
    const fresh = turn ? rows.filter((row) => fieldOf(row.tags) && !seen.has(fieldOf(row.tags))).sort((a, b) => a.index - b.index)[0] : undefined;
    const next = fresh ?? rows[0];
    rows.splice(rows.indexOf(next), 1);
    seen.add(fieldOf(next.tags)); out.push(next.item);
  }
  return out;
}
/** 가장 많이 본 분야(고르지 않아도 배운 것) — 화면의 까닭 한 마디. 세 번 넘게 봤을 때만 */
export function topField(taste: Taste, now: Date): string | null {
  const best = Object.keys(taste.t).filter((tag) => tag.startsWith("f:")).map((tag) => ({ tag, score: tasteOf(taste, tag, now) })).sort((a, b) => b.score - a.score)[0];
  return best && best.score >= 3 ? best.tag.slice(2) : null;
}
