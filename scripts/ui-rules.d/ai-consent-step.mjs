/*
 * AI 국외 이전 동의 단계(/account/ai-consent) — 로그인한 계정은 대화 화면 위 시트 대신 들어가기 전에 이 한 화면을 거친다
 * (2026-12-06 사장님: "왜 안내 팝업이 가입할 때 안 나오고, 또 이상하게 디자인도 다 깨져 있고, 하단 팝업 형태로 왜 뜨냐").
 *   휴대폰 두 높이(375×812 · 375×667): 대화 화면으로 가면 단계로 온다 · 대화 화면 위 시트 없음 · 한 화면에 다 들어간다(제목 한 줄 · 설명 한 줄 · 단추 둘 · 링크가 스크롤 없이 보임) · 체크 칸 없음
 *     · 이전받는 자 · 이전 항목 · 이용 목적 · 보유 기간은 접혀 있고, '자세히'를 누르면 전부
 *   812: [동의하고 시작] 한 번 → 가려던 대화 화면, 시트 없음 · 입력창 열림
 *   667: [동의하지 않고 계속] → AI 없이 할 수 있는 것 → [확인] → 가려던 대화 화면, 시트 없음 · 다시 열어도 단계로 돌려보내지 않음(이 세션)
 *   1440(틀 안): 단계가 뜨고 시트가 없다
 * 규칙 시험: scripts/ai-consent-step.test.ts · 캡처는 STEP_SHOTS=폴더(저장소 밖)일 때만
 */
// AI 길 = 서버 문이 막는 표(lib/consent/ai-routes.ts 의 aiConsentRoute) 그대로 — /api/talk/history 같은 저장 길(같은 파일의 예외 표: AI 를 부르지 않음)은 세지 않는다
const { aiConsentRoute } = await import("../../lib/consent/ai-routes.ts");
const TALK = "/plan/talk?new=1";

