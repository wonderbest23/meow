import { STATUS_WORDS } from "../agent/status-words";
import { withEul } from "../josa";
import type { TalkCard } from "../talk/protocol";
import type { TalkTool } from "../talk/tools";

/*
 * 대화 도구 draft_schedule — "매주 월요일 9시에 ○○ 해 줘" → 예약 초안(draft)을 쓰고 확인 카드를 낸다. AI 는 확정하지 못한다(설계 13 E18):
 *   손님이 카드에서 [예약하기]를 고른 뒤에만 create_scheduled_action(이름)이 간다(/api/talk/actions). [그만두기]는 delete_scheduled_action.
 *   카드 모양은 참고 앱 실측 선택지 카드(명세 10 의 4-2 — components/agent-choice-card.tsx) 그대로 — 설계 13 의 4-4 · 4-7 '예약 확정은 선택지 카드'.
 * 운영자 + TALK_SCHEDULE_ENABLED 일 때만 AI 에게 보인다(context.schedule 이 있을 때만 — /api/talk 가 넣는다).
 * 시각 계산 · 검사는 코드(lib/schedule/rule.ts · service.ts)가 한다. 규칙 시험: scripts/talk-schedules.test.ts
 */
export const SCHEDULE_CONFIRM = { id: "confirm", label: "예약하기" } as const;
export const SCHEDULE_CANCEL = { id: "cancel", label: "그만두기" } as const;
export type ScheduleCard = Extract<TalkCard, { kind: "schedule" }>;
export type ScheduleToolDeps = {
  /** 초안 저장 — 이름 · 할 일 · 하는 때를 검사하고 draft 로 둔다. 실패면 AI 에게 돌려줄 까닭 */
  draft(input: { name: unknown; task: unknown; rule: unknown; replaces?: unknown; emoji?: unknown }): Promise<{ ok: true; scheduleId: string; name: string; line: string } | { ok: false; why: string }>;
};

/** 확인 카드 — 질문 한 줄 + 선택지 두 줄(이름 · 하는 때는 질문 안에) */
export function scheduleCard(input: { callId: string; scheduleId: string; name: string; line: string }): ScheduleCard {
  return { kind: "schedule", id: input.callId, scheduleId: input.scheduleId, title: input.name, line: input.line, question: `‘${input.name}’ — ${input.line}에 할까요?`, options: [{ ...SCHEDULE_CONFIRM }, { ...SCHEDULE_CANCEL }] };
}

const RULE_SCHEMA = {
  type: "object",
  description: "When to run, in Korean time. freq daily | weekly (needs days) | monthly (needs monthday) | once (the next time it comes; optional one day or monthday).",
  properties: {
    freq: { type: "string", enum: ["daily", "weekly", "monthly", "once"] },
    days: { type: "array", items: { type: "integer", minimum: 1, maximum: 7 }, description: "1 = Monday ... 7 = Sunday" },
    monthday: { type: "integer", minimum: 1, maximum: 31 },
    at: { type: "string", description: "24-hour HH:MM, e.g. 09:00 or 21:30" },
    until: { type: "string", description: "Optional last date YYYY-MM-DD (inclusive)" },
  },
  required: ["freq", "at"],
} as const;

export const SCHEDULE_TOOLS: TalkTool[] = [{
  name: "draft_schedule", status: "ready", activity: STATUS_WORDS.command,
  // 카드를 냈으면 차례가 끝난다 — 확정은 손님 단추. 검사에 걸렸으면 AI 가 이어서 묻는다
  ends: (result) => (result as { status?: unknown } | null)?.status === "drafted",
  available: (context) => Boolean(context.schedule),
  when: "the founder asks you to do something at a set time or repeatedly (매주 월요일 9시에 ..., 매일 아침 8시에 ..., 매달 1일에 ..., 다음 주 수요일 3시에 한 번 ...)",
  description: "Write a DRAFT schedule and show a confirmation card. You cannot confirm, pause or delete schedules: the founder confirms by tapping the card, and nothing runs before that. Pass `name` (a short Korean noun phrase naming the job, 2-30 characters, e.g. 주간 매출 정리), `task` (what to do each time, in the founder's own words without the time part, e.g. 지난주 매출 정리해 줘) and `rule` (when). If the day or time is unclear, ask one short question instead of guessing. After this, say in one short sentence that it runs once they tap 예약하기. Never say it is already scheduled. When the founder is changing an existing schedule (you just told them its current setting), pass `replaces` with that schedule's exact name and write the whole new version; the old one is removed only when they tap 예약하기. Also pass `emoji`: one emoji that fits the job (shown before its name in the schedule list).",
  input_schema: { type: "object", properties: { name: { type: "string" }, task: { type: "string" }, rule: RULE_SCHEMA, replaces: { type: "string", description: "Exact name of the existing schedule this draft changes (only when editing)" }, emoji: { type: "string", description: "One emoji for the list card" } }, required: ["name", "task", "rule"] },
  async run(context, input, callId) {
    if (!context.schedule) return { error: "scheduling is not available for this account" };
    const saved = await context.schedule.draft({ name: input.name, task: input.task, rule: input.rule, ...(input.replaces !== undefined ? { replaces: input.replaces } : {}), ...(input.emoji !== undefined ? { emoji: input.emoji } : {}) });
    if (!saved.ok) return { status: "refused", error: saved.why };
    const card = scheduleCard({ callId, scheduleId: saved.scheduleId, name: saved.name, line: saved.line });
    context.emit({ type: "card", card });
    context.turn?.say.push(`${saved.line}에 ${withEul(`‘${saved.name}’`)} 하려면 [예약하기]를 눌러 주세요.`);
    return { status: "drafted", name: saved.name, when: saved.line, note: "A draft only. It runs after the founder taps 예약하기 on the card. Your turn ends here." };
  },
}];
