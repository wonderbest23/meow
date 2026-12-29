/*
 * 화면 규칙 — 대화 상대 프로필 3칸(한 일 · 예약한 작업 · 기억). 값은 lib/measured/registry.json profile/*(화면 ai-profile) · 소스 쪽은 scripts/talk-profile-tabs.test.ts.
 * 휴대폰 폭(375)에서만 — 1440 은 같은 화면을 휴대폰 틀 안에 그린다. 합성 운영자(syn-1)로 들어가 AI 동의를 넣고 시작한다(가짜 AI 만 — 실제 AI 없음).
 *   들어가는 길   ☰ 메뉴 한 줄 → 프로필 · 첫 칸(한 일)이 골라져 있다
 *   한 일         빈 화면 = 2차 시안(사장님 2026-12-16 — 우리가 정한 값 lib/look/sub-v2-help.json, 참고 앱 실측 아님): 제목 · 설명 → 맡길 수 있는 일 카드 셋(누르면 대화 초안) → 파란 단추(→ 대화)
 *                 → 예약이 한 번 돈 뒤에는 날짜 묶음 + 카드
 *   예약한 작업    예약이 없으면 대화로 하나(가짜 AI 초안 → [예약하기]) → 카드 · 스위치. 스위치를 끄면 '멈춤' 묶음으로 옮겨 가고 줄은 하는 때만 → 새로 열어도 꺼짐 → 다시 켬
 *                 묶음 제목 옆 + → 대화 입력창에 초안만(보내지 않음)
 *   상세          이름 · ⋮ 원 · 흰 카드 → ⋮ 메뉴 세 줄(고치기 · 멈추기 · 지우기 — 지우기만 빨강)
 *                 멈추기 → 확인 창 없이 상세에 머묾 · 메뉴 둘째 줄이 '다시 켜기' · 목록에서는 멈춤 묶음 → 다시 켜기 → 메뉴가 다시 '멈추기'
 *                 예약을 한 번 돌리면(/api/dev/synthetic-schedule-run — 미리보기 전용) 실행 기록 줄 → 누르면 회차 화면(시작 → 한 일 → 걸린 때)
 *                 고치기 → 대화(손님 말풍선 없이 AI 말풍선 둘 · 주소에서 열쇠 지움) → '매일 오전 8시에 해 줘' → [예약하기] → 같은 이름 하나 · 새 시각
 *                 지우기 → 확인 창(폭 · 모서리 · 단추 둘 순서 · 막) → [취소]면 그대로 → [지우기]면 목록으로 · 카드 없음
 *   기억          대화에서 '… 기억해' → 달력(개수 있는 날만 단추 · 오늘 파란 원) → 날 고르기 = 그날만(전체 날짜 + 개수) → 닫기 = 전체
 *                 기억 상세 ✎ → 고치는 화면 머리(취소 · 지우기 · 저장 차례) → 지우기 → 확인 창 → [취소]면 그대로 → [지우기]면 기억 칸으로 · 카드 없음
 * 혼자 돌리기: node scripts/ui-rules.d/profile-tabs.mjs http://127.0.0.1:<포트> [캡처 폴더]  (375 · 412 — 캡처 폴더를 주면 장면마다 저장)
 */
import { screenEntries } from "../../lib/measured/index.mjs";
import { SEEN_TEXT } from "../ui-rules-seen-text.mjs";
import { readFileSync } from "node:fs";
import { CORNER, CORNER_PX, EDITORIAL, editorialRgb } from "../../lib/look/editorial.mjs";

/** 한 일 빈 화면(2차 시안)의 우리 값 — 소스 쪽은 scripts/rule-sub-v2-help.test.ts */
const HELP = JSON.parse(readFileSync(new URL("../../lib/look/sub-v2-help.json", import.meta.url), "utf8"));

/** 고치기 먼저 말의 첫 말풍선에 늘 있는 말(lib/talk/profile-view.ts scheduleEditText) — 말풍선은 그린 글이라 보이는 글(SEEN_TEXT)로 찾는다(scripts/rule-screen-rule-seen-text.test.ts) */
const EDIT_FIRST = "하도록 되어 있어요";

/** profile/<묶음>.<이름> → M[묶음][이름] (화면 ai-profile 의 줄 중 프로필 3칸 줄) */
const M = {};
for (const e of screenEntries("ai-profile")) {
  if (!e.id.startsWith("profile/")) continue;
  const [group, key] = e.id.slice("profile/".length).split(".");
  (M[group] ??= {})[key] = e.value;
}
// 모서리 · 켠 스위치 색은 새 모양(lib/look/editorial.json) — 크기 · 간격 · 글만 실측 표에서 잰다
for (const group of Object.values(M)) if (group.switchOn) group.switchLook = EDITORIAL.tokens["--ui-accent"];
for (const group of Object.values(M)) for (const key of Object.keys(group)) if (/^(?:card|row)Radius$|^radius$/.test(key)) group[key] = CORNER_PX;
M.help = { ...HELP, profile: { ...HELP.profile, corner: CORNER, fill: editorialRgb("--ui-fill") } };

