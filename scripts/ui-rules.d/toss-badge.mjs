/*
 * 토스식 배지 · 목록 줄(2026-12-12 사장님: 지금 표는 "너무 AI 기본 디자인" → 토스식 대비 그림 승인, "채팅창에서 일어나는 모든 형태에서") — 단위 규칙 scripts/rule-toss-badge.test.ts.
 *   장면: /dev/talk-cards 의 카드 모두 + 카드 종류 표(data/talk/card-text.json kinds)의 장면 모두. 휴대폰 폭 375 · 320.
 *   ① 카드 안 상태 · 종류 표(제목 옆 [data-card-tag] · 서명 [data-sign-tag] · 픽 [data-talk-compare-pick] · 서류 줄 [data-work-badge])는 모두 대화 배지 [data-talk-badge] — 종류는 표의 넷 중 하나
 *   ② 배지는 알약이 아니다(계산된 모서리 × 2 < 높이) · 모서리 · 글자 크기 · 굵기가 표(lib/look/ours.json badge) 값 · 바탕 · 글자 색이 그 종류의 표 색
 *   ③ 글자 대 바탕 대비 4.5:1 이상
 *   ④ 카드 안 어느 글자 · 바탕에도 살구 · 주황 색이 없다(예전 서류 줄 '올려 주세요')
 *   ⑤ 누를 수 있는 서류 줄(summary)은 끝에 옅은 꺾쇠가 보인다
 *   ⑥ 종류 표(kinds)의 장면이 모두 화면에 있다
 */
import { readFileSync } from "node:fs";

const OURS = JSON.parse(readFileSync(new URL("../../lib/look/ours.json", import.meta.url), "utf8"));
const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
const HOSTS = "[data-card-fixture],[data-rest-fixture],[data-pick-fixture],[data-compare-fixture],[data-table-fixture],[data-kind-fixture]";
const SCENES = Object.entries(TABLE.kinds).flatMap(([kind, list]) => list.map((scene) => { const [attr, value = ""] = scene.split(":"); return { kind, scene, selector: `[data-${attr}-fixture="${value}"]` }; }));

