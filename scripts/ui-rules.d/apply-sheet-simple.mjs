/*
 * 신청서 시트는 접힌 채로 한 화면이다(2026-12-22 사장님: 신청서가 복잡하고 과정이 어려워 보인다 — 그전 사무실 시트는 칸 12개 · 375 폭에서 2.3 화면) — 단위 규칙 scripts/apply-request.test.ts 2 · 3 · 13.
 *   장면: /dev/talk-cards 의 신청 카드(카드 종류 표 data/talk/card-text.json kinds.apply — 사무실 · 세무사)에서 [신청서 열기]. 휴대폰 폭 375 · 320.
 *   ① 접힌 처음 상태의 시트에는 스크롤이 없다(내용 높이 ≤ 보이는 높이) — 375×812 에서. 320 은 글 줄이 늘어 높이는 보지 않는다
 *   ② 접힌 상태에서 보이는 입력칸 = 칸 표(lib/apply/fields.ts)의 필수 칸 그대로(이름 · 휴대폰)
 *   ③ [더 적어 두기] · [바꾸기]는 누르면 펼치고(aria-expanded) 다시 누르면 접는다. 요약 상자의 칸 + 필수 칸 + 나머지 칸 = 그 갈래의 칸 표 전부(빠진 칸 · 두 번 나온 칸 없음)
 *   ④ [모두 동의] 한 번에 동의가 모두 체크 · 동의 하나를 풀면 그것만 풀리고 [모두 동의]도 풀린다(동의마다 따로) · [모두 동의]를 풀면 모두 풀린다
 *   ⑤ 동의 줄의 [보기]를 누르면 그 줄 아래에 자세한 글이 보이고, 다시 누르면 접힌다(동의 체크는 그대로)
 *   ⑥ 빈 채 [신청하기] → 필수 칸마다 잘못 표시 + 단추 위 안내 한 줄 · 첫 잘못 칸에 커서 · 서버로 가지 않는다
 *   ⑦ 필수 칸과 동의만으로 신청이 간다(동의는 하나씩의 값으로). 서버가 접힌 묶음 안 칸을 잘못이라고 답하면 그 묶음이 저절로 펼쳐지고 그 칸에 커서 — 아래에 붙은 단추에 가리지 않는다.
 *      그 칸이 단추 띠 바로 밑에 놓여 있던 때에도 같다(커서를 떼고 칸을 띠 밑으로 옮긴 뒤 한 번 더 낸다 — 크롬은 그 자리의 칸에 focus() 만 해서는 시트를 움직이지 않았다, 실측 2026-12-22)
 *   ⑧ 가로 넘침 없음(375 · 320) — 접힌 상태 · 다 펼친 상태 · 잘못 안내 상태
 *   서버 길(/api/apply)은 모두 가로챈다: 상태(GET)는 '아직 안 냄', 내기(POST)는 받은 글만 적어 두고 이 규칙이 답한다(시험 DB 를 건드리지 않는다 · 넣는 이름 · 번호는 지어낸 값).
 */
import { readFileSync } from "node:fs";
import { appValues } from "../ui-rules-app-value.mjs";

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
/** 신청 카드 장면 — 카드 종류 표 그대로('card:apply-office' → [data-card-fixture="apply-office"]) */
export const SCENES = (TABLE.kinds.apply ?? []).map((scene) => { const [attr, value = ""] = scene.split(":"); return { scene, selector: `[data-${attr}-fixture="${value}"]` }; });
/** 필수 칸에 넣는 지어낸 값 — 칸 모양마다 */
const SAMPLE = { text: "김오늘", tel: "010-0000-0000", mail: "a@example.com" };
let app;
/** 칸 표 · 동의 표 — 앱(lib/apply/fields.ts)이 내보낸 그대로(앱 코드를 글로 읽지 않는다 — scripts/ui-rules-app-value.mjs) */
export const appTable = () => (app ??= appValues("lib/apply/fields.ts", ["APPLY_FIELDS", "APPLY_CONSENTS"]));
const ids = (list) => list.map((field) => field.id);
const same = (a, b) => a.length === b.length && a.every((value, at) => value === b[at]);

