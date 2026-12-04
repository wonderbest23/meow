import { scheduleEnabled } from "../schedule/config";
import { talkMemoryEnabled } from "./memory";

/*
 * 대화 상대 프로필(3칸 — 한 일 · 예약한 작업 · 기억)을 이 계정에 보일까 — 서버만 정한다(app/plan/talk/page.tsx · profile 화면들).
 * 따로 스위치를 두지 않고 칸의 기능 스위치를 따른다: 운영자 + (TALK_MEMORY_ENABLED 또는 TALK_SCHEDULE_ENABLED). 둘 다 꺼져 있으면(기본) 프로필도 없다 —
 * 대화 머리줄 가운데가 링크가 아니고 /plan/talk/profile 은 404. 손님에게 여는 것은 약관 검토 뒤(2026-12-04 사장님 결정).
 * 칸마다: 기억은 기억 스위치, 예약은 예약 스위치가 꺼져 있으면 그 칸은 '준비 중' 한 줄. 한 일 칸은 실측 빈 화면(대화로 가는 단추)뿐이라 스위치가 따로 없다.
 */
type Env = Record<string, string | undefined>;
export type ProfileOn = { memory: boolean; schedule: boolean };

export function talkProfileOn(who: { operator: boolean }, env: Env = process.env): ProfileOn | null {
  if (!who.operator) return null;
  const on = { memory: talkMemoryEnabled(env), schedule: scheduleEnabled(env) };
  return on.memory || on.schedule ? on : null;
}
