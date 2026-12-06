/*
 * 결제 없이 홈페이지 편집기를 열어 볼 수 있는 계정.
 *
 * 운영자가 "어떤 형태인지 보고 싶다"고 해서 둔 것. 결제를 우회하는 일반 경로가
 * 아니라, 이메일이 정확히 맞는 계정에만 열린다. 목록은 환경변수
 * HOMEPAGE_EDITOR_PREVIEW_EMAILS(쉼표 구분)로 바꾸고, 없으면 운영자 계정 하나.
 * 결제가 붙는 부가 상품(도메인·토큰)은 이 목록과 무관하다 — 그건 여전히 산 만큼.
 *
 * 같은 목록이 사업계획서 문서도 결제 없이 연다(운영자 테스트 계정). 실제 사용자 흐름과 AI 원가를
 * 운영에서 그대로 재 보려고 둔 것 — 결제 주문을 만들지 않으므로 매출 통계에는 섞이지 않는다.
 * rena35200+test@gmail.com 은 그 측정용 테스트 계정이다(Gmail 별칭이라 확인 메일은 운영자 메일함으로 간다).
 */
const DEFAULT = ["rena35200@gmail.com", "rena35200+test@gmail.com"];

export function isEditorPreviewAccount(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = (process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return (list.length ? list : DEFAULT).includes(email.trim().toLowerCase());
}

type Env = Record<string, string | undefined>;

/*
 * 모두에게 열기 — 운영자에게만 보이던 기능(보이기 · 쓰기)을 로그인한 모든 계정에게 여는 스위치 하나(2026-12-06 사장님 "그냥 다 열어, 어차피 손님 없다").
 * 정확히 "1" 일 때만 켜짐("true" · " 1" · 빈 값 · 없음 = 꺼짐). 꺼져 있으면 전과 똑같다(운영자만).
 * 어느 문이 열리고(가) 어느 문이 운영자만 남는지(나)는 lib/access/feature-gates.ts 표 하나 — 규칙 시험 scripts/open-all-signed-in.test.ts 가 그 표를 돈다.
 *   열리지 않는 것(나): 돈 · 한도 · 관리 — 결제 없이 계획서 · 홈페이지 쓰기 · 시험 구매자 · 운영자 하루 한도 · 운영자 공지 보내기 · /admin · 2단계 인증 · 지우는 스위치.
 *   이것들은 이 파일의 isEditorPreviewAccount 를 그대로 부른다. 손님 하루 한도(대화 30 · 맡긴 일 10)는 그대로다.
 *   기능마다 따로 둔 스위치 · 열쇠(없으면 운영자에게도 꺼진 기능)는 그대로 — 이 스위치는 '누구인가'만 바꾼다.
 */
export const OPEN_ALL_ENV = "OPEN_ALL_TO_SIGNED_IN";
export const openAllToSignedIn = (env: Env = process.env): boolean => env[OPEN_ALL_ENV] === "1";

/** 이 계정이 운영자에게만 보이던 기능을 볼 수 있나 — 운영자, 또는 스위치가 켜졌을 때 로그인한 누구나. who 가 없으면(로그인 전) 늘 false */
export function seesOperatorFeatures(who: { email?: string | null } | null | undefined, env: Env = process.env): boolean {
  if (!who) return false;
  return isEditorPreviewAccount(who.email) || openAllToSignedIn(env);
}

/** 로그인을 확인한 뒤 이메일만 넘기는 문(서비스의 deps.isOperator 자리)에 끼우는 같은 판단 */
export const seesOperatorFeaturesByEmail = (email: string | null): boolean => seesOperatorFeatures({ email });
