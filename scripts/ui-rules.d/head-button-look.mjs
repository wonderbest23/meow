/*
 * 머리줄의 단추 모양 = 링크 · 단추(검사 몸통 scripts/ui-rules-head-look.mjs). 대화 틀(app/plan/talk/TalkFrame.tsx)을 쓰는 화면 전부를 본다.
 *   로그인 안내  — 로그인 전 /plan/talk(TalkLogin · 기억 꺼짐)
 *   기억 꺼짐    — /dev/talk-cards(합성 미리보기 전용 · 기억 스위치 없이 그린 대화 틀 = 손님이 보는 머리줄), ?status=1 은 일하는 중 장면(이름 알약만 — 진행 글은 대화 안 덩어리, 2026-12-06 사장님 결정)
 *   기억 켜짐    — /plan/talk(운영자 syn-1 · 미리보기는 기억 스위치가 켜져 있다) — 가운데도 비운다 · 프로필(기억)은 ☰ 메뉴 한 줄
 *   옆 화면      — 둘러보기 · 사람 · 보관함 · 나
 *   미니앱 화면  — 가짜 AI 에게 '매출 장부 미니앱 만들어 줘'(0원) → 대화 안 카드 → /plan/miniapp/<id>
 * 소개 화면 휴대폰 속 머리줄은 scripts/ui-rules.d/intro-phone-fit.mjs 가 같은 검사로 본다.
 */
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";

export default async function headButtonLook({ page, BASE, width, violations, sleep }) {
  const wait = async (sel) => { if (typeof page.waitForSelector === "function") await page.waitForSelector(sel, { timeout: 20000 }).catch(() => {}); };
  const look = async (label) => {
    await sleep(300);
    const found = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`]);
    for (const line of found ?? []) violations.push(`${width}px · 머리줄 단추 모양(${label}) · ${line}`);
  };
  const run = async (label, path, ready = "[data-talk-head]") => {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await wait(ready);
    await look(label);
  };
  // 진짜 브라우저 창에서만(폴더 시험 scripts/ui-rules-folder.test.ts 의 가짜 창은 goto · $ · evaluate 뿐)
  if (typeof page.waitForSelector !== "function") return;
  // 로그인 전(폭마다 새 창이라 아직 로그인 안 함)
  await run("로그인 안내", "/plan/talk");
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  // 대화 화면에 들어가기 전에 AI 동의(동의 기록이 없으면 대화 화면 대신 동의 단계로 간다 — scripts/ui-rules.d/ai-consent-step.mjs 가 본다)
  await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => {});
  await run("기억 꺼짐", "/dev/talk-cards");
  await run("기억 꺼짐 · 일하는 중", "/dev/talk-cards?status=1", "[data-talk-head] [data-talk-work-pill]");
  const status = await page.evaluate(`({ pill: !!document.querySelector("[data-talk-head] [data-talk-work-pill]"), line: !!document.querySelector("[data-talk-head] [data-talk-activity]") })`).catch(() => ({ pill: false, line: false }));
  if (!status.pill) violations.push(`${width}px · 머리줄 단추 모양(일하는 중) · 검사 못 함: 이름 알약이 뜬 장면이 아니에요`);
  if (status.line) violations.push(`${width}px · 머리줄 단추 모양(일하는 중) · 머리줄에 진행 글이 있어요(대화 안 덩어리에만)`);
  for (const [label, path] of [["둘러보기", "/plan/explore"], ["사람", "/plan/people"], ["보관함", "/plan/files"], ["나", "/plan/my"]]) await run(label, path);
  // 기억이 켜진 계정도 가운데를 비운다 — 프로필(기억)은 ☰ 메뉴 한 줄로 들어간다(2026-12-05 사장님)
  await run("기억 켜짐", "/plan/talk?new=1", "[data-talk-head] [data-talk-menu-button]");
  const center = await page.evaluate(`!!document.querySelector("[data-talk-head] :is([data-talk-profile-link], [data-talk-logo])")`).catch(() => true);
  if (center) violations.push(`${width}px · 머리줄 단추 모양(기억 켜짐) · 가운데에 로고 · 프로필 링크가 남아 있어요`);
  await page.evaluate(`document.querySelector("[data-talk-head] [data-talk-menu-button]")?.click()`).catch(() => {});
  await page.waitForSelector("[data-talk-drawer] [data-talk-profile-link]", { timeout: 5000 }).catch(() => {});
  const link = await page.evaluate(`document.querySelector("[data-talk-drawer] [data-talk-profile-link]")?.getAttribute("href") ?? null`).catch(() => null);
  if (link !== "/plan/talk/profile") violations.push(`${width}px · 머리줄 단추 모양(기억 켜짐) · ☰ 메뉴에 프로필 줄이 없어요(${link})`);
  await page.keyboard?.press("Escape").catch(() => {}); await sleep(300);
  // 미니앱 화면 — 가짜 AI 로 하나 만들어 연다
  const box = await page.$("[data-talk-composer] textarea");
  if (!box) { violations.push(`${width}px · 머리줄 단추 모양(미니앱) · 검사 못 함: 입력창이 없어요`); return; }
  await box.click(); await box.type("매출 장부 미니앱 만들어 줘", { delay: 2 });
  await page.evaluate(`document.querySelector("[data-talk-composer] button[type=submit]")?.click()`);
  let href = null;
  for (let i = 0; i < 60 && !href; i++) {
    await sleep(500);
    href = await page.evaluate(`[...document.querySelectorAll('[data-artifact-card="miniapp"]')].at(-1)?.getAttribute("href") ?? null`).catch(() => null);
  }
  if (!href) { violations.push(`${width}px · 머리줄 단추 모양(미니앱) · 검사 못 함: 미니앱 카드가 오지 않았어요`); return; }
  await run("미니앱", href, "[data-miniapp-screen] [data-talk-head]");
}
