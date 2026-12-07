/*
 * 화면 규칙 ⑱ — 사람 프로필 · 공개 범위 단계 · '자세히' 시트가 참고 앱 실측 값 그대로인가(명세 10 §12-4 · 캡처 12-4-b~e 픽셀 값, 소스 쪽은 scripts/person-profile.test.ts).
 * 사람 탭(규칙 ⑬)에서 사람을 더한 뒤 부른다: 줄을 누르면 프로필 → 값 재기 → 공개 범위 줄 → 단계 화면 값 → 셋째 단계 고르기 → '자세히' 시트(넘기기 · 고르기) → 프로필 값 바뀜
 * → ⋯ → '연락처 삭제' → 묻는 시트([취소]면 그대로) → [삭제] → 사람 탭에 그 줄이 없다. 휴대폰은 375 · 412px 둘 다 넘침 없음. scripts/ui-rules.mjs 의 ⑬ 이 사람마다 부른다.
 */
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
      ask: { h: Math.round(box(ask).height), bg: rgb(cs(ask).backgroundColor), color: rgb(cs(ask).color), size: cs(ask).fontSize, pill: parseFloat(cs(ask).borderTopLeftRadius) >= box(ask).height / 2 - 0.5 },
      card: { bg: rgb(cs(card).backgroundColor), radius: cs(card).borderTopLeftRadius, left: Math.round(box(card).left), right: Math.round(document.documentElement.clientWidth - box(card).right), gap: Math.round(box(card).top - box(ask).bottom) },
      rows, dots: dots ? { w: Math.round(box(dots).width), on: dots.getAttribute("data-person-dots") } : null };
  });
}

