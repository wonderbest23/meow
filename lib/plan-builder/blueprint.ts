// 플랜 빌더 청사진 — 챕터 / 섹션 구조 정의 (오늘창업)
//
// 레퍼런스(VenturePlanner)의 7챕터·26섹션 구조를 학습해 오늘창업 오리지널 명칭으로 재구성.
// 이 config가 플랜 개요 화면, 섹션 질문 위저드, 섹션 생성의 단일 소스입니다.
// 6-stage 엔진(project_stages / stage_artifacts)을 이 트리로 일반화합니다.

export type PlanSectionStatus =
  | "empty" // 아직 답변/생성 없음
  | "in_progress" // 질문 일부 답변
  | "answered" // 질문 완료, 생성 대기
  | "generating" // 생성 중
  | "done"; // 생성 완료

export interface PlanSectionDef {
  /** 안정적 식별자 (저장 키 / 라우트 세그먼트) */
  id: string;
  /** 사용자에게 보이는 섹션명 */
  title: string;
  /** 한 줄 설명 (개요/툴팁) */
  summary: string;
  /** 예상 소요(분) */
  estMinutes: number;
}

export interface PlanChapterDef {
  id: string;
  /** 챕터명 (2줄 표기용으로 lead/rest 분리) */
  title: string;
  lead: string;
  rest: string;
  /** 개요 화면 밴드 색조 인덱스 (1~6) */
  tone: number;
  sections: PlanSectionDef[];
}

export const PLAN_BLUEPRINT: PlanChapterDef[] = [
  {
    id: "overview",
    title: "사업 개요",
    lead: "사업",
    rest: "개요",
    tone: 1,
    sections: [
      { id: "summary", title: "한눈에 보기", summary: "사업 모델·핵심 제공가치·경쟁우위를 한 번에 정리", estMinutes: 5 },
      { id: "problem", title: "문제와 해결", summary: "고객이 겪는 문제와 우리의 해결 방식", estMinutes: 5 },
      { id: "mission", title: "미션·비전·가치", summary: "존재 이유, 장기 비전, 핵심 가치", estMinutes: 5 },
      { id: "ip", title: "지식재산", summary: "기술·데이터·프로세스 등 보호 자산", estMinutes: 5 },
      { id: "achievements", title: "주요 성과", summary: "지금까지의 성과·마일스톤(초기엔 준비 단계)", estMinutes: 5 },
      { id: "structure", title: "조직·지분", summary: "사업자 형태, 지분 구조, 이해관계자", estMinutes: 3 },
    ],
  },
  {
    id: "market",
    title: "고객과 시장",
    lead: "고객과",
    rest: "시장",
    tone: 2,
    sections: [
      { id: "products", title: "상품·서비스", summary: "제공하는 상품과 서비스 구성", estMinutes: 5 },
      { id: "segments", title: "시장 세그먼트", summary: "목표 시장을 세분화하고 우선순위 결정", estMinutes: 5 },
      { id: "personas", title: "핵심 고객", summary: "대표 고객 페르소나와 구매 여정", estMinutes: 5 },
      { id: "competitors", title: "경쟁 분석", summary: "현재 대안·경쟁 구도와 우리의 차별점", estMinutes: 10 },
      { id: "swot", title: "SWOT", summary: "강점·약점·기회·위협 분석", estMinutes: 5 },
    ],
  },
  {
    id: "objectives",
    title: "목표",
    lead: "핵심",
    rest: "목표",
    tone: 3,
    sections: [
      { id: "corporate", title: "핵심 목표", summary: "측정 가능한 주요·부차 목표", estMinutes: 10 },
    ],
  },
  {
    id: "strategy",
    title: "사업 전략",
    lead: "사업",
    rest: "전략",
    tone: 4,
    sections: [
      { id: "product", title: "상품 전략", summary: "핵심 가치 제안과 상품 방향", estMinutes: 8 },
      { id: "distribution", title: "유통 전략", summary: "판매·전달 채널과 시장 커버리지", estMinutes: 8 },
      { id: "price", title: "가격 전략", summary: "가격 책정 방식과 전술", estMinutes: 8 },
      { id: "promotion", title: "홍보 전략", summary: "홍보 활동·채널·메시지·예산", estMinutes: 8 },
      { id: "people", title: "인력 전략", summary: "조직 구성·채용·보상·문화", estMinutes: 8 },
      { id: "exit", title: "출구 전략", summary: "투자 회수·매각 등 장기 시나리오", estMinutes: 6 },
    ],
  },
  {
    id: "funding",
    title: "자금",
    lead: "자금",
    rest: "소요",
    tone: 5,
    sections: [
      { id: "requirements", title: "자금 소요", summary: "필요 자금 규모와 사용처", estMinutes: 5 },
    ],
  },
  {
    id: "financials",
    title: "재무 계획",
    lead: "재무",
    rest: "계획",
    tone: 6,
    sections: [
      { id: "revenue", title: "매출", summary: "매출원과 12개월 예측", estMinutes: 6 },
      { id: "staffing", title: "인건비", summary: "인력 계획과 인건비 추정", estMinutes: 5 },
      { id: "expenses", title: "비용", summary: "고정비·변동비 구조", estMinutes: 5 },
      { id: "assets", title: "자산", summary: "고정·유동 자산 구성", estMinutes: 5 },
      { id: "financing", title: "자금 조달", summary: "조달 방식·시점·손익/재무상태 요약", estMinutes: 6 },
    ],
  },
  {
    id: "summary",
    title: "요약·다음 단계",
    lead: "요약·",
    rest: "다음 단계",
    tone: 1,
    sections: [
      /* 실행 장(품질기준 8·9·10번, 2026-10-10 도입) — '일반'·'운영' 계획서만 쓴다. 예전 종류(전체 목록)에는 넣지 않는다(chaptersForType) */
      { id: "roadmap", title: "12주 할 일과 매달 볼 숫자", summary: "먼저 확인할 가정과 판단 기준, 12주 동안 할 일, 매달 볼 숫자와 계획을 다시 보는 때", estMinutes: 5 },
      { id: "executive", title: "실행 요약", summary: "계획 전체를 한 장으로 압축", estMinutes: 5 },
    ],
  },
];

