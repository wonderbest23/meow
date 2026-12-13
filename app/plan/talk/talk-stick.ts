/*
 * 대화 칸이 맨 아래에 붙어 있나 — 스크롤 사건 하나를 받고 정한다(화면 · 시험이 같이 쓰는 순수 함수).
 * 2026-12-10 손님 대화 점검 13차 17: 답이 끝난 뒤 마지막 말풍선이 입력창 뒤에 반쯤 가린 채 남았다.
 *   까닭: 우리가 scrollTop 을 맨 아래로 놓으면 스크롤 사건은 다음 그림 차례에 온다. 그 사이 확정 답이 말풍선 여럿으로 다시 감기거나 카드가 붙어 내용이 크게 늘면
 *   사건이 올 때 '맨 아래에서 96px 넘게 떨어짐'으로 읽혀 붙음이 풀렸고, 그 뒤 크기 감시 · 새 말 따라가기가 모두 멈췄다(손님은 손대지 않았는데).
 *   규칙: 붙음은 손님이 위로 올렸을 때만 풀린다 — 마지막으로 우리가 놓은 자리(pinned)보다 위로 갔을 때. 내용이 아래로 늘어 멀어진 것은 다시 붙인다(repin).
 * 규칙 시험: scripts/rule-talk-stick.test.ts · 화면 규칙 scripts/ui-rules.d/talk-bottom-visible.mjs('답이 끝난 직후')
 */
export const STICK_NEAR_PX = 96;
export type StickInput = { scrollTop: number; scrollHeight: number; clientHeight: number; pinned: number | null; stick: boolean };
export type StickResult = { stick: boolean; repin: boolean };

export function stickAfterScroll(input: StickInput): StickResult {
  const distance = input.scrollHeight - input.scrollTop - input.clientHeight;
  if (distance < STICK_NEAR_PX) return { stick: true, repin: false };
  // 손님이 위로 올렸다 — 우리가 놓은 자리보다 위(2px 넘게)
  if (input.pinned === null || input.scrollTop < input.pinned - 2) return { stick: false, repin: false };
  // 손님은 그대로인데 내용이 아래로 늘었다 — 붙어 있던 화면이면 다시 맨 아래로
  return { stick: input.stick, repin: input.stick };
}

/** 대화 화면이 들고 있는 붙음 두 값(ref) — 붙어 있나 · 마지막으로 우리가 맨 아래로 놓은 자리 */
export type StickRefs = { stick: { current: boolean }; pinned: { current: number | null } };
type ScrollBox = { scrollTop: number; scrollHeight: number; clientHeight: number };

/*
 * 대화 안의 어떤 말로 일부러 간다 — 대화 찾기 결과(?msg=) · 보관함 '대화에서 보기'(?find=) · 알림 [확인하기] 작업(?run=)이 모두 이 한 길.
 *   붙음을 먼저 풀고 → 그 말을 가운데로 → 간 자리로 붙음을 다시 정한다(맨 아래 가까우면 다시 붙음). 돌려주는 값 = 아래에서 멀어졌나('최신으로' 단추).
 * 까닭(2026-12-13 화면 규칙 talk-search — #891 ~ #896 모든 PR 검사에서 빨강): 붙음을 스크롤 사건으로만 풀었더니, 그 말을 내린 직후 같은 차례에 걸린
 *   다시 붙이기(답 끝난 뒤 0.4초 · 두 그림 차례 · 글꼴 · 크기 감시 — 13차 17)가 스크롤 사건보다 먼저 와 맨 아래로 되돌렸다. 누른 말이 안 보이고 '최신으로'도 없었다.
 * 규칙 시험: scripts/rule-talk-stick.test.ts 4 · 5 · 화면 규칙 scripts/ui-rules.d/talk-search.mjs
 */
export function goToMessage(node: { scrollIntoView(options: ScrollIntoViewOptions): void }, thread: ScrollBox | null, refs: StickRefs): boolean {
  refs.stick.current = false;
  refs.pinned.current = null;
  node.scrollIntoView({ block: "center" });
  if (!thread) return true;
  const next = stickAfterScroll({ scrollTop: thread.scrollTop, scrollHeight: thread.scrollHeight, clientHeight: thread.clientHeight, pinned: null, stick: false });
  refs.stick.current = next.stick;
  refs.pinned.current = next.stick ? thread.scrollTop : null;
  return !next.stick;
}
