import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { memoryItem } from "../../../../lib/talk/memory";
import { talkMemoryServer } from "../../../../lib/talk/memory-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { talkProfileOn } from "../../../../lib/talk/profile-server";
import { PROFILE_TAB_PARAM, profileDoneItems, profileSchedules, profileTab } from "../../../../lib/talk/profile-view";
import { activityServer, scheduleStoreServer } from "../../../../lib/schedule/server";
import { WAIT_SCREEN_HREF, waitEnabled } from "../../../../lib/wait/config";
import { t } from "../../../../lib/i18n";
import { TALK_PARTNER } from "../talk-partner";
import { TalkLogin } from "../TalkLogin";
import { TalkProfile } from "./TalkProfile";

export const metadata: Metadata = { title: t("ko", "profile.meta.page", { name: TALK_PARTNER }) };
export const dynamic = "force-dynamic";

/*
 * 대화 상대 프로필 — 참고 앱 실측(10 문서 12-2): 대화 머리줄 가운데를 누르면 열린다. 따로 '기억 화면' · '예약 목록'은 없고 이 프로필의 3칸이 그것이다.
 *   한 일(첫 칸 · 들어오면 골라져 있다) · 예약한 작업 · 기억. 주소 ?tab= 으로 다른 칸(상세에서 ← 로 돌아올 때).
 * 문: 자율 채팅의 문(talkPageGate) + 볼 수 있는 계정(gate.sees — 운영자 또는 모두에게 열기) + (기억 또는 예약 스위치 — lib/talk/profile-server.ts). 아니면 없는 화면(404), 로그인 전이면 로그인 안내.
 * 기다림 문(TALK_WAIT_ENABLED)이 켜져 있으면 '예약한 작업' 칸에 기다리는 일 화면 링크 한 줄(app/plan/talk/waits).
 * 칸 자료는 그 칸의 스위치가 켜졌을 때만 읽는다 — 기억 첫 쪽(최신 30개, 다음 쪽은 /api/talk/memories?cursor=) · 예약 목록(lib/schedule 저장소 그대로) · 한 일(예약 실행 기록).
 */
export default async function TalkProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const on = talkProfileOn({ operator: gate.sees });
  if (!on) notFound();
  const owner = gate.identity.ownerHash;
  const memory = on.memory ? talkMemoryServer({ operator: gate.sees }) : null;
  const first = memory ? await memory.list(owner, {}) : null;
  const schedules = on.schedule ? await scheduleStoreServer().entries(owner).then(profileSchedules).catch(() => null) : null;
  // 한 일 = 에이전트가 스스로 한 일(예약 실행 기록, 최신 30) — 예약 스위치가 켜졌을 때만
  const done = on.schedule ? await activityServer().list(owner, 30).then(profileDoneItems).catch(() => []) : [];
  const tab = profileTab((await searchParams)[PROFILE_TAB_PARAM]);
  return <TalkProfile tab={tab} on={on}
    initial={first ? { items: first.items.map(memoryItem), next: first.nextCursor } : null}
    schedules={schedules} done={done} now={Date.now()} waitsHref={waitEnabled() ? WAIT_SCREEN_HREF : null} key="page" />;
}
