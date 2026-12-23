/*
 * 글을 넣는 칸은 넣는 동안 보인다 — 아래 시트의 칸에 커서가 있으면, 그 칸은 시트의 보이는 자리(위 끝 ~ 아래에 붙은 단추 띠 위) 안에 온전히 놓인다.
 *   (2026-12-23 운영 앱에서 봄: 신청서의 휴대폰 칸에 커서를 두고 자판이 올라오자 아래에 붙은 [신청하기] 띠가 칸을 덮어, 치는 번호가 보이지 않았다.
 *    그전 규칙 apply-sheet-simple ⑦ 은 '서버가 잘못이라고 답한 칸'에 코드가 커서를 둘 때만 봤다 — 손님이 직접 누른 칸 · 자판이 올라와 시트가 줄어드는 때는 보지 않았다.)
 *   고치는 곳은 시트 부품 한 곳(components/talk-sheet.tsx — use-sheet-field-visible)이라 시트마다 따로 하지 않는다. 장면은 칸이 가장 많은 신청서 시트(사무실 · 세무사).
 *   ① 자판이 올라온 높이(화면 높이 − 자판)에서, 띠 밑에 놓여 있는 칸에 커서가 가면(브라우저가 시트를 움직이지 않는 focus — 손가락으로 누른 때와 같다) 칸이 띠 위로 올라온다
 *      — 그 갈래의 보이는 글 칸 모두(접힌 묶음을 다 펼친 상태)
 *   ② 커서를 먼저 두고 그 뒤에 자판이 올라와 시트가 줄어들어도(화면 높이가 줄어듦) 그 칸이 띠 위에 있다 — 맨 아래 글 칸
 *   가려졌는지는 자리(칸 아래 끝 ≤ 띠 위 끝 · 칸 위 끝 ≥ 시트 위 끝)와 그 자리를 실제로 눌렀을 때 닿는 것(칸 자신)으로 본다.
 *   자판 높이는 지어낸 값이 아니라 아이폰 한글 · 숫자 자판의 높이 어림(336)이고, 규칙은 값이 아니라 '가려지지 않는다'를 본다 — 더 낮은 화면(260 더 줄임)에서도 한 번 더 본다.
 *   서버 길(/api/apply)은 모두 가로챈다(시험 DB 를 건드리지 않는다).
 */
import { SCENES } from "./apply-sheet-simple.mjs";

const FULL = 812;
/** 자판이 올라온 화면 높이 둘 — 보통 자판 · 추천 줄까지 붙은 큰 자판 */
const KEYBOARD_VIEWS = [FULL - 336, FULL - 420];
const TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([disabled]), textarea:not([disabled])';

/** 커서가 있는 칸이 가려졌나 — 화면 안에서 읽는다 */
function readFocus() {
  const sheet = document.querySelector("[data-apply-sheet]"), field = document.activeElement;
  if (!sheet || !field || !sheet.contains(field)) return { focus: null };
  const box = sheet.getBoundingClientRect(), r = field.getBoundingClientRect();
  const bar = sheet.querySelector("[data-apply-submit]")?.parentElement?.getBoundingClientRect() ?? null;
  const hit = (y) => { const el = document.elementFromPoint((r.left + r.right) / 2, y); return Boolean(el) && (el === field || field.contains(el)); };
  return {
    focus: field.getAttribute("data-apply-field") ?? field.tagName.toLowerCase(),
    underBar: Boolean(bar) && r.bottom > bar.top + 0.5,
    aboveSheet: r.top < box.top - 0.5,
    belowView: r.bottom > innerHeight + 0.5,
    reached: hit(r.top + 2) && hit(r.bottom - 2),
    at: [Math.round(r.top), Math.round(r.bottom)], bar: bar ? Math.round(bar.top) : null, view: innerHeight,
  };
}

