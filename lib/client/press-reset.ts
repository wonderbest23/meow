/*
 * 앱 밖으로 나갔다 돌아오면 눌린 모양을 지운다 — 모든 화면에 한 번(components/press-reset.tsx → app/layout.tsx).
 * 2026-12-07 운영 iOS: 대화의 링크 카드를 누르고 돌아오면 그림이 어둡게 눌린 채 남았다. 손가락이 떨어지기 전에 앱이 바깥 브라우저로 넘어가면
 *   웹뷰가 손 뗌을 받지 못해 누르는 동안의 모양(:active 축소 · 탭 강조 · 초점)이 남는다(WebKit). 화면마다 고치지 않고 여기 한 곳에서:
 *   새 창 링크(target="_blank")를 누름 · 화면이 숨겨짐(pagehide · visibilitychange hidden) → 초점을 놓고 문서에 표시(PRESS_RESET_ATTR)
 *   다음 손가락(pointerdown · touchstart) · 글쇠 → 표시를 뗀다. 표시가 있는 동안 app/globals.css 가 누름 모양을 끈다.
 *
 * 2026-12-07 운영 iOS(같은 날 뒤): 링크 카드를 한 번 누른 뒤 앱 전체가 탭을 받지 않았다(입력칸도 안 눌림 · 앱을 껐다 켜야 풀림). 그래서 규칙 두 가지를 더 건다.
 *   ① 바깥으로 나가는 탭 하나가 화면 전체의 입력을 막는 상태를 만들지 않는다
 *      - 표시는 누름 모양(축소 · 어둡게 · 탭 강조)만 끈다. 누를 수 있는 것(:where(a, button …))의 :active 에만 — html · body 가 :active 로 남아도
 *        문서 전체에 걸리지 않는다. 입력을 막는 성질(pointer-events · inert · visibility · overflow …)은 쓰지 않는다
 *      - 글 칸(입력칸 · 글 상자 · contenteditable)의 초점은 건드리지 않는다(앱이 숨는 동안 키보드를 억지로 내리지 않는다)
 *      - 표시는 시간 제한으로도 풀린다 — 화면이 다시 보인 뒤 PRESS_RESET_MAX_MS 안에(손가락이 오지 않아도)
 *   ② 앱(iOS · 안드로이드) 안에서 앱 밖 주소로 나가는 새 창 링크는 탭 처리가 끝난 뒤(OUTBOUND_LEAVE_DELAY_MS) 떠난다
 *      - 웹뷰가 탭을 마무리하기 전에 앱이 바깥 브라우저로 넘어가면 웹뷰의 손가락 상태가 끝나지 않은 채 남는다(위 눌린 모양이 그 흔적).
 *        그 상태로 돌아온 웹뷰가 다음 탭을 받지 못한 것이 가장 유력한 원인이다. 그래서 그 자리에서는 기본 동작을 막고, 잠깐 뒤 같은 창 주소 이동으로 넘긴다
 *        — 앱(Capacitor)은 앱 밖 주소로의 이동을 막고 바깥 브라우저로 연다(지금 화면은 그대로)
 *      - 앱이 안에서 여는 주소(mobile/capacitor.config.json server.allowNavigation · 지금 사이트)는 건드리지 않는다(같은 창 이동이 화면을 바꾸므로)
 *      - 웹 브라우저에서는 아무것도 바꾸지 않는다
 * 규칙 시험: scripts/rule-outbound-press-clears.test.ts · scripts/rule-outbound-tap-never-freezes.test.ts
 *
 * 2026-12-23 운영 iOS: 아래 탭을 길게 누르면 시스템 링크 메뉴(링크 열기 · 읽기 목록 · 링크 복사 · 공유)가 떴다. 앱 안에서는 앱 안 링크가 웹 링크처럼 굴지 않게,
 *   앱(iOS · 안드로이드) 안일 때만 문서에 표시(NATIVE_APP_ATTR)를 붙인다 — app/globals.css 가 그 표시로 앱 안 링크의 길게 누르기(시스템 메뉴 · 글자 선택)를 끈다.
 *   웹 브라우저에서는 붙이지 않는다(새 탭에서 열기 · 링크 복사는 브라우저의 것). 규칙 시험: scripts/rule-press-feel.test.ts 15
 */
import capacitorConfig from "../../mobile/capacitor.config.json";
import { nativePlatform } from "../native-app";

export const PRESS_RESET_ATTR = "data-press-reset";
/** 앱(iOS · 안드로이드) 안이라는 표시 — 설치할 때 붙이고 떠날 때 뗀다. CSS 가 읽는다(app/globals.css 의 터치 블록) */
export const NATIVE_APP_ATTR = "data-native-app";
/** 표시가 걸려 있을 수 있는 가장 긴 시간 — 화면이 다시 보인 뒤(또는 건 뒤) 이 안에 반드시 풀린다 */
export const PRESS_RESET_MAX_MS = 10_000;
/** 앱 안에서 바깥으로 나가는 탭 — 웹뷰가 탭을 마무리할 시간(탭 강조가 끝나는 시간보다 길게) */
export const OUTBOUND_LEAVE_DELAY_MS = 350;
/** 앱이 안에서 여는 주소 — 정본은 mobile/capacitor.config.json(여기서 다시 적지 않는다) */
export const APP_NAV_HOSTS: readonly string[] = capacitorConfig.server.allowNavigation;

