/*
 * 화면 규칙 ⑳ — 대화 상대 프로필 3칸(참고 앱 실측 10 문서 12-2 · 값 lib/talk/profile-measured.json · 소스 쪽은 scripts/talk-profile-tabs.test.ts).
 *   들어가는 길  대화 머리줄 가운데 → 프로필 · 첫 칸(한 일)이 골라져 있다
 *   한 일        빈 화면: 그림 101×59(← 위끝 + 315) · 제목 17 #4D4D4D · 설명 14 #999999 두 줄 · 검정 알약 45(폭 158 이상) → 대화로
 *   예약한 작업   예약 스위치가 켜진 미리보기면: 대화로 예약 하나(가짜 AI · [예약하기]) → '반복' 라벨 15 #808080(가운데 237) · 카드(위 256 · #FAFAFA r20 · 76 · 좌우 16) ·
 *               이름 17 굵게 · 둘째 줄 15 #7D7D7D('매일 오전 7:00 · N시간 뒤 실행' 꼴) · 스위치 52×32(위 16 · 오른 16) 누르면 꺼짐 #DCDCDC → 새로 열어도 꺼짐 → 다시 켬
 *               → 카드 → 상세(이름 19 굵게 · ⋮ 원 44 · 흰 카드 테두리 #E5E5E5 · 좌우 24 · 위 64) → ⋮ 메뉴(폭 170 · 두 줄 36 · 16 #4C4C4C) →
 *               고치기 → 대화(손님 말풍선 없이 AI 말풍선 둘) → '매일 오전 8시에 해 줘' → 확인 카드 [예약하기] → 목록에 카드 하나('매일 오전 8:00')
 *               꺼져 있으면(PR 검사 미리보기 — 기본) '준비 중' 한 줄만 본다.
 *   375 · 412 넘침 없음 · 대비(check)
 * 혼자 돌리기: node scripts/ui-rules-profile.mjs http://127.0.0.1:<포트> [캡처 폴더]  (미리보기에 TALK_SCHEDULE_ENABLED=1 을 주면 예약 칸까지)
 */
import { readFileSync } from "node:fs";

const M = JSON.parse(readFileSync(new URL("../lib/talk/profile-measured.json", import.meta.url), "utf8"));

