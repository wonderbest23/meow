/*
 * 직원 연결 1단계 · 일 지도(lib/staff-map · 스위치 STAFF_MAP_ENABLED, 운영자만) — 휴대폰 두 폭. 소스 쪽 규칙: scripts/staff-map.test.ts
 *   · 스위치가 꺼져 있으면(미리보기 시험 쿠키 없음) 사람 탭에 입구가 없고 일 지도 주소는 없는 화면(notFound — 일 지도가 그려지지 않는다)
 *   · 시험 쿠키(syn_staffmap=1, 합성 미리보기에서 운영자만)를 달면 사람 탭 입구 → 일 지도 화면 → [사무실] 시험 자료로 훑기(AI 동의 카드가 뜨면 동의) → 되풀이 일 카드
 *   · [다시 훑기] → [알림 9할 메일함] → '지도가 비었다'가 아니라 '더 채우려면'(빈 곳 안내)이 보이고 되풀이 일 카드는 없다
 *   · [지우기] → 지도가 사라지고 기기 저장도 지워진다
 *   · 화면마다 공통 check(가로 넘침 · 대비) · 일 지도 안 무엇도 화면 폭을 넘지 않는다
 * 진짜 구글 · 진짜 AI 는 부르지 않는다(시험 자료 + 미리보기의 가짜 AI).
 */
import { readFileSync } from "node:fs";
/** 되풀이 도움 문장 꼴(data/talk/card-text.json helper 한 곳) — 빈 상태 = 제목 + 사실 줄(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · scripts/rule-card-text-plain.test.ts 16) */
const HELPERS = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8")).helper.map((row) => new RegExp(row.pattern, "i"));
const COOKIE = "syn_staffmap";
const STORE = "oneulstart.workmap.v1";

