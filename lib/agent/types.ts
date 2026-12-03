/*
 * 실행형 에이전트 뼈대 — 채팅 하나에서 일의 종류에 따라 실행 방식이 바뀐다(docs/실행형-에이전트-검토-2026-12-03.md).
 *   remote   : 로그인 없는 일. 우리 서버에서 대신 찾고 정리한다
 *   screen   : 로그인 필요한 일. 손님 화면에 그 사이트를 띄우고 준비한 값을 채운다(지금은 값 준비 + 복사, 다음은 자동 채우기)
 *   official : 손님 없이 도는 일. 사이트의 공식 연결 방식
 *   guide    : 못 품는 일(은행 앱 · 현장 · 법으로 묶인 일). 준비물과 순서만 안내
 * 규칙(scripts/agent-recipes.test.ts): 본인 인증 · 결제 · 서명 · 제출은 늘 손님 몫, 개인 식별 정보는 금고에 넣지 않는다.
 */
export type AgentMode = "remote" | "screen" | "official" | "guide";
export type AgentStage = "준비" | "등록" | "돈" | "판매" | "홍보" | "세금" | "사람" | "지원";

/** 손님 정보 금고 — 한 번 받아 모든 일에 다시 쓰는 사업 정보. 주민번호 · 연락처 같은 개인 식별 정보는 넣지 않는다 */
export type AgentVault = {
  bizName?: string;        // 상호
  industry?: string;       // 업종(업태 · 종목을 쉬운 말로)
  items?: string;          // 파는 것
  address?: string;        // 사업장 주소
  premises?: "home" | "rent" | "own" | "none"; // 사업장: 집 · 빌린 곳 · 내 건물 · 아직 없음
  openDate?: string;       // 개업일 YYYY-MM-DD
  taxType?: "간이과세" | "일반과세" | "면세"; // 과세 유형 — 손님이 고른다(추천만 한다)
  employees?: string;      // 직원 수
  mallName?: string;       // 온라인 판매처 이름
  mallUrl?: string;        // 온라인 판매처 주소
  brandName?: string;      // 상표로 쓸 이름
};
export type VaultKey = keyof AgentVault;

/** 신청서 한 칸 — vaultKey 가 있으면 금고 값으로 채우고, customerOnly 면 손님만 넣는다(우리는 받지도 저장하지도 않는다) */
export type AgentField = {
  label: string;
  vaultKey?: VaultKey;
  customerOnly?: boolean;
  note?: string;
  /** 실제 사이트 화면에서 칸 이름을 확인했는가 — 아니면 화면에 '확인 필요' */
  verified: boolean;
};

export type AgentRecipe = {
  id: string;
  stage: AgentStage;
  title: string;
  /** 한 줄 설명 — 에이전트가 무엇을 해 주는지 */
  summary: string;
  mode: AgentMode;
  site?: { name: string; url: string };
  /** 손님이 직접 누르는 것 — screen · official · guide 는 하나 이상 */
  customerActions: string[];
  fields: AgentField[];
  /** 다 됐는지 확인하는 방법 */
  done: string;
  /** 전문가 영역 — 열기 전에 세무사 · 행정사 · 법무사 확인이 필요하다 */
  law?: "세무사" | "행정사" | "법무사";
  /** ready: 지금 쓸 수 있다 · soon: 준비 중(화면에 보이되 누르면 안내만) */
  status: "ready" | "soon";
};

export type PreparedField = { label: string; value: string; state: "filled" | "missing" | "customer"; note?: string; verified: boolean; vaultKey?: VaultKey };
