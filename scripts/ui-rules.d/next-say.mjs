/*
 * 다음 말 제안(2026-12-12 사장님 '채팅이 끝나면 그다음 채팅을 유도하는 형태') — 단위 규칙 scripts/rule-next-say.test.ts · 표 data/talk/next-say.json.
 * 가짜 AI 미리보기(글을 쓴 걸음에 suggest_next 를 함께 부른다 — scripts/synthetic-e2e/fake-anthropic.mjs)에서 휴대폰 폭으로:
 *   ① 사업 첫마디(질문마다 보기) 뒤에도 다음 말 칩 2~3개 · 보기 칩(choices)은 없음(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩)
 *   ② 보통 답 뒤 — 마지막 답 아래 칩 2~3개 · 칩 줄은 하나 · 칩마다 한 줄(잘림 없음) · 화면 밖으로 넘치지 않음(375 · 320)
 *   ③ 칩을 누르면 그 글이 손님 말풍선이 되고, 새 답 뒤 칩 줄은 여전히 하나(옛 칩은 사라짐) · 바로 앞 칩과 같은 줄이 없다
 *   ④ 다시 열어도(새로 고침) 마지막 답의 칩이 그대로
 *   ⑤ 손님이 눌러야 할 카드(계획서 확인)가 나온 차례에는 칩 없음
 *   ⑥ 어두운 화면에서도 칩 글자 대비 4.5 이상
 *   ⑧ 칩은 AI 말풍선과 한눈에 다르다 — 바탕색 · 글자색이 마지막 AI 말풍선과 다르다(밝은 · 어두운 화면 · 2026-12-13 사장님 '채팅이랑 선택이랑 색이 달라야' · 값 lib/look/ours.json toss --tl-chip-*)
 *   ⑦ 첫 호출이 제안을 빠뜨린 답(가짜 AI 대본 '… 어떻게 하면 좋을까')에도 채우기 호출로 칩 2~3개(2026-12-12 사장님 '답이 끝날 때마다 다음 말이 늘')
 * NEXT_SAY_SHOTS=폴더 를 주면 장면마다 375 캡처를 남긴다(사장님 보고용 — 저장소에 올리지 않는다)
 */