/** 섹션 전역 식별자: `${chapterId}/${sectionId}` (라우트/저장 키) */
export function sectionKey(chapterId: string, sectionId: string): string {
  return `${chapterId}/${sectionId}`;
}

/*
 * 본문이 다른 장을 부를 때 쓰는 정해진 이름 — 문서에 실제로 보이는 장 제목(섹션 이름)을 작은따옴표로 감싼 것.
 * 2026-10-27 검토: 본문이 '비용 장'·'유통 전략 장'·'실행 장'처럼 제목과 다른 이름으로 불러 찾기 어려웠다. 지시문과 계산 자료도 이 이름만 쓴다.
 */
export function chapterRef(key: string): string {
  const [chapterId, sectionId] = key.split("/");
  const title = PLAN_BLUEPRINT.find((ch) => ch.id === chapterId)?.sections.find((s) => s.id === sectionId)?.title;
  return title ? `'${title}' 장` : key;
}

/** 전체 섹션 수 */
export function totalSections(): number {
  return PLAN_BLUEPRINT.reduce((n, ch) => n + ch.sections.length, 0);
}

/** 순번(1부터) 매기기 위한 평탄화 목록 */
export function flatSections(): Array<{
  chapter: PlanChapterDef;
  section: PlanSectionDef;
  index: number; // 1-based 전역 순번
  key: string;
}> {
  const out: Array<{ chapter: PlanChapterDef; section: PlanSectionDef; index: number; key: string }> = [];
  let i = 1;
  for (const chapter of PLAN_BLUEPRINT) {
    for (const section of chapter.sections) {
      out.push({ chapter, section, index: i, key: sectionKey(chapter.id, section.id) });
      i += 1;
    }
  }
  return out;
}

/**
 * 플랜 유형별 섹션 구성.
 * 값이 없는 유형(또는 예전 플랜)은 전체 25개를 쓴다.
 * 키는 플랜에 저장되는 planType 문자열과 같아야 한다.
 */
