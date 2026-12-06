/*
 * 답 말풍선이 오는 모양 — 가짜 AI 미리보기(실제 AI 0)로 진짜 대화 화면을 눌러 본다(참고 앱 실측: 행동 표 03 가 · 명세 21 S1).
 *   ① 최종 답은 말풍선 단위로 한꺼번에 — 흘러나오는 동안 한 번 보인 말풍선은 글자가 늘거나 바뀌거나 사라지지 않는다
 *   ② 위로 올려 읽는 동안 새 답이 오면 입력창 위 알약(얼굴 + 그 답 첫머리) — 그때 ∨ 원은 없다 · 알약은 화면 안(가로 넘침 없음) · 입력창 위 사이는 실측
 *   ③ 알약을 누르면 맨 아래로 내려가고 알약이 사라진다
 * 휴대폰 폭에서만(PC 전용 배치 없음). 대화는 미리보기 운영자 계정(syn-1)에게만 열려 있어 그 계정의 새 대화(?new=1)로. 단위 쪽: scripts/talk-bubble-delivery.test.ts
 */
import { mv } from "../../lib/measured/index.mjs";

const SAY_LONG = "요즘 매출이 줄었어요";
const SAY_NEW = "아이디어 추천해 줘";
const NEW_HEAD = "지금 아는 것만으로";

export default async function bubbleDelivery({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 답 말풍선 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(100); } };
  const answers = () => page.evaluate(() => [...document.querySelectorAll("[data-talk-message=assistant]")].filter((el) => el.innerText.trim()).length);
  const idle = async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-message=user][data-queued]"));
  const send = async (text) => {
    const box = await page.$("[data-talk-composer] textarea");
    if (!box) throw new Error("입력칸이 없어요");
    await box.click(); await box.type(text, { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  };
  const sendAndWait = async (text) => { const before = await answers(); await send(text); await until(`'${text}' 답이 끝난다`, async () => (await answers()) > before && (await idle())); await sleep(600); };

  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea")).catch(() => null);
  const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  await sleep(800);
  await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
  await until("동의 카드가 닫힌다", async () => !(await page.$("dialog[data-ai-consent][open]")), 10000).catch(() => {});

  // ① 지켜보기 — 말풍선마다(답 번호 # 몇 번째) 처음 본 글을 적고, 글이 바뀌거나 그 말풍선이 사라지면 적는다
  await page.evaluate(() => {
    const seen = new Map(), count = new Map(), bad = [];
    window.__bubbles = { bad, seen: 0 };
    const note = () => {
      for (const turn of document.querySelectorAll("[data-talk-thread] [data-talk-message=assistant][data-talk-id]")) {
        const id = turn.getAttribute("data-talk-id"), bubbles = [...turn.querySelectorAll(":scope > [data-talk-bubble]")];
        if (bubbles.length < (count.get(id) ?? 0)) bad.push(`${id}: 보인 말풍선이 사라짐(${count.get(id)} → ${bubbles.length})`);
        count.set(id, Math.max(count.get(id) ?? 0, bubbles.length));
        bubbles.forEach((p, index) => {
          const key = `${id}#${index}`, text = p.textContent ?? "";
          if (!seen.has(key)) { seen.set(key, text); window.__bubbles.seen += 1; }
          else if (seen.get(key) !== text) bad.push(`${key}: ${JSON.stringify(seen.get(key).slice(-24))} → ${JSON.stringify(text.slice(-24))}`);
        });
      }
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await sendAndWait(SAY_LONG);
  await sendAndWait(SAY_LONG);
  const watched = await page.evaluate(() => window.__bubbles);
  if (!watched.seen) fail("검사 못 함: 답 말풍선이 하나도 보이지 않았어요");
  for (const line of watched.bad.slice(0, 3)) fail(`한 번 보인 말풍선이 바뀌었어요 — 말풍선 단위로 한꺼번에 와야 해요(${line})`);

  // ② 위로 올린 채 새 답 — 보내고(보내면 맨 아래로 간다) 곧바로 위로 올린다
  const room = await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); return thread ? thread.scrollHeight - thread.clientHeight : 0; });
  if (room < 200) { fail(`검사 못 함: 대화가 짧아 위로 올릴 수 없어요(${room}px)`); return; }
  await send(SAY_NEW);
  await sleep(250);
  await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); if (thread) { thread.scrollTop = 0; thread.dispatchEvent(new Event("scroll")); } });
  await until("위로 올리면 ∨ 원", () => page.$("[data-talk-latest]"), 5000).catch(() => fail("위로 올렸는데 '최신 대화로' ∨ 원이 없어요"));
  const pill = await until("새 답 알약", () => page.evaluate(() => {
    const node = document.querySelector("[data-talk-new-answer]");
    if (!node) return null;
    const box = node.getBoundingClientRect(), composer = document.querySelector("[data-talk-composer]")?.getBoundingClientRect(), thread = document.querySelector("[data-talk-thread]");
    return {
      text: (node.textContent ?? "").trim(), face: Boolean(node.querySelector("img")), latest: Boolean(document.querySelector("[data-talk-latest]")),
      left: box.left, right: box.right, bottom: box.bottom, viewport: window.innerWidth, toComposer: composer ? composer.top - box.bottom : null,
      band: Boolean(document.querySelector("[data-talk-band]")), away: thread ? thread.scrollHeight - thread.scrollTop - thread.clientHeight : 0,
    };
  }), 30000).catch(() => null);
  if (!pill) { fail("위로 올린 채 새 답이 왔는데 입력창 위 알약이 뜨지 않았어요"); return; }
  if (!pill.text.startsWith(NEW_HEAD)) fail(`알약 글이 새 답 첫머리가 아니에요('${pill.text.slice(0, 30)}')`);
  if (!pill.face) fail("알약에 얼굴 그림이 없어요");
  if (pill.latest) fail("알약이 떴는데 ∨ 원도 함께 있어요(알약이 그 자리를 대신해야 해요)");
  if (pill.left < 0 || pill.right > pill.viewport) fail(`알약이 화면 밖으로 넘쳐요(${Math.round(pill.left)}~${Math.round(pill.right)} / ${pill.viewport})`);
  const gap = mv("doc10/12-2/pill.toComposer");
  if (!pill.band && pill.toComposer !== null && Math.abs(pill.toComposer - gap) > 1) fail(`알약과 입력창 사이가 실측과 달라요(${Math.round(pill.toComposer)} · 실측 ${gap})`);
  if (pill.away < 96) fail("알약이 떴을 때 화면이 맨 아래에 있었어요(위로 올린 채가 아니었어요)");
  await check(page, "대화 · 새 답 알약", width);

  // ③ 누르면 맨 아래로 · 알약 사라짐
  await page.evaluate(() => document.querySelector("[data-talk-new-answer]")?.click());
  const down = await until("맨 아래로", () => page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); return thread && thread.scrollHeight - thread.scrollTop - thread.clientHeight < 96 && !document.querySelector("[data-talk-new-answer]"); }), 5000).catch(() => false);
  if (!down) fail("알약을 눌렀는데 맨 아래로 가지 않거나 알약이 남아 있어요");
  await until("새 답이 끝난다", idle, 30000).catch(() => {});
  const after = await page.evaluate(() => window.__bubbles.bad.length);
  if (after > watched.bad.length) fail(`새 답에서도 보인 말풍선이 바뀌었어요(${after - watched.bad.length}번)`);
}
