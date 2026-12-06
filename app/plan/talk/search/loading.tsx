import { TalkSearchShell } from "./TalkSearch";

/* 들어가는 동안에도 진짜 화면과 같은 틀(회색 바탕 · 가운데 돋보기 · 아래 찾기 칸)을 먼저 그린다(route-loading 시험) */
export default function Loading() {
  return <TalkSearchShell />;
}
