/*
 * 주소에 실린 '한 번 하는 지시' — 화면이 열릴 때 한 번 하고 끝나는 일. 지금은 하나: /plan/talk?new=1 (새 대화 — 그 계정의 '사업 전' 대화를 비우고 연다).
 *
 * 규칙: 한 번 하는 지시는 그 지시를 한 계정에게만 한다. 화면이 스스로 새로 불러올 때(손님이 누른 것이 아니다 — 계정이 바뀜 · 다른 탭의 소식 · 서버가 이 화면의 주인이 바뀌었다고 답함)는,
 *   그 화면이 이미 한 지시를 되풀이하지 않는다 — 새로 불러온 화면이 그 지시를 한 계정의 것이라고 서버가 확인해 준 때만 빼고.
 *   되풀이하면 앞 계정의 화면이 받은 지시가 지금 계정에게 다시 실행된다. 2026-12-23 미리보기에서 확인: 계정 A 의 화면이 ?new=1 로 열려 있다가 로그인이 B 로 바뀌어
 *   스스로 새로 불러오자, 새 화면이 그 지시를 B 의 이름으로 다시 해 B 가 전에 해 둔 '사업 전' 대화가 서버에서 지워졌다(그 요청은 B 의 화면이 보낸 것이라 서버의 주인 확인도 지난다).
 *
 *   화면            그 지시를 한 화면이 했다고 적는다(oneShotDone — 누구의 화면이 했는지도: 서버가 그 화면을 그릴 때 확인한 계정). 화면이 떠나면 지운다(oneShotLeft) — 다음에 열리는 화면은 그 지시를 처음부터 한다.
 *                   아직 하지 않은 지시는 빼지 않는다: 대화 화면이 뜨기 전에 새로 불러오면, 새로 불러온 화면이 그 지시를 처음으로 한다.
 *   새로 불러오기 전  이미 한 지시를 주소에서 뺀다(dropDoneOneShots). 스스로 새로 불러오는 길이 모두 지나는 한 곳에서 부른다 — lib/plan-builder/plan-store.ts invalidateMountedOwner
 *                   (그 신호에 화면 틀 app/plan/PlanShell.tsx 이 새로 불러온다). 새로 불러오기는 바뀐 주소를 연다.
 *                   /plan/talk?new=1 → /plan/talk?thread=new (비우지 않고 그 '사업 전' 대화를 연다 — lib/talk/search.ts opensNewThread). 사업(planId)이 자리를 정하면 지시만 뺀다.
 *   남기는 때        새로 불러온 뒤의 계정을 서버가 확인해 줬고(그 확인이 새로 불러오게 했다) 그 계정이 지시를 한 계정과 같을 때뿐이다(oneShotsToDrop) — 기기 계정 표식만 앞 계정 것이던 새 로그인이다
 *                   (계정 연결이 꺼진 설정의 계정 경계: 화면은 지금 계정이 방금 연 것인데 기기 저장본을 비우느라 새로 불러온다). 새로 불러온 화면도 그 계정의 것이라 되풀이해도 그 계정의 지시이고,
 *                   주소가 그대로라 동의 단계 뒤 돌아갈 주소(/plan/talk?new=1)도 그대로다. 되풀이는 그 계정의 '사업 전' 대화를 한 번 더 비운다 — 보통은 화면이 뜨자마자라 그 사이 쓴 말이 없지만,
 *                   첫 서버 확인이 늦어 계정 경계가 늦게 걸리면 그 사이 쓴 말도 함께 비워진다(전부터 있던 동작이다).
 *   빼는 때          그 밖의 모두. 새로 불러온 뒤의 계정을 모를 때(로그아웃 · 다른 탭의 소식 · 되살아난 화면 · 격리 알림 — 계정을 넘기지 않는다)와, 알아도 지시를 한 계정과 다를 때
 *                   (서버의 거절 뒤 다시 확인하는 길이 계정 경계를 지나면 다음 계정을 알지만, 지시를 한 것은 앞 계정이다). 지시를 한 계정을 모를 때도 뺀다.
 *
 * 손님이 직접 하는 새로 고침은 여기서 다루지 않는다.
 * 이 파일은 다른 모듈을 부르지 않는다(저장소 · 대화 화면이 같이 쓴다). 표의 글자가 제품 주소와 같은지는 규칙 시험이 본다:
 * scripts/rule-device-talk-owner.test.ts 규칙 7 · 화면 규칙 scripts/ui-rules.d/talk-stale-screen.mjs
 */
