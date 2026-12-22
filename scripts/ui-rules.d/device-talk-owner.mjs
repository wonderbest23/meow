/*
 * 이 기기에 남긴 계정의 것은, 그 계정이 아닌 사람에게 보이지도 그 사람의 서버 기록으로 올라가지도 않는다 —
 * 2026-12-23 미리보기에서 확인: 계정 A 가 사업 전 대화를 한 번 하고 같은 브라우저가 로그아웃 없이 계정 B 로 바뀌면, B 의 대화 화면에 A 의 말이 보이고 B 의 서버 기록으로 올라갔다.
 *   ① A 가 사업 전 대화에서 표시가 든 말을 한 번 보낸다(답까지) — 이 기기에 A 의 사본이 생긴다
 *   ② 같은 창이 B 로 바뀐다(로그아웃 없음 · 기기 저장본 그대로) → B 의 대화 화면에 A 의 말이 '처음 그려질 때부터' 한 번도 없다(그려졌다 지워지는 것도 안 된다)
 *   ③ B 의 서버 기록(GET /api/talk/history)에 A 의 말이 없고, 이 기기에도 A 의 사본이 남지 않는다
 *   ④ 같은 창이 다시 A 로 → A 의 대화가 서버 기록에서 다시 보인다(지운 것은 기기 사본뿐)
 * 휴대폰 폭에서만(동작 규칙). 단위 쪽: scripts/rule-device-talk-owner.test.ts(주인 판정 · 경계에서 지움 · 빠져나갈 길 없음) · scripts/rule-device-keys.test.ts(열쇠 표)
 */
import { NO_BREAK_SPACE, SEEN_TEXT, seenText, WORD_JOINER } from "../ui-rules-seen-text.mjs";

const SEEN = "[device-talk-owner] seen ";
/** 앱이 돌지 않는 같은 사이트 주소 — B 로 바뀐 뒤 대화 화면을 열기 전에 AI 동의만 남긴다(앱이 기기 저장본을 먼저 만지지 않게) */
const QUIET_PATH = "/data/kind-rules.json";

