import { TalkWaits } from "./TalkWaits";

/* 들어가는 동안에도 진짜 화면과 같은 틀(← · 제목)을 먼저 그린다(route-loading 시험) — 목록은 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  return <TalkWaits initial={{ waits: [], notices: [] }} loading />;
}
