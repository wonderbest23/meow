/*
 * 대화 밖 탭 글 규칙(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · '상태 · 종류는 제목 옆 작은 표' — 대화 카드 규칙 scripts/ui-rules.d/card-text-plain.mjs 와 같은 뜻) — 375 · 320px.
 * 단위 규칙: scripts/rule-card-text-plain.test.ts 15
 *   ① 모음함(/plan/files) 빈 상태 — [파일] · [미디어] 두 칸 모두 아이콘 · 제목 · (단추)뿐, 설명 글 줄이 없다(HANDOFF 빈 상태 = 제목 + 단추)
 *   ② 사람(/plan/people) 직원 연결 카드 — 제목 · [직원 연결]뿐, 설명 글 줄이 없다
 *   ③ 찾아보기(/plan/explore) 일감 줄 — 종류는 묶음 제목 한 번(2026-12-25 새 모양, 줄마다 되풀이하지 않는다) · 줄은 그림 · 제목 · 한 줄 설명뿐 · 아직 안 되는 일만 오른쪽 '준비 중' 글자
 *      그림(2026-12-27 사장님 '구별하기 편하게 … 제목앞에') — 줄마다 다른 그림 한 장이 제목 왼쪽에 실제로 그려지고, 설명은 320px 에서도 한 줄에 다 보인다
 *   ④ 세 화면 모두 가로 넘침 없음
 *   ⑤ 사람 탭 묶음의 빈 상태(친구 칸 — 미리보기 시험 쿠키 syn_friends=1 · 친구가 없는 새 합성 계정) — 빈 줄은 짧은 사실 한 문장 · 되풀이 도움 문장 꼴(data/talk/card-text.json helper —
 *      '초대 링크를 보내 보세요' 같은 권유)이 아니다. 일 지도 빈 상태는 scripts/ui-rules.d/staff-map.mjs 가 같은 표로 잰다. 단위 규칙: scripts/rule-card-text-plain.test.ts 16
 * 이 규칙만 쓰는 새 합성 계정(EMPTY_UID)으로 연다 — 공용 계정 syn-1 에는 앞선 화면 규칙이 자료를 남겨(폴더 규칙은 이름 순: archive-miniapp 이 문서 · 그림 결과물을 만든다)
 *   모음함 빈 상태가 나올 수 없었다(2026-12-13 PR 검사 '검사 못 함: 모음함 빈 상태가 없어요' · 규칙 시험 scripts/rule-screen-empty-scene-account.test.ts).
 * 화면이 안 뜨면 '검사 못 함'으로 남긴다(빈 검사가 초록이 되지 않게).
 */
import { readFileSync } from "node:fs";
import { pickPart } from "../explore-pick.mjs";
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

async function exploreRows() {
  const cleanIn = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("[data-explore-task]")];
  const out = [], seen = new Map();
  for (const row of rows) {
    const id = row.getAttribute("data-explore-task");
    // 새 모양(2026-12-25) — 종류는 줄마다 붙이는 표가 아니라 묶음 제목 한 번. 줄에는 제목 · 한 줄 설명, 아직 안 되는 일만 오른쪽에 '준비 중'
    if (row.querySelector("[data-explore-tools], [data-card-tag]")) out.push(`${id}: 종류가 묶음 제목 말고 줄에도 있어요`);
    const heading = row.closest("section")?.querySelector("h2, h3") ?? document.querySelector("[data-explore-part-open]") /* 분류 하나만 볼 때는 고른 분류 */, title = row.querySelector("[data-explore-title]"), line = row.querySelector("[data-explore-line]"), soon = row.querySelector("[data-explore-soon]"), box = row.getBoundingClientRect();
    if (!cleanIn(heading?.textContent) || heading.getBoundingClientRect().bottom > box.top + 1) out.push(`${id}: 위에 묶음 제목(종류)이 없어요`);
    if (!title || !cleanIn(line?.textContent)) { out.push(`${id}: 제목 · 한 줄 설명이 없어요`); continue; }
    const t = title.getBoundingClientRect(), l = line.getBoundingClientRect();
    if (l.top < t.bottom - 1 || Math.abs(l.left - t.left) > 1) out.push(`${id}: 설명이 제목 바로 아래 왼쪽 줄 맞춤이 아니에요`);
    if (l.height > parseFloat(getComputedStyle(line).lineHeight) + 1) out.push(`${id}: 설명이 두 줄이에요`);
    // 그림 — 제목 왼쪽에 하나, 줄 가운데, 글과 겹치지 않고 색 네모가 없다(틀 그림 파일이 없으면 색 네모가 그대로 보인다 → 파일을 실제로 열어 본다)
    const arts = [...row.querySelectorAll("[data-line-art]")], a = arts[0]?.getBoundingClientRect(), src = arts[0] && (getComputedStyle(arts[0]).maskImage || getComputedStyle(arts[0]).webkitMaskImage).match(/url\("?([^")]+)/)?.[1];
    if (arts.length !== 1 || !src) out.push(`${id}: 제목 앞 그림이 ${arts.length}개예요`);
    else {
      if (a.right > t.left - 8 || a.left < box.left - 1 || a.width < 24 || Math.abs(a.width - a.height) > 1) out.push(`${id}: 그림이 제목 왼쪽 제자리가 아니에요(${Math.round(a.left)}~${Math.round(a.right)}, 제목 ${Math.round(t.left)})`);
      if (Math.abs((a.top + a.bottom) / 2 - (t.top + l.bottom) / 2) > 2) out.push(`${id}: 그림이 글 가운데가 아니에요`);
      if (seen.has(src)) out.push(`${id}: ${seen.get(src)} 와 같은 그림이에요`); seen.set(src, id);
      const image = new Image(); image.src = src; if (!(await image.decode().then(() => image.naturalWidth > 0, () => false))) out.push(`${id}: 그림 파일이 열리지 않아요(${src})`);
    }
    if (line.scrollWidth > line.clientWidth) out.push(`${id}: 설명이 '…'로 잘려요(${line.scrollWidth - line.clientWidth}px 넘침)`);
    if ((row.dataset.state === "soon") !== Boolean(soon)) out.push(`${id}: '준비 중' 표시와 실제 상태가 달라요`);
    for (const el of [title, line, soon].filter(Boolean)) if (el.getBoundingClientRect().right > box.right + 0.5) out.push(`${id}: '${cleanIn(el.textContent)}'가 줄 밖이에요`);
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
      for (const chip of ["featured", "all"]) { // 추천 목록과 전체 목록(분류마다 묶음 제목)
        if (!(await pickPart(page, `[data-explore-chip=${chip}]`))) bad(`검사 못 함: 찾아보기 '${chip}' 칸을 못 골랐어요`);
        const list = await page.evaluate(exploreRows);
        for (const line of list.out) bad(`찾아보기 ${line}`);
        if (list.rows < 3) bad(`검사 못 함: 찾아보기 일감 줄 ${list.rows}`);
        if ((await over()) > 1) bad("찾아보기가 옆으로 넘쳐요");
      }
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
