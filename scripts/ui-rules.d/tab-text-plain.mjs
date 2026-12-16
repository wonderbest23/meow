/*
 * 대화 밖 탭 글 규칙(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · '상태 · 종류는 제목 옆 작은 표' — 대화 카드 규칙 scripts/ui-rules.d/card-text-plain.mjs 와 같은 뜻) — 375 · 320px.
 * 단위 규칙: scripts/rule-card-text-plain.test.ts 15
 *   ① 모음함(/plan/files) 빈 상태 — [파일] · [미디어] 두 칸 모두 아이콘 · 제목 · (단추)뿐, 설명 글 줄이 없다(HANDOFF 빈 상태 = 제목 + 단추)
 *   ② 사람(/plan/people) 직원 연결 카드 — 제목 · [직원 연결]뿐, 설명 글 줄이 없다
 *   ③ 찾아보기(/plan/explore) 일감 줄 — 종류(문서 · 브라우저) · '준비 중'은 제목 칸 안 작은 표([data-card-tag]), 제목 글 바로 뒤 같은 줄 · 한 줄 · 줄 안.
 *      따로 한 줄(예전 [data-explore-tools] · 준비 중 알약)이 없다
 *   ④ 세 화면 모두 가로 넘침 없음
 *   ⑤ 사람 탭 묶음의 빈 상태(친구 칸 — 미리보기 시험 쿠키 syn_friends=1 · 친구가 없는 새 합성 계정) — 빈 줄은 짧은 사실 한 문장 · 되풀이 도움 문장 꼴(data/talk/card-text.json helper —
 *      '초대 링크를 보내 보세요' 같은 권유)이 아니다. 일 지도 빈 상태는 scripts/ui-rules.d/staff-map.mjs 가 같은 표로 잰다. 단위 규칙: scripts/rule-card-text-plain.test.ts 16
 * 이 규칙만 쓰는 새 합성 계정(EMPTY_UID)으로 연다 — 공용 계정 syn-1 에는 앞선 화면 규칙이 자료를 남겨(폴더 규칙은 이름 순: archive-miniapp 이 문서 · 그림 결과물을 만든다)
 *   모음함 빈 상태가 나올 수 없었다(2026-12-13 PR 검사 '검사 못 함: 모음함 빈 상태가 없어요' · 규칙 시험 scripts/rule-screen-empty-scene-account.test.ts).
 * 화면이 안 뜨면 '검사 못 함'으로 남긴다(빈 검사가 초록이 되지 않게).
 */
import { readFileSync } from "node:fs";
const HELPERS = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8")).helper.map((row) => new RegExp(row.pattern, "i"));
/** 빈 상태를 볼 새 합성 계정(이 규칙만 쓴다) — 다른 규칙이 결과물을 만드는(archive-miniapp) · 친구를 맺는(people-friends) syn-1 과 섞이지 않게 */
const EMPTY_UID = "syn-tab-text-plain";

function emptyLines([selector]) {
  const host = document.querySelector(selector);
  if (!host) return null;
  const cleanIn = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  // 글 줄 = 글자가 있는 p · span · small(단추 · 제목 안은 뺀다)
  const title = host.querySelector("[data-files-empty-title], h2");
  const lines = [...host.querySelectorAll("p, small, span")].filter((el) => !el.closest("a, button") && el !== title && !title?.contains(el) && cleanIn(el.textContent) && getComputedStyle(el).display !== "none").map((el) => cleanIn(el.textContent));
  return { title: cleanIn(title?.textContent), lines, buttons: host.querySelectorAll("a, button").length };
}

function exploreRows() {
  const cleanIn = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("[data-explore-task]")];
  const out = [];
  for (const row of rows) {
    const id = row.getAttribute("data-explore-task");
    if (row.querySelector("[data-explore-tools]")) out.push(`${id}: 종류가 따로 한 줄이에요`);
    const title = row.querySelector("[data-explore-title]"), tag = title?.querySelector("[data-card-tag]");
    if (!tag) { out.push(`${id}: 제목 옆 종류 · 상태 표가 없어요`); continue; }
    const b = tag.getBoundingClientRect(), lineH = parseFloat(getComputedStyle(tag).lineHeight) || b.height;
    let last = null;
    const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) { if (tag.contains(node) || !cleanIn(node.data)) continue; const range = document.createRange(); range.selectNodeContents(node); const rects = [...range.getClientRects()].filter((r) => r.width > 0); if (rects.length) last = rects.at(-1); }
    // 새 모양(2026-12-16 사장님이 고른 '안 A: 2열 카드형') — 좁은 카드에서는 표가 제목 바로 아래 왼쪽 줄 맞춤(제목 글을 두 줄로 밀지 않는다). 그 밖에는 예전처럼 제목 바로 뒤 같은 줄
    const beside = !!last && Math.abs((last.top + last.bottom) / 2 - (b.top + b.bottom) / 2) <= lineH / 2 && last.right <= b.left + 1;
    const below = !!last && b.top >= last.bottom - 1 && b.top - last.bottom <= lineH && Math.abs(b.left - title.getBoundingClientRect().left) <= 1;
    if (!beside && !below) out.push(`${id}: 표 '${cleanIn(tag.textContent)}'가 제목 글 바로 뒤 같은 줄도, 제목 바로 아래 왼쪽도 아니에요`);
    if (b.height > lineH + 1) out.push(`${id}: 표가 두 줄이에요`);
    const box = row.getBoundingClientRect();
    if (b.right > box.right + 0.5) out.push(`${id}: 표가 줄 밖이에요`);
  }
  return { rows: rows.length, out };
}

