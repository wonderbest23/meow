/*
 * 아래에서 올라오는 시트가 열렸을 때의 모양 — 모든 시트에 같은 규칙(2026-12-06 사장님: AI 동의 시트가 위가 잘린 채 열렸다 — 손잡이 · 제목 · 설명이 안 보이고 '받는 곳'이 반쯤 잘림).
 *   ① 제목이 화면에 보인다(시트 안 스크롤 · 화면 밖에 잘리지 않는다)
 *   ② 안쪽 스크롤 위치가 0 이다 — 열 때 초점이 간 곳도 맨 위에서 보이는 자리다(초점이 아래 링크로 가면 아이폰 사파리가 그쪽으로 내려 연다 — 위가 잘린 까닭)
 *   ③ 단추 줄이 보인다 — 내용만 스크롤하고 단추 줄은 아래에 붙인다(단추 줄이 없는 목록 시트는 표에 까닭을 적는다)
 * 휴대폰 두 높이(375×812 · 375×667)에서 실제로 열어 잰다. 시트 CSS 가 새로 생기면 scripts/sheet-open-top.test.ts 가 이 표에 장면 · 까닭이 있는지 본다.
 * 크롬은 초점 때문에 내려가는 스크롤을 바로 되돌려 ②가 안 보일 수 있어 '초점 간 곳이 맨 위에서 보이는가'를 함께 잰다(아이폰 사파리에서 실제로 내려가는 원인).
 */
import { pickPart } from "../explore-pick.mjs";
const HEIGHTS = [812, 667];

