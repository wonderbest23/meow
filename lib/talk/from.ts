/*
 * 손님 말의 출처 — 내 말풍선 위 작은 두 줄(첫 줄: 어디서 고른 일인지 · 둘째 줄: 일감 제목). 2026-12-06 참고 앱 행동 표 [둘러보기 [시작]]:
 * (2026-12-08) 사람 탭 직원 연결 아이디어의 큰 단추도 같은 길로 보낸다 — kind "idea"(lib/people/idea-start.ts).
 * [시작]을 누르면 묻지 않고 바로 보내고, 보낸 말풍선 위에 이 두 줄이 붙는다. 글은 우리 말(참고 앱 문구를 옮기지 않는다).
 * 이 기기 저장본에만 있다(서버 대화 기록에는 칸이 없다 — 첨부 이름 · 반응처럼 합칠 때 기기 쪽을 옮겨 붙인다, lib/talk/history-sync.ts).
 * 아무것도 가져오지 않는 순수 모듈. 규칙 시험: scripts/talk-explore-start.test.ts
 */
export type TalkFrom = { kind: "suggestion" | "idea"; title: string };
/** 둘째 줄(일감 제목) 길이 상한 */
export const TALK_FROM_TITLE_MAX = 60;
/** 첫 줄 — 출처 종류마다 */
export const TALK_FROM_LINE: Record<TalkFrom["kind"], string> = { suggestion: "찾아보기에서 고른 일", idea: "직원 연결 아이디어에서 고른 일" };

/** 저장본 · 화면에서 읽은 값 → 출처, 모양이 틀리면 null */
export function cleanTalkFrom(raw: unknown): TalkFrom | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if ((value.kind !== "suggestion" && value.kind !== "idea") || typeof value.title !== "string") return null;
  const title = value.title.trim().slice(0, TALK_FROM_TITLE_MAX);
  return title ? { kind: value.kind, title } : null;
}
