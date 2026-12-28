/*
 * 화면 여백 — 네 탭과 내 설정 하위 화면이 같은 여백 기준을 지키는지 실제 화면에서 잰다(375 · 412px).
 * 사장님 2026-12-16 "여백 규칙도 제대로 설정되어 있는지 전수조사해" — 전에는 알림 · 단계 · 개인정보 안내 셋만 재서, 나머지 하위 화면과 사람 · 모음함은 틀어져도 몰랐다.
 *   네 탭      큰 제목 왼 16 · 굵게 · 네 탭 모두 같은 높이에서 시작(사람 탭만 8 낮았다)
 *   하위 화면  ← 단추 왼 16 · 위 12 · 44×44, 제목 굵게 가운데, 단추 아래 21 에서 본문, 본문 좌우 16
 *   앱 연결    자기 머리줄(← 제목 +)을 쓰지만 제목은 하위 화면과 같은 크기 · 굵기
 * 목록에 없는 하위 화면이 생기면 소스 시험(scripts/rule-screen-gaps.test.ts G4)이 잡는다. 스위치가 꺼졌거나 자료가 없어 못 여는 화면(404 · 다른 틀)은 건너뛴다.
 */
import { mv, px } from "../../lib/measured/index.mjs";

const TABS = [["/plan/explore", "찾아보기"], ["/plan/people", "사람"], ["/plan/files", "모음함"], ["/plan/my", "내 설정"]];
const SUBS = ["/plan/my/account-security", "/plan/my/activity", "/plan/my/ai-consent", "/plan/my/alerts", "/plan/my/app-lock", "/plan/my/autonomy", "/plan/my/connection-settings", "/plan/my/connection-settings/naver",
  "/plan/my/lock", "/plan/my/privacy", "/plan/my/protection", "/plan/my/protection/devices", "/plan/my/protection/two-factor", "/plan/my/social", "/plan/my/vault-info", "/plan/my/widget", "/plan/my/channel", "/plan/my/channel/naver", "/plan/my/channel/naver/text", "/plan/settings/preferences", "/plan/settings/security", "/plan/me", "/plan/info",
  // 화면 부품 안에서 SubScreen 을 쓰는 화면 — [id] 자리는 naver 로 적는다(없는 자료면 404 라 건너뛴다)
  "/account/support", "/plan/people/learn", "/plan/people/learn/naver", "/plan/people/work-map", "/plan/explore/showcase/naver", "/plan/explore/open/naver", "/plan/explore/open/new"];
// 값은 실측 표(lib/measured/registry.json)에서 읽는다 — ← 단추 위(12) · 단추 아래(21)는 표에 줄이 없는 SubScreen 틀 값(app/plan/my/my.module.css .sub · .subBody)
// 옛 틀(BusinessAppChrome)의 휴대폰 머리줄 — 원 단추 자리 · 제목은 하위 화면과 같다(오른쪽은 프로필 원이라 본문 시작 자리는 화면마다 다르다 — 재지 않는다)
// 앱 · 서비스 연결은 옛 틀이 아니다 — 옛 주소는 나 탭 화면(/plan/my/apps, 아래 따로 잼)으로 보내기만 한다
// 옛 설정 주소 둘(/plan/settings · /plan/settings/devices)은 내 설정으로 보내기만 한다(위 네 탭에서 잰다)
// 닫은 화면 둘도 같다 — 주소를 열면 내 설정(못 여는 계정은 내 계정)에 닿는다
const MOVED = ["/plan/settings", "/plan/settings/devices", "/plan/my/character", "/plan/my/app-prefs"];
const OLD = ["/plan/agent", "/plan/agent/offices", "/plan/inquiries", "/plan/homepage"];
const SIDE = mv("talk/pageTitle.left"), BACK = mv("mv5/subScreen.back"), BIG = px("talk/pageTitle.size"), TITLE = px("apps/head.titleSize"), WEIGHT = String(mv("talk/pageTitle.weight")), APPS_WEIGHT = String(mv("apps/head.titleWeight"));
const BACK_TOP = 12, BELOW = 21;

