/*
 * 표가 이끄는 화면 규칙 — 실측 표(lib/measured/registry.json)에서 where 가 적힌 줄을 모두 실제 크롬에서 잰다(2026-12-05 감사 ④-6).
 *   where: { route, selector, css, width? }
 *     route     연 주소(/plan · /dev 는 합성 운영자 syn-1 로 들어간다. 모든 화면에 소개 화면 시험 쿠키 syn_intro=1)
 *     selector  CSS 선택자. '@이름' 은 CSS 모듈 클래스 이름(빌드가 붙이는 꼬리표와 상관없이) — 예: "@heroTitle", "[data-intro-site] @pill"
 *     css       계산된 CSS 속성(font-size · color …) 또는 특별한 값
 *                 width · height · left       상자(getBoundingClientRect)
 *                 line-height/font-size       줄높이 ÷ 글자 크기(비율)
 *                 lines                       줄 수(높이 ÷ 줄높이, 반올림)
 *                 text · count                글(앞뒤 빈칸 없이) · 선택자에 맞는 개수
 *     width     잴 폭(없으면 375 · 412 · 1440 셋 다). 휴대폰 폭은 폴더 규칙의 375 창에서, 1440 은 1440 창에서 잰다
 *   견주기와 허용 오차(±1px)는 lib/measured/index.mjs 의 compareMeasured · TOLERANCE 한 곳.
 *   정본이 따로 있는 줄(supersededBy) · 아직 안 잰 줄(unmeasured) · 일부러 다른 줄(intended)은 재지 않는다.
 * 새 화면을 만들면 표 줄에 where 를 적는다 — 이 파일은 고치지 않는다.
 */
import { compareMeasured, whereEntries } from "../../lib/measured/index.mjs";

export const REGISTRY_WIDTHS = [375, 412, 1440];

/** '@이름' → CSS 모듈 클래스(이름 끝이 '__이름' 인 클래스) */
export function cssSelector(selector) {
  return selector.replace(/@([A-Za-z][\w-]*)/g, (_, name) => `:is([class$="__${name}"],[class*="__${name} "])`);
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
export const MEASURE = (rows) => rows.map(({ id, selector, css }) => {
  const els = [...document.querySelectorAll(selector)];
  if (css === "count") return { id, got: els.length };
  const el = els[0];
  if (!el) return { id, got: null };
  const s = getComputedStyle(el), r = el.getBoundingClientRect();
  if (css === "width") return { id, got: Math.round(r.width * 10) / 10 };
  if (css === "height") return { id, got: Math.round(r.height * 10) / 10 };
  if (css === "left") return { id, got: Math.round(r.left * 10) / 10 };
  if (css === "text") return { id, got: (el.textContent || "").replace(/\s+/g, " ").trim() };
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
  const widths = mobile ? REGISTRY_WIDTHS.filter((w) => w < 800) : REGISTRY_WIDTHS.filter((w) => w >= 800); // 범위: 휴대폰 · PC 폭 가르기
  let measured = 0;
  for (const w of widths) {
    await page.setViewport({ width: w, height: w >= 800 ? 900 : 812, isMobile: w < 800, hasTouch: w < 800 }); // 범위: 휴대폰 · PC 폭 가르기
    for (const [route, rows] of plan(entries, w)) {
      await open(page, BASE, route, sleep);
      const got = await page.evaluate(MEASURE, rows.map((e) => ({ id: e.id, selector: cssSelector(e.where.selector), css: e.where.css }))).catch((error) => rows.map((e) => ({ id: e.id, got: null, error: String(error?.message ?? error).slice(0, 80) })));
      for (const { id, got: value } of got) {
        const e = rows.find((row) => row.id === id);
        const result = compareMeasured(e, value);
        measured++;
        if (!result.ok) violations.push(`${w}px · 실측 표 ${id}(${route} ${e.where.selector} ${e.where.css}) = ${JSON.stringify(result.got)} — 표 값 ${JSON.stringify(result.want)}(출처 ${e.source.doc} §${e.source.section ?? ""})`);
      }
    }
  }
  console.log(`표가 이끄는 화면 규칙(registry-driven): ${widths.join(" · ")}px 에서 ${measured}번 견줌`);
}
