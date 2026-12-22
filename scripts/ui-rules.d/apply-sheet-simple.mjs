/*
 * 신청서 시트는 접힌 채로 한 화면이다(2026-12-22 사장님: 신청서가 복잡하고 과정이 어려워 보인다 — 그전 사무실 시트는 칸 12개 · 375 폭에서 2.3 화면) — 단위 규칙 scripts/apply-request.test.ts 2 · 3 · 13.
 *   장면: /dev/talk-cards 의 신청 카드(카드 종류 표 data/talk/card-text.json kinds.apply — 사무실 · 세무사)에서 [신청서 열기]. 휴대폰 폭 375 · 320.
 *   ① 접힌 처음 상태의 시트에는 스크롤이 없다(내용 높이 ≤ 보이는 높이) — 375×812 에서. 320 은 글 줄이 늘어 높이는 보지 않는다
 *   ② 접힌 상태에서 보이는 입력칸 = 칸 표(lib/apply/fields.ts)의 필수 칸 그대로(이름 · 휴대폰)
 *   ③ [더 적어 두기] · [바꾸기]는 누르면 펼치고(aria-expanded) 다시 누르면 접는다. 요약 상자의 칸 + 필수 칸 + 나머지 칸 = 그 갈래의 칸 표 전부(빠진 칸 · 두 번 나온 칸 없음)
 *   ④ [모두 동의] 한 번에 동의가 모두 체크 · [보기]를 펴서 동의 하나를 풀면 그것만 풀리고 [모두 동의]도 풀린다(동의마다 따로) · [모두 동의]를 풀면 모두 풀린다
 *   ⑤ [보기]를 누르면 [모두 동의] 줄 아래에 동의마다의 체크 줄과 자세한 글이 보이고, 다시 누르면 접힌다(동의 체크는 그대로)
 *   ⑥ 빈 채 [신청하기] → 잘못 표시는 문장이 아니라 꼬리표다(2026-12-22 사장님: "꼭 넣어주세요가 아니라 필수 … 두 번이나 뜨는 게 난잡 … 동의 아래에는 왜 또 경고가 뜨는 거야") —
 *      필수 칸마다 칸 이름 옆에 꼬리표 하나(칸 아래 글 없음) · 빠진 동의도 같은 꼬리표로 한 번에 · 단추 위에 같은 말을 또 하지 않는다 · 폼이 밀리지 않는다(내용 높이 그대로) ·
 *      첫 잘못 칸에 커서 · 서버로 가지 않는다 · 확인 걸음으로 넘어가지 않는다
 *   ⑦ 필수 칸과 동의만으로 신청이 간다([신청하기] → 확인 걸음의 [확인] · 동의는 하나씩의 값으로). 서버가 접힌 묶음 안 칸을 잘못이라고 답하면 폼으로 돌아와 그 묶음이 저절로 펼쳐지고 그 칸에 커서 — 아래에 붙은 단추에 가리지 않는다.
 *      그 칸이 단추 띠 바로 밑에 놓여 있던 때에도 같다(커서를 떼고 칸을 띠 밑으로 옮긴 뒤 한 번 더 낸다 — 크롬은 그 자리의 칸에 focus() 만 해서는 시트를 움직이지 않았다, 실측 2026-12-22)
 *   ⑧ 가로 넘침 없음(375 · 320) — 접힌 상태 · 다 펼친 상태 · 잘못 안내 상태
 *   ⑨ 누르는 것(모두 동의 · [보기] · 접는 묶음 머리 · 펼친 동의 줄)은 모두 누르는 크기 이상 — 측정값 표(lib/measured/registry.json)의 누르는 크기.
 *      [신청하기]는 앱 어디서나 같은 알약 단추(components/talk-pill.tsx)라 여기서 재지 않는다
 *      (2026-12-22 다른 모델 대조: 동의 줄 높이 22~24 · [보기] 40×28 — 지역 칩 · 시트 줄은 규칙으로 지키면서 동의만 빠져 있었다)
 *   ⑩ 접힌 처음 상태에서 동의는 한 묶음 한 줄 — 보이는 체크는 [모두 동의] 하나, [보기]도 하나(동의마다의 체크 줄 · 자세한 글은 그 안).
 *      접힌 동의 묶음의 높이 ≤ 필수 입력칸 하나(이름표 + 칸)의 높이 — 375 에서
 *      (2026-12-22 사장님: 한 번에 모두 동의하게 해야 하는데 동의가 너무 많은 자리를 차지한다 — 그전에는 줄 셋 · 150 안팎)
 *   ⑪ 폼(입력 화면)에는 안내 잔글이 없다 — 동의 줄 다음이 바로 [신청하기]. 안내는 [신청하기]를 누른 뒤의 확인 걸음에만 있다
 *      (2026-12-22 사장님: 저런 문구는 신청하기를 누르면 확인 단추에 있어야지 · 쓸데없이 텍스트가 많다 — 그전에는 동의 아래 옅은 글이 한 줄 ~ 네 줄 쌓였다)
 *   ⑫ 확인 걸음 — 필수 칸과 동의를 채우고 [신청하기]를 누르면 서버로 가지 않고 확인 걸음이 보인다: 안내 문단(문단마다 한 문장 한 줄 — 375) · 입력칸 없음 ·
 *      [뒤로] · [확인] 하나씩(누르는 크기 이상) · 스크롤 없음(375). [뒤로]를 누르면 넣은 값 · 동의가 그대로인 폼으로 돌아온다. 서버로 가는 것은 [확인]뿐
 *   ⑬ 꼴이 틀린 칸(휴대폰)은 그 칸 이름 옆 꼬리표로 — 필수와 다른 글 · 칸 아래 글 없음. 칸은 다 채우고 동의만 빠진 채 [신청하기] → 꼬리표는 동의 줄에 하나 · 커서는 [모두 동의] ·
 *      단추 위 한 줄 없음 · 서버로 가지 않는다 · 동의를 누르면 꼬리표가 사라진다. 서버가 칸을 잘못이라고 답했을 때도 단추 위에 또 말하지 않는다
 *   ⑭ 서버가 거절하면 폼에 보이는 까닭이 늘 하나 이상이다(꼬리표 아니면 단추 위 한 줄 · 표 lib/apply/refusal.ts — 단위 규칙 scripts/apply-request.test.ts 15).
 *      꼬리표를 붙일 자리가 없는 거절(이 시트에 없는 칸을 잘못이라고 답함 — 앱과 서버의 칸 표가 배포 사이에 어긋난 때 · 이 시트의 칸에 앱이 모르는 잘못 종류를 답함 — 꼬리표에 넣을 글이 없다 ·
 *      동의를 다 했는데 동의가 빠졌다고 답함 · 하루 한도 · 받지 못함)은 단추 위 한 줄로 — 폼으로 돌아와 있고, 붙을 자리 없는 꼬리표 · 글 없는 꼬리표는 뜨지 않는다.
 *      보이는 까닭 = 글이 있는 꼬리표 · 단추 위 한 줄(빈 꼬리표는 세지 않는다). 새로 연 시트에서 잰다(앞 장면의 꼬리표가 남아 있으면 셀 수 없다)
 *      (2026-12-22 다른 모델 대조: 이 시트에 없는 칸을 잘못이라고 답하면 꼬리표도 한 줄도 없이 폼으로 튕겨 나왔다)
 *   ⑮ 실패 까닭은 손님이 보기 전에는 사라지지 않는다 — [확인]을 누르고 답이 오기 전에 시트를 닫아도(Esc · 막), 다시 열면 단추 위에 그 한 줄이 보인다. 닫아 둔 시트가 저절로 다시 열리지는 않는다
 *      (2026-12-22 다른 모델 대조: [신청서 열기]가 그 한 줄을 지워, 닫힌 동안 온 실패는 까닭 없이 사라졌다). 이 규칙이 답을 붙잡아 두었다가 시트를 닫은 뒤에 보낸다
 *      그 줄을 본 손님이 시트를 닫으면 지운다 — 닫았다 다시 열었을 때 한 번 본 까닭이 또 뜨지 않는다
 *      ⑭ · ⑮ 는 눌러 보는 규칙이라 폭 하나(375)에서만 돈다
 *   서버 길(/api/apply)은 모두 가로챈다: 상태(GET)는 '아직 안 냄', 내기(POST)는 받은 글만 적어 두고 이 규칙이 답한다(시험 DB 를 건드리지 않는다 · 넣는 이름 · 번호는 지어낸 값).
 */
