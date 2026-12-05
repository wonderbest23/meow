/*
 * 표가 이끄는 화면 규칙 — 실측 표(lib/measured/registry.json)에서 where 가 적힌 줄을 모두 실제 크롬에서 잰다(2026-12-05 감사 ④-6).
 *   where: { route, selector, css, width? }
 *     route     연 주소(/plan · /dev 는 합성 운영자 syn-1 로 들어간다. 모든 화면에 소개 화면 시험 쿠키 syn_intro=1)
 *     selector  CSS 선택자. '@이름' 은 CSS 모듈 클래스 이름(빌드가 붙이는 꼬리표와 상관없이) — 예: "@heroTitle", "[data-intro-site] @pill"
 *     css       계산된 CSS 속성(font-size · color …) 또는 특별한 값
 *                 width · height · left       상자(getBoundingClientRect)
 *                 line-height/font-size       줄높이 ÷ 글자 크기(비율)
 *                 lines                       줄 수(높이 ÷ 줄높이, 반올림)
 *                 text · count                글(앞뒤 빈칸 없이) · 선택자에 맞는 개수(앞쪽 부모 선택자가 화면에 없으면 0 이 아니라 '없음'으로 떨어진다)
 *     width     잴 폭(없으면 375 · 412 · 1440 셋 다). 휴대폰 폭은 폴더 규칙의 375 창에서, 1440 은 1440 창에서 잰다
 *   견주기와 허용 오차(±1px)는 lib/measured/index.mjs 의 compareMeasured · TOLERANCE 한 곳.
 *   정본이 따로 있는 줄(supersededBy) · 아직 안 잰 줄(unmeasured) · 일부러 다른 줄(intended)은 재지 않는다.
 *   알려진 불일치(scripts/measured/known-mismatches.json — 정본이지만 아직 코드가 다른 줄)는 재서 '알려진 불일치'로 알리고 통과시킨다 —
 *   단 잰 값이 목록의 code(CI 에서 실제로 잰 값)와 같을 때만(같은 compareMeasured · TOLERANCE). code 에서도 벗어나면 떨어진다(표와 다르기만 하면 통과하던 구멍 — #684 리뷰).
 *   고쳐서 맞으면 그 줄이 목록에 남아 있다고 떨어진다(목록은 줄기만 한다). 판정은 knownMismatchVerdict 한 곳.
 * 새 화면을 만들면 표 줄에 where 를 적는다 — 이 파일은 고치지 않는다.
 */
import { readFileSync } from "node:fs";
import { compareMeasured, MEASURE_WIDTHS, whereEntries } from "../../lib/measured/index.mjs";

export const KNOWN_MISMATCHES = JSON.parse(readFileSync(new URL("../measured/known-mismatches.json", import.meta.url), "utf8")).rows;

export const REGISTRY_WIDTHS = MEASURE_WIDTHS;

/** 알려진 불일치 줄 판정 — fixed(표와 맞음 → 목록에서 지운다) · drift(표와도 기록한 code 와도 다름 → 떨어진다) · known(기록한 code 그대로 → 알리고 통과) */
export function knownMismatchVerdict(e, got, row) {
  const table = compareMeasured(e, got);
  if (table.ok) return { kind: "fixed", table };
  // code 는 CI 에서 실제로 잰 값 — 범위(range)가 아니라 그 값 하나에 같은 오차(TOLERANCE)로 견준다
  const { range: _range, ...rest } = e;
  const code = compareMeasured({ ...rest, value: row.code }, got);
  return { kind: code.ok ? "known" : "drift", table, code };
}

/** '@이름' → CSS 모듈 클래스(이름 끝이 '__이름' 인 클래스) */
export function cssSelector(selector) {
  return selector.replace(/@([A-Za-z][\w-]*)/g, (_, name) => `:is([class$="__${name}"],[class*="__${name} "])`);
}

/** 선택자의 부모 쪽(맨 끝 조각을 뺀 앞) — 'A B' → 'A', 조각이 하나면 null. 괄호 · 따옴표 안 빈칸은 나누지 않는다 */
export function parentSelector(selector) {
  let depth = 0, quote = "", cut = -1;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (c === " " && depth === 0) cut = i;
  }
  return cut === -1 ? null : selector.slice(0, cut).trim();
}

/** 폭 하나에서 잴 줄을 주소별로 묶는다 */
export function plan(entries, width) {
  const byRoute = new Map();
  for (const e of entries) {
    const widths = e.where.width ?? REGISTRY_WIDTHS;
    if (!widths.includes(width)) continue;
    byRoute.set(e.where.route, [...(byRoute.get(e.where.route) ?? []), e]);
  }
  return byRoute;
}