/* 브라우저 안에서 잰다 — 찾은 어긋남을 한 줄씩 돌려준다 */
function measure(M, kind) {
  const out = [], W = innerWidth, near = (a, b, d = 1) => Math.abs(a - b) <= d, cs = (el, pseudo) => getComputedStyle(el, pseudo), q = (s) => document.querySelector(s), all = (s) => [...document.querySelectorAll(s)], box = (el) => el.getBoundingClientRect();
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const back = q("[data-talk-profile-back]");
  const top = back ? box(back).top : 0, mid = (el) => { const r = box(el); return r.top + r.height / 2 - top; };
  if (kind === "done") {
    // 2차 시안(2026-12-16): 그림 하나 대신 맡길 수 있는 일 카드 셋 + 파란 단추. 값은 M.help(lib/look/sub-v2-help.json) — 참고 앱 실측(M.done)은 기억 칸 빈 화면의 CSS 를 소스 시험이 본다
    const H = M.help, P = H.profile, px = (v) => parseFloat(v), side = back ? box(back).left : 0 /* 화면 좌우 여백 = ← 원의 왼쪽 */, on = q("[data-talk-profile-segment] [aria-selected=true]"), t = q("[data-profile-done-title]"), b = q("[data-profile-done-button]"), cards = all("[data-profile-done] [data-profile-ask]");
    if (!on || on.getAttribute("data-talk-profile-tab") !== "done") out.push("들어왔을 때 고른 칸이 한 일이 아니에요(" + (on && on.getAttribute("data-talk-profile-tab")) + ")");
    if (!t || !b) { out.push("한 일 빈 화면(제목 · 단추) 중 없는 것이 있어요"); return out; }
    if (q("[data-profile-done-text]")) out.push("한 일 빈 화면에 안내 문장이 돌아왔어요(카드 이름과 단추가 이미 말한다)");
    for (const card of cards) if (card.innerText.trim().split("\n").length !== 1) out.push("카드 " + card.getAttribute("data-profile-ask") + " 에 이름 말고 다른 줄이 있어요(" + card.innerText.trim().replace(/\n/g, " / ") + ")");
    if (q("[data-profile-done] [data-profile-done-art]")) out.push("한 일 빈 화면에 예전 그림이 남아 있어요");
    if (cards.map((card) => card.getAttribute("data-profile-ask")).join() !== P.asks.join()) out.push("맡길 수 있는 일 카드가 " + P.asks.join(" · ") + " 차례가 아니에요(" + cards.map((card) => card.getAttribute("data-profile-ask")).join() + ")");
    const probe = document.createElement("i"); probe.style.cssText = "position:absolute;visibility:hidden;color:" + H.accentValue + ";background:" + H.tint; q("[data-profile-done]").appendChild(probe);
    const accent = cs(probe).color, tint = cs(probe).backgroundColor; probe.remove();
    for (const card of cards) {
      const r = box(card), ask = card.getAttribute("data-profile-ask"), icon = card.querySelector("span[aria-hidden=true]"), ib = icon && box(icon);
      if (card.getAttribute("href") !== "/plan/talk?ask=" + ask) out.push("카드 " + ask + " 가 대화 초안으로 가지 않아요(" + card.getAttribute("href") + ")");
      if (r.height < px(P.cardMin) - 0.5 || r.height < px(H.tap) || !near(r.left, side) || !near(W - r.right, side) || cs(card).borderTopLeftRadius !== P.corner || !(parseFloat(cs(card).borderTopWidth) > 0)) out.push("카드 " + ask + " " + r.width + "×" + r.height + " · 모서리 " + cs(card).borderTopLeftRadius);
      if (!ib || !near(ib.width, px(P.icon)) || !near(ib.height, px(P.icon)) || cs(icon).backgroundColor !== tint || cs(icon).color !== accent) out.push("카드 " + ask + " 아이콘 칸 " + (ib && ib.width) + " · " + (icon && cs(icon).backgroundColor) + " · " + (icon && cs(icon).color));
      if (card.scrollWidth > card.clientWidth + 1) out.push("카드 " + ask + " 글이 칸 밖으로 넘쳐요");
    }
    if (cards.length && !(box(t).bottom <= box(cards[0]).top && box(cards[cards.length - 1]).bottom <= box(b).top)) out.push("제목 → 카드 → 단추 차례가 아니에요");
    const r = box(b);
    if (!near(r.height, px(P.button)) || !near(r.left, side) || !near(W - r.right, side) || cs(b).backgroundColor !== P.fill || cs(b).color !== "rgb(255, 255, 255)" || cs(b).borderTopLeftRadius !== P.corner) out.push("단추 " + r.width + "×" + r.height + " · " + cs(b).backgroundColor + " · " + cs(b).color);
    if (b.getAttribute("href") !== "/plan/talk") out.push("단추가 대화로 가지 않아요(" + b.getAttribute("href") + ")");
    return out;
  }
  if (kind === "doneList") {
    const groups = all("[data-profile-done-group]");
    if (!groups.length) return ["예약이 돈 뒤에도 한 일 칸에 날짜 묶음이 없어요"];
    for (const group of groups) {
      const day = group.querySelector("[data-profile-done-day]"), cards = [...group.querySelectorAll("[data-profile-done-item]")];
      if (!day || !cards.length) { out.push("한 일 묶음에 날짜 줄 · 카드가 없어요"); continue; }
      if (day.querySelector("span")?.innerText.trim() !== String(cards.length)) out.push("한 일 날짜 줄 개수 " + day.querySelector("span")?.innerText + " ≠ 카드 " + cards.length);
      for (const c of cards) {
        const line = c.querySelector("span")?.innerText.trim() ?? "";
        if (!/^오[전후] \d{1,2}:\d{2} · \S/.test(line)) out.push("한 일 카드 줄이 '시각 · 한 일' 꼴이 아니에요(" + line + ")");
        if (!near(box(c).left, M.scheduled.cardSide) || !near(box(c).right, W - M.scheduled.cardSide) || cs(c).backgroundColor !== rgb(M.scheduled.card)) out.push("한 일 카드 좌우 " + box(c).left + "~" + box(c).right + " · " + cs(c).backgroundColor);
      }
      if (cards.length > 1 && !near(box(cards[1]).top - box(cards[0]).bottom, M.scheduled.cardGap)) out.push("한 일 카드 사이 " + Math.round(box(cards[1]).top - box(cards[0]).bottom));
    }
    return out;
  }
  if (kind === "scheduled") {
    const S = M.scheduled, label = q("[data-profile-schedule-group]"), cards = all("[data-profile-schedule]");
    if (!label || !cards.length) return ["묶음 라벨 · 예약 카드가 없어요"];
    if (cs(label).fontSize !== S.labelSize + "px" || cs(label).color !== rgb(S.labelColor) || !near(mid(label), S.labelCenterFromTop, 2)) out.push("라벨 " + cs(label).fontSize + " · " + cs(label).color + " · 가운데 " + Math.round(mid(label)));
    const c = cards[0], r = box(c), name = c.querySelector("[data-profile-schedule-name]")?.parentElement, line = c.querySelector("[data-profile-schedule-line]"), sw = c.parentElement.querySelector("[data-profile-schedule-switch]");
    if (!near(r.top - top, S.cardTopFromTop, 2) || !near(r.height, S.cardHeight, 1) || !near(r.left, S.cardSide) || !near(r.right, W - S.cardSide) || cs(c).backgroundColor !== rgb(S.card) || cs(c).borderTopLeftRadius !== S.cardRadius + "px") out.push("카드 위 " + Math.round(r.top - top) + " · " + r.height + " · 좌우 " + r.left + "~" + r.right);
    if (!name || cs(name).fontSize !== S.nameSize + "px" || cs(name).fontWeight !== "700" || !near(box(name).top + box(name).height / 2 - r.top, S.nameCenterInCard, 1.5) || !near(box(name).left - r.left, S.cardPadLeft)) out.push("이름 크기 · 굵기 · 자리가 실측과 달라요");
    if (!line || cs(line).fontSize !== S.lineSize + "px" || cs(line).color !== rgb(S.lineColor) || !near(box(line).top + box(line).height / 2 - r.top, S.lineCenterInCard, 1.5)) out.push("둘째 줄 크기 · 색 · 자리가 실측과 달라요");
    if (!sw) { out.push("스위치가 없어요"); return out; }
    const s = box(sw);
    if (!near(s.width, S.switchWidth) || !near(s.height, S.switchHeight) || !near(s.top - r.top, S.switchTop) || !near(r.right - s.right, S.switchRight)) out.push("스위치 " + s.width + "×" + s.height + " · 위 " + Math.round(s.top - r.top) + " · 오른 " + Math.round(r.right - s.right));
    if (cs(sw).backgroundColor !== rgb(sw.getAttribute("aria-checked") === "true" ? S.switchLook : S.switchOff)) out.push("스위치 색 " + cs(sw).backgroundColor);
    if (name && line && (box(name).right > s.left || box(line).right > s.left)) out.push("카드 글이 스위치 밑으로 들어가요");
    // 묶음마다: 줄 꼴(켜짐 = '하는 때 · 남은 때' 또는 하는 때만 · 멈춤 = 하는 때만) · 카드 사이
    for (const group of all("[data-profile-schedule-group]")) {
      const id = group.getAttribute("data-profile-schedule-group"), list = [...(group.nextElementSibling?.querySelectorAll("[data-profile-schedule], [data-profile-recommend-item]") ?? [])];
      for (const card of list) {
        const text = card.querySelector("[data-profile-schedule-line]")?.innerText.trim();
        if (text === undefined) continue;
        if (id === "paused" && /뒤 실행/.test(text)) out.push("멈춘 예약 줄에 남은 때가 있어요(" + text + ")");
        if (id === "repeat" && !/^(매일|매주|매달) .*오[전후] \d{1,2}:\d{2}( · \d+(분|시간|일) 뒤 실행)?$/.test(text)) out.push("반복 예약 줄 꼴이 '매일 오전 7:24 · 9시간 뒤 실행' 이 아니에요(" + text + ")");
      }
      const gap = id === "recommend" ? null : S.cardGap;
      if (gap !== null && list.length > 1 && !near(box(list[1]).top - box(list[0]).bottom, gap)) out.push("'" + id + "' 카드 사이 " + Math.round(box(list[1]).top - box(list[0]).bottom));
    }
    const groupsShown = all("[data-profile-schedule-group]");
    for (let i = 1; i < groupsShown.length; i += 1) {
      const above = groupsShown[i - 1].nextElementSibling;
      if (above && !near(box(groupsShown[i]).top - box(above).bottom, S.groupGap, 1.5)) out.push("묶음 사이 " + Math.round(box(groupsShown[i]).top - box(above).bottom));
    }
    for (const rec of all("[data-profile-recommend-item]")) {
      const h = box(rec).height;
      if (!(near(h, M.recommend.cardHeight, 1) || near(h, M.recommend.cardHeightTwoLines, 1.5))) out.push("추천 카드 높이 " + h);
      if (!(rec.getAttribute("href") || "").startsWith("/plan/talk?ask=sched")) out.push("추천 + 가 대화 초안으로 가지 않아요");
      if (box(rec).right > W - S.cardSide + 0.5) out.push("추천 카드가 화면 밖으로 나가요");
    }
    const tool = q("[data-talk-profile-tool=create]"), icon = tool?.querySelector("svg");
    if (!tool || !icon || !near(box(tool).width, M.header.tool) || !near(box(icon).width, M.header.createIcon) || cs(tool).color !== rgb(M.header.createColor) || !near(W - box(icon).right, S.cardSide, 1)) out.push("묶음 제목 옆 + 단추 크기 · 색 · 자리가 실측과 달라요");
    return out;
  }
  if (kind === "detail") {
    const T = M.detail, t = q("[data-profile-schedule-title]"), more = q("[data-profile-schedule-more]"), card = q("[data-profile-schedule-box]");
    if (!t || !more || !card) return ["상세 이름 · ⋮ · 카드 중 없는 것이 있어요"];
    if (cs(t).fontSize !== T.titleSize + "px" || cs(t).fontWeight !== "700" || !near(mid(t), T.more / 2, 1.5) || !near(box(t).left + box(t).width / 2, W / 2, 1)) out.push("이름 " + cs(t).fontSize + " · 가운데 " + Math.round(mid(t)));
    const m = box(more);
    if (!near(m.width, T.more) || !near(m.height, T.more) || !near(W - m.right, T.moreRight) || !near(m.top, top)) out.push("⋮ 원 " + m.width + " · 오른 " + (W - m.right));
    const c = box(card);
    if (!near(c.left, T.cardSide) || !near(W - c.right, T.cardSide) || !near(c.top - top, T.cardTopFromTop, 1.5) || cs(card).borderTopColor !== rgb(T.cardBorder) || cs(card).borderTopLeftRadius !== T.cardRadius + "px") out.push("카드 좌우 " + c.left + "~" + (W - c.right) + " · 위 " + Math.round(c.top - top));
    const labels = [...card.querySelectorAll("h2")], values = [...card.querySelectorAll("p")];
    if (labels.length !== values.length || !labels.length) out.push("카드 안 라벨 · 값 짝이 맞지 않아요");
    for (const l of labels) if (cs(l).fontSize !== T.labelSize + "px" || cs(l).fontWeight !== "700") out.push("라벨 크기 · 굵기가 실측과 달라요");
    for (const v of values) if (cs(v).fontSize !== T.valueSize + "px" || cs(v).color !== rgb(T.valueColor)) out.push("값 크기 · 색이 실측과 달라요");
    if (card.querySelector("button, a")) out.push("상세 카드에 단추가 있어요(실측: 없음)");
    // 실행 기록 줄(있으면) — 좌우 · 높이 · 모서리 · 바탕 · 테두리 · 얼마 전 색
    const R = M.record, rows = all("[data-profile-run]");
    for (const row of rows) {
      const b = box(row), ago = row.lastElementChild, date = row.firstElementChild;
      if (!near(b.left, R.side) || !near(W - b.right, R.side) || !near(b.height, R.rowHeight, 1) || cs(row).borderTopLeftRadius !== R.rowRadius + "px" || cs(row).backgroundColor !== rgb(R.rowBackground) || cs(row).borderTopColor !== rgb(R.rowBorder)) { out.push("실행 기록 줄 좌우 " + b.left + "~" + (W - b.right) + " · " + b.height + " · " + cs(row).backgroundColor); break; }
      if (!date || !ago || cs(date).color !== rgb(R.dateColor) || cs(ago).color !== rgb(R.agoColor) || !/^\d{4}년 \d{1,2}월 \d{1,2}일$/.test(date.innerText.trim()) || !/^(방금 전|\d+(분|시간|일) 전)$/.test(ago.innerText.trim())) { out.push("실행 기록 줄 글 꼴 · 색이 달라요(" + row.innerText.replace(/\s+/g, " ") + ")"); break; }
    }
    return out;
  }
  if (kind === "menu") {
    const U = M.menu, menu = q("[data-profile-schedule-menu]");
    if (!menu) return ["⋮ 메뉴가 열리지 않았어요"];
    const r = box(menu), rows = [...menu.querySelectorAll("[role=menuitem]")];
    if (!near(r.width, U.width) || !near(r.top - top, U.topFromTop, 1.5) || !near(W - r.right, U.right, 1.5) || cs(menu).borderTopLeftRadius !== U.radius + "px" || cs(menu).backgroundColor !== rgb(U.background)) out.push("메뉴 폭 " + r.width + " · 위 " + Math.round(r.top - top) + " · 오른 " + Math.round(W - r.right));
    const kinds = rows.map((row) => row.getAttribute("data-profile-schedule-menu-item"));
    const want = U.rows.map((k) => (k === "pause-or-resume" ? (kinds.includes("resume") ? "resume" : "pause") : k));
    if (kinds.join(",") !== want.join(",")) out.push("메뉴 줄 차례 " + kinds.join(" · ") + " ≠ " + want.join(" · "));
    for (const row of rows) {
      const danger = row.getAttribute("data-profile-schedule-menu-item") === "delete";
      if (!near(box(row).height, U.row) || cs(row).fontSize !== U.textSize + "px" || cs(row).color !== rgb(danger ? U.deleteColor : U.textColor)) { out.push("메뉴 줄 높이 · 크기 · 색이 실측과 달라요(" + row.innerText + " " + cs(row).color + ")"); break; }
    }
    return out;
  }
  if (kind === "confirm") {
    const C = M.confirm, d = q("dialog[data-profile-confirm][open]");
    if (!d) return ["확인 창이 열리지 않았어요"];
    const r = box(d), buttons = [...d.querySelectorAll("[data-profile-confirm-button]")], text = d.querySelector("[data-profile-confirm-text]");
    const width = Math.min(C.width, W - 2 * M.scheduled.cardSide);
    if (!near(r.width, width) || !near(r.left + r.width / 2, W / 2) || cs(d).borderTopLeftRadius !== C.radius + "px" || cs(d).borderTopColor !== rgb(C.border) || cs(d).backgroundColor !== rgb(C.background)) out.push("확인 창 폭 " + r.width + " · " + cs(d).borderTopLeftRadius + " · " + cs(d).borderTopColor);
    if (cs(d, "::backdrop").backgroundColor !== "rgba(0, 0, 0, " + C.scrim + ")") out.push("확인 창 막 " + cs(d, "::backdrop").backgroundColor);
    if (!text || cs(text).color !== rgb(C.textColor) || cs(text).lineHeight !== C.textLine + "px" || !text.innerText.trim()) out.push("확인 창 글이 비었거나 색 · 줄 높이가 달라요");
    if (buttons.map((b) => b.getAttribute("data-profile-confirm-button")).join(",") !== C.buttons.join(",")) out.push("확인 창 단추 차례 " + buttons.map((b) => b.getAttribute("data-profile-confirm-button")).join(" · "));
    if (buttons.length > 1) {
      const [a, b] = buttons.map(box);
      if (!near(a.height, C.buttonHeight) || !near(b.height, C.buttonHeight) || !near(b.left - a.right, C.buttonGap, 1) || !near(a.top, b.top) || (text && !near(a.top - box(text).bottom, C.textToButtons, 1.5))) out.push("확인 창 단추 높이 " + a.height + " · 사이 " + (b.left - a.right));
      if (cs(buttons[0]).backgroundColor !== rgb(C.cancelBackground) || cs(buttons[0]).borderTopColor !== rgb(C.cancelBorder) || cs(buttons[0]).color !== rgb(C.cancelText) || cs(buttons[1]).backgroundColor !== rgb(C.deleteBackground)) out.push("확인 창 단추 색이 실측과 달라요");
    }
    return out;
  }
  if (kind === "run") {
    const R = M.run, lines = all("[data-profile-run-line]"), list = q("[data-profile-run-lines]"), title = q("[data-profile-run-title]");
    if (!lines.length || !list || !title) return ["회차 화면에 줄이 없어요"];
    const kinds = lines.map((l) => l.getAttribute("data-profile-run-line"));
    if (kinds[0] !== "start" || kinds.at(-1) !== "end" || kinds.slice(1, -1).some((k) => k !== "step")) out.push("회차 줄 차례 " + kinds.join(" · ") + " — 시작 → 한 일 → 걸린 때가 아니에요");
    if (!/^\d{4}년 \d{1,2}월 \d{1,2}일$/.test(title.innerText.trim())) out.push("회차 제목이 날짜가 아니에요(" + title.innerText + ")");
    if (!/(초|분|시간) 걸렸어요$|아직 하고 있어요$/.test(lines.at(-1).innerText.trim())) out.push("마지막 줄이 걸린 때가 아니에요(" + lines.at(-1).innerText + ")");
    for (const l of lines) {
      const color = l.getAttribute("data-profile-run-line") === "step" ? R.messageColor : R.systemColor;
      if (cs(l).color !== rgb(color) || !near(box(l).left, R.textLeft, 1.5)) { out.push("회차 줄 색 · 왼쪽 " + cs(l).color + " · " + box(l).left); break; }
    }
    for (let i = 1; i < lines.length; i += 1) if (!near(box(lines[i]).top - box(lines[i - 1]).bottom, R.lineGap, 1)) { out.push("회차 줄 사이 " + Math.round(box(lines[i]).top - box(lines[i - 1]).bottom)); break; }
    if (cs(list, "::before").backgroundColor !== rgb(R.connector)) out.push("회차 줄 잇는 선 색 " + cs(list, "::before").backgroundColor);
    return out;
  }
  if (kind === "calendar") {
    const K = M.calendar, cal = q("[data-talk-profile-calendar]"), tool = q("[data-talk-profile-tool=calendar]"), closeCircle = q("[data-talk-profile-tool-close]");
    if (!cal) return ["달력이 열리지 않았어요"];
    if (q("[data-talk-profile-section]")) out.push("달력이 열렸는데 묶음 제목이 남아 있어요");
    if (!tool || !closeCircle || !near(box(tool).width, K.closeTap) || !near(box(closeCircle).width, K.closeCircle, 0.6) || cs(closeCircle).backgroundColor !== rgb(K.closeBackground)) out.push("달력 닫기(회색 원 X) 크기 · 색이 실측과 달라요");
    const counted = all("[data-calendar-day]"), empty = all("[data-calendar-empty]");
    if (!counted.length) out.push("개수 있는 날이 하나도 단추가 아니에요");
    if (empty.some((el) => el.tagName === "BUTTON" || el.closest("button, a"))) out.push("개수 없는 날이 눌려요(실측: 개수 있는 날만)");
    for (const day of counted) {
      const small = day.querySelector("small");
      if (day.tagName !== "BUTTON" || !small || !(Number(small.innerText) >= 1) || !near(box(day).width, K.cell, 0.6)) { out.push("개수 있는 날 칸이 단추 · 개수 · 폭 " + K.cell + " 이 아니에요"); break; }
    }
    const today = q("[data-talk-profile-calendar] [data-today] > span");
    if (!today || !near(box(today).width, K.today, 0.6) || cs(today).backgroundColor !== "rgb(0, 0, 0)" || cs(today).color !== "rgb(255, 255, 255)") out.push("오늘 표시(검정 원 · 흰 글) 크기 · 색 " + (today ? cs(today).backgroundColor + " · " + cs(today).color : "없음"));
    const week = q("[data-talk-profile-calendar] p[aria-hidden]");
    if (!week || cs(week).color !== rgb(K.weekColor) || cs(week).borderBottomColor !== rgb(K.weekLine)) out.push("요일 줄 색 · 밑줄이 실측과 달라요");
    const grid = counted[0]?.parentElement;
    if (grid && box(grid).right > W + 0.5) out.push("달력이 화면 밖으로 나가요");
    return out;
  }
  if (kind === "dayFilter") {
    const f = q("[data-talk-profile-day-filter]");
    if (!f) return ["날을 골랐는데 그날 묶음이 없어요"];
    const head = f.querySelector("[data-memory-day]"), cards = [...f.querySelectorAll("[data-memory-card]")];
    if (!head || !/^\d{4}년 \d{1,2}월 \d{1,2}일/.test(head.innerText.trim())) out.push("그날 묶음 줄이 전체 날짜가 아니에요(" + (head && head.innerText) + ")");
    const count = head?.querySelector("[data-memory-count]")?.innerText.trim();
    if (count !== String(cards.length)) out.push("그날 개수 " + count + " ≠ 카드 " + cards.length);
    if (all("[data-memory-group]").length > 1) out.push("날을 골랐는데 다른 날 묶음이 남아 있어요");
    return out;
  }
  if (kind === "memoryEdit") {
    const E = M.memoryEdit, ed = q("[data-memory-editor]");
    if (!ed) return ["기억 고치는 화면이 열리지 않았어요"];
    const order = ["cancel", "delete", "save"].map((k) => [k, ed.querySelector("[data-memory-editor-" + k + "]")]).filter(([, el]) => el).sort((a, b) => box(a[1]).left - box(b[1]).left).map(([k]) => k);
    if (order.join(",") !== E.order.join(",")) out.push("머리 단추 차례 " + order.join(" · "));
    const del = ed.querySelector("[data-memory-editor-delete]"), save = ed.querySelector("[data-memory-editor-save]"), cancel = ed.querySelector("[data-memory-editor-cancel]");
    if (del && save && cancel) {
      if (!near(box(del).height, E.button) || !near(box(save).height, E.button) || !near(box(cancel).left, E.side) || !near(W - box(save).right, E.side) || !near(box(save).left - box(del).right, E.deleteToSave)) out.push("머리 단추 높이 · 자리가 실측과 달라요");
      if (cs(del).borderTopColor !== rgb(E.border) || cs(save).backgroundColor !== rgb(E.saveBackground)) out.push("머리 단추 테두리 · 저장 바탕이 실측과 달라요");
    }
    const title = ed.querySelector("input"), date = ed.querySelector("[data-memory-editor-date]");
    if (!title || !near(box(title).height, E.titleHeight) || cs(title).backgroundColor !== rgb(E.titleBackground)) out.push("제목 칸 높이 · 바탕이 실측과 달라요");
    if (!date || cs(date).color !== rgb(E.dateColor) || !date.innerText.trim()) out.push("날짜 줄이 비었거나 색이 달라요");
    return out;
  }
  return out;
}

