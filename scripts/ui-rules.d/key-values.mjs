/*
 * 집중 값은 굵게(2026-12-12 사장님 "가격 쪽에는 굵기 볼드 처리해서 전체적으로 가독성 높여. 굳이 가격뿐만 아니라 사용자가 집중적으로 봐야 하는 부분들 말이야") — 단위 규칙 scripts/rule-key-values.test.ts.
 *   장면: /dev/talk-cards 의 카드 종류 표(data/talk/card-text.json kinds)의 모든 장면 + 픽이 있는 [모두 보기] + 줄바꿈 말풍선(?wrap=1). 휴대폰 폭 375 · 320.
 *   ① 집중 값([data-key-value])은 굵기 600 이상 · 본문색(lib/look/ours.json emphasis --key-ink) · 보인다 · 그 줄(바로 위 글 상자)보다 굵거나 진하다
 *   ② 카드 장면의 집중 값은 그 카드 종류의 표(data/talk/card-text.json emphasis)에 있는 역할뿐 — '없음' 종류의 장면에는 하나도 없다
 *   ③ 한 카드의 역할 ≤ emphasisLimit 가지 · 한 줄(목록이면 li 하나, 아니면 카드 하나)의 굵은 자리 ≤ emphasisLimit 개
 *   ④ 역할이 있는 종류는 그 장면들 가운데 적어도 하나에 집중 값이 보인다(표만 있고 그리는 곳이 없는 일 없음)
 *   ⑤ 부가 정보(표의 quiet — 출처 · 후기 수 · 칸 이름)는 옅다: 굵기 600 미만 · 본문색이 아니다
 *      가격(price)은 그 줄 글보다 작지 않다(2026-12-12 사장님 승인 '토스식 표준' — 한 단계 크게)
 *   ⑥ 말풍선([data-talk-bubble])의 금액 · 비율 꼴(lib/client/amount-highlight.ts 와 같은 꼴)은 모두 굵은 자리 안, 굵은 자리 글은 그 꼴 그대로
 */
import { readFileSync } from "node:fs";
import { appValues } from "../ui-rules-app-value.mjs";

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
const LOOK = JSON.parse(readFileSync(new URL("../../lib/look/ours.json", import.meta.url), "utf8")).emphasis.vars;
let amountError = "";
/** 금액 꼴 — 앱(lib/client/amount-highlight.ts AMOUNT_SOURCE)이 내보낸 그대로(글로 읽지 않는다 — 2026-12-20 PR #961: 앱 쪽 모양이 바뀌자 글로 읽던 꼴이 비었다 · scripts/rule-key-values.test.ts 9) */
export const AMOUNT = (() => { try { return appValues("lib/client/amount-highlight.ts", ["AMOUNT_SOURCE"]).AMOUNT_SOURCE; } catch (error) { amountError = String(error?.message ?? error).slice(0, 160); return ""; } })();
const SCENES = Object.entries(TABLE.kinds).flatMap(([kind, list]) => list.map((scene) => { const [attr, value = ""] = scene.split(":"); return { kind, scene, selector: `[data-${attr}-fixture="${value}"]` }; }));
const hexRgb = (hex) => { const h = hex.replace("#", ""); return `rgb(${[0, 2, 4].map((at) => parseInt(h.slice(at, at + 2), 16)).join(",")})`; };