/* 화면 안에서 돈다 — 줄마다 잰 값(못 찾으면 null) */
export const MEASURE = (rows) => rows.map(({ id, selector, parent, css }) => {
  const els = [...document.querySelectorAll(selector)];
  if (css === "count") return { id, got: parent && !document.querySelector(parent) ? null : els.length };
  const el = els[0];
  if (!el) return { id, got: null };
  const s = getComputedStyle(el), r = el.getBoundingClientRect();
  if (css === "width") return { id, got: Math.round(r.width * 10) / 10 };
  if (css === "height") return { id, got: Math.round(r.height * 10) / 10 };
  if (css === "left") return { id, got: Math.round(r.left * 10) / 10 };
  // 글은 눈에 보이는 것만 — 화면 읽기 전용 글(1px 로 잘라 숨김 · '(새 창)' 같은 것)과 숨긴 요소는 뺀다(2026-12-05 감사 ⑨: textContent 가 숨은 글까지 읽었다)
  if (css === "text") {
    const hidden = (node) => { for (let e = node; e && e !== el.parentElement; e = e.parentElement) { const st = getComputedStyle(e), b = e.getBoundingClientRect(); if (st.display === "none" || st.visibility === "hidden" || ([0, 1].includes(Math.round(b.width)) && [0, 1].includes(Math.round(b.height))) || /inset\(50%\)|rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)/.test(st.clipPath + " " + st.clip)) return true; } return false; };
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = "";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!hidden(n.parentElement)) text += n.nodeValue;
    return { id, got: text.replace(/\s+/g, " ").trim() };
  }
  if (css === "line-height/font-size") return { id, got: Math.round(parseFloat(s.lineHeight) / parseFloat(s.fontSize) * 1000) / 1000 };
  if (css === "lines") return { id, got: Math.round(r.height / parseFloat(s.lineHeight)) };
  return { id, got: s.getPropertyValue(css) };
});

async function open(page, BASE, route, sleep) {
  const top = page.top ?? page;
  await top.setCookie({ name: "syn_intro", value: "1", url: BASE }).catch(() => {});
  if (/^\/(plan|dev)\b/.test(route)) await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent(route)}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  else await page.goto(`${BASE}${route}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await sleep(1200);
}

export default async function registryDriven({ page, BASE, mobile, violations, sleep }) {
  // 폴더 시험(ui-rules-folder.test.ts)의 가짜 창은 건너뛴다
  if (typeof page.setViewport !== "function" || typeof page.waitForSelector !== "function") return;
  const entries = whereEntries();
  const phone = (w) => w !== REGISTRY_WIDTHS[2]; // 375 · 412 = 휴대폰, 1440 = 넓은 화면
  const widths = REGISTRY_WIDTHS.filter((w) => phone(w) === mobile);
  let measured = 0, known = 0;
  for (const w of widths) {
    await page.setViewport({ width: w, height: phone(w) ? 812 : 900, isMobile: phone(w), hasTouch: phone(w) });
    for (const [route, rows] of plan(entries, w)) {
      await open(page, BASE, route, sleep);
      const got = await page.evaluate(MEASURE, rows.map((e) => { const parent = parentSelector(e.where.selector); return { id: e.id, selector: cssSelector(e.where.selector), parent: parent && cssSelector(parent), css: e.where.css }; })).catch((error) => rows.map((e) => ({ id: e.id, got: null, error: String(error?.message ?? error).slice(0, 80) })));
      for (const { id, got: value } of got) {
        const e = rows.find((row) => row.id === id);
        const result = compareMeasured(e, value);
        measured++;
        if (KNOWN_MISMATCHES[id]) {
          const verdict = knownMismatchVerdict(e, value, KNOWN_MISMATCHES[id]);
          if (verdict.kind === "fixed") violations.push(`${w}px · 실측 표 ${id} 가 이제 맞아요 — scripts/measured/known-mismatches.json 에서 지워요(알려진 불일치 목록은 줄기만 한다)`);
          else if (verdict.kind === "drift") violations.push(`${w}px · 실측 표 ${id}(${route} ${e.where.selector} ${e.where.css}) = ${JSON.stringify(verdict.code.got)} — 알려진 불일치로 적어 둔 code ${JSON.stringify(KNOWN_MISMATCHES[id].code)} 에서도 벗어났어요(표 값 ${JSON.stringify(result.want)}). 코드가 움직였으면 표 값으로 고치거나, 그대로 둘 까닭이 있으면 code 를 잰 값으로 고쳐요`);
          else { known++; console.log(`  알려진 불일치 ${w}px · ${id} = ${JSON.stringify(result.got)} — 표 값 ${JSON.stringify(result.want)} · 적어 둔 code ${JSON.stringify(KNOWN_MISMATCHES[id].code)} 그대로 · ${KNOWN_MISMATCHES[id].fixIn}`); }
          continue;
        }
        if (!result.ok) violations.push(`${w}px · 실측 표 ${id}(${route} ${e.where.selector} ${e.where.css}) = ${JSON.stringify(result.got)} — 표 값 ${JSON.stringify(result.want)}(출처 ${e.source.doc} §${e.source.section ?? ""})`);
      }
    }
  }
  console.log(`표가 이끄는 화면 규칙(registry-driven): ${widths.join(" · ")}px 에서 ${measured}번 견줌 · 알려진 불일치 ${known}`);
}
