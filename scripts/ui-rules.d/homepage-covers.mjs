/*
 * 화면을 덮는 창의 규칙 — 홈페이지 화면에서 실제로 열어 잰다(휴대폰 375px).
 * 2026-12-24 운영 앱(iOS 웹뷰): 시안을 고른 뒤의 '홈페이지가 완성됐어요!' 창과 [홈페이지 고치기] 창이 떠 있는 동안 작업실 맨 위 줄(← 대화로 · 페이지 바꾸기 · 공개하기)이
 * 창 위에 그대로 보였고, 고치기 창의 도구 줄(사진 · 순서 · 되돌리기 · 다시 · 저장됨 · 닫기)은 그 줄 밑에 깔려 안 보였다 — 손님 눈에 나갈 길이 [공개하기]뿐이었다.
 * 까닭: 두 창이 작업실 칸(스크롤 상자 · 따로 쌓이는 층) 안에 그려진 position:fixed 였다. iOS 웹킷은 스크롤 상자 안의 fixed 를 그 상자 크기로 자른다(크롬은 자르지 않아 안 보이던 문제).
 * '완성됐어요' 창은 단추가 [공개하기] · [고치기] 둘뿐이라 어느 쪽도 안 하고 나갈 길이 없었다.
 *   ① 덮는 창은 갇히지 않는다 — 화면을 덮는 창(role=dialog · aria-modal · 화면 크기)의 조상(body 아래)에 스크롤 상자(overflow) · 가두는 것(transform · filter · contain …)이 없다
 *      (엔진마다 다르게 잘리는 자리에 두지 않는다 — body 에 바로 붙인다: components/screen-cover.tsx)
 *   ② 떠 있는 창에는 늘 보이는 닫는 길이 있다 — 창 안에 '닫기 · 뒤로' 단추가 보이고, 그 자리를 누르면 그 단추가 눌린다(다른 것에 덮이지 않는다)
 *   ③ 창의 도구 줄은 다른 줄 밑에 깔리지 않는다 — 창 위쪽(120px 안)의 단추는 모두 제자리에서 눌린다
 *   ④ 보이는 단추는 눌린다 — 창 밖 단추(작업실 맨 위 줄)는 창에 덮여 안 보이거나(그 자리를 누르면 창이 받는다), 보이면 그 단추가 눌린다. 닫으면 맨 위 줄이 다시 눌린다
 * 소스 쪽 규칙: scripts/rule-screen-cover.test.ts
 */
const UID = "syn-homepage-covers";

/** 화면 안에서 재는 함수 — 다른 화면 규칙도 쓸 수 있게 따로 둔다. selector: 덮는 창 */
export function measureCover(selector) {
  const cover = document.querySelector(selector);
  if (!cover) return { missing: true };
  const rect = cover.getBoundingClientRect();
  const label = (el) => (el.getAttribute("aria-label") || el.getAttribute("title") || el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 24);
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[inert]"); };
  const hitSelf = (el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (top === el || el.contains(top)); };
  const hitWhere = (el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !top ? "nothing" : top === el || el.contains(top) ? "self" : cover.contains(top) ? "cover" : "other"; };
  // ① 조상에 가두는 것이 없는가
  const traps = [];
  for (let node = cover.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const s = getComputedStyle(node);
    const why = [];
    if (![s.overflowX, s.overflowY].every((v) => v === "visible" || v === "clip")) why.push(`overflow ${s.overflowX}/${s.overflowY}`);
    if (s.transform !== "none") why.push("transform");
    if (s.filter !== "none") why.push("filter");
    if (s.perspective !== "none") why.push("perspective");
    if (/paint|layout|strict|content/.test(s.contain)) why.push(`contain ${s.contain}`);
    if (s.containerType && s.containerType !== "normal") why.push(`container-type ${s.containerType}`);
    if (why.length) traps.push(`${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}(${why.join(" · ")})`);
  }
  const inside = [...cover.querySelectorAll("button, a[href], [role=button]")].filter(shown);
  // ② 닫는 길
  const closers = inside.filter((el) => !el.disabled && (el.hasAttribute("data-cover-close") || /^(닫기|뒤로|이전)/.test(label(el))));
  // ③ 위쪽 도구 줄
  const topRow = inside.filter((el) => { const r = el.getBoundingClientRect(); return r.top < rect.top + 120 && r.bottom > rect.top; });
  // ④ 창 밖 단추
  const outside = [...document.querySelectorAll("header button, header a[href]")].filter((el) => !cover.contains(el) && shown(el));
  return {
    missing: false,
    covers: rect.left <= 1 && rect.top <= 1 && rect.width >= innerWidth - 1 && rect.height >= innerHeight - 1,
    rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
    traps,
    closers: closers.map((el) => ({ name: label(el), hit: hitSelf(el) })),
    buried: topRow.filter((el) => !hitSelf(el)).map(label),
    outside: outside.map((el) => ({ name: label(el), hit: hitWhere(el) })),
  };
}

