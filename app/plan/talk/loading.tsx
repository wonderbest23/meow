import { TalkFrame } from "./TalkFrame";

/* 들어가는 동안에도 진짜 화면과 같은 틀(머리줄 · 아래 탭 줄)을 먼저 그린다(route-loading 시험) — 글 · 입력창은 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  return <TalkFrame title="대화" state="loading" busy />;
}
