// 합성 미리보기 전용(lib/synthetic-preview.ts) — 5분 실행(cron)을 기다리지 않고 로그인한 계정의 켜진 예약을 지금 한 번 돌린다. 운영에서는 404.
// 켜진 예약의 다음 실행 시각을 방금 전으로 당긴 뒤 지금 시각으로 실행한다(실행 기록 날짜 · '얼마 전'이 실제 시각 그대로) —
// 프로필 예약 상세의 실행 기록 · 회차 화면을 화면 규칙(scripts/ui-rules.d/profile-tabs.mjs)이 본다.
// AI 는 미리보기의 가짜 AI 만 부른다(실제 AI 없음).
import { scheduleStoreServer, sweepTalkSchedules } from "../../../../lib/schedule/server";
import { syntheticPreviewEnabled, syntheticPreviewNotFound } from "../../../../lib/synthetic-preview";
import { talkPageGate } from "../../../../lib/talk/server";

export async function POST() {
  if (!syntheticPreviewEnabled()) return syntheticPreviewNotFound();
  const gate = await talkPageGate();
  if (!gate.ok) return Response.json({ error: gate.why }, { status: gate.status });
  try {
    const store = scheduleStoreServer(), now = new Date(), due = new Date(now.getTime() - 1000).toISOString();
    for (const entry of await store.entries(gate.identity.ownerHash)) {
      if (entry.schedule.status === "active") await store.setState(gate.identity.ownerHash, entry.schedule.id, { status: "active", nextRunAt: due, playbookStatus: entry.playbook.status }, now);
    }
    return Response.json({ result: await sweepTalkSchedules() });
  } catch (error) { return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 }); }
}
