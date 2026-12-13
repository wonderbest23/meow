/*
 * 화면 규칙 사이 계정 넘김 — 폴더 규칙(scripts/ui-rules.d)은 한 창을 이름 순으로 차례로 쓴다(scripts/ui-rules-folder.mjs).
 * 규칙이 끝나면 다음 규칙은 '공용 계정(syn-1) · 그 계정의 기기 저장본(또는 빈 저장본)'인 창에서 시작한다. 아니면 손님이 계정을 바꾸는 길 —
 * 로그아웃(기기 저장본 비움 — app/plan/ProfileMenu.tsx 의 clearLocalState) → 로그인 — 으로 되돌린다.
 * 까닭: 앞 규칙이 다른 계정으로 끝난 창에서 다음 규칙이 syn-1 로 합성 로그인하면 그 창은 '로그아웃 없이 다른 계정으로 로그인한 기기'가 되고,
 *   제품은 그때 이전 계정의 기기 저장본을 비우고 화면을 한 번 새로 불러온다(lib/plan-builder/plan-store.ts hydrateFromServer → clearLocalState
 *   → app/plan/PlanShell.tsx reload — 이전 계정의 사업이 새 계정 화면에 보이지 않게). 그 새로고침이 다음 규칙이 재는 한가운데 왔다
 *   (2026-12-13 PR 검사 talk-big-text '대화 · 검사 못 함: Execution context was destroyed' — tab-text-plain 이 syn-tab-text-plain 으로 끝난 뒤).
 * 규칙 시험: scripts/rule-screen-account-handoff.test.ts
 */
export const SHARED_UID = "syn-1";
/** 합성 로그인 쿠키 — lib/synthetic-preview.ts SYNTHETIC_UID_COOKIE 와 같다(규칙 시험이 본다) */
export const SYN_UID_COOKIE = "syn_uid";
/** 기기 저장본이 어느 계정 것인지 적은 표식 — lib/plan-builder/plan-store.ts ACCOUNT_KEY 와 같다(규칙 시험이 본다) */
export const DEVICE_ACCOUNT_KEY = "oneul-plan-cache-account";
/** 앱이 돌지 않는 같은 사이트 주소 — 저장본을 비우는 동안 앱이 표식을 다시 적지 않게 */
const QUIET_PATH = "/data/kind-rules.json";

/**
 * 다음 규칙에 넘겨도 되는 창인가 — 계정 쿠키가 없거나 공용 계정이고, 기기 표식이 없거나 공용 계정 것.
 * 쿠키 · 기기 표식 · 서버가 지금 계정에 주는 구분값(accountKey)으로 본다. 로그인한 적 없는 새 창(로그인 전 화면 규칙 · 넓은 화면에서 아무것도 안 연 규칙)은 그대로 넘긴다
 */
async function readyForNext(page, BASE) {
  const uid = (await page.top.cookies(BASE)).find((cookie) => cookie.name === SYN_UID_COOKIE)?.value;
  if (uid && uid !== SHARED_UID) return false;
  const device = await page.evaluate(async (key) => {
    const mark = localStorage.getItem(key);
    if (!mark) return "none";
    const body = await fetch("/api/plan/state", { cache: "no-store" }).then((response) => response.json());
    return body?.accountKey === mark ? "shared" : "other";
  }, DEVICE_ACCOUNT_KEY).catch(() => null);
  // 사이트 밖 창(about:blank 등): 로그인한 적 없으면 새 창 그대로, 공용 계정 쿠키가 있으면 저장본을 모르니 되돌린다
  if (device === null) return !uid;
  return device !== "other";
}

/** 규칙이 끝난 창을 다음 규칙에 넘긴다 — 넘겨도 되는 창이면 건드리지 않는다(규칙이 안 바꾼 장면은 그대로). 공용 계정으로 되돌렸으면 true */
export async function handBackShared(page, BASE) {
  if (typeof page.top?.cookies !== "function") return false; // 쿠키를 못 보는 가짜 창(scripts/ui-rules-folder.test.ts)
  if (await readyForNext(page, BASE)) return false;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${SHARED_UID}&next=${encodeURIComponent(QUIET_PATH)}`, { waitUntil: "load", timeout: 60000 });
  // 손님 로그아웃처럼 이 기기 저장본을 비운다(앞 계정의 사업 · 문서 초안 · 대화 초안)
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  if (!(await readyForNext(page, BASE))) throw new Error("되돌린 뒤에도 공용 계정 · 빈 저장본이 아니에요");
  return true;
}