export default async function profileTabs({ page, BASE, width, mobile, check, violations, sleep, shots = null }) {
  if (!mobile) return;
  const at = `${width}px · 프로필 3칸`;
  const flag = (line) => violations.push(`${at} · ${line}`);
  const look = async (kind, name) => { for (const line of await page.evaluate(measure, M, kind).catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`])) flag(`${name} · 실측: ${line}`); };
  const shot = async (name) => { if (!shots) return; await page.evaluate(`document.querySelector("nextjs-portal")?.remove()`).catch(() => {}); await page.screenshot({ path: `${shots}/${name}-${width}.png` }); };
  const path = () => page.evaluate(`location.pathname + location.search`).catch(() => "");
  // 누르고 동작 길(/api/talk/actions)의 답까지 기다린다 — 답 전에 화면을 옮기면 다음 검사가 옛 목록을 본다
  const act = async (click) => {
    const done = page.waitForResponse((res) => res.url().includes("/api/talk/actions") && res.request().method() === "POST", { timeout: 60000 }).catch(() => null);
    await page.evaluate(click); const res = await done; await sleep(400); return res?.ok() ?? false;
  };
  const confirmCard = async () => {
    await page.waitForSelector("[data-talk-card=schedule] [data-agent-choice-option=confirm]", { timeout: 90000 }).catch(() => {});
    return act(`[...document.querySelectorAll("[data-talk-card=schedule] [data-agent-choice-option=confirm]")].at(-1)?.click()`);
  };
  const say = async (text, expect = null) => {
    const before = await page.evaluate(`document.querySelectorAll("[data-talk-message=assistant]").length`).catch(() => 0);
    const input = await page.$("[data-talk-composer] textarea"); if (!input) { flag(`'${text}' — 입력창이 없어요`); return; }
    await input.click(); await input.type(text, { delay: 2 });
    await page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]").click()`);
    if (expect) await page.waitForFunction(`[...document.querySelectorAll("[data-talk-message=assistant]")].slice(${before}).some((el) => (${SEEN_TEXT})(el).includes(${JSON.stringify(expect)}))`, { timeout: 30000 }).catch(() => flag(`'${text}' 뒤에 '${expect}' 가 나오지 않았어요`));
  };
  const users = () => page.evaluate(`document.querySelectorAll("[data-talk-message=user]").length`).catch(() => 0);
  // 칸 고르기 — 화면이 살아난 뒤(하이드레이션)에야 눌린다 · 고른 칸이 바뀔 때까지 다시 누른다
  const pickTab = async (tab) => {
    for (let i = 0; i < 40; i += 1) {
      await page.evaluate(`document.querySelector("[data-talk-profile-tab=${tab}]")?.click()`); await sleep(300);
      if (await page.evaluate(`document.querySelector("[data-talk-profile-tab=${tab}]")?.getAttribute("aria-selected") === "true"`).catch(() => false)) return;
    }
  };
  // 프로필은 ☰ 메뉴 한 줄로 연다(머리줄 가운데 알약 없음 — 2026-12-05 사장님)
  // 대화 화면을 연 때의 손님 말풍선 수 — + 초안 · 고치기가 손님 말풍선을 더하지 않는지 견준다
  let lastUsers = 0;
  const openTalk = async () => {
    await page.goto(`${BASE}/plan/talk`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-talk-head] [data-talk-menu-button]", { timeout: 20000 }).catch(() => {});
    await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {}); await sleep(800);
    lastUsers = await users();
  };
  const openProfile = async (tab) => {
    await openTalk();
    for (let i = 0; i < 20 && !(await page.$("[data-talk-drawer] [data-talk-profile-link]")); i += 1) { await page.evaluate(`document.querySelector("[data-talk-head] [data-talk-menu-button]")?.click()`).catch(() => {}); await sleep(300); }
    await page.evaluate(`document.querySelector("[data-talk-drawer] [data-talk-profile-link]")?.click()`);
    await page.waitForSelector("[data-talk-profile='']", { timeout: 30000 }).catch(() => {});
    if (tab) await pickTab(tab);
  };
  const openDetail = async (id) => {
    await page.goto(`${BASE}/plan/talk/profile/schedule/${encodeURIComponent(id)}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-profile-schedule-detail]", { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(`!!document.querySelector("[data-profile-schedule-more]")`, { timeout: 10000 }).catch(() => {}); await sleep(600);
  };
  const openMenu = async () => {
    for (let i = 0; i < 20 && !(await page.$("[data-profile-schedule-menu]")); i += 1) { await page.evaluate(`document.querySelector("[data-profile-schedule-more]")?.click()`); await sleep(250); }
    return !!(await page.$("[data-profile-schedule-menu]"));
  };
  const menuKinds = () => page.evaluate(`[...document.querySelectorAll("[data-profile-schedule-menu] [role=menuitem]")].map(el => el.getAttribute("data-profile-schedule-menu-item"))`).catch(() => []);
  const confirmOpen = () => page.evaluate(`!!document.querySelector("dialog[data-profile-confirm][open]")`).catch(() => false);
  const scheduleRows = () => page.evaluate(`[...document.querySelectorAll("[data-profile-schedule]")].map(el => ({ id: el.getAttribute("data-profile-schedule"), name: el.querySelector("[data-profile-schedule-name]").innerText.trim(), line: el.querySelector("[data-profile-schedule-line]").innerText.trim(), group: el.closest("[data-profile-schedules] > div")?.querySelector("[data-profile-schedule-group]")?.getAttribute("data-profile-schedule-group") ?? null }))`).catch(() => []);

  // 합성 운영자로 들어가 AI 동의를 넣는다(가짜 AI)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`).catch(() => {});

  /* ── 한 일(첫 칸) ── */
  await openProfile(null);
  if (!(await page.$("[data-talk-profile]"))) { flag(`검사 못 함: ☰ 메뉴의 프로필 줄을 눌러도 프로필이 뜨지 않았어요(${(await path())})`); return; }
  const doneEmpty = !!(await page.$("[data-profile-done]"));
  if (doneEmpty) await look("done", "한 일(빈 화면)");
  await check(page, "프로필 · 한 일", width); await shot("01-한일");
  const head = await page.evaluate(`(() => { const s = document.querySelector("[data-talk-profile-share]"), p = document.querySelector("[data-talk-profile-edit]"); if (!s || !p) return null; const sb = s.getBoundingClientRect(), pb = p.getBoundingClientRect(); return { share: sb.width, right: innerWidth - sb.right, pen: pb.width, edit: p.getAttribute("href") }; })()`);
  if (!head || Math.abs(head.share - M.header.shareCircle) > 1 || Math.abs(head.right - M.header.shareRight) > 1 || Math.abs(head.pen - M.header.pen) > 1 || head.edit !== "/plan/my") flag(`머리 공유 원 · 로고 ✎ 가 실측 자리가 아니에요(${JSON.stringify(head)})`);

  /* ── 예약한 작업 ── */
  await pickTab("scheduled");
  if (await page.$("[data-talk-profile-panel=scheduled] [role=status]") && !(await page.$("[data-profile-schedules]"))) { await check(page, "프로필 · 예약(준비 중)", width); flag("예약 칸이 '준비 중'이에요 — 미리보기에 TALK_SCHEDULE_ENABLED=1 이 없어요"); return; }
  if (!(await page.$("[data-profile-schedule]"))) {
    // 예약이 없다 — 대화로 하나 만든다(가짜 AI 가 초안 → 확인 카드 [예약하기])
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
    await say("매일 오전 7시에 오늘 할 일 정리해 줘");
    if (!(await confirmCard())) flag("대화의 예약 확인 카드 [예약하기]가 확정되지 않았어요");
    await openProfile("scheduled");
  }
  await look("scheduled", "예약한 작업"); await check(page, "프로필 · 예약한 작업", width); await shot("02-예약한작업");
  // 스위치 — 끄면 멈춤 묶음으로 · 줄은 하는 때만 · 새로 열어도 꺼짐 · 다시 켠다
  const first = (await scheduleRows())[0];
  if (!first) { flag("예약 카드가 없어요"); return; }
  const switchOf = (id) => page.evaluate(`document.querySelector("[data-profile-schedule='${id}']")?.parentElement.querySelector("[data-profile-schedule-switch]")?.getAttribute("aria-checked")`);
  if (!(await act(`document.querySelector("[data-profile-schedule='${first.id}']")?.parentElement.querySelector("[data-profile-schedule-switch]")?.click()`)) || await switchOf(first.id) !== "false") flag("예약 스위치를 눌러도 꺼지지 않았어요");
  const pausedRow = (await scheduleRows()).find((row) => row.id === first.id);
  if (pausedRow?.group !== "paused" || /뒤 실행/.test(pausedRow?.line ?? "")) flag(`끈 예약이 멈춤 묶음 · 하는 때만 줄이 아니에요(${JSON.stringify(pausedRow)})`);
  await openProfile("scheduled");
  if (await switchOf(first.id) !== "false") flag("끈 예약 스위치가 새로 연 뒤에 남지 않았어요");
  await look("scheduled", "예약한 작업(멈춤)"); await shot("02-예약한작업-멈춤");
  await act(`document.querySelector("[data-profile-schedule='${first.id}']")?.parentElement.querySelector("[data-profile-schedule-switch]")?.click()`);
  if (await switchOf(first.id) !== "true") flag("다시 켠 예약 스위치가 켜지지 않았어요");
  // + 만들기 — 대화 입력창 초안만(보내지 않음)
  await page.evaluate(`document.querySelector("[data-talk-profile-tool=create]")?.click()`);
  await page.waitForFunction(`(document.querySelector("[data-talk-composer] textarea")?.value ?? "").trim().length > 0`, { timeout: 20000 }).catch(() => {});
  await sleep(1500);
  const draft = await page.evaluate(`document.querySelector("[data-talk-composer] textarea")?.value ?? ""`).catch(() => "");
  if (!draft.trim()) flag(`묶음 제목 옆 + 를 눌러도 대화 입력창에 초안이 없어요(${(await path())})`);
  if (M.scheduled.createDraftSends === false && (await users()) !== lastUsers) flag(`+ 초안이 저절로 보내졌어요(손님 말풍선 ${lastUsers} → ${(await users())} · 실측: 보내지 않음)`);
  await shot("03-만들기-초안");

  /* ── 상세 · ⋮ 메뉴 · 멈추기 ↔ 다시 켜기 ── */
  await openDetail(first.id);
  if (!(await page.$("[data-profile-schedule-detail]"))) { flag("예약 상세가 뜨지 않았어요"); return; }
  await look("detail", "예약 상세"); await check(page, "프로필 · 예약 상세", width); await shot("04-예약상세");
  if (!(await openMenu())) flag("⋮ 를 눌러도 메뉴가 열리지 않았어요");
  await look("menu", "⋮ 메뉴"); await shot("05-메뉴");
  const here = await path();
  if (!(await act(`document.querySelector("[data-profile-schedule-menu-item=pause]")?.click()`))) flag("메뉴 '멈추기' 가 저장되지 않았어요");
  await sleep(800);
  if (M.menu.pauseConfirms === false && await confirmOpen()) flag("멈추기에 확인 창이 떴어요(실측: 바로)");
  if (M.menu.pauseStaysOnDetail && (await path()) !== here) flag(`멈추기 뒤 상세를 떠났어요(${(await path())})`);
  await openMenu();
  if (!(await menuKinds()).includes("resume")) flag(`멈춘 뒤 메뉴 둘째 줄이 '다시 켜기' 가 아니에요(${(await menuKinds()).join(" · ")})`);
  await look("menu", "⋮ 메뉴(멈춘 뒤)"); await shot("05-메뉴-멈춘뒤");
  await page.keyboard.press("Escape").catch(() => {}); await sleep(200);
  await openProfile("scheduled");
  const afterPause = (await scheduleRows()).find((row) => row.id === first.id);
  if (afterPause?.group !== "paused") flag(`메뉴로 멈춘 예약이 목록의 멈춤 묶음에 없어요(${JSON.stringify(afterPause)})`);
  await openDetail(first.id); await openMenu();
  if (!(await act(`document.querySelector("[data-profile-schedule-menu-item=resume]")?.click()`))) flag("메뉴 '다시 켜기' 가 저장되지 않았어요");
  await sleep(800); await openMenu();
  if (!(await menuKinds()).includes("pause")) flag(`다시 켠 뒤 메뉴 둘째 줄이 '멈추기' 가 아니에요(${(await menuKinds()).join(" · ")})`);
  await page.keyboard.press("Escape").catch(() => {}); await sleep(200);

  /* ── 실행 기록 · 회차 · 한 일 ── */
  const ran = await page.evaluate(`fetch("/api/dev/synthetic-schedule-run", { method: "POST" }).then(r => r.ok).catch(() => false)`);
  if (!ran) flag("미리보기 예약 한 번 돌리기(/api/dev/synthetic-schedule-run)가 실패했어요");
  await openDetail(first.id);
  const runHref = await page.evaluate(`document.querySelector("[data-profile-run]")?.getAttribute("href") ?? null`);
  if (!runHref) flag("예약이 돈 뒤에도 상세에 실행 기록 줄이 없어요");
  else {
    await look("detail", "예약 상세(실행 기록)"); await shot("04-예약상세-실행기록");
    await page.goto(`${BASE}${runHref}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-profile-run-log]", { timeout: 20000 }).catch(() => {});
    await look("run", "회차"); await check(page, "프로필 · 회차", width); await shot("06-회차");
  }
  await openProfile(null);
  await look("doneList", "한 일(목록)"); await check(page, "프로필 · 한 일(목록)", width); await shot("01-한일-목록");

  /* ── 고치기 → 대화 ── */
  await openTalk();
  const chatUsers = lastUsers;
  await openDetail(first.id); await openMenu();
  await page.evaluate(`document.querySelector("[data-profile-schedule-menu-item=edit]")?.click()`);
  await page.waitForFunction(`[...document.querySelectorAll("[data-talk-message=assistant]")].some((el) => (${SEEN_TEXT})(el).includes(${JSON.stringify(EDIT_FIRST)}))`, { timeout: 60000 }).catch(() => {});
  const edit = await page.evaluate(`(() => { const el = [...document.querySelectorAll("[data-talk-message=assistant]")].reverse().find((el) => (${SEEN_TEXT})(el).includes(${JSON.stringify(EDIT_FIRST)})); return el ? { bubbles: el.querySelectorAll("[data-talk-bubble]").length, last: (${SEEN_TEXT})([...el.querySelectorAll("[data-talk-bubble]")].at(-1)).trim(), users: document.querySelectorAll("[data-talk-message=user]").length, url: location.pathname + location.search } : null; })()`);
  if (!edit) { flag(`고치기를 눌러도 대화에 AI 의 먼저 말이 없어요(${(await path())})`); return; }
  if (edit.bubbles !== M.edit.bubbles) flag(`고치기 먼저 말이 말풍선 ${edit.bubbles}개(실측 ${M.edit.bubbles})`);
  if (!/\?$/.test(edit.last)) flag(`고치기 둘째 말풍선이 묻는 말이 아니에요(${edit.last})`);
  if (M.edit.userBubble === false && edit.users !== chatUsers) flag("고치기에 손님 말풍선이 생겼어요(실측: 없음)");
  if (/schedule-edit/.test(edit.url)) flag(`고치기 열쇠가 주소에 남았어요(${edit.url})`);
  await check(page, "자율 채팅(고치기 먼저 말)", width); await shot("07-고치기-먼저말");
  await say("매일 오전 8시에 해 줘");
  if (!(await confirmCard())) flag("고친 예약의 [예약하기]가 확정되지 않았어요");
  await openProfile("scheduled");
  const edited = (await scheduleRows()).filter((row) => row.name === first.name);
  if (edited.length !== 1 || !/^매일 오전 8:00/.test(edited[0]?.line ?? "")) flag(`고친 뒤 '${first.name}' 이 하나 · '매일 오전 8:00' 이 아니에요(${JSON.stringify(edited)})`);
  await shot("02-예약한작업-고친뒤");

  /* ── 지우기 — 확인 창 ── */
  const target = edited[0] ?? first;
  await openDetail(target.id); await openMenu();
  await page.evaluate(`document.querySelector("[data-profile-schedule-menu-item=delete]")?.click()`); await sleep(400);
  if (!(await confirmOpen())) flag("메뉴 '지우기' 를 눌러도 확인 창이 뜨지 않았어요");
  else {
    await look("confirm", "지우기 확인 창"); await check(page, "프로필 · 지우기 확인 창", width); await shot("08-지우기-확인창");
    await page.evaluate(`document.querySelector("dialog[data-profile-confirm][open] [data-profile-confirm-button=cancel]")?.click()`); await sleep(400);
    if (await confirmOpen() || !(await page.$(`[data-profile-schedule-detail='${target.id}']`))) flag("확인 창 [취소] 뒤에 창이 남았거나 상세를 떠났어요");
    await openMenu();
    await page.evaluate(`document.querySelector("[data-profile-schedule-menu-item=delete]")?.click()`); await sleep(400);
    if (!(await act(`document.querySelector("dialog[data-profile-confirm][open] [data-profile-confirm-button=delete]")?.click()`))) flag("확인 창 [지우기]가 저장되지 않았어요");
    await page.waitForFunction(`location.pathname === "/plan/talk/profile"`, { timeout: 20000 }).catch(() => {});
    await sleep(600);
    if (!/^\/plan\/talk\/profile\?tab=scheduled/.test(await path())) flag(`지운 뒤 예약 목록으로 가지 않았어요(${(await path())})`);
    if ((await scheduleRows()).some((row) => row.id === target.id)) flag("지운 예약이 목록에 남아 있어요");
  }

  /* ── 기억 — 달력 · 날 고르기 · 고치기 · 지우기 ── */
  const word = `봄비노트${width}`;
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-talk-composer] textarea", { timeout: 20000 }).catch(() => {});
  await say(`${word} 기억해`, "기억해 둘게요");
  await openProfile("memory");
  await page.waitForSelector("[data-talk-profile] [data-memory-card]", { timeout: 20000 }).catch(() => {});
  await shot("09-기억");
  await page.evaluate(`document.querySelector("[data-talk-profile-tool=calendar]")?.click()`);
  await page.waitForSelector("[data-talk-profile-calendar] [data-calendar-day]", { timeout: 20000 }).catch(() => {});
  await look("calendar", "달력"); await check(page, "프로필 · 달력", width); await shot("10-달력");
  const day = await page.evaluate(`document.querySelector("[data-talk-profile-calendar] [data-today][data-calendar-day]")?.getAttribute("data-calendar-day") ?? null`);
  if (!day) flag("방금 적은 기억이 있는데 오늘 칸이 단추가 아니에요");
  else {
    await page.evaluate(`document.querySelector("[data-talk-profile-calendar] [data-calendar-day='${day}']")?.click()`);
    await page.waitForSelector(`[data-talk-profile-day-filter='${day}'] [data-memory-count]`, { timeout: 20000 }).catch(() => {});
    await look("dayFilter", "그날 기억"); await check(page, "프로필 · 그날 기억", width); await shot("11-그날기억");
    const titles = await page.evaluate(`[...document.querySelectorAll("[data-talk-profile-day-filter] [data-memory-title]")].map(el => el.innerText.trim())`);
    if (!titles.includes(word)) flag(`그날 기억에 방금 적은 '${word}' 가 없어요`);
    await page.evaluate(`document.querySelector("[data-talk-profile-tool=calendar]")?.click()`); await sleep(500);
    if (await page.$("[data-talk-profile-day-filter], [data-talk-profile-calendar]") || !(await page.$("[data-talk-profile-section]"))) flag("닫기를 눌러도 전체 기억으로 돌아오지 않았어요");
  }
  await page.evaluate((title) => [...document.querySelectorAll("[data-memory-card]")].find((el) => el.querySelector("[data-memory-title]")?.innerText.trim() === title)?.click(), word);
  await page.waitForSelector("[data-talk-memory] [data-memory-edit]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-memory-edit]"))) { flag("기억 상세에 ✎ 가 없어요"); return; }
  for (let i = 0; i < 20 && !(await page.$("[data-memory-editor]")); i += 1) { await page.evaluate(`document.querySelector("[data-memory-edit]")?.click()`); await sleep(250); }
  await look("memoryEdit", "기억 고치기"); await check(page, "프로필 · 기억 고치기", width); await shot("12-기억고치기");
  await page.evaluate(`document.querySelector("[data-memory-editor-delete]")?.click()`); await sleep(400);
  if (!(await confirmOpen())) flag("기억 고치기의 지우기를 눌러도 확인 창이 뜨지 않았어요");
  else {
    await look("confirm", "기억 지우기 확인 창"); await shot("13-기억지우기-확인창");
    await page.evaluate(`document.querySelector("dialog[data-profile-confirm][open] [data-profile-confirm-button=cancel]")?.click()`); await sleep(400);
    if (await confirmOpen() || !(await page.$("[data-memory-editor]"))) flag("기억 확인 창 [취소] 뒤에 창이 남았거나 고치는 화면이 닫혔어요");
    await page.evaluate(`document.querySelector("[data-memory-editor-delete]")?.click()`); await sleep(400);
    const removed = page.waitForResponse((res) => res.url().includes("/api/talk/memories/") && res.request().method() === "DELETE", { timeout: 30000 }).catch(() => null);
    await page.evaluate(`document.querySelector("dialog[data-profile-confirm][open] [data-profile-confirm-button=delete]")?.click()`);
    if (!(await removed)?.ok()) flag("기억 확인 창 [지우기]가 저장되지 않았어요");
    await page.waitForFunction(`location.pathname === "/plan/talk/profile"`, { timeout: 20000 }).catch(() => {});
    await sleep(800);
    if (!/^\/plan\/talk\/profile\?tab=memory/.test(await path())) flag(`기억을 지운 뒤 기억 칸으로 가지 않았어요(${(await path())})`);
    const left = await page.evaluate(`[...document.querySelectorAll("[data-memory-card] [data-memory-title]")].map(el => el.innerText.trim())`).catch(() => []);
    if (left.includes(word)) flag(`지운 기억 '${word}' 이 남아 있어요`);
  }
}

// 혼자 돌리기 — 375 · 412 를 본다. 캡처 폴더를 주면 장면마다 저장
if (import.meta.url === `file://${process.argv[1]}`) {
  const BASE = (process.argv[2] ?? "http://127.0.0.1:60207").replace(/\/$/, ""), shots = process.argv[3] ?? null;
  const puppeteer = (await import("puppeteer-core")).default;
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
  const violations = [], sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const check = async (page, name, width) => { const wide = await page.evaluate(`document.documentElement.scrollWidth - innerWidth`); if (wide > 0) violations.push(`${width}px · ${name} · 가로 넘침 ${wide}`); };
  const SIZES = [[375, 812], [412, 915]];
  // 혼자 돌릴 때는 휴대폰 폭만 보므로 휴대폰 틀(iframe)이 없다 — 공통 고리의 inPhoneFrame 과 같은 모양(page.top = 맨 위 창)으로만 감싼다
  const inPhoneFrame = (top) => new Proxy(top, { get(target, key) { if (key === "top") return target; const value = target[key]; return typeof value === "function" ? value.bind(target) : value; } });
  try {
    for (const [width, height] of SIZES) {
      const context = await browser.createBrowserContext(), page = inPhoneFrame(await context.newPage());
      await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
      await page.setViewport({ width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await profileTabs({ page, BASE, width, mobile: true, check, violations, sleep, shots });
      await context.close();
    }
  } finally { await browser.close(); }
  if (violations.length) { console.error(`프로필 3칸 위반 ${violations.length}개:\n  ${violations.join("\n  ")}`); process.exit(1); }
  console.log("ui-rules profile-tabs: 프로필 3칸 실측 · 넘침 위반 없음");
}
