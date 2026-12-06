import { TalkFrame } from "../TalkFrame";

/* 들어가는 동안에도 통화 방과 같은 틀(머리줄 ☰ · 아래 탭 · 입력줄 없음)을 먼저 그린다 — 통화 방의 '불러오는 중'과 같은 모양(route-loading 시험) */
export default function Loading() {
  return <TalkFrame title="통화" state="loading" variant="room" />;
}
