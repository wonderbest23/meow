import { TalkProfile } from "./TalkProfile";

/* 들어가는 동안에도 진짜 화면과 같은 틀(← · 로고 · 이름 · 나눔 단추 · 묶음 제목)을 먼저 그린다(route-loading 시험) — 기억 카드는 진짜 화면이 뜬 뒤에 */
export default function Loading() {
  return <TalkProfile tab="done" on={{ memory: true, schedule: true }} initial={{ items: [], next: null }} schedules={[]} now={0} key="loading" />;
}
