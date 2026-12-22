/*
 * 날짜 · 시각 칸은 시트 · 화면 폭 안에 든다 — 2026-12-10 손님 대화 점검 6차: 375px 신청 시트의 '시작일' 날짜 칸이 오른쪽으로 넘쳤다.
 *   확인 화면 /dev/talk-cards 의 신청 카드(사무실 — 날짜 칸이 있는 신청서)를 열고, 시트 안 모든 input[type=date|time|datetime-local|month|week] 이
 *   그 칸을 담은 상자(label) · 시트 · 화면 오른쪽 끝을 넘지 않는지 잰다. 칸 모양의 한 곳: components/app-field.module.css(소스 쪽 scripts/rule-date-fields-fit.test.ts).
 *   신청 상태를 묻는 길(/api/apply)은 가로채 '아직 안 냄'으로 답한다(시험 DB 를 건드리지 않는다).
 */
const DATE_TYPES = ["date", "time", "datetime-local", "month", "week"];

export default async function dateFieldsFit({ page, BASE, width, check, violations, sleep }) {
  const bad = (text) => violations.push(`${width}px · 신청 시트 날짜 칸 · ${text}`);
  await page.setRequestInterception(true);
  const onRequest = (request) => (request.url().includes("/api/apply") && request.method() === "GET" ? request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ request: null }) }) : request.continue());
  page.on("request", onRequest);
  try {
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    const open = "[data-card-fixture=apply-office] [data-apply-open]:not(:disabled)";
    if (!(await page.waitForSelector(open, { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 사무실 신청 카드가 없어요"); return; }
    const handle = await page.$(open);
    await handle.click();
    await sleep(600);
    // 시작일 칸은 접힌 '더 적어 두기' 안에 있다(2026-12-22 신청서 시트 한 화면 — scripts/ui-rules.d/apply-sheet-simple.mjs). 펼친 뒤에 잰다 — 재는 것은 그대로다
    const more = await page.$('[data-apply-more][aria-expanded="false"]');
    if (more) { await more.click(); await sleep(300); }
    const got = await page.evaluate((types) => {
      const sheet = document.querySelector("[data-apply-group]")?.closest("dialog, [role=dialog]") ?? document.querySelector("[data-apply-group]")?.parentElement;
      if (!sheet) return null;
      const sheetBox = sheet.getBoundingClientRect();
      return [...sheet.querySelectorAll("input")].filter((input) => types.includes(input.type)).map((input) => {
        const r = input.getBoundingClientRect(), box = (input.closest("label") ?? input.parentElement).getBoundingClientRect();
        return { id: input.getAttribute("data-apply-field") ?? input.type, right: r.right, boxRight: box.right, sheetRight: sheetBox.right, w: r.width, view: innerWidth };
      });
    }, DATE_TYPES);
    if (!got) { bad("[신청서 열기]를 눌러도 시트가 없어요"); return; }
    if (!got.length) { bad("사무실 신청서에 날짜 칸이 없어요(시작일)"); return; }
    for (const one of got) {
      if (one.w <= 0) bad(`${one.id}: 칸 폭 0`);
      if (one.right > one.boxRight + 0.5) bad(`${one.id}: 칸 오른쪽 ${Math.round(one.right)} > 담은 상자 ${Math.round(one.boxRight)}`);
      if (one.right > one.sheetRight + 0.5) bad(`${one.id}: 칸 오른쪽 ${Math.round(one.right)} > 시트 ${Math.round(one.sheetRight)}`);
      if (one.right > one.view + 0.5) bad(`${one.id}: 칸 오른쪽 ${Math.round(one.right)} > 화면 ${one.view}`);
    }
    await check(page, "신청 시트(날짜 칸)", width);
  } finally {
    page.off("request", onRequest);
    await page.setRequestInterception(false).catch(() => {});
  }
}
