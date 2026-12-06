import { scheduleFor } from "../schedule/config";
import { talkMemoryFor } from "./memory";

/*
 * 대화 상대 프로필(3칸 — 한 일 · 예약한 작업 · 기억)을 이 계정에 보일까 — 서버만 정한다(app/plan/talk/page.tsx · profile 화면들).
 * 따로 스위치를 두지 않고 칸의 기능 문을 따른다: talkMemoryFor 또는 scheduleFor(기능 스위치 + 운영자이거나 손님에게 여는 스위치).
 * 둘 다 닫혀 있으면 프로필도 없다 — ☰ 메뉴에 줄이 없고 /plan/talk/profile 은 404. 2026-12-06 사장님 "그냥 다 열어" — wrangler.jsonc 에 여는 스위치를 켜 둔다.
 * 칸마다: 기억은 기억 스위치, 예약은 예약 스위치가 꺼져 있으면 그 칸은 '준비 중' 한 줄. 한 일 칸은 실측 빈 화면(대화로 가는 단추)뿐이라 스위치가 따로 없다.
 */
type Env = Record<string, string | undefined>;
export type ProfileOn = { memory: boolean; schedule: boolean };

export function talkProfileOn(who: { operator: boolean }, env: Env = process.env): ProfileOn | null {
  const on = { memory: talkMemoryFor(who.operator, env), schedule: scheduleFor(who.operator, env) };
  return on.memory || on.schedule ? on : null;
}
