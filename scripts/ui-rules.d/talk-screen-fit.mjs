/*
 * 대화 화면이 손님 눈에 다 보이는가 — 가짜 AI 미리보기(실제 AI 0)로 진짜 대화 화면을 눌러 본다(2026-12-06 운영 앱 실제 AI 시험에서 찾은 문제의 일반 규칙).
 *   A) 마지막 항목의 아래 끝은 늘 입력칸 위 끝보다 위 — 키보드 없음 / 있음(화면 높이를 키보드만큼 줄여 흉내) × 내 말 · 생각 덩어리 · 답 말풍선 · 카드 ·
 *      늦게 커진 항목(그림이 늦게 뜬 카드처럼). 위로 올려 둔 채 입력칸을 누르면(키보드가 뜬다) 맨 아래로
 *   E) 머리줄 단추 띠 안에서는 대화 글이 비치지 않는다 — 글이 그 밑을 지나가게 올려 두고, 글을 숨긴 화면과 띠 부분이 같은지 픽셀로 본다
 * 휴대폰 폭에서만(PC 전용 배치 없음). 대화는 미리보기 운영자 계정(syn-1)의 새 대화(?new=1). 단위 쪽: scripts/talk-screen-fit.test.ts
 */
import { mv } from "../../lib/measured/index.mjs";

const KEYBOARD = 336; // 아이폰 한국어 자판 높이(흉내 — 참고 앱 값이 아니다)

