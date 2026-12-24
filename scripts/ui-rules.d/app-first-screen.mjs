/*
 * 화면 규칙 app-first-screen — 앱(사용자 에이전트에 OneulstartApp) 안에서 로그인 전에 첫 화면을 열면 새 대화 틀의 로그인 안내가 나온다.
 * 까닭(2026-12-06): 사장님이 시뮬레이터 앱을 열자 웹과 다른 옛 사업 첫 화면(옛 Home · PlanList)이 나왔다. 규칙 lib/talk/entry.ts appSignedOutHome · 시험 scripts/app-first-screen.test.ts
 * 375px 휴대폰 폭에서(1440 은 앱이 아니라 보지 않는다):
 *   a) / · /plan · /plan?view=all → 주소가 /plan/talk · 로그인 안내 하나(제목 한 줄 = 인사 · 무엇을 하는 앱인지 한 줄 · 단추 하나 '시작하기' · 예시 질문 셋) · 옛 사업 첫 화면 문구가 화면 어디에도 없다 · 공통 검사(대비 · 넘침)
 *      (2026-12-21 바꿈: 예전엔 '설명 줄이 없다'였다 — 구글 플레이가 이 화면을 증거로 첫 정식 출시를 거부해 사장님 "고쳐서 다시 내")
 *   b) 글씨 1 · 1.3 · 1.6배(앱의 큰 글씨처럼 글자 크기만 키운다)에서 제목 · 한 줄 · 단추 · 예시 질문이 서로 겹치지 않고 · 화면 밖으로 나가지 않고 · 글이 잘리지 않고 · 아래 탭 줄 · 머리줄에 가리지 않는다
 *   c) 웹 브라우저(앱 표시 없음)의 / 는 그대로(보내지 않는다)
 *   d) 로그인한 뒤 — 운영자(합성 syn-1)도 운영자가 아닌 계정(syn-901)도 /plan → /plan/talk 대화 화면, /plan/talk 는 그대로 대화 화면
 *      (손님도 대화가 열린다 — 2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고" · 규칙 시험 scripts/open-to-all.test.ts. 예전 규칙 '대화를 못 쓰는 손님은 /plan 으로'를 바꿈)
 *      동의 기록이 없는 계정은 그 앞에서 AI 동의 단계(/account/ai-consent)를 한 번 거친다 — 동의한 뒤 닿는 곳이 위와 같아야 한다
 */
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const APP_UA = `${IPHONE} OneulstartApp`;
const GREETING = "안녕하세요, 오늘창업이에요";
const START = "시작하기";
const CONSENT_STEP = "/account/ai-consent";
// lib/talk/intro.ts TALK_ABOUT · TALK_EXAMPLES 와 같은 값(이 시험은 .mjs 라 ts 를 못 불러온다 — scripts/app-first-screen.test.ts 3 이 두 곳이 같은지 본다)
const ABOUT = "창업과 가게 일을 물어보면 알아보고, 비교하고, 신청까지 도와드려요";
const EXAMPLES = ["카페 열려면 어떤 신고부터 해야 해요?", "마포구 세무사 기장료 싼 곳 비교해 줘", "마포구 비상주 사무실 찾아 줘"];
const OLD_LINES = ["생각이 사업이 되는 순간", "오늘은 어떤 사업을 시작해볼까요?", "쿠키 공방"];

const READ = `(() => {
  const gate = document.querySelector("[data-talk-login-gate]");
  if (!gate) return null;
  const links = [...gate.querySelectorAll("a, button")].filter((a) => !a.closest("[data-talk-login-examples]"));
  const asks = [...gate.querySelectorAll("[data-talk-login-examples] li a")];
  return { path: location.pathname, frame: !!gate.closest("[data-talk-frame]"), heads: [...gate.querySelectorAll("h1")].map((h) => h.textContent.trim()),
    links: links.map((a) => a.textContent.trim()), href: links[0]?.getAttribute("href") ?? null,
    about: gate.querySelector("[data-talk-login-about]")?.textContent.trim() ?? null,
    examples: [...gate.querySelectorAll("[data-talk-login-examples] li")].map((li) => li.textContent.trim()), asks: asks.map((a) => ({ href: a.getAttribute("href") ?? "", h: a.getBoundingClientRect().height })), text: document.body.innerText };
})()`;

