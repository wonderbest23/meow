/*
 * 사업별 알림 끄기 · 음성 대화 화면 — 375 · 412px 에서 공통 check(가로 넘침 · 대비)와 단추 크기(대입 값: 통화 원 48 · 끊기 48).
 * 스위치가 꺼진 서버면(검정 원이 보내기) 건너뛴다. 폴더 규칙(scripts/ui-rules-folder.mjs) — 새 창이라 운영자(syn-1)로 들어가 시험 표시(syn_calls=1)를 단다.
 */
export default async function noticeMore({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fmy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await page.evaluate(`document.cookie = "syn_calls=1; path=/; max-age=900"`).catch(() => undefined);
  // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => undefined);
  for (const width of [375, 412]) {
    await page.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    await sleep(800);
    // 가짜 화면(scripts/ui-rules-folder.test.ts)에서도 돌게 — 찾기 · 누르기는 page.evaluate 하나로
    const entered = await page.evaluate(`(() => { const el = document.querySelector('[data-call-action="enter_voice_call"]'); if (!el) return false; el.click(); return true; })()`).catch(() => false);
    if (!entered) continue;
    await sleep(1500);
    await check(page, `음성 대화(${width})`, width);
    const small = await page.evaluate(`[...document.querySelectorAll("[data-voice-call=full] [data-call-action]")].filter((el) => { const r = el.getBoundingClientRect(); return r.width < 48 || r.height < 48; }).length`);
    if (small && Array.isArray(violations)) violations.push(`${width}px · 음성 대화 · 단추 ${small}개가 48 보다 작아요(callControl 대입 값)`);
    await page.evaluate(`document.querySelector('[data-voice-call=full] [data-call-action="hang_up_call"]')?.click()`).catch(() => undefined);
  }
  await page.evaluate(`document.cookie = "syn_calls=; path=/; max-age=0"`).catch(() => undefined);
}
