/*
 * 화면 규칙 ㉒ — 대화 카드 나머지가 값 한 곳(lib/talk/cards-rest-values.json)과 같은가 + 누르면 정해진 길로 가는가. 소스 쪽은 scripts/talk-cards-rest.test.ts.
 * 확인 화면 /dev/talk-cards 의 [data-rest-fixture] 를 375 · 412px 에서 getComputedStyle · 상자 크기로 잰다:
 *   금고 로그인 대기  흰 r22 · 안쪽 14 · 그림자 · 제목 17 · 입력칸 #F4F4F4 44 r12 · 칸 비면 [로그인] #C0C0C0 44 알약 · 안내 상자 50 테두리 #F0F0F0
 *                    두 칸을 채우면 [로그인]이 검정 → 누르면 정해진 손님 말 하나 · 칸이 비워진다 · 접기 → 흰 알약 52 → 다시 펼침 · '기억나지 않나요' → 메뉴 두 줄
 *   대체됨  #F6F6F6 47 알약 · 제목 17 #7B7B7B · 누를 수 없음      답함  #F6F6F6 50 알약 · ✓ · 16 #626262 · 다음 말풍선과 12
 *   인증 코드 · 결제 카드 = 로그인 카드 틀(흰 r22 · 큰 단추 44) · 결제 [카드 정보 입력] = /plan/pay 링크     연결 = #F4F4F4 56 알약 → 연결 화면
 *   제안  #F4F4F4 r22 · 흰 줄 40(두 줄이면 더 높다) r16 · 줄 사이 4 · 안쪽 8 · 누르면 그 글이 손님 말     중단됨 12 #B2B2B2
 *   사진 없는 비교 줄 = 사진 자리 없이 글이 가로 가득 · 잠긴 앱 화면(?lock=1) = 앱 코드 23 C-1(흰 화면 · 아이콘 44 · 간격 24 · 제목 17 · 검정 캡슐 44)
 */
