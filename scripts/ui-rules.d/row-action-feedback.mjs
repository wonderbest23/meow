/*
 * 카드 안 줄 단추를 누른 결과(실패 · 거절 한 줄)는 누른 그 줄 안(또는 그 단추 바로 아래)에, 누른 자리 그대로 화면 안에 보인다 — 카드 끝 공용 한 줄로 가지 않는다.
 *   2026-12-13 운영(iOS 앱 375px): 서류 카드 첫 줄을 펼쳐 [있어요]를 눌렀는데 실패 한 줄('서류 목록을 찾지 못했어요. 다시 물어봐 주세요.')이 카드 맨 아래(화면 밖)에 떠
 *   손님 눈에는 눌러도 아무 일이 없었다.
 *   확인 화면 /dev/talk-cards?rows=1 의 네 카드(서류 표 체크리스트 · 연결 카드 목록 · 선택지 · 로그인 소셜 단추)에서 첫 줄 단추를 화면 가운데로 두고 누른다.
 *   서류 · 연결 서버 길은 가로채 실패로 답한다(시험 DB 를 건드리지 않는다). 선택지 · 소셜은 확인 화면이 늘 실패로 답한다.
 *   잰다: 한 줄이 하나 · 누른 단추보다 뒤 · 둘 사이에 다른 줄의 누를 것이 없음 · 화면(보이는 칸) 안에 다 보임 — 그다음 넘침 · 대비(check).
 *   동작 규칙 시험: scripts/rule-row-action-feedback.test.ts(카드마다 · 다른 줄로 옮겨 감 · 성공하면 지움 · 모든 종류 장면)
 */
const SERVER_REFUSED = "서류 목록을 찾지 못했어요. 다시 물어봐 주세요."; // 운영에서 본 답(가로챈 서버 답 — 화면이 이 글을 그대로 그 줄에 보이는지 본다)
const CONNECTION_IDS = ["naver", "coupang-wing", "baemin-ceo"];
const SCENES = [
  { scene: "documents", name: "서류 카드 [있어요]", open: true, press: "[data-work-requirement]:has([data-work-have]) [data-work-have]", text: SERVER_REFUSED },
  { scene: "connections", name: "연결 카드 [연결하기]", press: "[data-rest-con-row] a[href]" },
  { scene: "choice", name: "선택지 보기 줄", press: "[data-agent-choice-option]" },
  { scene: "vault-socials", name: "로그인 소셜 단추", press: "[data-vault-login-social]" },
];