export default async function homepageCovers({ page, BASE, width, mobile, check, violations, sleep }) {
  if (!mobile) return; // 손님 화면은 휴대폰 틀 하나다 — 넓은 화면은 같은 화면을 틀 안에 그린다
  const bad = (where, text) => violations.push(`${width}px · 홈페이지 덮는 창(${where}) · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${UID}&next=${encodeURIComponent("/plan/me")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  // 사업 하나를 만든다(가짜 AI · 메모리 DB) — 대화 답을 차례로 넣고 사업 방향 정리까지. scripts/ui-audit/seed.mjs 와 같은 길을 창 안에서
  const seeded = await page.evaluate(async () => {
    const send = async (method, path, body) => {
      const res = await fetch(path, { method, headers: { "content-type": "application/json", "x-business-intake": "2" }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, ...(await res.json().catch(() => ({}))) };
    };
    const consent = await send("GET", "/api/consent/ai");
    if (consent.agreed !== true) await send("POST", "/api/consent/ai", { version: consent.version });
    await send("GET", "/api/plan/chat");
    let res = await send("POST", "/api/plan/chat", { action: "start", mode: "startup", revision: 0, requestId: crypto.randomUUID() });
    let plan = res.plan;
    if (!plan) return { error: `사업을 시작하지 못했어요(${res.status} ${res.code ?? ""})` };
    const planId = plan.planId;
    const values = { business: "아파트 단지 앞 수제 도시락 가게", customer: "근처 직장인", offer: "수제 도시락", channel: "네이버 플레이스", price: 9000, budget: 3000000, "structure.cost": 500000 };
    for (let i = 0; i < 40; i++) {
      const q = plan.nextQuestion;
      if (!q) break;
      if (plan.sectorSuggestion && q.id !== "industry" && q.id !== "business") { res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: "industry", value: plan.sectorSuggestion.sector }); plan = res.plan ?? plan; continue; }
      let value = values[q.id]; const extra = {};
      if (q.id === "industry" && plan.ksicCandidates?.length) { extra.ksic = plan.ksicCandidates[0].code; value = plan.ksicCandidates[0].sector; }
      if (value === undefined) value = q.kind === "number" ? (q.unit === "원" ? 3000 : 10) : q.kind === "single" ? q.options?.[0]?.value : q.kind === "multi" ? [q.options?.[0]?.value].filter(Boolean) : (q.options?.[0]?.value ?? "직접 확인 예정");
      if (q.id === "channel" && q.options?.length && q.kind === "multi") value = [q.options[0].value];
      res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: q.id, value, ...extra });
      if (!res.plan) res = await send("POST", "/api/plan/chat", { action: "answer", planId, revision: plan.coach.revision, requestId: crypto.randomUUID(), questionId: q.id, unknown: true });
      plan = res.plan ?? plan;
    }
    res = await send("POST", "/api/plan/chat", { action: "design", planId, revision: plan.coach.revision, requestId: crypto.randomUUID() });
    if (res.plan) plan = res.plan;
    for (let i = 0; i < 40 && plan.intake?.job && !["done", "complete", "failed"].includes(plan.intake.job.status); i++) { await new Promise((r) => setTimeout(r, 1000)); const g = await send("GET", `/api/plan/chat?planId=${planId}`); if (g.plan) plan = g.plan; }
    return { planId };
  }).catch((error) => ({ error: String(error?.message ?? error).slice(0, 120) }));
  if (!seeded?.planId) { bad("준비", `검사 못 함: ${seeded?.error ?? "사업을 만들지 못했어요"}`); return; }

  await page.goto(`${BASE}/plan/studio?planId=${seeded.planId}&tab=homepage`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const stageIs = (stage) => page.waitForFunction((want) => document.querySelector("[data-pick-stage]")?.getAttribute("data-pick-stage") === want, { timeout: 150000 }, stage).then(() => true).catch(() => false);
  const judge = (where, got, { closable = true } = {}) => {
    if (!got || got.missing) { bad(where, "창이 없어요"); return false; }
    if (!got.covers) bad(where, `화면을 다 덮지 않아요(${got.rect.join(",")})`);
    if (got.traps.length) bad(where, `스크롤 상자 · 가두는 조상 안에 그려져 있어요 — 아이폰에서 그 상자 크기로 잘려요: ${got.traps.join(" > ").slice(0, 200)}`);
    if (closable && !got.closers.some((one) => one.hit)) bad(where, `보이는 닫는 길(닫기 · 뒤로)이 없어요${got.closers.length ? ` — 있지만 덮여 있어요(${got.closers.map((one) => one.name).join(", ")})` : ""}`);
    if (got.buried.length) bad(where, `위쪽 도구 줄 단추가 다른 것 밑에 깔렸어요: ${got.buried.join(", ")}`);
    const dead = got.outside.filter((one) => one.hit === "other" || one.hit === "nothing");
    if (dead.length) bad(where, `창 밖 단추가 보이는데 눌리지 않아요: ${dead.map((one) => one.name).join(", ")}`);
    return true;
  };
  const headPressable = () => page.evaluate(() => [...document.querySelectorAll("header[class*=mHead] button")].map((el) => { const r = el.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (top === el || el.contains(top)); }));

  // 고르는 창
  if (!(await stageIs("pick"))) { bad("시안 고르기", "검사 못 함: 고르는 화면이 열리지 않았어요"); return; }
  await sleep(400);
  judge("시안 고르기", await page.evaluate(measureCover, "[data-pick-stage]"));
  await check(page, "홈페이지 시안 고르기", width);
  // 고른다 → (동의 시트가 뜨면 '직접 할게요') → 완성 창
  await page.evaluate(() => [...document.querySelectorAll("[data-pick-stage] button")].find((el) => /이걸로/.test(el.innerText))?.click());
  for (let i = 0; i < 40; i++) {
    const state = await page.evaluate(() => ({ stage: document.querySelector("[data-pick-stage]")?.getAttribute("data-pick-stage") ?? null, sheet: !!document.querySelector("dialog[data-photo-consent][open]") }));
    if (state.stage === "done") break;
    if (state.sheet) await page.evaluate(() => [...document.querySelectorAll("dialog[data-photo-consent] button")].find((el) => /직접 할게요/.test(el.innerText))?.click());
    await sleep(700);
  }
  if (!(await stageIs("done"))) { bad("완성", "검사 못 함: 완성 창이 열리지 않았어요"); return; }
  await sleep(400);
  judge("완성", await page.evaluate(measureCover, "[data-pick-stage=done]"));
  await check(page, "홈페이지 완성 창", width);
  // 닫는 길을 누르면 공개도 고치기도 하지 않고 창이 닫히고, 작업실 맨 위 줄이 다시 눌린다
  const closed = await page.evaluate(() => { const el = document.querySelector("[data-pick-stage=done] [data-cover-close]"); el?.click(); return !!el; });
  await sleep(600);
  if (!closed) bad("완성", "닫기 단추([data-cover-close])가 없어요");
  else {
    if (await page.evaluate(() => !!document.querySelector("[data-pick-stage]"))) bad("완성", "닫기를 눌러도 창이 남아 있어요");
    const head = await headPressable();
    if (!head.length || head.some((ok) => !ok)) bad("완성", `창을 닫은 뒤 작업실 맨 위 줄 단추가 눌리지 않아요(${head.join(",")})`);
    if (await page.evaluate(() => /공개됨|공개 중/.test(document.querySelector("header[class*=mHead]")?.innerText ?? ""))) bad("완성", "닫기가 공개까지 했어요");
  }
  // 창이 남아 있으면 [고치기]로 넘어가 다음 창을 잰다
  await page.evaluate(() => [...document.querySelectorAll("[data-pick-stage=done] button")].find((el) => /^고치기/.test(el.innerText.trim()))?.click());
  await sleep(500);

  // 고치기 창
  const opened = await page.evaluate(() => { const el = [...document.querySelectorAll("button, [role=button]")].find((one) => !one.closest("[inert]") && one.getBoundingClientRect().width > 0 && /홈페이지 고치기/.test(one.innerText || one.getAttribute("aria-label") || "")); el?.click(); return !!el; });
  if (!opened) { bad("고치기", "검사 못 함: [홈페이지 고치기] 단추가 없어요"); return; }
  if (!(await page.waitForSelector(".bw-editor[role=dialog]", { timeout: 30000 }).catch(() => null))) { bad("고치기", "검사 못 함: 고치기 창이 열리지 않았어요"); return; }
  await sleep(1200);
  judge("고치기", await page.evaluate(measureCover, ".bw-editor[role=dialog]"));
  await check(page, "홈페이지 고치기 창", width);
  await page.evaluate(() => [...document.querySelectorAll(".bw-editor-bar button")].find((el) => (el.getAttribute("title") || "") === "닫기")?.click());
  await sleep(800);
  if (await page.evaluate(() => !!document.querySelector(".bw-editor[role=dialog]"))) bad("고치기", "닫기를 눌러도 창이 남아 있어요");
  else { const head = await headPressable(); if (!head.length || head.some((ok) => !ok)) bad("고치기", `창을 닫은 뒤 작업실 맨 위 줄 단추가 눌리지 않아요(${head.join(",")})`); }
}