/** 이 규칙이 여는 시트 — css: 그 시트의 CSS 파일(시험이 대조) · open: 열고 시트 선택자를 돌려준다 */
export const SHEET_SCENES = [
  {
    id: "ai-consent-settings", operator: true, css: "components/ai-consent/ai-consent.module.css", what: "AI 국외 이전 동의 시트(내 설정 스위치 — 시트로 남는 길 'settings')",
    sheet: "dialog[data-ai-consent=ask]", title: "#ai-consent-title", actions: "[data-ai-consent-agree]",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/my/ai-consent")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-ai-consent-switch] input:not(:disabled)", { timeout: 20000 }).catch(() => {});
      page.__consentWasOn = await page.evaluate(() => document.querySelector("[data-ai-consent-switch] input")?.checked === true);
      if (page.__consentWasOn) {
        await page.evaluate(() => document.querySelector("[data-ai-consent-switch] input")?.click());
        await page.waitForFunction(() => document.querySelector("[data-ai-consent-switch] input")?.checked === false && !document.querySelector("[data-ai-consent-switch] input")?.disabled, { timeout: 10000 }).catch(() => {});
      }
      await page.evaluate(() => document.querySelector("[data-ai-consent-switch] input")?.click());
      await page.waitForSelector("dialog[data-ai-consent=ask]", { timeout: 10000 }).catch(() => {});
      await sleep(900);
    },
    async close({ page, sleep }) {
      await page.evaluate(() => document.querySelector("[data-ai-consent-decline]")?.click()); await sleep(400);
      await page.evaluate(() => document.querySelector("[data-ai-consent-close]")?.click()); await sleep(300);
      // 처음 상태로 — 켜져 있었으면 다시 동의(뒤 규칙이 '이미 동의한 운영자'를 본다)
      if (page.__consentWasOn) await page.evaluate(() => fetch("/api/consent/ai").then((r) => r.json()).then((s) => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))).catch(() => {});
    },
  },
  {
    id: "explore", operator: true, css: "app/plan/explore/explore.module.css", what: "둘러보기 상세 시트",
    sheet: "dialog[data-explore-sheet]", title: "dialog[data-explore-sheet] h2", actions: "[data-explore-sheet-start], [data-explore-sheet-soon]",
    // 일감마다 시트 길이가 다르다('직접 하실 일' 단계가 긴 것) — 전부 연다
    async variants({ page, BASE, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-explore-open]", { timeout: 20000 }).catch(() => {});
      await pickPart(page, "[data-explore-chip=all]").catch(() => false);
      return page.evaluate(() => [...new Set([...document.querySelectorAll("[data-explore-open]")].map((el) => el.getAttribute("data-explore-open")))]).catch(() => []);
    },
    async open({ page, sleep, key }) {
      await page.evaluate((id) => document.querySelector(`[data-explore-open="${id}"]`)?.click(), key);
      await sleep(900);
    },
    async close({ page, sleep }) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); },
  },
  {
    id: "explore-sample", operator: true, css: "app/plan/explore/explore.module.css", what: "둘러보기 상세 시트 › 예시 전체(같은 시트 안에서 바뀐다)",
    sheet: "dialog[data-explore-sheet]", title: "dialog[data-explore-sheet] h2", actions: "[data-explore-sheet-start]",
    // 표가 있는 긴 것 · 글만 있는 것 · 파일을 붙인 것
    async variants({ page, BASE, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/explore")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-explore-open]", { timeout: 20000 }).catch(() => {});
      await pickPart(page, "[data-explore-chip=all]").catch(() => false);
      return ["cost-sheet", "review-reply", "receipt-sort"];
    },
    async open({ page, sleep, key }) {
      await page.evaluate((id) => document.querySelector(`[data-explore-open="${id}"]`)?.click(), key);
      await page.waitForSelector("button[data-explore-sheet-sample]", { timeout: 10000 }).catch(() => {});
      await page.evaluate(() => { document.querySelector("[data-explore-sheet-body]")?.scrollTo(0, 9999); document.querySelector("button[data-explore-sheet-sample]")?.click(); });
      await page.waitForSelector("[data-explore-sheet-whole]", { timeout: 10000 });
      await sleep(400);
    },
    async close({ page, sleep }) { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); } },
  },
  {
    id: "showcase-owner", operator: true, css: "app/plan/explore/explore.module.css", what: "사업 구경 › 사장 프로필 시트",
    sheet: "[data-showcase-owner-sheet]", title: "[data-showcase-owner-sheet] h2", actions: "[data-showcase-owner-close]",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/explore/showcase/alley-lunchbox")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-showcase-owner-open]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => document.querySelector("[data-showcase-owner-open]")?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.evaluate(() => document.querySelector("[data-showcase-owner-close]")?.click()); await sleep(300); },
  },
  {
    id: "people-add", operator: true, css: "components/talk-sheet.module.css", what: "사람 › 사람 추가 시트",
    sheet: "[data-people-sheet]", title: "[data-people-sheet] h2", actions: "[data-people-form] button[type=submit]",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/people")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-people-add]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => document.querySelector("[data-people-add]")?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.evaluate(() => document.querySelector("[data-people-scrim]")?.click()); await sleep(300); },
  },
  {
    id: "files-make", operator: true, css: "components/talk-sheet.module.css", what: "보관함 › 만들기 시트",
    sheet: "[data-files-sheet]", title: "[data-files-sheet] h2", actions: null, noActions: "줄마다 누르는 목록 — 단추 줄이 없다(①②만)",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/files")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-files-create]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => document.querySelector("[data-files-create]")?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.evaluate(() => document.querySelector("[data-files-scrim]")?.click()); await sleep(300); },
  },
  {
    id: "connection-choice", operator: true, css: "app/plan/my/settings-detail.module.css", what: "내 설정 › 연결 권한 · 공유 › 고르는 시트",
    sheet: "[data-choice-sheet]", title: "[data-choice-sheet] h2", actions: null, noActions: "줄을 누르면 고르고 닫히는 목록 — 단추 줄이 없다(①②만)",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/my/connection-settings/naver")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-permission]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => document.querySelector("[data-permission]")?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); },
  },
  {
    id: "profile-menu", css: "app/plan/ProfileMenu.module.css", what: "내 사업 › 프로필 메뉴 시트(휴대폰)",
    sheet: "[role=dialog][aria-label='프로필 메뉴'][data-anchor=sheet]", title: "[role=dialog][aria-label='프로필 메뉴'] p", actions: null, noActions: "메뉴 목록 — 단추 줄이 없다(①②만)",
    async open({ page, BASE, sleep, uid }) {
      // 동의한 계정으로 — 동의 단계는 scripts/ui-rules.d/ai-consent-step.mjs 가 본다
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.evaluate(() => fetch("/api/consent/ai").then((r) => r.json()).then((s) => s.agreed ? null : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))).catch(() => {});
      // 프로필 시트는 옛 화면(내 사업)의 머리줄에 있다 — /plan 은 열 때마다 대화(틀에 프로필 단추 없음)로 가서(#751) /plan 에서는 열리지 않는다
      await page.goto(`${BASE}/plan?view=all`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("button[aria-label^='프로필 메뉴 열기']", { timeout: 15000 }).catch(() => {});
      await page.evaluate(() => [...document.querySelectorAll("button[aria-label^='프로필 메뉴 열기']")].find((el) => el.getBoundingClientRect().width > 0)?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); },
  },
  {
    // 제목 글이 없는 시트(실측 12-23: 손잡이 · 분류 줄 · 격자 · 검색 없음) — 맨 위 분류 줄이 제목 자리다
    id: "talk-emoji", operator: true, css: "app/plan/talk/talk-extras.module.css", what: "자율 채팅 › 길게 누르기 › 이모지 더 보기 시트",
    sheet: "[data-talk-emoji-sheet]", title: "[data-talk-emoji-sheet] [role=tablist]", actions: null, noActions: "이모지를 누르면 고르고 닫히는 격자 — 단추 줄이 없다(①②만)",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.evaluate(() => fetch("/api/consent/ai").then((r) => r.json()).then((s) => s.agreed ? null : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))).catch(() => {});
      await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-talk-message=assistant] [data-talk-bubble]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => { const el = [...document.querySelectorAll("[data-talk-message=assistant] [data-talk-bubble]")].at(-1); el?.scrollIntoView({ block: "center" }); el?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })); });
      await sleep(400);
      await page.evaluate(() => document.querySelector("[data-talk-react-more]")?.click());
      await sleep(900);
    },
    async close({ page, sleep }) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); },
  },
  {
    // 연결 전 시트가 가장 길다(할 수 있는 일 · 준비 3줄 · 가입 · 칸 둘) — 대화의 '연결하러 가기' 카드가 여는 주소 그대로
    id: "integrations", operator: true, css: "app/plan/my/apps/integrations.module.css", what: "앱 · 서비스 연결 › 문자 · 전자서명 업체 시트(연결 전)",
    sheet: "[data-integrations-sheet] [role=dialog]", title: "[data-integrations-sheet] h2", actions: "[data-integrations-connect]",
    async open({ page, BASE, sleep, uid }) {
      await page.goto(`${BASE}/api/dev/synthetic-login?uid=${uid}&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.evaluate(() => fetch("/api/consent/ai").then((r) => r.json()).then((s) => s.agreed ? null : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))).catch(() => {});
      await page.goto(`${BASE}/plan/my/apps?integration=solapi`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      await page.waitForSelector("[data-integrations-sheet]", { timeout: 15000 }).catch(() => {});
      await sleep(700);
    },
    async close({ page, sleep }) { await page.keyboard.press("Escape").catch(() => {}); await sleep(300); },
  },
];

/**
 * 시트 CSS 인데 이 규칙이 열지 않는 것 — 까닭 한 줄(다른 규칙 · 다른 찍기가 열거나, 지금 길에서 열리지 않는다).
 * selectors: 한 파일에 시트가 여럿이면 그중 이것만 · unusedClass: 쓰는 화면이 없는 옛 CSS(시험이 코드에 그 클래스가 없는지 본다)
 */
export const SHEET_NOT_OPENED = [
  { css: "app/plan/talk/talk.module.css", why: "대화 결과물 시트 — 제목 머리가 스크롤 밖(flex: none)에 고정이고 안은 iframe 문서라 시트 안 스크롤 · 단추 줄이 없다. 여는 장면은 scripts/ui-rules.mjs '자율 채팅(시트)'(가짜 AI 답 뒤 [열기])" },
  { css: "components/agent-handover-screen.module.css", why: "대행 넘겨받기 화면의 아래 칸 — 서버 브라우저 작업(작업 서버)이 있어야 열린다. 미리보기에는 작업 서버가 없다(scripts/agent-remote-preview/handover-shots.ts 가 따로 찍는다)" },
  { css: "app/plan/GenerationProgress.module.css", why: "계획서 만드는 중 팝업 — 옛 계획서 대화(/plan/chat, 작업실로 넘김 · ?classic=1 일 때만 남음)에서 결제 뒤 작성이 시작돼야 열린다. 지금 길(작업실)은 같은 진행을 대화 안 카드(GenerationCard)로 보여 준다" },
  { css: "components/next-services.module.css", why: "예전 사업 관리 화면(/plan/workspace › 운영 › 마케팅)의 상품 자세히 판 — 그 화면은 작업실로 넘김(?classic=1 일 때만 남음)이라 지금 길에서 열리지 않는다" },
  { css: "app/globals.css", selectors: [".address-search-sheet"], why: "주소 검색 판 — 안은 바깥 우편번호 스크립트가 그리는 iframe 하나라 시트 안 스크롤 · 단추 줄이 없고 머리(제목 · 닫기)는 판 맨 위 줄에 고정. 열면 바깥 스크립트를 불러 미리보기 · PR 검사에서 열지 않는다" },
  { css: "app/globals.css", selectors: [".op-detail"], unusedClass: "op-detail", why: "옛 화면 CSS — 지금 코드 어디에서도 이 클래스를 붙이지 않는다(시험이 확인). 지울 때는 globals.css 정리와 함께" },
];

/** 시트 하나를 잰다 — ① 제목 보임 ② 안쪽 스크롤 0 · 초점 간 곳이 맨 위에서 보임 ③ 단추 줄 보임 */
export async function measureSheet(page, scene) {
  return page.evaluate(({ sheetSel, titleSel, actionsSel }) => {
    const sheet = document.querySelector(sheetSel);
    if (!sheet || sheet.getClientRects().length === 0) return null;
    const vh = window.innerHeight;
    const scrollers = [sheet, ...sheet.querySelectorAll("*")].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
    /** 화면 · 시트 안 스크롤 칸에 잘리지 않고 다 보이는가 — scrollTop 을 바꾸지 않고 지금 자리로 잰다 */
    const seen = (el) => {
      if (!el) return { ok: false, why: "없음" };
      const r = el.getBoundingClientRect();
      if (r.height === 0) return { ok: false, why: "높이 0" };
      let top = Math.max(r.top, 0), bottom = Math.min(r.bottom, vh);
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowY)) { const ar = a.getBoundingClientRect(); top = Math.max(top, ar.top); bottom = Math.min(bottom, ar.bottom); }
        if (a === sheet) break;
      }
      return { ok: bottom - top >= r.height - 1.5, top: Math.round(r.top), bottom: Math.round(r.bottom), vh };
    };
    /** 맨 위(스크롤 0)였다면 보였을 자리인가 — 초점 간 곳 */
    const seenAtTop = (el) => {
      if (!el || !sheet.contains(el) || el === sheet) return { ok: true };
      const r = el.getBoundingClientRect();
      let shift = 0;
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { if (scrollers.includes(a)) shift += a.scrollTop; if (a === sheet) break; }
      const box = sheet.getBoundingClientRect();
      const clip = scrollers.filter((s) => s.contains(el)).map((s) => s.getBoundingClientRect());
      const bottomLimit = Math.min(vh, box.bottom, ...clip.map((c) => c.bottom));
      return { ok: r.bottom + shift <= bottomLimit + 1, tag: `${el.tagName.toLowerCase()} ${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 14)}`, bottomAtTop: Math.round(r.bottom + shift), limit: Math.round(bottomLimit) };
    };
    const box = sheet.getBoundingClientRect();
    return {
      sheet: { top: Math.round(box.top), bottom: Math.round(box.bottom), vh },
      title: seen(document.querySelector(titleSel)),
      scroll: scrollers.map((el) => Math.round(el.scrollTop)),
      focus: seenAtTop(document.activeElement),
      actions: actionsSel ? seen(document.querySelector(actionsSel)) : null,
    };
  }, { sheetSel: scene.sheet, titleSel: scene.title, actionsSel: scene.actions });
}

export default async function sheetOpenTop({ page, BASE, mobile, sleep, violations }) {
  if (!mobile) return;
  for (const height of HEIGHTS) {
    await page.setViewport({ width: 375, height, isMobile: true, hasTouch: true });
    for (const scene of SHEET_SCENES) {
      // 운영자에게만 열린 화면(미리보기 스위치 — scripts/preview/env.sh)은 운영자 계정(syn-1)으로
      const uid = scene.operator ? "syn-1" : `syn-sheet-${scene.id}-${height}`;
      const keys = scene.variants ? await scene.variants({ page, BASE, uid }) : [null];
      if (!keys.length) { violations.push(`375×${height} · 시트 열린 모양 · ${scene.what} · 검사 못 함: 열 것이 없어요(${page.url().replace(BASE, "")})`); continue; }
      for (const key of keys) await one(scene, key, uid, height);
    }
  }
  async function one(scene, key, uid, height) {
    {
      const where = `375×${height} · 시트 열린 모양 · ${scene.what}${key ? `(${key})` : ""}`;
      await scene.open({ page, BASE, sleep, uid, key });
      const m = await measureSheet(page, scene).catch(() => null);
      // 손으로 볼 때만(SHEET_SHOTS=폴더) 장면마다 한 장 — 저장소 밖 폴더로
      if (process.env.SHEET_SHOTS) await page.screenshot({ path: `${process.env.SHEET_SHOTS}/sheet-${scene.id}${key ? `-${key}` : ""}-375x${height}.png` }).catch(() => {});
      if (!m) { violations.push(`${where} · 검사 못 함: 시트가 열리지 않았어요(${page.url().replace(BASE, "")})`); return; }
      if (!m.title.ok) violations.push(`${where} · ① 제목이 화면에 다 보이지 않아요(${JSON.stringify(m.title)})`);
      if (m.scroll.some((top) => top > 1)) violations.push(`${where} · ② 열자마자 안쪽이 ${m.scroll.join(" · ")}px 내려가 있어요(맨 위가 잘려 보여요)`);
      if (!m.focus.ok) violations.push(`${where} · ② 열 때 초점이 맨 위에서 안 보이는 곳(${m.focus.tag} · 아래 ${m.focus.bottomAtTop} > ${m.focus.limit})으로 가요 — 아이폰 사파리는 그쪽으로 내려 열어 위가 잘려요`);
      if (scene.actions && !m.actions?.ok) violations.push(`${where} · ③ 단추 줄이 화면 밖이에요(${JSON.stringify(m.actions)}) — 내용만 스크롤하고 단추 줄은 아래에 붙여야 해요`);
      await scene.close({ page, sleep }).catch(() => {});
    }
  }
}
