import { TalkSideScreen, TalkSideTitle } from "../../../../components/talk-side-screen";
import { FRIENDS_TEXT } from "../../../../lib/people/friends-config";

/* 들어가는 동안에도 진짜 화면과 같은 틀 · 같은 제목을 먼저 그린다(route-loading 시험 — 제목 없는 빈 모양은 두지 않는다, scripts/tab-switch-skeleton.test.ts) */
export default function Loading() {
  return <TalkSideScreen title={FRIENDS_TEXT.addTitle} current="people" tone="white" side={16} loading><div><TalkSideTitle look="page" row>{FRIENDS_TEXT.addTitle}</TalkSideTitle></div></TalkSideScreen>;
}