/** 앱의 큰 글씨처럼 로그인 안내 안 글자만 scale 배로 — 처음 크기를 적어 두고 그 배수로 */
const SCALE = (scale) => `(() => {
  const gate = document.querySelector("[data-talk-login-gate]");
  if (!gate) return null;
  for (const el of [gate, ...gate.querySelectorAll("*")]) {
    if (!el.dataset.baseFont) el.dataset.baseFont = getComputedStyle(el).fontSize;
    el.style.fontSize = (parseFloat(el.dataset.baseFont) * ${scale}) + "px";
  }
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const head = gate.querySelector("h1"), button = gate.querySelector("a, button"), about = gate.querySelector("[data-talk-login-about]"), examples = gate.querySelector("[data-talk-login-examples]");
  const out = [];
  if (!head || !button) return ["제목이나 단추가 없어요"];
  if (!about || !examples) return ["무엇을 하는 앱인지 한 줄이나 예시 질문이 없어요"];
  const h = box(head), b = box(button), a = box(about), e = box(examples), w = innerWidth, vh = innerHeight;
  const parts = [["제목", h], ["한 줄", a], ["단추", b], ["예시 질문", e]];
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const [n1, r1] = parts[i], [n2, r2] = parts[j];
    if (r1.l < r2.r - 0.5 && r1.r > r2.l + 0.5 && r1.t < r2.b - 0.5 && r1.b > r2.t + 0.5) out.push(n1 + "과 " + n2 + "이 겹쳐요");
  }
  for (const [name, r] of parts) if (r.l < -0.5 || r.r > w + 0.5 || r.t < -0.5 || r.b > vh + 0.5) out.push(name + "이 화면 밖으로 나가요");
  if (button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1) out.push("단추 글이 잘려요");
  for (const [name, el] of [["제목", head], ["한 줄", about], ...[...examples.querySelectorAll("li")].map((li) => ["예시 질문", li])]) if (el.scrollWidth > el.clientWidth + 1) out.push(name + " 글이 잘려요");
  for (const [name, sel] of [["아래 탭 줄", "[data-talk-tabs]"], ["머리줄", "[data-talk-head]"]]) {
    const bar = document.querySelector(sel);
    if (!bar) continue;
    const r = box(bar);
    for (const [what, x] of parts) if (x.l < r.r && x.r > r.l && x.t < r.b - 0.5 && x.b > r.t + 0.5) out.push(what + "이 " + name + "에 가려요");
  }
  return out;
})()`;

