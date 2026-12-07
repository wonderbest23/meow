/*
 * 사람 탭 · 친구(계정끼리 — lib/people/friends.ts · 스위치 PEOPLE_FRIENDS_ENABLED) — 휴대폰 두 폭. 소스 쪽 규칙: scripts/people-friends.test.ts
 *   · 꺼져 있으면(미리보기 시험 쿠키 없음) 사람 탭에 친구 칸이 없고, 친구 길은 404, 친구 요청 화면은 그려지지 않는다
 *   · 시험 쿠키(syn_friends=1, 합성 미리보기에서만)를 달면 두 합성 계정으로 끝까지 눌러 본다:
 *       초대 링크 만들기(시트) → 내 링크를 열면 까닭 한 줄 → 상대 링크를 열어 요청 보내기 → 보낸 요청 줄 → 취소
 *       → 상대가 내 링크로 요청 → 받은 요청 줄 → 수락 → 친구 줄 → 공개 범위 고르기(줄의 단계 이름이 바뀜) → 말하지 말 것 저장(다시 열어도 남음)
 *       → 막기(확인 한 번) → 막은 사람 목록 → 상대는 요청을 못 보낸다 → 막기 풀기 → 줄이 없어진다
 *       → 가짜 요청 거절 · (412) 가짜 요청 수락 → 친구 끊기
 *   · 화면마다 공통 check(가로 넘침 · 대비) · 친구 칸 · 시트 · 요청 화면 안 무엇도 화면 폭을 넘지 않는다
 * AI 를 부르지 않는다(친구 길은 AI 에 닿지 않는다).
 */
const COOKIE = "syn_friends";
const PEER = "syn-friend-b";
/* 기대하는 응답 번호 — 비교 자리에 숫자를 직접 적지 않는다 */
const HTTP = { ok: 200, blocked: 403, none: 404 };

