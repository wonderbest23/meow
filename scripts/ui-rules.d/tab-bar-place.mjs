/*
 * 아래 탭 줄은 늘 같은 자리 · 키보드가 뜨면 가려진다 — 2026-12-06 운영 앱(아이폰):
 *   D. 탭을 처음 누르면 반응이 없고 두 번째에 넘어간다 · 화면마다 탭 줄 높이가 다르다(대화 y≈750pt, 다른 화면 · 키보드를 한 번 띄운 뒤 y≈785pt — 홈 막대 자리)
 *   F. 키보드가 올라와도 아래 탭 줄이 입력칸과 키보드 사이에 그대로 남는다
 * 참고 앱 실측(KB 03 — screens 215 · 216 · 218): 다섯 탭이 같은 자리 · 키보드가 뜨면 탭 줄은 가려지고 입력줄이 키보드 바로 위 · 내리면 다시 입력줄 아래.
 * 규칙(휴대폰 폭 · 운영자 합성 계정 · 가짜 AI):
 *   ① 다섯 탭(대화 · 둘러보기 · 사람 · 보관함 · 나)에서 탭 줄 자리 · 높이가 같고(±1px) 틀 아래 끝에 붙어 있다
 *   ② 대화 입력칸 · 사람 찾기 칸에 초점 → 탭 줄이 걷히고 입력줄이 틀 아래 끝 가까이(24px 안). 앱이 '키보드 내림'을 알리면 초점이 남아도 탭 줄이 돌아오고,
 *      '키보드 올림'이면 다시 걷힌다. 초점을 빼면 탭 줄이 처음 자리로
 *   ③ 앱(OneulstartApp)이 아래 가림 자리를 잃은 상태 — 화면 812 에서 웹 화면 728(처음) → 762(잃음): 탭 줄 아래 끝이 다섯 탭 모두 처음 자리(728)에 남는다.
 *      탭을 눌러 옮기는 동안의 모든 그림에서도 그 자리(한 번 내려갔다 올라오지 않는다). 키보드가 떠 웹 화면이 줄면(426) 띄우지 않고 탭 줄을 걷는다
 * 원천 쪽 시험: scripts/tab-bar-place.test.ts
 */
const TABS = ["/plan/talk", "/plan/explore", "/plan/people", "/plan/files", "/plan/my"];
const APP_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 OneulstartApp";
const FRAME_GAP_KEY = "oneulstart:frame-gap:v1";

/** 지금 그림 — 탭 줄 · 틀 · 입력줄 자리 */
const LOOK = `(() => {
  const box = (el) => { const r = el?.getBoundingClientRect(); return r && r.height > 0 && getComputedStyle(el).display !== "none" ? { top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) } : null; };
  const frame = document.querySelector("[data-talk-frame]");
  return { path: location.pathname, inner: innerHeight, frame: box(frame), tabs: box(document.querySelector("[data-talk-tabs]")), composer: box(document.querySelector("[data-talk-composer]")), keyboard: frame?.getAttribute("data-keyboard") ?? null, fix: document.documentElement.style.getPropertyValue("--frame-home-fix") || "" };
})()`;

