import { urlAllowed } from "../../../lib/agent/run/guard";
import { checkUrl } from "../../../lib/agent/run/net-guard";
import { cleanPageTest, judgePage, LOGIN_PATH, type PageTest } from "../../../lib/agent/run/page-test";
import { detectSiteBlock } from "../../../lib/agent/run/site-block";
import type { BrowserDriver, SealedAccess } from "../../../lib/agent/run/types";

/*
 * 작업 서버의 지켜보기 한 번(POST /watch — core.ts) — 로그인해야 보이는 화면을 손님이 맡겨 둔 그 사이트 로그인 상태로 읽어 코드가 견준다.
 *   금고      맡긴 일과 같은 금고 창구(sealedFor — 금고 API 의 허락 기간 · 끄기 · 사용 기록 그대로). 그 사이트에 속한 로그인 상태(session) 하나만 꺼내
 *             브라우저에 되돌린다(맡긴 일의 restoreSaved 와 같은 맞춤 — urlAllowed). 금고가 없음 · 거절 · 그 사이트 것이 없음 → 막힘(login), 브라우저를 열지 않는다
 *   읽기만    되돌리기 → 그 주소 → 화면 글 읽기 → 견주기(lib/agent/run/page-test.ts judgePage — 공개 화면 길과 같은 함수). 글자를 치거나 누르지 않는다 ·
 *             두뇌(AI)를 만들지 않는다 · 로그인 상태를 저장하지 않는다. 비밀번호 칸이 보이면(로그인 상태가 끝남) 막힘(login) — 칸에 넣지 않는다
 *   돌려줌    판정만(met · not_yet · blocked 까닭). 화면 글 · 주소 · 금고 항목은 이 함수 밖으로 나가지 않는다. 끝나면 브라우저를 늘 닫는다
 */
export type WatchInput = { url: string; test: PageTest };
export type WatchReason = "login" | "site_blocked" | "http" | "unreadable" | "network";
export type WatchVerdict = { state: "met" | "not_yet" } | { state: "blocked"; reason: WatchReason };
/** 지켜보기가 쓰는 브라우저 손잡이 — 읽기 · 이동 · 로그인 상태 되돌리기뿐(BrowserDriver 의 일부 — 글자 치기 · 누르기 손잡이가 없다) */
export type WatchDriver = Pick<BrowserDriver, "goto" | "url" | "title" | "restoreSession"> & {
  read(): Promise<{ text: string; elements: ReadonlyArray<{ kind: string; inputType?: string }> }>;
  readonly lastStatus?: number | null;
};
export type WatchDeps = {
  sealed?: SealedAccess;
  /** 열린 브라우저 하나 — 닫기(dispose)는 이 함수가 늘 부른다 */
  open(): Promise<{ driver: WatchDriver; dispose(): Promise<void> }>;
};
export type WatchRequest = WatchInput & { owner: string; watchId: string };

const OWNER = /^[A-Za-z0-9_-]{32}$/;
const WATCH_ID = /^wait-[A-Za-z0-9-]{8,80}$/;
const SECRET_FIELD = /^password$/i;
const blocked = (reason: WatchReason): WatchVerdict => ({ state: "blocked", reason });

/** 요청 모양 — 가명 · 기다림 번호 · https 공개 주소(내부 · 자기 주소 막음) · 네 가지 조건만. 아니면 null(400) */
export function cleanWatch(raw: unknown): WatchRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  if (typeof input.owner !== "string" || !OWNER.test(input.owner)) return null;
  if (typeof input.watchId !== "string" || !WATCH_ID.test(input.watchId)) return null;
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (!url || url.length > 500 || !url.startsWith("https://") || !checkUrl(url).ok) return null;
  const test = cleanPageTest(input.test);
  return test ? { owner: input.owner, watchId: input.watchId, url, test } : null;
}

export async function watchOnce(input: WatchInput, deps: WatchDeps): Promise<WatchVerdict> {
  const sealed = deps.sealed;
  if (!sealed) return blocked("login");
  let refs: Awaited<ReturnType<SealedAccess["refs"]>>;
  try { refs = await sealed.refs(); } catch { return blocked("login"); }
  const ref = refs.find((item) => item.kind === "session" && urlAllowed(input.url, [item.site]));
  if (!ref) return blocked("login");

  let browser: Awaited<ReturnType<WatchDeps["open"]>>;
  try { browser = await deps.open(); } catch { return blocked("network"); }
  try {
    const { driver } = browser;
    // 평문은 이 콜백 안, 브라우저에 넣는 순간에만 있다
    try { await sealed.use(ref.id, "session", (plain) => driver.restoreSession(plain, ref.site)); } catch { return blocked("login"); }
    try { await driver.goto(input.url); } catch { return blocked("network"); }
    let screen: Awaited<ReturnType<WatchDriver["read"]>>;
    try { screen = await driver.read(); } catch { return blocked("unreadable"); }
    const finalUrl = await driver.url().catch(() => input.url);
    const title = await driver.title().catch(() => "");
    const status = typeof driver.lastStatus === "number" ? driver.lastStatus : null;
    if (!finalUrl.startsWith("https://") || !checkUrl(finalUrl).ok) return blocked("http");
    if (detectSiteBlock({ url: finalUrl, title, text: screen.text, status })) return blocked("site_blocked");
    const secretField = screen.elements.some((element) => element.kind === "input" && SECRET_FIELD.test(element.inputType ?? ""));
    if (secretField || status === 401 || LOGIN_PATH.test(new URL(finalUrl).pathname)) return blocked("login");
    if (status !== null && status >= 400) return blocked("http");
    const verdict = judgePage(screen.text, input.test);
    return verdict === "unreadable" ? blocked("unreadable") : { state: verdict };
  } finally {
    await browser.dispose().catch(() => {});
  }
}