import { readFileSync } from "node:fs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const VALUES = JSON.parse(readFileSync(new URL("../lib/talk/cards-rest-values.json", import.meta.url), "utf8"));
const v = (group, name) => VALUES[group].vars[name];
import { tl } from "../lib/look/toss.mjs";
import { CORNER, editorialRgb } from "../lib/look/editorial.mjs";
const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`; };

async function look(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const q = (s) => document.querySelector(s), cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const font = (el) => el ? { size: cs(el).fontSize, color: rgb(cs(el).color) } : null;
    const card = q("[data-rest-fixture=login-waiting] [data-rest-card=login]");
    const inputs = card ? [...card.querySelectorAll("[data-rest-input]")] : [];
    const go = card?.querySelector("[data-rest-go]"), safe = card?.querySelector("[data-rest-safe]"), title = card?.querySelector("[class*=title]");
    const old = q("[data-rest-fixture=login-superseded] [data-rest-state=superseded]"), done = q("[data-rest-fixture=login-answered] [data-rest-state=answered]");
    const doneNext = q("[data-rest-fixture=login-answered] > p");
    const otp = q("[data-rest-fixture=otp-waiting] [data-rest-card=otp]"), pay = q("[data-rest-fixture=payment-waiting] [data-rest-card=payment]");
    const link = q("[data-rest-fixture=connections] [data-rest-card=connections]");
    const sug = q("[data-rest-fixture=suggestions-waiting] [data-rest-card=suggestions]"), rows = sug ? [...sug.querySelectorAll("[data-rest-suggestion]")] : [];
    const cut = q("[data-rest-fixture=interrupted]"), nophoto = q("[data-rest-fixture=compare-nophoto] [data-talk-compare-item]");
    return {
      view: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
      login: card ? { bg: rgb(cs(card).backgroundColor), radius: cs(card).borderTopLeftRadius, pad: cs(card).paddingLeft, shadow: cs(card).boxShadow !== "none", title: font(title),
        inputs: inputs.map((el) => ({ h: Math.round(box(el).height), bg: rgb(cs(el).backgroundColor), radius: cs(el).borderTopLeftRadius, size: cs(el).fontSize })),
        go: go ? { h: Math.round(box(go).height), bg: rgb(cs(go).backgroundColor), disabled: go.disabled, radius: cs(go).borderTopLeftRadius } : null,
        safe: safe ? { h: Math.round(box(safe).height), border: rgb(cs(safe).borderTopColor), href: safe.getAttribute("href") } : null } : null,
      old: old ? { h: Math.round(box(old).height), bg: rgb(cs(old).backgroundColor), events: cs(old).pointerEvents, title: font(old.querySelector("[class*=oldTitle]")) } : null,
      done: done ? { h: Math.round(box(done).height), bg: rgb(cs(done).backgroundColor), size: cs(done).fontSize, color: rgb(cs(done).color), gap: doneNext ? Math.round(box(doneNext).top - box(done).bottom) : null } : null,
      otp: otp ? { bg: rgb(cs(otp).backgroundColor), radius: cs(otp).borderTopLeftRadius, go: Math.round(box(otp.querySelector("[data-rest-go]")).height), mode: otp.querySelector("input")?.inputMode } : null,
      pay: pay ? { bg: rgb(cs(pay).backgroundColor), radius: cs(pay).borderTopLeftRadius, shadow: cs(pay).boxShadow !== "none", w: Math.round(box(pay).width), href: pay.querySelector("[data-rest-go]")?.getAttribute("href"), go: Math.round(box(pay.querySelector("[data-rest-go]")).height),
        title: font(pay.querySelector("[class*=payTitle]")), line: font(pay.querySelector("[class*=payLine]")), shield: pay.querySelector("[data-rest-safe]")?.getAttribute("href"), box: Boolean(pay.querySelector("[class*=safe]:not([data-rest-safe])")) } : null,
      link: link ? { bg: rgb(cs(link).backgroundColor), radius: cs(link).borderTopLeftRadius, head: Math.round(box(link.firstElementChild).height), title: font(link.querySelector("[class*=conTitle]")), more: font(link.querySelector("[data-rest-con-more]")), href: link.querySelector("[data-rest-con-more]")?.getAttribute("href"),
        rows: [...link.querySelectorAll("[data-rest-con-row]")].map((row, i, all) => ({ h: Math.round(box(row).height), bg: rgb(cs(row).backgroundColor), left: Math.round(box(row).left - box(link).left - link.clientLeft), gap: i ? Math.round(box(row).top - box(all[i - 1]).bottom) : null, name: font(row.querySelector("[class*=conName]")), go: font(row.querySelector("a")) })) } : null,
      sug: sug ? { bg: rgb(cs(sug).backgroundColor), radius: cs(sug).borderTopLeftRadius, head: font(sug.querySelector("p")),
        rows: rows.map((row, i) => ({ h: Math.round(box(row).height), bg: rgb(cs(row).backgroundColor), radius: cs(row).borderTopLeftRadius, left: Math.round(box(row).left - box(sug).left - sug.clientLeft), gap: i ? Math.round(box(row).top - box(rows[i - 1]).bottom) : null })) } : null,
      cut: cut ? { mark: Boolean(cut.querySelector("[data-talk-interrupted]")) || /중단됨/.test(cut.textContent) } : null, nophoto: nophoto ? { img: Boolean(nophoto.querySelector("img")), textLeft: Math.round(box(nophoto.querySelector("[class*=text]")).left - box(nophoto).left) } : null,
    };
  });
}

export async function cardsRestRule(page, base, width, mobile, violations, check) {
  await page.goto(`${base}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-rest-fixture=login-waiting] [data-rest-card=login]", { timeout: 20000 }).catch(() => {});
  for (const at of mobile ? [width, 412] : [width]) {
    if (at !== width) { await page.setViewport({ width: at, height: 915, isMobile: true, hasTouch: true }); await sleep(400); }
    const where = `${at}px · 대화 카드 나머지(㉒)`;
    const want = (ok, what) => { if (!ok) violations.push(`${where} · ${what}`); };
    const m = await look(page).catch(() => null);
    if (!m?.login) { violations.push(`${where} · 검사 못 함: /dev/talk-cards 에 금고 로그인 카드가 없어요`); continue; }
    const L = (name) => v("login", name);
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 카드 판(바탕 · 모서리 · 그림자 없음)은 lib/look/ours.json toss — 글 · 칸 · 단추 · 동작은 실측 그대로
    want(m.login.bg === hexRgb(tl("--tl-card")) && m.login.radius === tl("--tl-card-radius") && m.login.pad === L("--rc-card-pad") && !m.login.shadow, `로그인 카드 ${JSON.stringify(m.login)} ≠ ${tl("--tl-card")} r${tl("--tl-card-radius")} · 안쪽 14 · 그림자 없음`);
    want(m.login.title?.size === L("--rc-title-size"), `로그인 카드 제목 ${JSON.stringify(m.login.title)} ≠ 17`);
    want(m.login.inputs.length === 2 && m.login.inputs.every((el) => `${el.h}px` === L("--rc-input-h") && el.bg === hexRgb(L("--rc-input-bg")) && el.radius === CORNER && el.size === L("--rc-input-size")), `입력칸 ${JSON.stringify(m.login.inputs)} ≠ #F4F4F4 44 r${CORNER} 17`);
    want(m.login.go && `${m.login.go.h}px` === L("--rc-go-h") && m.login.go.disabled && m.login.go.bg === hexRgb(L("--rc-go-off-bg")) && m.login.go.radius === CORNER, `칸이 빌 때 [로그인] ${JSON.stringify(m.login.go)} ≠ #C0C0C0 44 r${CORNER} · 못 누름`);
    want(m.login.safe && `${m.login.safe.h}px` === L("--rc-safe-h") && m.login.safe.border === hexRgb(L("--rc-safe-border")) && m.login.safe.href === "/plan/my/privacy", `안내 상자 ${JSON.stringify(m.login.safe)} ≠ 50 · 테두리 #F0F0F0 · 개인정보 안내로`);
    want(m.old && `${m.old.h}px` === v("superseded", "--rc-old-h") && m.old.bg === hexRgb(v("superseded", "--rc-old-bg")) && m.old.events === "none" && m.old.title?.color === hexRgb(v("superseded", "--rc-old-color")) && m.old.title.size === v("superseded", "--rc-old-size"), `대체됨 ${JSON.stringify(m.old)} ≠ #F6F6F6 47 · 17 #7B7B7B · 누를 수 없음`);
    want(m.done && `${m.done.h}px` === v("answered", "--rc-done-h") && m.done.bg === hexRgb(v("answered", "--rc-done-bg")) && m.done.size === v("answered", "--rc-done-size") && m.done.color === hexRgb(v("answered", "--rc-done-color")) && `${m.done.gap}px` === v("answered", "--rc-done-after"), `답한 알약 ${JSON.stringify(m.done)} ≠ #F6F6F6 50 · 16 #626262 · 다음 말풍선과 12`);
    want(m.otp && m.otp.bg === hexRgb(tl("--tl-card")) && m.otp.radius === tl("--tl-card-radius") /* 같은 결정 */ && `${m.otp.go}px` === L("--rc-go-h") && m.otp.mode === "numeric", `인증 코드 카드 ${JSON.stringify(m.otp)} ≠ 로그인 카드 틀 · 숫자 칸`);
    const PY = (name) => v("payment", name), C = (name) => v("connections", name);
    want(m.pay && m.pay.bg === hexRgb(tl("--tl-card")) && m.pay.radius === tl("--tl-card-radius") && !m.pay.shadow /* 같은 결정 */ && m.pay.w <= parseFloat(PY("--rc-pay-w")) && `${m.pay.go}px` === PY("--rc-pay-go-h") && /^\/plan\/pay\?planId=/.test(m.pay.href ?? "")
      && m.pay.title?.size === PY("--rc-pay-title") && m.pay.line?.size === PY("--rc-pay-line") && m.pay.line.color === hexRgb(PY("--rc-pay-line-color")) && m.pay.shield === "/plan/my/privacy" && !m.pay.box, `결제 카드 ${JSON.stringify(m.pay)} ≠ 실측 12-20(흰 r22 그림자 · 폭 ≤321 · 제목 16 · 설명 15 #7F7F7F · 알약 48 → /plan/pay · 방패 → 안내 · 안내 상자 없음)`);
    want(m.link && m.link.bg === hexRgb(tl("--tl-card")) && m.link.radius === tl("--tl-card-radius") /* 같은 결정 */ && `${m.link.head}px` === C("--rc-con-head-h") && m.link.title?.size === C("--rc-con-title") && m.link.more?.size === C("--rc-con-more") && m.link.more.color === hexRgb(C("--rc-con-more-color")) && /^\/plan\/my\/apps(\?|$)/.test(m.link.href ?? ""), `연결 카드 묶음 ${JSON.stringify(m.link && { ...m.link, rows: undefined })} ≠ 실측 12-19(#F4F4F4 r22 · 머리 44 · 제목 14 · 더보기 15 #9F9F9F → 연결 화면)`);
    want(m.link && m.link.rows.length === 3 && m.link.rows.every((row, i) => `${row.h}px` === C("--rc-con-row-h") && row.bg === hexRgb(tl("--tl-card")) /* 같은 결정 */ && `${row.left}px` === C("--rc-con-inset") && (i === 0 || `${row.gap}px` === C("--rc-con-row-gap")) && row.name?.size === C("--rc-con-name") && row.name.color === hexRgb(C("--rc-con-name-color")) && row.go?.size === C("--rc-con-go") && row.go.color === editorialRgb("--ui-accent").replace(/\s+/g, "") /* 새 모양의 강조색 */), `연결 카드 줄 ${JSON.stringify(m.link?.rows)} ≠ 흰 50 · 좌우 4 · 사이 2 · 이름 17 #4C4C4C · 연결하기 17 짙은 초록`);
    const S = (name) => v("suggestions", name);
    want(m.sug && m.sug.bg === hexRgb(tl("--tl-card")) && m.sug.radius === tl("--tl-card-radius") /* 같은 결정 */ && m.sug.head?.size === S("--rc-sug-head-size"), `제안 묶음 ${JSON.stringify(m.sug && { bg: m.sug.bg, radius: m.sug.radius, head: m.sug.head })} ≠ #F4F4F4 r22 · 머리글 16`);
    want(m.sug && m.sug.rows.length === 4 && m.sug.rows.every((row, i) => row.h >= parseFloat(S("--rc-sug-row-h")) && row.bg === hexRgb(tl("--tl-inset")) /* 같은 결정 */ && row.radius === CORNER && `${row.left}px` === S("--rc-sug-inset") && (i === 0 || `${row.gap}px` === S("--rc-sug-row-gap"))), `제안 줄 ${JSON.stringify(m.sug?.rows)} ≠ 흰 40↑ r${CORNER} · 안쪽 8 · 사이 4`);
    want(m.sug && m.sug.rows.some((row) => row.h === parseFloat(S("--rc-sug-row-h"))) && m.sug.rows.some((row) => row.h > parseFloat(S("--rc-sug-row-h"))), "제안 줄: 한 줄 글 = 40 · 긴 글은 줄바꿈해 더 높아야 해요(자르지 않음)");
    want(m.cut && !m.cut.mark, "멈춘 일에 '중단됨' 표시가 있어요(실측 12-17 — 참고 앱은 표시 없음)");
    want(m.nophoto && !m.nophoto.img && m.nophoto.textLeft === 0, `사진 없는 비교 줄 ${JSON.stringify(m.nophoto)} ≠ 사진 자리 없이 글이 왼쪽 끝부터(앱 코드 23 C-9)`);
    want(m.scroll <= m.view, `가로 넘침(${m.scroll} > ${m.view})`);
    await check(page, "대화 카드 나머지", at);
    if (at !== width) continue;
    /* 누르기 — 칸을 채우면 [로그인]이 검정 → 누르면 정해진 손님 말 하나 · 칸이 빈다 / 접기 ↔ 펼침 / 기억나지 않나요 → 메뉴 두 줄 / 제안 줄 → 그 글이 손님 말 */
    const pressed = await page.evaluate(async () => {
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const host = document.querySelector("[data-rest-fixture=login-waiting]");
      const set = (el, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); };
      host.querySelector("[data-rest-forgot]").click(); await wait(150);
      const menu = [...host.querySelectorAll("[data-rest-forgot-menu] button")].map((el) => el.textContent.trim());
      host.querySelector("[data-rest-forgot]").click(); await wait(100);
      host.querySelector("[data-rest-fold-button]").click(); await wait(150);
      const fold = host.querySelector("[data-rest-fold]"), foldBox = fold?.getBoundingClientRect(), foldPill = fold ? getComputedStyle(fold).borderTopLeftRadius : null;
      fold?.click(); await wait(150);
      set(host.querySelector("[data-rest-input=id]"), "test@example.com"); set(host.querySelector("[data-rest-input=password]"), "x"); await wait(120);
      const go = host.querySelector("[data-rest-go]"), on = { disabled: go.disabled, bg: getComputedStyle(go).backgroundColor.replace(/\s+/g, "") };
      go.click(); await wait(200);
      const said = [...document.querySelectorAll("[data-rest-said]")].map((el) => el.textContent.trim());
      const cleared = [...host.querySelectorAll("[data-rest-input]")].every((el) => el.value === "");
      document.querySelector("[data-rest-fixture=suggestions-waiting] [data-rest-suggestion]")?.click(); await wait(200);
      const said2 = [...document.querySelectorAll("[data-rest-said]")].map((el) => el.textContent.trim());
      return { menu, fold: foldBox ? { h: Math.round(foldBox.height), pill: foldPill } : null, unfolded: Boolean(host.querySelector("[data-rest-card=login]")), on, said, cleared, said2 };
    }).catch((error) => ({ error: String(error) }));
    want(pressed?.menu?.length === 2, `'기억나지 않나요' 메뉴가 두 줄이 아니에요(${JSON.stringify(pressed?.menu)})`);
    want(pressed?.fold && `${pressed.fold.h}px` === L("--rc-fold-h") && pressed.fold.pill === CORNER && pressed.unfolded, `접기 → 흰 단추 52 r${CORNER} → 다시 펼침이 아니에요(${JSON.stringify(pressed?.fold)})`);
    want(pressed?.on && !pressed.on.disabled && pressed.on.bg === hexRgb(L("--rc-go-on-bg")), `두 칸을 채워도 [로그인]이 검정 · 누를 수 있음이 아니에요(${JSON.stringify(pressed?.on)})`);
    want(pressed?.said?.length === 1 && pressed.said[0] === "직접 로그인할게요. 로그인 화면을 넘겨 주세요." && pressed.cleared, `[로그인] → 정해진 손님 말 하나 · 칸 비움이 아니에요(${JSON.stringify(pressed)})`);
    want(pressed?.said2?.length === 2 && pressed.said2[1] === "이번 달 부가세 신고 준비하기", `제안 줄을 눌러도 그 글이 손님 말로 가지 않아요(${JSON.stringify(pressed?.said2)})`);
  }
  if (mobile) { await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(300); }
  /* 잠긴 앱 화면 — 앱 잠금을 켠 기기에서만 덮는다. 확인 화면은 ?lock=1 */
  await page.goto(`${base}/dev/talk-cards?lock=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-app-lock]", { timeout: 20000 }).catch(() => {});
  const lock = await page.evaluate(() => {
    const screen = document.querySelector("[data-app-lock]"), icon = document.querySelector("[data-app-lock-icon]"), title = document.querySelector("#app-lock-title"), go = document.querySelector("[data-app-unlock]");
    if (!screen || !icon || !title || !go) return null;
    const cs = (el) => getComputedStyle(el), rgb = (value) => value.replace(/\s+/g, ""), box = (el) => el.getBoundingClientRect();
    return { bg: rgb(cs(screen).backgroundColor), icon: Math.round(box(icon).width), gap: Math.round(box(title).top - box(icon).bottom), title: { size: cs(title).fontSize, weight: Number(cs(title).fontWeight) }, go: { h: Math.round(box(go).height), bg: rgb(cs(go).backgroundColor), pad: cs(go).paddingLeft, size: cs(go).fontSize }, covers: box(screen).width >= document.documentElement.clientWidth - 1 };
  }).catch(() => null);
  const where = `${width}px · 잠긴 앱 화면(㉒)`;
  if (!lock) violations.push(`${where} · 검사 못 함: ?lock=1 에 잠긴 화면이 없어요`);
  else {
    const K = (name) => v("lock", name);
    if (!(lock.bg === hexRgb(K("--rc-lock-bg")) && `${lock.icon}px` === K("--rc-lock-icon") && `${lock.gap}px` === K("--rc-lock-gap") && lock.title.size === K("--rc-lock-title") && lock.title.weight === 600 && `${lock.go.h}px` === K("--rc-lock-go-h") && lock.go.bg === hexRgb(K("--rc-lock-go-bg")) && lock.go.pad === K("--rc-lock-go-pad") && lock.go.size === K("--rc-lock-go-size") && lock.covers)) violations.push(`${where} · ${JSON.stringify(lock)} ≠ 앱 코드 23 C-1(흰 화면 · 아이콘 44 · 간격 24 · 제목 17 semibold · 검정 캡슐 44 안쪽 32 · 16)`);
    await check(page, "잠긴 앱 화면", width);
  }
}
