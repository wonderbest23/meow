/*
 * 모음함에서 결과를 누르면 그 결과가 열린다 — 실제로 눌러 본다(단위 규칙 scripts/rule-files-open-result.test.ts 의 화면 쪽).
 * 2026-12-29 운영 iOS 앱: '○○ 홈페이지' 줄을 누르니 대화로 넘어가 "홈페이지 만들어 줘"가 보내졌다(말 한 번 = 비용 · 홈페이지는 안 열림).
 *   장면: 합성 계정에 사업 하나 + 홈페이지 초안(가짜 AI). 계획서 · 홈페이지 줄마다
 *     ① 누르면 모음함 위에 시트가 뜨고 그 사업의 그 결과가 정말 보인다(주소 · 안쪽 글) · 안에 옛 대화로 가는 단추 없음  ② 주소는 모음함 그대로 · 대화로 보낸 말 0
 *     ③ ✕ · Esc(초점이 시트에 있을 때 — 안쪽 화면의 창은 제 Esc 를 쓴다)로 닫히고 목록이 그대로다  ④ 줄 모양은 링크 줄과 같다(폭 가득 · 바탕 없음)
 *     ⑦ 시트 안에서 대화로 가는 단추(계획서 [이어서 작성])도 시트가 아니라 화면 전체가 간다
 *     ⑤ 시트가 머리줄 · 아래 탭까지 덮는다  ⑥ 시트 안에서 결제로 가면 시트가 아니라 화면 전체가 결제로 간다
 *     ⑧ 어두운 화면에서도 시트의 글이 읽힌다(2026-12-29 화면 점검: 대화 화면 안에서만 걸리던 어두운 색 — 진회색 바탕에 검은 제목)
 *     ⑨ 작업실 대화 칸을 결과로 여는 시트(대화의 '사업 방향' 카드)는 그대로 열려 있다 — 열자마자 화면 전체가 넘어가지 않고, 안에서 계획서로 갔다가 ‹ 로 돌아온다
 * 휴대폰 폭에서만(1440 은 휴대폰 틀).
 */
import { makePlanInPage } from "../ui-rules-make-plan.mjs";
import { SEEN_TEXT } from "../ui-rules-seen-text.mjs";
import { unreadable } from "./dark-readable.mjs";

const UID = "syn-files-open";
const BODY = "수제 도시락을 아파트 단지 앞에서 팔아요.";
/** 시트 안에 보여야 할 글 — 주소만 보면 "화면을 불러오지 못했어요"가 떠도 열린 것으로 넘어간다 */
const SHOWS = { plan: BODY, homepage: "공개하기" };

