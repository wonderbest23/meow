/*
 * 진행은 대화 안 '생각하는 중' 덩어리에만 — 2026-12-06 사장님 결정: "[참고 앱]은 상단에 진행중이 뜨잖아. 우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼".
 * 가짜 AI 미리보기(실제 AI 0)로 진짜 대화 화면을 눌러 본다 —
 *   ① 보내는 순간부터 끝까지 머리줄에 진행 글이 한 번도 없다 · 도는 덩어리가 생기고 첫 줄은 '부탁 읽는 중' · 그때 덩어리는 대화 맨 아래
 *   ② 끝나면 접힌다(기본) — 머리 글 'N초 동안 생각함' · 단계 목록 안 보임 · 덩어리는 답 말풍선 앞
 *   ③ 누르면 펼쳐지고 다시 누르면 접힌다 · 단계 줄에 주소 · 쿼리 값(?, =) · 메일 · 긴 토큰이 없다
 *   ④ 다시 열어도(새로 고침) 같은 머리 글의 덩어리가 접힌 채 남아 있다
 *   ⑤ 대화 카드 확인 화면(?thinking=1 — lib/talk/thinking-samples.json)의 다섯 상태: 끝 · 멈춤 · 끝내지 못함은 접힘 + 요약 머리 글,
 *      확인 기다림은 펼침 + 마지막 줄 '확인을 기다리는 중'이 멈춰 있고(반짝 없음) 승인 카드가 덩어리 아래, 도는 중은 펼침 + 마지막 줄 반짝
 * 휴대폰 폭에서만(PC 전용 배치 없음). 단위 쪽: scripts/talk-thinking.test.ts · 판단 한 곳: lib/talk/thinking.ts
 */
import { readFileSync } from "node:fs";

const SAMPLES = JSON.parse(readFileSync(new URL("../../lib/talk/thinking-samples.json", import.meta.url), "utf8"));
const DONE_HEAD = /^(?:\d+분 )?\d+초 동안 생각함$/;
/** 단계 줄에 있으면 안 되는 것 — 주소 · 쿼리 값 · 메일 · 긴 토큰 */
const LEAK = /https?:|\?|=|@|[A-Za-z0-9_-]{16,}/;