const MEASURE = (kind) => `((M, kind) => {
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = el => getComputedStyle(el), q = s => document.querySelector(s), box = el => el.getBoundingClientRect();
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const back = q("[data-talk-profile-back]");
  if (!back) return ["← 원이 없어요"];
  const top = box(back).top, mid = el => { const r = box(el); return r.top + r.height / 2 - top; };
  if (kind === "done") {
    const D = M.done, on = q("[data-talk-profile-segment] [aria-selected=true]"), art = q("[data-profile-done-art]"), t = q("[data-profile-done-title]"), x = q("[data-profile-done-text]"), b = q("[data-profile-done-button]");
    if (!on || on.getAttribute("data-talk-profile-tab") !== "done") out.push("들어왔을 때 고른 칸이 한 일이 아니에요(" + (on && on.getAttribute("data-talk-profile-tab")) + ")");
    if (!art || !t || !x || !b) { out.push("한 일 빈 화면(그림 · 제목 · 설명 · 단추) 중 없는 것이 있어요"); return out; }
    const a = box(art);
    if (!near(a.width, D.artWidth) || !near(a.height, D.artHeight) || !near(a.top - top, D.artTopFromTop, 2) || !near(a.left + a.width / 2, W / 2)) out.push("그림 " + a.width + "×" + a.height + " · 위 " + Math.round(a.top - top) + " ≠ 101×59 · 315 · 가운데");
    if (cs(t).fontSize !== D.titleSize + "px" || cs(t).color !== rgb(D.titleColor) || !near(box(t).top - a.bottom, D.artToTitle, 1)) out.push("제목 " + cs(t).fontSize + " · " + cs(t).color + " · 그림에서 " + Math.round(box(t).top - a.bottom) + " ≠ 17 · #4D4D4D · 11.5");
    const lines = Math.round(box(x).height / D.textLine);
    if (cs(x).fontSize !== D.textSize + "px" || cs(x).color !== rgb(D.textColor) || lines !== 2 || cs(x).textAlign !== "center") out.push("설명 " + cs(x).fontSize + " · " + cs(x).color + " · " + lines + "줄 ≠ 14 · #999999 · 가운데 두 줄");
    const r = box(b);
    if (!near(r.height, D.button) || r.width < D.buttonWidth - 0.5 || cs(b).backgroundColor !== rgb(D.buttonColor) || cs(b).color !== rgb(D.buttonTextColor) || cs(b).fontSize !== D.buttonText + "px" || !near(r.top - box(x).bottom, D.textToButton, 1) || !near(r.left + r.width / 2, W / 2)) out.push("단추 " + r.width + "×" + r.height + " · " + cs(b).backgroundColor + " ≠ 158 이상 × 45 · 검정 · 흰 17 · 설명에서 17");
    if (b.getAttribute("href") !== "/plan/talk") out.push("단추가 대화로 가지 않아요(" + b.getAttribute("href") + ")");
    return out;
  }
  if (kind === "scheduled") {
    const S = M.scheduled, label = q("[data-profile-schedule-group]"), cards = [...document.querySelectorAll("[data-profile-schedule]")];
    if (!label || !cards.length) return ["'반복' 라벨 · 예약 카드가 없어요"];
    if (cs(label).fontSize !== S.labelSize + "px" || cs(label).color !== rgb(S.labelColor) || !near(mid(label), S.labelCenterFromTop, 2)) out.push("라벨 " + cs(label).fontSize + " · " + cs(label).color + " · 가운데 " + Math.round(mid(label)) + " ≠ 15 · #808080 · 237");
    const c = cards[0], r = box(c), name = c.querySelector("[data-profile-schedule-name]")?.parentElement, line = c.querySelector("[data-profile-schedule-line]"), sw = c.parentElement.querySelector("[data-profile-schedule-switch]");
    if (!near(r.top - top, S.cardTopFromTop, 2) || !near(r.height, S.cardHeight, 1) || !near(r.left, S.cardSide) || !near(r.right, W - S.cardSide) || cs(c).backgroundColor !== rgb(S.card) || cs(c).borderTopLeftRadius !== S.cardRadius + "px") out.push("카드 위 " + Math.round(r.top - top) + " · " + r.height + " · 좌우 " + r.left + "~" + r.right + " ≠ 256 · 76 · 16");
    if (!name || cs(name).fontSize !== S.nameSize + "px" || cs(name).fontWeight !== "700" || !near(box(name).top + box(name).height / 2 - r.top, S.nameCenterInCard, 1.5) || !near(box(name).left - r.left, S.cardPadLeft)) out.push("이름이 17 굵게 · 가운데 25.5 · 왼 16 이 아니에요");
    if (!line || cs(line).fontSize !== S.lineSize + "px" || cs(line).color !== rgb(S.lineColor) || !near(box(line).top + box(line).height / 2 - r.top, S.lineCenterInCard, 1.5)) out.push("둘째 줄이 15 · #7D7D7D · 가운데 50 이 아니에요");
    if (line && !/^(매일|매주|매달) .*오[전후] \\d{1,2}:\\d{2}( · \\d{1,2}시간 뒤 실행)?$/.test(line.innerText.trim())) out.push("둘째 줄 꼴이 '매일 오전 7:24 · 9시간 뒤 실행' 이 아니에요(" + line.innerText + ")");
    if (!sw) { out.push("스위치가 없어요"); return out; }
    const s = box(sw);
    if (!near(s.width, S.switchWidth) || !near(s.height, S.switchHeight) || !near(s.top - r.top, S.switchTop) || !near(r.right - s.right, S.switchRight)) out.push("스위치 " + s.width + "×" + s.height + " · 위 " + Math.round(s.top - r.top) + " · 오른 " + Math.round(r.right - s.right) + " ≠ 52×32 · 16 · 16");
    if (cs(sw).backgroundColor !== rgb(sw.getAttribute("aria-checked") === "true" ? S.switchOn : S.switchOff)) out.push("스위치 색 " + cs(sw).backgroundColor);
    if (box(name).right > s.left || box(line).right > s.left) out.push("카드 글이 스위치 밑으로 들어가요");
    if (cards.length > 1 && !near(box(cards[1]).top - r.bottom, 12)) out.push("카드 사이 " + Math.round(box(cards[1]).top - r.bottom) + " ≠ 12");
    // 추천 묶음(실측 81 · 설명 #AFAFAF · 오른쪽 + #AFAFAF) · 묶음 제목 옆 +(48 단추 · 28 #808080)
    const recs = [...document.querySelectorAll("[data-profile-recommend-item]")];
    for (const rec of recs) {
      const h = box(rec).height, text = rec.querySelector("span:not([aria-hidden])") || rec.children[1];
      if (!(near(h, M.recommend.cardHeight, 1) || near(h, M.recommend.cardHeightTwoLines, 1.5))) out.push("추천 카드 높이 " + h + " ≠ 81 · 100");
      if (!(rec.getAttribute("href") || "").startsWith("/plan/talk?ask=sched")) out.push("추천 + 가 대화 초안으로 가지 않아요");
      if (box(rec).right > W - S.cardSide + 0.5) out.push("추천 카드가 화면 밖으로 나가요");
    }
    const tool = q("[data-talk-profile-tool=create]");
    if (!tool || !near(box(tool).width, M.header.tool) || cs(tool).color !== rgb(M.header.createColor) || !near(W - box(tool).right, 6, 1)) out.push("묶음 제목 옆 + 단추가 48 · #808080 · 오른 6(아이콘 오른 16) 이 아니에요");
    return out;
  }
  if (kind === "detail") {
    const T = M.detail, t = q("[data-profile-schedule-title]"), more = q("[data-profile-schedule-more]"), card = q("[data-profile-schedule-box]");
    if (!t || !more || !card) return ["상세 이름 · ⋮ · 카드 중 없는 것이 있어요"];
    if (cs(t).fontSize !== T.titleSize + "px" || cs(t).fontWeight !== "700" || !near(mid(t), 22, 1.5) || !near(box(t).left + box(t).width / 2, W / 2, 1)) out.push("이름 " + cs(t).fontSize + " · 가운데 " + Math.round(mid(t)) + " ≠ 19 굵게 · 22 · 가운데");
    const m = box(more);
    if (!near(m.width, T.more) || !near(m.height, T.more) || !near(W - m.right, T.moreRight) || !near(m.top, top)) out.push("⋮ 원 " + m.width + " · 오른 " + (W - m.right) + " ≠ 44 · 16");
    const c = box(card);
    if (!near(c.left, T.cardSide) || !near(W - c.right, T.cardSide) || !near(c.top - top, T.cardTopFromTop, 1.5) || cs(card).borderTopColor !== rgb(T.cardBorder) || cs(card).borderTopLeftRadius !== T.cardRadius + "px") out.push("카드 좌우 " + c.left + "~" + (W - c.right) + " · 위 " + Math.round(c.top - top) + " ≠ 24 · 64 · #E5E5E5 · r20");
    const labels = [...card.querySelectorAll("h2")], values = [...card.querySelectorAll("p")];
    if (labels.length !== 2 || values.length !== 2) out.push("카드 안이 라벨 둘 · 값 둘이 아니에요");
    for (const l of labels) if (cs(l).fontSize !== T.labelSize + "px" || cs(l).fontWeight !== "700") out.push("라벨이 19 굵게가 아니에요");
    for (const v of values) if (cs(v).fontSize !== T.valueSize + "px" || cs(v).color !== rgb(T.valueColor)) out.push("값이 17 · #7F7F7F 가 아니에요");
    if (card.querySelector("button, a")) out.push("상세 카드에 단추가 있어요(실측: 없음)");
    return out;
  }
  if (kind === "menu") {
    const U = M.menu, menu = q("[data-profile-schedule-menu]");
    if (!menu) return ["⋮ 메뉴가 열리지 않았어요"];
    const r = box(menu), rows = [...menu.querySelectorAll("[role=menuitem]")];
    if (!near(r.width, U.width) || !near(r.top - top, U.topFromTop, 1.5) || !near(W - r.right, U.right, 1.5) || cs(menu).borderTopLeftRadius !== U.radius + "px") out.push("메뉴 폭 " + r.width + " · 위 " + Math.round(r.top - top) + " · 오른 " + Math.round(W - r.right) + " ≠ 170 · 34 · 27");
    if (rows.length !== U.rows) out.push("메뉴 줄이 " + rows.length + "개(실측 둘 — 지우기 없음)");
    for (const row of rows) if (!near(box(row).height, U.row) || cs(row).fontSize !== U.textSize + "px" || cs(row).color !== rgb(U.textColor)) { out.push("메뉴 줄이 36 · 16 · #4C4C4C 가 아니에요"); break; }
    return out;
  }
  return out;
})(${JSON.stringify(M)}, ${JSON.stringify(kind)})`;