async function levelLook(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const q = (s) => document.querySelector(s), cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const screen = q("[data-person-level]"), card = q("[data-person-level-card]");
    if (!screen || !card) return null;
    const rows = [...card.querySelectorAll("[data-person-level-row]")].map((row) => { const radio = row.querySelector("span"), name = row.querySelector("[class*=name]"), sub = row.querySelector("[class*=sub]"), more = row.querySelector("[data-person-level-more]"), dots = row.querySelector("[data-person-dots]"); return { h: Math.round(box(row).height), checked: row.getAttribute("aria-checked") === "true", radio: { w: Math.round(box(radio).width), bg: rgb(cs(radio).backgroundColor), border: rgb(cs(radio).borderTopColor) }, dots: Math.round(box(dots).width), name: cs(name).fontSize, sub: { size: cs(sub).fontSize, color: rgb(cs(sub).color) }, more: { size: cs(more).fontSize, color: rgb(cs(more).color) } }; });
    return { bg: rgb(cs(screen).backgroundColor), card: { bg: rgb(cs(card).backgroundColor), radius: cs(card).borderTopLeftRadius, left: Math.round(box(card).left) }, rows, scroll: document.documentElement.scrollWidth, width: document.documentElement.clientWidth };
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
      examples: { bg: rgb(cs(examples).backgroundColor), left: Math.round(box(examples).left), right: Math.round(W - box(examples).right) },
      them: them ? rgb(cs(them).backgroundColor) : null, mine: mine ? rgb(cs(mine).backgroundColor) : null,
      pick: { h: Math.round(box(pick).height), bg: rgb(cs(pick).backgroundColor), left: Math.round(box(pick).left), right: Math.round(W - box(pick).right) } };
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
  want(p.bg === "rgb(255,255,255)" && !p.tabs, `흰 바탕 · 아래 탭 줄 없음이 아니에요(${p.bg} · 탭 ${p.tabs})`);
  want(p.back.w === 44 && p.back.left === 16 && p.more.w === 44 && p.more.right === 16, `← · ⋯ 원이 44 · 양쪽 16 이 아니에요(${JSON.stringify([p.back, p.more])})`);
  want(p.face.w === 100 && p.face.border === "1px rgb(242,242,242)" && Math.abs(p.face.gap - 20) <= 1, `얼굴 원 ${JSON.stringify(p.face)} ≠ 100 · 테두리 1 #F2F2F2 · 단추 아래 20`);
  want(p.name.size === "21px" && p.name.weight >= 700 && p.name.color === "rgb(0,0,0)", `이름 ${JSON.stringify(p.name)} ≠ 21 굵게 #000`);
  want(p.line.size === "15px" && p.line.color === "rgb(127,127,127)" && p.line.align === "center", `설명 ${JSON.stringify(p.line)} ≠ 15 #7F7F7F 가운데`);
  want(p.ask.h === 48 && p.ask.bg === "rgb(0,0,0)" && p.ask.color === "rgb(255,255,255)" && p.ask.size === "16px" && p.ask.pill, `[AI에게 부탁하기] ${JSON.stringify(p.ask)} ≠ 검정 알약 48 · 흰 16`);
  want(p.card.bg === "rgb(250,250,250)" && p.card.radius === "24px" && p.card.left === 20 && p.card.right === 20 && Math.abs(p.card.gap - 32) <= 1, `카드 ${JSON.stringify(p.card)} ≠ #FAFAFA r24 · 좌우 20 · 알약 아래 32`);
  want(p.rows.length === 4 && p.rows.every((row) => row.height === 52 && row.label.size === "17px" && row.label.color === "rgb(0,0,0)" && row.value?.size === "15px" && row.value?.color === "rgb(125,125,125)"), `줄 ${JSON.stringify(p.rows)} ≠ 52 · 이름 17 #000 · 값 15 #7D7D7D`);
  want(p.rows.slice(1).every((row) => row.divider === "rgb(225,225,225)" && row.chevron === "rgb(175,175,175)"), `둘째 줄부터 구분선 #E1E1E1 · › #AFAFAF 가 아니에요(${JSON.stringify(p.rows.slice(1))})`);
  want(JSON.stringify(p.rows.map((row) => row.text)) === JSON.stringify(["나와의 관계", "정보 공개 범위", "연락처 그룹", "AI에게 당부"]), `줄 순서 ${JSON.stringify(p.rows.map((row) => row.text))} ≠ 관계 · 공개 범위 · 연락처 그룹 · 당부(실측 12-4-b)`);
  want(p.dots?.w === 8 && p.dots?.on === "1", `공개 범위 점 아이콘 8 · 기본 1단계가 아니에요(${JSON.stringify(p.dots)})`);
  want(p.scroll <= p.width, `가로 넘침(${p.scroll} > ${p.width})`);
  await check(page, `사람 프로필(${who})`, width);
  // ⋯ 메뉴
  await tap(page, "[data-person-more]"); await sleep(200);
  const menu = await page.evaluate(() => { const m = document.querySelector("[data-person-menu]"); if (!m) return null; const s = getComputedStyle(m), b = m.getBoundingClientRect(), item = m.querySelector("[data-person-remove]"), first = m.querySelector("button"); return { first: getComputedStyle(first).color.replace(/\s+/g, ""), w: Math.round(b.width), radius: s.borderTopLeftRadius, items: [...m.querySelectorAll("button")].map((el) => el.innerText.trim()), color: getComputedStyle(item).color.replace(/\s+/g, ""), h: Math.round(item.getBoundingClientRect().height), right: Math.round(document.documentElement.clientWidth - b.right) }; });
  if (shot) await shot("12-4-c-메뉴");
  want(menu && menu.w === 170 && menu.radius === "20px" && menu.h === 36 && menu.right === 28 && menu.color === "rgb(249,110,110)" && menu.first === "rgb(76,76,76)" && JSON.stringify(menu.items) === JSON.stringify(["이름 바꾸기", "차단", "연락처 삭제"]), `⋯ 메뉴 ${JSON.stringify(menu)} ≠ 너비 170 · r20 · 줄 36 · 오른쪽 28 · 이름 바꾸기 · 차단 · 빨간 연락처 삭제(실측 12-4-c)`);
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))); await sleep(150);
  want(!(await page.$("[data-person-menu]")), "Esc 로 메뉴가 닫히지 않아요");
  // 공개 범위 단계
  await tap(page, "[data-person-row=level]");
  await page.waitForSelector("[data-person-level-card]", { timeout: 15000 }).catch(() => {});
  await sleep(300);
  const l = await levelLook(page).catch(() => null);
  if (!l) { violations.push(`${at} · ${who} · 공개 범위 줄을 눌러도 단계 화면이 열리지 않았어요(${page.url().replace(base, "")})`); return; }
  if (shot) await shot("12-4-d-단계");
  want(l.bg === "rgb(247,247,247)" && l.card.bg === "rgb(255,255,255)" && l.card.radius === "27px" && l.card.left === 16, `단계 화면 ${l.bg} · 카드 ${JSON.stringify(l.card)} ≠ #F7F7F7 · 흰 r27 · 좌우 16`);
  want(l.rows.length === 4 && l.rows.every((row) => row.h === 69 && row.radio.w === 20 && row.name === "17px" && row.sub.size === "14px" && row.sub.color === "rgb(127,127,127)" && row.more.size === "13px" && row.more.color === "rgb(127,127,127)" && row.dots === 10), `단계 줄 ${JSON.stringify(l.rows)} ≠ 69 · 라디오 20 · 점 10 · 이름 17 · 한 줄 14 #7F7F7F · 자세히 13 #7F7F7F`);
  want(l.rows[0]?.checked && l.rows[0].radio.bg === "rgb(0,0,0)" && l.rows.slice(1).every((row) => !row.checked && row.radio.border === "rgb(178,178,178)"), "기본 1단계만 검정 라디오 · 나머지 테두리 #B2B2B2 가 아니에요");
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
  want(s && s.examples.bg === "rgb(250,250,250)" && s.examples.left === 20 && s.examples.right === 20 && s.them === "rgb(235,235,235)" && s.mine === "rgb(230,238,249)", `예시 상자 · 말풍선 ${JSON.stringify(s && { examples: s.examples, them: s.them, mine: s.mine })} ≠ #FAFAFA 좌우 20 · #EBEBEB · #E6EEF9`);
  want(s && s.pick.h === 63 && s.pick.bg === "rgb(0,0,0)" && s.pick.left === 20 && s.pick.right === 20, `[이 단계로 고르기] ${JSON.stringify(s?.pick)} ≠ 검정 63 · 좌우 20`);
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
  const chip = await page.evaluate(() => { const c = document.querySelector("[data-person-edit-group][aria-checked=true]"); return c ? { h: Math.round(c.getBoundingClientRect().height), bg: getComputedStyle(c).backgroundColor.replace(/\s+/g, "") } : null; });
  want(sheet && sheet.save === 48 && sheet.color === "rgb(71,151,239)", `연락처 그룹 시트 '완료' ${JSON.stringify(sheet)} ≠ 파랑 #4797EF 글 단추(실측 12-16-a)`);
  want(chip && chip.h === 31 && chip.bg === "rgb(0,0,0)", `고른 그룹 칩 ${JSON.stringify(chip)} ≠ 31 검정(앱 코드 23 C-11)`);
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
  want(note && note.h === 283 && note.bg === "rgb(239,239,239)" && note.radius === "20px" && note.size === "18px", `당부 상자 ${JSON.stringify(note)} ≠ #EFEFEF 283 r20 · 18(실측 12-16-c)`);
  if (shot) await shot("12-4-g-당부-시트");
  await tap(page, "[data-person-edit-save]"); await sleep(250);
  want((await rowValue("note")) === "오후에만 연락해 줘", "당부를 저장해도 줄 값이 바뀌지 않아요");
  const renamed = `${who} 님`;
  await tap(page, "[data-person-more]"); await sleep(200); await tap(page, "[data-person-rename]"); await sleep(250);
  want(await type(renamed), "이름 바꾸기 시트에 글 칸이 없어요");
  const rename = await page.evaluate(() => { const i = document.querySelector("[data-person-edit=name] [data-person-edit-input]"), s = document.querySelector("[data-person-edit=name] [data-person-edit-save]"), c = document.querySelector("[data-person-edit=name] [data-person-edit-cancel]"); if (!i || !s || !c) return null; const cs = (el) => getComputedStyle(el), r = (el) => el.getBoundingClientRect(); return { h: Math.round(r(i).height), bg: cs(i).backgroundColor.replace(/\s+/g, ""), radius: cs(i).borderTopLeftRadius, save: [Math.round(r(s).width) >= 70, Math.round(r(s).height), cs(s).backgroundColor.replace(/\s+/g, "")], cancel: cs(c).color.replace(/\s+/g, ""), right: r(s).left > r(c).left }; });
  want(rename && rename.h === 48 && rename.bg === "rgb(247,247,247)" && rename.radius === "16px" && rename.save[0] && rename.save[1] === 48 && rename.save[2] === "rgb(0,0,0)" && rename.cancel === "rgb(127,127,127)" && rename.right, `이름 바꾸기 시트 ${JSON.stringify(rename)} ≠ 칸 #F7F7F7 48 r16 · 취소 #7F7F7F · 저장 검정 알약 70×48 오른쪽(실측 12-16-d)`);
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
  // 지우는 단추는 한 번 묻는다(2026-12-07 사이트 점검 B-39) — 묻는 시트가 뜨고, [취소]면 그대로 · [삭제]면 지운다
  await tap(page, "[data-person-remove]"); await sleep(250);
  want(await page.evaluate(() => Boolean(document.querySelector('[data-person-edit="remove"]')) && Boolean(document.querySelector("[data-person-profile] [data-page-title]"))), "'연락처 삭제'를 눌렀는데 묻는 시트 없이 바로 지웠어요");
  await tap(page, "[data-person-edit-cancel]"); await sleep(200);
  want(await page.evaluate(() => !document.querySelector("[data-person-edit]") && Boolean(document.querySelector("[data-person-profile] [data-page-title]"))), "삭제 확인에서 [취소]를 눌렀는데 프로필이 남지 않았어요");
  await tap(page, "[data-person-more]"); await sleep(200);
  await tap(page, "[data-person-remove]"); await sleep(250);
  await tap(page, '[data-person-edit="remove"] [data-person-edit-save]');
  await page.waitForSelector("[data-people]", { timeout: 15000 }).catch(() => {});
  await sleep(300);
  want(!(await page.evaluate((n) => [...document.querySelectorAll("[data-person] [data-person-name]")].some((el) => el.innerText.trim() === n), who)), "'연락처 삭제' 뒤에도 사람 탭에 줄이 남아 있어요");
}

