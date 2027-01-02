/*
 * 화면 규칙 intro-site(scripts/ui-rules.d) — 새 소개 화면(참고 앱 소개 사이트 실측판, components/intro-site). 폴더 규칙 scripts/ui-rules.d/intro-site.mjs 가 휴대폰 폭(375)에서 부르고, 함수 안에서 412 도 잰다.
 * 소스 쪽(CSS 값 = 실측 표, 스위치 · 링크)은 scripts/intro-site-measured.test.ts. 여기서는 실제로 계산된 값 · 상자 · 스크롤 움직임을 잰다.
 *   스위치  시험 쿠키가 없으면(기본) 첫 화면은 지금 그대로 — 새 소개 화면이 없다. 쿠키 syn_intro=1(합성 미리보기에서만 듣는다)이면 새 소개 화면
 *   첫 화면 제목 · 부제는 영상이 흰색이어도 대비 4.5 이상(글 뒤 어둠 판) · 떠 있는 상담 단추 없음
 *   첫 화면 판 좌우 12 · 높이 화면 − 16 · 아래 40 둥글게 · 글 묶음 위 30% · 제목 36 590 줄높이 46.8 두 줄 · 부제 18 한 줄 · 사이 9 · 화살표 29 판 아래 16 · 단추 · 입력칸 없음
 *   머리줄  고정 68 · 맨 위 투명 · 흰 구간 흰 .78 · 어두운 구간 검정 .62(알약은 흰색) · 내리면 −77 위로 숨고 조금 올리면 나옴 · ☰ → ✕ · 흰 판 메뉴 3줄(56 · 57 · 57) · Esc 로 닫힘
 *   앱 받기 머리줄 · 가게 · 바닥 단추는 모두 앱 받기(웹 대화로 가는 링크 없음). 휴대폰 표시면 가게 링크(새 창), PC 표시면 단추 → QR 카드 358 · r35 · QR 223(안의 그림이 실제로 뜸) · Esc 로 닫힘
 *   소개    위 96 · 머리말 16 → 12 → 제목 28 → 24 → 단추 48(#f7f7f7 r14) → 20 + 15 → 흰 휴대폰 판 212 × 460 r27.4(실측 표 mv) → 15 + 8 → 알약(높이 42.4 · r90 · 16 590)
 *   결과물  글이 구간 위 96 · 카드 357.4 × 450.7 가운데 · 뒤판 층 진하기가 구간 윗변 47.5% 에서 반 · 25% 에서 다
 *   요금    그림 56 · (알약 링크 줄 없음 — 법적 링크는 바닥글에만) · 타일 폭 화면 − 48 · 높이 329.5 · #1d1d1f r28 · 질문은 처음에 다 접힘 → 누르면 펴짐
 *   바닥    흰 판 아래 32 둥글게 + 그림자 4겹 · 맨 끝까지 내리면 흰 판 아래로 바닥 제목 · 알약(44)이 드러난다
 *   글자    보이는 글자(::before/::after 글자 · 첫 화면 영상 판 안 포함)는 모두 바탕과 대비 4.5 이상 — 계산된 글자색 × 그 점에 겹친 바탕(LEGIBLE),
 *           맨 위부터 맨 끝까지 내리며 · 질문 모두 펼치고 · 메뉴 · 언어 칩 · QR 카드 연 채로(375 · 412 · 1440 · 1440 움직임 줄이기). 끝까지 덮여 재지 못한 글자도 위반
 *   빈 띠  소개 · 결과물 · 요금 · 마지막 시작 구간의 마지막 내용 아래 빈 높이 ≤ 휴대폰 116 · 넓은 176(참고 사이트 구조가 만드는 가장 큰 빈 띠, 같은 네 폭)
 *   겹침   같은 층의 보이는 글자 줄 상자끼리 겹치지 않는다(질문 펼친 채로도)
 *   바닥글  <footer>(contentinfo)는 하나 · 이용약관 · 개인정보처리방침 · 취소·환불 기준 링크는 한 화면에 한 번씩(같은 네 폭)
 *   큰 글자 글자 크기 200%(실측 표 휴대폰 화면 폭 · 높이) — 글자가 상자 밖으로 · 부모 밖으로 · 형제끼리 겹침 · 법정 바닥글 덮기 없음(BIG_TEXT)
 *   375 · 412 넘침 없음(check)
 */
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/* 휴대폰 판(375) — 실측 표(11 문서 4장 58행)에서 읽는다 */
const PHONE_M = { width: mv("intro/intro.phone.width.m"), height: mv("intro/intro.phone.height.m"), radius: mv("intro/intro.phone.radius.m") };
/* 첫 화면은 참고 앱을 떠난 우리 것(2027-01-02 사장님 "첫 화면에 넣어" — 밀어 여는 블랙홀) — 값은 lib/look/ours.json heroSwipe 에서 읽는다 */
const SWIPE = JSON.parse(readFileSync(new URL("../lib/look/ours.json", import.meta.url), "utf8")).heroSwipe.vars;
const M = { ...JSON.parse(readFileSync(new URL("../lib/landing/intro-site-measured.json", import.meta.url), "utf8")), phoneM: PHONE_M, swipe: SWIPE };
/* 밀어 여는 첫 화면은 처음 온 사람에게만 닫힌 모습 — 어느 모습을 볼지 정하고 연다(lib/landing/hero-swipe.ts SWIPED_KEY) */
const SWIPED_KEY = "oneul-hero-swiped";
const openIntro = async (page, BASE, seen) => {
  await page.evaluate((key, on) => { try { if (on) localStorage.setItem(key, "1"); else localStorage.removeItem(key); } catch { /* 저장이 막힌 창 */ } }, SWIPED_KEY, seen).catch(() => {});
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
};

