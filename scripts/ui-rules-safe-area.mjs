/*
 * 화면 규칙(폴더 scripts/ui-rules.d/safe-area.mjs) — 앱의 위 상태 표시줄 · 아래 홈 막대 자리 색 = 화면 바탕(scripts/ui-rules.d/safe-area.mjs 가 부른다. 소스 쪽은 scripts/screen-backdrop.test.ts).
 *   아이폰 앱은 그 자리를 웹 문서(html) 바탕으로 칠한다(AppDelegate · underPageBackgroundColor). 그래서 손님 화면마다 계산된 html 바탕이
 *   그 화면 맨 바깥(data-screen-bg)의 계산된 바탕과 같아야 한다 — 2026-12-04 앱 캡처에서 흰 · 회색 화면 위아래가 연보라 #F6F5FF 였다.
 *   화면: 대화 · 찾아보기 · 사람 · 모음함 · 내 설정 · 내 설정 하위(얼마나 맡기실래요). 값은 실측(대화 · 찾아보기 · 모음함 흰 / 사람 · 나 회색 #F7F7F7).
 */
import { tlRgb } from "../lib/look/toss.mjs";

const SCREENS = [
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 대화 화면 바탕은 lib/look/ours.json toss --tl-screen(실측 흰색은 registry 에 그대로)
  ["대화", "/plan/talk?new=1", tlRgb("--tl-screen")],
  ["찾아보기", "/plan/explore", "rgb(255, 255, 255)"],
  ["사람", "/plan/people", "rgb(255, 255, 255)"], // 새 모양(2026-12-16 lib/look/tabs-look.json) — 흰 바탕
  ["모음함", "/plan/files", "rgb(255, 255, 255)"],
  ["내 설정", "/plan/my", "rgb(255, 255, 255)"], // 새 모양 — 흰 바탕
  ["얼마나 맡기실래요", "/plan/my/autonomy", "rgb(255, 255, 255)"], // 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · lib/look/sub-v2-rest-my.json) — 하위 화면도 흰 바탕
];

export async function safeAreaRule({ page, BASE, width, violations, sleep }) {
  for (const [name, path, want] of SCREENS) {
    const at = `${width}px · ${name} · 상태 표시줄 · 홈 막대 색`;
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-screen-bg]", { timeout: 20000 }).catch(() => {});
    await sleep(200);
    const seen = await page.evaluate(`(() => { const screen = [...document.querySelectorAll("[data-screen-bg]")].pop(); if (!screen) return null;
      return { html: getComputedStyle(document.documentElement).backgroundColor, body: getComputedStyle(document.body).backgroundColor, screen: getComputedStyle(screen).backgroundColor, tone: screen.getAttribute("data-screen-bg") }; })()`).catch(() => null);
    if (!seen) { violations.push(`${at} · 화면 맨 바깥에 data-screen-bg 가 없어요`); continue; }
    if (seen.html !== seen.screen) violations.push(`${at} · 문서 바탕(${seen.html})이 화면 바탕(${seen.screen})과 달라요 — 앱 위아래에 다른 색 띠가 생겨요`);
    if (seen.body !== seen.screen) violations.push(`${at} · body 바탕(${seen.body})이 화면 바탕(${seen.screen})과 달라요 — 앱이 칠하는 페이지 바탕은 body 를 따른다`);
    if (seen.screen !== want) violations.push(`${at} · 화면 바탕이 실측 ${want} 가 아니에요(${seen.screen} · ${seen.tone})`);
  }
}
