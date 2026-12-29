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

/*
 * 손님에게 내거는 예시 하나 — 소개 화면 · 찾아보기 시트 · 도움말 · 로그인 전 안내가 모두 여기서 읽는다(화면마다 주소를 적지 않는다).
 * 예시를 바꾸면 이 표만 고치고 그림은 scripts/preview/shoot-sample-media.mts 로 다시 찍는다. 규칙 시험: scripts/rule-sample-links.test.ts
 */
const PUBLIC_ID = "sample_banchan_easy";
/** 찾아보기 시트에 옆으로 넘겨 보는 결과물 그림 — 받는 파일의 쪽 · 홈페이지 화면을 같은 종이 비율로 */
const pages = (what: "plan" | "homepage", count: number) => Array.from({ length: count }, (_, at) => ({ src: `/home-media/showcase/banchan-${what}-${at + 1}.webp`, width: 600, height: 849 }));
export const PUBLIC_SAMPLE = {
  id: PUBLIC_ID,
  name: "퇴근길 반찬가게",
  /** 모두 로그인 없이 열린다 */
  href: {
    plan: `/plan/document?planId=${PUBLIC_ID}`,
    homepage: `/plan/homepage?planId=${PUBLIC_ID}`,
    operations: `/plan/studio?planId=${PUBLIC_ID}&tab=operations`,
    pdf: `/samples/${PUBLIC_ID}.pdf`,
  },
  image: {
    plan: { src: "/home-media/showcase/banchan-plan-tall.webp", width: 780, height: 4800 },
    planCard: { src: "/home-media/showcase/banchan-plan-card.webp", width: 600, height: 800 },
    homepage: { src: "/home-media/showcase/banchan-homepage.webp", width: 780, height: 1600 },
  },
  pages: { plan: pages("plan", 4), homepage: pages("homepage", 3) },
} as const;

/*
 * 뺀 예시의 옛 주소 — 들어오면(공유 링크 · 즐겨찾기) 남은 예시로 보낸다(middleware).
 *   expert   대화 방식이 하나가 되며 뺐다(2026-12-04 사장님)
 *   그 밖     옛 방식으로 쓴 계획서. 셈이 틀리고(타임 수를 회원 수로 곱한 매출 · 고정비에서 빠진 대표 급여) 만든 쪽 말(owner_pay · unknown)이 보였다(2026-12-29 화면 점검).
 *            하나씩 고쳐 여럿을 두지 않는다 — 예시는 지금 계획서와 같은 길로 쓴 하나만 내건다. 예시를 바꿀 때는 scripts/bake-plan-sample.mts 로 새로 굽는다.
 */
const RETIRED_SAMPLES: ReadonlySet<string> = new Set(["sample_banchan_expert", "sample_pilates", "sample_coffee", "sample_flower_psst", "sample_flower_fm"]);

/** 주소의 planId 가 뺀 예시면 남은 예시로 바꾼 주소, 아니면 null */
export function retiredSampleHref(pathWithSearch: string): string | null {
  const url = new URL(pathWithSearch, "http://local");
  if (!RETIRED_SAMPLES.has(url.searchParams.get("planId") ?? "")) return null;
  url.searchParams.set("planId", PUBLIC_ID);
  return `${url.pathname}${url.search}`;
}
