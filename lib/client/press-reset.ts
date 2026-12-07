/*
 * 앱 밖으로 나갔다 돌아오면 눌린 모양을 지운다 — 모든 화면에 한 번(components/press-reset.tsx → app/layout.tsx).
 * 2026-12-07 운영 iOS: 대화의 링크 카드를 누르고 돌아오면 그림이 어둡게 눌린 채 남았다. 손가락이 떨어지기 전에 앱이 바깥 브라우저로 넘어가면
 *   웹뷰가 손 뗌을 받지 못해 누르는 동안의 모양(:active 축소 · 탭 강조 · 초점)이 남는다(WebKit). 화면마다 고치지 않고 여기 한 곳에서:
 *   새 창 링크(target="_blank")를 누름 · 화면이 숨겨짐(pagehide · visibilitychange hidden) → 초점을 놓고 문서에 표시(PRESS_RESET_ATTR)
 *   다음 손가락(pointerdown) → 표시를 뗀다. 표시가 있는 동안 app/globals.css 가 누름 모양을 끈다.
 * 규칙 시험: scripts/rule-outbound-press-clears.test.ts
 */
export const PRESS_RESET_ATTR = "data-press-reset";

type Target = { closest?(selector: string): { blur?(): void } | null } | null;
type Doc = {
  documentElement: { setAttribute(key: string, value: string): void; removeAttribute(key: string): void };
  visibilityState: string; activeElement: unknown;
  addEventListener(type: string, fn: (event: { target?: unknown }) => void, options?: boolean | { capture?: boolean; passive?: boolean }): void;
  removeEventListener(type: string, fn: (event: { target?: unknown }) => void, options?: boolean | { capture?: boolean }): void;
};
type Win = Pick<Doc, "addEventListener" | "removeEventListener">;

export function installPressReset(doc: Doc, win: Win): () => void {
  const mark = (link?: { blur?(): void } | null) => {
    doc.documentElement.setAttribute(PRESS_RESET_ATTR, "");
    (link ?? (doc.activeElement as { blur?(): void } | null))?.blur?.();
  };
  const onClick = (event: { target?: unknown }) => { const link = (event.target as Target)?.closest?.('a[target="_blank"]'); if (link) mark(link); };
  const onHidden = () => { if (doc.visibilityState === "hidden") mark(); };
  const onHide = () => mark();
  const onPress = () => doc.documentElement.removeAttribute(PRESS_RESET_ATTR);
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("visibilitychange", onHidden);
  win.addEventListener("pagehide", onHide);
  doc.addEventListener("pointerdown", onPress, true);
  return () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("visibilitychange", onHidden);
    win.removeEventListener("pagehide", onHide);
    doc.removeEventListener("pointerdown", onPress, true);
  };
}
