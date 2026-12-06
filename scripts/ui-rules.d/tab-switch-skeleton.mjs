/*
 * 탭을 바꿔도 뼈대(제목 · 탭 줄)는 바로 보인다 — 2026-12-06 운영: 아래 탭(대화 → 둘러보기 → 사람 → 보관함 → 나)을 누르면 본문이 1초쯤 하얗게 비었다.
 * 까닭(미리보기에서 잼): ① 탭 화면은 요청마다 서버가 그리는 화면이라 누를 때마다 서버에 다시 물었다(탭 줄 링크는 들어가는 동안 모양까지만 미리 받음)
 *   ② 들어가는 동안 모양(loading.tsx)에 제목이 없어 머리줄 · 탭 줄 사이가 통째로 비었다 ③ 그 빈 모양이 한 번 뜨면 React 가 최소 0.3초 붙잡아 둔다.
 * 규칙(휴대폰 폭 · 운영자 합성 계정 · 가짜 AI):
 *   ① 탭을 누른 뒤 주소가 바뀐 첫 그림부터 끝까지 탭 줄이 보이고, 옆 화면 넷(둘러보기 · 사람 · 보관함 · 나)은 그 화면 제목(h1)이 보인다 — 처음 가는 탭도
 *   ② 진짜 화면이 떠도 제목이 움직이지 않는다(들어가는 동안과 같은 자리 ±1px)
 *   ③ 한 번 가 본 탭을 다시 누르면 0.15초 안에 진짜 화면(들어가는 동안 모양이 아님)
 * 원천 쪽 시험: scripts/tab-switch-skeleton.test.ts(탭 줄 미리 받기 · 들어가는 동안 모양 = 그 화면 파일의 같은 제목 부품)
 */
const TABS = [
  { id: "explore", label: "둘러보기", href: "/plan/explore", title: "둘러보기" },
  { id: "people", label: "사람", href: "/plan/people", title: "사람" },
  { id: "files", label: "보관함", href: "/plan/files", title: "보관함" },
  { id: "my", label: "내 설정", href: "/plan/my", title: "내 설정" },
  { id: "talk", label: "대화", href: "/plan/talk", title: null },
];

export default async function tabSwitchSkeleton({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 탭 전환 뼈대 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await page.waitForSelector("[data-talk-tabs]", { timeout: 60000 });
  const agreed = await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) })).then(r => r.status)`).catch(() => 0);
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  // 동의 기록 뒤 새로 열어 동의 창이 없는 화면에서 — 탭 줄 링크를 미리 받을 시간을 준다
  await page.goto(`${BASE}/plan/talk`, { waitUntil: "networkidle2", timeout: 120000 });
  await page.waitForSelector("[data-talk-tabs]", { timeout: 60000 });
  await sleep(1500);

  for (const round of [1, 2]) {
    for (const tab of TABS) {
      const frames = await page.evaluate(async ({ label, href, title }) => {
        const out = [];
        const start = performance.now();
        const look = () => {
          const tabs = document.querySelector("[data-talk-tabs]");
          const tabsBox = tabs?.getBoundingClientRect();
          const frame = document.querySelector("[data-talk-frame]");
          const h1 = title ? [...(frame?.querySelectorAll("h1") ?? [])].find((el) => el.textContent?.trim() === title && el.getBoundingClientRect().height > 0) : null;
          const box = h1?.getBoundingClientRect();
          out.push({ t: Math.round(performance.now() - start), path: location.pathname, tabs: Boolean(tabsBox && tabsBox.height > 0 && tabsBox.bottom <= innerHeight + 1), state: frame?.getAttribute("data-talk") ?? null, title: box ? { x: Math.round(box.left), y: Math.round(box.top) } : null });
        };
        const done = new Promise((resolve) => { const tick = () => { look(); if (performance.now() - start < 2500) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); });
        document.querySelector(`[data-talk-tabs] a[aria-label="${label}"]`)?.click();
        await done;
        return out;
      }, tab);
      const after = frames.filter((frame) => frame.path === tab.href);
      const name = `${round === 1 ? "처음" : "다시"} ${tab.label}`;
      if (!after.length) { fail(`${name}: 탭을 눌러도 주소가 ${tab.href} 로 바뀌지 않았어요`); continue; }
      const noTabs = after.find((frame) => !frame.tabs);
      if (noTabs) fail(`${name}: 누른 뒤 ${noTabs.t}ms 그림에 탭 줄이 없어요`);
      if (tab.title) {
        const noTitle = after.find((frame) => !frame.title);
        if (noTitle) fail(`${name}: 누른 뒤 ${noTitle.t}ms 그림에 제목 '${tab.title}'이 없어요(화면 상태 ${noTitle.state})`);
        const first = after.find((frame) => frame.title), last = [...after].reverse().find((frame) => frame.title);
        if (first && last && (Math.abs(first.title.x - last.title.x) > 1 || Math.abs(first.title.y - last.title.y) > 1)) fail(`${name}: 진짜 화면이 뜨며 제목이 움직였어요(${first.title.x},${first.title.y} → ${last.title.x},${last.title.y})`);
      }
      const ready = after.find((frame) => frame.state && frame.state !== "loading");
      if (!ready) fail(`${name}: 2.5초가 지나도 진짜 화면이 뜨지 않았어요`);
      else if (round === 2 && ready.t > 150) fail(`${name}: 다시 누른 탭인데 진짜 화면까지 ${ready.t}ms 걸렸어요(0.15초 안이어야 — 누를 때마다 서버에 다시 묻는 중)`);
      await sleep(400);
    }
  }
}