export default async function tabBarPlace({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 탭 줄 자리 · ${text}`);
  const open = async (path) => {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 });
    await page.waitForSelector("[data-talk-tabs]", { timeout: 60000 });
    await sleep(600);
    return page.evaluate(LOOK);
  };
  // 들어가는 동안의 주소 옮김 · 화면 오류를 적어 둔다 — 못 들어갔을 때 까닭을 위반 글에 남기려고(검사 자체는 그대로)
  const trail = [], t0 = Date.now();
  const onNav = (frame) => { if (frame === page.mainFrame()) trail.push(`${Date.now() - t0}:${frame.url().replace(BASE, "").slice(0, 60)}`); };
  const onErr = (error) => trail.push(`${Date.now() - t0}:오류 ${String(error?.message ?? error).slice(0, 120)}`);
  const onLog = (message) => { if (message.type() === "error") trail.push(`${Date.now() - t0}:콘솔 ${message.text().slice(0, 120)}`); };
  page.on("framenavigated", onNav); page.on("pageerror", onErr); page.on("console", onLog);
  const quiet = () => { page.off("framenavigated", onNav); page.off("pageerror", onErr); page.off("console", onLog); };
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  // 동의 기록이 없는 계정은 서버 문이 AI 동의 단계(/account/ai-consent)로 먼저 보낸다(앞선 규칙이 동의를 거둔 뒤일 수 있다) — 동의하고 대화 화면으로
  // 둘 다 안 뜨면 '어디에 무엇이 떠 있었는지'를 위반 글에 남긴다(까닭 없이 '못 찾음'으로 끝나지 않게)
  // 로그인 직후 화면이 한 번 더 새로 읽힐 수 있다(계정 바뀜 · 동의 확인 길) — 그때 기다리기가 '화면이 바뀜' 오류로 끊긴다. 같은 조건을 같은 60초 안에서 다시 기다린다
  const until = Date.now() + 60000;
  const waitFor = async (selector) => {
    for (;;) {
      const left = until - Date.now();
      if (left <= 0) return false;
      const result = await page.waitForSelector(selector, { timeout: left }).then(() => true).catch((error) => { trail.push(`${Date.now() - t0}:기다리기 ${String(error?.message ?? error).slice(0, 90)}`); return /timeout|exceeded/i.test(String(error?.message ?? error)) ? false : null; });
      if (result !== null) return result;
      await sleep(200);
    }
  };
  const entered = await waitFor("[data-talk-tabs], [data-ai-consent-step=ask]");
  if (!entered) {
    const seen = await page.evaluate(() => ({ at: location.pathname + location.search, step: document.querySelector("[data-ai-consent-step]")?.getAttribute("data-ai-consent-step") ?? null, alert: (document.querySelector("[role=alert]")?.textContent || "").trim().slice(0, 80), title: document.title.slice(0, 40), text: (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 160) })).catch((error) => ({ error: String(error).slice(0, 120) }));
    const consent = await page.evaluate(`fetch("/api/consent/ai", { cache: "no-store" }).then(async r => ({ status: r.status, agreed: (await r.json().catch(() => null))?.agreed ?? null }))`).catch(() => null);
    const dom = await page.evaluate(() => ({ ready: document.readyState, html: document.documentElement.outerHTML.length, frame: !!document.querySelector("[data-talk-frame]"), tabs: !!document.querySelector("[data-talk-tabs]"), mains: [...document.querySelectorAll("main, [role=status], [aria-busy]")].map((el) => `${el.tagName}.${[...el.attributes].map((a) => a.name).filter((n) => n.startsWith("data-") || n.startsWith("aria-")).join(",")}`).slice(0, 6), kids: [...(document.querySelector(".plan-ui")?.children ?? [])].map((el) => `${el.tagName}${el.hidden ? "(hidden)" : ""}:${(el.className || "").toString().slice(0, 24)}:${el.childElementCount}`).slice(0, 8), ua: navigator.userAgent.includes("OneulstartApp"), inner: innerHeight })).catch((error) => ({ error: String(error).slice(0, 80) }));
    quiet();
    fail(`검사 못 함: 로그인 뒤 대화 화면도 AI 동의 단계도 뜨지 않았어요(${JSON.stringify({ ...seen, consent, dom, trail: trail.slice(-14) })})`);
    return;
  }
  quiet();
  if (await page.evaluate("location.pathname") === "/account/ai-consent") {
    await page.evaluate(() => { document.querySelector("[data-ai-consent-step] input[type=checkbox]")?.click(); document.querySelector("[data-ai-consent-step-agree]")?.click(); });
  }
  await page.waitForSelector("[data-talk-tabs]", { timeout: 60000 });
  const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }

  // ① 다섯 탭 같은 자리 · 틀 아래 끝
  const seen = [];
  for (const path of TABS) {
    const look = await open(path);
    if (!look.tabs || !look.frame) { fail(`${path}: 탭 줄이 안 보여요`); continue; }
    if (Math.abs(look.tabs.bottom - look.frame.bottom) > 1) fail(`${path}: 탭 줄 아래 끝(${look.tabs.bottom})이 틀 아래 끝(${look.frame.bottom})에 붙어 있지 않아요`);
    seen.push(look);
  }
  const first = seen[0];
  for (const look of seen.slice(1)) {
    if (Math.abs(look.tabs.top - first.tabs.top) > 1 || Math.abs(look.tabs.height - first.tabs.height) > 1) fail(`${look.path}: 탭 줄 자리(${look.tabs.top}~${look.tabs.bottom})가 대화(${first.tabs.top}~${first.tabs.bottom})와 달라요`);
  }

  // ② 초점 → 탭 줄 걷힘 · 앱 키보드 소식 · 초점 빼면 제자리
  for (const { path, field, name } of [{ path: "/plan/talk", field: "[data-talk-composer] textarea", name: "대화 입력칸" }, { path: "/plan/people", field: "input[type=search]", name: "사람 찾기 칸" }]) {
    const before = await open(path);
    if (!before.tabs) continue;
    // 사람 찾기 칸은 적어 둔 사람이 있을 때만 있다(빈 화면 = 한 줄 + 할 일 하나) — 손님처럼 한 명을 적고 잰다
    if (path === "/plan/people" && !(await page.$(field))) {
      await page.evaluate(() => document.querySelector("[data-people-add]")?.click());
      await page.waitForSelector("[data-people-form] input[name=name]", { timeout: 15000 }).catch(() => {});
      await page.type("[data-people-form] input[name=name]", "김하늘").catch(() => {});
      await page.evaluate(() => document.querySelector("[data-people-form] button[type=submit]")?.click());
      await page.waitForSelector(field, { timeout: 15000 }).catch(() => {});
      await sleep(400);
    }
    const focused = await page.evaluate((selector) => { const el = document.querySelector(selector); el?.focus(); return document.activeElement === el && !!el; }, field);
    if (!focused) { fail(`${path}: ${name}에 초점을 못 줬어요`); continue; }
    await sleep(200);
    const up = await page.evaluate(LOOK);
    if (up.tabs) fail(`${path}: ${name}에 초점(키보드)인데 탭 줄이 그대로 있어요(${up.tabs.top}~${up.tabs.bottom})`);
    if (path === "/plan/talk" && up.composer && up.frame && up.frame.bottom - up.composer.bottom > 24) fail(`${path}: 키보드가 떴는데 입력줄 아래(${up.composer.bottom})와 틀 아래 끝(${up.frame.bottom}) 사이가 ${up.frame.bottom - up.composer.bottom}px 떠 있어요`);
    await page.evaluate(`window.dispatchEvent(new Event("keyboardWillHide"))`);
    await sleep(200);
    const lowered = await page.evaluate(LOOK);
    if (!lowered.tabs) fail(`${path}: 앱이 '키보드 내림'을 알렸는데(초점은 남음) 탭 줄이 안 돌아왔어요`);
    await page.evaluate(`window.dispatchEvent(new Event("keyboardWillShow"))`);
    await sleep(200);
    if ((await page.evaluate(LOOK)).tabs) fail(`${path}: 앱이 '키보드 올림'을 알렸는데 탭 줄이 그대로 있어요`);
    await page.evaluate(`document.activeElement?.blur()`);
    await sleep(200);
    const after = await page.evaluate(LOOK);
    if (!after.tabs || Math.abs(after.tabs.top - before.tabs.top) > 1) fail(`${path}: 초점을 뺐는데 탭 줄이 처음 자리(${before.tabs.top})로 안 돌아왔어요(${after.tabs?.top ?? "없음"})`);
  }

  // ③ 앱이 아래 가림 자리를 잃은 상태(아이폰 812 · 위 50 · 아래 34) — 처음 728 → 잃음 762 → 키보드 426
  const plainUa = await page.evaluate(`navigator.userAgent`);
  const cdp = await page.createCDPSession();
  const metrics = (height) => cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height, deviceScaleFactor: 2, mobile: true, screenWidth: 375, screenHeight: 812 });
  try {
    await page.setUserAgent(APP_UA);
    await page.evaluate((key) => localStorage.removeItem(key), FRAME_GAP_KEY);
    await metrics(728);
    const fresh = await open("/plan/talk");
    if (!fresh.tabs || Math.abs(fresh.tabs.bottom - 728) > 1) fail(`앱 처음(웹 화면 728): 탭 줄 아래 끝 ${fresh.tabs?.bottom ?? "없음"} ≠ 728`);
    await metrics(762);
    await sleep(400);
    const lost = await page.evaluate(LOOK);
    if (!lost.tabs || Math.abs(lost.tabs.bottom - 728) > 1) fail(`앱이 아래 가림 자리를 잃음(웹 화면 762): 대화 탭 줄 아래 끝 ${lost.tabs?.bottom ?? "없음"} ≠ 728(홈 막대 자리로 내려감 · 띄움 ${lost.fix || "없음"})`);
    for (const path of TABS.slice(1)) {
      const look = await open(path);
      if (!look.tabs || Math.abs(look.tabs.bottom - 728) > 1) fail(`앱이 아래 가림 자리를 잃음(웹 화면 762): ${path} 탭 줄 아래 끝 ${look.tabs?.bottom ?? "없음"} ≠ 728`);
    }
    // 탭을 눌러 옮기는 동안 — 틀은 탭마다 새로 그려진다. 모든 그림에서 탭 줄 아래 끝이 728
    for (const label of ["찾아보기", "사람", "모음함", "대화"]) {
      const frames = await page.evaluate(async (name) => {
        const out = [];
        const start = performance.now();
        const done = new Promise((resolve) => { const tick = () => { const r = document.querySelector("[data-talk-tabs]")?.getBoundingClientRect(); out.push({ t: Math.round(performance.now() - start), bottom: r && r.height > 0 ? Math.round(r.bottom) : null }); if (performance.now() - start < 1500) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); });
        document.querySelector(`[data-talk-tabs] a[aria-label="${name}"]`)?.click();
        await done;
        return out;
      }, label);
      const off = frames.find((frame) => frame.bottom !== null && Math.abs(frame.bottom - 728) > 1);
      if (off) fail(`앱이 아래 가림 자리를 잃음(웹 화면 762): '${label}' 탭을 눌러 옮기는 동안 ${off.t}ms 그림에서 탭 줄 아래 끝이 ${off.bottom}(728 이어야 함)`);
    }
    await open("/plan/talk");
    await page.evaluate(`document.querySelector("[data-talk-composer] textarea")?.focus()`);
    await metrics(426);
    await sleep(400);
    const typing = await page.evaluate(LOOK);
    if (typing.tabs) fail(`앱 키보드(웹 화면 426): 탭 줄이 입력줄과 키보드 사이에 남아 있어요`);
    if (typing.fix) fail(`앱 키보드(웹 화면 426): 키보드가 떴는데 틀 아래를 띄웠어요(${typing.fix})`);
    if (typing.composer && typing.composer.bottom > 426 + 1) fail(`앱 키보드(웹 화면 426): 입력줄 아래 끝(${typing.composer.bottom})이 키보드에 가려요`);
    await page.evaluate(`document.activeElement?.blur()`);
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => {});
    await cdp.detach().catch(() => {});
    await page.setUserAgent(plainUa);
    await page.evaluate((key) => localStorage.removeItem(key), FRAME_GAP_KEY).catch(() => {});
  }
}
