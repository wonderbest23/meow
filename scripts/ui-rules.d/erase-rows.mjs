/*
 * 내 설정 '지우기' 줄(대화 기록 · 지난 제안) — 375 · 1440(틀 안). 줄을 누르면 확인 창이 한 번 묻고, [취소]는 아무것도 지우지 않으며,
 * [지우기]를 눌러야 DELETE 한 번. 창 치수는 실측 3-8(가운데 316 · r33 · 단추 45 · 지우는 쪽 빨강). 시험 DB 를 건드리지 않게 두 길은 가로채 답한다.
 * 지우는 요청은 이 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 머리줄에 싣는다 — 주소에는 싣지 않는다(로그인이 바뀐 줄 모르는 옛 화면이 지금 계정의 기록을 지우지 않게 · scripts/rule-device-talk-owner.test.ts 규칙 6).
 * 규칙 표: lib/prefs/erase-rows.ts · 단위 시험: scripts/erase-rows.test.ts
 */
import { CORNER } from "../../lib/look/editorial.mjs";
/** 화면이 주인을 싣는 머리줄 — lib/talk/device-owner.ts TALK_OWNER_HEADER 와 같다(규칙 시험이 본다) */
const OWNER_HEADER = "x-talk-owner";

export default async function eraseRows({ page, BASE, width, check, violations, sleep }) {
  // 누르기는 손잡이로 — 1440 은 휴대폰 틀 안이라 맨 위 화면의 click 으로는 틀 안 단추에 닿지 않는다($ 는 틀 안을 본다)
  const tap = async (selector) => { const handle = await page.$(selector); if (!handle) throw new Error(`없음: ${selector}`); await handle.click(); };
  const deletes = [];
  await page.setRequestInterception(true);
  const onRequest = (request) => {
    const url = request.url();
    if (url.includes("/api/account/erase-options")) return request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ talk: true, offers: true }) });
    if (request.method() === "DELETE" && (url.includes("/api/talk/history") || url.includes("/api/talk/offers"))) { deletes.push({ url, owner: request.headers()[OWNER_HEADER] ?? null }); return request.respond({ status: 200, contentType: "application/json", body: "{}" }); }
    return request.continue();
  };
  page.on("request", onRequest);
  try {
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    // 이 화면의 주인 — 서버가 지금 계정에 주는 값(화면이 받는 값과 같다)
    const account = await page.evaluate(`fetch("/api/plan/state", { cache: "no-store" }).then(r => r.json()).then(b => b.accountKey ?? null)`).catch(() => null);
    if (!account) violations.push(`${width}px · 내 설정 · 검사 못 함: 지금 계정 값을 읽지 못했어요`);
    for (const kind of ["talk", "offers"]) {
      const row = `[data-my-section=privacy] [data-my-erase=${kind}]`;
      if (!(await page.waitForSelector(row, { timeout: 10000 }).then(() => true).catch(() => false))) { violations.push(`${width}px · 내 설정 · '${kind}' 지우기 줄이 없어요`); continue; }
      await tap(row);
      await sleep(250);
      const ask = await page.evaluate(() => {
        const box = document.querySelector("[data-my-erase-ask]");
        if (!box) return null;
        const s = getComputedStyle(box), r = box.getBoundingClientRect();
        const yes = box.querySelector("[data-my-erase-yes]"), no = box.querySelector("[data-my-erase-cancel]");
        return { w: r.width, radius: s.borderTopLeftRadius, text: box.textContent ?? "", yesColor: yes && getComputedStyle(yes).color, yesH: yes?.getBoundingClientRect().height, noH: no?.getBoundingClientRect().height, focus: document.activeElement === no };
      });
      if (!ask) { violations.push(`${width}px · 내 설정 · '${kind}' 줄을 눌러도 확인 창이 없어요`); continue; }
      if (ask.w > 316.5) violations.push(`${width}px · 지우기 확인 창 폭 ${ask.w}(실측 316 이하)`);
      if (ask.radius !== CORNER) violations.push(`${width}px · 지우기 확인 창 반지름 ${ask.radius}(실측 33px)`);
      if (Math.round(ask.yesH ?? 0) !== 45 || Math.round(ask.noH ?? 0) !== 45) violations.push(`${width}px · 지우기 확인 창 단추 높이 ${ask.yesH}/${ask.noH}(실측 45)`);
      if (ask.yesColor !== "rgb(255, 0, 0)") violations.push(`${width}px · [지우기] 글 색 ${ask.yesColor}(실측 #FF0000)`);
      if (!/되돌릴 수 없어요/.test(ask.text)) violations.push(`${width}px · 지우기 확인 창에 '되돌릴 수 없어요'가 없어요`);
      if (!ask.focus) violations.push(`${width}px · 지우기 확인 창의 첫 초점이 [취소]가 아니에요`);
      await check(page, `내 설정 · 지우기 확인(${kind})`, width);
      // 취소 — 아무것도 지우지 않는다
      await tap("[data-my-erase-cancel]");
      await sleep(200);
      if (await page.$("[data-my-erase-ask]")) violations.push(`${width}px · [취소]를 눌러도 확인 창이 닫히지 않아요`);
      if (deletes.length) violations.push(`${width}px · [취소]인데 지우는 요청이 갔어요`);
      // 지우기 — 다시 열고 [지우기]
      await tap(row);
      await sleep(200);
      await tap("[data-my-erase-yes]");
      await sleep(400);
      if (deletes.length !== 1) violations.push(`${width}px · [지우기]에 지우는 요청이 ${deletes.length}번(1번이어야)`);
      else if (account) {
        if (deletes[0].owner !== account) violations.push(`${width}px · '${kind}' 지우는 요청이 이 화면의 주인을 싣지 않았어요`);
        if (deletes[0].url.includes(account)) violations.push(`${width}px · '${kind}' 지우는 요청이 주인을 주소에 실었어요`);
      }
      if (!(await page.$(`${row} [data-my-erase-note]`))) violations.push(`${width}px · 지운 뒤 줄에 '지웠어요'가 없어요`);
      deletes.length = 0;
    }
    await check(page, "내 설정 · 지우기 줄", width);
  } finally {
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
  }
}
