/*
 * 찾아보기 일감 시트의 첫 화면에서 예시가 잘리지 않는다 — 지금 되는 모든 일감, 휴대폰 폭.
 * 까닭(2026-12-27): 예시를 처음 넣었을 때 칸이 넷 이상인 표 여덟 개의 오른쪽 칸이 잘려 보였다. 첫 화면의 종이는 옆으로 밀 수 없다(전체 보기에서는 민다).
 * 함께 본다: ① 표가 종이 폭 안에 있다 ② 결과 글이 보인다(빈 종이가 아니다) ③ '이 일 맡기기'가 스크롤 없이 보인다 ④ 시트가 옆으로 넘치지 않는다
 * 전체 보기에서 뒤로 가기는 시트로 돌아온다(2026-12-27 독립 대조: 찾아보기를 떠나 앞 화면으로 갔다). ← 로 닫은 뒤에는 뒤로 가기 칸이 남지 않는다. 떠났다 돌아온 화면(옛 표시가 남은 칸)에서도 같다
 * 소스 쪽 규칙: scripts/rule-task-samples.test.ts
 */
import { readdirSync } from "node:fs";
import { pickPart } from "../explore-pick.mjs";
const IDS = readdirSync(new URL("../../public/samples/tasks/", import.meta.url)).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5));

const look = () => {
  const sheet = document.querySelector("dialog[data-explore-sheet]"), made = sheet?.querySelector("[data-explore-sheet-made]"), start = sheet?.querySelector("[data-explore-sheet-start]")?.getBoundingClientRect();
  if (!made || !start) return null;
  const paper = made.querySelector("button[data-explore-sheet-sample]")?.getBoundingClientRect() ?? made.getBoundingClientRect();
  const shown = [...made.querySelectorAll("p, li, h2, h3, td")].filter((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.top >= paper.top - 1 && r.top < paper.bottom - 12; }).map((el) => el.textContent).join("");
  const cut = [...made.querySelectorAll("table")].filter((table) => table.getBoundingClientRect().top < paper.bottom).map((table) => Math.round(table.getBoundingClientRect().right - table.parentElement.getBoundingClientRect().right));
  return { shown: shown.replace(/\s/g, "").length, cut: Math.max(0, ...cut), start: Math.round(start.bottom - innerHeight), over: sheet.scrollWidth - sheet.clientWidth };
};

export default async function exploreSampleFit({ page, BASE, width, mobile, violations }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  const bad = (line) => violations.push(`${width}px · 일감 예시 · ${line}`);
  await page.goto("about:blank").catch(() => null);
  await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  await page.waitForSelector("[data-explore-open]", { timeout: 20000 }).catch(() => {});
  await pickPart(page, "[data-explore-chip=all]").catch(() => false);
  let seen = 0;
  for (const id of IDS) {
    if (!(await page.evaluate((want) => { const tile = document.querySelector(`[data-explore-open="${want}"]`); tile?.click(); return Boolean(tile); }, id))) { bad(`${id} · 목록에 없어요`); continue; }
    await page.waitForSelector("dialog[data-explore-sheet] button[data-explore-sheet-sample]", { timeout: 8000 }).catch(() => {});
    // 올라오는 움직임이 끝난 자리에서 잰다
    await page.waitForFunction(() => document.querySelector("dialog[data-explore-sheet]")?.getAnimations({ subtree: true }).every((item) => item.playState === "finished"), { timeout: 5000 }).catch(() => {});
    const got = await page.evaluate(look);
    if (!got) bad(`${id} · 예시가 안 보여요`);
    else {
      seen += 1;
      if (got.cut > 1) bad(`${id} · 표의 오른쪽이 ${got.cut} 잘려요`);
      if (got.shown < 25) bad(`${id} · 첫 화면에 보이는 글이 ${got.shown}자뿐이에요`);
      if (got.start > 0) bad(`${id} · '이 일 맡기기'가 화면 아래로 ${got.start} 내려갔어요`);
      if (got.over > 0) bad(`${id} · 시트가 옆으로 ${got.over} 넘쳐요`);
    }
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForFunction(() => !document.querySelector("dialog[data-explore-sheet]"), { timeout: 5000 }).catch(() => {});
  }
  // 전체 보기 → 뒤로 가기 → 시트, 전체 보기 → ← → 시트(뒤로 가기 칸도 되돌아감)
  const state = () => page.evaluate(() => ({ sheet: Boolean(document.querySelector("dialog[data-explore-sheet][open]")), whole: Boolean(document.querySelector("[data-explore-sheet-whole]")), mark: Boolean(history.state?.exploreSample && history.state.exploreSample !== "옛 표시"), path: location.pathname }));
  const until = (want) => page.waitForFunction((on) => Boolean(document.querySelector("[data-explore-sheet-whole]")) === on && Boolean(history.state?.exploreSample && history.state.exploreSample !== "옛 표시") === on, { timeout: 5000 }, want).catch(() => {});
  await page.evaluate((id) => document.querySelector(`[data-explore-open="${id}"]`)?.click(), IDS[0]);
  await page.waitForSelector("button[data-explore-sheet-sample]", { timeout: 8000 }).catch(() => {});
  for (const how of ["뒤로 가기", "←", "돌아온 화면의 뒤로 가기", "돌아온 화면의 ←"]) {
    if (how.startsWith("돌아온")) await page.evaluate(() => history.replaceState({ ...history.state, exploreSample: "옛 표시" }, ""));
    await page.evaluate(() => document.querySelector("button[data-explore-sheet-sample]")?.click()); await until(true);
    if (!(await state()).whole) bad("검사 못 함: 전체 보기가 안 열려요");
    await page.evaluate((back) => { if (back) history.back(); else document.querySelector("[data-explore-sheet-back]")?.click(); }, how.endsWith("뒤로 가기")); await until(false);
    const now = await state();
    if (!now.sheet || now.whole || now.mark || now.path !== "/plan/explore") bad(`전체 보기에서 ${how} → 시트로 돌아오지 않아요(${JSON.stringify(now)})`);
  }
  if (seen < 40) bad(`검사 못 함: 예시를 ${seen}개만 열었어요`);
}
