import type { ModelRoleKey } from "./models";

/*
 * 일마다 무슨 일이고 무엇으로 견주어 골랐는지 — 매일 보고와 시험만 읽는다.
 * models.ts 와 나눈 까닭: 대화 화면이 models.ts 를 끌어 쓴다. 편당 드는 돈과 견준 기록이 손님 화면에 실리지 않게 한다(규칙 시험 rule-model-map).
 */
export const MODEL_NOTES: Record<ModelRoleKey, { /** 무슨 일인지 — 사장님이 읽는 말 */ work: string; /** 무엇으로 견주고 골랐는지 */ tested: string }> = {
  text: { work: "질문 읽기 · 사업 방향 정리 등 기본 글 일", tested: "2026-11-08 눈가림 비교(Opus 유지)" },
  planWrite: { work: "사업계획서 쓰기 · 검토", tested: "2026-12-25 실제 AI 세 편(편당 1,250~1,329원) + 눈가림 심사" },
  planFacts: { work: "계획서에 넣을 동네 값 찾기", tested: "2026-12-25 실제 AI 세 편" },
  talk: { work: "손님과의 대화", tested: "2026-12-04 ~ 12-10 손님 대화 점검" },
  agent: { work: "대신 하기(화면을 보고 누르는 일)", tested: "2026-12-03 실제 실행" },
  csReply: { work: "손님 문의 답장 초안", tested: "2026-12-20 문의 19건 눈가림(Sonnet 14 · Haiku 3)" },
  staffMap: { work: "직원 연결 때 하는 일 나누기", tested: "아직 견준 적 없음" },
  reader: { work: "손님 말에서 답 골라 읽기", tested: "시험 60문제 중 59" },
};
