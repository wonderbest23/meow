/*
 * 화면 규칙 ⑱ — 사람 프로필 · 공개 범위 단계 · '자세히' 시트의 크기 · 간격이 참고 앱 실측 값 그대로인가(명세 10 §12-4 · 캡처 12-4-b~e 픽셀 값, 소스 쪽은 scripts/person-profile.test.ts).
 * 색 · 단추 모양은 사람 탭의 새 모양(사장님 2026-12-17 남은 화면 맞추기 — 우리 값 lib/look/rest-v2.json person, 소스 쪽은 scripts/rule-person-v2.test.ts):
 *   흰 바탕 · 납작한 파란 단추 · 가는 선 카드 · 고른 것은 파란 기운. 색은 표의 값(토큰 · color-mix)을 그 화면에서 계산해 견준다(wanted) — 색 숫자를 여기 적지 않는다.
 * 사람 탭(규칙 ⑬)에서 사람을 더한 뒤 부른다: 줄을 누르면 프로필 → 값 재기 → 공개 범위 줄 → 단계 화면 값 → 셋째 단계 고르기 → '자세히' 시트(넘기기 · 고르기) → 프로필 값 바뀜
 * → ⋯ → '연락처 삭제' → 사람 탭에 그 줄이 없다. 휴대폰은 375 · 412px 둘 다 넘침 없음. scripts/ui-rules.mjs 의 ⑬ 이 사람마다 부른다.
 */
import { CORNER } from "../lib/look/editorial.mjs";
import { readFileSync } from "node:fs";
import { own } from "../lib/look/own-look.mjs";

const LOOK = JSON.parse(readFileSync(new URL("../lib/look/rest-v2.json", import.meta.url), "utf8"));
const PERSON = LOOK.person;
const last = (value) => value.split(" ").pop();
/** 표의 색 값(토큰 · color-mix)을 지금 화면(파랑 값이 걸린 뿌리)에서 계산한 색으로 — 화면이 그린 색과 같은 꼴의 글자로 나온다 */
const wanted = (page) => page.evaluate((values) => {
  const host = document.querySelector("[data-person-profile], [data-person-level]");
  if (!host) return null;
  const out = {};
  for (const [key, value] of Object.entries(values)) { const el = document.createElement("span"); el.style.color = value; host.appendChild(el); out[key] = getComputedStyle(el).color.replace(/\s+/g, ""); el.remove(); }
  return out;
}, { white: LOOK.white, tint: LOOK.tint, accent: LOOK.accent, fill: LOOK.fill, onFill: LOOK.onFill, hair: last(LOOK.hair), ink: PERSON.ink, sub: PERSON.sub, value: PERSON.value, faint: PERSON.faint, danger: PERSON.danger, field: PERSON.field, bubble: PERSON.bubble, menu: PERSON.menu.color, faceLine: last(PERSON.face.border) }).catch(() => null);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** 누르기는 화면 안 문서에서 — ui-rules.mjs 의 page 는 1440px 에서 evaluate 만 휴대폰 틀(iframe) 안으로 보내고 click · keyboard 는 맨 위 문서로 보낸다 */
const tap = (page, selector) => page.evaluate((s) => document.querySelector(s)?.click(), selector);