/** 브라우저 안에서 — 열린 신청서 시트의 지금 모습(없으면 null) */
function read() {
  const sheet = document.querySelector("[data-apply-sheet]");
  if (!sheet) return null;
  const seen = (el) => { if (typeof el.checkVisibility === "function" && !el.checkVisibility({ visibilityProperty: true })) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const fieldIds = (selector) => [...sheet.querySelectorAll(selector)].filter(seen).map((el) => el.getAttribute("data-apply-field"));
  const box = sheet.getBoundingClientRect(), bar = sheet.querySelector("[data-apply-submit]")?.parentElement?.getBoundingClientRect() ?? null;
  const name = (el) => `${el.tagName.toLowerCase()} '${(el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 20)}'`;
  const left = Math.max(box.left, 0), right = Math.min(box.right, innerWidth);
  const wide = [...sheet.querySelectorAll("*")].filter(seen).filter((el) => { const r = el.getBoundingClientRect(); return r.right > right + 0.5 || r.left < left - 0.5; }).map(name);
  const focus = document.activeElement?.closest?.("[data-apply-field]") ?? null, focusBox = focus?.getBoundingClientRect() ?? null;
  return {
    content: sheet.scrollHeight, visible: sheet.clientHeight, view: [innerWidth, innerHeight],
    fields: fieldIds("[data-apply-field]"),
    known: fieldIds('[data-apply-group="known"] [data-apply-field]'), must: fieldIds('[data-apply-group="must"] [data-apply-field]'), more: fieldIds('[data-apply-group="more"] [data-apply-field]'),
    moreOpen: sheet.querySelector("[data-apply-more]")?.getAttribute("aria-expanded") ?? null,
    changeOpen: sheet.querySelector("[data-apply-change]")?.getAttribute("aria-expanded") ?? null,
    all: sheet.querySelector("[data-apply-consent-all]")?.checked ?? null,
    consents: Object.fromEntries([...sheet.querySelectorAll("[data-apply-consent]")].map((el) => [el.getAttribute("data-apply-consent"), el.checked])),
    // 자세한 글 — 보이면 그 줄(체크 줄) 아래인지
    details: Object.fromEntries([...sheet.querySelectorAll("[data-apply-consent-detail]")].map((el) => {
      const row = el.closest("details")?.parentElement?.querySelector("label")?.getBoundingClientRect(), r = el.getBoundingClientRect();
      return [el.getAttribute("data-apply-consent-detail"), seen(el) && el.textContent.trim() ? { below: Boolean(row) && r.top >= row.bottom - 1 } : null];
    })),
    invalid: fieldIds('[data-apply-field][aria-invalid="true"]'),
    why: (sheet.querySelector("[data-apply-why]")?.textContent ?? "").trim(),
    focus: focus?.getAttribute("data-apply-field") ?? null,
    // 커서를 둔 칸이 시트의 보이는 자리(위 끝 ~ 아래에 붙은 단추 띠 위) 안인지
    focusHidden: focusBox && bar ? focusBox.bottom > bar.top + 0.5 || focusBox.top < box.top - 0.5 : null,
    over: document.scrollingElement.scrollWidth - innerWidth, sheetOver: sheet.scrollWidth - sheet.clientWidth, wide,
  };
}

/** 손님처럼 누른다 — 보이는 자리 가운데로 옮기고 그 자리를 누른다(다른 것이 덮고 있으면 눌리지 않는다). 없으면 false */
async function press(page, selector, sleep) {
  const handle = await page.$(selector);
  if (!handle) return false;
  await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await sleep(120);
  await handle.click();
  await sleep(250);
  return true;
}

export default async function applySheetSimple({ page, BASE, width, mobile, check, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  let table;
  try { table = appTable(); } catch (error) { violations.push(`${width}px · 신청서 시트 · 검사 못 함: 칸 표를 못 읽음 — ${String(error?.message ?? error).slice(0, 120)}`); return; }
  if (!SCENES.length) { violations.push(`${width}px · 신청서 시트 · 검사 못 함: 카드 종류 표(data/talk/card-text.json kinds.apply)에 신청 장면이 없어요`); return; }
  const names = table.APPLY_CONSENTS;
  const posts = [];
  let reply = null;
  const onRequest = (request) => {
    if (!/\/api\/apply(\?|$)/.test(request.url())) return void request.continue().catch(() => {});
    if (request.method() === "GET") return void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ request: null }) }).catch(() => {});
    posts.push(request.postData() ?? "");
    return void request.respond({ status: 400, contentType: "application/json", body: JSON.stringify(reply ?? { ok: false, error: { code: "failed" } }) }).catch(() => {});
  };
  await page.setRequestInterception(true);
  page.on("request", onRequest);
  const state = () => page.evaluate(read);
  const SHEET = "[data-apply-sheet]", ALL = `${SHEET} label:has([data-apply-consent-all])`;
  try {
    for (const at of [width, 320]) {
      if (at !== width) await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
      for (const { scene, selector } of SCENES) {
        const bad = (text) => violations.push(`${at}px · 신청서 시트(${scene}) · ${text}`);
        const overflow = (now, when) => {
          if (now.over > 1 || now.sheetOver > 1) bad(`${when} — 가로 넘침(화면 ${now.over}px · 시트 ${now.sheetOver}px)`);
          if (now.wide.length) bad(`${when} — 시트 밖으로 나간 것: ${now.wide.slice(0, 4).join(" · ")}`);
        };
        posts.length = 0; reply = null;
        await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
        const open = `${selector} [data-apply-open]:not(:disabled)`;
        if (!(await page.waitForSelector(open, { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 신청 카드 장면이 없어요"); continue; }
        const kind = await page.evaluate((host) => document.querySelector(`${host} [data-apply-kind]`)?.getAttribute("data-apply-kind") ?? "", selector);
        const fields = table.APPLY_FIELDS.filter((field) => field.kinds.includes(kind));
        const must = fields.filter((field) => field.required.includes(kind));
        if (!fields.length || !must.length) { bad(`검사 못 함: 칸 표에 '${kind}' 갈래의 칸 · 필수 칸이 없어요`); continue; }
        await press(page, open, sleep);
        if (!(await page.waitForSelector(`${SHEET} [data-apply-submit]`, { timeout: 8000 }).catch(() => null))) { bad("[신청서 열기]를 눌러도 시트가 없어요"); continue; }
        // 올라오는 움직임(0.48초)이 끝난 뒤에 잰다
        await sleep(700);

        // ① · ② 접힌 처음 상태
        const first = await state();
        if (!first) { bad("검사 못 함: 열린 시트를 읽지 못했어요"); continue; }
        if (at === width && first.content > first.visible + 1) bad(`접힌 시트에 스크롤이 있어요 — 내용 높이 ${first.content} > 보이는 높이 ${first.visible}(화면 ${first.view.join("×")})`);
        if (!same(first.fields, ids(must))) bad(`접힌 상태에서 보이는 입력칸 [${first.fields.join(", ")}] ≠ 필수 칸 [${ids(must).join(", ")}]`);
        if (first.moreOpen === "true" || first.changeOpen === "true") bad("접는 묶음이 처음부터 펼쳐져 있어요");
        overflow(first, "접힌 상태");
        await check(page, `신청서 시트(${scene})`, at);

        // ③ 펼치기 · 접기 — 세 묶음이 칸 표 전부
        let more = [];
        if (first.moreOpen !== null) {
          await press(page, `${SHEET} [data-apply-more]`, sleep);
          const now = await state();
          more = now?.more ?? [];
          if (now?.moreOpen !== "true" || !more.length) bad("[더 적어 두기]를 눌러도 나머지 칸이 보이지 않아요");
        }
        if (first.changeOpen !== null) {
          await press(page, `${SHEET} [data-apply-change]`, sleep);
          const now = await state();
          if (now?.changeOpen !== "true" || !now.known.length) bad("[바꾸기]를 눌러도 채운 칸이 입력칸으로 펼쳐지지 않아요");
        }
        const whole = await state();
        if (!whole) { bad("펼치는 동안 시트가 닫혔어요"); continue; }
        const shown = [...whole.known, ...whole.must, ...whole.more];
        if (!same([...shown].sort(), ids(fields).sort())) bad(`다 펼친 시트의 칸 [${shown.join(", ")}] ≠ 칸 표 [${ids(fields).join(", ")}](빠졌거나 두 번 나온 칸)`);
        overflow(whole, "다 펼친 상태");
        await check(page, `신청서 시트(${scene} · 다 펼침)`, at);
        if (first.changeOpen !== null) await press(page, `${SHEET} [data-apply-change]`, sleep);
        if (first.moreOpen !== null) await press(page, `${SHEET} [data-apply-more]`, sleep);
        const folded = await state();
        if (!folded || !same(folded.fields, ids(must)) || folded.moreOpen === "true" || folded.changeOpen === "true") bad(`다시 눌러도 접히지 않아요 — 보이는 입력칸 [${folded?.fields.join(", ") ?? "시트 없음"}]`);

        // ④ 동의 — 모두 한 번에 · 하나씩 따로
        const label = (name) => `${SHEET} label:has([data-apply-consent="${name}"])`;
        const checked = (now) => names.filter((name) => now?.consents[name]);
        if (!same(Object.keys(first.consents), names)) bad(`동의 체크 [${Object.keys(first.consents).join(", ")}] ≠ 동의 표 [${names.join(", ")}]`);
        if (first.all !== false || checked(first).length) bad("처음부터 체크된 동의가 있어요");
        if (!(await press(page, ALL, sleep))) bad("[모두 동의] 줄이 없어요");
        let now = await state();
        if (now?.all !== true || checked(now).length !== names.length) bad(`[모두 동의]를 눌러도 동의가 모두 체크되지 않아요(체크: ${checked(now).join(", ") || "없음"})`);
        for (const name of names) {
          await press(page, label(name), sleep);
          now = await state();
          if (now?.consents[name] !== false || checked(now).length !== names.length - 1) bad(`동의 '${name}' 하나만 풀리지 않아요(체크: ${checked(now).join(", ") || "없음"})`);
          if (now?.all !== false) bad(`동의 '${name}'를 풀었는데 [모두 동의]가 체크돼 있어요`);
          await press(page, label(name), sleep);
          now = await state();
          if (now?.all !== true || checked(now).length !== names.length) bad(`동의 '${name}'를 다시 체크해도 모두 체크 상태로 돌아오지 않아요`);
        }
        await press(page, ALL, sleep);
        now = await state();
        if (now?.all !== false || checked(now).length) bad("[모두 동의]를 풀어도 체크가 남아요");

        // ⑤ [보기] — 그 줄 아래에 자세한 글
        for (const name of names) {
          const view = `${SHEET} [data-apply-consent-view="${name}"]`;
          if (first.details[name]) bad(`동의 '${name}'의 자세한 글이 처음부터 펼쳐져 있어요`);
          if (!(await press(page, view, sleep))) { bad(`동의 '${name}' 줄에 [보기]가 없어요`); continue; }
          now = await state();
          if (!now?.details[name]) bad(`[보기]를 눌러도 동의 '${name}'의 자세한 글이 보이지 않아요`);
          else if (!now.details[name].below) bad(`동의 '${name}'의 자세한 글이 그 줄 아래가 아니에요`);
          if (now) overflow(now, `[보기](${name}) 펼친 상태`);
          await press(page, view, sleep);
          now = await state();
          if (now?.details[name]) bad(`[보기]를 다시 눌러도 동의 '${name}'의 자세한 글이 접히지 않아요`);
          if (checked(now).length) bad(`[보기](${name})를 눌렀는데 동의가 체크됐어요`);
        }

        // ⑥ 빈 채 [신청하기]
        await press(page, `${SHEET} [data-apply-submit]`, sleep);
        now = await state();
        if (!now) { bad("빈 채 [신청하기]에 시트가 닫혔어요"); continue; }
        if (!same(now.invalid, ids(must))) bad(`빈 채 [신청하기] — 잘못 표시된 칸 [${now.invalid.join(", ")}] ≠ 필수 칸 [${ids(must).join(", ")}]`);
        if (!now.why) bad("빈 채 [신청하기] — 단추 위 안내 한 줄이 없어요");
        if (now.focus !== must[0].id) bad(`빈 채 [신청하기] — 커서가 첫 잘못 칸(${must[0].id})이 아니라 ${now.focus ?? "칸 밖"}에 있어요`);
        if (posts.length) bad("빈 채 [신청하기]가 서버로 갔어요");
        overflow(now, "잘못 안내 상태");

        // ⑦ 필수 칸과 동의만으로 신청이 간다 · 서버가 접힌 칸을 잘못이라고 답하면 펼치고 커서
        const noSample = must.find((field) => !SAMPLE[field.type]);
        if (noSample) { bad(`검사 못 함: 필수 칸 '${noSample.id}'(${noSample.type})에 넣을 지어낸 값이 없어요`); continue; }
        for (const field of must) await page.type(`${SHEET} [data-apply-field="${field.id}"]`, SAMPLE[field.type]);
        await press(page, ALL, sleep);
        const target = fields.find((field) => field.id === more.at(-1));
        reply = target ? { ok: false, error: { code: "fields", fields: { [target.id]: target.type === "select" ? "option" : "length" } } } : null;
        // 서버로 간 신청 수는 이 규칙이 (낼 수 있는 상태에서) [신청하기]를 누른 수와 같아야 한다 — 누를 때마다 센다
        let pressed = 0;
        await press(page, `${SHEET} [data-apply-submit]`, sleep);
        pressed += 1;
        await sleep(500);
        now = await state();
        if (posts.length !== pressed) bad(`필수 칸과 동의만 채우고 [신청하기] — 서버로 간 신청 ${posts.length}건 ≠ 누른 ${pressed}번`);
        else {
          let sent = null;
          try { sent = JSON.parse(posts[0]); } catch { /* 아래에서 위반으로 */ }
          const agreed = sent?.consents ?? {};
          if (!same(Object.keys(agreed).sort(), [...names].sort()) || names.some((name) => agreed[name] !== true)) bad(`서버로 간 동의가 동의마다의 값이 아니에요(${JSON.stringify(agreed)})`);
          if (must.some((field) => !sent?.values?.[field.id])) bad("서버로 간 신청에 필수 칸 값이 없어요");
        }
        if (target) {
          if (!now) bad("서버가 칸을 잘못이라고 답했는데 시트가 닫혔어요");
          else {
            if (now.moreOpen !== "true" || !now.invalid.includes(target.id)) bad(`서버가 접힌 칸(${target.id})을 잘못이라고 답했는데 [더 적어 두기]가 펼쳐지지 않았어요`);
            if (now.focus !== target.id) bad(`서버가 잘못이라고 답한 칸(${target.id})에 커서가 없어요(지금: ${now.focus ?? "칸 밖"})`);
            else if (now.focusHidden) bad(`커서를 둔 칸(${target.id})이 아래에 붙은 단추에 가려요`);
            // 그 칸이 아래에 붙은 단추 띠 밑에 놓여 있었어도 — 커서를 떼고 칸을 띠 밑으로 옮겨 둔 뒤 다시 낸다(focus() 만으로는 가려진 채 남던 자리)
            const under = await page.evaluate((id) => {
              const sheet = document.querySelector("[data-apply-sheet]"), field = sheet?.querySelector(`[data-apply-field="${id}"]`), bar = sheet?.querySelector("[data-apply-submit]")?.parentElement;
              if (!sheet || !field || !bar) return false;
              document.activeElement?.blur?.();
              sheet.scrollTop += field.getBoundingClientRect().bottom - (sheet.getBoundingClientRect().bottom - 2);
              return field.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 0.5;
            }, target.id);
            if (!under) bad(`검사 못 함: 잘못 칸(${target.id})을 단추 띠 밑으로 옮기지 못했어요`);
            else {
              // 단추는 이미 보인다 — 시트를 다시 움직이지 않고 그 자리에서 누른다
              await (await page.$(`${SHEET} [data-apply-submit]`))?.click();
              pressed += 1;
              await sleep(700);
              now = await state();
              if (posts.length !== pressed) bad(`다시 [신청하기] — 서버로 간 신청 ${posts.length}건 ≠ 누른 ${pressed}번`);
              if (now?.focus !== target.id) bad(`다시 [신청하기] — 서버가 잘못이라고 답한 칸(${target.id})에 커서가 없어요(지금: ${now?.focus ?? "칸 밖"})`);
              else if (now.focusHidden) bad(`단추 띠 밑에 놓여 있던 칸(${target.id})에 커서를 뒀는데 그대로 가려 있어요`);
            }
          }
        }
        await page.keyboard.press("Escape").catch(() => {});
      }
    }
  } finally {
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
    await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
  }
}
