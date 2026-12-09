import {
  SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_FUND_KINDS, SHOWCASE_FUND_SORTS, SHOWCASE_PURPOSES, SHOWCASE_STAGES,
  type ShowcaseCampaign, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseFundSort, type ShowcasePurpose, type ShowcaseSort, type ShowcaseStage,
} from "./showcase-data";

/*
 * 사업 구경 목록의 보던 모양 — 고른 칸(아이디어 · 펀딩 · 내 참여) · 칩 · 정렬 · 펼친 수 · 스크롤 자리. 이 탭(세션 저장소)에만 남긴다(서버 · DB 없음).
 * 상세에서 ← 를 누르면(또는 뒤로 가기) 목록이 이 값으로 되살아난다 — 2026-12-08 눌러 보기: ← 를 누르면 고른 길 · 칩이 처음으로 돌아갔다.
 * 손댄 값 · 깨진 값은 null(처음 모양). 순수 함수 — 시험: scripts/explore-showcase.test.ts '(l) 돌아오면 보던 그대로'
 */
/** 저장한 시각(UTC 글자) → 손님이 보는 한국 날짜 'YYYY. MM. DD'. 읽지 못하면 빈 글 — 글자를 그대로 자르면 한국 자정~오전 9시에 하루 전으로 보인다 */
export function showcaseDay(iso: string): string {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", ". ") : "";
}

export const SHOWCASE_LIST_STATE_KEY = "oneul_showcase_list_v1";
export const SHOWCASE_PAGE = 6;
export type ShowcaseListState = {
  purpose: ShowcasePurpose; chip: "all" | "saved" | ShowcaseCategoryId; stage: ShowcaseStage | "all"; cost: ShowcaseCostBand | "all"; sort: ShowcaseSort;
  kind: "all" | ShowcaseCampaign["kind"]; fundSort: ShowcaseFundSort; shown: number; scroll: number | null;
};
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T => typeof value === "string" && (allowed as readonly string[]).includes(value);

export function parseShowcaseListState(raw: string | null): ShowcaseListState | null {
  if (!raw) return null;
  let value: Record<string, unknown>;
  try { value = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (!value || typeof value !== "object") return null;
  const { purpose, chip, stage, cost, sort, kind, fundSort, shown, scroll } = value;
  if (!oneOf(purpose, SHOWCASE_PURPOSES.map((item) => item.id))) return null;
  if (!oneOf(chip, ["all", "saved", ...SHOWCASE_CATEGORIES.map((item) => item.id)])) return null;
  if (!oneOf(stage, ["all", ...SHOWCASE_STAGES.map((item) => item.id)]) || !oneOf(cost, ["all", ...SHOWCASE_COST_BANDS.map((item) => item.id)])) return null;
  if (!oneOf(sort, ["popular", "latest"] as const) || !oneOf(kind, ["all", ...SHOWCASE_FUND_KINDS.map((item) => item.id)]) || !oneOf(fundSort, SHOWCASE_FUND_SORTS.map((item) => item.id))) return null;
  // 펼친 수는 한 쪽(6) 단위로 사업 수(50) 안에서만 · 스크롤은 0 이상 정수 또는 없음
  const pages = typeof shown === "number" && Number.isInteger(shown) && shown >= SHOWCASE_PAGE && shown <= 60 && shown % SHOWCASE_PAGE === 0 ? shown : SHOWCASE_PAGE;
  const at = typeof scroll === "number" && Number.isFinite(scroll) && scroll >= 0 && scroll < 1_000_000 ? Math.round(scroll) : null;
  return { purpose, chip, stage, cost, sort, kind, fundSort, shown: pages, scroll: at };
}
