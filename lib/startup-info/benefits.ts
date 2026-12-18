/*
 * 창업 정보 — 혜택 종류 표 하나(2026-12-19 사장님 "핵심 내용 · 카테고리는 이거구나"). 요약 칠하기(highlight.ts summaryParts)가 같이 쓴다.
 * 실측: 공고 500건 가운데 188건의 요약에 이 낱말 가운데 하나가 있다. 이름은 화면 문구 표(explore.startup.benefit.<id>).
 * '투자'는 넣지 않는다 — 손님 글에 투자 낱말을 쓰지 않는다(lib/reward-words.ts).
 * 규칙 시험: scripts/rule-startup-useful.test.ts
 */
export const BENEFIT_KINDS = [
  { id: "cash", words: "지원금|보조금" },
  { id: "commercial", words: "사업화" },
  { id: "payroll", words: "인건비" },
  { id: "rent", words: "임대료" },
  { id: "loan", words: "융자|이차보전" },
  { id: "guarantee", words: "보증" },
  { id: "voucher", words: "바우처" },
  { id: "space", words: "입주" },
  { id: "consult", words: "컨설팅" },
  { id: "mentor", words: "멘토링" },
  { id: "class", words: "교육(?![부청])" },
  { id: "prototype", words: "시제품" },
  { id: "export", words: "수출" },
  { id: "fair", words: "전시회|박람회" },
  { id: "sales", words: "판로" },
  { id: "marketing", words: "마케팅" },
  { id: "cert", words: "인증" },
  { id: "patent", words: "특허" },
  { id: "rnd", words: "R&D|기술개발" },
  { id: "free", words: "무료" },
] as const;
export type BenefitKind = (typeof BENEFIT_KINDS)[number]["id"];
/** 모든 혜택 낱말 하나의 정규식 글(칠하기용) */
export const BENEFIT_SOURCE = BENEFIT_KINDS.map((kind) => `(?:${kind.words})`).join("|");