export default async function deviceTalkOwner({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const top = page.top ?? page;
  const fail = (text) => violations.push(`${width}px · 기기 대화의 주인 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const stamp = Date.now().toString(36);
  const A = `syn-own-a-${stamp}`, B = `syn-own-b-${stamp}`;
  // 표시 — 화면 글 어디에도 없는 말. 사업과 상관없는 문장이라 사업이 생기지 않는다(사업 전 대화에 남는다)
  const tag = `주인확인${stamp}`, said = `오늘 저녁 메뉴 추천해 줘 ${tag}`;
  const login = (uid, path) => page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(path)}`, { waitUntil: "networkidle2", timeout: 120000 });
  const agree = async () => {
    const once = () => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
    const status = (await once()) || (await sleep(1000), await once());
    return Number(status) >= 200 && Number(status) < 300;
  };
  const accountKey = () => page.evaluate(`fetch("/api/plan/state", { cache: "no-store" }).then(r => r.json()).then(b => b.accountKey ?? null)`).catch(() => null);
  const history = () => page.evaluate(`fetch("/api/talk/history", { cache: "no-store" }).then(r => r.ok ? r.json() : null)`).catch(() => null);
  const inHistory = (body) => Boolean(body?.enabled) && JSON.stringify(body.messages ?? []).includes(tag);
  // 화면 글은 '보이는 글'로 견준다(줄바꿈 묶음 글자를 되돌린 뒤 — scripts/ui-rules-seen-text.mjs)
  const onScreen = () => page.evaluate(`(${SEEN_TEXT})(document.body).includes(${JSON.stringify(tag)})`).catch(() => false);
  const onDevice = () => page.evaluate((text) => Object.keys(localStorage).filter((key) => key.startsWith("oneulstart.talk.") && String(localStorage.getItem(key)).includes(text)), tag).catch(() => null);
  /** 화면이 자리 잡음 — 입력칸이 있고, 그 문서가 얼마 동안 그대로다(계정 바뀜 새로고침이 끝난 뒤) */
  const settled = async (ms = 3000) => {
    let origin = null, since = Date.now();
    await until("대화 화면이 자리 잡는다", async () => {
      const now = await page.evaluate(() => (document.querySelector("[data-talk-composer] textarea") ? performance.timeOrigin : 0)).catch(() => 0);
      if (!now || now !== origin) { origin = now; since = Date.now(); return false; }
      return Date.now() - since >= ms;
    }, 90000);
  };
  const quiet = async () => { await sleep(400); await until("차례가 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]"))); };

  // B 의 화면에 A 의 말이 한 번이라도 문서에 들어오면 알린다 — 새 문서마다 맨 처음에 심는다(새로고침을 넘어 센다). 그려지기 전에 지워져도 잡는다
  let watching = false, seen = "";
  const onConsole = (message) => { const text = message.text(); if (watching && text.startsWith(SEEN)) seen ||= text.slice(SEEN.length) || "?"; };
  top.on("console", onConsole);
  // 문서에 든 글 전부(아직 그리지 않은 것 · 가려진 것까지)를 같은 '보이는 글' 함수로 견준다
  const watcher = await top.evaluateOnNewDocument(`(() => {
    const text = ${JSON.stringify(tag)}, mark = ${JSON.stringify(SEEN)};
    const WORD_JOINER = ${JSON.stringify(WORD_JOINER)}, NO_BREAK_SPACE = ${JSON.stringify(NO_BREAK_SPACE)};
    const seenText = ${seenText.toString()};
    let told = false;
    const look = () => { if (!told && document.documentElement && seenText(document.documentElement.textContent).includes(text)) { told = true; console.info(mark + location.pathname + location.search); } };
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true });
    document.addEventListener("DOMContentLoaded", look);
  })()`);
  try {
    // ① A — 사업 전 대화에서 한 번
    await login(A, "/plan/my");
    if (!(await agree())) { fail("검사 못 함: A 의 AI 동의 기록이 안 됐어요"); return; }
    const keyA = await accountKey();
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await settled(1500);
    const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"));
    await box.click(); await box.type(said, { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
    await until("A 의 말이 화면에", onScreen, 30000);
    await quiet(); await sleep(1500);
    if (await page.evaluate(() => new URL(location.href).searchParams.get("planId"))) { fail("검사 못 함: 사업과 상관없는 말인데 사업이 생겼어요(사업 전 대화 장면이 아니에요)"); return; }
    if (!(await onDevice())?.length) { fail("검사 못 함: A 의 말이 이 기기에 적히지 않았어요(장면이 안 만들어졌어요)"); return; }
    const serverOn = inHistory(await until("A 의 서버 기록", async () => { const body = await history(); return body?.enabled === false || inHistory(body) ? body : null; }, 20000));
    if (!serverOn) { fail("검사 못 함: 서버 대화 기록이 꺼져 있어요(올리기 · 되찾기를 볼 수 없어요 — 미리보기는 켜져 있어야 해요)"); return; }

    // ② B — 로그아웃 없이 같은 창이 다른 계정으로(기기 저장본 그대로). 대화 화면을 열기 전에 AI 동의만 남긴다
    await login(B, QUIET_PATH);
    const keyB = await accountKey();
    if (!keyA || !keyB || keyA === keyB) { fail("검사 못 함: 두 계정이 서로 다른 계정으로 로그인되지 않았어요"); return; }
    if (!(await agree())) { fail("검사 못 함: B 의 AI 동의 기록이 안 됐어요"); return; }
    if (!(await onDevice())?.length) { fail("검사 못 함: 계정을 바꾸는 사이 A 의 기기 사본이 사라졌어요(장면이 안 만들어졌어요)"); return; }
    watching = true;
    await page.goto(`${BASE}/plan/talk`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await settled();
    // 서버 기록과 합치기 · 올리기가 돌 틈
    await sleep(2500);
    if (seen || (await onScreen())) fail(`계정 B 의 대화 화면에 계정 A 가 남긴 말이 보여요(${seen || "지금 화면"})`);
    watching = false;

    // ③ B 의 서버 기록 · 이 기기
    const uploaded = await (async () => { const end = Date.now() + 6000; for (;;) { if (inHistory(await history())) return true; if (Date.now() > end) return false; await sleep(500); } })();
    if (uploaded) fail("계정 A 가 남긴 말이 계정 B 의 서버 기록(/api/talk/history)으로 올라갔어요");
    const leftOn = await onDevice();
    if (leftOn === null) fail("검사 못 함: 이 기기 저장본을 읽지 못했어요");
    else if (leftOn.length) fail(`계정이 바뀐 뒤에도 이 기기에 계정 A 의 대화가 남아 있어요(${leftOn.join(" · ")})`);

    // ④ 다시 A — 서버 기록에서 다시 보인다
    await login(A, "/plan/talk");
    await settled();
    const back = await until("A 의 대화가 다시 보인다", onScreen, 20000).catch(() => false);
    if (!back) fail("계정 A 로 돌아오니 A 의 대화가 보이지 않아요(서버 기록에서 다시 받아야 해요)");
  } finally {
    watching = false;
    top.off("console", onConsole);
    await top.removeScriptToEvaluateOnNewDocument(watcher.identifier).catch(() => {});
  }
}