export default async function nextSay({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 다음 말 제안 · ${text}`);
  const shots = process.env.NEXT_SAY_SHOTS;
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }).catch(() => {}); };
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const say = async (text) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await box.type(text, { delay: 1 }); await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click()); };
  const quiet = async () => { await sleep(400); await until("차례가 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]"))); await sleep(600); };
  /** 칩 줄 — 개수 · 글 · 마지막 답 바로 뒤인가 · 칩마다 한 줄 · 잘림 · 넘침 */
  const chips = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll("[data-talk-choices]")];
    const row = rows.at(-1);
    const buttons = row ? [...row.querySelectorAll("button")] : [];
    const view = document.documentElement.clientWidth;
    const answers = [...document.querySelectorAll("[data-talk-message=assistant]")];
    const lastAnswer = answers.at(-1);
    const afterLast = row && lastAnswer ? Boolean(lastAnswer.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) && ![...document.querySelectorAll("[data-talk-message]")].some((el) => row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : false;
    return {
      rows: rows.length, afterLast,
      texts: buttons.map((b) => b.textContent.trim()),
      cut: buttons.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()),
      tall: buttons.filter((b) => b.getBoundingClientRect().height > 44).map((b) => b.textContent.trim()),
      over: buttons.filter((b) => b.getBoundingClientRect().right > view + 0.5 || b.getBoundingClientRect().left < -0.5).map((b) => b.textContent.trim()),
      pageOver: document.documentElement.scrollWidth > view + 1,
    };
  });
  const contrast = () => page.evaluate(() => {
    const lum = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); const [r, g, b] = (m ? m[1].split(/[\s,/]+/).map(Number) : [0, 0, 0]).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const bgOf = (el) => { for (let node = el; node; node = node.parentElement) { const bg = getComputedStyle(node).backgroundColor; if (bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) return bg; } return "rgb(255, 255, 255)"; };
    return [...document.querySelectorAll("[data-talk-choices] button")].map((b) => { const a = lum(getComputedStyle(b).color), c = lum(bgOf(b)); return { text: b.textContent.trim(), ratio: (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05) }; });
  });
  /** ⑧ 칩 · 마지막 AI 말풍선의 계산된 바탕 · 글자색 */
  const look = () => page.evaluate(() => {
    const chip = document.querySelector("[data-talk-choices] button"), ai = [...document.querySelectorAll("[data-talk-bubble]:not([data-talk-message=\"user\"])")].at(-1);
    if (!chip || !ai) return null;
    const c = getComputedStyle(chip), a = getComputedStyle(ai);
    return { chipBg: c.backgroundColor, chipInk: c.color, aiBg: a.backgroundColor, aiInk: a.color };
  });
  const checkLook = (got, where) => {
    if (!got) { fail(`⑧ ${where}: 칩이나 AI 말풍선을 못 찾았어요`); return; }
    if (got.chipBg === got.aiBg) fail(`⑧ ${where}: 칩 바탕(${got.chipBg})이 AI 말풍선 바탕과 같아요`);
    if (got.chipInk === got.aiInk) fail(`⑧ ${where}: 칩 글자색(${got.chipInk})이 AI 말풍선 글자색과 같아요`);
  };
  const checkRow = (got, where) => {
    if (got.rows !== 1) fail(`${where}: 칩 줄이 ${got.rows}개예요(하나여야 함)`);
    if (got.texts.length < 2 || got.texts.length > 3) fail(`${where}: 칩이 ${got.texts.length}개예요(2~3개)`);
    if (!got.afterLast) fail(`${where}: 칩 줄이 마지막 답 바로 아래가 아니에요`);
    if (got.cut.length) fail(`${where}: 칩 글이 잘려요 — ${got.cut.join(" / ")}`);
    if (got.tall.length) fail(`${where}: 칩이 한 줄이 아니에요 — ${got.tall.join(" / ")}`);
    if (got.over.length || got.pageOver) fail(`${where}: 칩이 화면 밖으로 넘쳐요 — ${got.over.join(" / ")}`);
  };

  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 });
  const agree = () => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
  const agreed = (await agree()) || (await sleep(1000), await agree());
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea"));
  await page.evaluate(() => document.documentElement.setAttribute("data-app-theme", "light"));

  // ① 사업 첫마디 — 다음 말 칩 · 보기 칩 없음(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩. 옛 줄: 첫마디 뒤 칩 없음)
  await say("동네에서 작은 꽃집을 해 보려고 해요"); await quiet();
  checkRow(await chips(), "① 사업 첫마디");
  if (await page.$("[data-chip-kind=choices]")) fail("① 사업 첫마디 답 뒤에 보기 칩(choices)이 있어요(첫 사업 차례에 보기 칩 없음)");
  if (!(await page.$("[data-chip-kind=next]"))) fail("① 사업 첫마디 답 뒤 칩 줄이 다음 말 칩이 아니에요");
  await page.evaluate(() => document.querySelector("[data-talk-choices]")?.scrollIntoView({ block: "end" }));
  await shot("0-opening-with-next");

  // ② 보통 답 — 마지막 답 아래 칩
  await say("요즘 매출이 줄어서 걱정이에요"); await quiet();
  const first = await chips();
  checkRow(first, "② 보통 답");
  await page.evaluate(() => document.querySelector("[data-talk-choices]")?.scrollIntoView({ block: "end" }));
  await shot("1-answer-with-next");
  // 좁은 폭(320)에서도 한 줄 · 넘침 없음
  await page.setViewport({ width: 320, height: 700, isMobile: true, hasTouch: true }); await sleep(500);
  checkRow(await chips(), "② 320 폭");
  await shot("1b-answer-with-next-320");
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(400);

  // ③ 누르면 그 글이 손님 말 · 새 답 뒤 칩 줄은 하나, 바로 앞 칩과 다름
  const picked = first.texts[0];
  if (picked) {
    await page.evaluate((text) => [...document.querySelectorAll("[data-talk-choices] button")].find((b) => b.textContent.trim() === text)?.click(), picked);
    await quiet();
    const said = await page.evaluate(() => [...document.querySelectorAll("[data-talk-message=user]")].at(-1)?.innerText.trim() ?? "");
    if (!said.includes(picked)) fail(`③ 칩 '${picked}'을 눌렀는데 손님 말풍선이 '${said.slice(0, 30)}'예요`);
    const second = await chips();
    checkRow(second, "③ 누른 뒤 새 답");
    const same = second.texts.filter((text) => first.texts.includes(text));
    if (same.length) fail(`③ 바로 앞 칩과 같은 칩이 또 나왔어요 — ${same.join(" / ")}`);
    await page.evaluate(() => document.querySelector("[data-talk-choices]")?.scrollIntoView({ block: "end" }));
    await shot("2-after-tap");

    // ④ 다시 열어도 마지막 답의 칩 그대로
    await page.reload({ waitUntil: "domcontentloaded", timeout: 120000 });
    await until("입력칸", () => page.$("[data-talk-composer] textarea")); await sleep(1500);
    const again = await chips();
    if (again.texts.join("|") !== second.texts.join("|")) fail(`④ 다시 연 뒤 칩이 달라요 — 전 '${second.texts.join(" / ")}' · 뒤 '${again.texts.join(" / ")}'`);

    // ⑥ 어두운 화면 — 칩 글자 대비
    await page.evaluate(() => document.documentElement.setAttribute("data-app-theme", "dark")); await sleep(300);
    for (const item of await contrast()) if (item.ratio < 4.5) fail(`⑥ 어두운 화면 칩 '${item.text}' 글자 대비 ${item.ratio.toFixed(2)}(4.5 이상)`);
    checkLook(await look(), "어두운 화면");
    await page.evaluate(() => document.querySelector("[data-talk-choices]")?.scrollIntoView({ block: "end" }));
    await shot("4-dark");
    await page.evaluate(() => document.documentElement.setAttribute("data-app-theme", "light")); await sleep(200);
    for (const item of await contrast()) if (item.ratio < 4.5) fail(`밝은 화면 칩 '${item.text}' 글자 대비 ${item.ratio.toFixed(2)}(4.5 이상)`);
    checkLook(await look(), "밝은 화면");
  }

  // ⑦ 첫 호출이 제안을 빠뜨린 긴 운영 고민 답(가짜 AI 대본 — 운영 2026-12-12 why=missing) — 엔진의 채우기 호출로 칩이 답 뒤에 붙는다
  await say("동네 꽃집인데 평일 낮 손님이 너무 없어. 어떻게 하면 좋을까"); await quiet();
  checkRow(await chips(), "⑦ 첫 호출에 제안 없음 → 채우기");
  await page.evaluate(() => document.querySelector("[data-talk-choices]")?.scrollIntoView({ block: "end" }));
  await shot("5-filled-after-missing");

  // ⑤ 눌러야 할 카드(계획서 확인)가 나온 차례 — 칩 없음
  await say("사업계획서 만들어 줘");
  await page.waitForSelector("[data-talk-card=confirm-plan]", { timeout: 30000 }).catch(() => {});
  await quiet();
  if (!(await page.$("[data-talk-card=confirm-plan]"))) fail("⑤ 검사 못 함: 계획서 확인 카드가 나오지 않았어요");
  else if ((await chips()).rows) fail("⑤ 눌러야 할 카드(계획서 확인)가 있는데 칩도 붙었어요");
  await page.evaluate(() => document.querySelector("[data-talk-card=confirm-plan]")?.scrollIntoView({ block: "end" }));
  await shot("3-waiting-card-no-next");
}
