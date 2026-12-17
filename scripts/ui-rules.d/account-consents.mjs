/*
 * 내 계정(/plan/me) — 동의 표(종류 × 상태 × 바꾼 때) · 계정 정보 줄(가진 값만). 규칙 몸통 시험: scripts/account-consents.test.ts
 *   표 줄이 표 순서대로 다 보이고(가로 넘침 없음 · 단추 높이 = AI 국외 이전 줄 단추), 합성 계정(가입 기록 · 이름 · 번호 없음)에는 필수 두 줄 · 이름 · 번호 줄이 없다(없는 값으로 칸을 만들지 않음)
 *   광고 수신: [동의하기] → '동의함 · 날짜' + 처리 결과 한 줄 → 다시 열어도 남음 → [동의 철회] → '동의하지 않음'
 *   진행 단계 안내 번호를 등록하면: 전화번호 줄(가린 값) · 안내 줄 켜고 끄기(끄면 '동의하지 않음 · 날짜')
 *   진행 단계 안내: 번호가 없으면 [번호 등록](등록 화면으로) · AI 국외 이전: 이미 있는 줄 그대로 + 전문 보기
 *   이 화면에서 AI 길 요청은 0(서버 문 표 그대로 — lib/consent/ai-routes.ts)
 * 폴더 규칙은 새 창이라 합성 로그인부터. ACCOUNT_SHOTS=폴더 면 그림을 남긴다(저장소 밖).
 */
const { aiConsentRoute } = await import("../../lib/consent/ai-routes.ts");