export default async function aiConsentStep({ page, BASE, width, mobile, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function") return;
  // 높이마다 맡은 길 — 긴 휴대폰은 동의, 짧은 휴대폰은 거부, 넓은 화면(틀 안)은 뜨는지만
  const runs = mobile ? [{ height: 812, flow: "agree" }, { height: 667, flow: "decline" }] : [{ height: 900, flow: "look" }];
  for (const { height, flow } of runs) {
    const at = `${width}×${height}`, where = `${at} · AI 동의 단계`;
    if (mobile) await page.setViewport({ width, height, isMobile: true, hasTouch: true });
    // 대화 화면(/plan/talk)은 미리보기에서 운영자(syn-1)에게만 열린다 — '동의 기록 없음'에서 시작(설정의 철회와 같은 길). 끝나면 다시 동의해 둔다(뒤 규칙)
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.evaluate(`fetch("/api/consent/ai", { method: "DELETE" }).then(r => r.status)`).catch(() => 0);
    const leaked = [];
    const onRequest = (request) => { try { if (request.method() !== "GET" && aiConsentRoute(new URL(request.url()).pathname, request.method())) leaked.push(new URL(request.url()).pathname); } catch { /* 주소 아님 */ } };
    page.top?.on?.("request", onRequest);
    await page.goto(`${BASE}${TALK}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 20000 }).catch(() => {});
    const url = new URL(page.url());
    if (url.pathname !== "/account/ai-consent" || url.searchParams.get("next") !== TALK) { violations.push(`${where} · 대화 화면으로 갔는데 동의 단계로 오지 않았어요(${page.url().replace(BASE, "")})`); page.top?.off?.("request", onRequest); continue; }
    const look = await page.evaluate(() => {
      const vh = innerHeight, box = (el) => el?.getBoundingClientRect();
      const seen = (sel) => { const r = box(document.querySelector(sel)); return !!r && r.height > 0 && r.top >= 0 && r.bottom <= vh + 1; };
      const text = (sel) => (document.querySelector(sel)?.textContent || "").trim();
      return {
        sheet: !!document.querySelector("dialog[data-ai-consent]")?.open,
        title: seen("#ai-consent-step-title"), line: seen("[data-ai-consent-line]"), more: seen("[data-ai-consent-more]"), boxes: document.querySelectorAll("[data-ai-consent-step] input").length,
        rows: ["#ai-consent-step-title", "[data-ai-consent-line]"].map((sel) => { const el = document.querySelector(sel); return el ? Math.round(box(el).height / parseFloat(getComputedStyle(el).lineHeight)) : 0; }),
        agree: seen("[data-ai-consent-step-agree]"), decline: seen("[data-ai-consent-step-decline]"),
        fits: document.scrollingElement.scrollHeight <= vh + 1, height: document.scrollingElement.scrollHeight, vh,
        to: text("[data-ai-consent-step] [data-ai-consent-to]"), country: text("[data-ai-consent-step] [data-ai-consent-country]"), items: text("[data-ai-consent-step] [data-ai-consent-items]"),
        names: [...document.querySelectorAll("[data-ai-consent-step] [data-ai-consent-summary] dt")].map((el) => el.textContent.trim()),
        // 접힌 동안 요약은 통째로 안 보인다
        folded: [...document.querySelectorAll("[data-ai-consent-step] [data-ai-consent-summary] dd")].every((el) => el.getClientRects().length === 0),
      };
    }).catch(() => null);
    if (!look) { violations.push(`${where} · 검사 못 함: 화면을 읽지 못했어요`); continue; }
    if (look.sheet) violations.push(`${where} · 동의 단계 위에 동의 시트가 떴어요`);
    for (const [key, name] of [["title", "제목"], ["line", "설명 한 줄"], ["more", "[자세히]"], ["agree", "[동의하고 시작]"], ["decline", "[동의하지 않고 계속]"]]) if (!look[key]) violations.push(`${where} · ${name}이 한 화면 안에 다 보이지 않아요`);
    if (!look.fits) violations.push(`${where} · 한 화면에 들어가지 않아요(문서 ${look.height}px > 화면 ${look.vh}px)`);
    if (!look.to || !look.country || !look.items) violations.push(`${where} · 이전받는 자 · 나라 · 이전 항목이 비었어요`);
    if (look.names.join(",") !== "이전받는 자,이전 항목,이용 목적,보유 기간") violations.push(`${where} · 요약 이름이 이전받는 자 · 이전 항목 · 이용 목적 · 보유 기간이 아니에요(${look.names.join(",")})`);
    if (!look.folded) violations.push(`${where} · 요약이 접혀 있지 않아요(긴 글은 '자세히' 안에)`);
    if (look.boxes) violations.push(`${where} · 단추 한 번이면 되는 화면에 체크 칸이 있어요`);
    if (mobile && look.rows.join(",") !== "1,1") violations.push(`${where} · 제목 · 설명이 한 줄씩이 아니에요(${look.rows.join(" · ")}줄)`);
    await check(page, `AI 동의 단계(${at})`, width);
    if (process.env.STEP_SHOTS && page.top) await page.top.screenshot({ path: `${process.env.STEP_SHOTS}/step-ask-${at}.png` }).catch(() => {});

    // '자세히' — 전부 펼친다(작업 서버 줄 · 처리방침 링크), 다시 접힌다
    await page.evaluate(() => document.querySelector("[data-ai-consent-step] [data-ai-consent-more]")?.click());
    await sleep(300);
    const open = await page.evaluate(() => ({ expanded: document.querySelector("[data-ai-consent-step] [data-ai-consent-more]")?.getAttribute("aria-expanded"), server: (document.querySelector("[data-ai-consent-step] [data-ai-consent-server]")?.textContent || "").trim().length > 5, detail: [...document.querySelectorAll("[data-ai-consent-step] [data-ai-consent-summary] dd")].every((el) => el.getClientRects().length > 0) })).catch(() => null);
    if (!open || open.expanded !== "true" || !open.server || !open.detail) violations.push(`${where} · '자세히'를 눌러도 전부 펼쳐지지 않아요(${JSON.stringify(open)})`);
    else await check(page, `AI 동의 단계 · 자세히(${at})`, width);
    if (process.env.STEP_SHOTS && page.top) await page.top.screenshot({ path: `${process.env.STEP_SHOTS}/step-detail-${at}.png`, fullPage: true }).catch(() => {});
    await page.evaluate(() => document.querySelector("[data-ai-consent-step] [data-ai-consent-more]")?.click());
    await sleep(200);

    if (!mobile) { page.top?.off?.("request", onRequest); continue; }
    if (flow === "agree") {
      // 한 번 누르면 바로 동의 — 아래에서 가려던 대화 화면으로 돌아오는지 본다
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-agree]")?.click());
    } else {
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-decline]")?.click());
      await page.waitForSelector("[data-ai-consent-step=declined]", { timeout: 10000 }).catch(() => {});
      const declined = await page.evaluate(() => ({ title: (document.querySelector("#ai-consent-step-title")?.textContent || "").trim(), steps: document.querySelectorAll("[data-ai-consent-step] ol li").length, ok: !!document.querySelector("[data-ai-consent-step-continue]") })).catch(() => null);
      if (!declined || declined.steps < 2 || !declined.ok) violations.push(`${where} · [동의하지 않고 계속] 뒤에 AI 없이 할 수 있는 것이 없어요(${JSON.stringify(declined)})`);
      else await check(page, `AI 동의 단계 · 동의 안 함(${at})`, width);
      if (process.env.STEP_SHOTS && page.top) await page.top.screenshot({ path: `${process.env.STEP_SHOTS}/step-declined-${at}.png` }).catch(() => {});
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-continue]")?.click());
    }
    let back = false;
    for (let i = 0; i < 40 && !back; i++) { await sleep(500); const now = new URL(page.url()); back = `${now.pathname}${now.search}`.startsWith("/plan/talk") && now.pathname !== "/account/ai-consent"; }
    if (!back) { violations.push(`${where} · ${flow === "agree" ? "동의" : "거부"}한 뒤 가려던 대화 화면으로 돌아가지 않았어요(${page.url().replace(BASE, "")})`); page.top?.off?.("request", onRequest); continue; }
    await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    const after = await page.evaluate(() => ({ sheet: !!document.querySelector("dialog[data-ai-consent]")?.open, composer: !!document.querySelector("[data-talk-composer] textarea:not(:disabled)"), path: location.pathname })).catch(() => null);
    if (!after || after.sheet) violations.push(`${where} · 단계를 거쳐 돌아온 대화 화면 위에 동의 시트가 떴어요`);
    if (!after?.composer) violations.push(`${where} · 돌아온 대화 화면에 입력창이 없어요(${after?.path})`);
    if (process.env.STEP_SHOTS && page.top) await page.top.screenshot({ path: `${process.env.STEP_SHOTS}/step-back-${flow === "agree" ? "agreed" : "declined"}-${at}.png` }).catch(() => {});
    if (flow === "decline") {
      // 거부한 세션 — 대화 화면을 다시 열어도 단계로 돌려보내지 않고(돌고 돌지 않음) 시트도 없다. AI 길 요청은 하나도 나가지 않았다
      await page.goto(`${BASE}${TALK}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await sleep(2000);
      const again = await page.evaluate(() => ({ path: location.pathname, sheet: !!document.querySelector("dialog[data-ai-consent]")?.open })).catch(() => null);
      if (again?.path !== "/plan/talk" || again.sheet) violations.push(`${where} · 거부한 뒤 대화 화면을 다시 열면 그대로 열려야 해요(${JSON.stringify(again)})`);
      if (leaked.length) violations.push(`${where} · 동의하지 않았는데 AI 길 요청이 나갔어요(${leaked.join(", ")})`);
    }
    page.top?.off?.("request", onRequest);
  }
  // 처음 상태로 — 뒤 규칙은 '이미 동의한 운영자'로 대화 화면에 들어간다
  // 다시 동의한 것을 확인한다(조용히 실패하면 뒤 규칙이 까닭 모르게 동의 단계에 멈춘다) — 세 번까지 다시 해 보고, 그래도 아니면 여기서 이름 붙여 알린다
  let restored = false;
  for (let i = 0; i < 3 && !restored; i++) {
    restored = await page.evaluate(`fetch("/api/consent/ai", { cache: "no-store" }).then(r => r.json()).then(s => s.agreed ? true : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(() => fetch("/api/consent/ai", { cache: "no-store" })).then(r => r.json()).then(t => !!t.agreed))`).catch(() => false);
    if (!restored) await sleep(1000);
  }
  if (!restored) violations.push(`${width}px · ai-consent-step · 끝에 운영자 계정의 동의를 되돌리지 못했어요(뒤 규칙이 동의 단계에 멈춰요)`);
  if (mobile) await page.setViewport({ width, height: runs[0].height, isMobile: true, hasTouch: true }).catch(() => {});
}