function measure([hostSelector, badge, scenes, cancel]) {
  const out = [];
  const rgb = (text) => { const m = /rgba?\(([^)]+)\)/.exec(text ?? ""); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const hex = (c) => `#${[c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  const lum = (c) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const hsl = (c) => { const r = c.r / 255, g = c.g / 255, b = c.b / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2; if (!d) return { h: 0, s: 0 }; const s = d / (1 - Math.abs(2 * l - 1)); const h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4); return { h: (h + 360) % 360, s }; };
  const orange = (c) => { if (!c || c.a < 0.05) return false; const { h, s } = hsl(c); return s > 0.25 && h >= 15 && h <= 50; };
  const roots = [...document.querySelectorAll(hostSelector)];
  let badges = 0, chevrons = 0;
  for (const root of roots) {
    const key = [...root.attributes].find((a) => /^data-\w+-fixture$/.test(a.name));
    const name = key ? `${key.name.slice(5, -8)}:${key.value || "main"}` : "?";
    for (const tag of root.querySelectorAll("[data-card-tag],[data-sign-tag],[data-talk-compare-pick],[data-work-badge]")) {
      if (!tag.matches("[data-talk-badge]")) out.push(`${name}: 표 '${tag.textContent.trim()}'가 대화 배지가 아니에요(카드마다 만든 표)`);
    }
    for (const el of root.querySelectorAll("[data-talk-badge]")) {
      const box = el.getBoundingClientRect(); if (box.height < 4) continue;
      badges++;
      const label = el.textContent.trim(), tone = el.getAttribute("data-talk-badge"), cs = getComputedStyle(el);
      const want = badge.tones[tone];
      if (!want) { out.push(`${name}: 배지 '${label}'의 종류 '${tone}'가 표의 네 종류가 아니에요`); continue; }
      const radius = parseFloat(cs.borderTopLeftRadius);
      if (radius * 2 >= box.height) out.push(`${name}: 배지 '${label}'가 알약이에요(모서리 ${radius} · 높이 ${box.height.toFixed(1)})`);
      if (cs.borderTopLeftRadius !== badge.vars["--badge-radius"]) out.push(`${name}: 배지 '${label}' 모서리 ${cs.borderTopLeftRadius} ≠ 표 ${badge.vars["--badge-radius"]}`);
      if (cs.fontSize !== badge.vars["--badge-size"]) out.push(`${name}: 배지 '${label}' 글자 ${cs.fontSize} ≠ 표 ${badge.vars["--badge-size"]}`);
      if (cs.fontWeight !== badge.vars["--badge-weight"]) out.push(`${name}: 배지 '${label}' 굵기 ${cs.fontWeight} ≠ 표 ${badge.vars["--badge-weight"]}`);
      const bg = rgb(cs.backgroundColor), fg = rgb(cs.color);
      if (!bg || !fg || hex(bg) !== want.bg.toUpperCase() || hex(fg) !== want.fg.toUpperCase()) out.push(`${name}: 배지 '${label}' 색 ${bg && hex(bg)} / ${fg && hex(fg)} ≠ 표 ${tone} ${want.bg} / ${want.fg}`);
      else if (ratio(bg, fg) < 4.5) out.push(`${name}: 배지 '${label}' 대비 ${ratio(bg, fg).toFixed(2)} < 4.5`);
      // ③-2 회색 배지는 놓인 카드 바탕(흰 · 회색 카드)과 밝기가 달라 보여야 한다 — 회색 카드 위 회색 배지가 그냥 글처럼 보이던 것(2026-12-12 서버 브라우저 끝 카드 '완료')
      if (bg && hsl(bg).s < 0.2) {
        let host = el.parentElement, under = null;
        while (host && !under) { const c = rgb(getComputedStyle(host).backgroundColor); if (c && c.a > 0.9) under = c; host = host.parentElement; }
        if (under && ratio(bg, under) < 1.05) out.push(`${name}: 회색 배지 '${label}' 바탕 ${hex(bg)}이 카드 바탕 ${hex(under)}과 구별되지 않아요(밝기 비 ${ratio(bg, under).toFixed(3)} < 1.05)`);
      }
    }
    for (const el of root.querySelectorAll("*")) {
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      const cs = getComputedStyle(el);
      if (orange(rgb(cs.backgroundColor))) out.push(`${name}: 살구 · 주황 바탕 ${hex(rgb(cs.backgroundColor))} ('${(el.textContent ?? "").trim().slice(0, 20)}')`);
      if ((el.textContent ?? "").trim() && orange(rgb(cs.color)) && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())) out.push(`${name}: 살구 · 주황 글자 ${hex(rgb(cs.color))} ('${el.textContent.trim().slice(0, 20)}')`);
    }
    for (const summary of root.querySelectorAll("[data-work-row] > summary")) {
      const chevron = summary.querySelector("[data-row-chevron]"); const b = chevron?.getBoundingClientRect(), s = summary.getBoundingClientRect();
      if (!chevron || !b || b.width < 8) out.push(`${name}: 누를 수 있는 서류 줄에 꺾쇠가 없어요`);
      else { chevrons++; if (b.right < s.right - 24) out.push(`${name}: 꺾쇠가 줄 끝이 아니에요`); }
    }
  }
  // ⑥ 승인 카드 단추 줄의 [취소] 글은 빨강이 아니라 표 회색(2026-12-12 사장님 결정 D2) — 같은 단추 줄을 쓰는 카드(승인 · 사업계획서 만들기 · 연결 필요 · 문자 · 서명)를 class 로 모두 찾는다
  let cancels = 0;
  const probe = document.querySelector("button[data-agent-answer=decline]");
  const cls = probe && [...probe.classList].find((c) => /(^|_)no(_|$)/.test(c));
  if (!cls) out.push("승인 카드 [취소] 단추를 찾지 못했어요");
  for (const el of cls ? document.querySelectorAll(`button.${CSS.escape(cls)}`) : []) {
    const r = el.getBoundingClientRect(); if (r.height < 8) continue;
    cancels++;
    const cs = getComputedStyle(el), fg = rgb(cs.color), bg = rgb(cs.backgroundColor), label = el.textContent.trim();
    const state = el.hasAttribute("data-chosen") ? "--approval-cancel-chosen" : el.disabled ? "--approval-cancel-idle" : "--approval-cancel";
    if (!fg || hex(fg) !== cancel[state].toUpperCase()) out.push(`[취소] '${label}' 글자 ${fg && hex(fg)} ≠ 표 ${state} ${cancel[state]}`);
    else { const { h, s } = hsl(fg); if (s > 0.3 && (h < 20 || h > 340)) out.push(`[취소] '${label}' 글자가 빨강 ${hex(fg)}`); }
    if (state !== "--approval-cancel-chosen" && fg && bg && bg.a > 0.9 && ratio(fg, bg) < 4.5) out.push(`[취소] '${label}' 대비 ${ratio(fg, bg).toFixed(2)} < 4.5`);
  }
  let shown = 0;
  for (const { kind, scene, selector } of scenes) { const host = document.querySelector(selector); const r = host?.getBoundingClientRect(); if (!host || !r || r.height < 8) out.push(`카드 종류 '${kind}' 장면 ${scene}이 화면에 없어요`); else shown++; }
  return { out, roots: roots.length, badges, chevrons, shown, cancels };
}

export default async function tossBadge({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 토스식 배지 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-pick-fixture=sheet]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 장면이 없어요"); continue; }
    await sleep(300);
    const seen = await page.evaluate(measure, [HOSTS, OURS.badge, SCENES, OURS.approvalCancel.vars]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], roots: 0, badges: 0, chevrons: 0, shown: 0, cancels: 0 }));
    for (const line of seen.out) bad(line);
    // 장면 · 배지 · 꺾쇠 수가 줄면 검사가 빈 것 — 카드 45 이상 · 배지(제목 옆 · 픽 · 서명 · 서류 줄) 12 이상 · 서류 줄 꺾쇠 3 이상 · 종류 장면 모두
    if (seen.roots < 45 || seen.badges < 12 || seen.chevrons < 3 || seen.cancels < 3 || seen.shown !== SCENES.length) bad(`검사 못 함: 카드 ${seen.roots} · 배지 ${seen.badges} · 꺾쇠 ${seen.chevrons} · 취소 단추 ${seen.cancels} · 종류 장면 ${seen.shown}/${SCENES.length}`);
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