export default async function accountConsents({ page, BASE, width, check, violations, sleep }) {
  const where = `${width}px · 내 계정 › 동의`;
  const leaked = [];
  const onRequest = (request) => { try { if (request.method() !== "GET" && aiConsentRoute(new URL(request.url()).pathname, request.method())) leaked.push(new URL(request.url()).pathname); } catch { /* 주소 아님 */ } };
  page.top?.on?.("request", onRequest);
  const open = async () => {
    await page.goto(`${BASE}/plan/me`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-account-consents] [data-consent-kind=marketing]", { timeout: 20000 }).catch(() => {});
  };
  const shot = async (name) => { if (process.env.ACCOUNT_SHOTS && page.top) await page.top.screenshot({ path: `${process.env.ACCOUNT_SHOTS}/${name}-${width}.png` }).catch(() => {}); };
  try {
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-acct-${width}&next=${encodeURIComponent("/plan/me")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-account-consents] [data-consent-kind=marketing]", { timeout: 20000 }).catch(() => {});
    const look = await page.evaluate(() => {
      const vw = innerWidth;
      const rows = [...document.querySelectorAll("[data-account-consents] > *")];
      const kinds = [...document.querySelectorAll("[data-account-consents] [data-consent-kind]")].map((el) => el.getAttribute("data-consent-kind"));
      const wide = rows.filter((el) => { const r = el.getBoundingClientRect(); return r.left < -1 || r.right > vw + 1; }).length;
      // 단추 높이 = AI 국외 이전 줄 단추(같은 모양 · 손가락 크기)
      const base = document.querySelector("[data-consent-kind=ai-transfer] button")?.getBoundingClientRect().height ?? 0;
      const small = base ? [...document.querySelectorAll("[data-account-consents] [data-consent-action]")].filter((el) => el.getBoundingClientRect().height + 0.5 < base).length : -1;
      return {
        kinds, wide, small,
        section: !!document.querySelector("section#me-consents"),
        info: [...document.querySelectorAll("[data-account-info]")].map((el) => el.getAttribute("data-account-info")),
        ai: !!document.querySelector("[data-consent-kind=ai-transfer] [data-ai-consent-setting]"),
        aiDoc: document.querySelector("[data-consent-kind=ai-transfer] a[href]")?.getAttribute("href") ?? null,
        stage: document.querySelector("[data-consent-kind=stage-alerts] [data-consent-action]")?.getAttribute("data-consent-action") ?? null,
        stageHref: document.querySelector("[data-consent-kind=stage-alerts] [data-consent-action]")?.getAttribute("href") ?? null,
        marketing: document.querySelector("[data-consent-kind=marketing]")?.getAttribute("data-consent-state") ?? null,
        photos: document.querySelector("[data-consent-kind=homepage-photos]")?.getAttribute("data-consent-state") ?? null,
        scrollX: document.scrollingElement.scrollWidth > vw + 1,
      };
    }).catch(() => null);
    if (!look) { violations.push(`${where} · 검사 못 함: 화면을 읽지 못했어요`); return; }
    if (!look.section) violations.push(`${where} · 동의 칸(#me-consents)이 없어요 — 광고 알림의 수신거부 길이 닿을 곳`);
    // 합성 미리보기는 가짜 사진 엔진이 있어 홈페이지 AI 사진이 열린 계정이다 → 사진 동의 줄(표 마지막)도 보인다(lib/landing/ai-photos-config.ts homepageAiPhotosFor)
    if (look.kinds.join(",") !== "ai-transfer,stage-alerts,marketing,homepage-photos") violations.push(`${where} · 줄이 표 순서가 아니거나 없는 기록으로 줄을 만들었어요(${look.kinds.join(",")})`);
    if (look.info.length) violations.push(`${where} · 값이 없는 합성 계정에 계정 정보 줄이 있어요(${look.info.join(",")})`);
    if (!look.ai || look.aiDoc !== "/ai-notice#ai-transfer") violations.push(`${where} · AI 국외 이전 줄(이미 있는 줄 + 전문 보기)이 아니에요(${look.aiDoc})`);
    if (look.stage !== "register" || look.stageHref !== "/plan/settings/preferences#pref-stage-alerts") violations.push(`${where} · 번호가 없는 진행 단계 안내 줄이 등록 화면으로 가지 않아요(${look.stage} ${look.stageHref})`);
    if (look.marketing !== "not") violations.push(`${where} · 처음 광고 수신이 '동의하지 않음'이 아니에요(${look.marketing})`);
    if (look.photos !== "not") violations.push(`${where} · 처음 홈페이지 AI 사진 동의가 '동의하지 않음'이 아니에요(${look.photos})`);
    if (look.wide || look.scrollX) violations.push(`${where} · 줄이 화면 밖으로 넘쳐요`);
    if (look.small) violations.push(look.small < 0 ? `${where} · AI 국외 이전 줄 단추를 찾지 못했어요` : `${where} · 단추 ${look.small}개가 AI 국외 이전 줄 단추보다 낮아요`);
    await check(page, "내 계정 › 동의", width);
    await page.evaluate(() => document.querySelector("#me-consents")?.scrollIntoView({ block: "start" })).catch(() => {});
    await shot("account-consents");

    // 광고 수신 켜기 → 날짜 + 처리 결과 한 줄 → 다시 열어도 남음 → 끄기
    await page.evaluate(() => document.querySelector("[data-consent-kind=marketing] [data-consent-action=agree]")?.click());
    await page.waitForFunction(() => document.querySelector("[data-consent-kind=marketing]")?.getAttribute("data-consent-state") === "agreed", { timeout: 10000 }).catch(() => {});
    const on = await page.evaluate(() => ({ state: document.querySelector("[data-consent-kind=marketing]")?.getAttribute("data-consent-state"), text: document.querySelector("[data-consent-kind=marketing]")?.textContent ?? "" })).catch(() => null);
    if (on?.state !== "agreed" || !/동의함 · \d{4}\. \d{1,2}\. \d{1,2}\./.test(on.text) || !/오늘창업 광고성 정보 수신 동의를 .+ 처리했어요/.test(on.text)) violations.push(`${where} · 광고 수신을 켜도 '동의함 · 날짜'와 처리 결과 한 줄이 없어요(${on?.text?.slice(0, 80)})`);
    await page.evaluate(() => document.querySelector("#me-consents")?.scrollIntoView({ block: "start" })).catch(() => {});
    await shot("account-consents-marketing-on");
    await open();
    const kept = await page.evaluate(() => document.querySelector("[data-consent-kind=marketing]")?.getAttribute("data-consent-state")).catch(() => null);
    if (kept !== "agreed") violations.push(`${where} · 광고 수신 동의가 다시 열면 사라져요(${kept})`);
    await page.evaluate(() => document.querySelector("[data-consent-kind=marketing] [data-consent-action=withdraw]")?.click());
    await page.waitForFunction(() => document.querySelector("[data-consent-kind=marketing]")?.getAttribute("data-consent-state") === "not", { timeout: 10000 }).catch(() => {});
    const off = await page.evaluate(() => document.querySelector("[data-consent-kind=marketing]")?.textContent ?? "").catch(() => "");
    if (!/동의하지 않음 · \d{4}\./.test(off) || !/수신 거부를 .+ 처리했어요/.test(off)) violations.push(`${where} · 광고 수신을 끄면 '동의하지 않음 · 날짜'와 처리 결과 한 줄이 없어요(${off.slice(0, 80)})`);
    await page.evaluate(() => document.querySelector("#me-consents")?.scrollIntoView({ block: "start" })).catch(() => {});
    await shot("account-consents-marketing-off");

    // 진행 단계 안내 번호를 등록한 계정 — 전화번호 줄(가린 값)이 생기고, 안내 줄은 켜고 끄기. 끄면 '동의하지 않음 · 날짜'. 끝나면 번호를 지운다
    const registered = await page.evaluate(`fetch("/api/account/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "register", phone: "010-1234-5678", agreed: true }) }).then(r => r.ok ? "ok" : String(r.status))`).catch(() => "실패");
    if (registered !== "ok") violations.push(`${where} · 검사 못 함: 진행 단계 안내 번호를 등록하지 못했어요(${registered})`);
    else {
      await open();
      const withPhone = await page.evaluate(() => ({
        phone: document.querySelector("[data-account-info=phone]")?.textContent ?? null,
        name: !!document.querySelector("[data-account-info=name]"),
        stage: document.querySelector("[data-consent-kind=stage-alerts]")?.getAttribute("data-consent-state") ?? null,
        action: document.querySelector("[data-consent-kind=stage-alerts] [data-consent-action]")?.getAttribute("data-consent-action") ?? null,
      })).catch(() => null);
      if (withPhone?.phone !== "010-••••-5678") violations.push(`${where} · 등록한 번호가 계정 정보에 가린 값으로 보이지 않아요(${withPhone?.phone})`);
      if (withPhone?.name) violations.push(`${where} · 이름이 없는 계정에 이름 줄이 생겼어요`);
      if (withPhone?.stage !== "agreed" || withPhone?.action !== "withdraw") violations.push(`${where} · 번호를 등록했는데 진행 단계 안내 줄이 '동의함 · [동의 철회]'가 아니에요(${withPhone?.stage} ${withPhone?.action})`);
      await page.evaluate(() => document.querySelector("#me-info")?.scrollIntoView({ block: "start" })).catch(() => {});
      await shot("account-info-phone");
      await page.evaluate(() => document.querySelector("[data-consent-kind=stage-alerts] [data-consent-action=withdraw]")?.click());
      await page.waitForFunction(() => document.querySelector("[data-consent-kind=stage-alerts]")?.getAttribute("data-consent-state") === "not", { timeout: 10000 }).catch(() => {});
      const stageOff = await page.evaluate(() => document.querySelector("[data-consent-kind=stage-alerts]")?.textContent ?? "").catch(() => "");
      if (!/동의하지 않음 · \d{4}\./.test(stageOff)) violations.push(`${where} · 진행 단계 안내를 끄면 '동의하지 않음 · 날짜'가 아니에요(${stageOff.slice(0, 80)})`);
      await page.evaluate(() => document.querySelector("#me-consents")?.scrollIntoView({ block: "start" })).catch(() => {});
      await shot("account-consents-stage-off");
      await page.evaluate(`fetch("/api/account/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "remove" }) }).then(r => r.status)`).catch(() => 0);
    }
    await sleep(300);
    if (leaked.length) violations.push(`${where} · 내 계정 화면에서 AI 길 요청이 나갔어요(${leaked.join(", ")})`);
  } finally { page.top?.off?.("request", onRequest); }
}
