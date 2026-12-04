import { AUTO_USE_SETTINGS_LABEL } from "./copy";

/*
 * 대화 화면 띠 안 단추 — 대화 크레딧. 앱 코드 사실: 자동 사용 알림 줄에 단추 '자동 사용 설정'(클래스 ju7), 다 썼을 때 문장(t73).
 * 자리: 입력창 위 회색 띠(대입: 참고 앱 실측 3-9 보내기 실패 띠 — 쓴 말은 입력창에 남는다, R-USE-3) 안 오른쪽 파란 글 단추
 *   (대입: 실측 2-7-1 사용량 카드 아래 줄 파란 글 #4797EF). 다 썼을 때 단추 이름 '요금제 보기'는 우리 말(대입: 앱 코드 plans 시트로 가는 단추).
 */
export const CREDITS_EXHAUSTED_CODE = "TALK_CREDITS_EXHAUSTED";
export const CREDITS_HREF = "/plan/my/credits";
export type CreditBandLink = { for: string; kind: "plans" | "settings"; label: string; href: string };
export function creditBandLink(text: string, kind: "plans" | "settings" | null): CreditBandLink | null {
  if (!kind) return null;
  return kind === "plans" ? { for: text, kind, label: "요금제 보기", href: `${CREDITS_HREF}?sheet=plans` } : { for: text, kind, label: AUTO_USE_SETTINGS_LABEL, href: `${CREDITS_HREF}#auto-use` };
}
