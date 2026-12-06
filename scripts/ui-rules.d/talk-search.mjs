/*
 * 대화 찾기를 실제로 눌러 본다(2026-12-06 참고 앱 실측 화면 002 ~ 005 · 단위 규칙 scripts/talk-search.test.ts).
 *   ☰ 서랍 이름 옆 돋보기 → 찾기 화면(머리줄 · 아래 탭 줄 없음, 쓰기 전 모양) → 쓰면 찾는 중 → 결과 줄(그 대화 · 맞은 글자 · 날짜) / 없으면 없음 모양
 *   → 결과를 누르면 그 대화의 그 말이 화면 안에 보이고 잠깐 강조 → 위로 올라와 있으니 '최신으로' 단추 → 누르면 맨 아래 · 단추 사라짐.
 * 장면: 합성 미리보기(가짜 AI) 운영자 계정 — 서버 대화 기록에 찾을 말과 그 뒤 긴 대화를 올려 둔다(끝나면 지운다).
 */
import { mv } from "../../lib/measured/index.mjs";

/** 대화 화면에 처음 들어오면 뜨는 AI 동의 카드 — 동의하고 닫는다(이 규칙이 보는 것이 아니다) */
const agree = (page) => page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
const VIEW = () => document.querySelector("[data-talk-search-view]")?.getAttribute("data-talk-search-view") ?? (document.querySelector("[data-talk-search-state]")?.getAttribute("data-talk-search-state") ?? null);