export default async function staffMap({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  const say = (width, what) => violations.push(`${width}px · 일 지도 · ${what}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fpeople`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await page.evaluate(`document.cookie = "${COOKIE}=; path=/; max-age=0"`).catch(() => undefined);

  // 꺼져 있으면 — 사람 탭 그대로 · 일 지도 주소는 없다
  await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const people = await page.waitForSelector("[data-people]", { timeout: 20000 }).then(() => true).catch(() => false);
  if (!people) return; // 합성 로그인이 없는 서버 — 이 규칙을 돌 수 없다
  const width = await page.evaluate("document.documentElement.clientWidth");
  if (await page.evaluate(`Boolean(document.querySelector("[data-staff-map-entry]"))`)) say(width, "스위치가 꺼져 있는데 사람 탭에 입구가 보여요");
  // 없는 화면 — 들어가는 동안 화면(loading.tsx)이 먼저 흘러 상태 번호는 200 일 수 있어 내용으로 본다: 일 지도가 그려지지 않는다
  await page.goto(`${BASE}/plan/people/work-map`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await sleep(500);
  if (await page.evaluate(`Boolean(document.querySelector("[data-work-map]"))`).catch(() => false)) say(width, "스위치가 꺼져 있는데 일 지도 화면이 열려요");

  await page.evaluate(`document.cookie = "${COOKIE}=1; path=/; max-age=900"`).catch(() => undefined);
  for (const size of [375, 412]) {
    await page.setViewport({ width: size, height: 860, isMobile: true, hasTouch: true });
    await page.evaluate(`localStorage.removeItem(${JSON.stringify(STORE)})`).catch(() => undefined);
    // 넘침 판정은 공통 check(scripts/ui-rules.mjs)와 같다 — 가로로 밀어 보는 줄(overflow-x auto · scroll) 안에서 화면 밖에 있는 칩은 넘침이 아니고(밀면 보인다),
    // 그 줄 자체와 나머지 모든 것은 그대로 잰다(줄이 화면 폭 안에 있을 때만 그 안을 뺀다). 2026-12-08 사람 탭에 갈래 칩 줄(직원 연결 아이디어 · people-ideas.mjs 와 같은 판정)이 들어온 뒤 그 줄 안 칩을 넘침으로 셌다
    const wide = () => page.evaluate(`(() => { const box = document.querySelector("[data-work-map]") ?? document.querySelector("[data-people]"); if (!box) return ["없음"]; const limit = document.documentElement.clientWidth + 0.5; const scrolled = (el) => { for (let node = el.parentElement; node && node !== box.parentElement; node = node.parentElement) if (/(auto|scroll)/.test(getComputedStyle(node).overflowX)) { const s = node.getBoundingClientRect(); return s.left >= -0.5 && s.right <= limit; } return false; }; return [...box.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > limit || r.left < -0.5) && !scrolled(el); }).slice(0, 3).map((el) => String(el.className || el.tagName)); })()`);
    const press = (selector) => page.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el || el.disabled) return false; el.scrollIntoView({ block: "center" }); el.click(); return true; })()`);
    const until = async (selector, ms = 20000) => page.waitForSelector(selector, { timeout: ms }).then(() => true).catch(() => false);
    // 시험 자료로 훑기 — 훑기는 AI 에 닿는 길이라 동의 기록이 없으면 AI 국외 이전 동의 카드가 먼저 뜬다(동의하면 그대로 보낸다)
    const scanWith = async (fixture, selector) => {
      if (!(await press(`[data-work-map-fixture="${fixture}"]`))) return false;
      for (let i = 0; i < 60; i++) {
        await sleep(500);
        await page.evaluate(`document.querySelector("[data-ai-consent-agree]")?.click()`).catch(() => undefined);
        if (await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`).catch(() => false)) return true;
      }
      return false;
    };

    // 사람 탭 입구
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    await until("[data-people]");
    if (!(await until("[data-staff-map-entry]", 8000))) { say(size, "시험 쿠키를 달았는데 사람 탭에 입구가 없어요"); continue; }
    await check(page, `일 지도 입구(사람 탭 ${size})`, size);
    let over = await wide();
    if (over.length) say(size, `사람 탭에서 화면 폭을 넘는 것: ${over.join(", ")}`);

    // 입구 → 일 지도 화면(연결 층)
    await press("[data-staff-map-entry] [data-staff-map-open]");
    if (!(await until("[data-work-map-connect]"))) { say(size, "입구를 눌러도 일 지도 연결 화면이 열리지 않아요"); continue; }
    const connect = await page.evaluate(`(() => { const layer = document.querySelector("[data-work-map-connect]"); return { rows: layer.querySelectorAll("dl div").length, google: Boolean(layer.querySelector("[data-work-map-google]")), fixtures: [...layer.querySelectorAll("[data-work-map-fixture]")].map((el) => el.getAttribute("data-work-map-fixture")) }; })()`);
    if (!connect.rows || !connect.google) say(size, `연결 화면이 비었어요(줄 ${connect.rows} · 구글 단추 ${connect.google})`);
    if (!connect.fixtures.includes("office") || !connect.fixtures.includes("alerts")) say(size, `시험 자료 칩이 모자라요(${connect.fixtures.join(", ")})`);
    await check(page, `일 지도 연결(${size})`, size);
    over = await wide();
    if (over.length) say(size, `연결 화면에서 화면 폭을 넘는 것: ${over.join(", ")}`);

    // [사무실] → 되풀이 일 카드
    if (!(await scanWith("office", "[data-work-map-item]"))) { say(size, `[사무실] 로 훑어도 되풀이 일 카드가 없어요(${await page.evaluate(`document.querySelector("[data-work-map-status]")?.textContent ?? ""`)})`); continue; }
    const items = await page.evaluate(`[...document.querySelectorAll("[data-work-map-item]")].map((card) => ({ name: card.querySelector("[data-work-map-item-name]")?.textContent?.trim() ?? "", level: card.querySelector("[data-work-map-level]")?.textContent?.trim() ?? "", rows: card.querySelectorAll("dl div").length }))`);
    for (const item of items) if (!item.name || !item.level || !item.rows) say(size, `되풀이 일 카드가 비었어요(${JSON.stringify(item)})`);
    if (!(await page.evaluate(`Boolean(document.querySelector("[data-work-map-summary]")) && !document.querySelector("[data-work-map-connect]")`))) say(size, "훑은 뒤 요약이 없거나 연결 화면이 남아 있어요");
    const text = await page.evaluate(`document.querySelector("[data-work-map]")?.innerText ?? ""`);
    if (/@|https?:\/\/|\d{2,3}-\d{3,4}-\d{4}/.test(text)) say(size, "지도에 메일 주소 · 주소(URL) · 전화번호 모양 글이 보여요");
    if (!(await page.evaluate(`Boolean(localStorage.getItem(${JSON.stringify(STORE)}))`))) say(size, "훑은 지도가 이 기기에 저장되지 않았어요");
    await check(page, `일 지도(사무실 ${size})`, size);
    over = await wide();
    if (over.length) say(size, `지도에서 화면 폭을 넘는 것: ${over.join(", ")}`);

    // [다시 훑기] → [알림 9할 메일함] → 빈 곳 안내
    await press("[data-work-map-rescan]");
    if (!(await until("[data-work-map-connect]", 8000))) { say(size, "[다시 훑기] 를 눌러도 연결 화면이 열리지 않아요"); continue; }
    if (!(await scanWith("alerts", "[data-work-map-empty]"))) { say(size, "[알림 9할 메일함] 으로 훑었는데 빈 상태 안내가 없어요"); continue; }
    const empty = await page.evaluate(`({ items: document.querySelectorAll("[data-work-map-item]").length, gaps: [...document.querySelectorAll("[data-work-map-gap]")].map((el) => el.getAttribute("data-work-map-gap")), signals: document.querySelectorAll("[data-work-map-signal]").length })`);
    if (empty.items) say(size, `알림 9할 메일함인데 되풀이 일 카드가 ${empty.items}개 보여요(알림은 신호로만)`);
    if (!empty.gaps.length) say(size, "알림 9할 메일함에서 '어디를 더 연결하면 채워지는지'가 없어요");
    if (!empty.signals) say(size, "알림 9할 메일함에서 알림 신호(결제 · 크레딧 · 읽지 않은 메시지)가 없어요");
    // 빈 상태 카드 — 제목 + 사실 줄(훑은 수)만. 제목 · 아래 '더 채우려면'을 되풀이하는 설명 줄 없음
    const emptyLines = await page.evaluate(`[...document.querySelectorAll("[data-work-map-empty] p")].map((el) => el.textContent.replace(/\\s+/g, " ").trim()).filter(Boolean)`);
    for (const line of emptyLines) if (HELPERS.some((re) => re.test(line))) say(size, `빈 상태에 되풀이 도움 문장 '${line}'`);
    await check(page, `일 지도(알림 9할 ${size})`, size);
    over = await wide();
    if (over.length) say(size, `빈 상태에서 화면 폭을 넘는 것: ${over.join(", ")}`);

    // [지우기]
    await press("[data-work-map-clear]");
    await sleep(300);
    const cleared = await page.evaluate(`({ map: Boolean(document.querySelector("[data-work-map-empty], [data-work-map-item], [data-work-map-summary]")), connect: Boolean(document.querySelector("[data-work-map-connect]")), stored: Boolean(localStorage.getItem(${JSON.stringify(STORE)})) })`);
    if (cleared.map || !cleared.connect || cleared.stored) say(size, `[지우기] 뒤에도 지도가 남아요(${JSON.stringify(cleared)})`);
  }
  await page.evaluate(`document.cookie = "${COOKIE}=; path=/; max-age=0"`).catch(() => undefined);
}
