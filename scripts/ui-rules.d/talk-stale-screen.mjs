/*
 * 옛 화면의 쓰기 — 로그인이 다른 계정으로 바뀐 줄 모르는 대화 화면이, 화면에 있던 말을 지금 계정의 대화 · 사업으로 싣지 못한다.
 * 규칙: 대화 화면이 화면에 있던 대화 내용을 서버로 싣는 요청은 그 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 함께 싣고, 서버는 그 주인이 지금 로그인한 계정과 다르면 받지 않는다.
 *   ① 창 1 — 계정 A 가 사업 전 대화에서 표시가 든 말을 한 번 보낸다(답까지). 화면에 A 의 말이 있다
 *   ② 창 2(같은 브라우저 — 로그인 · 기기 저장본을 같이 쓴다) — 계정 B 로 로그인만 한다. 앱 화면은 열지 않는다: 기기 계정 표식이 그대로라 창 1 은 계정이 바뀐 줄 모른다
 *   ③ 창 1 에서 표시가 든 사업 이야기를 보낸다 → B 의 서버 기록(사업 전 · 사업별)과 B 의 사업 어디에도 A 의 표시 말이 없고, B 에게 사업이 생기지 않는다
 *   ④ 창 1 은 스스로 지금 계정(B) 화면이 된다 — 새로 불러오기는 한 번뿐이고, A 의 말이 화면에 남지 않는다
 *   ⑤ 그 새로 불러오기가 앞 계정이 받은 지시를 되풀이하지 않는다 — 창 1 의 주소에는 A 가 연 새 대화(?new=1 — 그 계정의 사업 전 대화를 비운다)가 실려 있다.
 *      B 가 전에 해 둔 사업 전 대화는 서버에 그대로 남고, 새로 불러온 창 1 에 보인다(lib/client/one-shot-open.ts)
 *   ⑥ 거꾸로 — 기기 계정 표식만 앞 계정 것인 새 로그인: 창 2 에서 계정 C 로 로그인만 한 뒤 창 1 로 C 의 새 대화(?new=1)를 연다.
 *      그 지시는 C 가 스스로 연 것이라, 화면이 스스로 새로 불러와도(계정 연결이 꺼진 설정의 계정 경계) 주소가 그대로이고(동의 단계 뒤 돌아갈 주소 — scripts/ui-rules.mjs consentStep)
 *      C 가 전에 해 둔 사업 전 대화는 비워진다(새 대화). 새로 불러오기는 꼭 한 번이다 — 안 불러왔으면 이 장면은 본 것이 없다(검사 못 함)
 * 휴대폰 폭에서만(동작 규칙). 단위 쪽: scripts/rule-device-talk-owner.test.ts 규칙 6(서버 길을 직접 부름 · 보내는 자리를 소스에서 찾음 · 새로 고침은 많아야 한 번)
 */
import { DEVICE_ACCOUNT_KEY } from "../ui-rules-account.mjs";
import { SEEN_TEXT } from "../ui-rules-seen-text.mjs";

const DOC = "[talk-stale-screen] doc ";
/** 앱이 돌지 않는 같은 사이트 주소 — 창 2 는 로그인만 하고 앱 화면을 열지 않는다(앱이 기기 계정 표식을 고쳐 적으면 창 1 이 그 소식을 듣는다) */
const QUIET_PATH = "/data/kind-rules.json";