export default async function rowActionFeedback({ page, BASE, width, check, violations, sleep }) {
  const bad = (text) => violations.push(`${width}px · 줄 단추 결과 한 줄 · ${text}`);
  const json = (request, status, body) => request.respond({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.setRequestInterception(true);
  const onRequest = (request) => {
    const url = request.url(), method = request.method();
    if (url.includes("/api/talk/documents")) return method === "GET" ? json(request, 404, { error: { code: "NOT_FOUND" } }) : json(request, 409, { error: { message: SERVER_REFUSED } });
    if (url.includes("/api/agent/connections") && method === "GET") return json(request, 200, { canConnect: true, items: CONNECTION_IDS.map((id) => ({ id, name: id, connected: false, connectedAt: null, lastUsedAt: null, login: null })) });
    if (url.includes("/api/agent/runs") && method === "POST") return json(request, 503, {});
    return request.continue();
  };
  page.on("request", onRequest);
  try {
    await page.goto(`${BASE}/dev/talk-cards?rows=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    // 연결 일(/api/agent/runs)은 AI 길(동의 문 뒤) — 합성 계정에 동의 기록이 없으면 [연결하기]에 동의 창이 먼저 떠 다음 단추까지 가린다.
    //   ai-consent-step 규칙이 끝에 되돌리는 것과 같은 방법으로 동의를 적고(합성 계정 · 메모리 저장소) 화면을 다시 연다
    const agreed = await page.evaluate(`fetch("/api/consent/ai", { cache: "no-store" }).then(r => r.json()).then(s => s.agreed ? true : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(() => fetch("/api/consent/ai", { cache: "no-store" })).then(r => r.json()).then(t => !!t.agreed))`).catch(() => false);
    if (!agreed) { bad("검사 못 함: 합성 계정에 AI 동의를 적지 못했어요(연결 단추가 동의 창에 막혀요)"); return; }
    await page.goto(`${BASE}/dev/talk-cards?rows=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-rows-fixture=documents] [data-work-have]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards?rows=1 에 서류 표 체크리스트 카드([있어요])가 없어요"); return; }
    await sleep(400); // 연결 목록(가로챈 canConnect)이 붙을 때까지
    for (const one of SCENES) {
      const card = `[data-rows-fixture="${one.scene}"]`;
      const target = `${card} ${one.press}`;
      const handle = await page.$(target);
      if (!handle) { bad(`검사 못 함: ${one.name} 단추가 없어요(${target})`); continue; }
      // 서류 줄은 펼쳐야 손이 보인다 — 그 줄의 펼침 줄을 누른다
      if (one.open) {
        const opened = await handle.evaluate((el) => { const details = el.closest("details"); if (!details) return false; if (!details.open) details.querySelector("summary")?.click(); return true; });
        if (!opened) { bad(`검사 못 함: ${one.name} 이 펼침 줄 안에 없어요`); continue; }
        await sleep(250);
      }
      await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await sleep(150);
      await handle.click();
      await sleep(900);
      if (!(await page.evaluate(() => location.pathname)).startsWith("/dev/talk-cards")) { bad(`${one.name}: 누르자 다른 화면으로 갔어요 — 실패 한 줄을 볼 수 없어요`); return; }
      const got = await page.evaluate((cardSelector, pressSelector) => {
        const card = document.querySelector(cardSelector), pressed = card?.querySelector(pressSelector);
        if (!card || !pressed) return { missing: true };
        const lines = [...card.querySelectorAll('[role="alert"], [role="status"]')].filter((el) => (el.textContent ?? "").trim());
        if (lines.length !== 1) return { count: lines.length, texts: lines.map((el) => el.textContent) };
        const line = lines[0], all = [...card.querySelectorAll("*")], at = (el) => all.indexOf(el);
        const li = pressed.closest("li"), row = li && card.contains(li) ? li : pressed;
        const between = [...card.querySelectorAll("button, a[href], summary, input, select, textarea")]
          .filter((el) => at(el) > at(pressed) && at(el) < at(line) && !pressed.contains(el) && !row.contains(el))
          .map((el) => (el.textContent ?? "").trim().slice(0, 14) || el.tagName.toLowerCase());
        const r = line.getBoundingClientRect(), b = pressed.getBoundingClientRect();
        return { count: 1, text: line.textContent ?? "", inRow: row.contains(line), after: at(line) > at(pressed), between, top: r.top, bottom: r.bottom, height: r.height, view: innerHeight, pressedTop: b.top };
      }, card, one.press);
      if (got.missing) { bad(`${one.name}: 누른 뒤 카드나 단추가 사라졌어요`); continue; }
      if (got.count !== 1) { bad(`${one.name}: 누른 뒤 카드 안 결과 한 줄이 ${got.count}개(하나여야 함)${got.texts?.length ? ` — ${got.texts.join(" / ")}` : ""}`); continue; }
      if (one.text && got.text.trim() !== one.text) bad(`${one.name}: 한 줄 글 '${got.text}' ≠ 서버가 준 글 '${one.text}'(문구를 바꾸지 않는다)`);
      if (!got.inRow && !got.after) bad(`${one.name}: 한 줄 '${got.text.slice(0, 20)}'이 누른 단추보다 앞에 있어요`);
      if (!got.inRow && got.between.length) bad(`${one.name}: 한 줄 '${got.text.slice(0, 20)}'과 누른 단추 사이에 다른 줄의 누를 것 ${got.between.length}개(${got.between.slice(0, 2).join(" · ")}) — 카드 끝 공용 줄로 갔어요`);
      if (got.height <= 0 || got.top < 0 || got.bottom > got.view + 0.5) bad(`${one.name}: 누른 자리(단추 위 ${Math.round(got.pressedTop)}px)에서 한 줄이 화면 밖이에요(위 ${Math.round(got.top)} · 아래 ${Math.round(got.bottom)} · 화면 ${got.view})`);
    }
    await check(page, "줄 단추 실패 한 줄(?rows=1)", width);
  } finally {
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
  }
}
