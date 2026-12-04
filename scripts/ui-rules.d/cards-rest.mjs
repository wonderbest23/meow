/*
 * 대화 카드 나머지(금고 로그인 대기 · 접힘 · 답함 · 대체됨 · 인증 코드 · 결제 카드 · 연결 · 제안 · 중단됨 · 사진 없는 비교 줄) · 잠긴 앱 화면 —
 * 값 한 곳 lib/talk/cards-rest-values.json 과 계산된 값이 같다. 검사 몸통은 scripts/ui-rules-cards-rest.mjs(#640), 소스 쪽은 scripts/talk-cards-rest.test.ts.
 * 휴대폰 폭(375 · 412)에서만 잰다 — 카드 값은 휴대폰 실측이고(2026-12-04 PC 화면 없앰), 확인 화면 /dev/talk-cards 는 휴대폰 틀(iframe)에 넣지 않는 개발용 화면이라 PC 폭에서는 틀 · 줄바꿈 검사가 뜻이 없다.
 */
import { cardsRestRule } from "../ui-rules-cards-rest.mjs";

export default async function cardsRest({ page, BASE, width, mobile, check, violations }) {
  if (!mobile) return;
  await cardsRestRule(page, BASE, width, mobile, violations, check);
}
