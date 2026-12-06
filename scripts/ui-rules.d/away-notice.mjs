/*
 * 다른 화면에 있을 때 온 결과 알림을 실제로 본다(2026-12-06 참고 앱 실측 화면 065 · 단위 규칙 scripts/talk-away-notice.test.ts).
 *   둘러보기 탭에 있는데 예약한 일 결과(서버가 적는 sch-… 말)가 오면 → 머리줄 자리에 알림(보낸 이 이름 / 결과 첫 줄) → 약 4초 뒤 사라짐 · 대화 탭 숫자는 남음
 *   → 둘이 한꺼번에 오면 차례로 → 알림을 누르면 그 대화(그 말) · 숫자 비움 → 대화 화면에 있는 동안 온 결과는 알림으로 뜨지 않음.
 * 장면: 합성 미리보기(가짜 AI) 운영자 계정 — 예약한 일 결과를 서버 대화 기록에 직접 올려 '도착'시킨다(끝나면 지운다).
 * 화면이 묻는 간격(AWAY_NOTICE.pollMs)만큼 기다리므로 휴대폰 폭은 전부, 넓은 폭(휴대폰 틀 안)은 뜨는 모양까지만 본다.
 */
import { mv } from "../../lib/measured/index.mjs";

const POLL_WAIT = 16000;