/* 맨 위(스크롤 0)에서 재는 값 — 화면 안에서 돈다 */
const MEASURE = (m) => {
  const out = [], W = innerWidth, H = innerHeight, near = (a, b, d = 1) => Math.abs(a - b) <= d;
  const q = (sel) => document.querySelector(sel), cs = (el) => getComputedStyle(el), box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right, width: r.width, height: r.height }; };
  const need = (sel, name) => { const el = q(sel); if (!el) out.push(`${name} 없음(${sel})`); return el; };
  const bar = need("[data-intro-topbar]", "머리줄");
  if (bar) {
    const s = cs(bar), b = box(bar);
    if (s.position !== "fixed" || !near(b.height, m.topbar.height.m)) out.push(`머리줄 ${s.position} · 높이 ${b.height} ≠ fixed · ${m.topbar.height.m}`);
    if (s.backgroundColor !== "rgba(255, 255, 255, 0)") out.push(`맨 위 머리줄 바탕 ${s.backgroundColor} ≠ 투명`);
    if (!/blur\(14\.6px\)/.test(s.backdropFilter || s.webkitBackdropFilter || "")) out.push(`머리줄 흐림 ${s.backdropFilter} ≠ blur(14.6px)`);
    const pill = bar.querySelector("[data-get-app=top]");
    if (!pill) out.push("머리줄 알약 없음");
    else { const p = cs(pill), pb = pill.getBoundingClientRect(); if (!near(pb.height, m.topbar.pill.m.height) || p.fontSize !== m.topbar.pill.m.fontSize + "px" || p.fontWeight !== String(m.topbar.pill.fontWeight)) out.push(`머리줄 알약 ${pb.height} · ${p.fontSize} · ${p.fontWeight} ≠ ${m.topbar.pill.m.height} · ${m.topbar.pill.m.fontSize}px · ${m.topbar.pill.fontWeight}`); }
    const logo = bar.querySelector("img"); if (logo && !near(logo.getBoundingClientRect().height, m.topbar.logoHeight.m)) out.push(`로고 높이 ${logo.getBoundingClientRect().height} ≠ ${m.topbar.logoHeight.m}`);
  }
  const hero = need("[data-intro-tone=clear]", "첫 화면");
  const frame = hero?.firstElementChild;
  if (frame) {
    const f = box(frame);
    const low = H <= 720, tall = Math.max(H, 560);
    if (!near(f.left, 0) || !near(f.width, W) || f.height < tall || f.height > tall + 96) out.push(`첫 화면 판 x${f.left} · ${f.width} × ${f.height} ≠ 화면 가득(x0 · ${W} × ${tall}~${tall + 96})`);
    if (frame.dataset.swipe !== "closed") out.push(`처음 온 사람인데 첫 화면이 닫힌 모습이 아니에요(${frame.dataset.swipe})`);
    const h1 = frame.querySelector("h1"), sub = h1?.nextElementSibling, text = h1?.parentElement;
    if (h1 && cs(h1).color !== "rgb(255, 255, 255)") out.push(`첫 화면 제목 글자 ${cs(h1).color} ≠ 흰색(어두운 우주 위)`);
    if (h1) { const s = cs(h1), want = m.swipe[low ? "--hs-title-low" : "--hs-title"], lines = Math.round(box(h1).height / parseFloat(s.lineHeight)); if (s.fontSize !== want || lines !== 2) out.push(`제목 ${s.fontSize} · ${lines}줄 ≠ ${want} · 2줄`); }
    if (h1 && sub) { const s = cs(sub), gap = box(sub).top - box(h1).bottom, lines = Math.round(box(sub).height / parseFloat(s.lineHeight)); if (s.fontSize !== m.swipe["--hs-sub-size"] || gap < 8 || gap > 16 || lines !== 1) out.push(`부제 ${s.fontSize} · 제목 아래 ${Math.round(gap)} · ${lines}줄 ≠ ${m.swipe["--hs-sub-size"]} · 8~16 · 1줄`); }
    const hint = frame.querySelector("[data-hero=hint]"), start = frame.querySelector("[data-hero=start]");
    if (!hint || cs(hint).visibility !== "visible") out.push("밀어 올리라는 글이 없음");
    else { const c = box(hint); if (c.height < 44 || c.width < 44 || c.bottom > H) out.push(`'위로 쓸어올리세요' 누르는 자리 ${Math.round(c.width)} × ${Math.round(c.height)} · 아래 ${Math.round(c.bottom)} (44 이상 · 화면 ${H} 안)`); }
    if (!start || cs(start).visibility !== "hidden") out.push("밀기 전인데 첫 화면 시작 단추가 보여요(채운 단추는 머리줄 알약 하나)");
    if (frame.querySelector("input, textarea, form")) out.push("첫 화면에 입력칸이 있어요");
    /*
     * 제목 · 부제 대비 — 뒤가 가장 밝을 때(흰색)를 기준으로 4.5 이상. 글 묶음 뒤 어둠 판(::before)의 진하기 a 로 보면
     * 바탕은 흰색 × (1 − a) 회색이 된다(가림막 그라데이션은 더 어둡게만 하므로 빼고 본다). 번짐(blur)이 글자까지 오지 않게 판이 글 묶음보다 번짐 × 2 이상 넓어야 한다.
     */
    if (text) {
      const before = getComputedStyle(text, "::before"), rgba = (before.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const a = before.content === "none" ? 0 : rgba.length === 4 ? rgba[3] : rgba.length === 3 ? 1 : 0;
      const blur = Number((before.filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const bg = 255 * (1 - a) + (rgba[0] || 0) * a, bgL = lum(bg, bg, bg);
      for (const el of [h1, sub].filter(Boolean)) {
        const c = (getComputedStyle(el).color.match(/[\d.]+/g) || []).map(Number), fg = lum(c[0], c[1], c[2]);
        const ratio = (Math.max(fg, bgL) + 0.05) / (Math.min(fg, bgL) + 0.05);
        if (ratio < 4.5) out.push(`첫 화면 ${el === h1 ? "제목" : "부제"} 대비 ${ratio.toFixed(2)}:1 < 4.5(영상이 흰색일 때 · 글 뒤 어둠 판 진하기 ${a})`);
      }
      const reach = Math.min(...["top", "right", "bottom", "left"].map(side => -parseFloat(before[side]) || 0));
      if (a > 0 && reach < blur * 2) out.push(`글 뒤 어둠 판이 번짐(${blur}px) × 2 만큼 넓지 않아 글자 가장자리가 옅어요(${reach}px)`);
    }
  }
  const intro = need("#intro", "소개");
  if (intro) {
    const eyebrow = intro.querySelector("p"), title = intro.querySelector("h2"), row = title?.nextElementSibling, phone = intro.querySelector("[data-intro-phone]"), viewport = phone?.parentElement?.nextElementSibling;
    if (eyebrow && !near(box(eyebrow).top - box(intro).top, 96)) out.push(`소개 위 여백 ${Math.round(box(eyebrow).top - box(intro).top)} ≠ 96`);
    if (eyebrow && cs(eyebrow).fontSize !== "16px") out.push(`소개 머리말 ${cs(eyebrow).fontSize} ≠ 16px`);
    if (title && (cs(title).fontSize !== "28px" || cs(title).lineHeight !== "39.2px" || !near(box(title).top - box(eyebrow).bottom, 12))) out.push(`소개 제목 ${cs(title).fontSize} · ${cs(title).lineHeight} · 머리말 아래 ${Math.round(box(title).top - box(eyebrow).bottom)} ≠ 28px · 39.2px · 12`);
    if (row) {
      if (!near(box(row).top - box(title).bottom, 24)) out.push(`단추 줄이 제목 아래 ${Math.round(box(row).top - box(title).bottom)} ≠ 24`);
      const buttons = [...row.querySelectorAll("[data-get-app=store]")];
      if (!buttons.length || buttons.some(b => !/App Store|Google Play/.test(b.innerText))) out.push(`가게 단추 ${buttons.map(b => b.innerText.trim()).join(" · ")} ≠ App Store(· Google Play)`);
      if (row.querySelector("a[href^='/plan']")) out.push("소개 구간에 웹 대화로 가는 단추가 있어요(앱 내려받기 전용)");
      for (const a of buttons) { const s = cs(a), b = box(a); if (!near(b.height, 48) || s.borderTopLeftRadius !== "14px" || s.backgroundColor !== "rgb(247, 247, 247)" || s.fontSize !== "16px" || s.fontWeight !== "590") out.push(`단추 '${a.innerText.trim()}' ${b.height} · r${s.borderTopLeftRadius} · ${s.backgroundColor} · ${s.fontSize} ${s.fontWeight} ≠ 48 · 14px · #f7f7f7 · 16px 590`); if (b.right > W + 0.5 || b.left < -0.5) out.push(`단추 '${a.innerText.trim()}' 가 화면 밖`); }
    }
    if (!phone) out.push("흰 휴대폰 판 없음");
    else {
      const p = box(phone), s = cs(phone);
      if (p.width !== m.phoneM.width || p.height !== m.phoneM.height || s.borderTopLeftRadius !== m.phoneM.radius + "px" || s.borderTopWidth !== "2px" || s.backgroundColor !== "rgb(255, 255, 255)") out.push(`휴대폰 판 ${p.width} × ${p.height} · r${s.borderTopLeftRadius} · 테두리 ${s.borderTopWidth} · ${s.backgroundColor} ≠ ${m.phoneM.width} × ${m.phoneM.height} · ${m.phoneM.radius}px · 2px · 흰색`);
      if (row && !near(p.top - box(row).bottom, 35)) out.push(`휴대폰 판이 단추 아래 ${Math.round(p.top - box(row).bottom)} ≠ 20 + 15`);
      if (!near(p.left + p.width / 2, W / 2)) out.push("휴대폰 판이 가운데가 아니에요");
      if (phone.querySelectorAll(":scope > [data-on]").length !== 1) out.push(`휴대폰 안 보이는 장면이 ${phone.querySelectorAll(":scope > [data-on]").length}개(하나여야 — 잘림 · 넘침은 scripts/ui-rules.d/intro-phone-fit.mjs)`);
    }
    if (viewport) {
      if (phone && !near(box(viewport).top - box(phone).bottom, 23)) out.push(`알약 띠가 휴대폰 아래 ${Math.round(box(viewport).top - box(phone).bottom)} ≠ 15 + 8`);
      const track = viewport.firstElementChild, pill = track?.querySelector("button[aria-pressed]");
      if (track && cs(track).columnGap !== "10px") out.push(`알약 사이 ${cs(track).columnGap} ≠ 10px`);
      if (track && (cs(track).filter.match(/drop-shadow/g) || []).length !== 4) out.push(`알약 띠 그림자 ${cs(track).filter} ≠ 4겹`);
      if (pill) { const s = cs(pill), b = box(pill); if (!near(b.height, 42.4) || s.fontSize !== "16px" || s.fontWeight !== "590" || parseFloat(s.borderTopLeftRadius) < 21 || s.backgroundColor !== "rgb(255, 255, 255)") out.push(`알약 ${b.height} · ${s.fontSize} ${s.fontWeight} · r${s.borderTopLeftRadius} · ${s.backgroundColor} ≠ 42.4 · 16px 590 · 90 · 흰색`); }
    } else out.push("알약 띠 없음");
  }
  const research = need("#results", "결과물");
  if (research) {
    const eyebrow = research.querySelector("p"), card = research.querySelector("[aria-hidden] > div");
    if (eyebrow && !near(box(eyebrow).top - box(research).top, 96)) out.push(`결과물 글이 구간 위 ${Math.round(box(eyebrow).top - box(research).top)} ≠ 96`);
    if (eyebrow && cs(eyebrow).fontSize !== "18px") out.push(`결과물 머리말 ${cs(eyebrow).fontSize} ≠ 18px`);
    if (card) { const c = box(card); if (!near(c.width, 357.4) || !near(c.height, 450.7) || !near(c.left, (W - 357.4) / 2)) out.push(`결과물 카드 x${c.left} · ${c.width} × ${c.height} ≠ 가운데 · 357.4 × 450.7`); }
    else out.push("결과물 카드 없음");
  }
  const price = need("#price", "요금");
  if (price) {
    const icon = price.querySelector("span"), tiles = [...price.querySelectorAll("a[href] > span:first-child img")].map(img => img.closest("a"));
    if (icon && !near(box(icon).width, 56)) out.push(`요금 그림 칸 ${box(icon).width} ≠ 56`);
    // 참고 앱의 알약 링크 셋 자리 — 우리 것은 법적 링크라 바닥글과 겹쳐 뺐다(2026-12-05 사장님). 법적 링크 한 번 규칙은 아래 structureCheck
    if (price.querySelector("a[href='/terms'], a[href='/privacy'], a[href='/refund']")) out.push("요금 구간에 법적 링크가 있어요(바닥글에만)");
    if (tiles.length !== 3) out.push(`타일 ${tiles.length}개 ≠ 3`);
    for (const t of tiles) { const s = cs(t), b = box(t); if (!near(b.width, W - 48) || !near(b.height, 329.5) || s.backgroundColor !== "rgb(29, 29, 31)" || s.borderTopLeftRadius !== "28px") out.push(`타일 ${b.width} × ${b.height} · ${s.backgroundColor} · r${s.borderTopLeftRadius} ≠ ${W - 48} × 329.5 · #1d1d1f · 28px`); }
    const questions = [...price.querySelectorAll("button[aria-expanded]")];
    if (questions.length < 4) out.push(`자주 묻는 질문 ${questions.length}개(4개 이상)`);
    for (const b of questions) { if (b.getAttribute("aria-expanded") !== "false") out.push("질문이 처음부터 펼쳐져 있어요(실측: 다 접힘)"); const panel = document.getElementById(b.getAttribute("aria-controls")); if (panel && panel.getBoundingClientRect().height > 0.5) out.push(`접힌 답 칸 높이 ${panel.getBoundingClientRect().height} ≠ 0`); }
    if (questions[0] && (cs(questions[0]).fontSize !== "17px" || cs(questions[0]).paddingTop !== "20px")) out.push(`질문 ${cs(questions[0]).fontSize} · 위아래 ${cs(questions[0]).paddingTop} ≠ 17px · 20px`);
  }
  const white = hero?.parentElement;
  if (white) { const s = cs(white); if (s.borderBottomLeftRadius !== m.white.round.m + "px" || !/418px 167px/.test(s.boxShadow) || (s.boxShadow.match(/rgba/g) || []).length !== 4) out.push(`흰 판 아래 ${s.borderBottomLeftRadius} · 그림자 ${s.boxShadow.slice(0, 60)}… ≠ ${m.white.round.m}px · 4겹`); }
  // 참고 앱 소개 화면에는 떠 있는 상담 단추가 없다 — 이 화면에서는 숨긴다(앱 · 다른 화면은 그대로)
  const support = q(".support-chat-toggle, .support-chat-widget");
  if (support && support.getBoundingClientRect().width > 0 && cs(support).visibility !== "hidden") out.push("떠 있는 상담 단추가 보여요(참고 앱 소개 화면에는 없음)");
  const bottom = q("#intro-bottom-title");
  if (bottom && cs(bottom).fontSize !== "28px") out.push(`바닥 제목 ${cs(bottom).fontSize} ≠ 28px`);
  const bottomPill = q("[data-get-app=bottom]");
  if (bottomPill && !near(bottomPill.getBoundingClientRect().height, 44)) out.push(`바닥 알약 높이 ${bottomPill.getBoundingClientRect().height} ≠ 44`);
  return out;
};

/*
 * 글자 대비(2026-12-05 사장님: "홈페이지에 글씨 검정색이라 안보여") — 지금 화면에 보이는 글자마다 계산된 글자색과 그 아래에 겹친 바탕을 4.5:1 이상으로.
 *   글자 = 글자 마디 전부 + ::before · ::after 의 content 글자(요소 상자 가운데에서 잰다).
 *   바탕 = 그 점의 요소 더미(elementsFromPoint)를 아래부터 겹친 색: 바탕색 × 투명도(조상까지 곱함) · 세로 그라데이션은 그 높이의 색 · 다른 그라데이션은 색 마디 하나하나 ·
 *          그림 · 영상 · 캔버스는 '모르는 점'이라 흰색과 검정 둘 다로 보고 더 나쁜 쪽 · 요소를 다 덮는 ::before/::after 판(absolute, 네 변 ≤ 0 — 첫 화면 글 뒤 어둠 판)의 바탕도 겹친다.
 *   첫 화면 영상 판 안 제목 · 부제 · 출처도 똑같이 잰다(영상은 흰색 · 검정 중 나쁜 쪽).
 *   글자 위를 덮은 다른 판(바탕이 있는 것)이 있으면 그 자리에서는 '덮임'으로 미루고, 덮이지 않은 자리에서 잰다 — 한 번도 재지 못한 글자는 위반(덮인 채 남은 글자).
 *   투명도 0(쉬는 장면 등) · 숨김 · 접혀 잘린 글자 · 화면 가로 밖 글자는 보이지 않는 글자라 세지 않는다.
 *   pointer-events: none 인 뒤판 층도 더미에 들어오게 잴 때만 잠깐 모두 auto 로 둔다.
 */
export const LEGIBLE = () => {
  const fails = [], measured = [], pending = [], W = innerWidth, H = innerHeight;
  const force = document.createElement("style");
  force.textContent = "*, *::before, *::after { pointer-events: auto !important; }";
  document.head.appendChild(force);
  const rgba = (c) => { const m = (String(c).match(/[\d.]+/g) || []).map(Number); return m.length >= 3 ? [m[0], m[1], m[2], m.length > 3 ? m[3] : 1] : null; };
  const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, a, base) => [0, 1, 2].map(i => top[i] * a + base[i] * (1 - a));
  const split = (s) => { const parts = []; let depth = 0, cur = ""; for (const ch of s) { if (ch === "(") depth += 1; if (ch === ")") depth -= 1; if (ch === "," && !depth) { parts.push(cur.trim()); cur = ""; } else cur += ch; } if (cur.trim()) parts.push(cur.trim()); return parts; };
  /* 세로(위 → 아래) linear-gradient 의 y 높이 색. 못 읽는 그림이면 "unknown" */
  const gradientAt = (img, rect, y) => {
    if (!/^linear-gradient\(/.test(img) || img.includes("url(") || split(img).length > 1) return "unknown";
    const inner = img.slice("linear-gradient(".length, -1);
    let parts = split(inner);
    if (!/^(rgb|#|transparent)/.test(parts[0])) { if (!/^(to bottom|180deg)$/.test(parts[0])) return "unknown"; parts = parts.slice(1); }
    const stops = parts.map(p => { const color = rgba(p.replace(/\s+[-\d.]+(px|%)\s*$/, "")) || (p.startsWith("transparent") ? [0, 0, 0, 0] : null); const pos = p.match(/\s([-\d.]+)(px|%)\s*$/); return { color, pos: pos ? (pos[2] === "%" ? rect.height * Number(pos[1]) / 100 : Number(pos[1])) : null }; });
    if (stops.some(s => !s.color)) return "unknown";
    stops.forEach((s, i) => { if (s.pos === null) s.pos = i === 0 ? 0 : i === stops.length - 1 ? rect.height : null; });
    for (let i = 1; i < stops.length - 1; i += 1) if (stops[i].pos === null) stops[i].pos = (stops[i - 1].pos + (stops.slice(i).find(s => s.pos !== null)?.pos ?? rect.height)) / 2;
    const at = y - rect.top;
    if (at <= stops[0].pos) return stops[0].color;
    for (let i = 1; i < stops.length; i += 1) if (at <= stops[i].pos) { const a = stops[i - 1], b = stops[i], t = b.pos === a.pos ? 1 : (at - a.pos) / (b.pos - a.pos); return [0, 1, 2, 3].map(k => a.color[k] + (b.color[k] - a.color[k]) * t); }
    return stops[stops.length - 1].color;
  };
  const unknown = (bases, op) => bases.flatMap(b => [over([255, 255, 255], op, b), over([0, 0, 0], op, b)]);
  const paintImage = (bases, img, rect, y, op) => {
    if (img === "none") return bases;
    const g = gradientAt(img, rect, y);
    if (g !== "unknown") return bases.map(b => over(g, g[3] * op, b));
    if (/url\(/.test(img)) return unknown(bases, op);
    const stops = (img.match(/rgba?\([^)]*\)/g) || []).map(rgba).filter(Boolean); // 다른 그라데이션: 색 마디 하나하나를 후보로
    return stops.length ? bases.flatMap(b => stops.map(c => over(c, c[3] * op, b))) : bases;
  };
  /* 요소를 다 덮는 가상 요소 판(absolute · 네 변 ≤ 0) — 첫 화면 글 뒤 어둠 판 같은 것 */
  const coverPseudo = (e) => ["::before", "::after"].map(p => getComputedStyle(e, p)).filter(ps => ps.content !== "none" && ps.position === "absolute" && ["top", "right", "bottom", "left"].every(k => /^-?[\d.]+px$/.test(ps[k]) && parseFloat(ps[k]) <= 0));
  const paintsOver = (e) => { const s = getComputedStyle(e), bg = rgba(s.backgroundColor); return /^(IMG|VIDEO|CANVAS)$/.test(e.tagName) || (bg && bg[3] > 0.05) || (s.backgroundImage !== "none"); };
  /* 화면 읽기 프로그램용 숨은 글자(1px 상자 · clip) — 보이는 글자가 아니다 */
  const tiny = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if ((r.width <= 1 || r.height <= 1) && (cs.overflow !== "visible" || cs.clip !== "auto")) return true; } return false; };
  const items = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.replace(/\s+/g, " ").trim(), el = node.parentElement;
    if (!text || !el || /^(SCRIPT|STYLE|NOSCRIPT|TITLE|TEMPLATE)$/.test(el.tagName)) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const rect = [...range.getClientRects()].find(r => r.width > 1 && r.height > 1);
    if (rect && !tiny(el)) items.push({ el, text, rect, style: getComputedStyle(el), pseudo: false, key: `${el.tagName.toLowerCase()}:${text.slice(0, 40)}` });
  }
  for (const el of document.body.querySelectorAll("*")) for (const p of ["::before", "::after"]) {
    const ps = getComputedStyle(el, p), m = ps.content.match(/^["'](.*)["']$/);
    const text = m ? m[1].replace(/\s+/g, " ").trim() : "";
    if (text) { const rect = el.getBoundingClientRect(); if (rect.width > 1 && rect.height > 1) items.push({ el, text, rect, style: ps, pseudo: true, key: `${el.tagName.toLowerCase()}${p}:${text.slice(0, 40)}` }); }
  }
  try {
    for (const { el, text, rect, style: s, pseudo, key } of items) {
      const es = getComputedStyle(el);
      if (s.visibility !== "visible" || es.display === "none" || opacityOf(el) < 0.05) continue;
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const stack = document.elementsFromPoint(x, y), at = stack.indexOf(el);
      if (at < 0) continue; // 잘려서(접힌 답 · overflow) 이 점에 없는 글자
      if (stack.slice(0, at).some(e => !el.contains(e) && paintsOver(e) && opacityOf(e) > 0.05)) { pending.push(key); continue; } // 다른 판에 덮인 글자 — 다른 자리에서
      measured.push(key);
      let bases = [[255, 255, 255]];
      for (let i = stack.length - 1; i >= at; i -= 1) {
        const e = stack[i], cs = getComputedStyle(e), op = opacityOf(e);
        if (op <= 0) continue;
        if (/^(IMG|VIDEO|CANVAS)$/.test(e.tagName)) { bases = unknown(bases, op); continue; }
        const bg = rgba(cs.backgroundColor);
        if (bg && bg[3] > 0) bases = bases.map(b => over(bg, bg[3] * op, b));
        bases = paintImage(bases, cs.backgroundImage, e.getBoundingClientRect(), y, op);
        for (const ps of coverPseudo(e)) { const pb = rgba(ps.backgroundColor), pop = op * Number(ps.opacity); if (pb && pb[3] > 0) bases = bases.map(b => over(pb, pb[3] * pop, b)); bases = paintImage(bases, ps.backgroundImage, e.getBoundingClientRect(), y, pop); }
      }
      const fg = rgba(s.color); if (!fg) continue;
      const alpha = fg[3] * opacityOf(el) * (pseudo ? Number(s.opacity) : 1);
      let worst = Infinity, worstBg = bases[0];
      for (const b of bases) { const r = ratio(over(fg, alpha, b), b); if (r < worst) { worst = r; worstBg = b; } }
      if (worst < 4.5) fails.push({ key, text: text.slice(0, 28), ratio: Math.round(worst * 100) / 100, fg: s.color, opacity: Math.round(opacityOf(el) * 100) / 100, bg: worstBg.map(Math.round).join(", "), tag: el.tagName.toLowerCase() });
    }
  } finally { force.remove(); }
  return { fails, measured, pending };
};

/* 대비 모음 — 한 폭에서 여러 번 잰 것을 모아, 가장 나쁜 값 · 끝내 덮여 재지 못한 글자를 한 번에 보고한다 */
const newTally = () => ({ worst: new Map(), measured: new Set(), pending: new Map() });
async function legibleSnap({ page, tally, where }) {
  const r = await page.evaluate(LEGIBLE).catch(error => ({ fails: [{ key: "재기 실패", text: `재기 실패: ${String(error).slice(0, 80)}`, ratio: 0, fg: "", opacity: 1, bg: "", tag: "" }], measured: [], pending: [] }));
  for (const f of r.fails) if (!tally.worst.has(f.key) || tally.worst.get(f.key).ratio > f.ratio) tally.worst.set(f.key, { ...f, where });
  for (const k of r.measured) tally.measured.add(k);
  for (const k of r.pending) if (!tally.pending.has(k)) tally.pending.set(k, where);
}
function legibleReport({ tally, label, violations }) {
  for (const f of tally.worst.values()) violations.push(`${label} · 글자 대비 ${f.ratio}:1 < 4.5 — '${f.text}'(${f.tag} · 글자 ${f.fg}${f.opacity < 1 ? ` × 투명도 ${f.opacity}` : ""} · 바탕 rgb(${f.bg}) · ${f.where})`);
  for (const [k, where] of tally.pending) if (!tally.measured.has(k)) violations.push(`${label} · 글자 '${k}' 가 끝까지 다른 판에 덮여 한 번도 재지 못했어요(${where})`);
}
/** 화면 맨 위부터 맨 끝까지 화면 높이의 60% 씩 내리며 잰다 — 맨 위(불러온 직후)와 맨 끝(바닥글)을 반드시 포함 */
async function legibleScroll({ page, tally, sleep, what }) {
  const { total, vh } = await page.evaluate(`({ total: document.documentElement.scrollHeight, vh: innerHeight })`);
  const stops = [];
  for (let y = 0; y < total - vh; y += Math.round(vh * 0.6)) stops.push(y);
  stops.push(Math.max(0, total - vh));
  for (const y of stops) {
    await page.evaluate(`window.scrollTo({ top: ${y}, behavior: "instant" })`); await sleep(y ? 450 : 200);
    await legibleSnap({ page, tally, where: `${what} · 스크롤 ${y}` });
  }
  await page.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`); await sleep(300);
}
/**
 * 한 폭의 글자 대비 전부 — 스크롤 한 바퀴 → 자주 묻는 질문 모두 펼치고 한 바퀴(다시 접음) → 메뉴 · 언어 칩 · QR 카드(PC 표시일 때 머리줄 · 가게 단추)를 연 채로.
 */
export async function legibilitySweep({ page, label, violations, sleep }) {
  const tally = newTally();
  await legibleScroll({ page, tally, sleep, what: "기본" });
  const opened = await page.evaluate(`(() => { const qs = [...document.querySelectorAll("#price button[aria-expanded=false]")]; qs.forEach(b => b.click()); return qs.length; })()`);
  await sleep(600);
  await legibleScroll({ page, tally, sleep, what: `질문 ${opened}개 펼침` });
  await page.evaluate(`document.querySelectorAll("#price button[aria-expanded=true]").forEach(b => b.click())`); await sleep(500);
  const openThen = async (selector, what, scroll = false) => {
    const ok = await page.evaluate(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b || b.tagName !== "BUTTON" || !b.getClientRects().length || getComputedStyle(b).display === "none") return false; ${scroll ? `b.scrollIntoView({ block: "center" });` : ""} b.click(); return true; })()`);
    if (!ok) return;
    await sleep(500);
    await legibleSnap({ page, tally, where: what });
    await page.keyboard.press("Escape"); await sleep(350);
    await page.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`); await sleep(250);
  };
  await openThen("[aria-controls=intro-menu]", "메뉴 열림");
  await openThen("[aria-controls=intro-lang]", "언어 칩 열림");
  await openThen("[data-get-app=top]", "머리줄 QR 카드 열림");
  await openThen("[data-get-app=store]", "가게 단추 QR 카드 열림", true);
  legibleReport({ tally, label, violations });
}

/*
 * 글자 겹침 — 보이는 글자 줄 상자끼리 겹치지 않는다(2026-12-05 독립 점검: 375 · 412 결과물 '예시 사업계획서 보기 ›' 와 출처 줄이 16px 겹침).
 *   같은 층끼리만 견준다(머리줄 · 흰 판 · 뒤 마지막 시작 구간 · 바닥글 — 층이 다르면 겹쳐 그리는 것이 원래 짜임). 투명도 0 · 숨김 · overflow 로 잘린 부분은 뺀다.
 */
const OVERLAPS = () => {
  const out = [];
  const hero = document.querySelector("[data-intro-tone=clear]");
  const layers = [["머리줄", document.querySelector("[data-intro-topbar]")], ["마지막 시작", document.getElementById("intro-bottom-title")?.parentElement], ["흰 판", hero?.parentElement], ["바닥글", document.querySelector("footer")]];
  const layerOf = (el) => layers.find(([, root]) => root?.contains(el))?.[0];
  const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  const clipOf = (el) => { let r = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity }; for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflowX !== "visible" || s.overflowY !== "visible") { const b = e.getBoundingClientRect(); r = { l: Math.max(r.l, b.left), t: Math.max(r.t, b.top), r: Math.min(r.r, b.right), b: Math.min(r.b, b.bottom) }; } } return r; };
  const tiny = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); if ((r.width <= 1 || r.height <= 1) && (cs.overflow !== "visible" || cs.clip !== "auto")) return true; } return false; };
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.replace(/\s+/g, " ").trim(), el = node.parentElement;
    if (!text || !el) continue;
    const layer = layerOf(el);
    if (!layer || getComputedStyle(el).visibility !== "visible" || opacityOf(el) < 0.05 || tiny(el)) continue;
    const c = clipOf(el), range = document.createRange(); range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      const box = { l: Math.max(r.left, c.l), t: Math.max(r.top, c.t), r: Math.min(r.right, c.r), b: Math.min(r.bottom, c.b) };
      if (box.r - box.l > 1 && box.b - box.t > 1) boxes.push({ node, layer, text: text.slice(0, 24), ...box });
    }
  }
  const seen = new Set();
  for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
    const a = boxes[i], b = boxes[j];
    if (a.node === b.node || a.layer !== b.layer) continue;
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (w > 2 && h > 2) { const k = `${a.text}|${b.text}`; if (!seen.has(k)) { seen.add(k); out.push(`'${a.text}' 와 '${b.text}' 가 ${Math.round(w)} × ${Math.round(h)}px 겹침(${a.layer})`); } }
  }
  return out;
};
async function overlapCheck({ page, label, violations, sleep }) {
  await page.evaluate(`window.scrollTo({ top: 0, behavior: "instant" })`); await sleep(250);
  for (const item of await page.evaluate(OVERLAPS)) violations.push(`${label} · 글자 겹침: ${item}`);
  const opened = await page.evaluate(`(() => { const qs = [...document.querySelectorAll("#price button[aria-expanded=false]")]; qs.forEach(b => b.click()); return qs.length; })()`);
  if (opened) { await sleep(600); for (const item of await page.evaluate(OVERLAPS)) violations.push(`${label} · 글자 겹침(질문 펼침): ${item}`); await page.evaluate(`document.querySelectorAll("#price button[aria-expanded=true]").forEach(b => b.click())`); await sleep(500); }
}

/*
 * 빈 띠 — 구간의 마지막 내용(글자 · 그림 · 단추 상자) 아래부터 구간 끝까지 아무것도 없는 높이가 그 폭의 기준 이하.
 *   2026-12-05: 마지막 시작 구간에서 아래 줄(로고 · © · 링크)을 뺀 뒤 높이(544/644)를 그대로 둬 [앱 다운로드] 아래 약 300px 이 비었다.
 *   기준(폭마다, 실측 표에서) = 참고 소개 사이트 구조가 스스로 만드는 가장 큰 빈 띠:
 *     휴대폰  max(마지막 구간 위 여백 88, 소개 구간 아래 여백 88 + 알약 띠 아래 그림자 칸 28 = 116) — 88 만 쓰면 실측 그대로인 소개 구간(116)이 걸린다
 *     넓은    max(마지막 구간 위 여백 176, 132 + 28 = 160) = 176
 *   내용 상자는 overflow 로 잘린 부분을 빼고 잰다(결과물 카드 속 긴 그림 등). 첫 화면(영상 판)은 빼고 소개 · 결과물 · 요금 · 마지막 시작 구간.
 */
const stripBottom = Number(String(mv("intro/intro.pills.viewportPad")).split(/\s+/)[2].replace("px", ""));
export const EMPTY_BAND_MAX = {
  m: Math.max(mv("intro/bottom.title.top.m"), mv("doc11/4/introSection.padBottomMobile") + stripBottom),
  w: Math.max(mv("intro/bottom.title.top.w"), mv("doc11/4/introSection.padBottomWide") + stripBottom),
};
const EMPTY_BANDS = () => {
  const sections = [["소개", document.querySelector("#intro")], ["결과물", document.querySelector("#results")], ["요금", document.querySelector("#price")], ["마지막 시작", document.getElementById("intro-bottom-title")?.parentElement]];
  const out = [];
  for (const [name, section] of sections) {
    if (!section) continue;
    const top = section.getBoundingClientRect();
    const clipOf = (el) => { let r = { t: -Infinity, b: Infinity }; for (let e = el.parentElement; e && e !== section.parentElement; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflow !== "visible" || s.overflowY !== "visible") { const b = e.getBoundingClientRect(); r = { t: Math.max(r.t, b.top), b: Math.min(r.b, b.bottom) }; } } return r; };
    let last = top.top;
    const take = (el, rect) => { const c = clipOf(el), b = Math.min(rect.bottom, c.b); if (rect.width > 1 && rect.height > 1 && b > Math.max(rect.top, c.t)) last = Math.max(last, b); };
    const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) { if (!n.textContent.trim() || getComputedStyle(n.parentElement).visibility !== "visible") continue; const range = document.createRange(); range.selectNodeContents(n); for (const r of range.getClientRects()) take(n.parentElement, r); }
    for (const el of section.querySelectorAll("img, video, canvas, svg, a, button")) if (getComputedStyle(el).visibility === "visible") take(el, el.getBoundingClientRect());
    out.push({ name, band: Math.round(top.bottom - last) });
  }
  return out;
};
async function emptyBandCheck({ page, label, violations, wide }) {
  const max = wide ? EMPTY_BAND_MAX.w : EMPTY_BAND_MAX.m;
  for (const { name, band } of await page.evaluate(EMPTY_BANDS)) if (band > max + 1) violations.push(`${label} · ${name} 구간 마지막 내용 아래 빈 띠 ${band}px > ${max}px(참고 사이트 구조가 만드는 가장 큰 빈 띠)`);
}

/* 바닥글 하나 · 법적 링크(이용약관 · 개인정보처리방침 · 취소·환불 기준)는 한 화면에 정확히 한 번씩 — 2026-12-05 사장님: "아래약관하고 다있는데 위에또 왜존재하는거야?" (없어도 위반) */
export const LEGAL_PATHS = ["/terms", "/privacy", "/refund"];
const STRUCTURE = (paths) => {
  const footers = document.querySelectorAll("footer, [role=contentinfo]").length;
  const legal = Object.fromEntries(paths.map(p => [p, 0]));
  for (const a of document.querySelectorAll("a[href]")) { const u = new URL(a.getAttribute("href"), location.href); if (u.origin === location.origin && u.pathname in legal) legal[u.pathname] += 1; }
  return { footers, legal };
};
async function structureCheck({ page, label, violations }) {
  const st = await page.evaluate(STRUCTURE, LEGAL_PATHS);
  if (st.footers !== 1) violations.push(`${label} · 바닥글(<footer> · contentinfo)이 ${st.footers}개 ≠ 1`);
  for (const [path, n] of Object.entries(st.legal)) if (n !== 1) violations.push(`${label} · 법적 링크 ${path} 가 ${n}번 ≠ 1번(바닥글 하나에 꼭 한 번)`);
}

/*
 * 큰 글자(글자 크기 200% — 휴대폰 '글자 크기' 설정) — 2026-12-05 독립 점검: 375 에서 마지막 [앱 다운로드]가 상자 밖으로 69px 나와 법정 바닥글 로고를 덮고,
 * 머리줄 '앱 다운로드' 글자가 알약 밖으로 나오고 ☰ 가 잘렸다. 고정 높이 · 줄바꿈 금지 대신 늘어나는 짜임이어야 한다.
 *   흉내: 모든 요소의 계산된 글자 크기 × 2(줄 높이는 글자 크기에 대한 비율 그대로) — 휴대폰 글자 크기 설정처럼 px 글자도 커진다.
 *   폭 · 높이 = 손님 휴대폰(실측 표 intro/intro.phone.screen.width · height). 맨 끝까지 내린 채(마지막 구간이 제자리) 잰다.
 *   위반: ① 글자가 제 상자(가장 가까운 inline 아닌 조상) 밖으로 넘침 ② 요소가 부모 상자 밖으로 나감(넘쳐 보이거나 잘림)
 *         ③ 같은 부모의 형제끼리 겹침(떠 있는 것 포함, z-index 층 · 부모를 다 덮는 판은 빼고) ④ 소개 화면 요소가 아래 법정 바닥글과 겹침.
 *   보지 않는 것: 꾸밈 그림(aria-hidden · inert — 휴대폰 판 속 앱 화면 · 결과물 카드), 숨김 · 투명, 화면 읽기용 숨은 글자, 닫힌 메뉴 · QR 카드, 가로로 넘기는 띠(overflow-x auto/scroll 안).
 */
export const BIG_TEXT_SCALE = 2;
const BIG_TEXT = (scale) => {
  const out = [], seen = new Set();
  const push = (s) => { if (!seen.has(s)) { seen.add(s); out.push(s); } };
  const all = [...document.body.querySelectorAll("*")].filter(el => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|svg|path|BR)$/i.test(el.tagName));
  const sizes = all.map(el => { const s = getComputedStyle(el); return [el, parseFloat(s.fontSize), s.lineHeight]; });
  for (const [el, fs, lh] of sizes) {
    if (!fs) continue;
    el.style.setProperty("font-size", `${fs * scale}px`, "important");
    if (lh !== "normal" && parseFloat(lh)) el.style.setProperty("line-height", String(parseFloat(lh) / fs), "important");
  }
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  const site = document.querySelector("[data-intro-site]"), footer = document.querySelector("footer");
  const name = (el) => { const t = (el.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 18); const c = String(el.className || "").split(/\s+/)[0].replace(/_[\w-]+$/, "").replace(/^.*?__/, ""); return `${el.tagName.toLowerCase()}${c ? "." + c : ""}${t ? ` '${t}'` : ""}`; };
  const skip = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      if (e.hasAttribute("aria-hidden") || e.hasAttribute("inert")) return true;
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return true;
      if (e !== el && (s.overflowX === "auto" || s.overflowX === "scroll")) return true;
      const r = e.getBoundingClientRect();
      if ((r.width <= 1 || r.height <= 1) && (s.overflow !== "visible" || s.clip !== "auto")) return true;
    }
    return false;
  };
  const doc = (r) => ({ l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY, w: r.width, h: r.height });
  const flow = (el) => !/^(absolute|fixed)$/.test(getComputedStyle(el).position);
  const roots = [site, footer].filter(Boolean);
  for (const root of roots) for (const el of [root, ...root.querySelectorAll("*")]) {
    if (/^(svg|path|BR|IMG|VIDEO|CANVAS|SOURCE)$/i.test(el.tagName) || el.closest("svg") || skip(el)) continue;
    const s = getComputedStyle(el), r = doc(el.getBoundingClientRect());
    if (r.w <= 1 || r.h <= 1) continue;
    // ① 글자가 제 상자 밖으로 — 글자 마디 줄 상자가 가장 가까운 상자(inline 이 아닌 조상) 안에 있다
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      let box = el; while (box !== root && getComputedStyle(box).display === "inline") box = box.parentElement;
      const b = doc(box.getBoundingClientRect()), range = document.createRange(); range.selectNodeContents(n);
      for (const t of [...range.getClientRects()].map(doc)) {
        const d = Math.max(b.l - t.l, t.r - b.r, b.t - t.t, t.b - b.b);
        if (t.w > 1 && t.h > 1 && d > 1.5) { push(`${name(box)} 글자 '${n.textContent.trim().slice(0, 12)}' 가 상자 밖으로 ${Math.round(d)}px 넘쳐요`); break; }
      }
    }
    // ② 부모 상자 밖으로(흐름 속 요소만 — 떠 있는 판 · 꾸밈은 제 자리를 따로 정한다)
    const p = el.parentElement;
    if (p && el !== root && flow(el) && s.display !== "inline" && getComputedStyle(p).display !== "contents") {
      const pr = doc(p.getBoundingClientRect()), d = Math.max(pr.l - r.l, r.r - pr.r, pr.t - r.t, r.b - pr.b);
      if (d > 1.5) push(`${name(el)} 가 부모 ${name(p)} 밖으로 ${Math.round(d)}px 나가요${getComputedStyle(p).overflow !== "visible" ? "(잘림)" : ""}`);
    }
    // ③ 형제끼리 겹침(떠 있는 것 포함 — 첫 화면 화살표와 출처 줄 같은 것). z-index 로 층을 정한 것 · 부모를 다 덮는 판(영상 · 가림막)은 원래 겹쳐 그리는 짜임
    const cover = (q) => { const pr = p.getBoundingClientRect(), b = q.getBoundingClientRect(); return b.left <= pr.left + 1 && b.right >= pr.right - 1 && b.top <= pr.top + 1 && b.bottom >= pr.bottom - 1; };
    if (p && s.zIndex === "auto" && !cover(el)) for (const sib of p.children) {
      if (sib === el || !(el.compareDocumentPosition(sib) & Node.DOCUMENT_POSITION_FOLLOWING) || /^(svg|IMG|VIDEO|CANVAS|SCRIPT|STYLE)$/i.test(sib.tagName) || skip(sib) || getComputedStyle(sib).zIndex !== "auto" || cover(sib)) continue;
      const q = doc(sib.getBoundingClientRect());
      const w = Math.min(r.r, q.r) - Math.max(r.l, q.l), h = Math.min(r.b, q.b) - Math.max(r.t, q.t);
      if (q.w > 1 && q.h > 1 && w > 2 && h > 2) push(`${name(el)} 와 ${name(sib)} 가 ${Math.round(w)} × ${Math.round(h)}px 겹쳐요`);
    }
    // ④ 소개 화면 요소가 법정 바닥글과 겹침(고정 머리줄 · 떠 있는 판은 빼고)
    if (root === site && footer && !el.closest("[data-intro-topbar]") && flow(el)) {
      const f = doc(footer.getBoundingClientRect()), w = Math.min(r.r, f.r) - Math.max(r.l, f.l), h = Math.min(r.b, f.b) - Math.max(r.t, f.t);
      if (w > 2 && h > 2) push(`${name(el)} 가 법정 바닥글을 ${Math.round(h)}px 덮어요`);
    }
  }
  return out;
};
export async function bigTextCheck({ page, BASE, violations, sleep }) {
  for (const seen of [false, true]) await bigText({ page, BASE, violations, sleep, seen });
}
async function bigText({ page, BASE, violations, sleep, seen }) {
  const w = mv("intro/intro.phone.screen.width"), h = mv("intro/intro.phone.screen.height");
  const label = `${w}px · 새 소개 화면(${seen ? "펼친 첫 화면" : "밀기 전"}) · 글자 크기 ${BIG_TEXT_SCALE * 100}%`;
  await page.setViewport({ width: w, height: h, isMobile: true, hasTouch: true });
  await openIntro(page, BASE, seen);
  if (!(await page.$("[data-intro-site]"))) { violations.push(`${label} · 검사 못 함: 새 소개 화면이 없어요`); return; }
  await sleep(1500);
  for (const item of await page.evaluate(BIG_TEXT, BIG_TEXT_SCALE).catch(error => [`재기 실패: ${String(error).slice(0, 120)}`])) violations.push(`${label} · ${item}`);
}

/* 스크롤한 뒤 머리줄 · 뒤판 층 상태 */
const STATE = () => {
  const bar = document.querySelector("[data-intro-topbar]"), s = getComputedStyle(bar), pill = bar.querySelector("[data-get-app=top]");
  const layers = [...document.querySelectorAll("[data-intro-site] [aria-hidden] > div[style]")].map(el => Number(getComputedStyle(el).opacity));
  return { bg: s.backgroundColor, transform: s.transform, pill: pill ? getComputedStyle(pill).backgroundColor : "", layers };
};
const topOf = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.getBoundingClientRect().top + scrollY : null; })()`;

export async function introSiteRule({ page, BASE, width, check, violations, sleep }) {
  const at = (w) => `${w}px · 새 소개 화면`;
  // 스위치 꺼짐(쿠키 없음) — 지금 첫 화면 그대로
  const off = await page.evaluate(`({ intro: !!document.querySelector("[data-intro-site]"), home: !!document.querySelector("footer.home-footer") })`).catch(() => null);
  if (off?.intro) violations.push(`${at(width)} · 스위치가 꺼져 있는데 새 소개 화면이 보여요`);
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
  try {
    for (const w of [width, 412]) {
      await page.setViewport({ width: w, height: w === 412 ? 915 : 812, isMobile: true, hasTouch: true });
      await openIntro(page, BASE, false);
      await page.waitForSelector("[data-intro-site]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-intro-site]"))) { violations.push(`${at(w)} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 새 소개 화면이 없어요`); continue; }
      await sleep(1500);
      for (const item of await page.evaluate(MEASURE, M).catch(error => [`재기 실패: ${String(error).slice(0, 120)}`])) violations.push(`${at(w)} · 실측: ${item}`);
      // 법정 바닥글은 새 소개 화면 아래에도 그대로
      if (!(await page.evaluate(`!!document.querySelector("details.home-footer-details[open]")`))) violations.push(`${at(w)} · 법정 바닥글(사업자 정보, 펼침)이 없어요`);
      await structureCheck({ page, label: at(w), violations });
      await emptyBandCheck({ page, label: at(w), violations, wide: false });
      await overlapCheck({ page, label: at(w), violations, sleep });
      await legibilitySweep({ page, label: at(w), violations, sleep });
      await check(page, `새 소개 화면(${w})`, w);

      // 앱 받기 — 휴대폰 표시면 링크(새 창 · 가게 주소), PC 표시면 QR 카드
      const getApp = await page.evaluate(`(() => { const b = document.querySelector("[data-get-app=store]"); return b ? { tag: b.tagName, href: b.getAttribute("href"), target: b.getAttribute("target") } : null; })()`);
      if (!getApp) violations.push(`${at(w)} · 가게 단추가 없어요`);
      else if (getApp.tag === "A") { if (!/^https:\/\/(apps\.apple\.com|play\.google\.com)\//.test(getApp.href ?? "") || getApp.target !== "_blank") violations.push(`${at(w)} · 휴대폰 가게 단추가 가게로 가지 않아요(${getApp.href} · ${getApp.target})`); }
      else {
        const before = await page.evaluate(`window.scrollY`);
        await page.evaluate(`document.querySelector("[data-get-app=store]").scrollIntoView({ block: "center" })`); await sleep(300);
        await page.evaluate(`document.querySelector("[data-get-app=store]").click()`); await sleep(450);
        const qr = await page.evaluate(`(() => { const b = document.querySelector("[data-get-app=store]"), p = document.getElementById(b.getAttribute("aria-controls")), img = p && p.querySelector("img"), s = p && getComputedStyle(p.parentElement); return p ? { open: b.getAttribute("aria-expanded"), vis: s.visibility, op: s.opacity, w: Math.round(p.getBoundingClientRect().width), r: getComputedStyle(p).borderTopLeftRadius, img: img ? [Math.round(img.getBoundingClientRect().width), img.complete && img.naturalWidth > 0] : null } : null; })()`);
        if (!qr || qr.open !== "true" || qr.vis !== "visible" || qr.op !== "1" || qr.w !== 358 || qr.r !== "35px" || !qr.img || qr.img[0] !== 223 || !qr.img[1]) violations.push(`${at(w)} · PC 가게 단추 → QR 카드가 실측과 달라요(${JSON.stringify(qr)})`);
        await check(page, `새 소개 화면(${w} · QR 카드)`, w);
        await page.keyboard.press("Escape"); await sleep(300);
        if (await page.evaluate(`document.querySelector("[data-get-app=store]").getAttribute("aria-expanded")`) !== "false") violations.push(`${at(w)} · Esc 로 QR 카드가 닫히지 않아요`);
        await page.evaluate(`window.scrollTo(0, ${before})`); await sleep(300);
      }

      // ☰ → ✕ · 흰 판 메뉴 3줄 · Esc 로 닫힘
      await page.evaluate(`document.querySelector("[aria-controls=intro-menu]").click()`); await sleep(450);
      const menu = await page.evaluate(`(() => { const b = document.querySelector("[aria-controls=intro-menu]"), p = document.getElementById("intro-menu"), s = getComputedStyle(p), spans = [...b.querySelectorAll("span > span")].map(e => getComputedStyle(e).transform); return { open: b.getAttribute("aria-expanded"), op: s.opacity, vis: s.visibility, rows: [...p.querySelectorAll("a")].map(a => Math.round(a.getBoundingClientRect().height)), bar: getComputedStyle(document.querySelector("[data-intro-topbar]")).backgroundColor, spans, top: Math.round(p.getBoundingClientRect().top) }; })()`);
      if (menu.open !== "true" || menu.op !== "1" || menu.vis !== "visible") violations.push(`${at(w)} · ☰ 를 눌러도 메뉴가 열리지 않아요(${menu.open} · ${menu.op} · ${menu.vis})`);
      if (menu.rows.join(" ") !== "56 57 57") violations.push(`${at(w)} · 메뉴 줄 높이 ${menu.rows.join(" ")} ≠ 56 57 57`);
      if (menu.top !== M.topbar.height.m) violations.push(`${at(w)} · 메뉴 판이 머리줄(${M.topbar.height.m}) 바로 아래가 아니에요(${menu.top})`);
      if (menu.bar !== "rgb(255, 255, 255)") violations.push(`${at(w)} · 메뉴가 열렸는데 머리줄이 흰 판이 아니에요(${menu.bar})`);
      if (!menu.spans.every(t => /^matrix\(0\.7071/.test(t))) violations.push(`${at(w)} · 열렸는데 ☰ 가 ✕ 로 바뀌지 않았어요(${menu.spans.join(" / ")})`);
      await check(page, `새 소개 화면(${w} · 메뉴)`, w);
      await page.keyboard.press("Escape"); await sleep(350);
      if (await page.evaluate(`document.querySelector("[aria-controls=intro-menu]").getAttribute("aria-expanded")`) !== "false") violations.push(`${at(w)} · Esc 로 메뉴가 닫히지 않아요`);

      // 스크롤: 흰 구간 → 머리줄 흰 .78 · 숨김 −77 · 조금 올리면 나옴
      const introTop = await page.evaluate(topOf("#intro"));
      await page.evaluate(`window.scrollTo(0, ${introTop + 200})`); await sleep(600);
      let state = await page.evaluate(STATE);
      if (state.bg !== "rgba(255, 255, 255, 0.78)") violations.push(`${at(w)} · 흰 구간 머리줄 바탕 ${state.bg} ≠ rgba(255, 255, 255, 0.78)`);
      if (!/-77\)$/.test(state.transform)) violations.push(`${at(w)} · 내려 읽는데 머리줄이 숨지 않아요(${state.transform})`);
      await page.evaluate(`window.scrollTo(0, ${introTop + 160})`); await sleep(600);
      state = await page.evaluate(STATE);
      if (state.transform !== "none" && !/, 0\)$/.test(state.transform)) violations.push(`${at(w)} · 조금 올렸는데 머리줄이 나오지 않아요(${state.transform})`);
      // 뒤판 층: 결과물 윗변이 화면 높이 47.5% 면 반, 맨 위 가까이면 다 · 머리줄 검정 .62 · 알약 흰색
      const vh = w === 412 ? 915 : 812, researchTop = await page.evaluate(topOf("#results"));
      await page.evaluate(`window.scrollTo(0, ${researchTop - 0.475 * vh})`); await sleep(400);
      state = await page.evaluate(STATE);
      if (Math.abs((state.layers[0] ?? -1) - 0.5) > 0.06) violations.push(`${at(w)} · 결과물 윗변이 화면 47.5% 인데 뒤판 층 진하기 ${state.layers[0]} ≠ 0.5`);
      // 구간 윗변이 소수점이면 스크롤이 정수로 잘려 윗변이 머리줄 가운데(34)보다 아래에 남는다 — 올림으로 맞춘다
      await page.evaluate(`window.scrollTo(0, ${Math.ceil(researchTop - 30)})`); await sleep(500);
      await page.evaluate(`window.scrollTo(0, ${Math.ceil(researchTop - 34)})`); await sleep(600);
      state = await page.evaluate(STATE);
      if (state.layers[0] !== 1) violations.push(`${at(w)} · 결과물 구간인데 뒤판 층 진하기 ${state.layers[0]} ≠ 1`);
      if (state.bg !== "rgba(0, 0, 0, 0.62)" || state.pill !== "rgb(255, 255, 255)") violations.push(`${at(w)} · 어두운 구간 머리줄 ${state.bg} · 알약 ${state.pill} ≠ rgba(0, 0, 0, 0.62) · 흰색`);
      const priceTop = await page.evaluate(topOf("#price"));
      await page.evaluate(`window.scrollTo(0, ${priceTop})`); await sleep(500);
      state = await page.evaluate(STATE);
      if (state.layers[1] !== 1) violations.push(`${at(w)} · 요금 구간인데 검정 층 진하기 ${state.layers[1]} ≠ 1`);
      // 질문 하나를 펴면 › 가 돌고 답 칸이 열린다
      await page.evaluate(`document.querySelector("#price button[aria-expanded]").click()`); await sleep(600);
      const faq = await page.evaluate(`(() => { const b = document.querySelector("#price button[aria-expanded]"), p = document.getElementById(b.getAttribute("aria-controls")); return { open: b.getAttribute("aria-expanded"), h: p.getBoundingClientRect().height, turn: getComputedStyle(b.lastElementChild).transform, links: p.querySelectorAll("a").length }; })()`);
      if (faq.open !== "true" || faq.h < 40 || !/^matrix\(0, 1|^matrix\(6\.1/.test(faq.turn) || faq.links < 1) violations.push(`${at(w)} · 질문을 눌러도 답이 펴지지 않아요(${faq.open} · 높이 ${Math.round(faq.h)} · ${faq.turn} · 링크 ${faq.links})`);
      await check(page, `새 소개 화면(${w} · 질문 펼침)`, w);
      // 맨 끝: 흰 판이 끝나고 뒤에 고정된 바닥(제목 · 알약)이 드러난다
      await page.evaluate(`window.scrollTo(0, document.querySelector("[data-intro-site]").getBoundingClientRect().bottom + scrollY - innerHeight)`); await sleep(600);
      const end = await page.evaluate(`(() => { const t = document.getElementById("intro-bottom-title").getBoundingClientRect(), white = document.querySelector("[data-intro-tone=clear]").parentElement.getBoundingClientRect(); return { title: Math.round(t.top), bottom: Math.round(t.bottom), white: Math.round(white.bottom) }; })()`);
      if (!(end.title >= end.white && end.bottom <= vh)) violations.push(`${at(w)} · 맨 끝에서 바닥 제목이 흰 판 아래로 드러나지 않아요(제목 ${end.title}~${end.bottom} · 흰 판 끝 ${end.white})`);
      await page.evaluate(`window.scrollTo(0, 0)`);
    }
    // 큰 글자(200%) — 넘침 · 잘림 · 겹침 · 바닥글 덮기 없음(BIG_TEXT)
    await bigTextCheck({ page, BASE, violations, sleep });
    /*
     * 넓은 화면(1440 — 사장님 캡처 폭) · 움직임 줄이기에서도 글자 대비 · 바닥글 하나 · 법적 링크 한 번.
     * 자바스크립트 없이 열면 앱 전체의 불러오는 중 화면(app/loading.tsx)만 보여 잴 글자가 없다 — 대신 소스 시험(intro-site-measured)이 '글자색은 CSS 만으로 정해진다(스크립트가 글자색을 바꾸지 않는다)'를 본다.
     */
    await page.setViewport({ width: 1440, height: 900, isMobile: false, hasTouch: false });
    for (const mode of ["기본", "움직임 줄이기"]) {
      const label = `1440px · 새 소개 화면(${mode})`;
      if (mode === "움직임 줄이기") await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      try {
        await openIntro(page, BASE, false);
        if (!(await page.$("[data-intro-site]"))) { violations.push(`${label} · 검사 못 함: 새 소개 화면이 없어요`); continue; }
        await sleep(1500);
        await structureCheck({ page, label, violations });
        await emptyBandCheck({ page, label, violations, wide: true });
        await overlapCheck({ page, label, violations, sleep });
        await legibilitySweep({ page, label, violations, sleep });
      } finally {
        if (mode === "움직임 줄이기") await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      }
    }
  } finally {
    await page.evaluate(`document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
    await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  }
}
