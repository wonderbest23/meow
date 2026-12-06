import { scheduleEnabled } from "../schedule/config";
import { talkMemoryEnabled } from "./memory";

/*
 * 대화 상대 프로필(3칸 — 한 일 · 예약한 작업 · 기억)을 이 계정에 보일까 — 서버만 정한다(app/plan/talk/page.tsx · profile 화면들).
 * 따로 스위치를 두지 않고 칸의 기능 문을 따른다: 기능 스위치(TALK_MEMORY_ENABLED · TALK_SCHEDULE_ENABLED) + 볼 수 있는 계정.
 * 볼 수 있는 계정 = 부르는 쪽이 넘기는 gate.sees(운영자 또는 모두에게 열기 OPEN_ALL_TO_SIGNED_IN — lib/landing/editor-preview.ts · 문 목록 lib/access/feature-gates.ts).
 * 둘 다 닫혀 있으면 프로필도 없다 — ☰ 메뉴에 줄이 없고 /plan/talk/profile 은 404. 2026-12-06 사장님 "그냥 다 열어" — 운영(wrangler.jsonc)에는 운영 DB 표를 확인한 뒤 기능 스위치를 켠다(그 전에는 꺼짐 · 미리보기는 켜짐).
 * 칸마다: 기억은 기억 스위치, 예약은 예약 스위치가 꺼져 있으면 그 칸은 '준비 중' 한 줄. 한 일 칸은 실측 빈 화면(대화로 가는 단추)뿐이라 스위치가 따로 없다.
 */
type Env = Record<string, string | undefined>;
export type ProfileOn = { memory: boolean; schedule: boolean };

export function talkProfileOn(who: { operator: boolean }, env: Env = process.env): ProfileOn | null {
  const on = { memory: who.operator && talkMemoryEnabled(env), schedule: who.operator && scheduleEnabled(env) };
  return on.memory || on.schedule ? on : null;
}
