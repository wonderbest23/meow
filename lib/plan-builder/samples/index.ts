// 손님에게 보이는 완성 예시 — 퇴근길 반찬가게 하나(2026-12-27, Opus 5.6 — 지금 계획서와 같은 길로 쓴 것).
// 저장되지 않는 읽기 전용 데이터로, 목록 · 개요 · 문서 화면에서만 존재한다.
// 같은 폴더의 coffee · flower-* · pilates 는 옛 방식으로 쓴 글이라 손님에게 보이지 않는다 — 문서를 그리는 시험만 읽는다(scripts/old-plan-docs.ts).

import { SAMPLE as BANCHAN_EASY, SAMPLE_ANSWERS as BANCHAN_EASY_ANSWERS } from "./banchan-easy";

export interface SampleDoc {
  id: string;
  title: string;
  planType: string;
  /** coachRevision: 대화 상태(answers)가 함께 있는 예시가 "수정 내용 반영 필요"로 보이지 않게, 만든 때의 번호를 그대로 둔다 */
  sections: Record<string, { markdown: string; html: string; coachRevision?: number | null }>;
  /** 업종 — 홈페이지 템플릿을 고르는 데 쓴다(없으면 일반 서비스로 잡힌다) */
  industry: string;
  /** 이 문서를 만든 답변 — 질문 화면에서 그대로 보여준다(수정은 막는다) */
  answers: Record<string, Record<string, unknown>>;
}

export const SAMPLE_DOCS: SampleDoc[] = [
  { id: BANCHAN_EASY.id, title: BANCHAN_EASY.title, planType: BANCHAN_EASY.planType, sections: BANCHAN_EASY.sections as SampleDoc["sections"], industry: "카페·음식점", answers: BANCHAN_EASY_ANSWERS },
];

/* 샘플인지 알아보는 함수는 본문 없이 쓸 수 있게 따로 둔다(서버 코드는 ../sample-id 를 직접 import 한다) */
export { isSampleId } from "../sample-id";