export default async function filesOpenResult({ page, BASE, width, check, violations, sleep }) {
  if (width >= 700) return;
  const bad = (text) => violations.push(`${width}px · 모음함 결과 열기 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${UID}&next=${encodeURIComponent("/plan/me")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const made = await page.evaluate(makePlanInPage).catch((error) => ({ error: String(error).slice(0, 120) }));
  if (!made.planId) { bad(`검사 못 함: ${made.error}`); return; }
  // 계획서 본문 한 장을 적어 둔다 — 본문이 있어야 모음함에 계획서 줄이 생긴다(lib/files/items.ts)
  const wrote = await page.evaluate(async (id, BODY) => {
    const state = await fetch("/api/plan/state").then((r) => r.json()), plan = state.plans?.find((one) => one.id === id);
    if (!plan) return "저장된 사업이 없어요";
    plan.sections = { "overview/summary": { markdown: BODY, html: `<p>${BODY}</p>`, generatedAt: "2026-12-29T00:00:00.000Z" } };
    const saved = await fetch("/api/plan/state", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(state) });
    return saved.ok ? "" : `저장 ${saved.status}`;
  }, made.planId, BODY).catch((error) => String(error).slice(0, 120));
  if (wrote) { bad(`검사 못 함: 계획서 본문을 적지 못했어요(${wrote})`); return; }
  // 홈페이지 화면은 처음 열리는 순간 초안을 만든다
  await page.goto(`${BASE}/plan/homepage?planId=${made.planId}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const drafted = await page.waitForFunction((id) => fetch(`/api/plan/landing?planId=${id}`).then((r) => r.json()).then((d) => Boolean(d.site)).catch(() => false), { timeout: 30000, polling: 800 }, made.planId).catch(() => null);
  if (!drafted) { bad("검사 못 함: 홈페이지 초안이 만들어지지 않았어요"); return; }
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const sent = [];
  const watch = (request) => { if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/talk")) sent.push(new URL(request.url()).pathname); };
  page.on("request", watch);
  for (const [kind, tab] of [["homepage", "/plan/homepage"], ["plan", "/plan/document"]]) {
    const row = `[data-files-item="${kind}"]`;
    if (!(await page.waitForSelector(row, { timeout: 15000 }).catch(() => null))) { bad(`검사 못 함: ${kind} 줄이 없어요`); continue; }
    const look = await page.$eval(row, (el) => ({ w: el.getBoundingClientRect().width, list: el.parentElement.getBoundingClientRect().width, bg: getComputedStyle(el).backgroundColor, side: getComputedStyle(el).borderLeftWidth, align: getComputedStyle(el).textAlign }));
    if (Math.abs(look.w - look.list) > 1 || look.bg !== "rgba(0, 0, 0, 0)" || look.side !== "0px" || !["left", "start"].includes(look.align)) bad(`${kind} 줄 모양이 목록 줄과 달라요(${JSON.stringify(look)})`);
    for (const close of ["button", "escape"]) {
      await page.click(row);
      const src = await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).then((frame) => frame.evaluate((el) => el.getAttribute("src"))).catch(() => null);
      if (!src) { bad(`${kind} 줄을 눌러도 결과가 열리지 않아요(지금 ${page.url().replace(BASE, "").split("?")[0]})`); break; }
      if (src !== `${tab}?planId=${encodeURIComponent(made.planId)}`) bad(`${kind} 줄이 다른 것을 열어요(${src})`);
      if (close === "button") {
        const inner = await page.$("[data-talk-sheet] iframe").then((el) => el.contentFrame()).catch(() => null);
        const shown = await inner?.waitForFunction(`(${SEEN_TEXT})(document.body).includes(${JSON.stringify(SHOWS[kind])})`, { timeout: 15000 }).catch(() => null);
        if (!shown) bad(`${kind} 시트 안에 결과가 없어요(${String(await inner?.evaluate(`(${SEEN_TEXT})(document.body)`).catch(() => "")).replace(/\s+/g, " ").slice(0, 60)})`);
        // 닫는 길은 시트의 ✕ 하나 — 안쪽 ‹ 는 시트 안에 옛 작업실 대화를 연다
        if (await inner?.$('button[aria-label^="대화로 돌아가기"]').catch(() => null)) bad(`${kind} 시트 안에 옛 대화로 가는 단추가 있어요`);
      }
      if (!(await page.evaluate(() => Boolean(document.activeElement?.closest("[data-talk-sheet]"))))) bad(`${kind} 시트를 열어도 초점이 뒤 화면에 남아요`);
      await sleep(400);
      const bare = await page.evaluate(() => [...document.querySelectorAll("[data-talk-tabs] a, [data-talk-tabs] button, [data-talk-menu-button]")].filter((el) => { const at = el.getBoundingClientRect(); return at.width && document.elementFromPoint(at.x + at.width / 2, at.y + at.height / 2)?.closest("[data-screen-cover]") === null; }).length);
      if (bare) bad(`${kind} 시트 뒤 단추 ${bare}개가 눌려요(머리줄 · 아래 탭을 덮지 않음)`);
      if (close === "button") { await check(page, `모음함 결과 시트(${kind})`, width); await page.click('[data-talk-sheet] button[aria-label="닫기"]'); } else { await page.focus('[data-talk-sheet] button[aria-label="닫기"]'); await page.keyboard.press("Escape"); }
      if (!(await page.waitForFunction(() => !document.querySelector("[data-talk-sheet]"), { timeout: 4000 }).catch(() => null))) bad(`${kind} 결과가 ${close === "button" ? "✕" : "Esc"} 로 닫히지 않아요`);
      if (new URL(page.url()).pathname !== "/plan/files" || !(await page.$(row))) { bad(`${kind} 를 닫은 뒤 모음함이 아니에요(${page.url().replace(BASE, "")})`); break; }
    }
  }
  // 연 창이 다른 화면으로 떠나면 시트를 닫아 둔다(되돌아왔을 때 안이 빈 시트가 남지 않게)
  if (await page.$('[data-files-item="plan"]')) {
    await page.click('[data-files-item="plan"]');
    await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).catch(() => null);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    if (!(await page.waitForFunction(() => !document.querySelector("[data-talk-sheet]"), { timeout: 4000 }).catch(() => null))) { bad("화면을 떠나도 시트가 열린 채예요"); await page.click('[data-talk-sheet] button[aria-label="닫기"]').catch(() => null); }
  }
  // ⑥ 시트 안 결제 — 카드 결제창은 작은 틀에 갇히면 안 된다
  if (await page.$('[data-files-item="homepage"]')) {
    const tops = []; const nav = (request) => { if (request.isNavigationRequest() && !request.frame()?.parentFrame()) tops.push(new URL(request.url()).pathname); };
    page.on("request", nav);
    await page.click('[data-files-item="homepage"]');
    const frame = await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).then((el) => el.contentFrame()).catch(() => null);
    await sleep(1500);
    await frame?.evaluate((id) => { window.location.href = `/plan/pay?product=homepage-make&planId=${id}`; }, made.planId).catch(() => null);
    for (let spent = 0; spent < 12000 && !tops.includes("/plan/pay"); spent += 300) await sleep(300);
    if (!tops.includes("/plan/pay")) bad("시트 안에서 결제로 가면 결제 화면이 시트 안에 갇혀요");
    page.off("request", nav);
  }
  // ⑧ 어두운 화면 — 시트를 대화 밖에서 열어도 시트의 어두운 색이 걸린다(시트의 글 · 안쪽 결과의 글을 계산된 색으로 잰다)
  const theme = (value) => page.evaluate((v) => (v ? localStorage.setItem("oneul-theme", v) : localStorage.removeItem("oneul-theme")), value).catch(() => null);
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await theme("dark");
  try {
    await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (await page.waitForSelector('[data-files-item="plan"]', { timeout: 15000 }).catch(() => null)) {
      await page.click('[data-files-item="plan"]');
      const frame = await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).then((el) => el.contentFrame()).catch(() => null);
      await frame?.waitForFunction(`(${SEEN_TEXT})(document.body).includes(${JSON.stringify(BODY)})`, { timeout: 15000 }).catch(() => null);
      await sleep(600);
      if ((await page.evaluate(() => document.documentElement.getAttribute("data-app-theme"))) !== "dark") bad("검사 못 함: 어두운 화면이 아니에요");
      for (const [where, at] of [["시트", page], ["시트 안쪽", frame]]) for (const line of (await at?.evaluate(unreadable).catch(() => ["검사 못 함"]) ?? ["검사 못 함"]).slice(0, 5)) bad(`어두운 화면 · ${where} · ${line}`);
    }
  } finally { await theme(null); }
  // ⑨ '사업 방향' 카드가 여는 주소(lib/talk/tools.ts resultHref.direction) — 카드는 실제 AI 답에서만 생겨, 같은 시트에 같은 주소를 넣어 본다
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  if (await page.waitForSelector('[data-files-item="plan"]', { timeout: 15000 }).catch(() => null)) {
    await page.click('[data-files-item="plan"]');
    const box = await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).catch(() => null);
    await box?.evaluate((el, src) => { el.setAttribute("src", src); }, `/plan/studio?planId=${encodeURIComponent(made.planId)}`);
    await sleep(3500);
    const frame = await box?.contentFrame().catch(() => null), text = String(await frame?.evaluate(`(${SEEN_TEXT})(document.body)`).catch(() => "") ?? "").trim();
    if (new URL(page.url()).pathname !== "/plan/files" || !(await page.$("[data-talk-sheet]"))) bad(`'사업 방향' 시트가 열리자마자 화면이 넘어가요(${page.url().replace(BASE, "").slice(0, 80)})`);
    else if (!text) bad("'사업 방향' 시트가 비어 있어요");
    else {
      const press = (label) => frame.evaluate((label) => { const el = [...document.querySelectorAll("button")].find((one) => one.getClientRects().length && one.getAttribute("aria-label")?.startsWith(label)); el?.click(); return Boolean(el); }, label).catch(() => false);
      const at = async (tab) => { await sleep(900); return frame.evaluate(() => new URLSearchParams(window.location.search).get("tab")).then((now) => now === tab).catch(() => false); };
      if (!(await press("계획서")) || !(await at("plan"))) bad("'사업 방향' 시트에서 계획서 칸으로 가지 못해요");
      else if (!(await press("대화로 돌아가기")) || !(await at("chat"))) bad("'사업 방향' 시트에서 계획서 칸에 갔다가 돌아오지 못해요");
      if (new URL(page.url()).pathname !== "/plan/files") bad(`'사업 방향' 시트 안에서 칸을 옮겼더니 화면이 넘어가요(${page.url().replace(BASE, "").slice(0, 80)})`);
    }
  }
  // ⑦ [이어서 작성] — 시트 안에 옛 작업실 대화가 들어앉지 않는다(결제 화면을 떠나 다시 모음함에서)
  await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  if (await page.waitForSelector('[data-files-item="plan"]', { timeout: 15000 }).catch(() => null)) {
    await page.click('[data-files-item="plan"]');
    const frame = await page.waitForSelector("[data-talk-sheet] iframe", { timeout: 8000 }).then((el) => el.contentFrame()).catch(() => null);
    const next = await frame?.waitForSelector('[data-sticky-continue] a', { timeout: 15000 }).catch(() => null);
    if (!next) bad("검사 못 함: 계획서 시트에 [이어서 작성]이 없어요");
    else {
      await next.evaluate((el) => el.click());
      const moved = await page.waitForFunction(() => window.location.pathname === "/plan/studio" && new URLSearchParams(window.location.search).get("tab") === "chat", { timeout: 12000 }).catch(() => null);
      if (!moved) bad(`시트 안 [이어서 작성]이 화면 전체로 가지 않아요(${page.url().replace(BASE, "").slice(0, 80)})`);
    }
  }
  page.off("request", watch);
  if (sent.length) bad(`결과를 눌렀는데 대화로 말을 보냈어요(${sent.join(" · ")})`);
}
