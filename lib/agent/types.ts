import type { IdentityStep } from "./identity";

/*
 * 실행형 에이전트 뼈대 — 채팅 하나에서 일의 종류에 따라 실행 방식이 바뀐다(docs/실행형-에이전트-검토-2026-12-03.md).
 *   remote   : 로그인 없는 일. 우리 서버에서 대신 찾고 정리한다
 *   screen   : 로그인 필요한 일. 손님 화면에 그 사이트를 띄우고 준비한 값을 채운다(지금은 값 준비 + 복사, 다음은 자동 채우기)
 *   official : 손님 없이 도는 일. 사이트의 공식 연결 방식
 *   guide    : 못 품는 일(은행 앱 · 현장 · 법으로 묶인 일). 준비물과 순서만 안내
 * 규칙(scripts/agent-recipes.test.ts): 본인 인증 · 결제 · 서명은 늘 손님이(정부 사이트는 제출까지 — run/site-policy.ts), 개인 식별 정보는 금고에 넣지 않는다.
 */
export type AgentMode = "remote" | "screen" | "official" | "guide";
export type AgentStage = "준비" | "등록" | "금융" | "판매" | "홍보" | "세금" | "직원" | "지원";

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
  /** 손님이 로그인하면 사이트가 스스로 채우는 칸(홈택스의 이름 · 주민등록번호) — 손님이 넣을 것이 아니라서 '직접 입력'이라 부르지 않는다 */
  bySite?: boolean;
  note?: string;
  /** 없어도 되는 칸(온라인 판매처) — 비어 있어도 시작을 막지 않고 '준비된 값 n/m'에 세지 않는다 */
  optional?: boolean;
  /** 사이트에서 손님이 직접 하는 칸(주소 찾기) — 값이 없으면 지어내지 않고 '필수' 표만 단다. 시작을 막지 않지만, 비어 있으면 '입력 완료'로 세지 않는다 */
  atSite?: boolean;
  /** 이 칸의 값이 아직 없을 때 먼저 할 수 있는 다른 일(사업장 주소 → 소호오피스 찾기) — 그 일이 열려 있을 때만 화면에 이어 준다 */
  before?: { recipeId: string; text: string };
  /** 실제 사이트 화면에서 칸 이름을 확인했는가 — 내부 기록이다(화면에 내보내지 않는다) */
  verified: boolean;
};

/** 사람이 필요한 까닭 — 로그인(본인인증) · 보안문자 · 결제 · 제출 · 그 밖의 확인 */
export type HandoffReason = "login" | "captcha" | "payment" | "submit" | "confirm";

export type AgentRecipe = {
  id: string;
  stage: AgentStage;
  title: string;
  /** 화면 이름 — title 이 휴대폰 한 줄에 안 들 때만 */
  short?: string;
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
  /** 손님이 넘겨받는 순간의 안내 — 까닭별로 번호 붙은 짧은 단계(사이트마다 다르다). 없으면 까닭별 기본 문구(lib/agent/guide.ts) */
  guide?: Partial<Record<HandoffReason, string[]>>;
  /** 본인확인 단계 — 어떤 칸에 금고의 어떤 값을 넣고 어떤 버튼이 인증 요청인지(lib/agent/identity.ts). 있으면 엔진이 대신 넣고 손님은 앱에서 승인만 한다 */
  identity?: IdentityStep;
  /** 이 일의 화면이 따로 있을 때(찾기 · 비교처럼 넣을 값을 준비하는 일이 아닌 것) — 주소 조각 · 채팅 답 뒷말 · 단추 글 */
  page?: { path: string; reply: string; label: string };
  /** ready: 지금 쓸 수 있다 · soon: 준비 중(화면에 보이되 누르면 안내만) */
  status: "ready" | "soon";
};

/**
 * 화면에 보일 한 칸. state — filled: 값이 있다 · missing: 값이 없다 · customer: 손님만 넣는 칸 · site: 사이트에서 직접 고르는 칸(값 없음) · na: 이 사업에는 해당 없음
 * raw 는 저장값(고르기 칸의 home · 간이과세), basis 는 값의 출처(plan · guess · typed)
 */
export type PreparedField = { label: string; value: string; raw: string; state: "filled" | "missing" | "customer" | "site" | "na"; basis?: "plan" | "guess" | "typed"; bySite?: boolean; optional?: boolean; note?: string; before?: { recipeId: string; text: string }; verified: boolean; vaultKey?: VaultKey };
