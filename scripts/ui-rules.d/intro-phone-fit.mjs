/*
 * 소개 화면 휴대폰 판 속 화면 = 진짜 휴대폰 화면(실측 표 intro/intro.phone.screen.* — 짐작 375 × 812) 한 장을 통째로 줄인 것 — 잘림 · 넘침 · 모서리 먹힘 없음(검사 몸통 scripts/ui-rules-phone-fit.mjs),
 * 그 화면의 머리줄에도 '누를 수 없는 단추 모양'이 없다(scripts/ui-rules-head-look.mjs).
 * 375(휴대폰) · 1440(PC — 2026-12-25 사장님 "폭을 실제 모바일처럼": 첫 화면도 휴대폰 틀 안에 뜬다) 모두 판 212 × 460,
 * 틀을 쓰지 않는 넓은 화면(태블릿 1024)은 판 284 × 616 에서
 * 움직임 줄이기로 열어(자동 넘김 없음 · 답까지 뜬 장면) 알약 넷을 하나씩 고르고 장면마다 잰다.
 */
import { PHONE_FIT } from "../ui-rules-phone-fit.mjs";
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";
import { mv } from "../../lib/measured/index.mjs";

/* 판 속 화면 논리 크기 — 실측 표의 짐작 줄(unmeasured · 이유는 표에) */
const SCREEN = { width: mv("intro/intro.phone.screen.width"), height: mv("intro/intro.phone.screen.height") };

/*
 * 참고 소개 사이트 실측(11 문서 4장 · lib/measured/registry.json intro/intro.phone.*): 판 212 × 460(휴대폰) · 284 × 616(넓은 화면), 반지름 27.4 · 36.76,
 * 판 속은 상태 표시줄 · 머리줄 · 대화 · 입력창 · 아래 탭까지 실제 앱 화면 그대로. 높이도 실측 표(intro/intro.phone.height.*)에서 읽는다.
 */
/* PC 는 틀 안(휴대폰 폭)이라 휴대폰 판이다. 넓은 판(284 × 616)은 틀을 쓰지 않는 넓은 화면 — 태블릿 · 가로로 돌린 휴대폰 — 에서 뜬다 */
const TABLET = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PHONE = (wide) => ({ width: mv(`intro/intro.phone.width.${wide ? "w" : "m"}`), radius: mv(`intro/intro.phone.radius.${wide ? "w" : "m"}`), height: mv(`intro/intro.phone.height.${wide ? "w" : "m"}`) });
const PARTS = (sel) => {
  const screen = document.querySelector(sel), phone = screen?.parentElement, r = phone?.getBoundingClientRect();
  const has = (q) => !!screen?.querySelector(q);
  return { width: r?.width ?? 0, height: r?.height ?? 0, radius: phone ? parseFloat(getComputedStyle(phone).borderTopLeftRadius) : 0, status: has("[data-phone-part=status]"), head: has("[data-talk-head]"), thread: has("[data-phone-part=thread] [data-talk-bubble]"), composer: has("[data-phone-part=composer]"), tabs: has("[data-talk-tabs]") };
};

/* 판 속 장면의 색(바탕 · 글자 · 테두리 · 채움) — 어두운 테마로 바꿔도 같아야 한다(판 속은 늘 손님이 보는 밝은 앱 화면) */
const COLORS = () => {
  const screen = document.querySelector("[data-intro-phone] > [data-on]");
  return screen ? [screen, ...screen.querySelectorAll("*")].map((el, i) => { const s = getComputedStyle(el); return `${i}:${el.tagName.toLowerCase()}${el.getAttribute("aria-label") ? `'${el.getAttribute("aria-label")}'` : ""} ${s.backgroundColor} | ${s.color} | ${s.borderTopColor} | ${s.fill}`; }) : [];
};
const THEME = (dark) => { const html = document.documentElement; if (dark === null) html.removeAttribute("data-intro-theme-was"); const was = html.getAttribute("data-app-theme"); if (dark) { html.setAttribute("data-intro-theme-was", was ?? ""); html.setAttribute("data-app-theme", "dark"); } else { const before = html.getAttribute("data-intro-theme-was"); if (before) html.setAttribute("data-app-theme", before); else html.removeAttribute("data-app-theme"); html.removeAttribute("data-intro-theme-was"); } };

