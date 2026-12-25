/*
 * AI 모델 이름은 이 표 한 곳에만 적는다(2026-12-26 사장님: "새 모델이 나오면 새 모델에 맞게 바로바로 적용해서 최적화했으면").
 *
 * 예전엔 일마다 파일에 이름을 따로 적어, 5.6 이 나온 뒤에도 어디가 5.5 인지 여덟 파일을 뒤져야 알았다.
 * 새 모델이 나오면: ① lib/llm/cost.ts 에 요금 한 줄 ② 같은 시험을 두 모델로 견줌(scripts/plan-eval) ③ 이 표에서 그 일의 이름만 바꾼다.
 * 시험하지 않고 바꾸지 않는다 — tested 에 무엇으로 견주었는지 적는다. 바꾸는 값(env)이 있으면 운영 비밀값이 이 표보다 먼저다.
 * 규칙 시험: scripts/rule-model-map.test.ts (다른 파일에 모델 이름을 적으면 걸린다)
 */
export type ModelRole = {
  /** 이 일에 쓰는 모델 */
  model: string;
  /** 무슨 일인지 — 사장님이 읽는 말 */
  work: string;
  /** 이 일만 다른 모델로 바꿔 보는 환경값(없으면 null) */
  env: string | null;
  /** 무엇으로 견주고 골랐는지 */
  tested: string;
};
export const MODEL_ROLES = {
  text: { model: "claude-opus-5-5", work: "질문 읽기 · 사업 방향 정리 등 기본 글 일", env: "ANTHROPIC_MODEL", tested: "2026-11-08 눈가림 비교(Opus 유지)" },
  planWrite: { model: "claude-opus-5-6", work: "사업계획서 쓰기 · 검토", env: "PLAN_WHOLE_MODEL", tested: "2026-12-25 실제 AI 세 편(편당 1,250~1,329원) + 눈가림 심사" },
  planFacts: { model: "claude-sonnet-5-6", work: "계획서에 넣을 동네 값 찾기", env: "PLAN_FACTS_MODEL", tested: "2026-12-25 실제 AI 세 편" },
  talk: { model: "claude-sonnet-5-5", work: "손님과의 대화", env: "TALK_MODEL", tested: "2026-12-04 ~ 12-10 손님 대화 점검" },
  agent: { model: "claude-sonnet-5-5", work: "대신 하기(화면을 보고 누르는 일)", env: null, tested: "2026-12-03 실제 실행" },
  csReply: { model: "claude-sonnet-5-5", work: "손님 문의 답장 초안", env: null, tested: "2026-12-20 문의 19건 눈가림(Sonnet 14 · Haiku 3)" },
  staffMap: { model: "claude-sonnet-5-5", work: "직원 연결 때 하는 일 나누기", env: null, tested: "아직 견준 적 없음" },
  reader: { model: "claude-haiku-5-5", work: "손님 말에서 답 골라 읽기", env: "INTAKE_READER_MODEL", tested: "시험 60문제 중 59" },
} as const satisfies Record<string, ModelRole>;
/** 거절을 서버 쪽에서 다른 모델로 이어 받는 기능(beta)을 받는 모델 — 이름 앞부분으로 견준다. 표에 없는 모델에는 보내지 않는다 */
export const FALLBACK_MODELS = ["claude-sonnet-5-5", "claude-sonnet-5-6", "claude-opus-5-5", "claude-opus-5-6", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"];
export type ModelRoleKey = keyof typeof MODEL_ROLES;
export const modelFor = (role: ModelRoleKey): string => MODEL_ROLES[role].model;