/** 브라우저 안에서 — 장면마다 집중 값 · 부가 정보를 잰다 */
function measure([scenes, table, limit, ink, amount, sheet]) {
  const rgb = (value) => value.replace(/\s+/g, "");
  const clean = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const out = [];
  const looks = (el) => { const s = getComputedStyle(el); return { weight: Number(s.fontWeight), color: rgb(s.color) }; };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const checkKey = (key, where) => {
    const text = clean(key.textContent);
    const me = looks(key);
    if (me.weight < 600) out.push(`${where}: 집중 값 '${text}' 굵기 ${me.weight} < 600`);
    if (me.color !== ink) out.push(`${where}: 집중 값 '${text}' 색 ${me.color} ≠ 본문색 ${ink}`);
    if (!shown(key)) out.push(`${where}: 집중 값 '${text}'이 보이지 않아요`);
    // 그 줄보다 굵거나 진하다 — 감싼 글 상자(묶음 조각은 건너뛴다)
    let line = key.parentElement;
    while (line && line.matches("[data-nobreak],[data-gap]")) line = line.parentElement;
    // 가격(price)은 그 줄보다 작지 않다(2026-12-12 '토스식 표준' — 한 단계 크게, --key-price-size)
    if (line && key.getAttribute("data-key-value") === "price" && parseFloat(getComputedStyle(key).fontSize) < parseFloat(getComputedStyle(line).fontSize)) out.push(`${where}: 가격 '${text}'이 그 줄 글보다 작아요`);
    if (line) { const around = looks(line); if (around.weight >= me.weight && around.color === me.color) out.push(`${where}: 집중 값 '${text}'이 그 줄과 같은 무게 · 색이에요(대비 없음)`); }
  };
  let keys = 0, cards = 0;
  const seenByKind = {};
  const roots = sheet ? [...document.querySelectorAll("[data-talk-compare-all]")].map((el) => ({ kind: "compare", scene: "모두 보기", el })) : scenes.map((scene) => ({ ...scene, el: document.querySelector(scene.selector) })).filter((scene) => scene.el);
  for (const { kind, scene, el } of roots) {
    const entry = table[kind] ?? {};
    const roles = entry.roles ?? {};
    const own = [...el.querySelectorAll("[data-key-value]")].filter((key) => key.getAttribute("data-key-kind") !== "bubble");
    cards++;
    seenByKind[kind] = (seenByKind[kind] ?? 0) + own.length;
    if (entry.none && own.length) out.push(`${scene}: '없음' 종류(${kind})인데 집중 값 ${own.length}개`);
    const used = new Set();
    const units = new Map();
    for (const key of own) {
      keys++;
      const role = key.getAttribute("data-key-value"), keyKind = key.getAttribute("data-key-kind");
      if (keyKind !== kind) out.push(`${scene}: 집중 값 종류 '${keyKind}' ≠ 카드 종류 '${kind}'`);
      if (!(role in roles)) out.push(`${scene}: 표에 없는 역할 '${role}'(${kind})`);
      used.add(role);
      const unit = key.closest("li") ?? el;
      units.set(unit, (units.get(unit) ?? 0) + 1);
      checkKey(key, scene);
    }
    if (used.size > limit) out.push(`${scene}: 역할 ${used.size}가지 > ${limit}`);
    for (const count of units.values()) if (count > limit) out.push(`${scene}: 한 줄에 굵은 자리 ${count}개 > ${limit}`);
    for (const selector of entry.quiet ?? []) for (const quiet of el.querySelectorAll(selector)) {
      if (!shown(quiet) || quiet.closest("[data-key-value]") || !clean(quiet.textContent)) continue;
      const q = looks(quiet);
      if (q.weight >= 600 || q.color === ink) out.push(`${scene}: 부가 정보(${selector}) '${clean(quiet.textContent).slice(0, 20)}'가 옅지 않아요(${q.weight} · ${q.color})`);
    }
  }
  // ⑥ 말풍선 금액
  const re = new RegExp(amount, "g");
  let bubbleKeys = 0;
  for (const bubble of document.querySelectorAll("[data-talk-bubble]")) {
    if (!shown(bubble)) continue;
    const marks = [...bubble.querySelectorAll('[data-key-value][data-key-kind="bubble"]')];
    for (const key of marks) { bubbleKeys++; checkKey(key, "말풍선"); }
    // 한 금액이 묶음 조각 사이에서 둘로 나뉘어 그려질 수 있다 — 이어 붙여 견준다
    const want = [...clean(bubble.textContent).matchAll(re)].map((match) => match[0].replace(/\s+/g, "")).join("|");
    const got = marks.map((key) => clean(key.textContent).replace(/\s+/g, "")).join("|");
    if (want.replace(/\|/g, "") !== got.replace(/\|/g, "")) out.push(`말풍선 금액: 꼴 '${want}' ≠ 굵은 자리 '${got}' — '${clean(bubble.textContent).slice(0, 30)}'`);
  }
  return { out, keys, cards, bubbleKeys, seenByKind };
}

export default async function keyValues({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  // 금액 꼴이 비었거나 빈 글에 맞으면 말풍선 셈이 엉뚱해진다 — 검사 못 함으로 멈춘다
  if (!AMOUNT || new RegExp(AMOUNT).test("")) { violations.push(`${width}px · 집중 값 굵게 · 검사 못 함: 금액 꼴을 못 읽음 ${amountError}`); return; }
  const ink = hexRgb(LOOK["--key-ink"]);
  const withRoles = Object.entries(TABLE.emphasis).filter(([kind, entry]) => kind in TABLE.kinds && entry.roles).map(([kind]) => kind);
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 집중 값 굵게 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-pick-fixture=sheet] [data-talk-compare-all-open]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 픽 장면(sheet)이 없어요"); continue; }
    await sleep(300);
    const cards = await page.evaluate(measure, [SCENES, TABLE.emphasis, TABLE.emphasisLimit, ink, AMOUNT, false]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], keys: 0, cards: 0, bubbleKeys: 0, seenByKind: {} }));
    for (const line of cards.out) bad(line);
    for (const kind of withRoles) if (!cards.seenByKind[kind]) bad(`카드 종류 '${kind}'의 장면 어디에도 집중 값이 보이지 않아요(표: ${Object.keys(TABLE.emphasis[kind].roles).join(" · ")})`);
    // 장면 · 굵은 자리가 줄면 검사가 빈 것
    if (cards.cards !== SCENES.length || cards.keys < withRoles.length || cards.bubbleKeys < 1) bad(`검사 못 함: 장면 ${cards.cards}/${SCENES.length} · 집중 값 ${cards.keys} · 말풍선 금액 ${cards.bubbleKeys}`);
    // 픽이 있는 [모두 보기]
    await page.evaluate(() => document.querySelector("[data-pick-fixture=sheet] [data-talk-compare-all-open]")?.click());
    if (await page.waitForSelector("[data-talk-compare-all]", { timeout: 8000 }).catch(() => null)) {
      await sleep(300);
      const all = await page.evaluate(measure, [[], TABLE.emphasis, TABLE.emphasisLimit, ink, AMOUNT, true]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], keys: 0 }));
      for (const line of all.out) bad(`모두 보기 · ${line}`);
      if (all.keys < 3) bad(`모두 보기: 줄 값의 집중 값 ${all.keys} < 3`);
      await page.keyboard.press("Escape").catch(() => {});
    } else bad("[모두 보기]가 열리지 않아요");
    // 줄바꿈 말풍선 — 정책자금 한도 · 금리 · 매출 기준 금액
    await page.goto(`${BASE}/dev/talk-cards?wrap=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-wrap-bubble]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: 줄바꿈 말풍선 장면이 없어요"); continue; }
    await sleep(300);
    const wrap = await page.evaluate(measure, [[], TABLE.emphasis, TABLE.emphasisLimit, ink, AMOUNT, false]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], bubbleKeys: 0 }));
    for (const line of wrap.out) bad(line);
    if (wrap.bubbleKeys < 5) bad(`검사 못 함: 줄바꿈 말풍선의 금액 ${wrap.bubbleKeys} < 5`);
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
