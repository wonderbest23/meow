import { useEffect, useRef } from "react";
import { TALK_FRAME_PATHS, TALK_HOME } from "../talk/entry";

/*
 * 뒤로 가기 한 곳 — 안드로이드 기기 뒤로 단추(앱 안)가 이 표 하나만 본다.
 * 까닭(2026-12-05 모의 기기 점검): 앱에 뒤로 단추 처리가 없어 메뉴가 열려 있어도 · 하위 화면이어도 뒤로를 누르면 앱이 꺼졌다.
 *
 * 누르면 위에서부터 하나만:
 *   0) 잠금 층(useBackLock — 앱 잠금 화면)이 있으면 앱을 내릴 뿐 — 뒤 화면으로 가지도, 다른 층을 닫지도 않는다
 *   1) 맨 위 층 — 나중에 연 것. 열린 모달 <dialog>(showModal)와 덮는 창 · 메뉴 · 시트(useBackLayer · useDialogFocus) 를 연 차례로 비교한다
 *      모달이면 Esc 와 같이 cancel 을 보내고 막지 않았으면 닫는다
 *   2) 열린 <details data-back-close> 메뉴(목록 줄의 ⋯ 메뉴)
 *   3) 앱 안 앞 화면이 있으면 history.back() — 같은 출처의 앞 칸(Navigation API)일 때만. 카카오 로그인 · 결제 같은 바깥 화면으로는 돌아가지 않는다
 *   4) 앞 칸이 바깥이거나 없으면 홈(/)으로 — 이미 홈(첫 화면 · /plan · 대화 · 아래 탭 칸)이면 5)
 *   5) 앱을 내린다(minimizeApp, 없으면 exitApp)
 * 듣개는 앱 전체에서 한 번만 단다(installNativeBackButton — components/native-back-button.tsx 가 app/layout.tsx 에서 한 번 부른다).
 * 웹 브라우저 · iOS 에는 뒤로 단추가 없어 아무것도 하지 않는다. 규칙 시험: scripts/back-stack.test.ts
 */
type Close = () => unknown;
type Layer = { close: Close; seq: number; lock?: boolean };
let busy = false;
const layers: Layer[] = [];
let seq = 0;
const modalSeq = new WeakMap<object, number>();

/** 덮는 창 하나를 표에 올린다 — 돌려준 함수로 내린다(닫힐 때 · 사라질 때) */
export function pushBackLayer(close: Close): () => void {
  return push({ close, seq: ++seq });
}
/** 잠금 층 — 있는 동안 뒤로는 앱을 내리기만 한다(잠금을 뒤로로 넘지 못하게) */
export function pushBackLock(): () => void {
  return push({ close: () => {}, seq: ++seq, lock: true });
}
function push(layer: Layer): () => void {
  layers.push(layer);
  return () => { const at = layers.lastIndexOf(layer); if (at >= 0) layers.splice(at, 1); };
}

/** 열려 있는 동안 뒤로 단추가 close 를 부른다 — 덮는 창 · 메뉴 · 시트마다 한 줄 */
export function useBackLayer(open: boolean, close: Close) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => (open ? pushBackLayer(() => latest.current()) : undefined), [open]);
}
/** 잠겨 있는 동안 — 뒤로는 앱 내리기 */
export function useBackLock(locked: boolean) {
  useEffect(() => (locked ? pushBackLock() : undefined), [locked]);
}

export function backLayerCount() { return layers.length; }

/** 모달 <dialog> 를 연 차례를 적는다 — installNativeBackButton 이 showModal 을 감싸 부른다 */
export function noteModalOpened(dialog: object) { modalSeq.set(dialog, ++seq); }

type DialogLike = { matches(selector: string): boolean; dispatchEvent(event: Event): boolean; close(): void };
type DetailsLike = { open: boolean };
type DocLike = { querySelectorAll(selector: string): ArrayLike<unknown> };

function topModal(doc: DocLike): DialogLike | null {
  const open = Array.from(doc.querySelectorAll("dialog[open]")) as DialogLike[];
  const modals = open.filter((dialog) => { try { return dialog.matches(":modal"); } catch { return false; } });
  // 연 차례가 가장 늦은 것(적지 못한 것은 문서 순서 — 뒤에 있는 것)
  return modals.reduce<DialogLike | null>((top, dialog) => (!top || (modalSeq.get(dialog) ?? 0) >= (modalSeq.get(top) ?? 0) ? dialog : top), null);
}

