import { TalkSideScreen, TalkSideTitle } from "../../../components/talk-side-screen";
import { MY_LABEL } from "../../../lib/talk/entry";

/*
 * 내 설정 제목 · 들어가는 동안 모양 — 진짜 화면(My.tsx)과 들어가는 동안(loading.tsx)이 같이 쓴다. 탭을 바꾸면 제목이 바로 보이고 진짜 화면이 떠도 움직이지 않는다.
 * 가벼운 파일이어야 한다('use client' 없음 · 화면마다의 CSS 없음 — 제목 모양은 틀의 CSS 인 TalkSideTitle): 들어가는 동안 모양이 화면 코드 묶음이나 화면마다의 CSS 를 기다리면
 * 그 모양마저 못 그려 위 단계의 빈 화면(탭 줄도 없음)이 떴다(2026-12-06 미리보기에서 잼). 규칙 시험: scripts/tab-switch-skeleton.test.ts · scripts/ui-rules.d/tab-switch-skeleton.mjs
 */
export const MY_TITLE = MY_LABEL;
/** 틀 값 — 진짜 화면과 들어가는 동안이 같은 값(제목은 고른 언어라 진짜 화면이 따로 넘긴다). 좌우 16 = 실측(예전엔 화면 CSS 가 기둥 20 에서 -4 를 뺐다) */
export const MY_FRAME = { current: "my", tone: "white", side: 16 } as const;

/** 큰 제목(고른 언어의 이름은 진짜 화면이 넘긴다) · 아래 20 */
export function MyHead({ title }: { title: string }) { return <TalkSideTitle look="ink" spaced>{title}</TalkSideTitle>; }

/** 들어가는 동안(app/plan/my/loading.tsx) — 같은 틀 · 같은 제목(고른 언어는 진짜 화면이 뜬 뒤) */
export function MyLoading() {
  return <TalkSideScreen title={MY_TITLE} {...MY_FRAME} loading><div><MyHead title={MY_TITLE} /></div></TalkSideScreen>;
}
