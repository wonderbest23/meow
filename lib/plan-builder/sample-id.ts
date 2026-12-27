/*
 * 샘플 문서인지 알아보는 작은 함수들 — 샘플 본문(lib/plan-builder/samples, 약 0.9MB)을 불러오지 않는다.
 * 서버 코드(알림 · 시장 조사 등)가 "샘플인가"만 알려고 samples 나 plan-store 를 import 하면 본문 전체가 서버 묶음에 한 벌 더 들어간다(2026-11-30, 1.5MB).
 */

/** 샘플은 id 접두사로 판별 — 고치기·지우기·서버 저장 대상이 아니다 */
export function isSampleId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith("sample_");
}

export function isSamplePlan(planId: string | null | undefined): boolean {
  return isSampleId(planId ?? null);
}

/** 공개 예시에서 실제 가게 이름과 매물 주소를 가린 표 아래에 붙는 한 줄(scripts/bake-plan-sample.mts) */
export const SAMPLE_MASK_NOTE = "※ 예시라서 가게 이름과 주소는 가렸습니다. 내 계획서에는 찾은 곳의 주소가 함께 나옵니다.";

/** 내 사업 목록의 '완성 예시'에 보이는 샘플 */
export const LISTED_SAMPLE_IDS: ReadonlySet<string> = new Set(["sample_banchan_easy", "sample_pilates"]);

/*
 * 뺀 예시의 옛 주소 → 남은 예시. 대화 방식이 하나가 되며(2026-12-04 사장님) 다른 방식으로 만든 반찬가게 예시를 뺐다 —
 * 그 주소(공유 링크 · 즐겨찾기)로 들어오면 같은 가게의 남은 예시로 보낸다(middleware).
 */
const RETIRED_SAMPLES: Readonly<Record<string, string>> = { sample_banchan_expert: "sample_banchan_easy" };

/** 주소의 planId 가 뺀 예시면 남은 예시로 바꾼 주소, 아니면 null */
export function retiredSampleHref(pathWithSearch: string): string | null {
  const url = new URL(pathWithSearch, "http://local");
  const to = RETIRED_SAMPLES[url.searchParams.get("planId") ?? ""];
  if (!to) return null;
  url.searchParams.set("planId", to);
  return `${url.pathname}${url.search}`;
}