/** 맨 위 층 하나를 닫는다 — 닫을 것이 있었으면 true */
export function closeTopLayer(doc: DocLike | null = typeof document === "undefined" ? null : document): boolean {
  const modal = doc ? topModal(doc) : null;
  const layer = [...layers].reverse().find((item) => !item.lock);
  if (modal && (!layer || (modalSeq.get(modal) ?? 0) > layer.seq)) {
    if (modal.dispatchEvent(new Event("cancel", { cancelable: true }))) modal.close();
    return true;
  }
  if (layer) {
    // 닫기가 묻는 중(약속)이면 답할 때까지 다음 뒤로는 쉰다 — 빠른 두 번 뒤로에 확인 창이 둘 뜨지 않게
    const result = layer.close();
    if (result && typeof (result as Promise<unknown>).then === "function") { busy = true; void Promise.resolve(result).catch(() => {}).finally(() => { busy = false; }); }
    return true;
  }
  const menus = doc ? Array.from(doc.querySelectorAll("details[open][data-back-close]")) as DetailsLike[] : [];
  const menu = menus[menus.length - 1];
  if (menu) { menu.open = false; return true; }
  return false;
}

export type BackOutcome = "locked" | "busy" | "closed" | "history" | "home" | "root";
/** 뒤로 단추 한 번 — 위 순서대로 하나만 한다 */
export function handleBack(input: { inAppBack: boolean; atHome: boolean; back: () => void; home: () => void; leave: () => void; doc?: DocLike | null }): BackOutcome {
  if (layers.some((layer) => layer.lock)) { input.leave(); return "locked"; }
  if (busy) return "busy";
  if (closeTopLayer(input.doc === undefined ? (typeof document === "undefined" ? null : document) : input.doc)) return "closed";
  if (input.inAppBack) { input.back(); return "history"; }
  if (!input.atHome) { input.home(); return "home"; }
  input.leave();
  return "root";
}

type NavigationLike = { currentEntry?: { index: number } | null; entries?: () => ArrayLike<unknown> };
/**
 * 앱 안 앞 화면이 있는가 — Navigation API 의 entries() 는 지금 화면과 같은 출처로 이어진 칸만 준다(앞 칸이 카카오 로그인 · 결제면 index 0).
 * 그 API 가 없는 웹뷰에서는 앱이 준 canGoBack 대로 — 늘 홈으로 새로 열면 적던 글이 날아간다(2026-12-05 검토)
 */
export function inAppBackFrom(navigation: NavigationLike | null | undefined, canGoBack: boolean): boolean {
  if (!navigation?.currentEntry || typeof navigation.entries !== "function") return canGoBack;
  const index = navigation.currentEntry.index;
  return index > 0 && navigation.entries().length > index - 1;
}
/** 홈 — 첫 화면 · /plan · 대화(TALK_HOME) · 아래 탭 칸(TALK_FRAME_PATHS). 여기서 앞 칸이 없으면 앱을 내린다(홈으로 새로 열지 않는다 — 적던 글 · 음성 통화가 날아감) */
export const HOME_PATHS: readonly string[] = ["/", "/plan", TALK_HOME, ...TALK_FRAME_PATHS];
export function isBackHome(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return HOME_PATHS.includes(path);
}

type AppPlugin = {
  addListener(event: "backButton", listener: (data: { canGoBack?: boolean }) => void): Promise<{ remove(): unknown }> | { remove(): unknown };
  minimizeApp?: () => Promise<void>;
  exitApp?: () => Promise<void>;
};
type CapacitorLike = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Record<string, unknown>; registerPlugin?: (name: string) => unknown };

let installed = false;
/** 앱(안드로이드) 안에서만 — 뒤로 단추 듣개를 한 번 단다. 두 번 불러도 하나 */
export function installNativeBackButton(): () => void {
  if (installed || typeof window === "undefined") return () => {};
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "android") return () => {};
  const app = (cap.Plugins?.App ?? cap.registerPlugin?.("App")) as AppPlugin | undefined;
  if (!app || typeof app.addListener !== "function") return () => {};
  installed = true;
  let remove: () => void = () => {};
  let stopped = false;
  const leave = () => {
    const done = app.minimizeApp?.() ?? app.exitApp?.();
    void Promise.resolve(done).catch(() => { void Promise.resolve(app.exitApp?.()).catch(() => {}); });
  };
  // 모달 <dialog> 를 연 차례 — 맨 위 층 비교에 쓴다(한 번만 감싼다)
  const proto = (window as unknown as { HTMLDialogElement?: { prototype: { showModal(): void; __backNoted?: boolean } } }).HTMLDialogElement?.prototype;
  if (proto && !proto.__backNoted) {
    const showModal = proto.showModal;
    proto.showModal = function (this: object) { showModal.call(this); noteModalOpened(this); };
    proto.__backNoted = true;
  }
  try {
    void Promise.resolve(app.addListener("backButton", ({ canGoBack }) => {
      const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
      handleBack({
        inAppBack: inAppBackFrom(navigation, Boolean(canGoBack)),
        atHome: isBackHome(window.location.pathname),
        back: () => window.history.back(),
        home: () => window.location.replace("/"),
        leave,
      });
    })).then((handle) => {
      remove = () => { void Promise.resolve(handle.remove()).catch(() => {}); };
      if (stopped) remove();
    }).catch(() => { installed = false; });
  } catch { installed = false; return () => {}; }
  return () => { stopped = true; installed = false; remove(); };
}