export default async function screenGaps({ page, BASE, mobile, sleep, violations }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fmy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const width of [375, 412]) {
    await page.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
    const tops = [];
    for (const [path, name] of TABS) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() === 404) continue;
      await sleep(800);
      const got = await page.evaluate(`(() => { const h = [...document.querySelectorAll("h1")].find((el) => el.getBoundingClientRect().width > 0); if (!h) return null; const r = h.getBoundingClientRect(), cs = getComputedStyle(h); return { left: r.left, top: r.top + scrollY, size: cs.fontSize, weight: cs.fontWeight }; })()`).catch(() => null);
      if (!got) { violations.push(`${width}px · ${name} · 큰 제목이 없어요`); continue; }
      if (Math.abs(got.left - SIDE) > 1) violations.push(`${width}px · ${name} · 큰 제목 왼 ${Math.round(got.left)} ≠ ${SIDE}`);
      if (got.size !== BIG || got.weight !== WEIGHT) violations.push(`${width}px · ${name} · 큰 제목 ${got.size}/${got.weight} ≠ ${BIG}/${WEIGHT}`);
      tops.push([name, got.top]);
    }
    for (const [name, top] of tops) if (Math.abs(top - tops[0][1]) > 1) violations.push(`${width}px · ${name} · 큰 제목 높이 ${Math.round(top)} ≠ ${tops[0][0]} ${Math.round(tops[0][1])}(네 탭 제목은 같은 높이)`);

    for (const path of MOVED) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await sleep(300);
      const at = new URL(page.url()).pathname;
      if (!res || res.status() === 404 || !["/plan/my", "/plan/me"].includes(at)) violations.push(`${width}px · ${path} · 내 설정으로 가지 않아요(${at})`);
    }

    for (const path of SUBS) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() === 404) continue;
      await sleep(600);
      const got = await page.evaluate(`(() => {
        const sub = document.querySelector("[data-my-sub]"), back = document.querySelector("[data-my-back]"); if (!sub || !back) return null;
        const h = sub.querySelector("h1"), body = sub.querySelector("header + div"), vw = document.documentElement.clientWidth;
        const b = back.getBoundingClientRect(), hr = h?.getBoundingClientRect(), cs = h ? getComputedStyle(h) : null, br = body?.getBoundingClientRect();
        return { id: sub.getAttribute("data-my-sub"), back: { left: b.left, top: b.top + scrollY, w: b.width, h: b.height, bottom: b.bottom + scrollY }, title: cs ? { size: cs.fontSize, weight: cs.fontWeight, align: cs.textAlign, mid: hr.left + hr.width / 2 } : null, body: br ? { top: br.top + scrollY, left: br.left, right: vw - br.right } : null, vw };
      })()`).catch(() => null);
      if (!got) continue; // 로그인 안내 · 다른 틀(자료가 없어 못 여는 화면)
      const at = `${width}px · 하위 화면 ${path}`, off = (a, b) => Math.abs(a - b) > 1;
      if (off(got.back.left, SIDE) || off(got.back.top, BACK_TOP)) violations.push(`${at} · ← 단추 자리 ${Math.round(got.back.left)},${Math.round(got.back.top)} ≠ ${SIDE},${BACK_TOP}`);
      if (off(got.back.w, BACK) || off(got.back.h, BACK)) violations.push(`${at} · ← 단추 ${Math.round(got.back.w)}×${Math.round(got.back.h)} ≠ ${BACK}×${BACK}`);
      if (!got.title) violations.push(`${at} · 제목이 없어요`);
      else {
        if (got.title.size !== TITLE || got.title.weight !== WEIGHT || got.title.align !== "center") violations.push(`${at} · 제목 ${got.title.size}/${got.title.weight}/${got.title.align} ≠ ${TITLE}/${WEIGHT}/center`);
        if (off(got.title.mid, got.vw / 2)) violations.push(`${at} · 제목이 가운데가 아니에요(${Math.round(got.title.mid)} ≠ ${Math.round(got.vw / 2)})`);
      }
      if (!got.body) violations.push(`${at} · 본문이 없어요`);
      else {
        if (off(got.body.top - got.back.bottom, BELOW)) violations.push(`${at} · ← 단추 아래 → 본문 ${Math.round(got.body.top - got.back.bottom)} ≠ ${BELOW}`);
        if (off(got.body.left, SIDE) || off(got.body.right, SIDE)) violations.push(`${at} · 본문 좌우 ${Math.round(got.body.left)}/${Math.round(got.body.right)} ≠ ${SIDE}/${SIDE}`);
      }
    }

    for (const path of OLD) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() === 404) continue;
      await sleep(600);
      const got = await page.evaluate(`(() => {
        const bar = [...document.querySelectorAll('header[class*="settingsBar"]')].find((el) => el.getBoundingClientRect().height > 0); if (!bar) return null;
        const back = bar.querySelector("a, button"), h = bar.querySelector("h1, strong"); if (!back || !h) return null;
        const b = back.getBoundingClientRect(), cs = getComputedStyle(h);
        return { left: b.left, top: b.top + scrollY, w: b.width, h: b.height, size: cs.fontSize, weight: cs.fontWeight, align: cs.textAlign };
      })()`).catch(() => null);
      if (!got) continue; // 이 머리줄을 안 쓰는 화면(작업실로 넘어감 · 단추 줄이 있는 화면)
      const at = `${width}px · 옛 틀 ${path}`;
      if (Math.abs(got.left - SIDE) > 1 || Math.abs(got.top - BACK_TOP) > 1) violations.push(`${at} · 원 단추 자리 ${Math.round(got.left)},${Math.round(got.top)} ≠ ${SIDE},${BACK_TOP}`);
      if (Math.abs(got.w - BACK) > 1 || Math.abs(got.h - BACK) > 1) violations.push(`${at} · 원 단추 ${Math.round(got.w)}×${Math.round(got.h)} ≠ ${BACK}×${BACK}`);
      if (got.size !== TITLE || got.weight !== WEIGHT || got.align !== "center") violations.push(`${at} · 제목 ${got.size}/${got.weight}/${got.align} ≠ ${TITLE}/${WEIGHT}/center`);
    }

    const res = await page.goto(`${BASE}/plan/my/apps`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (res && res.status() !== 404) {
      await sleep(600);
      const title = await page.evaluate(`(() => { const h = document.querySelector("[data-apps-title]"); if (!h) return null; const cs = getComputedStyle(h); return cs.fontSize + "/" + cs.fontWeight; })()`).catch(() => null);
      if (title && title !== `${TITLE}/${APPS_WEIGHT}`) violations.push(`${width}px · 앱 · 서비스 연결 · 제목 ${title} ≠ ${TITLE}/${APPS_WEIGHT}(하위 화면 제목과 같게)`);
    }
  }
}