export default async function appFirstScreen({ page: shared, BASE, width, mobile, check, violations, sleep, inPhoneFrame }) {
  if (!mobile) return;
  const browser = shared.browser?.();
  if (!browser?.createBrowserContext) return; // 진짜 브라우저에서만(폴더 시험의 가짜 창 제외)
  const open = async (ua) => {
    const context = await browser.createBrowserContext();
    // 공통 검사(check)는 감싼 창(page.top)을 본다 — 직접 연 창도 폴더 고리와 같게 감싼다(감싸지 않으면 '검사 못 함')
    const page = inPhoneFrame(await context.newPage());
    await page.setUserAgent(ua);
    await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
    await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.96.${width % 250}.1` });
    return { context, page };
  };
  const at = (label, line) => violations.push(`${width}px · 앱 로그인 전 첫 화면(${label}) · ${line}`);

  // a · b) 앱 안 · 로그인 전
  const app = await open(APP_UA);
  try {
    for (const path of ["/", "/plan", "/plan?view=all"]) {
      await app.page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await app.page.waitForSelector("[data-talk-login-gate]", { timeout: 20000 }).catch(() => {});
      await sleep(400);
      const seen = await app.page.evaluate(READ).catch(() => null);
      if (!seen) { at(path, `새 대화의 로그인 안내가 없어요(지금 주소 ${await app.page.evaluate("location.pathname").catch(() => "?")})`); continue; }
      if (seen.path !== "/plan/talk") at(path, `주소가 /plan/talk 가 아니에요(${seen.path})`);
      if (!seen.frame) at(path, "새 대화 틀(TalkFrame) 밖에 그렸어요");
      if (seen.heads.length !== 1 || seen.heads[0] !== GREETING) at(path, `제목 한 줄이 인사가 아니에요(${JSON.stringify(seen.heads)})`);
      if (seen.links.length !== 1 || seen.links[0] !== START) at(path, `단추가 '${START}' 하나가 아니에요(${JSON.stringify(seen.links)})`);
      if (!/^\/account\?next=/.test(seen.href ?? "")) at(path, `단추가 로그인 화면으로 가지 않아요(${seen.href})`);
      // 2026-12-21 구글 플레이 거부(심사원이 연 첫 화면이 인사 · 단추뿐) 뒤 규칙 — 무엇을 하는 앱인지 한 줄 + 예시 질문 셋(글). 값은 lib/talk/intro.ts 한 곳
      if (seen.about !== ABOUT) at(path, `무엇을 하는 앱인지 한 줄이 없거나 달라요(${JSON.stringify(seen.about)})`);
      if (JSON.stringify(seen.examples) !== JSON.stringify(EXAMPLES)) at(path, `예시 질문 셋이 없거나 달라요(${JSON.stringify(seen.examples)})`);
      // 예시 질문은 누르면 로그인 뒤 그 질문으로 돌아오는 줄(2026-12-25 — scripts/rule-guest-first-use.test.ts G3)
      if (seen.asks.length !== EXAMPLES.length || seen.asks.some((a) => !/^\/account\?next=%2Fplan%2Ftalk%3Fask%3D/.test(a.href) || a.h < 43.5)) at(path, `예시 질문 줄이 눌리지 않거나 작아요(${JSON.stringify(seen.asks)})`);
      for (const line of OLD_LINES) if (seen.text.includes(line)) at(path, `옛 사업 첫 화면 문구 '${line}' 가 보여요`);
      if (path === "/") {
        await check(app.page, "앱 로그인 전 첫 화면", width);
        for (const scale of [1, 1.3, 1.6]) {
          const found = await app.page.evaluate(SCALE(scale)).catch((error) => [`검사 실패 ${String(error).slice(0, 80)}`]);
          for (const line of found ?? ["로그인 안내가 없어요"]) at(`글씨 ${scale}배`, line);
        }
      }
    }
  } finally { await app.context.close().catch(() => {}); }

  // c) 웹 브라우저는 그대로
  const web = await open(IPHONE);
  try {
    await web.page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await sleep(400);
    const path = await web.page.evaluate("location.pathname").catch(() => "?");
    if (path !== "/") at("웹 /", `웹 브라우저인데 첫 화면이 ${path} 로 바뀌었어요`);
  } finally { await web.context.close().catch(() => {}); }

  // d) 로그인한 뒤
  for (const [uid, from, want, label] of [["syn-1", "/plan", "/plan/talk", "운영자 로그인 뒤 /plan"], ["syn-901", "/plan", "/plan/talk", "운영자가 아닌 계정 로그인 뒤 /plan(손님도 대화가 열린다)"], ["syn-901", "/plan/talk", "/plan/talk", "운영자가 아닌 계정 로그인 뒤 /plan/talk(손님도 대화가 열린다)"]]) {
    const signed = await open(APP_UA);
    try {
      await signed.page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(from)}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      let path = "";
      const land = async () => { for (let i = 0; i < 20 && path !== want && path !== CONSENT_STEP; i++) { await sleep(500); path = await signed.page.evaluate("location.pathname").catch(() => ""); } };
      await land();
      // 동의 기록이 없는 계정은 대화 화면 앞에서 AI 동의 단계를 한 번 거친다(scripts/ui-rules.d/ai-consent-step.mjs 가 그 화면을 본다) — 여기서는 동의하고, 가려던 곳에 닿는지까지 본다
      if (path === CONSENT_STEP) {
        await signed.page.waitForSelector("[data-ai-consent-step=ask]", { timeout: 20000 }).catch(() => {});
        await signed.page.evaluate(() => { document.querySelector("[data-ai-consent-step] input[type=checkbox]")?.click(); document.querySelector("[data-ai-consent-step-agree]")?.click(); }).catch(() => {});
        path = "";
        for (let i = 0; i < 30 && path !== want; i++) { await sleep(500); path = await signed.page.evaluate("location.pathname").catch(() => ""); }
        if (path === CONSENT_STEP) at(label, "동의했는데 동의 단계에 그대로 있어요");
      }
      if (path !== want) at(label, `${want} 로 가지 않아요(${path})`);
      const gate = await signed.page.evaluate(`!!document.querySelector("[data-talk-login-gate]")`).catch(() => false);
      if (gate) at(label, "로그인했는데 로그인 안내가 보여요");
    } finally { await signed.context.close().catch(() => {}); }
  }
}
