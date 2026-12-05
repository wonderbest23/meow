/*
 * 사이트별 규칙 표 — 엔진(runner.ts)이 사이트마다 달리 지켜야 하는 것을 여기서 읽는다. 사이트마다 코드에 조건을 덧붙이지 않는다.
 *   saveLogin: false  그 사이트의 로그인 상태를 금고에 받지 않는다 — '다음부터 자동으로 로그인'을 묻지 않고, 저장하라는 답이 와도 무시한다.
 *   pressAfterApproval: false  그 사이트에서는 손님이 승인해도 엔진이 어떤 버튼도 누르지 않는다 — 제출형 버튼(guard.ts classifyPress — 승인 카드 길 approvedPressTier · 카드 없는 길 pressTier)도 화면을 넘긴다.
 *     기본값(true)이어도 엔진이 누르는 것은 guard.ts approvedPressGate (a)–(e)를 모두 지날 때뿐이다(돈 · 인증 · 예약 · 동의 · 삭제는 어느 사이트에서도 손님).
 * 정부 · 공공기관 사이트는 본인인증(간편인증 · 인증서)으로 들어가는 곳이라 로그인 상태를 우리가 맡지 않는다(scripts/agent-server.test.ts 가 고정).
 * 앱 · 서비스 연결 목록(lib/agent/connections.ts)도 저장 허용을 따로 적지 않고 이 표에서 읽는다(connectionSaves) — 두 군데가 어긋나지 않게 표는 여기 하나다.
 * 금고 API(lib/agent/vault-api.ts)도 이 표로 받지 않는 사이트의 줄을 거절한다.
 * 주소 끝이 같은 것에 적용한다(hometax.go.kr · www.hometax.go.kr · sub.hometax.go.kr). 표에 없는 사이트는 기본값.
 */
export type SitePolicy = { saveLogin: boolean; pressAfterApproval: boolean };

export const DEFAULT_SITE_POLICY: SitePolicy = { saveLogin: true, pressAfterApproval: true };

export const SITE_POLICIES: ReadonlyArray<{ suffix: string; why: string; policy: SitePolicy }> = [
  { suffix: "go.kr", why: "정부 사이트(홈택스 · 위택스 · 온라인법인설립 · K-스타트업 …)", policy: { saveLogin: false, pressAfterApproval: false } },
  { suffix: "gov.kr", why: "정부24", policy: { saveLogin: false, pressAfterApproval: false } },
  { suffix: "4insure.or.kr", why: "4대보험", policy: { saveLogin: false, pressAfterApproval: false } },
];

/** 주소(https://…) 또는 사이트 이름(hometax.go.kr · 127.0.0.1:60312)에서 호스트만 */
function hostOf(siteOrUrl: string): string {
  const text = siteOrUrl.trim().toLowerCase();
  try { return new URL(text.includes("://") ? text : `https://${text}`).hostname; } catch { return ""; }
}

export function sitePolicy(siteOrUrl: string): SitePolicy {
  const host = hostOf(siteOrUrl);
  // 읽지 못한 주소는 가장 엄격하게
  if (!host) return { saveLogin: false, pressAfterApproval: false };
  const found = SITE_POLICIES.find((item) => host === item.suffix || host.endsWith(`.${item.suffix}`));
  return found ? found.policy : DEFAULT_SITE_POLICY;
}

/** 이 사이트의 로그인 상태를 금고에 받아도 되는가 */
export const loginSaveAllowed = (siteOrUrl: string) => sitePolicy(siteOrUrl).saveLogin;