/** 앱이 안에서 여는 주소인가 — Capacitor 처럼 "*.도메인" 은 그 아래 주소, 나머지는 글자 그대로 */
export function staysInApp(host: string, current: string, patterns: readonly string[] = APP_NAV_HOSTS): boolean {
  const name = host.toLowerCase();
  if (!name || name === current.toLowerCase()) return true;
  return patterns.some((pattern) => {
    const rule = pattern.toLowerCase();
    return rule.startsWith("*.") ? name.endsWith(rule.slice(1)) : name === rule;
  });
}

type Blurrable = { blur?(): void; tagName?: string; isContentEditable?: boolean } | null;
type Link = Blurrable & { href?: string } | null;
type Target = { closest?(selector: string): Link } | null;
type PressEvent = { target?: unknown; defaultPrevented?: boolean; button?: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; preventDefault?(): void };
type Listen = (event: PressEvent) => void;
type Doc = {
  documentElement: { setAttribute(key: string, value: string): void; removeAttribute(key: string): void };
  visibilityState: string; activeElement: unknown;
  addEventListener(type: string, fn: Listen, options?: boolean | { capture?: boolean; passive?: boolean }): void;
  removeEventListener(type: string, fn: Listen, options?: boolean | { capture?: boolean }): void;
};
type Win = Pick<Doc, "addEventListener" | "removeEventListener"> & { location?: { hostname?: string; href?: string; assign?(url: string): void } };
export type PressResetOptions = {
  /** 앱(iOS · 안드로이드) 안인가 — 기본은 lib/native-app.ts */ native?: () => boolean;
  /** 같은 창 주소 이동(앱은 앱 밖 주소를 바깥 브라우저로 연다) */ leave?: (url: string) => void;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (id: unknown) => void;
};

/** 글 칸(입력칸 · 글 상자 · 고르기 · contenteditable) — 초점을 빼앗지 않는다 */
function isTextField(element: Blurrable): boolean {
  if (!element) return false;
  const tag = (element.tagName ?? "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || element.isContentEditable === true;
}

export function installPressReset(doc: Doc, win: Win, options: PressResetOptions = {}): () => void {
  const native = options.native ?? (() => nativePlatform() !== null);
  const leave = options.leave ?? ((url: string) => win.location?.assign?.(url));
  const later = options.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
  const cancel = options.clearTimeout ?? ((id: unknown) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>));
  let expiry: unknown = null, leaving: unknown = null, marked = false;
  const inApp = native();
  if (inApp) doc.documentElement.setAttribute(NATIVE_APP_ATTR, "");

  const clear = () => {
    marked = false;
    if (expiry !== null) { cancel(expiry); expiry = null; }
    doc.documentElement.removeAttribute(PRESS_RESET_ATTR);
  };
  /** 표시의 시간 제한을 (다시) 건다 — 손가락이 오지 않아도 풀린다 */
  const arm = () => {
    if (expiry !== null) cancel(expiry);
    expiry = later(() => { expiry = null; clear(); }, PRESS_RESET_MAX_MS);
  };
  const mark = (link?: Blurrable) => {
    marked = true;
    doc.documentElement.setAttribute(PRESS_RESET_ATTR, "");
    arm();
    const focused = link ?? (doc.activeElement as Blurrable);
    if (!isTextField(focused)) focused?.blur?.();
  };
  const onClick = (event: PressEvent) => { const link = (event.target as Target)?.closest?.('a[target="_blank"]'); if (link) mark(link); };
  /* 앱 안 바깥 링크 — 다른 손잡이가 다 돈 뒤(버블 · 문서)에 본다. 이미 막힌 누름 · 보조 단추 · 글쇠를 섞은 누름은 그대로 둔다 */
  const onLeave = (event: PressEvent) => {
    if (event.defaultPrevented || (event.button ?? 0) !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Target)?.closest?.('a[target="_blank"][href]');
    if (!link?.href || !native()) return;
    let url: URL;
    try { url = new URL(link.href, win.location?.href); } catch { return; }
    if (url.protocol !== "https:" && url.protocol !== "http:") return;
    if (staysInApp(url.hostname, win.location?.hostname ?? "")) return;
    event.preventDefault?.();
    if (leaving !== null) return; // 두 번 눌러도 한 번만 연다
    const href = url.href;
    leaving = later(() => { leaving = null; leave(href); }, OUTBOUND_LEAVE_DELAY_MS);
  };
  const onHidden = () => { if (doc.visibilityState === "hidden") mark(); else if (marked) arm(); };
  const onHide = () => mark();
  const onPress = () => clear();
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("click", onLeave);
  doc.addEventListener("visibilitychange", onHidden);
  win.addEventListener("pagehide", onHide);
  doc.addEventListener("pointerdown", onPress, true);
  doc.addEventListener("touchstart", onPress, { capture: true, passive: true });
  doc.addEventListener("keydown", onPress, true);
  return () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("click", onLeave);
    doc.removeEventListener("visibilitychange", onHidden);
    win.removeEventListener("pagehide", onHide);
    doc.removeEventListener("pointerdown", onPress, true);
    doc.removeEventListener("touchstart", onPress, { capture: true });
    doc.removeEventListener("keydown", onPress, true);
    if (expiry !== null) { cancel(expiry); expiry = null; }
    if (leaving !== null) { cancel(leaving); leaving = null; }
    if (inApp) doc.documentElement.removeAttribute(NATIVE_APP_ATTR);
  };
}
