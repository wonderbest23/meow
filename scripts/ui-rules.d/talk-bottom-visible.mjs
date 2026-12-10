/*
 * 대화 맨 아래 내용은 입력창에 가려지지 않는다 — 자판이 열리든 닫히든(2026-12-07 운영 iOS 375×812: 보기 칩이 자판을 내린 뒤 입력창 뒤에 반쯤 가렸다).
 *   맨 아래 내용 = 대화 줄의 마지막 것(보기 칩 · 카드 · 마지막 말풍선)과 그 안의 가장 아래 글(상자 밖으로 내려간 작은 줄까지 · 2026-12-10 6차 17). 맨 아래에 붙어 있던 화면이면 그 아래끝 → 대화 칸 아래끝 · 입력창 위끝이 실측 사이(talk/bubble.toComposer 15)
 *   그대로여야 한다 — 그보다 좁으면(아래 여백을 먹었거나 입력창 뒤로 내려감) 위반.
 *   자판을 흉내 낸다: 글 칸 초점(탭 줄이 걷힘) + 화면 높이 줄이기, 초점 빼기(탭 줄이 돌아옴) + 화면 높이 되돌리기 — 네 상태마다 잰다.
 * 휴대폰 폭에서만(PC 배치 없음). 가짜 AI 대본: '어느 쪽부터 할지 물어봐' → 글 한 줄 + 보기 칩 둘(scripts/synthetic-e2e/fake-anthropic.mjs). 실제 AI 0.
 * 고친 곳: app/plan/talk/Talk.tsx — 대화 칸 · 대화 줄의 크기가 바뀌면(자판 · 탭 줄 · 칩) 맨 아래에 붙어 있던 화면은 맨 아래로 다시 붙는다.
 * 13차 17: '답이 끝난 직후'(기다림 없이 두 그림 차례) 상태도 잰다 — 붙음은 손님이 위로 올렸을 때만 풀린다(app/plan/talk/talk-stick.ts · scripts/rule-talk-stick.test.ts).
 */
import { mv } from "../../lib/measured/index.mjs";

const SAY_LONG = "요즘 매출이 줄었어요";
const SAY_PICK = "남은 일 중 어느 쪽부터 할지 물어봐 줘";
const KEYBOARD = 300;

