/*
 * 예시 사업의 홈페이지 — /plan/homepage 가 예시(sample_*)를 그릴 때 쓰는 페이지 데이터.
 *
 * 화면 안에 있던 계산을 그대로 옮긴 순수 함수다(화면과 규칙 시험 scripts/rule-sample-homepage-photos.test.ts 가 같이 쓴다).
 *
 * 실제 사장님 홈페이지와 같은 길(계획서 답변 → 초안 → 업종 사진 한 벌)로 만든다. 킷 견본 화면에 글만 바꿔 그리던 옛 예시는
 * 공유 오피스와 노트북 든 남자 같은 견본 사진이 남아 뺐다(화면 점검 2026-12-17 · 2026-12-29).
 */

import type { LandingDraft } from "./domain";
import { landingDraftFromPlan, type PlanLandingSource } from "./from-plan";

/*
 * 실제 사업의 초안은 AI 채우기가 메뉴 · 영업시간 · 좋은 점을 계획서에서 찾아 채운다. 예시는 AI 를 부르지 않아 그 전 모습
 * ('제공 내용 · 이용 대상 · 제안 가격 · 15,000원')이 그대로 손님 화면에 섰다(2026-12-29 화면 점검).
 * 그래서 예시 계획서(lib/plan-builder/samples/banchan-easy.ts)에 적힌 사실로 같은 자리를 채워 둔다 — 계획서에 없는 것(주소 · 전화)은 비워 둔다.
 * open 은 채운 뒤 여는 자리(글이 있어야 여는 메뉴 섹션).
 */
export const SAMPLE_FILL: Record<string, { page: string; price: string; texts: Record<string, string>; open: string[] }> = {
  sample_banchan_easy: {
    page: "0-2226", price: "15,000원",
    texts: {
      "0:2345": "오늘 반찬", "0:2324": "반찬 4가지 묶음", "0:2325": "15,000원",
      "0:2285": "고기나 생선 주반찬 한 가지", "0:2286": "요일마다 바꿔요. 같은 주반찬은 2주 안에 다시 내지 않아요.",
      "0:2294": "볶음·조림 두 가지", "0:2295": "밥과 바로 먹기 좋게 담아요.",
      "0:2301": "나물·무침 한 가지", "0:2302": "집에서 하기 번거로운 나물을 조금씩 담아요.",
      "0:2268": "월~토 오후 5시 30분~8시\n일요일 휴무",
    },
    open: ["0:2322", "0:2345", "0:2324", "0:2325"],
  },
};

/*
 * 플랜 이름은 목록에서 구분하려고 "샘플 · 새벽커피 (창업 초기)"처럼
 * 붙여 뒀는데, 그게 홈페이지 상호명 자리에 그대로 들어가
 * "샘플 · 새벽커피 (창업 초기)에 문의해 보세요"가 손님 화면에 섰다.
 * 가게 이름만 남긴다.
 */
export function sampleShopName(planTitle: string): string {
  return planTitle.replace(/^샘플\s*·\s*/, "").replace(/\s*\([^)]*\)\s*$/, "").trim();
}

export function sampleHomepageDraft(input: { planId: string; planTitle: string; industry: string; answers: PlanLandingSource["answers"] }): LandingDraft {
  const shopName = sampleShopName(input.planTitle);
  const name = shopName || input.planTitle;
  /*
   * 예시는 남의 가게 이야기다. 여기에 로그인한 사람의 사업 정보를 섞으면
   * 안 된다.
   *
   * 실제로 그렇게 나갔다 — 사업 정보에 "한빛싱크"를 적어 둔 계정에서는
   * 무인꽃집 예시가 "한빛싱크"라는 제목으로, "한빛싱크 가격 안내" 밑에
   * 중형 꽃다발 25,000원을 파는 화면으로 보였다. 결제 전에 물건을 보러 온
   * 사람에게 보여주는 화면이 이러면 안 된다.
   *
   * 예시 자신의 업종만 쓰고, 상호·지역은 비워 예시의 계획서 답변에서
   * 채우게 한다. 사업 설명도 넘기지 않는다 — 사진과 색을 고르는 글에 들어가서,
   * 설명에 '주방 설비'를 적어 둔 계정에서는 꽃집 예시가 다른 업종 사진을 받는다.
   */
  const source: PlanLandingSource = { planTitle: name, business: { name: "", region: "", description: "", industry: input.industry }, answers: input.answers };
  const draft = landingDraftFromPlan(source);
  const fill = SAMPLE_FILL[input.planId], made = draft.pageData?.brainwave;
  if (fill && made?.page === fill.page) return {
    ...draft, priceLabel: fill.price,
    pageData: { ...draft.pageData!, brainwave: { ...made, texts: { ...made.texts, ...fill.texts }, hidden: made.hidden.filter((id) => !fill.open.includes(id) && !(id in fill.texts)) } },
  };
  return draft;
}
