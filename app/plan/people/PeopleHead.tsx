import { TalkSideScreen, TalkSideTitle } from "../../../components/talk-side-screen";

/*
 * 사람 제목 · 들어가는 동안 모양 — 진짜 화면(People.tsx)과 들어가는 동안(loading.tsx)이 같이 쓴다. 탭을 바꾸면 제목이 바로 보이고 진짜 화면이 떠도 움직이지 않는다.
 * 가벼운 파일이어야 한다('use client' 없음 · 화면마다의 CSS 없음 — 제목 모양은 틀의 CSS 인 TalkSideTitle): 들어가는 동안 모양이 화면 코드 묶음이나 화면마다의 CSS 를 기다리면
 * 그 모양마저 못 그려 위 단계의 빈 화면(탭 줄도 없음)이 떴다(2026-12-06 미리보기에서 잼). 규칙 시험: scripts/tab-switch-skeleton.test.ts · scripts/ui-rules.d/tab-switch-skeleton.mjs
 */
export const PEOPLE_TITLE = "사람";
/** 틀 값 — 진짜 화면과 들어가는 동안이 같은 값 */
export const PEOPLE_FRAME = { title: PEOPLE_TITLE, current: "people", tone: "white", side: 16 } as const;

/** 제목 줄(높이 44) */
export function PeopleHead() { return <TalkSideTitle look="page" row>{PEOPLE_TITLE}</TalkSideTitle>; }

/** 들어가는 동안(app/plan/people/loading.tsx) — 같은 틀 · 같은 제목. 머리줄 오른쪽 '사람 추가' 원은 진짜 화면이 뜬 뒤(누를 수 있을 때) */
export function PeopleLoading() {
  return <TalkSideScreen {...PEOPLE_FRAME} loading><div><PeopleHead /></div></TalkSideScreen>;
}
