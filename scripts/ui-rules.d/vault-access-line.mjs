/*
 * 연결 화면(나 탭 › 앱 · 서비스 연결 — 보관 상자 아래) '서버 금고 접근' 줄 + 시트(작업표 03-L159 — components/vault-access-line.tsx). 소스 쪽 규칙: scripts/vault-access-line.test.ts
 * 미리보기에는 작업 서버가 없어 서버 길이 404 라 줄이 안 그려진다 — 이 규칙 동안만 GET /api/agent/vault-access 를 '켜짐 · 7일' 몸통으로 바꿔 끼워
 *   375 · 412 에서 공통 check(가로 넘침 · 대비)와 줄 높이 52(휴대폰 금고 줄과 같은 대입 값) · 시트 기간 칩 다섯 개를 본다. 끝나면 가로채기를 끈다.
 */
const BODY = JSON.stringify({ state: "active", days: 7, notAfter: "2026-12-12T03:00:00.000Z" });

export default async function vaultAccessLine({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  // 같은 창(공통 check 가 휴대폰 틀 감싸개를 쓴다)에서 이 규칙 동안만 요청을 가로채고, 끝나면 되돌린다
  const own = page, top = page.top ?? page;
  const onRequest = (request) => {
    if (request.isInterceptResolutionHandled?.()) return;
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/agent/vault-access") void request.respond({ status: 200, contentType: "application/json", body: BODY });
    else void request.continue();
  };
  try {
    await top.setRequestInterception(true);
    top.on("request", onRequest);
    await own.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fmy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    for (const width of [375, 412]) {
      await own.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
      const res = await own.goto(`${BASE}/plan/my/apps`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() === 404) continue;
      const line = await own.waitForSelector("[data-vault-access-line]", { timeout: 8000 }).catch(() => null);
      if (!line) continue; // 연결 화면이 꺼진 서버(운영자 · 스위치) — 줄 자리 없음
      await check(own, `서버 금고 접근 줄(${width})`, width);
      const height = await own.evaluate(`document.querySelector("[data-vault-access-line]").getBoundingClientRect().height`);
      if (height < 52) violations.push(`${width}px · 서버 금고 접근 줄 높이 ${height} — 52 보다 낮아요(휴대폰 금고 줄 대입 값)`);
      await line.click();
      await sleep(700);
      const chips = await own.evaluate(`document.querySelectorAll("[data-vault-access-days]").length`);
      if (chips !== 5) violations.push(`${width}px · 서버 금고 접근 시트 · 기간 칩 ${chips}개(1 · 3 · 7 · 14 · 30 다섯 개여야)`);
      await check(own, `서버 금고 접근 시트(${width})`, width);
    }
  } finally { top.off("request", onRequest); await top.setRequestInterception(false).catch(() => {}); }
}
