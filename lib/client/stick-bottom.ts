/*
 * 맨 아래 붙이기 — 대화 칸이 맨 아래에 붙어 있으면(손님이 마지막으로 스크롤한 자리가 맨 아래) 칸이나 내용의 크기가 바뀔 때마다 맨 아래를 다시 맞춘다.
 *   칸 크기    키보드가 열고 닫힘 · 보내기 실패 띠 · 입력칸이 여러 줄로 커짐
 *   내용 크기  새 말풍선 · 카드 · 늦게 뜬 카드 그림 · 생각 덩어리 줄이 늘어남
 * 2026-12-06 운영 앱 시험: 키보드를 열거나 카드 그림이 늦게 뜨면 마지막 줄 · [열기] 단추가 입력칸 밑으로 들어가 손으로 올려야 보였다.
 * 붙어 있는지는 크기를 잰 때의 거리로 다시 정하지 않는다(칸이 줄면 거리가 커져 '위로 올림'으로 잘못 읽는다) — 부르는 쪽이 손님 스크롤로만 정한다(stuckAfterScroll).
 * 규칙 시험: scripts/talk-screen-fit.test.ts A) · 화면: scripts/ui-rules.d/talk-screen-fit.mjs
 */
/** 맨 아래에서 이만큼 안이면 붙은 것으로 본다(우리 값 — 참고 앱 실측 없음, 예전 Talk.tsx 값 그대로) */
export const STICK_NEAR = 96;

/**
 * 스크롤 사건 하나 뒤에 아직 맨 아래에 붙어 있나 — 붙음은 손님이 위로 올릴 때(scrollTop 이 줄 때)만 풀린다.
 * 스크롤 사건은 손님 손가락만 내지 않는다: 내용이 늘 때 브라우저의 스크롤 고정(overflow-anchor)이 scrollTop 을 아래로 옮기고,
 * 부드러운 [∨] 이동 중에도 사건이 오며, 이 사건이 크기 감시(ResizeObserver)보다 먼저 와서 '멀어짐'으로 읽으면 맨 아래 맞춤을 놓친다
 * (2026-12-06 미리보기 실측: 마지막 항목이 200 커지자 사건이 먼저 와 160 남은 채 풀림).
 */
export function stuckAfterScroll(was: boolean, top: number, lastTop: number, distance: number, near = STICK_NEAR): boolean {
  if (distance < near) return true;
  return top < lastTop ? false : was;
}

type Scroller = { scrollTop: number; readonly scrollHeight: number; readonly firstElementChild: unknown };
type Observer = { observe(node: never): void; disconnect(): void };
type ObserverClass = new (callback: () => void) => Observer;

export function watchBottom(thread: Scroller, stuck: () => boolean, Watch: ObserverClass | undefined = globalThis.ResizeObserver as unknown as ObserverClass | undefined): () => void {
  if (!Watch) return () => {};
  const pin = () => { if (stuck()) thread.scrollTop = thread.scrollHeight; };
  const observer = new Watch(pin);
  observer.observe(thread as never);
  if (thread.firstElementChild) observer.observe(thread.firstElementChild as never);
  return () => observer.disconnect();
}
