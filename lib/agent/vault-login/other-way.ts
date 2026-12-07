import type { AgentRequest } from "../run/requests";
import type { ScreenElement } from "../run/types";

/*
 * 로그인 카드의 '다른 방법' — 아이디 · 비밀번호 칸으로는 못 들어가는 손님(네이버 · 카카오 · 구글 · 애플 아이디로 가입한 사이트)의 길.
 * 규칙: 로그인 카드에는 아이디 · 비밀번호 말고 손님이 직접 로그인하는 길이 늘 하나 있다(scripts/vault-login-other-way.test.ts).
 *   카드 — 금고형 로그인 카드(components/agent-vault-login-card.tsx)의 '다른 방법으로 로그인' 한 줄 → AI 를 부르지 않고 같은 요청을 화면 넘겨받기로 연다(asScreenLogin)
 *   엔진 — 로그인 화면에 소셜 로그인 단추만 있거나 부탁에 소셜 가입이라고 적혀 있으면, 금고 카드 대신 처음부터 화면 넘겨받기(vaultCardFits — lib/agent/run/runner.ts)
 * 넘겨받은 화면에서 손님이 로그인하고 [다 했어요]를 누르면 그 로그인 상태로 일이 이어진다(엔진의 기존 길 — 값은 어디에도 남지 않는다).
 * 참고 앱 실측(사장님 기록 2026-12-06)은 사이트의 소셜 로그인 단추를 이름 그대로 카드 아래에 처음부터 보인다 — 이 한 줄은 그 단추를 화면에서 읽어 오기 전까지의 대신 길(다음 PR).
 */

/** 소셜 로그인 단추 · 링크 — 서비스 이름 + 로그인 · 시작 · 계속(또는 그 반대 차례) */
const SOCIAL_NAME = "네이버|naver|카카오|kakao|구글|google|애플|apple|페이스북|facebook|토스|toss|라인|line";
const SOCIAL_BUTTON = new RegExp(`(?:${SOCIAL_NAME})\\s*(?:아이디|계정|id|account)?\\s*(?:로|으로)?\\s*(?:간편\\s*)?(?:로그인|시작|계속|login|log\\s*in|sign\\s*in|continue)|(?:login|log\\s*in|sign\\s*in|continue)\\s*with\\s*(?:${SOCIAL_NAME})`, "i");
/** 손님 말 · 부탁에 '네이버로 가입했어' 류 — 서비스 이름 + (아이디 · 계정)으로 + 가입 · 로그인, 또는 소셜 · 간편 가입 */
const SOCIAL_SAID = new RegExp(`(?:${SOCIAL_NAME})\\s*(?:아이디|계정|id|톡\\s*계정)?\\s*(?:로|으로)\\s*(?:만\\s*)?(?:회원\\s*)?(?:가입|로그인|들어가)|소셜\\s*(?:로그인|가입|계정)|간편\\s*(?:가입|로그인)으로\\s*(?:가입|만들)`, "i");

/** 로그인 화면에 소셜 로그인 단추가 있는가 */
export function socialLoginButtons(elements: readonly Pick<ScreenElement, "label" | "kind">[] = []): string[] {
  return elements.filter((element) => (element.kind === "button" || element.kind === "link") && SOCIAL_BUTTON.test(element.label ?? "")).map((element) => element.label);
}

/** 소셜 로그인 단추만 있는 로그인 화면 — 비밀번호 칸이 없고 소셜 단추가 있다 */
export function socialOnlyLogin(elements: readonly Pick<ScreenElement, "label" | "kind" | "inputType">[] = []): boolean {
  return socialLoginButtons(elements).length > 0 && !elements.some((element) => element.inputType === "password");
}

/** 손님이 소셜 아이디로 가입 · 로그인한다고 말했는가(부탁 · 대화 한 줄) */
export function socialSignupSaid(text: string | undefined | null): boolean {
  return SOCIAL_SAID.test(String(text ?? "").normalize("NFC"));
}

/** 금고형 로그인 카드(아이디 · 비밀번호 칸)가 맞는 화면인가 — 아니면 처음부터 화면 넘겨받기 */
export function vaultCardFits(input: { elements?: readonly Pick<ScreenElement, "label" | "kind" | "inputType">[]; goal?: string }): boolean {
  return !socialOnlyLogin(input.elements ?? []) && !socialSignupSaid(input.goal);
}

/** 손님이 카드에서 '다른 방법으로 로그인'을 골랐다 — 같은 요청(같은 번호)을 화면 넘겨받기로 본다. 금고 사이트 표시는 뗀다. 금고 카드가 아니면 그대로 */
export function asScreenLogin<T extends Pick<AgentRequest, "kind" | "screen"> & { vault?: string }>(request: T): T {
  if (request.kind !== "login" || !request.vault) return request;
  const { vault: _vault, ...rest } = request;
  void _vault;
  return { ...rest, screen: true } as T;
}