import { readFileSync } from "node:fs";
import { appValues } from "../ui-rules-app-value.mjs";
import { mv } from "../../lib/measured/index.mjs";

/** 누르는 크기 — 측정값 표 한 곳에서(숫자를 여기 적지 않는다) */
const TOUCH = mv("mv5/subScreen.back");

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
/** 신청 카드 장면 — 카드 종류 표 그대로('card:apply-office' → [data-card-fixture="apply-office"]) */
export const SCENES = (TABLE.kinds.apply ?? []).map((scene) => { const [attr, value = ""] = scene.split(":"); return { scene, selector: `[data-${attr}-fixture="${value}"]` }; });
/** 필수 칸에 넣는 지어낸 값 — 칸 모양마다 */
const SAMPLE = { text: "김오늘", tel: "010-0000-0000", mail: "a@example.com" };
// 잘못 표시(꼬리표) — 글자 수 위(단위 규칙 scripts/apply-request.test.ts 14 의 한국어 위와 같다) · 문장 끝 꼴 · 꼴이 틀린 휴대폰 값(지어낸 값)
const TAG_MAX = 24;
const TAG_SENTENCE = /(세요|어요|아요|해요|예요|이에요|니다)$|[.!]$/;
const WRONG_PHONE = "12";
/** 어느 갈래의 칸 표에도 없는 지어낸 칸 이름 — 서버가 이 칸을 잘못이라고 답하면 꼬리표를 붙일 곳이 없다 */
const OUTSIDE = "__not_in_this_sheet__";
/** 앱이 모르는 지어낸 잘못 종류 — 서버가 이 종류로 답하면 꼬리표에 넣을 글이 없다(apply.err.<종류> 없음 · 단위 규칙 scripts/apply-request.test.ts 15 가 글이 없는 것을 본다) */
const NEW_KIND = "brand_new";
/** 꼬리표를 붙일 자리가 없는 거절(필수 칸과 동의를 다 채운 시트에서) — 서버(이 규칙)가 이렇게 답하면 단추 위 한 줄이 떠야 한다(⑭) */
const REFUSALS = [
  { name: "서버가 이 시트에 없는 칸을 잘못이라고 답함", reply: { ok: false, error: { code: "fields", fields: { [OUTSIDE]: "required" } } } },
  { name: "동의를 다 했는데 서버가 동의가 빠졌다고 답함", reply: { ok: false, error: { code: "consent" } } },
  { name: "서버가 하루 한도라고 답함", reply: { ok: false, error: { code: "daily_limit" } } },
  { name: "서버가 받지 못했다고 답함", reply: { ok: false, error: { code: "failed" } } },
];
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
    // 동의 묶음 — 보이는 동의 줄 · 묶음 높이 · 견줄 필수 입력칸 하나(이름표 위 ~ 칸 아래) · [보기]
    consentsSeen: [...sheet.querySelectorAll("[data-apply-consent]")].filter((el) => { const row = el.closest("label"); return Boolean(row) && seen(row); }).map((el) => el.getAttribute("data-apply-consent")),
    consentBox: sheet.querySelector('[data-apply-group="consent"]')?.getBoundingClientRect().height ?? 0,
    fieldBox: (() => { const field = sheet.querySelector('[data-apply-group="must"] [data-apply-field]'), name = field ? [...sheet.querySelectorAll("label")].find((el) => el.htmlFor && el.htmlFor === field.id) : null; return field && name ? field.getBoundingClientRect().bottom - name.getBoundingClientRect().top : 0; })(),
    views: sheet.querySelectorAll("[data-apply-consent-view]").length,
    viewOpen: sheet.querySelector("[data-apply-consent-view]")?.getAttribute("aria-expanded") ?? null,
    listBelow: (() => { const all = sheet.querySelector("label:has([data-apply-consent-all])")?.getBoundingClientRect(), rows = [...sheet.querySelectorAll("label:has([data-apply-consent])")].filter(seen); return Boolean(all) && rows.length > 0 && rows.every((row) => row.getBoundingClientRect().top >= all.bottom - 1); })(),
    // 걸음(폼 · 확인) · 안내 문단마다 줄 수 · 확인 걸음의 단추 수 · 보이는 입력칸의 값
    step: sheet.querySelector("[data-apply-step]")?.getAttribute("data-apply-step") ?? "",
    notes: [...sheet.querySelectorAll("[data-apply-note] p")].filter(seen).map((el) => { const r = el.getBoundingClientRect(), line = parseFloat(getComputedStyle(el).lineHeight) || r.height; return { text: el.textContent.trim().slice(0, 20), lines: Math.round(r.height / line) }; }),
    backs: [...sheet.querySelectorAll("[data-apply-back]")].filter(seen).length, confirms: [...sheet.querySelectorAll("[data-apply-confirm]")].filter(seen).length,
    values: Object.fromEntries([...sheet.querySelectorAll("[data-apply-field]")].filter(seen).map((el) => [el.getAttribute("data-apply-field"), el.value ?? ""])),
    // 자세한 글 — 보이면 그 동의 줄(체크 줄) 아래인지
    details: Object.fromEntries([...sheet.querySelectorAll("[data-apply-consent-detail]")].map((el) => {
      const name = el.getAttribute("data-apply-consent-detail"), row = sheet.querySelector(`label:has([data-apply-consent="${name}"])`)?.getBoundingClientRect(), r = el.getBoundingClientRect();
      return [name, seen(el) && el.textContent.trim() ? { below: Boolean(row) && r.top >= row.bottom - 1 } : null];
    })),
    invalid: fieldIds('[data-apply-field][aria-invalid="true"]'),
    // 잘못 표시 — 꼬리표마다(어느 칸 · 글 · 그 이름과 같은 줄인지 · 칸이 설명으로 잇는지) · 칸 아래 잘못 글(앱 공통 오류 줄) 수 · 커서가 [모두 동의]인지
    tags: [...sheet.querySelectorAll("[data-apply-bad]")].filter(seen).map((el) => {
      const of = el.getAttribute("data-apply-bad"), r = el.getBoundingClientRect(), mid = (r.top + r.bottom) / 2;
      const box = of === "consent" ? sheet.querySelector("[data-apply-consent-all]") : sheet.querySelector(`[data-apply-field="${of}"]`);
      const name = (of === "consent" ? sheet.querySelector("label:has([data-apply-consent-all]) strong") : box ? [...sheet.querySelectorAll("label")].find((label) => label.htmlFor && label.htmlFor === box.id) : null)?.getBoundingClientRect();
      return { of, text: el.textContent.trim(), sameLine: Boolean(name) && mid > name.top && mid < name.bottom, described: Boolean(box) && Boolean(el.id) && (box.getAttribute("aria-describedby") ?? "").split(/\s+/).includes(el.id) };
    }),
    under: [...sheet.querySelectorAll('[data-app-field="error"]')].filter(seen).length,
    focusAll: Boolean(document.activeElement) && document.activeElement === sheet.querySelector("[data-apply-consent-all]"),
    why: (sheet.querySelector("[data-apply-why]")?.textContent ?? "").trim(),
    focus: focus?.getAttribute("data-apply-field") ?? null,
    // 커서를 둔 칸이 시트의 보이는 자리(위 끝 ~ 아래에 붙은 단추 띠 위) 안인지
    focusHidden: focusBox && bar ? focusBox.bottom > bar.top + 0.5 || focusBox.top < box.top - 0.5 : null,
    over: document.scrollingElement.scrollWidth - innerWidth, sheetOver: sheet.scrollWidth - sheet.clientWidth, wide,
    // 누르는 것마다의 크기 — 동의는 줄 전체가 체크다
    touch: [["모두 동의", "label:has([data-apply-consent-all])"], ["동의 줄", "label:has([data-apply-consent])"], ["보기", "[data-apply-consent-view]"], ["더 적어 두기", "[data-apply-more]"], ["바꾸기", "[data-apply-change]"], ["뒤로", "[data-apply-back]"], ["확인", "[data-apply-confirm]"]]
      .flatMap(([what, selector]) => [...sheet.querySelectorAll(selector)].filter(seen).map((el) => { const r = el.getBoundingClientRect(); return { what, w: r.width, h: r.height }; })),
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
  // 답을 붙잡아 둔다(⑮) — 풀릴 때까지 내기(POST)에 답하지 않는다. 답의 글은 신청이 온 그때의 것
  let hold = null;
  const onRequest = (request) => {
    if (!/\/api\/apply(\?|$)/.test(request.url())) return void request.continue().catch(() => {});
    if (request.method() === "GET") return void request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ request: null }) }).catch(() => {});
    posts.push(request.postData() ?? "");
    const body = JSON.stringify(reply ?? { ok: false, error: { code: "failed" } });
    return void Promise.resolve(hold).then(() => request.respond({ status: 400, contentType: "application/json", body })).catch(() => {});
  };
  await page.setRequestInterception(true);
  page.on("request", onRequest);
  const state = () => page.evaluate(read);
  const SHEET = "[data-apply-sheet]", ALL = `${SHEET} label:has([data-apply-consent-all])`, VIEW = `${SHEET} [data-apply-consent-view]`;
  try {
    for (const at of [width, 320]) {
      if (at !== width) await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
      for (const { scene, selector } of SCENES) {
        const bad = (text) => violations.push(`${at}px · 신청서 시트(${scene}) · ${text}`);
        const overflow = (now, when) => {
          if (now.over > 1 || now.sheetOver > 1) bad(`${when} — 가로 넘침(화면 ${now.over}px · 시트 ${now.sheetOver}px)`);
          if (now.wide.length) bad(`${when} — 시트 밖으로 나간 것: ${now.wide.slice(0, 4).join(" · ")}`);
        };
        // ⑭ 서버가 거절한 뒤 — 폼으로 돌아와 있고, 보이는 까닭(꼬리표 · 단추 위 한 줄)이 하나 이상
        const reason = (seen, when) => {
          if (!seen) return void bad(`${when} — 서버가 거절했는데 시트가 닫혔어요`);
          if (seen.step !== "form") bad(`${when} — 서버가 거절했는데 폼으로 돌아오지 않았어요(걸음: ${seen.step || "표시 없음"})`);
          const told = seen.tags.filter((tag) => tag.text).length;
          if (told + (seen.why ? 1 : 0) < 1) bad(`${when} — 서버가 거절했는데 폼에 보이는 까닭이 없어요(글이 있는 꼬리표 0 · 단추 위 한 줄 없음)`);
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
        // ⑨ 누르는 크기 — 접힌 상태에서 보이는 것
        const touch = (now, when) => { for (const hit of now.touch) if (hit.h < TOUCH - 0.5 || hit.w < TOUCH - 0.5) bad(`${when} — '${hit.what}' 누르는 크기 ${Math.round(hit.w)}×${Math.round(hit.h)} < ${TOUCH}`); };
        if (!first.touch.some((hit) => hit.what === "모두 동의") || !first.touch.some((hit) => hit.what === "보기")) bad("검사 못 함: [모두 동의] · [보기]를 찾지 못했어요");
        touch(first, "접힌 상태");
        // ⑪ 폼에는 안내 잔글이 없다 — 안내는 확인 걸음에만
        if (first.step !== "form") bad(`처음 연 시트가 폼이 아니에요(걸음: ${first.step || "표시 없음"})`);
        if (first.notes.length) bad(`폼(입력 화면)에 안내 잔글이 보여요('${first.notes[0].text}…' 등 ${first.notes.length}문단) — 안내는 [신청하기] 뒤 확인 걸음에 있어야 해요`);
        // ⑩ 접힌 동의는 한 묶음 한 줄
        if (first.consentsSeen.length) bad(`접힌 상태에서 동의마다의 체크 줄이 보여요(${first.consentsSeen.join(", ")}) — [보기] 안에 있어야 해요`);
        if (first.views !== 1 || first.viewOpen !== "false") bad(`동의 묶음의 [보기]는 하나이고 처음엔 접혀 있어야 해요(지금 ${first.views}개 · 펼침 ${first.viewOpen ?? "표시 없음"})`);
        if (at === width) {
          if (!(first.consentBox > 0 && first.fieldBox > 0)) bad("검사 못 함: 동의 묶음 · 필수 입력칸의 높이를 재지 못했어요");
          else if (first.consentBox > first.fieldBox + 0.5) bad(`접힌 동의 묶음(높이 ${Math.round(first.consentBox)})이 필수 입력칸 하나(이름표 + 칸 ${Math.round(first.fieldBox)})보다 커요`);
        }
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

        // ④ 동의 — [모두 동의] 한 번에 · [보기] 안에서 하나씩 따로
        const label = (name) => `${SHEET} label:has([data-apply-consent="${name}"])`;
        const checked = (now) => names.filter((name) => now?.consents[name]);
        if (!same(Object.keys(first.consents), names)) bad(`동의 체크 [${Object.keys(first.consents).join(", ")}] ≠ 동의 표 [${names.join(", ")}]`);
        if (first.all !== false || checked(first).length) bad("처음부터 체크된 동의가 있어요");
        if (!(await press(page, ALL, sleep))) bad("[모두 동의] 줄이 없어요");
        let now = await state();
        if (now?.all !== true || checked(now).length !== names.length) bad(`[모두 동의]를 눌러도 동의가 모두 체크되지 않아요(체크: ${checked(now).join(", ") || "없음"})`);

        // ⑤ [보기] — [모두 동의] 줄 아래에 동의마다의 체크 줄과 자세한 글(체크는 그대로)
        if (!(await press(page, VIEW, sleep))) bad("동의 묶음에 [보기]가 없어요");
        now = await state();
        const opened = now?.viewOpen === "true" && same(now.consentsSeen, names);
        if (!opened) bad(`[보기]를 눌러도 동의마다의 체크 줄이 보이지 않아요(보이는 줄: ${now?.consentsSeen.join(", ") || "없음"})`);
        else {
          if (!now.listBelow) bad("동의마다의 체크 줄이 [모두 동의] 줄 아래가 아니에요");
          for (const name of names) {
            if (!now.details[name]) bad(`[보기]를 눌러도 동의 '${name}'의 자세한 글이 보이지 않아요`);
            else if (!now.details[name].below) bad(`동의 '${name}'의 자세한 글이 그 줄 아래가 아니에요`);
          }
          if (now.touch.filter((hit) => hit.what === "동의 줄").length !== names.length) bad("검사 못 함: 펼친 동의 줄의 크기를 재지 못했어요");
          touch(now, "[보기] 펼친 상태");
          overflow(now, "[보기] 펼친 상태");
          await check(page, `신청서 시트(${scene} · 동의 펼침)`, at);
        }
        if (now?.all !== true || checked(now).length !== names.length) bad("[보기]를 눌렀는데 동의 체크가 바뀌었어요");
        if (opened) for (const name of names) {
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
        await press(page, VIEW, sleep);
        now = await state();
        if (now?.viewOpen !== "false" || now.consentsSeen.length || names.some((name) => now.details[name])) bad("[보기]를 다시 눌러도 동의마다의 줄이 접히지 않아요");
        if (checked(now).length) bad("[보기]를 접었는데 동의가 체크됐어요");

        // ⑥ 빈 채 [신청하기] — 잘못 표시는 칸 이름 옆 꼬리표(문장 아님 · 칸 아래 글 없음) · 빠진 동의도 한 번에 · 단추 위에 또 말하지 않는다 · 폼이 밀리지 않는다
        const calm = await state();
        await press(page, `${SHEET} [data-apply-submit]`, sleep);
        now = await state();
        if (!now) { bad("빈 채 [신청하기]에 시트가 닫혔어요"); continue; }
        if (!same(now.invalid, ids(must))) bad(`빈 채 [신청하기] — 잘못 표시된 칸 [${now.invalid.join(", ")}] ≠ 필수 칸 [${ids(must).join(", ")}]`);
        for (const field of must) {
          const mine = now.tags.filter((tag) => tag.of === field.id);
          if (mine.length !== 1) bad(`빈 채 [신청하기] — 필수 칸 '${field.id}'의 꼬리표가 ${mine.length}개예요(칸 이름 옆에 하나)`);
          else {
            if (!mine[0].sameLine) bad(`빈 채 [신청하기] — '${field.id}'의 잘못 표시가 칸 이름과 같은 줄이 아니에요`);
            if (!mine[0].described) bad(`빈 채 [신청하기] — '${field.id}' 칸이 꼬리표를 설명으로 잇지 않아요(aria-describedby)`);
          }
        }
        const lone = now.tags.filter((tag) => tag.of === "consent");
        if (lone.length !== 1) bad(`빈 채 [신청하기] — 동의도 빠졌는데 동의 줄의 꼬리표가 ${lone.length}개예요(빠진 것은 한 번에 다 표시)`);
        else {
          if (!lone[0].sameLine) bad("빈 채 [신청하기] — 동의의 잘못 표시가 [모두 동의] 글과 같은 줄이 아니에요");
          if (!lone[0].described) bad("빈 채 [신청하기] — [모두 동의] 체크가 꼬리표를 설명으로 잇지 않아요(aria-describedby)");
        }
        for (const tag of now.tags) if (!tag.text || [...tag.text].length > TAG_MAX || TAG_SENTENCE.test(tag.text)) bad(`잘못 표시 '${tag.text}'가 꼬리표가 아니에요 — 낱말로(${TAG_MAX}자 안 · 문장 끝 없음)`);
        if (now.under) bad(`빈 채 [신청하기] — 칸 아래에 잘못 글이 ${now.under}줄 떠요(칸 이름 옆 꼬리표 하나로)`);
        if (now.why) bad(`빈 채 [신청하기] — 단추 위에 또 안내가 떠요('${now.why}') — 칸 · 동의 표시와 같은 말을 두 번 하지 않아요`);
        if (calm && Math.abs(now.content - calm.content) > 1) bad(`빈 채 [신청하기] — 잘못 표시가 폼을 밀어요(내용 높이 ${calm.content} → ${now.content})`);
        if (now.focus !== must[0].id) bad(`빈 채 [신청하기] — 커서가 첫 잘못 칸(${must[0].id})이 아니라 ${now.focus ?? "칸 밖"}에 있어요`);
        if (posts.length) bad("빈 채 [신청하기]가 서버로 갔어요");
        if (now.step !== "form") bad("빈 채 [신청하기]가 확인 걸음으로 넘어갔어요");
        overflow(now, "잘못 안내 상태");
        const requiredText = now.tags.find((tag) => tag.of === must[0].id)?.text ?? "";

        // ⑦ 필수 칸과 동의만으로 신청이 간다 · 서버가 접힌 칸을 잘못이라고 답하면 펼치고 커서
        const noSample = must.find((field) => !SAMPLE[field.type]);
        if (noSample) { bad(`검사 못 함: 필수 칸 '${noSample.id}'(${noSample.type})에 넣을 지어낸 값이 없어요`); continue; }
        // ⑬ 꼴이 틀린 칸 — 그 칸 이름 옆 꼬리표로(필수와 다른 글 · 칸 아래 글 없음 · 단추 위 한 줄 없음)
        const tel = must.find((field) => field.type === "tel");
        for (const field of must) if (field !== tel) await page.type(`${SHEET} [data-apply-field="${field.id}"]`, SAMPLE[field.type]);
        if (!tel) bad("검사 못 함: 필수 칸에 휴대폰 칸이 없어 꼴이 틀린 칸 장면을 만들지 못했어요");
        else {
          const telBox = `${SHEET} [data-apply-field="${tel.id}"]`;
          await page.type(telBox, WRONG_PHONE);
          await press(page, `${SHEET} [data-apply-submit]`, sleep);
          now = await state();
          if (!now || !same(now.invalid, [tel.id])) bad(`꼴이 틀린 휴대폰 — 잘못 표시된 칸 [${now?.invalid.join(", ") ?? "시트 없음"}] ≠ [${tel.id}]`);
          else {
            const wrong = now.tags.filter((tag) => tag.of === tel.id);
            if (wrong.length !== 1 || !wrong[0].sameLine) bad(`꼴이 틀린 휴대폰 — 칸 이름 옆 꼬리표 하나가 아니에요(${wrong.length}개)`);
            else if (!wrong[0].text || wrong[0].text === requiredText || [...wrong[0].text].length > TAG_MAX || TAG_SENTENCE.test(wrong[0].text)) bad(`꼴이 틀린 휴대폰 — 꼬리표 '${wrong[0].text}'가 무엇이 틀렸는지 낱말로 말하지 않아요`);
            if (now.under) bad("꼴이 틀린 휴대폰 — 칸 아래에 잘못 글이 떠요");
            if (now.why) bad(`꼴이 틀린 휴대폰 — 단추 위에 또 안내가 떠요('${now.why}')`);
            if (now.step !== "form") bad("꼴이 틀린 채 [신청하기]가 확인 걸음으로 넘어갔어요");
          }
          if (posts.length) bad("꼴이 틀린 채 [신청하기]가 서버로 갔어요");
          await page.focus(telBox);
          for (let i = 0; i < WRONG_PHONE.length; i++) await page.keyboard.press("Backspace");
          await page.type(telBox, SAMPLE[tel.type]);
        }
        // ⑬ 칸은 다 채우고 동의만 빠진 채 [신청하기] — 꼬리표는 동의 줄에 하나 · 커서는 [모두 동의] · 단추 위 한 줄 없음
        await press(page, `${SHEET} [data-apply-submit]`, sleep);
        now = await state();
        if (!now || now.step !== "form") bad("동의 없이 [신청하기]가 폼을 떠났어요");
        else {
          if (now.invalid.length) bad(`동의만 빠졌는데 칸이 잘못으로 표시돼요(${now.invalid.join(", ")})`);
          if (now.tags.length !== 1 || now.tags[0].of !== "consent") bad(`동의만 빠졌을 때 꼬리표는 동의 줄에 하나여야 해요(지금: ${now.tags.map((tag) => tag.of).join(", ") || "없음"})`);
          if (!now.focusAll) bad("동의만 빠졌을 때 커서가 [모두 동의]에 없어요");
          if (now.under) bad("동의만 빠졌을 때 칸 아래에 잘못 글이 떠요");
          if (now.why) bad(`동의만 빠졌을 때 단추 위에 또 안내가 떠요('${now.why}')`);
        }
        if (posts.length) bad("동의 없이 [신청하기]가 서버로 갔어요");
        await press(page, ALL, sleep);
        now = await state();
        if (now?.tags.length) bad(`동의를 누른 뒤에도 잘못 꼬리표가 남아요(${now.tags.map((tag) => tag.of).join(", ")})`);
        const target = fields.find((field) => field.id === more.at(-1));
        reply = target ? { ok: false, error: { code: "fields", fields: { [target.id]: target.type === "select" ? "option" : "length" } } } : null;
        // ⑫ 확인 걸음 — [신청하기]는 서버로 가지 않는다. 안내 문단 + [뒤로] · [확인]
        const before = (await state())?.values ?? {};
        await press(page, `${SHEET} [data-apply-submit]`, sleep);
        await sleep(300);
        const step = await state();
        if (!step || step.step !== "confirm") { bad(`필수 칸과 동의를 채우고 [신청하기]를 눌러도 확인 걸음이 보이지 않아요(걸음: ${step?.step || "시트 없음"} · 안내: ${step?.why || "없음"})`); await page.keyboard.press("Escape").catch(() => {}); continue; }
        if (posts.length) bad("[신청하기]만 눌렀는데 서버로 갔어요 — 확인 걸음의 [확인]을 눌러야 가요");
        if (!step.notes.length) bad("확인 걸음에 안내 글이 없어요");
        if (at === width) for (const note of step.notes) if (note.lines !== 1) bad(`확인 걸음의 안내 '${note.text}…'가 ${note.lines}줄이에요(문단마다 한 줄)`);
        if (step.fields.length) bad(`확인 걸음에 입력칸이 보여요(${step.fields.join(", ")})`);
        if (step.backs !== 1 || step.confirms !== 1) bad(`확인 걸음의 단추는 [뒤로] · [확인] 하나씩이어야 해요(지금 뒤로 ${step.backs} · 확인 ${step.confirms})`);
        if (at === width && step.content > step.visible + 1) bad(`확인 걸음에 스크롤이 있어요 — 내용 높이 ${step.content} > 보이는 높이 ${step.visible}`);
        touch(step, "확인 걸음");
        overflow(step, "확인 걸음");
        await check(page, `신청서 시트(${scene} · 확인)`, at);
        // [뒤로] — 넣은 값 · 동의가 그대로인 폼으로
        await press(page, `${SHEET} [data-apply-back]`, sleep);
        now = await state();
        if (!now || now.step !== "form") bad("[뒤로]를 눌러도 폼으로 돌아오지 않아요");
        else {
          if (must.some((field) => !now.values[field.id] || now.values[field.id] !== before[field.id])) bad(`[뒤로] 뒤에 넣은 값이 달라졌어요(${JSON.stringify(now.values)} ≠ ${JSON.stringify(before)})`);
          if (now.all !== true || checked(now).length !== names.length) bad("[뒤로] 뒤에 동의가 풀렸어요");
          if (now.notes.length) bad("[뒤로] 뒤의 폼에 안내 잔글이 보여요");
        }
        if (posts.length) bad("[뒤로]가 서버로 갔어요");
        // 낸다 = [신청하기] → 확인 걸음의 [확인]. 서버로 간 신청 수는 이 규칙이 [확인]을 누른 수와 같아야 한다 — 누를 때마다 센다
        let pressed = 0;
        const send = async (move) => {
          if (move) await press(page, `${SHEET} [data-apply-submit]`, sleep); else await (await page.$(`${SHEET} [data-apply-submit]`))?.click();
          const button = await page.waitForSelector(`${SHEET} [data-apply-confirm]`, { timeout: 3000 }).catch(() => null);
          if (!button) return false;
          await sleep(150);
          await button.click();
          pressed += 1;
          return true;
        };
        if (!(await send(true))) bad("다시 [신청하기]를 눌러도 확인 걸음이 보이지 않아요");
        await sleep(500);
        now = await state();
        if (posts.length !== pressed) bad(`필수 칸과 동의만 채우고 [신청하기] → [확인] — 서버로 간 신청 ${posts.length}건 ≠ [확인]을 누른 ${pressed}번`);
        else {
          let sent = null;
          try { sent = JSON.parse(posts[0]); } catch { /* 아래에서 위반으로 */ }
          const agreed = sent?.consents ?? {};
          if (!same(Object.keys(agreed).sort(), [...names].sort()) || names.some((name) => agreed[name] !== true)) bad(`서버로 간 동의가 동의마다의 값이 아니에요(${JSON.stringify(agreed)})`);
          if (must.some((field) => !sent?.values?.[field.id])) bad("서버로 간 신청에 필수 칸 값이 없어요");
        }
        if (posts.length === pressed && pressed > 0 && (now || !target)) reason(now, target ? "서버가 접힌 칸을 잘못이라고 답함" : "서버가 받지 못했다고 답함");
        if (target) {
          if (!now) bad("서버가 칸을 잘못이라고 답했는데 시트가 닫혔어요");
          else {
            if (now.moreOpen !== "true" || !now.invalid.includes(target.id)) bad(`서버가 접힌 칸(${target.id})을 잘못이라고 답했는데 [더 적어 두기]가 펼쳐지지 않았어요`);
            if (now.focus !== target.id) bad(`서버가 잘못이라고 답한 칸(${target.id})에 커서가 없어요(지금: ${now.focus ?? "칸 밖"})`);
            if (!now.tags.some((tag) => tag.of === target.id)) bad(`서버가 잘못이라고 답한 칸(${target.id})의 이름 옆에 꼬리표가 없어요`);
            if (now.under) bad("서버가 칸을 잘못이라고 답했을 때 칸 아래에 잘못 글이 떠요");
            if (now.why) bad(`서버가 칸을 잘못이라고 답했을 때 단추 위에 또 안내가 떠요('${now.why}')`);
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
              // 단추는 이미 보인다 — 시트를 다시 움직이지 않고 그 자리에서 누른다(그다음 확인 걸음의 [확인])
              if (!(await send(false))) bad("다시 [신청하기] — 확인 걸음이 보이지 않아요");
              await sleep(700);
              now = await state();
              if (posts.length !== pressed) bad(`다시 [신청하기] → [확인] — 서버로 간 신청 ${posts.length}건 ≠ [확인]을 누른 ${pressed}번`);
              else reason(now, "서버가 같은 칸을 다시 잘못이라고 답함");
              if (now?.focus !== target.id) bad(`다시 [신청하기] — 서버가 잘못이라고 답한 칸(${target.id})에 커서가 없어요(지금: ${now?.focus ?? "칸 밖"})`);
              else if (now.focusHidden) bad(`단추 띠 밑에 놓여 있던 칸(${target.id})에 커서를 뒀는데 그대로 가려 있어요`);
            }
          }
        }
        // ⑭ · ⑮ — 새로 연 시트에서(앞 장면이 남긴 꼬리표가 없어야 '보이는 까닭'을 셀 수 있다). 눌러 보는 규칙이라 폭 하나에서만
        if (at === width) {
          if (table.APPLY_FIELDS.some((field) => field.id === OUTSIDE)) { bad(`검사 못 함: 지어낸 칸 이름 '${OUTSIDE}'가 칸 표에 있어요`); continue; }
          await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
          const again = Boolean(await page.waitForSelector(open, { timeout: 20000 }).catch(() => null)) && (await press(page, open, sleep)) && Boolean(await page.waitForSelector(`${SHEET} [data-apply-submit]`, { timeout: 8000 }).catch(() => null));
          if (!again) { bad("검사 못 함: 시트를 새로 열지 못했어요(⑭ · ⑮)"); continue; }
          await sleep(700);
          for (const field of must) await page.type(`${SHEET} [data-apply-field="${field.id}"]`, SAMPLE[field.type]);
          await press(page, ALL, sleep);
          // ⑭ 꼬리표를 붙일 자리가 없는 거절 — 단추 위 한 줄로(보이는 까닭 ≥ 1 · 붙을 자리 없는 꼬리표는 없다)
          const refusals = [...REFUSALS, { name: `서버가 이 시트의 칸(${must[0].id})에 앱이 모르는 잘못 종류를 답함`, reply: { ok: false, error: { code: "fields", fields: { [must[0].id]: NEW_KIND } } } }];
          for (const refusal of refusals) {
            reply = refusal.reply;
            if (!(await send(true))) { bad(`${refusal.name} — [신청하기]를 눌러도 확인 걸음이 보이지 않아요`); break; }
            await sleep(500);
            now = await state();
            if (posts.length !== pressed) { bad(`${refusal.name} — 서버로 간 신청 ${posts.length}건 ≠ [확인]을 누른 ${pressed}번`); break; }
            reason(now, refusal.name);
            if (now && !now.why) bad(`${refusal.name} — 꼬리표를 붙일 자리가 없는 까닭인데 단추 위 한 줄이 없어요`);
            if (now?.tags.length) bad(`${refusal.name} — 붙을 자리가 없거나 글이 없는 꼬리표가 떴어요(${now.tags.map((tag) => `${tag.of} '${tag.text}'`).join(", ")})`);
            if (now?.under) bad(`${refusal.name} — 칸 아래에 잘못 글이 떠요`);
          }
          // ⑮ 답이 오기 전에 시트를 닫아도 실패 까닭은 사라지지 않는다 — 다시 열면 단추 위에 그 한 줄
          reply = { ok: false, error: { code: "daily_limit" } };
          let release = () => {};
          try {
            hold = new Promise((resolve) => { release = resolve; });
            if (!(await send(true))) bad("답을 붙잡아 둔 채 [신청하기] — 확인 걸음이 보이지 않아요");
            else {
              for (let tries = 0; tries < 20 && posts.length !== pressed; tries += 1) await sleep(100);
              await sleep(200);
              const waiting = await state();
              if (posts.length !== pressed) bad(`검사 못 함: 답을 붙잡아 둔 [확인]이 서버로 가지 않았어요(${posts.length}건 ≠ ${pressed}번)`);
              else if (waiting?.step !== "confirm") bad(`검사 못 함: 답을 붙잡아 두지 못했어요 — 답이 오기 전인데 확인 걸음이 아니에요(걸음: ${waiting?.step || "시트 없음"})`);
              else {
                // 손님이 닫는 두 길 — Esc(안드로이드 뒤로 단추와 같은 길), 그래도 열려 있으면 시트 밖(막)을 누른다
                await page.keyboard.press("Escape").catch(() => {});
                await sleep(300);
                if (await state()) { await page.mouse.click(Math.round(at / 2), 12).catch(() => {}); await sleep(300); }
                if (await state()) bad("검사 못 함: 답을 기다리는 동안 시트를 닫지 못했어요(Esc · 막)");
                else {
                  release();
                  await sleep(700);
                  if (await state()) bad("닫아 둔 시트가 답이 오자 저절로 다시 열렸어요");
                  else if (!(await press(page, open, sleep)) || !(await page.waitForSelector(`${SHEET} [data-apply-submit]`, { timeout: 8000 }).catch(() => null))) bad("답이 온 뒤 [신청서 열기]를 눌러도 폼이 열리지 않아요");
                  else {
                    await sleep(700);
                    now = await state();
                    if (!now || now.step !== "form") bad(`답이 온 뒤 다시 연 시트가 폼이 아니에요(걸음: ${now?.step || "시트 없음"})`);
                    else if (!now.why) bad("답이 오기 전에 시트를 닫았더니, 다시 열었을 때 실패 까닭(단추 위 한 줄)이 없어요");
                    else {
                      // 그 줄을 본 손님이 시트를 닫으면 지운다 — 다시 열었을 때 한 번 본 까닭이 또 뜨지 않는다
                      await page.keyboard.press("Escape").catch(() => {});
                      await sleep(300);
                      if (await state()) bad("검사 못 함: 까닭을 본 뒤 시트를 닫지 못했어요(Esc)");
                      else if (!(await press(page, open, sleep)) || !(await page.waitForSelector(`${SHEET} [data-apply-submit]`, { timeout: 8000 }).catch(() => null))) bad("까닭을 본 뒤 닫고 [신청서 열기]를 눌러도 폼이 열리지 않아요");
                      else {
                        await sleep(700);
                        now = await state();
                        if (now?.why) bad(`한 번 본 실패 까닭이 시트를 닫았다 다시 열어도 남아 있어요('${now.why}')`);
                      }
                    }
                  }
                }
              }
            }
          } finally { release(); hold = null; }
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
