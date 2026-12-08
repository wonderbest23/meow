import { TalkSideScreen, TalkSideTitle } from "../../../components/talk-side-screen";

/*
 * 모음함(옛 이름 보관함) 제목 · 들어가는 동안 모양 — 진짜 화면(Files.tsx)과 들어가는 동안(loading.tsx)이 같이 쓴다. 탭을 바꾸면 제목이 바로 보이고 진짜 화면이 떠도 움직이지 않는다.
 * 가벼운 파일이어야 한다('use client' 없음 · 화면마다의 CSS 없음 — 제목 모양은 틀의 CSS 인 TalkSideTitle): 들어가는 동안 모양이 화면 코드 묶음이나 화면마다의 CSS 를 기다리면
 * 그 모양마저 못 그려 위 단계의 빈 화면(탭 줄도 없음)이 떴다(2026-12-06 미리보기에서 잼). 규칙 시험: scripts/tab-switch-skeleton.test.ts · scripts/ui-rules.d/tab-switch-skeleton.mjs
 */
export const FILES_TITLE = "모음함";
/** 틀 값 — 진짜 화면과 들어가는 동안이 같은 값 */
export const FILES_FRAME = { title: FILES_TITLE, current: "files", side: 16 } as const;

/** 제목 */
export function FilesHead() { return <TalkSideTitle look="page">{FILES_TITLE}</TalkSideTitle>; }

/** 들어가는 동안(app/plan/files/loading.tsx) — 같은 틀 · 같은 제목 */
export function FilesLoading() {
  return <TalkSideScreen {...FILES_FRAME} loading><div><FilesHead /></div></TalkSideScreen>;
}