export default async function thinkingInChat({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 생각하는 중 덩어리 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const last = () => page.evaluate(() => {
    const blocks = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking]")], block = blocks.at(-1);
    if (!block) return null;
    const head = block.querySelector("[data-thinking-head]"), answer = [...document.querySelectorAll("[data-talk-message=assistant]")].filter((el) => el.innerText.trim()).at(-1);
    return {
      state: block.getAttribute("data-state"), expanded: head?.getAttribute("aria-expanded") ?? null, head: (head?.innerText ?? "").trim(),
      lines: [...block.querySelectorAll("[data-thinking-line]")].map((li) => (li.textContent ?? "").trim()),
      beforeAnswer: Boolean(answer && block.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  });
  const click = () => page.evaluate(() => { const head = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking] [data-thinking-head]")].at(-1); head?.click(); return Boolean(head); });

  // 대화 화면에 들어가기 전에 AI 동의 — 동의 기록이 없으면 대화 화면 대신 동의 단계로 간다(scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 });
  const agree = () => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
  const agreed = (await agree()) || (await sleep(1000), await agree());
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea")).catch(() => null);
  // 들어올 때 뜬 동의 카드(기록 전에 떴으면)는 [동의]로 닫는다 — 이 규칙은 동의 카드를 보지 않는다(ui-rules.mjs consentCard 가 본다)
  await sleep(800);
  await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
  await until("동의 카드가 닫힌다", async () => !(await page.$("dialog[data-ai-consent][open]")), 10000).catch(() => {});

  // ① 보내기 전에 지켜보기를 건다 — 머리줄 진행 글 · 도는 덩어리 · 첫 줄 · 그때 맨 아래인지
  await page.evaluate(() => {
    const seen = { head: 0, live: 0, first: "", bottom: true };
    window.__thinking = seen;
    const note = () => {
      if (document.querySelector("[data-talk-head] [data-talk-activity]")) seen.head += 1;
      const live = [...document.querySelectorAll("[data-talk-thread] [data-talk-thinking][data-state=live]")].at(-1);
      if (!live) return;
      seen.live += 1;
      const first = (live.querySelector("[data-thinking-line]")?.textContent ?? "").trim();
      if (!seen.first && first) seen.first = first;
      const lines = live.closest("[data-talk-thread]")?.querySelector("[aria-live]");
      const after = lines ? [...lines.querySelectorAll("[data-talk-message], [data-talk-card], [data-talk-thinking]")].filter((el) => live.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !live.contains(el) && (el.innerText ?? "").trim()) : [];
      if (after.some((el) => el.matches("[data-talk-message=user]"))) seen.bottom = false;
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const box = await page.$("[data-talk-composer] textarea");
  if (!box) { fail("검사 못 함: 입력칸이 없어요"); return; }
  await box.click(); await box.type("동네에서 작은 책방을 해 보려고 해요", { delay: 1 });
  await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  await until("답이 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && (await page.evaluate(() => [...document.querySelectorAll("[data-talk-message=assistant]")].some((el) => el.innerText.trim()))), 60000).catch(() => {});
  await sleep(1200);
  const watched = await page.evaluate(() => window.__thinking);
  if (watched.head) fail(`일이 도는 동안 머리줄에 진행 글이 떴어요(${watched.head}번)`);
  if (!watched.live) fail("보낸 뒤 도는 덩어리가 대화에 생기지 않았어요");
  else if (watched.first !== "부탁 읽는 중") fail(`도는 덩어리 첫 줄이 '부탁 읽는 중'이 아니에요(${watched.first || "없음"})`);
  if (!watched.bottom) fail("도는 덩어리가 대화 맨 아래가 아니었어요(손님 말이 덩어리 뒤에)");

  // ② 끝나면 접힘
  const ended = await last();
  if (!ended) { fail("끝난 뒤 덩어리가 남지 않았어요"); return; }
  if (ended.state !== "done" || ended.expanded !== "false" || !DONE_HEAD.test(ended.head) || ended.lines.length) fail(`끝나면 'N초 동안 생각함'으로 접혀야 해요(${JSON.stringify({ state: ended.state, expanded: ended.expanded, head: ended.head, lines: ended.lines.length })})`);
  if (!ended.beforeAnswer) fail("덩어리가 답 말풍선 앞에 있지 않아요");

  // ③ 누르면 펼침 · 다시 누르면 접힘 · 줄에 새는 값 없음
  await click(); await sleep(300);
  const open = await last();
  if (open?.expanded !== "true" || !open.lines.length) fail(`누르면 단계 목록이 펼쳐져야 해요(${JSON.stringify(open)})`);
  if (open?.lines[0] !== "부탁 읽는 중") fail(`펼친 목록 첫 줄이 '부탁 읽는 중'이 아니에요(${open?.lines[0] ?? "없음"})`);
  const leaked = (open?.lines ?? []).filter((line) => LEAK.test(line));
  if (leaked.length) fail(`단계 줄에 주소 · 쿼리 값 · 토큰 모양이 있어요(${leaked.join(" · ")})`);
  await click(); await sleep(300);
  const closed = await last();
  if (closed?.expanded !== "false" || closed.lines.length) fail("다시 누르면 접혀야 해요");

  // ④ 다시 열기(새로 고침 — 새 대화 표시만 뺀 같은 주소) — 같은 덩어리가 접힌 채 남는다
  const againUrl = await page.evaluate(() => { const url = new URL(location.href); url.searchParams.delete("new"); return url.pathname + url.search; });
  await page.goto(`${BASE}${againUrl}`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
  await until("다시 연 덩어리", () => page.$("[data-talk-thread] [data-talk-thinking]"), 20000).catch(() => null);
  await sleep(800);
  const again = await last();
  if (!again) fail("새로 고침하면 덩어리가 사라져요(다시 열어도 남아야 해요)");
  else if (again.head !== ended.head || again.expanded !== "false" || again.state !== "done") fail(`새로 고침 뒤 덩어리가 달라요(${ended.head} → ${again.head} · ${again.state} · 펼침 ${again.expanded})`);

  // ⑤ 다섯 상태(대화 카드 확인 화면)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?thinking=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await until("덩어리 장면", () => page.$("[data-thinking-fixture] [data-talk-thinking]"), 20000).catch(() => null);
  const heads = { done: DONE_HEAD, stopped: /^멈춤 · (?:\d+분 )?\d+초$/, failed: /^끝내지 못함 · (?:\d+분 )?\d+초$/, waiting: /^생각하는 중$/, live: /^생각하는 중$/ };
  for (const scene of SAMPLES.scenes) {
    const got = await page.evaluate((fixture) => {
      const turn = document.querySelector(`[data-thinking-fixture="${fixture}"]`), block = turn?.querySelector("[data-talk-thinking]");
      if (!block) return null;
      const head = block.querySelector("[data-thinking-head]"), current = block.querySelector("[data-thinking-line][data-current]");
      const card = turn.querySelector("[data-agent-approval]");
      return {
        state: block.getAttribute("data-state"), head: (head?.innerText ?? "").trim(), expanded: head?.getAttribute("aria-expanded"),
        lines: [...block.querySelectorAll("[data-thinking-line]")].map((li) => (li.textContent ?? "").trim()),
        current: current ? (current.textContent ?? "").trim() : null, moving: current ? getComputedStyle(current).animationName !== "none" : false,
        cardAfter: card ? Boolean(block.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) : null,
      };
    }, scene.fixture);
    const at = `다섯 상태(${scene.fixture})`;
    if (!got) { fail(`${at} · 덩어리가 없어요`); continue; }
    if (got.state !== scene.state) fail(`${at} · 상태가 ${got.state}`);
    if (!heads[scene.fixture].test(got.head)) fail(`${at} · 머리 글이 '${got.head}'`);
    const ended = ["done", "stopped", "failed"].includes(scene.state);
    if (ended && (got.expanded !== "false" || got.lines.length)) fail(`${at} · 끝난 덩어리는 접혀 있어야 해요`);
    if (!ended && (got.expanded !== "true" || got.lines.length !== scene.lines.length)) fail(`${at} · 도는 덩어리는 펼쳐져 단계가 다 보여야 해요(${got.lines.length}/${scene.lines.length})`);
    if (scene.state === "waiting" && (got.current !== "확인을 기다리는 중" || got.moving)) fail(`${at} · 마지막 줄 '확인을 기다리는 중'이 멈춰 있어야 해요(${got.current} · 움직임 ${got.moving})`);
    if (scene.state === "waiting" && got.cardAfter !== true) fail(`${at} · 승인 카드가 덩어리 아래에 오지 않아요`);
    if (scene.state === "live" && (got.current !== scene.lines.at(-1) || !got.moving)) fail(`${at} · 지금 도는 줄(마지막 줄)이 반짝여야 해요(${got.current} · 움직임 ${got.moving})`);
  }
}
