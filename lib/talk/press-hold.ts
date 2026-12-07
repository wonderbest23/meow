/*
 * 길게 누르기 판정 한 곳 — 말풍선(app/plan/talk/TalkPress.tsx usePress) · 보관함 줄이 같이 쓴다.
 * 규칙: 길게 누르기는 손가락(포인터)이 '움직였는지'로만 끊는다 — 손가락 밑에서 말풍선이 움직인 것(자리 이동)은 끊지 않는다.
 *   2026-12-07 사이트 점검 A-29: 말을 보낸 직후(입력창에 초점) 말풍선을 길게 누르면 메뉴가 안 떴다. 누르는 순간 입력창 초점이 풀려
 *   아래 탭 줄이 다시 나타나고(휴대폰은 자판이 내려가고) 말풍선이 손가락 밑에서 밀려 'pointerleave' 가 났는데, 그걸 '손을 뗀 것'으로 보고 타이머를 지웠다.
 *   → 끊는 까닭은 셋뿐: 손을 뗌(up) · 브라우저가 취소(cancel — 스크롤 시작) · 누른 자리에서 slop 넘게 움직임(move). leave/out/blur 는 까닭이 아니다.
 *   누른 요소가 움직여도 move 가 계속 오도록 누를 때 포인터를 잡는다(setPointerCapture — TalkPress.tsx).
 * 규칙 시험: scripts/rule-press-any-focus.test.ts · 실제 화면 scripts/ui-rules.d/talk-press-while-typing.mjs
 */
export const PRESS_HOLD = {
  /** 휴대폰 길게 누르기 — 참고 앱 실측(lib/talk/measured.json press) */
  holdMs: 450,
  /** 이만큼(px) 넘게 움직이면 스크롤 · 끌기로 본다 */
  slop: 8,
} as const;

export type PressClock = { set(run: () => void, ms: number): number; clear(id: number): void };

export type PressHold = {
  down(x: number, y: number): void;
  move(x: number, y: number): void;
  /** 손을 뗌 · 브라우저 취소 — 둘 다 끊는다 */
  end(): void;
  /** 지금 누르는 중인가(시험용) */
  pending(): boolean;
};

export function createPressHold(fire: () => void, clock: PressClock): PressHold {
  let timer: number | null = null;
  let start: { x: number; y: number } | null = null;
  const end = () => { if (timer !== null) clock.clear(timer); timer = null; start = null; };
  return {
    down(x, y) { end(); start = { x, y }; timer = clock.set(() => { timer = null; start = null; fire(); }, PRESS_HOLD.holdMs); },
    move(x, y) { if (start && Math.hypot(x - start.x, y - start.y) > PRESS_HOLD.slop) end(); },
    end,
    pending: () => timer !== null,
  };
}