export default async function sheetFieldNotCovered({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  if (!SCENES.length) { violations.push(`${width}px · 시트의 글 칸 · 검사 못 함: 신청 장면이 없어요`); return; }
  const onRequest = (request) => {
    if (!/\/api\/apply(\?|$)/.test(request.url())) return void request.continue().catch(() => {});
    if (request.method() === "GET") return void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ request: null }) }).catch(() => {});
    return void request.respond({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "failed" } }) }).catch(() => {});
  };
  await page.setRequestInterception(true);
  page.on("request", onRequest);
  const view = (height) => page.setViewport({ width, height, isMobile: true, hasTouch: true });
  const told = (seen) => `칸 ${seen.at?.join("~")} · 띠 ${seen.bar} · 화면 높이 ${seen.view}`;
  const judge = (seen, bad, when) => {
    if (!seen.focus) return void bad(`${when} — 검사 못 함: 커서가 시트의 칸에 없어요`);
    if (seen.underBar) bad(`${when} — 커서를 둔 칸(${seen.focus})이 아래에 붙은 단추 띠에 가려요(${told(seen)})`);
    else if (seen.aboveSheet || seen.belowView) bad(`${when} — 커서를 둔 칸(${seen.focus})이 시트의 보이는 자리 밖이에요(${told(seen)})`);
    else if (!seen.reached) bad(`${when} — 커서를 둔 칸(${seen.focus}) 자리를 누르면 다른 것이 닿아요(${told(seen)})`);
  };
  try {
    for (const { scene, selector } of SCENES) {
      const bad = (text) => violations.push(`${width}px · 시트의 글 칸(${scene}) · ${text}`);
      await view(FULL);
      await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      const open = await page.waitForSelector(`${selector} [data-apply-open]:not(:disabled)`, { timeout: 20000 }).catch(() => null);
      if (!open) { bad("검사 못 함: /dev/talk-cards 에 신청 카드 장면이 없어요"); continue; }
      await open.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await sleep(120);
      await open.click();
      if (!(await page.waitForSelector("[data-apply-sheet] [data-apply-submit]", { timeout: 8000 }).catch(() => null))) { bad("[신청서 열기]를 눌러도 시트가 없어요"); continue; }
      await sleep(700);
      // 접힌 묶음을 다 펼친다 — 그 갈래의 글 칸 모두
      for (const fold of ["[data-apply-more]", "[data-apply-change]"]) {
        await page.evaluate((s) => { const el = document.querySelector(`[data-apply-sheet] ${s}`); if (el && el.getAttribute("aria-expanded") !== "true") el.click(); }, fold);
        await sleep(200);
      }
      const ids = await page.evaluate((typing) => [...document.querySelectorAll(`[data-apply-sheet] [data-apply-field]`)].filter((el) => el.matches(typing) && el.getClientRects().length > 0).map((el) => el.getAttribute("data-apply-field")), TYPING);
      if (!ids.length) { bad("검사 못 함: 시트에 글 칸이 없어요"); continue; }

      // ① 자판이 올라온 높이에서 — 띠 밑에 놓인 칸에 커서
      for (const height of KEYBOARD_VIEWS) {
        await view(height);
        await sleep(300);
        let under = 0;
        for (const id of ids) {
          const placed = await page.evaluate((id) => {
            const sheet = document.querySelector("[data-apply-sheet]"), field = sheet?.querySelector(`[data-apply-field="${id}"]`), bar = sheet?.querySelector("[data-apply-submit]")?.parentElement;
            if (!sheet || !field || !bar) return "없음";
            document.activeElement?.blur?.();
            // 칸의 아래 끝을 시트 아래 끝에 맞춘다 = 띠 바로 밑
            sheet.scrollTop += field.getBoundingClientRect().bottom - (sheet.getBoundingClientRect().bottom - 2);
            const under = field.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 0.5;
            // 손가락으로 누른 때처럼 — 브라우저가 시트를 움직여 주지 않는 커서
            field.focus({ preventScroll: true });
            return under ? "밑" : "위";
          }, id);
          if (placed === "없음") { bad(`검사 못 함: 칸(${id})을 찾지 못했어요`); continue; }
          if (placed === "밑") under++;
          // 맨 위 칸은 시트가 더 내려가지 않아 띠 밑으로 못 간다 — 그때도 가려지지 않았는지는 그대로 본다
          await sleep(350);
          judge(await page.evaluate(readFocus), bad, `자판이 올라온 화면(높이 ${height})에서 ${placed === "밑" ? "띠 밑에 있던 " : ""}칸(${id})에 커서`);
        }
        // 띠 밑에 놓아 본 칸이 하나도 없으면 이 규칙은 아무것도 보지 않은 것이다(빈 통과 막기)
        if (!under) bad(`검사 못 함: 자판이 올라온 화면(높이 ${height})에서 띠 밑에 놓을 수 있는 칸이 하나도 없었어요`);
      }

      // ② 커서를 먼저 두고 그 뒤에 자판이 올라온다 — 맨 아래 글 칸
      await view(FULL);
      await sleep(300);
      const last = ids[ids.length - 1];
      await page.evaluate((id) => { const field = document.querySelector(`[data-apply-sheet] [data-apply-field="${id}"]`); document.activeElement?.blur?.(); field?.scrollIntoView({ block: "end" }); field?.focus({ preventScroll: true }); }, last);
      await sleep(300);
      for (const height of KEYBOARD_VIEWS) {
        await view(height);
        await sleep(450);
        judge(await page.evaluate(readFocus), bad, `칸(${last})에 커서를 둔 뒤 자판이 올라옴(높이 ${height})`);
      }
      await page.keyboard.press("Escape").catch(() => {});
    }
  } finally {
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
    await view(FULL).catch(() => {});
  }
}
