/*
 * 찾아보기의 한 줄(app/plan/explore/ExploreBar.tsx)을 손님처럼 누른다 — 칸 고르기는 왼쪽 단추 → 창 → 줄, 거르기는 '맞추기' → 창 → 고르기.
 * 화면 규칙(scripts/ui-rules*.mjs · ui-rules.d)이 같이 쓴다. 창을 거치지 않고 숨은 것을 누르면 '눌러서 갈 수 있는가'를 놓친다.
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const click = (page, selector) => page.evaluate((s) => { const el = document.querySelector(s); el?.click(); return Boolean(el); }, selector);

/** 칸 창을 연다 → 열렸는가 */
export async function openParts(page) {
  if (!(await page.waitForSelector("[data-explore-part-open]", { timeout: 20000 }).catch(() => null))) return false;
  await click(page, "[data-explore-part-open]");
  const open = Boolean(await page.waitForSelector("dialog[data-explore-parts][open]", { timeout: 5000 }).catch(() => null));
  await wait(350); // 올라오는 움직임이 끝난 자리에서 누르고 잰다
  return open;
}
/** 칸 고르기 — 그 줄이 창에 있고, 누르면 창이 닫히며 그 칸이 된다. 하나라도 아니면 false */
export async function pickPart(page, selector) {
  if (!(await openParts(page))) return false;
  if (!(await click(page, `dialog[data-explore-parts] ${selector}`))) { await page.keyboard.press("Escape"); return false; }
  const closed = await page.waitForFunction(() => !document.querySelector("dialog[data-explore-parts]"), { timeout: 5000 }).catch(() => null);
  await wait(300);
  return Boolean(closed);
}
/** 창의 칸 이름 모두(순서대로) */
export async function partNames(page) {
  if (!(await openParts(page))) return [];
  const names = await page.$$eval("dialog[data-explore-parts] li button", (list) => list.map((el) => el.querySelector("b")?.textContent.trim() ?? ""));
  await page.keyboard.press("Escape"); await wait(200);
  return names;
}
/** 이름으로 고르기 */
export async function pickPartNamed(page, name) {
  if (!(await openParts(page))) return false;
  const found = await page.$$eval("dialog[data-explore-parts] li button", (list, want) => { const el = list.find((item) => item.querySelector("b")?.textContent.trim() === want); el?.click(); return Boolean(el); }, name);
  await wait(400);
  return found;
}
/** 지금 칸 */
export const nowPart = (page) => page.evaluate(() => document.querySelector("[data-explore-part-open]")?.dataset.explorePartOpen ?? "");
/** 맞추기 창을 연다 → 열렸는가 */
export async function openTune(page) {
  await click(page, "[data-startup-match-open]");
  // 고를 것이 없는 칸에서는 바로 '내 조건' 창이 열린다 — 어느 쪽이든 열리면 더 기다리지 않는다
  await page.waitForSelector("dialog[data-explore-tune][open], dialog[data-explore-fit][open]", { timeout: 5000 }).catch(() => null);
  return Boolean(await page.$("dialog[data-explore-tune][open]"));
}
/** 맞추기에서 하나 고르고 '○개 보기'로 닫는다(React 가 알아채게 값을 넣고 change 를 보낸다) */
export async function tune(page, selector, value) {
  if (!(await openTune(page))) return false;
  const set = await page.evaluate((s, v) => { const el = document.querySelector(`dialog[data-explore-tune] ${s} select`); if (!el) return false; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("change", { bubbles: true })); return true; }, selector, value);
  await wait(250); await click(page, "[data-explore-tune-done]"); await wait(300);
  return set;
}