export const PLAN_TYPE_SECTIONS: Record<string, string[]> = {
  "일반 사업계획서": ["overview/summary", "overview/problem", "market/products", "market/personas", "strategy/price", "strategy/distribution", "strategy/promotion", "financials/expenses", "summary/roadmap", "summary/executive"],
  "사업 운영·개선 계획서": ["overview/summary", "overview/problem", "market/products", "market/personas", "strategy/product", "strategy/price", "strategy/promotion", "strategy/people", "financials/expenses", "summary/roadmap", "summary/executive"],
  /*
   * 창업 초기는 전체 25개를 쓴다(목록에 넣지 않는다).
   * 아직 검증되지 않은 사업이라 '문제와 해결', '미션·비전'처럼
   * 왜 이 사업을 하는지 설득하는 부분이 그대로 필요하다.
   */

  /*
   * 성장·확장은 이미 굴러가는 사업이다.
   * 창업 서사(문제와 해결, 미션·비전)를 빼고 실적·경쟁·확장 실행에 자리를 준다.
   * 대신 '주요 성과'와 '출구 전략'이 반드시 포함된다.
   */
  "성장·확장 · 사업계획서": [
    "overview/summary",
    "overview/achievements",
    "overview/ip",
    "overview/structure",
    "market/products",
    "market/segments",
    "market/personas",
    "market/competitors",
    "market/swot",
    "objectives/corporate",
    "strategy/product",
    "strategy/distribution",
    "strategy/price",
    "strategy/promotion",
    "strategy/people",
    "strategy/exit",
    "funding/requirements",
    "financials/revenue",
    "financials/staffing",
    "financials/expenses",
    "financials/assets",
    "financials/financing",
    "summary/executive",
  ],
  /*
   * 정부지원 제출용. 작성은 다른 유형과 같은 챕터 구조에서 하고,
   * 완성 문서만 PSST 4부(문제인식-실현가능성-성장전략-팀 구성)로 재배치한다.
   * 섹션 키를 그대로 쓰므로 질문·저장·답변 재사용이 전부 호환된다.
   */
  "정부지원 · PSST 사업계획서": [
    "overview/summary",
    "overview/problem",
    "overview/structure",
    "market/products",
    "market/segments",
    "market/personas",
    "market/competitors",
    "objectives/corporate",
    "strategy/product",
    "strategy/distribution",
    "strategy/price",
    "strategy/promotion",
    "strategy/people",
    "funding/requirements",
    "financials/revenue",
    "financials/expenses",
    "financials/financing",
    "summary/executive",
  ],
  "간단 · 사업계획서": [
    "overview/summary",
    "overview/problem",
    "market/products",
    "market/personas",
    "market/competitors",
    "objectives/corporate",
    "strategy/promotion",
    "financials/revenue",
    "financials/expenses",
    "summary/executive",
  ],
  "내부용 · 사업계획서": [
    "overview/summary",
    "overview/mission",
    "overview/structure",
    "market/segments",
    "market/competitors",
    "market/swot",
    "objectives/corporate",
    "strategy/product",
    "strategy/distribution",
    "strategy/promotion",
    "strategy/people",
    // 실행을 추적하려면 손익 숫자가 있어야 한다 — 매출·비용 두 섹션은 남긴다
    "financials/revenue",
    "financials/expenses",
    "summary/executive",
  ],
  "창업 초기 · 재무 예측": [
    "overview/summary",
    "market/products",
    "market/segments",
    "objectives/corporate",
    "strategy/price",
    "funding/requirements",
    "financials/revenue",
    "financials/staffing",
    "financials/expenses",
    "financials/assets",
    "financials/financing",
    "summary/executive",
  ],
  "정밀 · 재무 모델": [
    "overview/summary",
    "market/products",
    "market/segments",
    "market/competitors",
    "objectives/corporate",
    "strategy/price",
    "strategy/distribution",
    "strategy/exit",
    "funding/requirements",
    "financials/revenue",
    "financials/staffing",
    "financials/expenses",
    "financials/assets",
    "financials/financing",
    "summary/executive",
  ],
};

/** 이 유형이 포함하는 섹션 키 집합. 정의가 없으면 전체. */
export function sectionKeysForType(planType?: string): Set<string> | null {
  const list = planType ? PLAN_TYPE_SECTIONS[planType] : undefined;
  return list ? new Set(list) : null;
}

/**
 * 유형에 맞게 걸러낸 챕터 목록.
 * 섹션이 하나도 없는 챕터는 빠지고, 챕터·섹션 순서는 원래 청사진을 따른다.
 */
/** 실행 장 키 — 유형 목록에 있는 계획서('일반'·'운영')만 쓴다 */
export const ROADMAP_KEY = "summary/roadmap";
const LEGACY_FULL_BLUEPRINT = PLAN_BLUEPRINT.map((ch) => ({ ...ch, sections: ch.sections.filter((s) => sectionKey(ch.id, s.id) !== ROADMAP_KEY) }));

export function chaptersForType(planType?: string): PlanChapterDef[] {
  const keys = sectionKeysForType(planType);
  // 목록이 없는 예전 종류는 실행 장이 생기기 전의 전체 25개 그대로(이미 만든 문서에 빈 장이 새로 생기지 않게)
  if (!keys) return LEGACY_FULL_BLUEPRINT;
  const out: PlanChapterDef[] = [];
  for (const ch of PLAN_BLUEPRINT) {
    const sections = ch.sections.filter((s) => keys.has(sectionKey(ch.id, s.id)));
    if (sections.length) out.push({ ...ch, sections });
  }
  return out;
}

/** 이 유형의 계획서에 실행 장이 있는지 — 다른 장은 할 일·판단 기준을 그 장에 맡긴다 */
export function hasRoadmap(planType?: string): boolean {
  return !!sectionKeysForType(planType)?.has(ROADMAP_KEY);
}

