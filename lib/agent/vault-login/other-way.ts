import type { AgentRequest } from "../run/requests";
import type { ScreenElement } from "../run/types";

/*
 * 로그인 카드의 '다른 방법' — 아이디 · 비밀번호 칸으로는 못 들어가는 손님(네이버 · 카카오 · 구글 · 애플 아이디로 가입한 사이트)의 길.
 * 규칙: 로그인 카드에는 아이디 · 비밀번호 말고 손님이 직접 로그인하는 길이 늘 하나 있다(scripts/vault-login-other-way.test.ts · scripts/login-card-social-buttons.test.ts).
 *   소셜 단추 — 엔진이 로그인 화면의 소셜 로그인 단추를 읽어(socialWays) 로그인 요청의 보기로 싣고, 카드가 그 이름 그대로 카드 아래에 단추로 보인다(참고 앱 실측 2026-12-06).
 *               손님이 누르면 보기 번호(choose)만 작업 서버로 가고 엔진이 그 화면 요소를 직접 누른다(runner.ts takeWay — AI 를 부르지 않는다 · 실린 보기만).
 *               넘어간 서비스의 로그인 화면은 늘 쓰던 길 그대로(아이디 · 비밀번호 칸이면 그 사이트 이름의 금고 카드 · 보안문자면 화면 넘겨받기 · 앱 승인이면 표의 카드)
 *   한 줄     — 읽힌 소셜 단추가 없을 때만 '다른 방법으로 로그인' 한 줄 → AI 를 부르지 않고 같은 요청을 화면 넘겨받기로 연다(asScreenLogin)
 *   엔진     — 로그인 화면에 소셜 로그인 단추만 있거나 부탁에 소셜 가입이라고 적혀 있으면 아이디 · 비밀번호 칸은 소용없다(vaultCardFits):
 *               소셜 단추가 읽혔으면 칸 없는 단추 카드(socialOnly), 안 읽혔으면 처음부터 화면 넘겨받기
 * 넘겨받은 화면에서 손님이 로그인하고 [다 했어요]를 누르면 그 로그인 상태로 일이 이어진다(엔진의 기존 길 — 값은 어디에도 남지 않는다).
 */

/** 소셜 로그인 단추 · 링크 — 서비스 이름 + 로그인 · 시작 · 계속(또는 그 반대 차례) */
const SOCIAL_NAME = "네이버|naver|카카오|kakao|구글|google|애플|apple|페이스북|facebook|토스|toss|라인|line";
const SOCIAL_BUTTON = new RegExp(`(?:${SOCIAL_NAME})\\s*(?:아이디|계정|id|account)?\\s*(?:로|으로)?\\s*(?:간편\\s*)?(?:로그인|시작|계속|login|log\\s*in|sign\\s*in|continue)|(?:login|log\\s*in|sign\\s*in|continue)\\s*with\\s*(?:${SOCIAL_NAME})`, "i");
/** 손님 말 · 부탁에 '네이버로 가입했어' 류 — 서비스 이름 + (아이디 · 계정)으로 + 가입 · 로그인, 또는 소셜 · 간편 가입 */
const SOCIAL_SAID = new RegExp(`(?:${SOCIAL_NAME})\\s*(?:아이디|계정|id|톡\\s*계정)?\\s*(?:로|으로)\\s*(?:만\\s*)?(?:회원\\s*)?(?:가입|로그인|들어가)|소셜\\s*(?:로그인|가입|계정)|간편\\s*(?:가입|로그인)으로\\s*(?:가입|만들)`, "i");

/** 단추 · 링크 글 하나가 소셜 로그인 단추인가 — 엔진(보기 싣기)과 카드(보기 가운데 소셜 단추 고르기)가 같은 판정을 쓴다 */
export function socialLoginLabel(label: string | undefined | null): boolean {
  return SOCIAL_BUTTON.test(String(label ?? "").normalize("NFC"));
}

/** 카드에 싣는 소셜 단추 — 링크 · 단추 · 누르게 꾸민 것(other — 다른 길과 같은 판정, 제출 단추 아님), 화면 아래(offscreen — 스크롤해야 보이는 곳)도 싣는다. 글은 띄어쓰기를 한 칸으로, 같은 이름은 한 번, 30자 이하 · 넷까지(화면 순서) */
export const SOCIAL_WAYS_MAX = 4;
export function socialWays(elements: readonly Pick<ScreenElement, "label" | "kind" | "offscreen" | "submit">[] | undefined): Array<{ label: string }> {
  const out: Array<{ label: string }> = [];
  for (const el of elements ?? []) {
    if (el.submit || (el.kind !== "link" && el.kind !== "button" && el.kind !== "other")) continue;
    const label = (el.label ?? "").replace(/\s+/g, " ").trim();
    if (!label || label.length > 30 || !socialLoginLabel(label) || out.some((item) => item.label === label)) continue;
    out.push({ label });
  }
  return out.slice(0, SOCIAL_WAYS_MAX);
}

/**
 * 소셜 단추를 누른 뒤의 넘어감(runner.ts hop)을 좁히는 값 한 곳 —
 *   looks  누른 뒤 원래 사이트에서 이만큼 화면을 봐도 밖으로 안 나가면 닫는다(누른 단추가 넘어가지 않은 것)
 *   hosts  넘어가며 이 일의 사이트에 더할 수 있는 호스트 수(인증 서버 → 로그인 서버 식의 연쇄용). 넘으면 더하지 않고 닫는다
 */
export const SOCIAL_HOP = { looks: 3, hosts: 3 } as const;

/** 로그인 화면에 소셜 로그인 단추가 있는가 */
export function socialLoginButtons(elements: readonly Pick<ScreenElement, "label" | "kind">[] = []): string[] {
  return elements.filter((element) => (element.kind === "button" || element.kind === "link" || element.kind === "other") && socialLoginLabel(element.label)).map((element) => element.label);
}

/** 소셜 로그인 단추만 있는 로그인 화면 — 비밀번호 칸이 없고 소셜 단추가 있다 */
export function socialOnlyLogin(elements: readonly Pick<ScreenElement, "label" | "kind" | "inputType">[] = []): boolean {
  return socialLoginButtons(elements).length > 0 && !elements.some((element) => element.inputType === "password");
}

/** 손님이 소셜 아이디로 가입 · 로그인한다고 말했는가(부탁 · 대화 한 줄) */
export function socialSignupSaid(text: string | undefined | null): boolean {
  return SOCIAL_SAID.test(String(text ?? "").normalize("NFC"));
}

/** 금고형 로그인 카드(아이디 · 비밀번호 칸)가 맞는 화면인가 — 아니면 소셜 단추가 읽혔을 때 칸 없는 단추 카드, 안 읽혔으면 처음부터 화면 넘겨받기(runner.ts) */
export function vaultCardFits(input: { elements?: readonly Pick<ScreenElement, "label" | "kind" | "inputType">[]; goal?: string }): boolean {
  return !socialOnlyLogin(input.elements ?? []) && !socialSignupSaid(input.goal);
}

/** 손님이 카드에서 '다른 방법으로 로그인'(소셜 단추가 안 읽힌 카드의 한 줄)을 골랐다 — 같은 요청(같은 번호)을 화면 넘겨받기로 본다. 금고 사이트 표시는 뗀다. 금고 카드가 아니면 그대로 */
export function asScreenLogin<T extends Pick<AgentRequest, "kind" | "screen"> & { vault?: string }>(request: T): T {
  if (request.kind !== "login" || !request.vault) return request;
  const { vault: _vault, ...rest } = request;
  void _vault;
  return { ...rest, screen: true } as T;
}
