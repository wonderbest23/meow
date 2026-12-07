/*
 * 운영 실제 결제 시험용 임시 가격(2026-11-29 사장님) — 정해 둔 시험 계정에만 계획서 값을 낮춘다. 다른 손님은 그대로 PACKAGE_AMOUNT.
 * 세 값이 모두 있고 끝나는 날 전일 때만 켜진다(하나라도 없거나 날이 지나면 저절로 꺼짐):
 *   PLAN_TEST_PRICE_EMAILS  시험 계정 이메일(쉼표로 여러 개). 개인정보라 저장소가 아니라 운영 secret 에 둔다
 *   PLAN_TEST_PRICE_KRW     시험 값(원) — 100~1,000 사이 정수만(카드 최소 금액 · 실수로 큰 값 막기)
 *   PLAN_TEST_PRICE_UNTIL   끝나는 날(YYYY-MM-DD, 한국 날짜) — 그날까지만, 오늘부터 14일 넘게 남게 적으면 켜지지 않는다
 * 계획서(product "plan")에만 쓴다. 금액은 늘 서버가 정한다(화면이 보낸 값을 쓰지 않는다).
 */
const MAX_DAYS = 14;

function seoulToday(now: Date): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

export function testPlanPrice(email: string | null | undefined, env: Record<string, string | undefined> = process.env, now: Date = new Date()): number | null {
  const emails = (env.PLAN_TEST_PRICE_EMAILS ?? "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const amount = Number(env.PLAN_TEST_PRICE_KRW);
  const until = (env.PLAN_TEST_PRICE_UNTIL ?? "").trim();
  if (!email || !emails.length || !Number.isInteger(amount) || amount < 100 || amount > 1000) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return null;
  const today = seoulToday(now);
  const daysLeft = (Date.parse(`${until}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(daysLeft) || daysLeft < 0 || daysLeft > MAX_DAYS) return null;
  return emails.includes(email.trim().toLowerCase()) ? amount : null;
}