async function profileLook(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const q = (s) => document.querySelector(s), cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const screen = q("[data-person-profile]"), face = q("[data-person-big-face]"), name = q("[data-person-profile] h1"), ask = q("[data-person-ask]"), card = q("[data-person-card]"), more = q("[data-person-more]"), back = q("[data-person-back]");
    if (!screen || !face || !name || !ask || !card || !more || !back) return null;
    const rows = [...card.querySelectorAll("[data-person-row]")].map((row) => { const label = row.querySelector("span"), value = row.querySelectorAll(":scope > span")[1]; return { text: label?.innerText.trim(), height: Math.round(box(row).height), label: { size: cs(label).fontSize, color: rgb(cs(label).color) }, value: value ? { size: cs(value).fontSize, color: rgb(cs(value).color) } : null, chevron: row.querySelector("svg") ? rgb(cs(row.querySelector("svg")).color) : null, divider: getComputedStyle(row, "::before").content !== "none" ? rgb(getComputedStyle(row, "::before").backgroundColor) : null }; });
    const dots = card.querySelector("[data-person-dots]");
    return { bg: rgb(cs(screen).backgroundColor), width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, tabs: Boolean(q("[data-talk-tabs]")),
      back: { w: Math.round(box(back).width), left: Math.round(box(back).left) }, more: { w: Math.round(box(more).width), right: Math.round(document.documentElement.clientWidth - box(more).right) },
      face: { w: Math.round(box(face).width), border: `${cs(face).borderTopWidth} ${rgb(cs(face).borderTopColor)}`, gap: Math.round(box(face).top - box(back).bottom) },
      name: { size: cs(name).fontSize, weight: Number(cs(name).fontWeight), color: rgb(cs(name).color) },
      line: (() => { const el = name.nextElementSibling; return { size: cs(el).fontSize, color: rgb(cs(el).color), align: cs(el).textAlign }; })(),
      ask: { h: Math.round(box(ask).height), bg: rgb(cs(ask).backgroundColor), color: rgb(cs(ask).color), size: cs(ask).fontSize, radius: cs(ask).borderTopLeftRadius, shadow: cs(ask).boxShadow },
      card: { bg: rgb(cs(card).backgroundColor), border: `${cs(card).borderTopWidth} ${rgb(cs(card).borderTopColor)}`, radius: cs(card).borderTopLeftRadius, left: Math.round(box(card).left), right: Math.round(document.documentElement.clientWidth - box(card).right), gap: Math.round(box(card).top - box(ask).bottom) },
      rows, dots: dots ? { w: Math.round(box(dots).width), on: dots.getAttribute("data-person-dots") } : null };
  });
}

async function levelLook(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const q = (s) => document.querySelector(s), cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const screen = q("[data-person-level]"), card = q("[data-person-level-card]");
    if (!screen || !card) return null;
    const rows = [...card.querySelectorAll("[data-person-level-row]")].map((row) => { const radio = row.querySelector("span"), name = row.querySelector("[class*=name]"), sub = row.querySelector("[class*=sub]"), more = row.querySelector("[data-person-level-more]"), dots = row.querySelector("[data-person-dots]"); return { h: Math.round(box(row).height), checked: row.getAttribute("aria-checked") === "true", bg: rgb(cs(row).backgroundColor), ink: rgb(cs(name).color), radio: { w: Math.round(box(radio).width), bg: rgb(cs(radio).backgroundColor), border: rgb(cs(radio).borderTopColor) }, dots: Math.round(box(dots).width), name: cs(name).fontSize, sub: { size: cs(sub).fontSize, color: rgb(cs(sub).color) }, more: { size: cs(more).fontSize, color: rgb(cs(more).color) } }; });
    return { bg: rgb(cs(screen).backgroundColor), card: { bg: rgb(cs(card).backgroundColor), border: `${cs(card).borderTopWidth} ${rgb(cs(card).borderTopColor)}`, radius: cs(card).borderTopLeftRadius, left: Math.round(box(card).left) }, rows, scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth };
  });
}

async function sheetLook(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const q = (s) => document.querySelector(s), cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const sheet = q("[data-person-level-sheet]");
    if (!sheet) return null;
    const title = sheet.querySelector("h2"), examples = q("[data-person-level-examples]"), pick = q("[data-person-level-pick]"), them = sheet.querySelector("p[data-side=them]"), mine = sheet.querySelector("p[data-side=mine]");
    const W = document.documentElement.clientWidth;
    return { title: { size: cs(title).fontSize, weight: Number(cs(title).fontWeight), text: title.innerText.trim() }, prev: q("[data-person-level-prev]").disabled, next: q("[data-person-level-next]").disabled,
      examples: { bg: rgb(cs(examples).backgroundColor), border: `${cs(examples).borderTopWidth} ${rgb(cs(examples).borderTopColor)}`, left: Math.round(box(examples).left), right: Math.round(W - box(examples).right) },
      them: them ? rgb(cs(them).backgroundColor) : null, mine: mine ? rgb(cs(mine).backgroundColor) : null,
      pick: { h: Math.round(box(pick).height), bg: rgb(cs(pick).backgroundColor), color: rgb(cs(pick).color), radius: cs(pick).borderTopLeftRadius, shadow: cs(pick).boxShadow, left: Math.round(box(pick).left), right: Math.round(W - box(pick).right) } };
  });
}

