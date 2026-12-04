import { TalkFrame } from "./TalkFrame";

/* 들어가는 동안에도 진짜 화면과 같은 틀(왼쪽 줄 · 머리줄 · 판)을 먼저 그린다(route-loading 시험) — 글 · 입력창은 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  return <TalkFrame title="새 대화" state="loading" busy />;
}