export default async function introPhoneFit({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || typeof page.emulateMediaFeatures !== "function") return;
  await fit({ view: page, BASE, at: `${width}px · 소개 휴대폰 화면`, wide: false, violations, sleep }); // PC 는 틀 안(ui-rules.mjs inPhoneFrame)
  if (width < 1000) return;
  // 넓은 판 — 틀을 쓰지 않는 태블릿 한 번(로그인 전 새 칸)
  const context = await page.browser().createBrowserContext();
  try {
    const tablet = await context.newPage();
    await tablet.setUserAgent(TABLET);
    await tablet.setViewport({ width: 1024, height: 768, isMobile: true, hasTouch: true });
    await fit({ view: tablet, BASE, at: "1024px 태블릿 · 소개 휴대폰 화면", wide: true, violations, sleep });
  } finally { await context.close().catch(() => {}); }
}

async function fit({ view, BASE, at, wide, violations, sleep }) {
  await view.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  try {
    await view.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await view.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`).catch(() => {});
    await view.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    // PC 는 바깥 창이 틀을 그린 뒤 그 안에 소개 화면이 선다 — 틀 안에 설 때까지
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) { ready = await view.evaluate(`!!document.querySelector("[data-intro-site] [data-intro-phone]")`).catch(() => false); if (!ready) await sleep(250); }
    if (!ready) { violations.push(`${at} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 소개 화면 휴대폰 판이 없어요`); return; }
    await sleep(800);
    const count = await view.evaluate(`document.querySelectorAll("#intro button[aria-pressed]").length`).catch(() => 0);
    if (!count) violations.push(`${at} · 알약이 없어요`);
    for (let i = 0; i < count; i++) {
      const label = await view.evaluate(`(() => { const b = document.querySelectorAll("#intro button[aria-pressed]")[${i}]; b.click(); document.querySelector("[data-intro-phone]").scrollIntoView({ block: "center" }); return b.innerText.trim(); })()`);
      await sleep(500);
      for (const line of await view.evaluate(PHONE_FIT, SCREEN).catch((error) => [`재기 실패 ${String(error).slice(0, 100)}`])) violations.push(`${at} · '${label}' · ${line}`);
      const want = PHONE(wide), got = await view.evaluate(PARTS, "[data-intro-phone] > [data-on]").catch(() => null);
      // 판 크기 · 반지름은 실측 그대로(허용 오차 없음 — 211.5 같은 반 픽셀도 걸린다)
      if (!got || got.width !== want.width || got.height !== want.height || got.radius !== want.radius) violations.push(`${at} · '${label}' · 판 ${got?.width} × ${got?.height} · r${got?.radius} ≠ 실측 ${want.width} × ${want.height} · r${want.radius}`);
      for (const part of ["status", "head", "thread", "composer", "tabs"]) if (!got?.[part]) violations.push(`${at} · '${label}' · 판 속 화면에 ${({ status: "상태 표시줄", head: "머리줄", thread: "대화 말풍선", composer: "입력창", tabs: "아래 탭 줄" })[part]}이 없어요(실측: 실제 앱 화면 그대로)`);
      const light = await view.evaluate(COLORS).catch(() => []);
      await view.evaluate(THEME, true).catch(() => {}); await sleep(100);
      const dark = await view.evaluate(COLORS).catch(() => []);
      await view.evaluate(THEME, false).catch(() => {});
      const changed = light.filter((line, i) => dark[i] !== line);
      if (changed.length) violations.push(`${at} · '${label}' · 어두운 테마에서 판 속 색이 ${changed.length}곳 바뀌어요(판 속은 늘 밝은 화면) — 예: ${changed[0]} → ${dark[light.indexOf(changed[0])]}`);
      for (const line of await view.evaluate(HEAD_LOOK, "[data-intro-phone] > [data-on] [data-talk-head]").catch((error) => [`재기 실패 ${String(error).slice(0, 100)}`])) violations.push(`${at} · '${label}' · ${line}`);
    }
  } finally {
    await view.evaluate(`document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
    await view.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]).catch(() => {});
  }
}
