/*
 * 글자 탭 · 거르기의 누르는 자리 — 일반 규칙: 찾아보기 세 보기의 고르는 글자(눌림 · 탭)는 글이 두 글자라도 가로 44 · 세로 43.5 이상 눌린다.
 * 까닭(2026-12-25): 상자를 걷어 내고 글자만 남기니 '추천 · 펀딩'의 누르는 폭이 26 이었다. 글자 크기를 바꾸지 않고 빈칸을 나눠 갖는다(::before).
 * 글꼴이 좁아도 지킨다: 재기 전에 글자를 절반으로 줄여 본다 — 한글 글꼴이 없는 기기(깃허브 검사 컴퓨터)에서 두 글자가 18 로 그려져 걸린 적이 있다.
 * 안쪽 칸을 하나씩 다 열어 잰다(칸은 창에서 고른다 — scripts/explore-pick.mjs): 들어갔을 때 보이는 칸만 재면 다른 칸 안의 글자를 놓친다. 한 줄의 두 단추와 창 안의 줄도 잰다.
 * 재는 법: 상자 크기가 아니라 실제로 눌리는 자리 — 가운데에서 좌우 · 위아래로 21.5 떨어진 네 점을 눌렀을 때 그 단추인가.
 */
import { openParts, partNames, pickPartNamed } from "../explore-pick.mjs";
/* [이름, 주소, 떴는지 볼 것, 안쪽 칸이 있는가] — 있으면 칸을 차례로 골라 가며 잰다 */
const VIEWS = [
  ["맡길 일", "/plan/explore", "[data-explore-task]", false],
  ["사업 구경", "/plan/explore#showcase", "[data-showcase-section]", true],
  ["창업 정보", "/plan/explore#startup", "[data-startup-hub]", true],
];

const measure = () => {
  if (!document.querySelector("[data-half-font]")) {
    const half = document.createElement("style"); half.dataset.halfFont = ""; half.textContent = "button { font-size: .5em !important }"; document.head.append(half);
  }
  const out = [], root = document.querySelector("[data-explore-screen]") ?? document.body;
  const list = [...(document.querySelector("dialog[open]") ?? root).querySelectorAll("button[aria-pressed], button[role=tab], button[aria-selected], [data-explore-bar] button")].filter((el) => el.getBoundingClientRect().width > 0);
  for (const el of list) {
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    const box = el.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    const hit = (dx) => { const at = x + dx; return at < 0 || at > innerWidth || document.elementFromPoint(at, y)?.closest("button") === el; };
    const tall = (dy) => { const at = y + dy; return at < 0 || at > innerHeight || document.elementFromPoint(x, at)?.closest("button") === el; };
    if (!tall(-21.5) || !tall(21.5) || !hit(-21.5) || !hit(21.5)) out.push(`'${el.textContent.trim().slice(0, 12)}' ${Math.round(box.width)}×${Math.round(box.height)}(글자 절반)`);
  }
  return { count: list.length, out };
};

export default async function tabTapWidth({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const [name, path, ready, inner] of VIEWS) {
    await page.goto("about:blank").catch(() => null);
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector(ready, { timeout: 20000 }).catch(() => null))) { violations.push(`${width}px · 누르는 폭 · ${name} · 검사 못 함: 화면이 안 떴어요`); continue; }
    const tabs = inner ? await partNames(page) : [""], seen = new Set();
    if (inner && tabs.length < 2) violations.push(`${width}px · 누르는 폭 · ${name} · 검사 못 함: 고르는 창이 안 열려요`);
    if (await openParts(page)) { for (const line of (await page.evaluate(measure)).out) violations.push(`${width}px · 누르는 폭 · ${name} 고르는 창 · ${line}`); await page.keyboard.press("Escape"); await sleep(200); }
    for (const tab of tabs) {
      const where = tab ? `${name} › ${tab}` : name;
      if (inner && !(await pickPartNamed(page, tab))) violations.push(`${width}px · 누르는 폭 · ${where} · 검사 못 함: 칸을 못 골랐어요`);
      await sleep(500);
      const found = await page.evaluate(measure);
      if (!found.count) violations.push(`${width}px · 누르는 폭 · ${where} · 검사 못 함: 고르는 글자가 없어요`);
      for (const line of found.out) if (!seen.has(line)) { seen.add(line); violations.push(`${width}px · 누르는 폭 · ${where} · ${line}`); }
    }
  }
}
