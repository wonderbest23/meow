/*
 * 소개 화면 휴대폰 판 속 화면 = 진짜 휴대폰 화면(375 × 812) 한 장을 통째로 줄인 것 — 잘림 · 넘침 · 모서리 먹힘 없음(검사 몸통 scripts/ui-rules-phone-fit.mjs),
 * 그 화면의 머리줄에도 '누를 수 없는 단추 모양'이 없다(scripts/ui-rules-head-look.mjs).
 * 375(휴대폰 · 판 211.5 × 459.6) · 1440(넓은 화면 · 판 284 × 616 — 소개 화면은 PC 휴대폰 틀을 벗고 맨 위 창에 넓게 뜬다)에서
 * 움직임 줄이기로 열어(자동 넘김 없음 · 답까지 뜬 장면) 알약 넷을 하나씩 고르고 장면마다 잰다.
 */
import { PHONE_FIT } from "../ui-rules-phone-fit.mjs";
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";
import { mv } from "../../lib/measured/index.mjs";

/*
 * 참고 소개 사이트 실측(11 문서 4장 · lib/measured/registry.json intro/intro.phone.*): 판 212 × 460(휴대폰) · 284 × 616(넓은 화면), 반지름 27.4 · 36.76,
 * 판 속은 상태 표시줄 · 머리줄 · 대화 · 입력창 · 아래 탭까지 실제 앱 화면 그대로. 높이는 실측 표에 없어 판 비율(460 / 212 · 616 / 284)로 본다.
 */
const PHONE = (wide) => ({ width: mv(`intro/intro.phone.width.${wide ? "w" : "m"}`), radius: mv(`intro/intro.phone.radius.${wide ? "w" : "m"}`), height: wide ? 616 : 460 });
const PARTS = (sel) => {
  const screen = document.querySelector(sel), phone = screen?.parentElement, r = phone?.getBoundingClientRect();
  const has = (q) => !!screen?.querySelector(q);
  return { width: r?.width ?? 0, height: r?.height ?? 0, radius: phone ? parseFloat(getComputedStyle(phone).borderTopLeftRadius) : 0, status: has("[data-phone-part=status]"), head: has("[data-talk-head]"), thread: has("[data-phone-part=thread] [data-talk-bubble]"), composer: has("[data-phone-part=composer]"), tabs: has("[data-talk-tabs]") };
};

export default async function introPhoneFit({ page, BASE, width, mobile, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || typeof page.emulateMediaFeatures !== "function") return;
  const at = `${width}px · 소개 휴대폰 화면`;
  const view = mobile ? page : (page.top ?? page);
  await view.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  try {
    await view.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await view.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`).catch(() => {});
    await view.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    // 넓은 화면: 틀 안에서 뜬 소개 화면이 맨 위 창을 다시 불러 넓게 뜬다 — 맨 위 문서에 소개 화면이 설 때까지
    let ready = false;
    for (let i = 0; i < 60 && !ready; i++) { ready = await view.evaluate(`!!document.querySelector("[data-intro-site] [data-intro-phone]")`).catch(() => false); if (!ready) await sleep(250); }
    if (!ready) { violations.push(`${at} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 소개 화면 휴대폰 판이 없어요`); return; }
    await sleep(800);
    const count = await view.evaluate(`document.querySelectorAll("#intro button[aria-pressed]").length`).catch(() => 0);
    if (!count) violations.push(`${at} · 알약이 없어요`);
    for (let i = 0; i < count; i++) {
      const label = await view.evaluate(`(() => { const b = document.querySelectorAll("#intro button[aria-pressed]")[${i}]; b.click(); document.querySelector("[data-intro-phone]").scrollIntoView({ block: "center" }); return b.innerText.trim(); })()`);
      await sleep(500);
      for (const line of await view.evaluate(PHONE_FIT).catch((error) => [`재기 실패 ${String(error).slice(0, 100)}`])) violations.push(`${at} · '${label}' · ${line}`);
      const want = PHONE(!mobile), got = await view.evaluate(PARTS, "[data-intro-phone] > [data-on]").catch(() => null);
      if (!got || Math.abs(got.width - want.width) > 1 || Math.abs(got.height - want.height) > 1 || Math.abs(got.radius - want.radius) > 0.1) violations.push(`${at} · '${label}' · 판 ${got?.width} × ${got?.height} · r${got?.radius} ≠ 실측 ${want.width} × ${want.height} · r${want.radius}`);
      for (const part of ["status", "head", "thread", "composer", "tabs"]) if (!got?.[part]) violations.push(`${at} · '${label}' · 판 속 화면에 ${({ status: "상태 표시줄", head: "머리줄", thread: "대화 말풍선", composer: "입력창", tabs: "아래 탭 줄" })[part]}이 없어요(실측: 실제 앱 화면 그대로)`);
      for (const line of await view.evaluate(HEAD_LOOK, "[data-intro-phone] > [data-on] [data-talk-head]").catch((error) => [`재기 실패 ${String(error).slice(0, 100)}`])) violations.push(`${at} · '${label}' · ${line}`);
    }
  } finally {
    await view.evaluate(`document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
    await view.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]).catch(() => {});
  }
}
