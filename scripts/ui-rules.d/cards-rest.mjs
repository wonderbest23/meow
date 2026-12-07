/*
 * 대화 카드 나머지(금고 로그인 대기 · 접힘 · 답함 · 대체됨 · 인증 코드 · 결제 카드 · 연결 · 제안 · 중단됨 · 사진 없는 비교 줄) · 잠긴 앱 화면 —
 * 값 한 곳 lib/talk/cards-rest-values.json 과 계산된 값이 같다. 검사 몸통은 scripts/ui-rules-cards-rest.mjs(#640), 소스 쪽은 scripts/talk-cards-rest.test.ts.
 * 1440 은 휴대폰 틀 안(430)에서 잰다 — /dev/talk-cards 도 손님 화면처럼 틀 안에 뜬다(lib/client/phone-frame.ts PHONE_FRAME_SKIP).
 */
import { cardsRestRule } from "../ui-rules-cards-rest.mjs";

export default async function cardsRest({ page, BASE, width, mobile, check, violations }) {
  await cardsRestRule(page, BASE, width, mobile, violations, check);
}
