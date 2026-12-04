import { PERIOD_WORD } from "./copy";
import type { CreditHeads } from "./heads";
import { CREDITS_HREF } from "./band";
import type { CreditPeriod } from "./config";

/*
 * 내 설정 사용량 카드(대화 크레딧이 켜졌을 때) — 참고 앱 실측 2-7-1: 제목 17 + 오른쪽 'n% 사용' 13 #999 / 안내 2줄 13 #B7B7B7 / 막대 8 / 구분선 /
 * 아래 줄 파란 글 링크 16 #4797EF + 수량 + ›(실측: 초기화 쿠폰 줄 — 하루 한도 % · 새벽 4시 초기화 · 쿠폰 2종, 명세 05 §2 L082).
 * 안내 글은 앱 코드 값(credits.remaining_text · reset_label)을 우리 말 한 줄에 — 원가는 보이지 않는다(R-USE-1).
 */
export type CreditCardView = { percent: number; note: string; row: { label: string; count: string; href: string } };
export function creditCardView(heads: CreditHeads): CreditCardView {
  const credits = heads.credits, period = credits.period as CreditPeriod;
  const left = credits.allowance > 0 ? Math.max(0, Math.min(100, Math.round((credits.remaining / credits.allowance) * 100))) : 0;
  const note = credits.exhausted
    ? `${PERIOD_WORD[period]} 크레딧을 다 썼어요.${credits.reset_label ? ` ${credits.reset_label}에 다시 채워져요.` : ""}`
    : `${PERIOD_WORD[period]} ${left}% 남았어요.${credits.reset_label ? ` ${credits.reset_label}에 다시 채워져요.` : ""}${credits.balance > 0 ? ` 충전 크레딧 ${credits.balance_text}` : ""}`;
  return { percent: credits.percent_used, note, row: { label: credits.ticket_label, count: `${credits.tickets}장`, href: CREDITS_HREF } };
}
