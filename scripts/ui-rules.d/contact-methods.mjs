/*
 * 연락 방법 카드(2026-12-12 사장님 '전화 / 문자 혹은 인스타DM,메일보내기등 선택지가있을경우에 … 문자는 본인핸드폰으로 보내고') — 단위 규칙 scripts/rule-contact-methods.test.ts.
 *   장면: /dev/talk-cards 의 연락 카드 장면(data/talk/card-text.json kinds.contact — 방법 2 · 4 · 1 · 문자 고른 뒤). 휴대폰 폭 375 · 320.
 *   ① 카드 · 화면 가로 넘침 없음
 *   ② 방법 줄은 한 줄(이름 · 값 · › 가 같은 줄) · 카드 안 · 방법 이름은 잘리지 않는다(값만 … 으로 줄 수 있다)
 *   ③ 확인 단계의 단추 글([다른 방법] · 여는 단추)은 잘리지 않는다 · 카드 안
 *   ④ 문자 고른 뒤 — 여는 단추 링크(sms:)의 본문이 카드에 보인 '보낼 글'과 같다
 *   ⑤ 방법 줄을 누르면 그 자리가 확인 단계 · [다른 방법]을 누르면 방법 줄로 돌아간다(앱은 열지 않는다)
 */
import { readFileSync } from "node:fs";

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
const SCENES = (TABLE.kinds.contact ?? []).map((scene) => { const [attr, value = ""] = scene.split(":"); return { scene, selector: `[data-${attr}-fixture="${value}"]` }; });

function measure(scenes) {
  const out = [];
  let rows = 0, buttons = 0;
  const clean = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").trim();
  for (const { scene, selector } of scenes) {
    const host = document.querySelector(selector);
    const card = host?.querySelector("[data-talk-card=contact] section");
    if (!host || !card) { out.push(`${scene}: 장면 · 카드가 없어요`); continue; }
    const box = card.getBoundingClientRect();
    if (card.scrollWidth > card.clientWidth + 1) out.push(`${scene}: 카드가 옆으로 ${card.scrollWidth - card.clientWidth}px 넘쳐요`);
    if (box.right > document.documentElement.clientWidth + 0.5) out.push(`${scene}: 카드가 화면 밖(${Math.round(box.right)})`);
    for (const row of card.querySelectorAll("[data-contact-method]")) {
      rows++;
      const r = row.getBoundingClientRect();
      const parts = [...row.children].map((child) => child.getBoundingClientRect()).filter((part) => part.height > 0);
      const mid = (part) => (part.top + part.bottom) / 2;
      if (parts.some((part) => Math.abs(mid(part) - mid(parts[0])) > 4)) out.push(`${scene}: 방법 줄 '${clean(row.textContent)}'이 한 줄이 아니에요`);
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.push(`${scene}: 방법 줄이 카드 밖`);
      const label = row.firstElementChild;
      if (label && label.scrollWidth > label.clientWidth + 1) out.push(`${scene}: 방법 이름 '${clean(label.textContent)}'이 잘려요`);
    }
    for (const button of card.querySelectorAll("[data-contact-open],[data-contact-other]")) {
      buttons++;
      const b = button.getBoundingClientRect();
      if (button.scrollWidth > button.clientWidth + 1) out.push(`${scene}: 단추 '${clean(button.textContent)}' 글이 잘려요`);
      if (b.left < box.left - 0.5 || b.right > box.right + 0.5) out.push(`${scene}: 단추 '${clean(button.textContent)}'이 카드 밖`);
    }
    if (scene.endsWith("sms-picked")) {
      const open = card.querySelector("[data-contact-open]");
      const shown = card.querySelector("[data-contact-message]")?.textContent ?? "";
      const match = /^sms:\d+(\?&body=|&body=|\?body=)(.*)$/.exec(open?.getAttribute("href") ?? "");
      if (!match) out.push(`${scene}: 문자 앱 링크가 없어요(${open?.getAttribute("href")?.slice(0, 30)})`);
      else if (decodeURIComponent(match[2]) !== shown) out.push(`${scene}: 문자 본문이 카드에 보인 글과 달라요`);
    }
  }
  return { out, rows, buttons, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

export default async function contactMethods({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 연락 방법 카드 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-kind-fixture=contact-four] [data-contact-method]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 연락 카드 장면이 없어요"); continue; }
    await sleep(300);
    const seen = await page.evaluate(measure, SCENES).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], rows: 0, buttons: 0, over: 0 }));
    for (const line of seen.out) bad(line);
    // 방법 2 + 4 = 6줄 · 단추(메일 하나 1 + 문자 고른 뒤 2) — 줄면 검사가 빈 것
    if (seen.rows < 6 || seen.buttons < 3) bad(`검사 못 함: 방법 줄 ${seen.rows} · 단추 ${seen.buttons}`);
    if (seen.over > 1) bad(`화면이 옆으로 ${seen.over}px 넘쳐요`);
    // ⑤ 고르기 → 확인 단계 → [다른 방법] → 방법 줄(앱은 열지 않는다 — 여는 단추는 누르지 않는다)
    const state = () => page.evaluate(() => document.querySelector("[data-kind-fixture=contact-two] [data-talk-card=contact]")?.getAttribute("data-contact-state") ?? "");
    await page.evaluate(() => document.querySelector("[data-kind-fixture=contact-two] [data-contact-method=sms]")?.click());
    await sleep(200);
    if ((await state()) !== "confirm") bad("방법 줄을 눌러도 확인 단계가 아니에요");
    await page.evaluate(() => document.querySelector("[data-kind-fixture=contact-two] [data-contact-other]")?.click());
    await sleep(200);
    if ((await state()) !== "pick") bad("[다른 방법]을 눌러도 방법 줄로 돌아가지 않아요");
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