/** 유형별 섹션 개수 */
export function sectionCountForType(planType?: string): number {
  return chaptersForType(planType).reduce((n, ch) => n + ch.sections.length, 0);
}


/**
 * 12개월 손익표·차트를 '본문에 싣는' 섹션 하나를 고른다.
 * 재무 수치를 참고하는 섹션은 여럿이지만, 같은 표가 문서에 반복되면
 * 분량만 부풀고 읽는 사람은 어디가 원본인지 알 수 없다.
 * 아래 우선순위 중 해당 플랜 유형에 실제로 있는 첫 섹션이 표의 주인이 된다.
 */
const FINANCIAL_TABLE_PRIORITY = [
  "financials/financing",
  "financials/assets",
  "financials/expenses",
  "financials/staffing",
  "financials/revenue",
];

export function financialTableOwner(planType?: string): string | null {
  const present = new Set(
    chaptersForType(planType).flatMap((c) => c.sections.map((s) => `${c.id}/${s.id}`)),
  );
  return FINANCIAL_TABLE_PRIORITY.find((key) => present.has(key)) ?? null;
}


/** 3년 예측 표를 붙이는 유형 — 카드 설명이 '다년 예측'을 약속하는 곳만 */
export function needsMultiYear(planType?: string): boolean {
  return planType === "정밀 · 재무 모델";
}


/**
 * 완성 문서의 차례 — 정부 사업계획서 양식(2026년 예비창업패키지 별첨 1)의 네 부분을 그대로 따른다(2026-12-27 사장님: "제대로된 정부 규격에 맞춘").
 * 문서 화면 · PDF · 워드가 모두 이 차례와 이 제목으로 묶인다. 쓰는 화면(질문 · 작성)은 원래 챕터 구조를 그대로 쓴다.
 * 절 제목은 바꾸지 않는다 — 본문이 "'유통 전략' 장"처럼 그 이름으로 서로를 가리킨다(chapterRef).
 * 시험 rule-plan-form: 모든 종류의 모든 절이 꼭 한 번씩 들어 있다.
 */
export interface DocumentArrangement {
  /** 양식의 부분 이름 */
  title: string;
  /** 이름 뒤 설명 — '1. 문제 인식 (Problem)_창업 아이템의 필요성' */
  sub?: string;
  /** 번호를 다는 부분인지 — '개요(요약)'은 양식처럼 번호 없이 '□'로 연다 */
  numbered: boolean;
  keys: string[];
}

export const FORM_PARTS: DocumentArrangement[] = [
  { title: "개요(요약)", numbered: false, keys: ["overview/summary"] },
  { title: "문제 인식 (Problem)", sub: "창업 아이템의 필요성", numbered: true, keys: ["overview/problem", "overview/mission", "market/segments", "market/personas"] },
  {
    title: "실현 가능성 (Solution)", sub: "창업 아이템의 개발 계획", numbered: true,
    keys: ["market/products", "strategy/product", "market/competitors", "overview/ip", "strategy/price", "strategy/distribution", "funding/requirements", "financials/expenses", "financials/staffing", "financials/assets"],
  },
  {
    title: "성장전략 (Scale-up)", sub: "사업화 추진 전략", numbered: true,
    keys: ["overview/achievements", "market/swot", "objectives/corporate", "strategy/promotion", "financials/revenue", "financials/financing", "strategy/exit", "summary/roadmap", "summary/executive"],
  },
  { title: "팀 구성 (Team)", sub: "대표자 및 팀원 구성 계획", numbered: true, keys: ["overview/structure", "strategy/people"] },
];
/** 부분의 번호 — 어느 계획서든 '문제 인식'이 1, '팀 구성'이 4다. 번호 없이 여는 '개요(요약)'은 null */
export function partNumber(title: string): number | null {
  const at = FORM_PARTS.findIndex(part => part.title === title);
  return at > 0 ? at : null;
}
/** 화면에서 장을 부르는 짧은 이름 — '1장 문제 인식', 번호 없는 장은 '개요(요약)' */
export function partLabel(title: string): string {
  const number = partNumber(title);
  return `${number ? `${number}장 ` : ""}${title.replace(/ \([A-Za-z-]+\)$/, "")}`;
}
/** 이미 운영하는 사업은 '창업 아이템'이 아니다 */
const OPERATING_SUBS = ["", "지금 상황과 개선할 점", "개선 실행 계획", "매출 확대 전략", "대표자 및 팀원 구성 계획"];

export function documentArrangement(planType?: string): DocumentArrangement[] {
  return planType === "사업 운영·개선 계획서" ? FORM_PARTS.map((part, at) => ({ ...part, sub: OPERATING_SUBS[at] || undefined })) : FORM_PARTS;
}
