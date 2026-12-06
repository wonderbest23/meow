/*
 * 대화 틀(아래 탭 줄)의 자리 판단 — 키보드가 떴나 · 앱 웹 화면이 아래 가림 자리(홈 막대)를 잃었나. 화면 쪽은 app/plan/talk/use-frame-viewport.ts 한 곳.
 * 참고 앱 실측(KB 03 '아래 탭 줄 자리' · '키보드가 떴을 때 아래 탭 줄'): 다섯 탭이 같은 자리(기기 제스처 막대 위) · 키보드가 뜨면 탭 줄은 가려지고 입력줄이 키보드 바로 위.
 * 2026-12-06 운영 앱(아이폰): 키보드를 한 번 띄운 뒤 · 옆 화면에서 틀 아래 끝이 778 → 812pt(홈 막대 자리)로 내려가 탭 줄 첫 누름이 빠졌고,
 *   키보드가 떠도 탭 줄이 입력칸과 키보드 사이에 남았다. 규칙 시험: scripts/tab-bar-place.test.ts · scripts/ui-rules.d/tab-bar-place.mjs
 */

/** 처음 잰 자리보다 이만큼까지 줄면 아래 가림 자리(홈 막대 34pt)를 잃은 것으로 본다 — 더 크게 줄면 다른 까닭(나눠 보기 등)이라 손대지 않는다 */
export const HOME_FIX_MAX = 48;
/** 틀 바깥 자리(화면 높이 − 틀 높이)가 이보다 크면 키보드 · 나눠 보기라 처음 잰 자리로 남기지 않는다(얼굴 인식 아이폰은 위 44~62 + 아래 34) */
export const GAP_BASELINE_MAX = 120;
/** 이 기기에 남기는 처음 잰 자리 — 화면 크기('가로x세로')별 */
export const FRAME_GAP_KEY = "oneulstart:frame-gap:v1";

export type KeyboardSignal = {
  /** 글 넣는 칸에 초점이 있나(isTextEntry) */ editable: boolean;
  /** 손가락 화면인가 — 마우스 화면은 키보드가 화면을 덮지 않는다 */ touch: boolean;
  /** 앱이 알려 준 키보드 소식(keyboardWillShow → true · keyboardWillHide → false). 초점이 바뀌면 null 로 돌린다 */ native: boolean | null;
};

/** 키보드가 떴나 — 앱 소식이 있으면 그것, 없으면 손가락 화면에서 글 넣는 칸에 초점 */
export function keyboardUp({ editable, touch, native }: KeyboardSignal): boolean {
  if (native !== null) return native;
  return editable && touch;
}

type FocusTarget = { tagName: string; type?: string; readOnly?: boolean; disabled?: boolean; isContentEditable?: boolean };
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "hidden", "image"]);

/** 글 넣는 칸인가 — 키보드를 부르는 칸만(글 상자 · 글 입력 · 고칠 수 있는 칸). 읽기 전용 · 꺼진 칸 · 고르기 칸은 아니다 */
export function isTextEntry(target: FocusTarget | null | undefined): boolean {
  if (!target) return false;
  if (target.disabled || target.readOnly) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") return !NOT_TEXT.has((target.type ?? "").toLowerCase());
  return Boolean(target.isContentEditable);
}

/** 처음 잰 자리 고치기 — 키보드 아래에서 잰 0~120px 자리 가운데 가장 넓은 값을 남긴다 */
export function nextGapBaseline(previous: number | null, gap: number, keyboard: boolean): number | null {
  if (keyboard || !Number.isFinite(gap) || gap < 0 || gap > GAP_BASELINE_MAX) return previous;
  return previous === null ? gap : Math.max(previous, gap);
}

/** 띄울 값 — 앱 안 · 키보드 아래에서 틀 바깥 자리가 처음 잰 자리보다 1~48px 줄었으면 그만큼(웹 브라우저는 주소 줄이 접히며 자리가 바뀌므로 하지 않는다) */
export function homeFix({ app, keyboard, baseline, gap }: { app: boolean; keyboard: boolean; baseline: number | null; gap: number }): number {
  if (!app || keyboard || baseline === null || !Number.isFinite(gap)) return 0;
  const lost = Math.round(baseline - gap);
  return lost > 0 && lost <= HOME_FIX_MAX ? lost : 0;
}

type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };

function readAll(storage: Storage | null): Record<string, unknown> {
  try {
    const raw = storage?.getItem(FRAME_GAP_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch { return {}; }
}

/** 이 화면 크기에서 처음 잰 자리 — 없거나 깨졌으면 null */
export function readGapBaseline(storage: Storage | null, screenKey: string): number | null {
  const value = readAll(storage)[screenKey];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= GAP_BASELINE_MAX ? value : null;
}

/** 처음 잰 자리 남기기 — 저장 칸이 막혀도 터지지 않는다 */
export function writeGapBaseline(storage: Storage | null, screenKey: string, value: number): void {
  try { storage?.setItem(FRAME_GAP_KEY, JSON.stringify({ ...readAll(storage), [screenKey]: value })); } catch { /* 이 기기에 못 남기면 이번에 연 동안만 */ }
}
