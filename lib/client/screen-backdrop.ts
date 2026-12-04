/*
 * 화면 바탕 → 문서(html) 바탕 — 앱(아이폰)의 위 상태 표시줄 · 아래 홈 막대 자리는 웹 문서 바탕색으로 칠해진다
 * (mobile/ios/App/App/AppDelegate.swift 가 WebKit 의 underPageBackgroundColor 를 안전 영역에 옮겨 칠한다). 문서 바탕은 사이트 공통 연보라(--surface-muted)라
 * 흰 대화 화면 · 회색 내 설정 위아래에 연보라 띠가 생겼다(2026-12-04 앱 자동 시험 캡처). 참고 앱은 상태 표시줄 · 몸짓 막대 자리가 화면 바탕과 같은 색이다
 * (10 문서 2-1 '화면 바탕' — 대화 · 둘러보기 · 보관함 흰 #FFFFFF / 사람 · 나 회색 #F7F7F7, 넘겨받기는 검정 전체 화면).
 *
 * 구조: 손님 화면의 맨 바깥(대화 틀 · 내 설정 하위 화면 · 대화 상대 프로필 · 넘겨받기)이 data-screen-bg 를 달고 <ScreenBackdrop/> 를 품는다.
 *   첫 그림   globals.css 의 html:has([data-screen-bg=…]) 가 밝은 테마 값으로 칠한다(자바스크립트 전)
 *   그다음    ScreenBackdrop 이 그 화면의 계산된 바탕색을 html 에 그대로 옮긴다 — 어두운 테마 · 바탕을 바꾸는 화면도 같은 길
 *   겹침      넘겨받기처럼 위에 덮이는 화면은 맨 나중에 연 것이 이기고, 닫으면 아래 화면 색으로 돌아간다(쌓기)
 * 규칙 시험: scripts/screen-backdrop.test.ts(소스 · 쌓기) · scripts/ui-rules-safe-area.mjs(실제 화면에서 html 바탕 = 화면 바탕)
 */
export const SCREEN_BG_ATTRIBUTE = "data-screen-bg";
/** 밝은 테마 첫 그림 값 — 실측(lib/talk/measured.json frame · people)과 넘겨받기 바탕 */
export const SCREEN_TONES = { white: "#ffffff", gray: "#f7f7f7", black: "#000000" } as const;
export type ScreenTone = keyof typeof SCREEN_TONES;

/** 쌓인 화면 가운데 맨 위(마지막에 연 것)의 바탕색. 없으면 "" = html 의 원래 바탕으로 */
export function backdropColor<T>(stack: readonly T[], read: (screen: T) => string): string {
  for (let i = stack.length - 1; i >= 0; i--) {
    const color = read(stack[i]).trim();
    // 투명한 바탕은 옮기지 않는다(그 아래 화면 색을 쓴다)
    if (color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return "";
}

const stack: HTMLElement[] = [];
let themeWatch: MutationObserver | null = null;

function apply() {
  if (typeof document === "undefined") return;
  const color = backdropColor(stack, (screen) => getComputedStyle(screen).backgroundColor);
  // html 과 body 둘 다 — 앱이 칠하는 페이지 바탕(WebKit)은 body 바탕을 따라갔다(2026-12-05 앱 캡처)
  document.documentElement.style.backgroundColor = color;
  if (document.body) document.body.style.backgroundColor = color;
}

/** 화면 하나를 쌓고, 떼는 함수를 돌려준다. 테마가 바뀌면(html data-app-theme) 다시 칠한다 */
export function holdScreenBackdrop(screen: HTMLElement): () => void {
  stack.push(screen);
  if (!themeWatch && typeof MutationObserver !== "undefined") {
    themeWatch = new MutationObserver(apply);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-app-theme"] });
  }
  apply();
  return () => {
    const at = stack.lastIndexOf(screen);
    if (at >= 0) stack.splice(at, 1);
    if (!stack.length && themeWatch) { themeWatch.disconnect(); themeWatch = null; }
    apply();
  };
}

/** 화면 바탕이 바뀌었을 때(같은 화면 · 다른 색) 다시 칠한다 */
export function repaintScreenBackdrop() { apply(); }
