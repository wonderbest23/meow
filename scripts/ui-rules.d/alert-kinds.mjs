/*
 * 내 설정 › 알림 — 알림 종류 다섯 줄(lib/prefs/alert-kinds.ts)은 기기 알림이 꺼진 미리보기에서도 보이고, 칸마다 눌러 바뀌고 새로 열어도 남는다.
 * 규칙(휴대폰 폭 · 합성 계정 · 가짜 AI — 미리보기는 기기 알림 스위치가 꺼져 있다):
 *   ① 다섯 줄 · 스위치 다섯 개 · 공통 검사(가로 넘침 · 입력칸 대비)
 *   ② 칸마다: 누르면 바뀌고 '저장했어요' → 화면을 새로 열어도 바뀐 값 → 다시 눌러 되돌린다
 *   ③ '알림 받기'를 끄면 아래 넷이 잠기고, 켜면 풀린다
 * 원천 쪽 시험: scripts/alert-kinds.test.ts
 */
const IDS = ["allow", "friendAsk", "friendYes", "aiTalk", "morning"];

export default async function alertKinds({ page, BASE, width, check, violations }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 내 설정 › 알림 종류 · ${text}`);
  const open = async () => {
    await page.goto(`${BASE}/plan/my/alerts`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    return page.waitForSelector('[data-my-alert-kinds=""]', { timeout: 30000 }).then(() => true).catch(() => false);
  };
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my/alerts")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  if (!(await open())) { fail(`검사 못 함: 다섯 줄이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  const count = await page.evaluate(`document.querySelectorAll("[data-my-alert-kind] input[role=switch]").length`);
  if (count !== IDS.length) { fail(`스위치가 ${count}개예요(다섯이어야)`); return; }
  await check(page, "내 설정 › 알림 종류", width);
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
      await check(page, "내 설정 › 알림 종류(알림 받기 끔)", width);
    }
    await press(id);
    if (id === "allow") for (const other of IDS.slice(1)) if (await locked(other)) fail(`'알림 받기'를 다시 켰는데 '${other}'가 잠겨 있어요`);
  }
}