export default async function tabTextPlain({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${EMPTY_UID}&next=%2Fplan%2Ffiles`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 탭 글 규칙 · ${text}`);
    await page.setViewport({ width: at, height: 860, isMobile: true, hasTouch: true });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    // ① 모음함 — 이 규칙만 쓰는 새 합성 계정은 만든 것이 없어 두 칸 모두 빈 상태
    await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-files-empty-title]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 모음함 빈 상태가 없어요");
    else {
      for (const tab of ["파일", "미디어"]) {
        if (tab === "미디어") { await page.evaluate(() => [...document.querySelectorAll("[data-files-segment] button")][1]?.click()); await sleep(300); }
        const empty = await page.evaluate(emptyLines, ["[data-files-empty]"]);
        if (!empty || !empty.title) bad(`검사 못 함: 모음함 [${tab}] 빈 상태 제목이 없어요`);
        else if (empty.lines.length) bad(`모음함 [${tab}] 빈 상태에 설명 줄 '${empty.lines[0].slice(0, 30)}'`);
      }
      if ((await over()) > 1) bad("모음함이 옆으로 넘쳐요");
    }
    // ② 사람
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-people-empty]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 사람 탭 직원 연결 카드가 없어요");
    else {
      const empty = await page.evaluate(emptyLines, ["[data-people-empty]"]);
      if (!empty?.title || empty.buttons < 1) bad(`검사 못 함: 직원 연결 카드 제목 · 단추(${JSON.stringify(empty)})`);
      else if (empty.lines.length) bad(`직원 연결 카드에 설명 줄 '${empty.lines[0].slice(0, 30)}'`);
      if ((await over()) > 1) bad("사람 탭이 옆으로 넘쳐요");
    }
    // ③ 찾아보기
    await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-explore-task]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 찾아보기 일감 줄이 없어요");
    else {
      await sleep(200);
      const list = await page.evaluate(exploreRows);
      for (const line of list.out) bad(`찾아보기 ${line}`);
      if (list.rows < 3) bad(`검사 못 함: 찾아보기 일감 줄 ${list.rows}`);
      if ((await over()) > 1) bad("찾아보기가 옆으로 넘쳐요");
    }
  }
  // ⑤ 사람 탭 친구 칸 빈 상태 — 친구 · 요청이 없는 같은 새 합성 계정(시험 쿠키를 단 채로 다시 연다)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${EMPTY_UID}&next=%2Fplan%2Fpeople`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await page.evaluate(() => { document.cookie = "syn_friends=1; path=/; max-age=900"; }).catch(() => undefined);
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 탭 글 규칙 · ${text}`);
    await page.setViewport({ width: at, height: 860, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-friends][aria-busy=false] [data-friends-empty]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: 사람 탭 친구 칸 빈 상태가 없어요"); continue; }
    const line = await page.evaluate(() => (document.querySelector("[data-friends-empty]")?.textContent ?? "").replace(/\s+/g, " ").trim());
    if (!line) bad("검사 못 함: 친구 칸 빈 줄이 비었어요");
    else {
      if (HELPERS.some((re) => re.test(line))) bad(`사람 탭 친구 칸 빈 상태에 되풀이 도움 문장 '${line}'`);
      if (line.split(/(?<=[.!?])\s+/).filter(Boolean).length > 1) bad(`사람 탭 친구 칸 빈 줄이 한 문장이 아니에요 '${line}'`);
    }
    if ((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) > 1) bad("사람 탭(친구 칸)이 옆으로 넘쳐요");
  }
  await page.evaluate(() => { document.cookie = "syn_friends=; path=/; max-age=0"; }).catch(() => undefined);
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