export async function profileTabsRule({ page, BASE, width, check, violations, sleep, shots = null }) {
  const at = `${width}px · 프로필 3칸`;
  const measure = async (kind, name) => { for (const line of await page.evaluate(MEASURE(kind)).catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`])) violations.push(`${at} · ${name} · 실측: ${line}`); };
  const shot = async (name) => { if (!shots) return; await page.evaluate(`document.querySelector("nextjs-portal")?.remove()`).catch(() => {}); await page.screenshot({ path: `${shots}/${name}-${width}.png` }); };
  // 누르고 동작 길(/api/talk/actions)의 답까지 기다린다 — 답 전에 화면을 옮기면 확정 · 스위치가 늦게 들어가 다음 검사가 옛 목록을 본다
  const act = async (click) => {
    const done = page.waitForResponse((res) => res.url().includes("/api/talk/actions") && res.request().method() === "POST", { timeout: 60000 }).catch(() => null);
    await page.evaluate(click); const res = await done; await sleep(300); return res?.status() ?? 0;
  };
  const confirmCard = async () => {
    await page.waitForSelector("[data-talk-card=schedule] [data-agent-choice-option=confirm]", { timeout: 90000 }).catch(() => {});
    return act(`[...document.querySelectorAll("[data-talk-card=schedule] [data-agent-choice-option=confirm]")].at(-1)?.click()`);
  };
  const say = async (text) => {
    const input = await page.$("[data-talk-composer] textarea"); if (!input) return;
    await input.click(); await input.type(text, { delay: 2 });
    await page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
  };
  let chatUsers = 0;
  // 칸 고르기 — 화면이 살아난 뒤(하이드레이션)에야 눌린다 · 고른 칸이 바뀔 때까지 다시 누른다
  const pickTab = async (tab) => {
    for (let i = 0; i < 40; i += 1) {
      await page.evaluate(`document.querySelector("[data-talk-profile-tab=${tab}]")?.click()`); await sleep(300);
      if (await page.evaluate(`document.querySelector("[data-talk-profile-tab=${tab}]")?.getAttribute("aria-selected") === "true"`).catch(() => false)) return;
    }
  };
  const openProfile = async (tab) => {
    await page.goto(`${BASE}/plan/talk`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-talk-profile-link]", { timeout: 20000 }).catch(() => {}); await sleep(600);
    chatUsers = await page.evaluate(`document.querySelectorAll("[data-talk-message=user]").length`).catch(() => 0);
    await page.evaluate(`document.querySelector("[data-talk-profile-link]")?.click()`);
    await page.waitForSelector("[data-talk-profile='']", { timeout: 30000 }).catch(() => {});
    if (tab) await pickTab(tab);
  };
  await openProfile(null);
  if (!(await page.$("[data-talk-profile]"))) { violations.push(`${at} · 검사 못 함: 머리줄 가운데를 눌러도 프로필이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  await measure("done", "한 일"); await check(page, "프로필 · 한 일", width); await shot("12-2-a-한일");
  // 머리 — 공유 원 44(오른 16) · 로고 ✎ 32
  const head = await page.evaluate(`(() => { const s = document.querySelector("[data-talk-profile-share]"), p = document.querySelector("[data-talk-profile-edit]"), a = document.querySelector("[data-talk-profile-avatar]"); if (!s || !p || !a) return null; const sb = s.getBoundingClientRect(), pb = p.getBoundingClientRect(), ab = a.getBoundingClientRect(); return { share: [sb.width, innerWidth - sb.right], pen: [pb.width, pb.right - ab.right, pb.bottom - ab.bottom], edit: p.getAttribute("href") }; })()`);
  if (!head || Math.abs(head.share[0] - M.header.shareCircle) > 1 || Math.abs(head.share[1] - M.header.shareRight) > 1 || Math.abs(head.pen[0] - M.header.pen) > 1 || head.edit !== "/plan/my") violations.push(`${at} · 머리 공유 원 · 로고 ✎ 가 실측 자리(44 · 오른 16 · 32)가 아니에요(${JSON.stringify(head)})`);
  await pickTab("scheduled");
  if (!(await page.$("[data-profile-schedule], [data-talk-profile-panel=scheduled] [role=status]"))) {
    // 예약 스위치가 켜졌는데 예약이 없다 — 대화로 하나 만든다(가짜 AI 가 초안 → 확인 카드 [예약하기])
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
    await say("매일 오전 7시에 오늘 할 일 정리해 줘");
    if (await confirmCard() !== 200) violations.push(`${at} · 대화의 예약 확인 카드 [예약하기]가 확정되지 않았어요`);
    await openProfile("scheduled");
  }
  if (await page.$("[data-talk-profile-panel=scheduled] [role=status]") && !(await page.$("[data-profile-schedules]"))) { await check(page, "프로필 · 예약(준비 중)", width); return; }
  await measure("scheduled", "예약한 작업"); await check(page, "프로필 · 예약한 작업", width); await shot("12-2-b-예약한작업");
  // 스위치 — 끄면 꺼짐 색 · 새로 열어도 꺼짐 · 다시 켠다
  const state = () => page.evaluate(`document.querySelector("[data-profile-schedule-switch]")?.getAttribute("aria-checked")`);
  const before = await state();
  const toggled = await act(`document.querySelector("[data-profile-schedule-switch]")?.click()`);
  if (toggled !== 200 || await state() === before) violations.push(`${at} · 예약 스위치를 눌러도 바뀌지 않았어요(${toggled})`);
  await openProfile("scheduled");
  if (await state() === before) violations.push(`${at} · 바꾼 예약 스위치가 새로 연 뒤에 남지 않았어요`);
  await measure("scheduled", "예약한 작업(꺼짐)"); await shot("12-2-b-예약한작업-꺼짐");
  await act(`document.querySelector("[data-profile-schedule-switch]")?.click()`);
  const count = await page.evaluate(`document.querySelectorAll("[data-profile-schedule]").length`);
  const editName = await page.evaluate(`document.querySelector("[data-profile-schedule-name]")?.innerText.trim()`);
  // 상세 → ⋮ 메뉴 → 고치기
  await page.evaluate(`document.querySelector("[data-profile-schedule]")?.click()`);
  await page.waitForSelector("[data-profile-schedule-detail]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-profile-schedule-detail]"))) { violations.push(`${at} · 카드를 눌러도 상세가 뜨지 않았어요`); return; }
  await measure("detail", "예약 상세"); await check(page, "프로필 · 예약 상세", width); await shot("12-2-c-예약상세");
  await page.evaluate(`document.querySelector("[data-profile-schedule-more]")?.click()`); await sleep(250);
  await measure("menu", "⋮ 메뉴"); await shot("12-2-d-예약상세-메뉴");
  await page.evaluate(`document.querySelector("[data-profile-schedule-menu-item=edit]")?.click()`);
  await page.waitForFunction(`[...document.querySelectorAll("[data-talk-message=assistant]")].some(el => el.innerText.includes("하도록 되어 있어요"))`, { timeout: 60000 }).catch(() => {});
  const edit = await page.evaluate(`(() => { const el = [...document.querySelectorAll("[data-talk-message=assistant]")].reverse().find(m => m.innerText.includes("하도록 되어 있어요")); return el ? { bubbles: el.querySelectorAll("[data-talk-bubble]").length, users: document.querySelectorAll("[data-talk-message=user]").length, url: location.pathname + location.search } : null; })()`);
  if (!edit) { violations.push(`${at} · 고치기를 눌러도 대화에 AI 의 먼저 말이 없어요(${page.url().replace(BASE, "")})`); return; }
  if (edit.bubbles !== M.edit.bubbles) violations.push(`${at} · 고치기 먼저 말이 말풍선 ${edit.bubbles}개(실측 둘)`);
  if (edit.users !== chatUsers) violations.push(`${at} · 고치기에 손님 말풍선이 생겼어요(실측: 없음)`);
  if (/schedule-edit/.test(edit.url)) violations.push(`${at} · 고치기 열쇠가 주소에 남았어요(${edit.url})`);
  await check(page, "자율 채팅(고치기 먼저 말)", width); await shot("12-2-f-고치기-먼저말");
  await say("매일 오전 8시에 해 줘");
  await shot("12-2-f-고치기-확인카드");
  if (await confirmCard() !== 200) violations.push(`${at} · 고친 예약의 [예약하기]가 확정되지 않았어요`);
  await openProfile("scheduled");
  // 바꿔 넣기 — 수는 그대로 · 같은 이름 하나 · 그 줄이 새 시각
  const after = await page.evaluate(`[...document.querySelectorAll("[data-profile-schedule]")].map(el => [el.querySelector("[data-profile-schedule-name]").innerText.trim(), el.querySelector("[data-profile-schedule-line]").innerText.trim()])`);
  const same = after.filter(([name]) => name === editName);
  if (after.length !== count || same.length !== 1 || !/^매일 오전 8:00/.test(same[0]?.[1] ?? "")) violations.push(`${at} · 고친 뒤 '${editName}' 이 하나 · '매일 오전 8:00' 이 아니에요(${count}개 → ${after.map((row) => row.join(" ")).join(" / ")})`);
  await shot("12-2-b-고친뒤");
}

// 혼자 돌리기 — 운영자(syn-1)로 375 · 412 를 본다. 캡처 폴더를 주면 장면마다 저장
if (import.meta.url === `file://${process.argv[1]}`) {
  const BASE = (process.argv[2] ?? "http://127.0.0.1:60207").replace(/\/$/, ""), shots = process.argv[3] ?? null;
  const puppeteer = (await import("puppeteer-core")).default;
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
  const violations = [], sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const check = async (page, name, width) => { const wide = await page.evaluate(`document.documentElement.scrollWidth - innerWidth`); if (wide > 0) violations.push(`${width}px · ${name} · 가로 넘침 ${wide}`); };
  try {
    for (const width of [375, 412]) {
      const context = await browser.createBrowserContext(), page = await context.newPage();
      await page.setViewport({ width, height: width === 412 ? 915 : 812, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`).catch(() => {});
      await profileTabsRule({ page, BASE, width, check, violations, sleep, shots });
      await context.close();
    }
  } finally { await browser.close(); }
  if (violations.length) { console.error(`프로필 3칸 위반 ${violations.length}개:\n  ${violations.join("\n  ")}`); process.exit(1); }
  console.log("ui-rules-profile: 프로필 3칸 실측 · 넘침 위반 없음");
}