export const ONE_SHOT_OPENS = {
  /** 새 대화 — app/plan/talk/Talk.tsx 가 처음 열 때 한 번 한다 */
  newTalk: { path: "/plan/talk", param: "new", value: "1", stay: { param: "thread", value: "new" }, unless: "planId" },
} as const;
export type OneShotOpen = keyof typeof ONE_SHOT_OPENS;

/** 지금 열린 화면이 이미 한 지시 → 그 지시를 한 계정(서버가 그 화면을 그릴 때 확인한 계정의 구분값 · 모르면 null) */
const done = new Map<OneShotOpen, string | null>();
/** 화면이 그 지시를 했다 — account: 그 화면의 계정(모르면 null) */
export function oneShotDone(name: OneShotOpen, account: string | null = null) { done.set(name, account || null); }
/** 그 지시를 한 화면이 떠났다 */
export function oneShotLeft(name: OneShotOpen) { done.delete(name); }

/**
 * 스스로 새로 불러올 때 주소에서 뺄 지시 — 이미 한 지시 가운데, 새로 불러온 뒤의 계정(next — 서버가 확인해 준 값)이 그 지시를 한 계정과 같다고 확인되지 않는 것.
 * 같다고 확인된 지시는 남긴다(되풀이해도 그 계정의 지시다). 어느 쪽이든 모르면(null · 빈 값) 뺀다.
 */
export function oneShotsToDrop(next: string | null = null, did: ReadonlyMap<OneShotOpen, string | null> = done): Set<OneShotOpen> {
  const drop = new Set<OneShotOpen>();
  for (const [name, by] of did) if (!next || !by || by !== next) drop.add(name);
  return drop;
}

/** 이미 한 지시(did — 뺄 것)를 뺀 주소(경로 + 쿼리 + 해시). 뺄 것이 없으면 null */
export function withoutDoneOneShots(href: string, did: ReadonlySet<OneShotOpen> = oneShotsToDrop()): string | null {
  let url: URL;
  try { url = new URL(href, "https://oneulstart.com"); } catch { return null; }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : url.pathname;
  let changed = false;
  for (const name of did) {
    const row = ONE_SHOT_OPENS[name];
    if (!row || row.path !== path || url.searchParams.get(row.param) !== row.value) continue;
    url.searchParams.delete(row.param);
    if (!url.searchParams.has(row.unless) && !url.searchParams.has(row.stay.param)) url.searchParams.set(row.stay.param, row.stay.value);
    changed = true;
  }
  return changed ? `${url.pathname}${url.search}${url.hash}` : null;
}

type AddressWindow = { location?: { href?: unknown }; history?: { state?: unknown; replaceState?: (data: unknown, unused: string, url?: string) => void } };
/**
 * 화면이 스스로 새로 불러오기 전 — 이 화면이 이미 한 지시를 주소에서 뺀다(앱이 그 자리에 적어 둔 것은 그대로 둔다). 뺐으면 true.
 * next — 새로 불러온 뒤의 계정을 서버가 확인해 줬으면 그 값(그 계정이 스스로 한 지시는 남긴다 — oneShotsToDrop). 모르면 넘기지 않는다.
 * 주소를 못 바꾸면 그대로 둔다(새로 불러오기를 막지 않는다).
 */
export function dropDoneOneShots(win: AddressWindow | undefined = typeof window === "undefined" ? undefined : (window as unknown as AddressWindow), next: string | null = null): boolean {
  try {
    const href = win?.location?.href, history = win?.history;
    if (typeof href !== "string" || typeof history?.replaceState !== "function") return false;
    const address = withoutDoneOneShots(href, oneShotsToDrop(next));
    if (address === null) return false;
    history.replaceState(history.state ?? null, "", address);
    return true;
  } catch { return false; }
}
