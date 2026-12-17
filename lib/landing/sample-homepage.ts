/*
 * 예시 사업의 홈페이지 — /plan/homepage 가 예시(sample_*)를 그릴 때 쓰는 페이지 데이터.
 *
 * 화면 안에 있던 계산을 그대로 옮긴 순수 함수다(화면과 규칙 시험 scripts/rule-sample-homepage-photos.test.ts 가 같이 쓴다).
 *
 * 사진: 예전엔 images 를 비워 둬서 킷 원본 견본 사진이 그대로 나왔다 — 새벽커피에 공유 오피스와 노트북 든 남자,
 * 무인꽃집에 의자 · 탁자 · 스탠드(화면 점검 2026-12-17). 실제 사장님 홈페이지와 같은 길(업종 사진 한 벌 → applyPhotoSet)로 깔고,
 * 한 벌(6장)로 못 채우는 킷 사진 자리(온라인 상점의 카드 뒤 셋 · 상품 · 후기 사진)는 같은 업종 사진을 돌려 쓴다.
 * 예시는 킷 화면 그대로(글만 바꿔) 그려서 사진 자리를 비울 수 없다 — 비우면 킷 견본이 다시 나온다.
 * 업종 사진을 못 고른 예시는 사진 자리를 숨긴다(견본 사진보다 사진 없는 화면이 낫다).
 */

import type { LandingDraft } from "./domain";
import { landingDraftFromPlan, resolvePlanLandingContent, type PlanLandingSource } from "./from-plan";
import { applyPhotoSet, businessPhotoSet, type PhotoSet } from "./photo-library";
import { businessTemplateManifest } from "./brainwave/business-content";
import { KO_SAMPLE, koTextsFor } from "./brainwave/ko";

/*
 * 예시마다 업종에 맞는 킷 페이지를 고른다 — 업종 추정만 믿으면 커피집도
 * 꽃집도 똑같이 '매장'으로 잡혀 같은 페이지가 나온다.
 *   새벽커피(카페) → 03 Coworking(공간·매장)
 *   퇴근필라(필라테스) → 03 Coworking(동네 가게) + 필라테스 문구(KO_SAMPLE) — 커피 문구가 붙어 나왔다(점검 2026-10-22)
 *   무인꽃집(소매) → 06 ECommerce(온라인 상점)
 * 여기 없는 예시(퇴근길 반찬가게)는 실제 사업과 똑같이 계획서 답변으로 만든 초안을 그대로 보여 준다.
 */
export const SAMPLE_KIT_PAGE: Record<string, string> = {
  sample_pilates: "0-2226",
  sample_coffee: "0-2226",
  sample_flower_psst: "0-1102",
  sample_flower_fm: "0-1102",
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

/** 킷 페이지의 사진 자리 전부(섹션 순서대로) — 킷 화면은 여기 적힌 자리에 견본 사진을 갖고 있다 */
export function kitPhotoSlots(page: string): string[][] {
  return (businessTemplateManifest[page]?.sections ?? []).map((section) => section.images).filter((ids) => ids.length > 0);
}

/*
 * 킷 화면 그대로 그리는 예시의 사진 — 킷의 사진 자리를 하나도 남기지 않고 업종 사진으로 덮는다.
 * 먼저 실제 홈페이지와 같은 자리(첫 화면 · 카드 셋 · 띠 · 마무리)에 한 벌을 깔고,
 * 남은 자리는 섹션마다 카드 → 띠 → 마무리 → 첫 화면 순서로 돌려 쓴다(온라인 상점 카드 여섯은 여섯 장이 다 다르다).
 */
export function sampleKitImages(page: string, photos: PhotoSet): Record<string, string> {
  const images = applyPhotoSet({}, page, photos);
  const pool = [...photos.cards, photos.band, photos.closing, photos.hero];
  for (const ids of kitPhotoSlots(page)) ids.forEach((id, index) => { if (!images[id]) images[id] = pool[index % pool.length]; });
  return images;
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
  const page = SAMPLE_KIT_PAGE[input.planId];
  if (!page || !draft.pageData?.brainwave) return draft;
  // 실제 홈페이지(landingDraftFromPlan)가 고르는 것과 같은 업종 사진 한 벌
  const content = resolvePlanLandingContent(source);
  const photos = businessPhotoSet(content.photoText, content.industry);
  /* 예시는 한글로 — 가게 이름을 넣은 문구 세트(디자인은 그대로, 글만) */
  const texts = KO_SAMPLE[input.planId]?.page === page ? KO_SAMPLE[input.planId].texts(name) : koTextsFor(page, name);
  return {
    ...draft,
    pageData: {
      ...draft.pageData,
      brainwave: { page, texts, images: photos ? sampleKitImages(page, photos) : {}, links: {}, sizes: {}, hidden: photos ? [] : kitPhotoSlots(page).flat(), order: [] },
    },
  };
}
