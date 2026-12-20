/*
 * 내 설정 › 알림 — 알림 종류 줄(lib/prefs/alert-kinds.ts)은 기기 알림이 꺼진 미리보기에서도 보이고, 칸마다 눌러 바뀌고 새로 열어도 남는다.
 * 규칙(휴대폰 폭 · 합성 계정 · 가짜 AI — 미리보기는 기기 알림 스위치가 꺼져 있다):
 *   ① 보일 줄(④) 수만큼 스위치 · 공통 검사(가로 넘침 · 입력칸 대비)
 *   ② 칸마다: 누르면 바뀌고 '저장했어요' → 화면을 새로 열어도 바뀐 값 → 다시 눌러 되돌린다
 *   ③ '알림 받기'를 끄면 아래 줄이 모두 잠기고, 켜면 풀린다
 *   ④ 꺼진 기능의 줄은 없다(2026-12-20 · lib/prefs/alert-kinds.ts needs · shownAlertKinds): 친구 줄은 사람 탭에 친구 칸이 있을 때만(같은 판단 friendsPageOn),
 *      다른 스위치 줄은 미리보기 설정(scripts/preview/env.sh)이 그 스위치를 켰을 때만 — 보일 줄은 표에서 계산한다(숫자를 적지 않는다)
 *   ⑤ 친구 기능이 꺼진 미리보기면 미리보기 시험 쿠키(syn_friends=1 — 사람 탭 친구 칸과 같은 문 friendsPageOn)를 달고 한 번 더 돈다 —
 *      친구 줄 둘도 ①~③ 왕복 검사를 받는다(2026-12-20 독립 대조: 꺼진 줄을 숨기자 왕복 검사가 두 줄로 줄었다). 끝나면 쿠키를 지운다
 * 원천 쪽 시험: scripts/alert-kinds.test.ts · scripts/rule-final-ui-pass.test.ts U4
 */
import { readFileSync } from "node:fs";
const { ALERT_KINDS } = await import("../../lib/prefs/alert-kinds.ts");
const PREVIEW_ENV = readFileSync(new URL("../preview/env.sh", import.meta.url), "utf8");

export default async function alertKinds({ page, BASE, width, check, violations }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 내 설정 › 알림 종류 · ${text}`);
  const open = async () => {
    await page.goto(`${BASE}/plan/my/alerts`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    return page.waitForSelector('[data-my-alert-kinds=""]', { timeout: 30000 }).then(() => true).catch(() => false);
  };
  const pass = (friendsOn, label) => passOnce({ page, BASE, width, check, fail: (text) => fail(label ? `${label} ${text}` : text), open }, friendsOn, label);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/people")}`, { waitUntil: "networkidle2", timeout: 120000 });
  const friendsNow = () => page.evaluate(`!!document.querySelector("[data-friends]")`);
  const firstOn = await friendsNow();
  await pass(firstOn, "");
  if (firstOn) return;
  // ⑤ 친구 기능이 꺼진 미리보기 — 시험 쿠키로 켜고 친구 줄까지 한 번 더
  await page.evaluate(() => { document.cookie = "syn_friends=1; path=/; max-age=900"; }).catch(() => undefined);
  try {
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await friendsNow())) { fail("검사 못 함: 시험 쿠키(syn_friends=1)를 달아도 친구 칸이 켜지지 않았어요 — 친구 줄 왕복을 못 봤어요"); return; }
    await pass(true, "(친구 켬)");
  } finally { await page.evaluate(() => { document.cookie = "syn_friends=; path=/; max-age=0"; }).catch(() => undefined); }
}

/** 한 번 돌기 — friendsOn: 친구 기능이 켜졌나(사람 탭 친구 칸 = 알림 화면과 같은 판단) · 다른 스위치 = 미리보기 설정이 켰나 */
async function passOnce({ page, BASE, width, check, fail, open }, friendsOn, label) {
  const switchOn = (name) => (name === "PEOPLE_FRIENDS_ENABLED" ? friendsOn : new RegExp(`^export ${name}=`, "m").test(PREVIEW_ENV));
  const IDS = ALERT_KINDS.filter((kind) => !kind.needs || switchOn(kind.needs)).map((kind) => kind.id);
  const HIDDEN = ALERT_KINDS.map((kind) => kind.id).filter((id) => !IDS.includes(id));
  if (!(await open())) { fail(`검사 못 함: 알림 종류 줄이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  const count = await page.evaluate(`document.querySelectorAll("[data-my-alert-kind] input[role=switch]").length`);
  if (count !== IDS.length) { fail(`스위치가 ${count}개예요(${IDS.join(" · ")} ${IDS.length}개여야)`); return; }
  for (const id of HIDDEN) if (await page.evaluate(`!!document.querySelector("[data-my-alert-kind=${id}]")`)) fail(`꺼진 기능의 줄 '${id}'가 보여요`);
  const emptyGroups = await page.evaluate(`[...document.querySelectorAll("[data-my-alert-group]")].filter((group) => !group.querySelector("[data-my-alert-kind]")).length`);
  if (emptyGroups) fail(`줄이 없는 묶음 이름 ${emptyGroups}개가 보여요`);
  await check(page, `내 설정 › 알림 종류${label}`, width);
  const on = (id) => page.evaluate(`document.querySelector("[data-my-alert-kind=${id}] input")?.checked`);
  const locked = (id) => page.evaluate(`document.querySelector("[data-my-alert-kind=${id}] input")?.disabled`);
  const press = async (id) => {
    await page.evaluate(`document.querySelector("[data-my-alert-kind=${id}] input")?.click()`);
    return page.waitForFunction(`document.querySelector("[data-my-alert-kinds] [role=status]")?.textContent === "저장했어요"`, { timeout: 5000 }).then(() => true).catch(() => false);
  };
  for (const id of IDS) {
    const before = await on(id);
    if (!(await press(id))) fail(`'${id}'를 눌러도 '저장했어요'가 나오지 않았어요`);
    if (await on(id) === before) fail(`'${id}'를 눌러도 바뀌지 않았어요`);
    if (!(await open())) { fail(`검사 못 함: '${id}' 저장 뒤 다시 열지 못했어요`); return; }
    if (await on(id) === before) fail(`'${id}' 바꾼 값이 새로 연 뒤에 남지 않았어요`);
    if (id === "allow") {
      for (const other of IDS.slice(1)) if (!(await locked(other))) fail(`'알림 받기'를 껐는데 '${other}'가 잠기지 않았어요`);
      await check(page, `내 설정 › 알림 종류${label}(알림 받기 끔)`, width);
    }
    await press(id);
    if (id === "allow") for (const other of IDS.slice(1)) if (await locked(other)) fail(`'알림 받기'를 다시 켰는데 '${other}'가 잠겨 있어요`);
  }
}