export default async function talkStaleScreen({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const top = page.top ?? page;
  const fail = (text) => violations.push(`${width}px · 옛 화면의 쓰기 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const stamp = Date.now().toString(36);
  const A = `syn-stale-a-${stamp}`, B = `syn-stale-b-${stamp}`;
  // 표시 — 화면 글 어디에도 없는 말. 앞의 말은 사업과 상관없는 문장(사업 전 대화에 남는다), 뒤의 말은 사업 이야기(받으면 사업이 생긴다)
  const past = `지난말${stamp}`, late = `늦은말${stamp}`, marks = [past, late];
  // B 가 전에 해 둔 사업 전 대화 한 줄 — 창 1 이 스스로 새로 불러와도 남아야 한다
  const kept = `남을말${stamp}`;
  const saidPast = `오늘 날씨가 참 좋네요 ${past}`, saidLate = `동네에서 작은 꽃집을 하고 싶어요 ${late}`;
  const loginUrl = (uid, path) => `${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(path)}`;
  const agree = async (on) => {
    const once = () => on.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
    const status = (await once()) || (await sleep(1000), await once());
    return Number(status) >= 200 && Number(status) < 300;
  };
  /** 지금 로그인한 계정의 구분값 — 화면이 새로 불러와지는 틈에 물으면 답을 못 받는다(한 번 더 묻는다) */
  const accountKey = async (on) => {
    const once = () => on.evaluate(`fetch("/api/plan/state", { cache: "no-store" }).then(r => r.json()).then(b => b.accountKey ?? null)`).catch(() => null);
    return (await once()) ?? (await sleep(1000), await once());
  };
  /** 지금 로그인한 계정의 서버 것 — 사업 목록 · 사업 전 대화 · 사업별 대화를 글 한 덩어리로 */
  const serverSide = (on) => on.evaluate(async () => {
    const json = (url) => fetch(url, { cache: "no-store" }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    const state = await json("/api/plan/state"), talk = await json("/api/talk/history");
    const plans = Array.isArray(state?.plans) ? state.plans.map((plan) => String(plan.id)) : null;
    const threads = [];
    for (const id of plans ?? []) threads.push(await json(`/api/talk/history?planId=${encodeURIComponent(id)}`));
    return { account: state?.accountKey ?? null, plans, enabled: talk?.enabled === true, text: JSON.stringify([state, talk, threads]) };
  }).catch(() => null);
  // 화면 글은 '보이는 글'로 견준다(줄바꿈 묶음 글자를 되돌린 뒤 — scripts/ui-rules-seen-text.mjs)
  const onScreen = (text) => page.evaluate(`(${SEEN_TEXT})(document.body).includes(${JSON.stringify(text)})`).catch(() => false);
  /** 화면이 자리 잡음 — 입력칸이 있고, 그 문서가 얼마 동안 그대로다(새로 불러오기가 끝난 뒤) */
  const settled = async (ms = 3000) => {
    let origin = null, since = Date.now();
    await until("대화 화면이 자리 잡는다", async () => {
      const now = await page.evaluate(() => (document.querySelector("[data-talk-composer] textarea") ? performance.timeOrigin : 0)).catch(() => 0);
      if (!now || now !== origin) { origin = now; since = Date.now(); return false; }
      return Date.now() - since >= ms;
    }, 90000);
  };
  const quiet = async () => { await sleep(400); await until("차례가 끝난다", async () => !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]"))); };
  const say = async (text) => {
    const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"));
    await box.click(); await box.type(text, { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  };

  // 창 1 이 새로 불러온 횟수 — 새 문서마다 맨 처음에 한 줄 남긴다(맨 위 문서만)
  let counting = false, docs = 0;
  const onConsole = (message) => { if (counting && message.text().startsWith(DOC)) docs++; };
  top.on("console", onConsole);
  const watcher = await top.evaluateOnNewDocument(`(() => { if (window.top === window) console.info(${JSON.stringify(DOC)} + location.pathname); })()`);
  let other = null;
  try {
    // ① 창 1 — A 가 사업 전 대화에서 한 번
    await page.goto(loginUrl(A, "/plan/my"), { waitUntil: "networkidle2", timeout: 120000 });
    if (!(await agree(page))) { fail("검사 못 함: A 의 AI 동의 기록이 안 됐어요"); return; }
    const keyA = await accountKey(page);
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await settled(1500);
    await say(saidPast);
    await until("A 의 말이 화면에", () => onScreen(past), 30000);
    await quiet(); await sleep(1500);
    if (await page.evaluate(() => new URL(location.href).searchParams.get("planId"))) { fail("검사 못 함: 사업과 상관없는 말인데 사업이 생겼어요(사업 전 대화 장면이 아니에요)"); return; }
    const origin = await page.evaluate(() => performance.timeOrigin);

    // ② 창 2 — 같은 브라우저에서 B 로 로그인만(앱 화면은 열지 않는다)
    other = await top.browserContext().newPage();
    await other.goto(loginUrl(B, QUIET_PATH), { waitUntil: "networkidle2", timeout: 120000 });
    const keyB = await accountKey(other);
    if (!keyA || !keyB || keyA === keyB) { fail("검사 못 함: 두 계정이 서로 다른 계정으로 로그인되지 않았어요"); return; }
    if (!(await agree(other))) { fail("검사 못 함: B 의 AI 동의 기록이 안 됐어요"); return; }
    const seeded = await other.evaluate((text, id) => fetch("/api/talk/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ id, role: "user", text, at: Date.now() - 60000 }] }) }).then((response) => response.ok).catch(() => false), `전에 해 둔 말 ${kept}`, `kept-${stamp}`);
    const before = await serverSide(other);
    if (!before || before.account !== keyB || !before.plans) { fail("검사 못 함: B 의 서버 것을 읽지 못했어요"); return; }
    if (!before.enabled) { fail("검사 못 함: 서버 대화 기록이 꺼져 있어요(미리보기는 켜져 있어야 해요)"); return; }
    if (marks.some((mark) => before.text.includes(mark))) { fail("검사 못 함: 보내기 전인데 B 의 서버 것에 표시 말이 있어요"); return; }
    if (!seeded || !before.text.includes(kept)) { fail("검사 못 함: B 의 사업 전 대화에 한 줄을 남기지 못했어요"); return; }
    // 창 1 로 돌아온다(뒤에 있는 창은 그리지 않아 누르기 · 치기가 멈춘다) — 돌아와 보이게 된 것만으로 화면이 새로 불러와지지 않는지 잠깐 본다
    await top.bringToFront();
    await sleep(1000);
    // 창 1 은 그대로다 — 같은 문서 · A 의 말이 보임 · 기기 계정 표식은 A(계정이 바뀐 줄 모른다) · 로그인은 이미 B
    const still = await page.evaluate((key) => ({ origin: performance.timeOrigin, mark: localStorage.getItem(key) }), DEVICE_ACCOUNT_KEY).catch(() => null);
    if (!still || still.origin !== origin || still.mark !== keyA || !(await onScreen(past)) || (await accountKey(page)) !== keyB) { fail("검사 못 함: 옛 화면 장면이 안 만들어졌어요(창 1 이 이미 새로 불러와졌거나 로그인이 안 바뀌었어요)"); return; }

    // ③ 창 1 에서 사업 이야기를 보낸다
    counting = true;
    await say(saidLate);
    // 서버가 받지 않으면 화면이 스스로 새로 불러온다(받았다면 답이 끝난 뒤 올리기가 거절돼 새로 불러온다) — 문서가 바뀌기를 기다린 뒤 자리 잡을 때까지 본다
    await until("창 1 이 새로 불러와진다", async () => docs >= 1, 45000).catch(() => null);
    await settled().catch(() => null);
    await sleep(2500);

    const after = await serverSide(other);
    if (!after || after.account !== keyB || !after.plans) fail("검사 못 함: 보낸 뒤 B 의 서버 것을 읽지 못했어요");
    else {
      if (marks.some((mark) => after.text.includes(mark))) fail("계정 A 의 화면에서 보낸 말이 계정 B 의 서버 기록 · 사업에 실렸어요");
      if (after.plans.length !== before.plans.length) fail(`계정 A 의 화면에서 보낸 말로 계정 B 에게 사업이 생겼어요(${before.plans.length}개 → ${after.plans.length}개)`);
      // ⑤ 스스로 새로 불러온 창 1 이 앞 계정이 받은 새 대화 지시를 B 에게 되풀이하지 않았다
      if (!after.text.includes(kept)) fail("창 1 이 스스로 새로 불러오면서 계정 B 가 전에 해 둔 사업 전 대화가 서버에서 지워졌어요(앞 계정이 받은 새 대화 지시를 되풀이)");
    }

    // ④ 창 1 은 스스로 지금 계정 화면이 된다 — 한 번만 새로 불러온다
    if (docs === 0) fail("창 1 이 스스로 지금 계정 화면이 되지 않았어요(새로 불러오지 않음)");
    else if (docs > 1) fail(`창 1 이 새로 불러오기를 되풀이했어요(${docs}번)`);
    if ((await onScreen(past)) || (await onScreen(late))) fail("새로 불러온 창 1 에 계정 A 의 말이 남아 있어요");
    const mark = await page.evaluate((key) => localStorage.getItem(key), DEVICE_ACCOUNT_KEY).catch(() => null);
    if (docs >= 1 && mark !== keyB) fail("새로 불러온 창 1 의 기기 계정 표식이 지금 계정이 아니에요");
    if (docs >= 1 && !(await until("B 의 말이 창 1 에", () => onScreen(kept), 15000).catch(() => false))) fail("새로 불러온 창 1 에 계정 B 가 전에 해 둔 사업 전 대화가 보이지 않아요");

    // ⑥ 기기 표식만 앞 계정 것인 새 로그인 — 지금 계정이 스스로 연 새 대화 지시는 화면이 스스로 새로 불러와도 그 계정의 것이라 그대로다
    counting = false;
    const C = `syn-stale-c-${stamp}`, old = `옛말${stamp}`;
    await other.goto(loginUrl(C, QUIET_PATH), { waitUntil: "networkidle2", timeout: 120000 });
    const keyC = await accountKey(other);
    if (!keyC || keyC === keyA || keyC === keyB) { fail("검사 못 함: 세 번째 계정으로 로그인되지 않았어요"); return; }
    if (!(await agree(other))) { fail("검사 못 함: C 의 AI 동의 기록이 안 됐어요"); return; }
    const seededC = await other.evaluate((text, id) => fetch("/api/talk/history", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ id, role: "user", text, at: Date.now() - 60000 }] }) }).then((response) => response.ok).catch(() => false), `전에 해 둔 말 ${old}`, `old-${stamp}`);
    const beforeC = await serverSide(other);
    if (!seededC || !beforeC || beforeC.account !== keyC || !beforeC.text.includes(old)) { fail("검사 못 함: C 의 사업 전 대화에 한 줄을 남기지 못했어요"); return; }
    const markBefore = await other.evaluate((key) => localStorage.getItem(key), DEVICE_ACCOUNT_KEY).catch(() => null);
    if (!markBefore || markBefore === keyC) { fail("검사 못 함: 기기 계정 표식이 앞 계정 것으로 남은 장면이 안 만들어졌어요"); return; }
    docs = 0; counting = true;
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await settled().catch(() => null);
    await sleep(1500);
    counting = false;
    const landed = await page.evaluate((key) => ({ at: location.pathname + location.search, path: location.pathname, fresh: new URL(location.href).searchParams.get("new"), mark: localStorage.getItem(key) }), DEVICE_ACCOUNT_KEY).catch(() => null);
    if (!landed) fail("검사 못 함: C 의 새 대화 화면을 읽지 못했어요");
    else {
      if (landed.path !== "/plan/talk" || landed.fresh !== "1") fail(`새로 로그인한 계정이 스스로 연 새 대화 주소(/plan/talk?new=1)가 화면이 스스로 새로 불러오면서 바뀌었어요(${landed.at})`);
      if (landed.mark !== keyC) fail("새 대화 화면이 자리 잡은 뒤에도 기기 계정 표식이 지금 계정이 아니에요");
    }
    // 이 장면이 보려는 것은 '스스로 새로 불러와도' 주소가 그대로인지다 — 새로 불러오지 않았으면 주소가 그대로인 것은 아무것도 말해 주지 않는다(꼭 한 번)
    if (docs < 2) fail("검사 못 함: 새로 로그인한 계정의 새 대화 화면이 스스로 새로 불러오지 않았어요(기기 계정 표식이 앞 계정 것인 장면 — 계정 연결이 꺼진 설정의 계정 경계)");
    else if (docs > 2) fail(`새로 로그인한 계정의 새 대화 화면이 새로 불러오기를 되풀이했어요(${docs - 1}번)`);
    if (await onScreen(old)) fail("새 대화를 열었는데 그 계정이 전에 해 둔 사업 전 대화가 화면에 남아 있어요");
    const afterC = await serverSide(other);
    if (!afterC || afterC.account !== keyC) fail("검사 못 함: 새 대화를 연 뒤 C 의 서버 것을 읽지 못했어요");
    else if (afterC.text.includes(old)) fail("새 대화를 열었는데 그 계정이 전에 해 둔 사업 전 대화가 서버에 그대로 남아 있어요");
  } finally {
    counting = false;
    top.off("console", onConsole);
    await top.removeScriptToEvaluateOnNewDocument(watcher.identifier).catch(() => {});
    await other?.close().catch(() => {});
  }
}
