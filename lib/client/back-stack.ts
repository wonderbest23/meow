import { useEffect, useRef } from "react";

/*
 * 뒤로 가기 한 곳 — 안드로이드 기기 뒤로 단추(앱 안)가 이 표 하나만 본다.
 * 까닭(2026-12-05 모의 기기 점검): 앱에 뒤로 단추 처리가 없어 메뉴가 열려 있어도 · 하위 화면이어도 뒤로를 누르면 앱이 꺼졌다.
 *
 * 누르면 위에서부터 하나만:
 *   1) 열린 모달 <dialog>(showModal) — Esc 와 같이 cancel 을 보내고 막지 않았으면 닫는다(확인 창 · 로그인 창 · 시트)
 *   2) 열린 덮는 창 · 메뉴 · 시트 — 가장 나중에 연 것(useBackLayer · useDialogFocus 가 여기 적는다)
 *   3) 열린 <details data-back-close> 메뉴(목록 줄의 ⋯ 메뉴)
 *   4) 없으면 앞 화면이 있을 때 history.back()
 *   5) 첫 화면이면 앱을 내린다(minimizeApp, 없으면 exitApp)
 * 듣개는 앱 전체에서 한 번만 단다(installNativeBackButton — components/native-back-button.tsx 가 app/layout.tsx 에서 한 번 부른다).
 * 웹 브라우저 · iOS 에는 뒤로 단추가 없어 아무것도 하지 않는다. 규칙 시험: scripts/back-stack.test.ts
 */
type Layer = { close: () => void };
const layers: Layer[] = [];

/** 덮는 창 하나를 표에 올린다 — 돌려준 함수로 내린다(닫힐 때 · 사라질 때) */
export function pushBackLayer(close: () => void): () => void {
  const layer: Layer = { close };
  layers.push(layer);
  return () => { const at = layers.lastIndexOf(layer); if (at >= 0) layers.splice(at, 1); };
}

/** 열려 있는 동안 뒤로 단추가 close 를 부른다 — 덮는 창 · 메뉴 · 시트마다 한 줄 */
export function useBackLayer(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => (open ? pushBackLayer(() => latest.current()) : undefined), [open]);
}

export function backLayerCount() { return layers.length; }

type DialogLike = { matches(selector: string): boolean; dispatchEvent(event: Event): boolean; close(): void };
type DetailsLike = { open: boolean };
type DocLike = { querySelectorAll(selector: string): ArrayLike<unknown> };

function topModal(doc: DocLike): DialogLike | null {
  const open = Array.from(doc.querySelectorAll("dialog[open]")) as DialogLike[];
  const modals = open.filter((dialog) => { try { return dialog.matches(":modal"); } catch { return false; } });
  return modals[modals.length - 1] ?? null;
}

/** 맨 위 덮는 것 하나를 닫는다 — 닫을 것이 있었으면 true */
export function closeTopLayer(doc: DocLike | null = typeof document === "undefined" ? null : document): boolean {
  const modal = doc ? topModal(doc) : null;
  if (modal) {
    if (modal.dispatchEvent(new Event("cancel", { cancelable: true }))) modal.close();
    return true;
  }
  const layer = layers[layers.length - 1];
  if (layer) { layer.close(); return true; }
  const menus = doc ? Array.from(doc.querySelectorAll("details[open][data-back-close]")) as DetailsLike[] : [];
  const menu = menus[menus.length - 1];
  if (menu) { menu.open = false; return true; }
  return false;
}

export type BackOutcome = "closed" | "history" | "root";
/** 뒤로 단추 한 번 — 위 순서대로 하나만 한다 */
export function handleBack(input: { canGoBack: boolean; back: () => void; leave: () => void; doc?: DocLike | null }): BackOutcome {
  if (closeTopLayer(input.doc === undefined ? (typeof document === "undefined" ? null : document) : input.doc)) return "closed";
  if (input.canGoBack) { input.back(); return "history"; }
  input.leave();
  return "root";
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
  try {
    void Promise.resolve(app.addListener("backButton", ({ canGoBack }) => {
      handleBack({ canGoBack: Boolean(canGoBack), back: () => window.history.back(), leave });
    })).then((handle) => {
      remove = () => { void Promise.resolve(handle.remove()).catch(() => {}); };
      if (stopped) remove();
    }).catch(() => { installed = false; });
  } catch { installed = false; return () => {}; }
  return () => { stopped = true; installed = false; remove(); };
}