export default async function talkScreenFit({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 대화 화면 맞춤 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(100); } };
  const idle = async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-message=user][data-queued]"));
  const answers = () => page.evaluate(() => [...document.querySelectorAll("[data-talk-message=assistant]")].filter((el) => el.innerText.trim()).length);
  const send = async (text) => {
    const box = await page.$("[data-talk-composer] textarea");
    if (!box) throw new Error("입력칸이 없어요");
    await box.click(); await box.type(text, { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  };
  const height = (page.viewport()?.height) || 812;
  /* 키보드 흉내 — 앱은 키보드가 뜨면 웹 화면 자체가 줄어든다(mobile/capacitor.config.json Keyboard.resize "native"). 닫힐 때는 입력칸에서 손이 떠난다(blur) */
  const keyboard = async (open) => {
    if (!open) await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
    await page.setViewport({ ...page.viewport(), height: open ? height - KEYBOARD : height }); await sleep(400);
  };
  /* 마지막 항목(대화 줄 묶음의 마지막 보이는 것)의 아래 끝 · 입력칸 위 끝 · 대화 칸의 보이는 아래 끝 */
  const fit = async (cell) => {
    await sleep(350);
    const got = await page.evaluate(() => {
      const thread = document.querySelector("[data-talk-thread]"), composer = document.querySelector("[data-talk-composer]");
      const items = thread ? [...thread.firstElementChild?.children ?? []].filter((el) => el.getBoundingClientRect().height > 0) : [];
      const last = items.at(-1);
      if (!thread || !composer || !last) return null;
      return { last: last.getBoundingClientRect().bottom, composer: composer.getBoundingClientRect().top, view: thread.getBoundingClientRect().bottom, what: (last.getAttribute("data-talk-message") ?? last.getAttribute("data-talk-thinking") ?? last.className).slice(0, 30) };
    });
    if (!got) { fail(`검사 못 함(${cell}): 대화 칸 · 입력칸 · 마지막 항목을 못 찾았어요`); return; }
    const edge = Math.min(got.composer, got.view);
    if (got.last > edge + 1) fail(`${cell} — 마지막 항목(${got.what})의 아래 끝 ${Math.round(got.last)} 이 입력칸 위 끝 ${Math.round(edge)} 보다 아래(가려짐 ${Math.round(got.last - edge)}px)`);
  };

  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea")).catch(() => null);
  const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  await sleep(800);
  await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
  await until("동의 카드가 닫힌다", async () => !(await page.$("dialog[data-ai-consent][open]")), 10000).catch(() => {});

  // 키보드 없음 · 있음 — 내 말(보낸 직후 · 생각 덩어리) → 답 말풍선
  for (const open of [false, true]) {
    await keyboard(open);
    const label = open ? "키보드 있음" : "키보드 없음";
    const before = await answers();
    await send("요즘 매출이 줄었어요");
    await fit(`${label} · 보낸 직후(내 말 · 생각 덩어리)`);
    await until("답이 끝난다", async () => (await answers()) > before && (await idle()));
    await fit(`${label} · 답 말풍선`);
  }
  // 키보드가 열고 닫힐 때 — 맨 아래에 있었으면 그대로 맨 아래
  await keyboard(false); await fit("키보드가 닫힌 뒤");
  await keyboard(true); await fit("키보드가 열린 뒤");
  // 위로 올려 둔 채 입력칸을 누르면(키보드가 뜬다) 맨 아래로
  await keyboard(false);
  await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); if (thread) { thread.scrollTop = 0; thread.dispatchEvent(new Event("scroll")); } });
  await sleep(300);
  await (await page.$("[data-talk-composer] textarea"))?.click();
  await keyboard(true); await fit("위로 올려 둔 채 입력칸을 누름(키보드 있음)");
  // 카드 — 결과물 카드가 오는 차례(키보드 있음)
  const cardsBefore = await page.evaluate(() => document.querySelectorAll("[data-artifact-card], [data-talk-card]").length);
  await send("매출 장부 미니앱 만들어 줘");
  const card = await until("카드", () => page.evaluate((n) => document.querySelectorAll("[data-artifact-card], [data-talk-card]").length > n, cardsBefore), 30000).catch(() => false);
  if (!card) fail("검사 못 함: 카드가 오는 차례를 만들지 못했어요(가짜 AI '매출 장부 미니앱 만들어 줘')");
  else { await until("카드 차례가 끝난다", idle, 30000).catch(() => {}); await fit("키보드 있음 · 카드"); }
  // 늦게 커진 항목(카드 그림이 늦게 뜬 것처럼) — 맨 아래 항목이 화면 4분의 1만큼 커져도 맨 아래
  await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); const last = [...thread?.firstElementChild?.children ?? []].at(-1); if (last) { const grow = document.createElement("div"); grow.style.height = "25vh"; grow.setAttribute("data-fit-grow", ""); last.appendChild(grow); } });
  await fit("키보드 있음 · 마지막 항목이 늦게 커짐");
  await page.evaluate(() => document.querySelector("[data-fit-grow]")?.remove());
  await keyboard(false); await fit("키보드 없음 · 카드 뒤");
  await check(page, "대화 · 맨 아래 맞춤", width);

  // E) 머리줄 단추 띠 — 쉬는 때(☰ 만)는 방금 그 대화, 일하는 중(☰ + 이름 알약)은 카드가 길게 쌓인 합성 장면(/dev/talk-cards?status=1)
  await bandClear("쉬는 때(☰)");
  await keyboard(false);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards?status=1&thinking=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  const pill = await until("이름 알약", () => page.$("[data-talk-head] [data-talk-work-pill]"), 20000).catch(() => null);
  if (!pill) fail("검사 못 함: 일하는 중 장면에 이름 알약이 없어요");
  else await bandClear("일하는 중(☰ + 이름 알약)");

  /* 대화를 3분의 1 · 3분의 2 자리로 밀어 글이 머리줄 밑을 지나가게 한 뒤, 단추 · 알약이 차지하는 띠(위 끝 ~ 가장 낮은 단추 아래 끝)를
     글을 숨긴 화면과 픽셀로 견준다 — 같아야 한다(띠 안에서는 글이 비치지 않음) */
  async function bandClear(scene) {
    let compared = 0;
    for (const at of [1 / 3, 2 / 3]) {
      await page.evaluate((share) => { const thread = document.querySelector("[data-talk-thread]"); if (thread) thread.scrollTop = Math.floor((thread.scrollHeight - thread.clientHeight) * share); }, at);
      await sleep(300);
      const band = await page.evaluate(() => {
        const controls = [...document.querySelectorAll("[data-talk-head] button, [data-talk-head] a")].map((el) => el.getBoundingClientRect()).filter((box) => box.height > 0);
        if (!controls.length) return null;
        const bottom = Math.max(...controls.map((box) => box.bottom));
        const lines = document.querySelector("[data-talk-thread]")?.firstElementChild;
        const under = !!lines && [...lines.querySelectorAll("p, li, b, span")].some((el) => { const box = el.getBoundingClientRect(); return box.height > 0 && box.top < bottom && box.bottom > 0; });
        return { bottom: Math.floor(bottom), under };
      });
      if (!band) { fail(`검사 못 함(${scene}): 머리줄 단추를 못 찾았어요`); return; }
      if (!band.under) continue;
      compared += 1;
      const clip = { x: 0, y: 0, width, height: band.bottom };
      const shown = await page.screenshot({ clip, encoding: "base64" });
      await page.evaluate(() => { const lines = document.querySelector("[data-talk-thread]")?.firstElementChild; if (lines) lines.style.visibility = "hidden"; });
      await sleep(100);
      const hidden = await page.screenshot({ clip, encoding: "base64" });
      await page.evaluate(() => { const lines = document.querySelector("[data-talk-thread]")?.firstElementChild; if (lines) lines.style.visibility = ""; });
      if (shown !== hidden) fail(`${scene} — 머리줄 단추 띠(위 ${band.bottom}px) 안에 대화 글이 비쳐요(대화 ${Math.round(at * 3)}/3 자리). 단추 · 알약 아래 끝까지는 바탕색이어야 해요(위 흐림 높이는 실측 ${mv("talk/frame.fade")})`);
    }
    if (!compared) fail(`검사 못 함(${scene}): 머리줄 띠 밑을 지나가는 글이 없어요(대화가 짧음)`);
  }
}
