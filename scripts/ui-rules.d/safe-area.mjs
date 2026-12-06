/*
 * 앱 상태 표시줄 · 홈 막대 자리 색 = 화면 바탕 — 손님 화면마다 계산된 html 바탕 = 화면 맨 바깥(data-screen-bg) 바탕 = 실측(휴대폰 폭).
 * 검사 몸통은 scripts/ui-rules-safe-area.mjs(#638). 폴더 규칙은 새 창이라 합성 로그인부터.
 */
import { safeAreaRule } from "../ui-rules-safe-area.mjs";

export default async function safeArea({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile) return;
  // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => {});
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await safeAreaRule({ page, BASE, width, violations, sleep });
}