/** 화면을 걸어 가며 상태마다 onState(이름, 가림 px) — 캡처 스크립트도 같은 길을 쓴다 */
export async function walkBottom({ page, BASE, sleep, width, onState }) {
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(100); } };
  const answers = () => page.evaluate(() => [...document.querySelectorAll("[data-talk-message=assistant]")].filter((el) => el.innerText.trim()).length);
  const idle = async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-message=user][data-queued]"));
  const send = async (text) => {
    const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"), 20000);
    await box.click(); await box.type(text, { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  };
  const sendAndWait = async (text) => { const before = await answers(); await send(text); await until(`'${text}' 답이 끝난다`, async () => (await answers()) > before && (await idle())); await sleep(600); };
  /** 맨 아래 내용이 입력창 · 대화 칸 아래로 얼마나 내려갔나(px, 0 이하면 다 보임) */
  const hidden = () => page.evaluate(() => {
    const thread = document.querySelector("[data-talk-thread]"), lines = thread?.firstElementChild, composer = document.querySelector("[data-talk-composer]");
    const last = lines ? [...lines.children].reverse().find((node) => node.getBoundingClientRect().height > 0) : null;
    if (!thread || !last || !composer) return null;
    const floor = Math.min(thread.getBoundingClientRect().bottom, composer.getBoundingClientRect().top);
    // 마지막 것 안의 가장 아래 글 · 단추까지 — 말풍선 밑 작은 줄(출처 · 상태 · 덩어리 줄)이 마지막 것의 상자 밖으로 내려가도 잡는다(2026-12-10 점검 6차 17: 마지막 말풍선 밑 한 줄이 입력창 뒤에)
    let bottom = last.getBoundingClientRect().bottom, deepest = last;
    for (const node of last.querySelectorAll("*")) {
      const r = node.getBoundingClientRect(), cs = getComputedStyle(node);
      if (r.height === 0 || cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
      if (r.bottom > bottom) { bottom = r.bottom; deepest = node; }
    }
    const label = deepest === last ? (last.getAttribute("data-talk-choices") !== null ? "보기 칩" : last.getAttribute("data-talk-message") ?? last.className) : `${last.getAttribute("data-talk-message") ?? last.className} 안 '${(deepest.textContent ?? deepest.tagName).trim().slice(0, 20)}'`;
    return { over: Math.round(bottom - floor), what: label };
  });

  const settle = async () => { await sleep(120); await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))); await sleep(120); };
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea")).catch(() => null);
  const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) throw new Error(`AI 동의 기록이 안 됐어요(${agreed})`);
  await sleep(800);
  await page.evaluate(() => document.querySelector("[data-ai-consent-agree]")?.click()).catch(() => {});
  await until("동의 카드가 닫힌다", async () => !(await page.$("dialog[data-ai-consent][open]")), 10000).catch(() => {});
  // 동의 전이면 동의 화면(/account/ai-consent)으로 넘어가 있다 — 동의를 적었으니 대화로 다시 연다
  if (!(await page.$("[data-talk-composer] textarea"))) await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });

  // 대화가 화면보다 길어야 가림이 생긴다 — 긴 답 둘 뒤에 보기 칩
  await sendAndWait(SAY_LONG);
  await sendAndWait(SAY_LONG);
  // 답이 끝난 직후 — 잠깐 기다리지 않고 두 그림 차례만(2026-12-10 점검 13차 17: 확정 답이 다시 감기고 카드가 붙는 사이 붙음이 풀려 마지막 말풍선이 입력창 뒤에 남았다 · app/plan/talk/talk-stick.ts)
  { const before = await answers(); await send(SAY_PICK); await until(`'${SAY_PICK}' 답이 끝난다`, async () => (await answers()) > before && (await idle())); }
  await settle();
  await onState("답이 끝난 직후", await hidden());
  await until("보기 칩", () => page.$("[data-talk-choices]"), 20000);
  const tall = await page.evaluate(() => { const thread = document.querySelector("[data-talk-thread]"); return thread ? thread.scrollHeight - thread.clientHeight : 0; });
  if (tall < 100) throw new Error(`대화가 짧아 가림을 볼 수 없어요(${tall}px)`);

  const height = 812;
  const blur = () => page.evaluate(() => { document.activeElement?.blur?.(); });
  const focus = () => page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.focus());
  const states = [
    ["보낸 뒤(글 칸 초점)", async () => { await focus(); }],
    ["자판 내림(초점 뺌 · 탭 줄 돌아옴)", async () => { await blur(); }],
    ["자판 올림(초점 + 화면 높이 줄어듦)", async () => { await focus(); await page.setViewport({ width, height: height - KEYBOARD, isMobile: true, hasTouch: true }); }],
    ["자판 다시 내림(초점 뺌 + 화면 높이 돌아옴)", async () => { await blur(); await page.setViewport({ width, height, isMobile: true, hasTouch: true }); }],
  ];
  for (const [name, act] of states) {
    await act(); await settle();
    const got = await hidden();
    await onState(name, got);
  }
}

export default async function talkBottomVisible({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 대화 맨 아래 · ${text}`);
  await walkBottom({ page, BASE, sleep, width, onState: async (name, got) => {
    if (!got) { fail(`${name}: 검사 못 함(대화 칸 · 입력창 · 맨 아래 내용을 찾지 못했어요)`); return; }
    const gap = mv("talk/bubble.toComposer");
    if (got.over > 0) fail(`${name}: 맨 아래 ${got.what}이(가) 입력창 · 대화 칸 아래로 ${got.over}px 가렸어요 — 자판이 열리든 닫히든 맨 아래 내용은 다 보여야 해요`);
    else if (-got.over < gap - 1) fail(`${name}: 맨 아래 ${got.what} → 입력창 사이가 ${-got.over}px 로 줄었어요(실측 ${gap}) — 맨 아래에 붙은 채 크기가 바뀌면 다시 맨 아래로 붙어야 해요`);
  } });
  await check(page, "대화 · 맨 아래 보기 칩", width);
}