export default async function peopleFriends({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  let width = 375;
  const say = (what) => violations.push(`${width}px · 친구 · ${what}`);
  const go = (path) => page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const login = (uid, next) => go(`/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent(next)}`);
  const until = (selector, ms = 20000) => page.waitForSelector(selector, { timeout: ms }).then(() => true).catch(() => false);
  const has = (selector) => page.evaluate((s) => Boolean(document.querySelector(s)), selector).catch(() => false);
  const press = (selector) => page.evaluate((s) => { const el = document.querySelector(s); if (!el || el.disabled) return false; el.scrollIntoView({ block: "center" }); el.click(); return true; }, selector).catch(() => false);
  const type = (selector, text) => page.evaluate((s, t) => { const el = document.querySelector(s); if (!el) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, t); el.dispatchEvent(new Event("input", { bubbles: true })); return true; }, selector, text).catch(() => false);
  const api = (body, query = "") => page.evaluate(async (b, q) => {
    const response = await fetch(`/api/people/friends${q}`, b ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) } : { cache: "no-store" });
    return { status: response.status, body: await response.json().catch(() => null) };
  }, body, query).catch(() => ({ status: 0, body: null }));
  const rowsOf = (state) => page.evaluate((s) => [...document.querySelectorAll(`[data-friends] [data-friend="${s}"]`)].map((row) => row.querySelector("[data-friend-name]")?.textContent ?? ""), state).catch(() => []);
  const wide = (root) => page.evaluate((r) => { const box = document.querySelector(r); if (!box) return ["없음"]; const limit = document.documentElement.clientWidth + 0.5; return [...box.querySelectorAll("*")].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > limit || b.left < -0.5); }).slice(0, 3).map((el) => String(el.className || el.tagName)); }, root).catch(() => ["검사 실패"]);
  const look = async (name, root) => { await check(page, `친구(${name} ${width})`, width); const out = await wide(root); if (out.length) say(`${name}에서 화면 폭을 넘는 것: ${out.join(", ")}`); };
  const waitRows = async (state, name, present) => { for (let i = 0; i < 40; i++) { if ((await rowsOf(state)).includes(name) === present) return true; await sleep(250); } return false; };
  const tokenOf = (href) => { try { return new URL(href, BASE).searchParams.get("invite") ?? ""; } catch { return ""; } };

  // 꺼져 있으면 — 사람 탭 그대로 · 친구 길 404 · 요청 화면 없음
  await login("syn-1", "/plan/people");
  await page.evaluate((c) => { document.cookie = `${c}=; path=/; max-age=0`; }, COOKIE).catch(() => undefined);
  await go("/plan/people");
  if (!(await until("[data-people]"))) return; // 합성 로그인이 없는 서버 — 이 규칙을 돌 수 없다
  if (await has("[data-friends]")) say("스위치가 꺼져 있는데 사람 탭에 친구 칸이 보여요");
  if ((await api(null)).status !== HTTP.none) say("스위치가 꺼져 있는데 친구 길이 열려 있어요");
  await go("/plan/people/add?invite=x"); await sleep(500);
  if (await has("[data-friend-add]")) say("스위치가 꺼져 있는데 친구 요청 화면이 열려요");

  await page.evaluate((c) => { document.cookie = `${c}=1; path=/; max-age=900`; }, COOKIE).catch(() => undefined);

  for (const [index, size] of [375, 412].entries()) {
    width = size;
    await page.setViewport({ width: size, height: 860, isMobile: true, hasTouch: true });
    await login("syn-1", "/plan/people");
    if (!(await until("[data-friends]"))) { say("시험 쿠키를 달아도 친구 칸이 없어요"); return; }
    await until("[data-friends][aria-busy=false]");
    await look("목록", "[data-friends]");

    // 초대 링크 — 시트에서 이름을 적고 만든다. 링크에 계정 값이 맨글로 없다
    await press("[data-friends-invite]");
    if (!(await until("[data-friends-invite-sheet]", 5000))) { say("[친구 초대 링크] 를 눌러도 시트가 열리지 않아요"); continue; }
    await type("[data-friends-invite-form] input[name=name]", "첫째");
    await press("[data-friends-invite-form] button[type=submit]");
    if (!(await until("[data-friends-invite-link]", 10000))) { say("[링크 만들기] 를 눌러도 링크가 나오지 않아요"); continue; }
    const mine = await page.evaluate(() => document.querySelector("[data-friends-invite-link]")?.value ?? "");
    if (!mine.includes("/plan/people/add?invite=") || /syn-|owner/.test(mine)) say(`초대 링크 모양이 이상해요(${mine.slice(0, 60)})`);
    await look("초대 시트", "[data-friends-invite-sheet]");
    await press("[data-friends-invite-scrim]"); await sleep(200);
    if (await has("[data-friends-invite-sheet]")) say("초대 시트가 막을 눌러도 닫히지 않아요");

    if (!index) {
      // 내 링크를 열면 — 까닭 한 줄, 요청 칸 없음
      await go(`/plan/people/add?invite=${encodeURIComponent(tokenOf(mine))}`);
      if (!(await until("[data-friend-add-error]", 10000)) || (await has("[data-friend-add-form]"))) say("내 초대 링크를 열었는데 '내 링크예요' 한 줄이 아니에요");
      else await look("내 링크", "[data-friend-add]");

      // 상대 링크를 열어 요청 → 보낸 요청 줄 → 취소
      await login(PEER, "/plan/people");
      const theirs = await api({ op: "invite", name: "둘째" });
      const peerToken = tokenOf(theirs.body?.href ?? "");
      await login("syn-1", `/plan/people/add?invite=${encodeURIComponent(peerToken)}`);
      if (!(await until("[data-friend-add-form]", 10000))) { say("상대 초대 링크를 열었는데 요청 칸이 없어요"); continue; }
      const shown = await page.evaluate(() => document.querySelector("[data-friend-add-name]")?.textContent ?? "");
      if (shown !== "둘째") say(`요청 화면에 보낸 사람 이름이 '${shown}' 이에요`);
      await look("요청 화면", "[data-friend-add]");
      await type("[data-friend-add-form] input[name=name]", "첫째");
      await press("[data-friend-add-send]");
      if (!(await until("[data-friend-add-state=sent]", 10000))) say("[친구 요청 보내기] 뒤 '보냈어요' 한 줄이 없어요");
      await press("[data-friend-add-back]");
      await until("[data-friends][aria-busy=false]");
      if (!(await waitRows("sent", "둘째", true))) say("요청을 보냈는데 사람 탭에 보낸 요청 줄이 없어요");
      await press('[data-friend="sent"] [data-friend-cancel]');
      if (!(await waitRows("sent", "둘째", false))) say("[요청 취소] 를 눌러도 보낸 요청 줄이 남아 있어요");

      // 상대가 내 링크로 요청 → 받은 요청 → 수락 → 친구
      await login(PEER, "/plan/people");
      const asked = await api({ op: "request", invite: tokenOf(mine), name: "둘째" });
      if (asked.status !== HTTP.ok) say(`상대가 내 링크로 요청을 못 보내요(${asked.status})`);
      await login("syn-1", "/plan/people");
      await until("[data-friends][aria-busy=false]");
      if (!(await waitRows("received", "둘째", true))) { say("상대가 요청했는데 받은 요청 줄이 없어요"); continue; }
      await look("받은 요청", "[data-friends]");
      await press('[data-friend="received"] [data-friend-accept]');
      if (!(await waitRows("friends", "둘째", true))) { say("[수락] 을 눌러도 친구 줄이 생기지 않아요"); continue; }

      // 가짜 요청 거절
      await page.evaluate(() => fetch("/api/dev/synthetic-friend-request?n=1", { method: "POST" })).catch(() => undefined);
      await go("/plan/people"); await until("[data-friends][aria-busy=false]");
      if (!(await waitRows("received", "시험 친구 1", true))) say("가짜 요청이 받은 요청 줄로 보이지 않아요");
      else { await press('[data-friend="received"] [data-friend-decline]'); if (!(await waitRows("received", "시험 친구 1", false))) say("[거절] 을 눌러도 받은 요청 줄이 남아 있어요"); }

      // 공개 범위 — 셋째 단계를 고르면 줄의 단계 이름이 그 이름으로
      await press('[data-friend="friends"]');
      if (!(await until("[data-friend-sheet]", 5000))) { say("친구 줄을 눌러도 시트가 열리지 않아요"); continue; }
      await look("친구 시트", "[data-friend-sheet]");
      const third = await page.evaluate(() => document.querySelector('[data-friend-sheet] [data-friend-level="3"] strong')?.textContent ?? "");
      await press('[data-friend-sheet] [data-friend-level="3"]');
      let picked = false;
      for (let i = 0; i < 40 && !picked; i++) { await sleep(250); picked = await page.evaluate(() => document.querySelector('[data-friend-sheet] [data-friend-level="3"]')?.getAttribute("aria-checked") === "true"); }
      if (!picked) say("공개 범위 셋째 단계를 눌러도 골라지지 않아요");
      const sub = await page.evaluate(() => document.querySelector('[data-friend="friends"]')?.textContent ?? "");
      if (!third || !sub.includes(third)) say(`친구 줄의 단계 이름이 고른 단계(${third})가 아니에요`);

      // 말하지 말 것 — 적고 저장하면 '저장했어요', 시트를 닫았다 열어도 그 글
      await type("[data-friend-brief-form] textarea", "가게 매출 이야기는 하지 마");
      await press("[data-friend-brief-save]");
      let saved = false;
      for (let i = 0; i < 40 && !saved; i++) { await sleep(250); saved = await page.evaluate(() => document.querySelector("[data-friend-brief-save]")?.textContent === "저장했어요"); }
      if (!saved) say("[저장] 을 눌러도 말하지 말 것이 저장되지 않아요");
      await press("[data-friend-scrim]"); await sleep(300);
      await press('[data-friend="friends"]');
      await until("[data-friend-sheet]", 5000);
      const kept = await page.evaluate(() => document.querySelector("[data-friend-brief-form] textarea")?.value ?? "");
      if (kept !== "가게 매출 이야기는 하지 마") say(`시트를 다시 열었는데 말하지 말 것이 '${kept}' 예요`);

      // 막기 — 확인 한 번 → 막은 사람 → 상대는 요청을 못 보낸다 → 풀기
      await press("[data-friend-sheet] [data-friend-block]");
      if (!(await until("[data-friend-sheet] [data-friend-block-confirm]", 5000))) { say("[이 사람 막기] 를 눌러도 확인이 없어요"); continue; }
      await press("[data-friend-sheet] [data-friend-block-confirm]");
      if (!(await waitRows("friends", "둘째", false))) say("막았는데 친구 줄이 남아 있어요");
      if (await has("[data-friend-sheet]")) say("막은 뒤에도 시트가 열려 있어요");
      await press("[data-friends-blocked-fold]");
      if (!(await waitRows("blocked", "둘째", true))) say("막은 사람 목록에 없어요");
      await look("막은 사람", "[data-friends]");
      await login(PEER, "/plan/people");
      const again = await api({ op: "request", invite: tokenOf(mine), name: "둘째" });
      if (again.status !== HTTP.blocked) say(`막힌 상대가 다시 요청할 수 있어요(${again.status})`);
      const peerList = await api(null);
      if ((peerList.body?.friends ?? []).some((row) => row.name === "첫째")) say("막은 뒤에도 상대 목록에 내 줄이 남아 있어요");
      await login("syn-1", "/plan/people");
      await until("[data-friends][aria-busy=false]");
      await press("[data-friends-blocked-fold]");
      await press('[data-friend="blocked"] [data-friend-unblock]');
      if (!(await waitRows("blocked", "둘째", false))) say("[막기 풀기] 를 눌러도 막은 사람 줄이 남아 있어요");
    } else {
      // 412 — 가짜 요청 수락 → 친구 시트 → 친구 끊기
      await page.evaluate(() => fetch("/api/dev/synthetic-friend-request?n=2", { method: "POST" })).catch(() => undefined);
      await go("/plan/people"); await until("[data-friends][aria-busy=false]");
      if (!(await waitRows("received", "시험 친구 2", true))) { say("가짜 요청이 받은 요청 줄로 보이지 않아요"); continue; }
      await look("받은 요청", "[data-friends]");
      await press('[data-friend="received"] [data-friend-accept]');
      if (!(await waitRows("friends", "시험 친구 2", true))) { say("[수락] 을 눌러도 친구 줄이 생기지 않아요"); continue; }
      await press('[data-friend="friends"]');
      if (!(await until("[data-friend-sheet]", 5000))) { say("친구 줄을 눌러도 시트가 열리지 않아요"); continue; }
      await look("친구 시트", "[data-friend-sheet]");
      await press("[data-friend-sheet] [data-friend-remove]");
      // 끊기는 한 번 묻는다 — 묻는 칸이 뜨고 친구 줄은 그대로, [끊기]를 눌러야 끊긴다
      if (!(await until("[data-friend-sheet] [data-friend-remove-ask]", 3000))) say("[친구 끊기] 가 묻지 않고 바로 끊었어요");
      await press("[data-friend-sheet] [data-friend-remove-confirm]");
      if (!(await waitRows("friends", "시험 친구 2", false))) say("[친구 끊기] 를 눌러도 친구 줄이 남아 있어요");
    }
  }
  await page.evaluate((c) => { document.cookie = `${c}=; path=/; max-age=0`; }, COOKIE).catch(() => undefined);
}