export default async function talkSearch({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function") return;
  const bad = (text) => violations.push(`${width}px · 대화 찾기 · ${text}`);
  const word = `몽글${width}빵집`, user = `find${width}u`, answer = `${user}-a`;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-frame]", { timeout: 30000 }).catch(() => {});
  await sleep(800);
  await agree(page);
  // 찾을 말 · 그 뒤 긴 대화(찾은 말이 화면 위쪽 멀리 있게)를 서버 기록(사업 전 대화)에 올린다
  const seeded = await page.evaluate(async (word, user, answer) => {
    const start = Date.now() - 3_600_000, messages = [
      { id: user, role: "user", text: `${word} 이름 정해 줘`, at: start },
      { id: answer, role: "assistant", text: `**${word}** 좋은 이름이에요`, at: start + 1000 },
    ];
    for (let i = 0; i < 24; i++) messages.push({ id: `fill${i}x${user}`, role: "user", text: `다른 이야기 ${i}`, at: start + 2000 + i * 2000 }, { id: `fill${i}x${user}-a`, role: "assistant", text: `다른 답 ${i}\n둘째 줄\n셋째 줄`, at: start + 3000 + i * 2000 });
    const res = await fetch("/api/talk/history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId: null, messages }) });
    return res.ok ? (await res.json()).enabled === true : false;
  }, word, user, answer).catch(() => false);
  if (!seeded) { bad("검사 못 함: 서버 대화 기록이 꺼져 있어요(미리보기 TALK_HISTORY_ENABLED)"); return; }

  // ☰ → 돋보기 → 찾기 화면
  await page.evaluate(() => document.querySelector("[data-talk-menu-button]")?.click());
  const open = await page.waitForSelector("[data-talk-drawer] [data-talk-search-open]", { timeout: 8000 }).catch(() => null);
  if (!open) { bad("서랍 이름 옆에 돋보기가 없어요"); return; }
  const lens = await page.evaluate(() => { const a = document.querySelector("[data-talk-search-open]"), d = document.querySelector("[data-talk-drawer]"), t = d?.querySelector("strong"); const r = a.getBoundingClientRect(), dr = d.getBoundingClientRect(), tr = t?.getBoundingClientRect(); return { w: r.width, right: dr.right - r.right, mid: tr ? Math.abs((r.top + r.height / 2) - (tr.top + tr.height / 2)) : 99 }; });
  if (Math.abs(lens.w - mv("talk-search/drawer.button")) > 1 || Math.abs(lens.right - mv("talk-search/drawer.right")) > 1 || lens.mid > 2) bad(`서랍 돋보기 ${Math.round(lens.w)} · 오른끝 ${Math.round(lens.right)} · 이름 줄 가운데와 ${Math.round(lens.mid)} 어긋남`);
  await page.evaluate(() => document.querySelector("[data-talk-search-open]")?.click());
  if (!await page.waitForSelector("[data-talk-search] [data-talk-search-state='idle']", { timeout: 20000 }).catch(() => null)) { bad("돋보기를 눌러도 찾기 화면(쓰기 전 모양)이 열리지 않아요"); return; }
  await sleep(300);
  await agree(page);
  await page.focus("[data-talk-search-input]").catch(() => {});
  const idle = await page.evaluate(() => {
    const field = document.querySelector("[data-talk-search-input]")?.closest("label")?.getBoundingClientRect(), state = document.querySelector("[data-talk-search-state]")?.getBoundingClientRect();
    return { tabs: !!document.querySelector("[data-talk-tabs]"), head: !!document.querySelector("[data-talk-head]"), focused: document.activeElement?.hasAttribute("data-talk-search-input"), fieldBottom: field ? innerHeight - field.bottom : -1, fieldLeft: field?.left ?? -1, fieldH: field?.height ?? 0, stateMid: state ? Math.abs(state.left + state.width / 2 - innerWidth / 2) : 99 };
  });
  if (idle.tabs || idle.head) bad("찾기 화면에 아래 탭 줄 · 머리줄이 있어요(실측: 없음)");
  if (!idle.focused) bad("찾기 화면을 열었는데 찾기 칸에 바로 쓸 수 없어요");
  if (Math.abs(idle.fieldH - mv("talk-search/field.height")) > 1 || Math.abs(idle.fieldLeft - mv("talk-search/field.left")) > 1 || idle.fieldBottom < mv("talk-search/field.bottom") - 1) bad(`찾기 칸 높이 ${idle.fieldH} · 왼 ${idle.fieldLeft} · 아래 ${idle.fieldBottom}`);
  if (idle.stateMid > 2) bad("쓰기 전 안내가 가운데가 아니에요");
  await check(page, "대화 찾기(쓰기 전)", width);

  // 쓰면 찾는 중 → 결과(모양이 바뀌는 차례를 지켜본다)
  await page.evaluate(`window.__views = []; new MutationObserver(() => { const v = (${VIEW.toString()})(); if (v && window.__views.at(-1) !== v) window.__views.push(v); }).observe(document.body, { subtree: true, attributes: true, childList: true });`);
  await page.type("[data-talk-search-input]", word);
  const rows = await page.waitForSelector("[data-talk-search-hit]", { timeout: 15000 }).catch(() => null);
  const seen = await page.evaluate(() => window.__views);
  if (!rows) { bad(`'${word}'를 써도 결과 줄이 없어요(모양 차례 ${seen.join(" → ")})`); return; }
  if (seen.indexOf("loading") < 0 || seen.indexOf("loading") > seen.indexOf("list")) bad(`결과 전에 '찾는 중' 모양이 없어요(차례 ${seen.join(" → ")})`);
  await sleep(300);
  const list = await page.evaluate((word) => [...document.querySelectorAll("[data-talk-search-hit]")].map((a) => { const r = a.getBoundingClientRect(), mark = a.querySelector("mark"); return { id: a.getAttribute("data-talk-search-hit"), href: a.getAttribute("href"), mark: mark?.textContent, color: mark ? getComputedStyle(mark).color : "", h: r.height, date: a.querySelector("time")?.textContent ?? "", place: a.querySelector("time")?.previousElementSibling?.textContent ?? "", word }; }), word);
  if (list.map((row) => row.id).sort().join(" ") !== [user, answer].sort().join(" ")) bad(`결과 줄이 찾는 말이 든 두 말(손님 · AI)이 아니에요: ${list.map((row) => row.id).join(", ")}`);
  for (const row of list) {
    if (row.mark !== word) bad(`맞은 글자 강조가 '${row.mark}' — '${word}' 이어야 해요`);
    if (!/^\/plan\/talk\?thread=new&msg=/.test(row.href ?? "")) bad(`결과 줄 주소가 그 대화 · 그 말이 아니에요(${row.href})`);
    if (Math.abs(row.h - mv("talk-search/row.height")) > 1) bad(`결과 줄 높이 ${row.h}`);
    if (!/^\d{1,2}월 \d{1,2}일$/.test(row.date) || !row.place) bad(`결과 줄 아랫줄(대화 이름 · 날짜)이 비었어요(${row.place} · ${row.date})`);
  }
  await check(page, "대화 찾기(결과)", width);

  // 없는 말 → 없음 모양 · 지우기 → 쓰기 전 모양
  await page.evaluate(() => document.querySelector("[data-talk-search-clear]")?.click());
  if (!await page.waitForSelector("[data-talk-search-state='idle']", { timeout: 5000 }).catch(() => null)) bad("지우기를 눌러도 쓰기 전 모양으로 돌아가지 않아요");
  await page.type("[data-talk-search-input]", "없는말zq");
  if (!await page.waitForSelector("[data-talk-search-state='empty']", { timeout: 15000 }).catch(() => null)) bad("없는 말을 써도 '없음' 모양이 나오지 않아요");
  else await check(page, "대화 찾기(없음)", width);

  // 결과 누르기 → 그 대화의 그 말 · 잠깐 강조 · 최신으로 단추
  await page.evaluate(() => document.querySelector("[data-talk-search-clear]")?.click());
  await page.type("[data-talk-search-input]", word);
  await page.waitForSelector(`[data-talk-search-hit='${user}']`, { timeout: 15000 }).catch(() => null);
  await page.evaluate((user) => document.querySelector(`[data-talk-search-hit='${user}']`)?.click(), user);
  const lit = await page.waitForSelector(`[data-talk-id='${user}'][data-talk-jumped]`, { timeout: 20000 }).catch(() => null);
  if (!lit) { bad("결과를 눌러도 대화 화면에서 그 말이 강조되지 않아요"); return; }
  const jumped = await page.evaluate((user) => {
    const node = document.querySelector(`[data-talk-id='${user}'] [data-talk-bubble]`)?.getBoundingClientRect(), latest = document.querySelector("[data-talk-latest]");
    return { url: location.pathname + location.search, inView: node ? node.top >= 0 && node.bottom <= innerHeight : false, latest: !!latest && getComputedStyle(latest).visibility !== "hidden" };
  }, user);
  if (jumped.url !== "/plan/talk") bad(`그 말로 간 뒤 주소에 찾기 표시가 남았어요(${jumped.url}) — 새로 고침하면 다시 내려가요`);
  if (!jumped.inView) bad("누른 말이 화면 안에 보이지 않아요");
  if (!jumped.latest) bad("옛 말로 내려왔는데 '최신으로' 단추가 없어요");
  await check(page, "대화 찾기 → 그 말", width);
  await sleep(mv("talk-search/jump.highlight") + 400);
  if (await page.evaluate(() => !!document.querySelector("[data-talk-jumped]"))) bad("강조가 사라지지 않아요");
  await page.evaluate(() => document.querySelector("[data-talk-latest]")?.click());
  await sleep(1500);
  const bottom = await page.evaluate(() => { const t = document.querySelector("[data-talk-thread]"); return { gap: t ? t.scrollHeight - t.scrollTop - t.clientHeight : 999, latest: !!document.querySelector("[data-talk-latest]") }; });
  if (bottom.gap > 96 || bottom.latest) bad(`'최신으로'를 눌러도 맨 아래로 가지 않아요(남은 ${Math.round(bottom.gap)} · 단추 ${bottom.latest ? "남음" : "없음"})`);

  // 치우기 — 같은 계정의 다음 화면 규칙이 이 말들을 보지 않게(사업 전 대화 서버 기록 · 기기 기록)
  await page.evaluate(async () => { await fetch("/api/talk/history", { method: "DELETE" }).catch(() => null); for (const key of Object.keys(localStorage)) if (key.startsWith("oneulstart.talk.") && key !== "oneulstart.talk.last") localStorage.removeItem(key); }).catch(() => {});
}