/** 사람 한 명의 프로필 길을 끝까지 — 마지막에 그 사람을 지운다. check 는 ui-rules.mjs 의 넘침 · 대비 검사 */
export async function personProfile(page, base, width, who, violations, check, shot) {
  const at = `${width}px · 사람 프로필(⑱)`;
  const want = (ok, what) => { if (!ok) violations.push(`${at} · ${who} · ${what}`); };
  await page.evaluate((n) => [...document.querySelectorAll("[data-person]")].find((row) => row.querySelector("[data-person-name]")?.innerText.trim() === n)?.click(), who);
  await page.waitForSelector("[data-person-ask]", { timeout: 15000 }).catch(() => {});
  await sleep(300);
  const p = await profileLook(page).catch(() => null);
  if (!p) { violations.push(`${at} · ${who} · 줄을 눌러도 프로필이 열리지 않았어요(${page.url().replace(base, "")})`); return; }
  if (shot) await shot("12-4-b-프로필");
  const W = await wanted(page);
  if (!W) { violations.push(`${at} · ${who} · 표의 색 값을 화면에서 계산하지 못했어요`); return; }
  want(p.bg === W.white && !p.tabs, `흰 바탕 · 아래 탭 줄 없음이 아니에요(${p.bg} · 탭 ${p.tabs})`);
  want(p.back.w === 44 && p.back.left === 16 && p.more.w === 44 && p.more.right === 16, `← · ⋯ 원이 44 · 양쪽 16 이 아니에요(${JSON.stringify([p.back, p.more])})`);
  want(p.face.w === 100 && p.face.border === `1px ${W.faceLine}` && Math.abs(p.face.gap - 20) <= 1, `얼굴 원 ${JSON.stringify(p.face)} ≠ 100 · 테두리 1 ${W.faceLine} · 단추 아래 20`);
  want(p.name.size === "21px" && p.name.weight >= 700 && p.name.color === W.ink, `이름 ${JSON.stringify(p.name)} ≠ 21 굵게 ${W.ink}`);
  want(p.line.size === "15px" && p.line.color === W.sub && p.line.align === "center", `설명 ${JSON.stringify(p.line)} ≠ 15 ${W.sub} 가운데`);
  want(p.ask.h === 48 && p.ask.bg === W.fill && p.ask.color === W.onFill && p.ask.size === "16px" && p.ask.radius === CORNER && p.ask.shadow === LOOK.button.shadow, `[AI에게 부탁하기] ${JSON.stringify(p.ask)} ≠ 납작한 파란 단추(${W.fill} · 글 ${W.onFill} · 모서리 ${LOOK.button.radius} · 그림자 없음) 48 · 16`);
  want(p.card.bg === W.white && p.card.border === `1px ${W.hair}` && p.card.radius === CORNER && p.card.left === 20 && p.card.right === 20 && Math.abs(p.card.gap - 32) <= 1, `카드 ${JSON.stringify(p.card)} ≠ 흰 바탕 · 가는 선 테두리(${W.hair}) r24 · 좌우 20 · 단추 아래 32`);
  want(p.rows.length === 4 && p.rows.every((row) => row.height === 52 && row.label.size === "17px" && row.label.color === W.ink && row.value?.size === "15px" && row.value?.color === W.value), `줄 ${JSON.stringify(p.rows)} ≠ 52 · 이름 17 ${W.ink} · 값 15 ${W.value}`);
  want(p.rows.slice(1).every((row) => row.divider === W.hair && row.chevron === W.faint), `둘째 줄부터 구분선 ${W.hair} · › ${W.faint} 가 아니에요(${JSON.stringify(p.rows.slice(1))})`);
  // 줄 이름은 우리 모양 표(own-look people.profileRows — 참고 앱 doc10/12-4/card.rows 와 일부러 다르다). 줄 순서는 실측 그대로
  want(JSON.stringify(p.rows.map((row) => row.text)) === JSON.stringify(own("people.profileRows")), `줄 순서 ${JSON.stringify(p.rows.map((row) => row.text))} ≠ 관계 · 공개 범위 · 연락처 그룹 · 당부(실측 12-4-b)`);
  want(p.dots?.w === 8 && p.dots?.on === "1", `공개 범위 점 아이콘 8 · 기본 1단계가 아니에요(${JSON.stringify(p.dots)})`);
  want(p.scroll <= p.width, `가로 넘침(${p.scroll} > ${p.width})`);
  await check(page, `사람 프로필(${who})`, width);
  // ⋯ 메뉴
  await tap(page, "[data-person-more]"); await sleep(200);
  const menu = await page.evaluate(() => { const m = document.querySelector("[data-person-menu]"); if (!m) return null; const s = getComputedStyle(m), b = m.getBoundingClientRect(), item = m.querySelector("[data-person-remove]"), first = m.querySelector("button"); return { first: getComputedStyle(first).color.replace(/\s+/g, ""), w: Math.round(b.width), radius: s.borderTopLeftRadius, items: [...m.querySelectorAll("button")].map((el) => el.innerText.trim()), color: getComputedStyle(item).color.replace(/\s+/g, ""), h: Math.round(item.getBoundingClientRect().height), right: Math.round(document.documentElement.clientWidth - b.right) }; });
  if (shot) await shot("12-4-c-메뉴");
  want(menu && menu.w === 170 && menu.radius === CORNER && menu.h === LOOK.tap && menu.right === 28 && menu.color === W.danger && menu.first === W.menu && JSON.stringify(menu.items) === JSON.stringify(["이름 바꾸기", "차단", "연락처 삭제"]), `⋯ 메뉴 ${JSON.stringify(menu)} ≠ 너비 170 · r20 · 줄 ${LOOK.tap}(누르는 자리 — 잰 값보다 크게) · 오른쪽 28 · 이름 바꾸기 · 차단 · 위험 색(${W.danger}) 연락처 삭제(차례는 실측 12-4-c)`);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); await sleep(150);
  want(!(await page.$("[data-person-menu]")), "Esc 로 메뉴가 닫히지 않아요");
  // 공개 범위 단계
  await tap(page, "[data-person-row=level]");
  await page.waitForSelector("[data-person-level-card]", { timeout: 15000 }).catch(() => {});
  await sleep(300);
  const l = await levelLook(page).catch(() => null);
  if (!l) { violations.push(`${at} · ${who} · 공개 범위 줄을 눌러도 단계 화면이 열리지 않았어요(${page.url().replace(base, "")})`); return; }
  if (shot) await shot("12-4-d-단계");
  want(l.bg === W.white && l.card.bg === W.white && l.card.border === `1px ${W.hair}` && l.card.radius === CORNER && l.card.left === 16, `단계 화면 ${l.bg} · 카드 ${JSON.stringify(l.card)} ≠ 흰 바탕 · 가는 선 테두리(${W.hair}) 카드 r27 · 좌우 16`);
  want(l.rows.length === 4 && l.rows.every((row) => row.h === 69 && row.radio.w === 20 && row.name === "17px" && row.sub.size === "14px" && row.sub.color === W.sub && row.more.size === "13px" && row.more.color === W.sub && row.dots === 10), `단계 줄 ${JSON.stringify(l.rows)} ≠ 69 · 라디오 20 · 점 10 · 이름 17 · 한 줄 14 ${W.sub} · 자세히 13 ${W.sub}`);
  want(l.rows[0]?.checked && l.rows[0].radio.bg === W.fill && l.rows[0].bg === W.tint && l.rows[0].ink === W.accent && l.rows.slice(1).every((row) => !row.checked && row.radio.border === W.faint && row.ink === W.ink), `기본 1단계만 파란 라디오 · 파란 기운 · 파란 이름, 나머지 테두리 ${W.faint} 가 아니에요(${JSON.stringify(l.rows.map((row) => [row.checked, row.bg, row.ink, row.radio]))})`);
  want(l.scroll <= l.width, `단계 화면 가로 넘침(${l.scroll} > ${l.width})`);
  await check(page, `공개 범위 단계(${who})`, width);
  await tap(page, "[data-person-level-row='3']"); await sleep(200);
  want((await levelLook(page))?.rows[2]?.checked, "셋째 단계를 눌러도 골라지지 않았어요");
  // '자세히' 시트 — 4단계로 넘겨 보고 [이 단계로 고르기]
  await tap(page, "[data-person-level-more='3']");
  await page.waitForSelector("[data-person-level-sheet]", { timeout: 8000 }).catch(() => {});
  await tap(page, "[data-person-level-next]"); await sleep(250);
  const s = await sheetLook(page).catch(() => null);
  if (shot) await shot("12-4-e-자세히");
  want(s && s.title.size === "19px" && s.title.weight >= 700 && s.next && !s.prev, `시트 제목 · 넘기기 ${JSON.stringify(s && { title: s.title, prev: s.prev, next: s.next })} ≠ 19 굵게 · 마지막 단계에서 › 못 누름`);
  want(s && s.examples.bg === W.white && s.examples.border === `1px ${W.hair}` && s.examples.left === 20 && s.examples.right === 20 && s.them === W.bubble && s.mine === W.tint, `예시 상자 · 말풍선 ${JSON.stringify(s && { examples: s.examples, them: s.them, mine: s.mine })} ≠ 흰 바탕 · 가는 선 테두리 좌우 20 · 상대 ${W.bubble} · 내 AI 파란 기운 ${W.tint}`);
  want(s && s.pick.h === 63 && s.pick.bg === W.fill && s.pick.color === W.onFill && s.pick.radius === CORNER && s.pick.shadow === LOOK.button.shadow && s.pick.left === 20 && s.pick.right === 20, `[이 단계로 고르기] ${JSON.stringify(s?.pick)} ≠ 납작한 파란 단추(${W.fill} · 모서리 ${LOOK.button.radius} · 그림자 없음) 63 · 좌우 20`);
  await check(page, `공개 범위 자세히(${who})`, width);
  await tap(page, "[data-person-level-pick]"); await sleep(250);
  want(!(await page.$("[data-person-level-sheet]")) && (await levelLook(page))?.rows[3]?.checked, "[이 단계로 고르기]를 눌러도 닫히지 않았거나 넷째 단계가 골라지지 않았어요");
  // 프로필로 돌아가 값 확인 → 지우기
  await tap(page, "[data-person-level-back]");
  await page.waitForSelector("[data-person-ask]", { timeout: 15000 }).catch(() => {});
  await sleep(250);
  want((await profileLook(page))?.dots?.on === "4", "고른 단계(4)가 프로필 값에 보이지 않아요");
  // 줄 ①③④ · 이름 바꾸기 · 차단 — 고치는 시트(구현(대입) 공개 범위 '자세히' 시트 틀)에서 저장하면 줄 값이 바뀐다
  const type = (text) => page.evaluate((value) => { const el = document.querySelector("[data-person-edit-input]"); if (!el) return false; const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); return true; }, text);
  const rowValue = (id) => page.evaluate((key) => document.querySelector(`[data-person-row=${key}]`)?.querySelectorAll(":scope > span")[1]?.innerText.trim() ?? null, id);
  want((await rowValue("relation")) === "없음" && (await rowValue("note")) === "없음", "적지 않은 관계 · 당부 값이 '없음'이 아니에요");
  await tap(page, "[data-person-row=group]"); await sleep(250);
  const sheet = await page.evaluate(() => { const f = document.querySelector("[data-person-edit=group]"), save = document.querySelector("[data-person-edit-save]"); return f && save ? { save: Math.round(save.getBoundingClientRect().height), color: getComputedStyle(save).color.replace(/\s+/g, "") } : null; });
  const chip = await page.evaluate(() => { const c = document.querySelector("[data-person-edit-group][aria-checked=true]"); if (!c) return null; const after = getComputedStyle(c, "::after"); return { h: Math.round(c.getBoundingClientRect().height), reach: Math.round(c.getBoundingClientRect().height - parseFloat(after.top) - parseFloat(after.bottom)), bg: getComputedStyle(c).backgroundColor.replace(/\s+/g, ""), color: getComputedStyle(c).color.replace(/\s+/g, "") }; });
  want(sheet && sheet.save === 48 && sheet.color === W.accent, `연락처 그룹 시트 '완료' ${JSON.stringify(sheet)} ≠ 화면의 파란 글(${W.accent}) 단추(자리는 실측 12-16-a)`);
  want(chip && chip.h === 31 && chip.bg === W.tint && chip.color === W.accent && chip.reach >= LOOK.tap, `고른 그룹 칩 ${JSON.stringify(chip)} ≠ 31(앱 코드 23 C-11) · 파란 기운 ${W.tint} · 파란 글 ${W.accent} · 누르는 자리 ${LOOK.tap} 이상`);
  if (shot) await shot("12-4-f-연락처그룹-시트");
  await tap(page, "[data-person-edit-group=partner]"); await tap(page, "[data-person-edit-save]"); await sleep(250);
  want((await rowValue("group")) === "거래처", `연락처 그룹을 거래처로 저장해도 줄 값이 ${await rowValue("group")} 이에요`);
  await tap(page, "[data-person-row=relation]"); await sleep(250);
  want(await type("홀 매니저"), "관계 시트에 글 칸이 없어요");
  await tap(page, "[data-person-edit-save]"); await sleep(250);
  want((await rowValue("relation")) === "홀 매니저", "관계를 저장해도 줄 값이 바뀌지 않아요");
  await tap(page, "[data-person-row=note]"); await sleep(250);
  want(await type("오후에만 연락해 줘"), "당부 시트에 글 칸이 없어요");
  const note = await page.evaluate(() => { const el = document.querySelector("[data-person-edit=note] textarea"); if (!el) return null; const cs = getComputedStyle(el); return { h: Math.round(el.getBoundingClientRect().height), bg: cs.backgroundColor.replace(/\s+/g, ""), radius: cs.borderTopLeftRadius, size: cs.fontSize }; });
  want(note && note.h === 283 && note.bg === W.field && note.radius === CORNER && note.size === "18px", `당부 상자 ${JSON.stringify(note)} ≠ 칸 바탕 ${W.field} · 283 r20 · 18(크기는 실측 12-16-c)`);
  if (shot) await shot("12-4-g-당부-시트");
  await tap(page, "[data-person-edit-save]"); await sleep(250);
  want((await rowValue("note")) === "오후에만 연락해 줘", "당부를 저장해도 줄 값이 바뀌지 않아요");
  const renamed = `${who} 님`;
  await tap(page, "[data-person-more]"); await sleep(200); await tap(page, "[data-person-rename]"); await sleep(250);
  want(await type(renamed), "이름 바꾸기 시트에 글 칸이 없어요");
  const rename = await page.evaluate(() => { const i = document.querySelector("[data-person-edit=name] [data-person-edit-input]"), s = document.querySelector("[data-person-edit=name] [data-person-edit-save]"), c = document.querySelector("[data-person-edit=name] [data-person-edit-cancel]"); if (!i || !s || !c) return null; const cs = (el) => getComputedStyle(el), r = (el) => el.getBoundingClientRect(); return { h: Math.round(r(i).height), bg: cs(i).backgroundColor.replace(/\s+/g, ""), radius: cs(i).borderTopLeftRadius, save: [Math.round(r(s).width) >= 70, Math.round(r(s).height), cs(s).backgroundColor.replace(/\s+/g, ""), cs(s).borderTopLeftRadius], cancel: cs(c).color.replace(/\s+/g, ""), right: r(s).left > r(c).left }; });
  want(rename && rename.h === 48 && rename.bg === W.field && rename.radius === CORNER && rename.save[0] && rename.save[1] === 48 && rename.save[2] === W.fill && rename.save[3] === CORNER && rename.cancel === W.sub && rename.right, `이름 바꾸기 시트 ${JSON.stringify(rename)} ≠ 칸 ${W.field} 48 r16 · 취소 ${W.sub} · 저장 납작한 파란 단추(${W.fill} · 모서리 ${LOOK.button.radius}) 70×48 오른쪽(크기 · 자리는 실측 12-16-d)`);
  if (shot) await shot("12-16-d-이름바꾸기");
  await tap(page, "[data-person-edit-save]"); await sleep(250);
  want((await page.evaluate(() => document.querySelector("[data-person-profile] h1")?.innerText.trim())) === renamed, "이름 바꾸기가 프로필 이름에 보이지 않아요");
  await tap(page, "[data-person-more]"); await sleep(200); await tap(page, "[data-person-block]"); await sleep(250);
  want(await page.evaluate(() => Boolean(document.querySelector("[data-person-edit=block]")) && Boolean(document.querySelector("[data-person-ask]"))), "차단은 확인 시트를 먼저 띄워야 해요(앱 코드 confirm_destructive)");
  await tap(page, "[data-person-edit-save]"); await sleep(250);
  want(await page.evaluate(() => Boolean(document.querySelector("[data-person-blocked]")) && !document.querySelector("[data-person-ask]")), "차단해도 [AI에게 부탁하기]가 남아 있어요");
  if (shot) await shot("12-4-h-차단");
  await tap(page, "[data-person-more]"); await sleep(200);
  want((await page.evaluate(() => document.querySelector("[data-person-block]")?.innerText.trim())) === "차단 풀기", "차단한 뒤 메뉴가 '차단 풀기'가 아니에요");
  await tap(page, "[data-person-block]"); await sleep(250);
  want(await page.evaluate(() => Boolean(document.querySelector("[data-person-ask]"))), "차단을 풀어도 [AI에게 부탁하기]가 돌아오지 않아요");
  await check(page, `사람 프로필 고친 뒤(${who})`, width);
  who = renamed;
  await tap(page, "[data-person-more]"); await sleep(200);
  await tap(page, "[data-person-remove]");
  await page.waitForSelector("[data-people]", { timeout: 15000 }).catch(() => {});
  await sleep(300);
  want(!(await page.evaluate((n) => [...document.querySelectorAll("[data-person] [data-person-name]")].some((el) => el.innerText.trim() === n), who)), "'연락처 삭제' 뒤에도 사람 탭에 줄이 남아 있어요");
}