export default async function awayNotice({ page, BASE, width, mobile, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function") return;
  const bad = (text) => violations.push(`${width}px · 다른 화면 결과 알림 · ${text}`);
  const tag = `ui${width}${Date.now().toString(36)}`;
  /** 예약한 일 결과 도착 — 서버 대화 기록(사업 전 대화)에 오늘창업 말 sch-… 를 올린다 */
  const arrive = (items) => page.evaluate(async (items) => {
    const at = Date.now();
    const res = await fetch("/api/talk/history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId: null, messages: items.map(([id, text], i) => ({ id, role: "assistant", text, at: at + i })) }) });
    return res.ok ? (await res.json()).enabled === true : false;
  }, items).catch(() => false);
  const shown = () => page.evaluate(() => { const n = document.querySelector("[data-talk-away-notice]"); return n ? { key: n.getAttribute("data-talk-away-notice"), text: n.textContent ?? "", href: n.getAttribute("href") } : null; }).catch(() => null);
  const waitShown = async (key, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const now = await shown(); if (now && (!key || now.key === key)) return now; await sleep(150); } return null; };
  const waitGone = async (key, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const now = await shown(); if (!now || now.key !== key) return true; await sleep(100); } return false; };
  const badge = () => page.evaluate(() => document.querySelector("[data-talk-tabs] a[href='/plan/talk'] [data-talk-badge]")?.getAttribute("data-talk-badge") ?? null).catch(() => null);

  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-frame]", { timeout: 30000 }).catch(() => {});
  // 화면이 처음 물어 '어디부터' 시각을 받을 때까지(그 뒤에 온 것만 알림)
  for (let i = 0; i < 40 && !(await page.evaluate(() => !!sessionStorage.getItem("oneulstart.away.after")).catch(() => false)); i++) await sleep(250);
  await sleep(300);
  const first = `sch-${tag}a`;
  if (!await arrive([[first, "**물 마시기** 알림을 보냈어요\n- 다음은 오후 3시"]])) { bad("검사 못 함: 서버 대화 기록이 꺼져 있어요(미리보기 TALK_HISTORY_ENABLED)"); return; }
  const note = await waitShown(`msg:${first}`, POLL_WAIT);
  if (!note) { bad("다른 탭에 있는데 결과가 와도 알림이 뜨지 않아요"); return; }
  const appeared = Date.now();
  // 다 내려온 뒤에 잰다 — 나타나는 움직임(위에서 8 내려오기 0.2초, frame.module.css talk-away) 도중에는 위끝이 덜 내려와 있다
  await page.evaluate(() => Promise.all((document.querySelector("[data-talk-away-notice]")?.getAnimations({ subtree: true }) ?? []).map((a) => a.finished.catch(() => null)))).catch(() => {});
  const look = await page.evaluate(() => {
    const n = document.querySelector("[data-talk-away-notice]"), r = n.getBoundingClientRect(), head = document.querySelector("[data-talk-menu-button]")?.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { left: r.left, right: innerWidth - r.right, h: r.height, top: r.top, headTop: head?.top ?? -1, covers: !!top && n.contains(top), name: n.querySelector("b")?.textContent ?? "", line: n.querySelector("b + span")?.textContent ?? "" };
  });
  if (Math.abs(look.left - mv("talk-notice/banner.side")) > 1 || Math.abs(look.right - mv("talk-notice/banner.side")) > 1 || Math.abs(look.h - mv("talk-notice/banner.height")) > 1) bad(`알림 자리 왼 ${look.left} · 오른 ${look.right} · 높이 ${look.h}`);
  if (Math.abs(look.top - look.headTop) > 1) bad(`알림 위끝 ${look.top} ≠ 머리줄 원 위끝 ${look.headTop}`);
  if (!look.covers) bad("알림 위를 다른 것이 덮어요(머리줄 · 흐림)");
  if (!look.name || look.line !== "물 마시기 알림을 보냈어요") bad(`알림 글이 '보낸 이 / 결과 첫 줄'이 아니에요(${look.name} / ${look.line})`);
  if (!/^\/plan\/talk\?thread=new&msg=/.test(note.href ?? "")) bad(`알림 주소가 그 대화 · 그 말이 아니에요(${note.href})`);
  await check(page, "다른 화면 결과 알림", width);
  if (!mobile) { await cleanup(page); return; }

  // 약 4초 뒤 사라짐 · 숫자는 남음
  const gone = await waitGone(`msg:${first}`, mv("talk-notice/show") + 3000);
  const lasted = Date.now() - appeared;
  if (!gone) bad("알림이 사라지지 않아요");
  else if (lasted < mv("talk-notice/show") - 1000 || lasted > mv("talk-notice/show") + 2500) bad(`알림이 ${lasted}ms 떠 있었어요(약 ${mv("talk-notice/show")}ms)`);
  if (await badge() !== "1") bad(`알림이 사라진 뒤 대화 탭 숫자가 '1'이 아니에요(${await badge()})`);

  // 둘이 한꺼번에 → 차례로
  const [b, c] = [`sch-${tag}b`, `sch-${tag}c`];
  await arrive([[b, "둘째 결과예요"], [c, "셋째 결과예요"]]);
  const one = await waitShown(null, POLL_WAIT);
  if (one?.key !== `msg:${b}`) bad(`겹친 결과 중 먼저 온 것이 먼저 뜨지 않아요(${one?.key})`);
  else {
    await waitGone(`msg:${b}`, mv("talk-notice/show") + 3000);
    const two = await waitShown(null, 2000);
    if (two?.key !== `msg:${c}`) bad(`앞 알림이 사라진 뒤 다음 알림이 뜨지 않아요(${two?.key})`);
  }
  if (await badge() !== "3") bad(`대화 탭 숫자가 받은 결과 수(3)가 아니에요(${await badge()})`);

  // 누르면 그 대화 · 그 말 · 숫자 비움
  const d = `sch-${tag}d`;
  await waitGone(`msg:${c}`, mv("talk-notice/show") + 3000);
  await arrive([[d, "누를 결과예요"]]);
  if (!await waitShown(`msg:${d}`, POLL_WAIT)) bad("누를 알림이 뜨지 않아요");
  else {
    await page.evaluate(() => document.querySelector("[data-talk-away-notice]")?.click());
    await sleep(800);
    await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
    const landed = await page.waitForSelector(`[data-talk-id='${d}']`, { timeout: 20000 }).catch(() => null);
    if (!landed) bad("알림을 눌러도 그 대화의 그 말이 보이지 않아요");
    const after = await page.evaluate(() => ({ path: location.pathname, notice: !!document.querySelector("[data-talk-away-notice]"), badge: !!document.querySelector("[data-talk-badge]") }));
    if (after.path !== "/plan/talk") bad(`알림을 누르면 대화 화면이어야 해요(${after.path})`);
    if (after.notice || after.badge) bad("대화 화면에 알림 · 대화 탭 숫자가 남아 있어요");
    // 대화 화면에 있는 동안 온 결과 → 알림 없음(대화에 바로 보인다) · 떠나도 뒤늦게 뜨지 않음
    const e = `sch-${tag}e`;
    await arrive([[e, "대화 화면에서 받은 결과예요"]]);
    await sleep(POLL_WAIT);
    if (await shown()) bad("대화 화면에서 알림이 떴어요");
    await page.evaluate(() => document.querySelector("[data-talk-tabs] a[href='/plan/explore']")?.click());
    await page.waitForFunction(() => location.pathname === "/plan/explore", { timeout: 15000 }).catch(() => {});
    if (await waitShown(`msg:${e}`, POLL_WAIT)) bad("대화 화면에서 이미 본 결과가 떠난 뒤 알림으로 떴어요");
  }
  await cleanup(page);
}

/** 치우기 — 같은 계정의 다음 화면 규칙이 이 말들을 보지 않게(사업 전 대화 서버 기록 · 기기 기록 · 알림 줄) */
async function cleanup(page) {
  await page.evaluate(async () => {
    await fetch("/api/talk/history", { method: "DELETE" }).catch(() => null);
    for (const key of Object.keys(localStorage)) if (key.startsWith("oneulstart.talk.") && key !== "oneulstart.talk.last") localStorage.removeItem(key);
    for (const key of Object.keys(sessionStorage)) if (key.startsWith("oneulstart.away.")) sessionStorage.removeItem(key);
  }).catch(() => {});
}
