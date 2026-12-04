import type { AutonomyLevel } from "../prefs/autonomy";
import { OFFER_ACTIONS, offerAction, type OfferActionKind, type OfferStore } from "../suggest/offers";
import { confirmScheduledAction, deleteScheduledAction, publicAction, toggleScheduledAction } from "./service";
import type { ScheduleStore } from "./store";
import { HANDOFF_ACTIONS, handoffAction, type HandoffActionKind, type HandoffDeps } from "../handoff/handoffs";

/*
 * POST /api/talk/actions — 참고 앱처럼 화면의 동작을 한 길로(POST api/actions {action_id, kind, payload} — 명세 04 의 4절).
 * 받는 동작(이 밖의 이름은 400):
 *   create_scheduled_action(name) · toggle_scheduled_action(name, paused) · delete_scheduled_action(name)   ← TALK_SCHEDULE_ENABLED
 *   offer_accept(offer_id, label, quote) · offer_like(offer_id, on) · offer_reject · offer_reject_undo · offer_seen(offer_id)  ← TALK_SUGGEST_ENABLED
 *   request_handoff(name) · cancel_handoff(name) · acknowledge_handoff_result(name)   ← TALK_HANDOFF_ENABLED(이름 붙은 큰 일 — lib/handoff/handoffs.ts · 같은 action_id 는 한 번만)
 * 문(로그인 · 운영자)은 부르는 쪽(app/api/talk/actions/route.ts)이 먼저 본다. AI 를 부르지 않는다.
 * 확정 · 멈춤 · 지우기는 이 길뿐이다 — AI 도구에는 없다(설계 13 E18 · scripts/talk-schedules.test.ts).
 * 앱 안 알림 목록(activity)은 만들지 않는다 — 참고 앱에 없다(명세 10 의 12-7 실측). 알림은 기기 알림 · 메일 · 대화 속 말이 전부.
 */
export const SCHEDULE_ACTIONS = ["create_scheduled_action", "toggle_scheduled_action", "delete_scheduled_action"] as const;
export type TalkActionKind = (typeof SCHEDULE_ACTIONS)[number] | OfferActionKind | HandoffActionKind;
export type TalkActionDeps = {
  ownerHash: string;
  now: Date;
  scheduleOn: boolean;
  suggestOn: boolean;
  /** 이름 붙은 큰 일 — 스위치가 꺼져 있으면 false(404) */
  handoffOn?: boolean;
  handoff?: () => Omit<HandoffDeps, "ownerHash" | "now">;
  schedules: () => ScheduleStore;
  offers: () => OfferStore;
  /** 확정할 때만 — 계정의 자율 단계(절차의 상한이 된다) · 메일 받을 계정의 봉인 */
  confirmInput: () => Promise<{ autonomy: AutonomyLevel; route: string | null }>;
};
export type TalkActionResult = { status: number; body: Record<string, unknown> };
const fail = (status: number, code: string, message: string): TalkActionResult => ({ status, body: { error: { code, message } } });

export function parseTalkAction(body: unknown): { kind: TalkActionKind; payload: Record<string, unknown>; actionId: string | null } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const kind = input.kind;
  if (typeof kind !== "string" || ![...SCHEDULE_ACTIONS, ...OFFER_ACTIONS, ...HANDOFF_ACTIONS].includes(kind as TalkActionKind)) return null;
  const payload = input.payload && typeof input.payload === "object" && !Array.isArray(input.payload) ? input.payload as Record<string, unknown> : {};
  const actionId = typeof input.action_id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(input.action_id) ? input.action_id : null;
  return { kind: kind as TalkActionKind, payload, actionId };
}

export async function runTalkAction(body: unknown, deps: TalkActionDeps): Promise<TalkActionResult> {
  const action = parseTalkAction(body);
  if (!action) return fail(400, "ACTION_BAD_REQUEST", "할 수 없는 동작이에요.");
  const { kind, payload } = action;
  if ((HANDOFF_ACTIONS as readonly string[]).includes(kind)) {
    if (!deps.handoffOn || !deps.handoff) return fail(404, "HANDOFF_CLOSED", "아직 준비 중이에요.");
    return handoffAction(kind as HandoffActionKind, payload, action.actionId, { ...deps.handoff(), ownerHash: deps.ownerHash, now: deps.now });
  }
  if ((OFFER_ACTIONS as readonly string[]).includes(kind)) {
    if (!deps.suggestOn) return fail(404, "SUGGEST_CLOSED", "아직 준비 중이에요.");
    const result = await offerAction(deps.offers(), deps.ownerHash, kind as OfferActionKind, payload, deps.now);
    return result.ok ? { status: 200, body: { ok: true, offer: result.offer, ...(result.draft !== undefined ? { draft: result.draft } : {}) } } : fail(result.status, result.code, result.message);
  }
  if (!deps.scheduleOn) return fail(404, "SCHEDULE_CLOSED", "아직 준비 중이에요.");
  const store = deps.schedules();
  const result = kind === "create_scheduled_action" ? await confirmScheduledAction(store, deps.ownerHash, payload, { now: deps.now, ...(await deps.confirmInput()) })
    : kind === "toggle_scheduled_action" ? await toggleScheduledAction(store, deps.ownerHash, payload, deps.now)
    : await deleteScheduledAction(store, deps.ownerHash, payload);
  if (!result.ok) return fail(result.status, result.code, result.message);
  return { status: 200, body: { ok: true, action: result.entry ? publicAction(result.entry) : null } };
}
