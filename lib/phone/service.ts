import { callMinutes } from "../talk/call-usage";
import { outcomeOf } from "./outcome";
import { phoneScript } from "./script";
import { groundedSummary } from "./summary";
import { readTicket, signTicket, type PhoneTicket } from "./ticket";
import { mergeTranscript } from "./transcript";
import type { PhoneCallView, PhoneVendor } from "./types";

/*
 * 전화 대행의 서버 흐름 — 시작(승인 카드의 [걸기] 뒤) · 진행 읽기 · 끊기. 화면은 통화표(lib/phone/ticket.ts)만 들고 다닌다.
 * 참고 앱 코드 사실(명세 05 1-1): 전화는 서버가 걸고 앱은 진행만 보인다 · 끊기는 end_phone_call(call_id) — 누르면 hangup_requested 가 서고 서버가 끊는다.
 *   시작   서명 · 주인 · 기한이 맞는 '승인 전' 표만. 같은 통화는 한 번만 건다(공유 카운터 firstTime) → 하루 상한 → 대본(첫마디 = 안내) → 업체에 건다 → '건 뒤' 표
 *   읽기   업체 상태를 그대로 옮기되 화면에 보낼 칸만 고른다(소리 · 녹음 주소는 나가지 않는다). 끝났으면 결과 6가지 중 하나 + 근거 있는 요약, 통화 분은 한 번만 적는다
 *   끊기   업체에 끊기 요청은 한 번만(두 번 눌러도 한 번). 표에 끊기 누른 때를 적어 돌려준다
 *   상한   최대 길이(TALK_PHONE_MAX_SECONDS)를 넘기면 서버가 끊는다(한 번)
 * 규칙 시험: scripts/talk-voice-phone.test.ts P4 · P5 · P6 · P9 · P10
 */
export type PhoneDeps = {
  vendor: PhoneVendor;
  key: string;
  now(): number;
  maxSeconds: number;
  /** 이 일이 처음인가(공유 카운터 한 칸) — 같은 통화를 두 번 걸거나 두 번 끊거나 분을 두 번 적지 않게 */
  firstTime(bucket: string, id: string): Promise<boolean>;
  /** 하루 거는 횟수를 하나 센다 — 상한 안이면 true */
  countDaily(owner: string): Promise<boolean>;
  /** 통화 분을 사용량에 적는다(통화 하나에 한 번) */
  addMinutes(owner: string, minutes: number): Promise<void>;
};
export type PhoneFailure = "bad_ticket" | "already" | "daily_limit" | "unreachable";
export type PhoneStart = { ok: true; ticket: string; view: PhoneCallView } | { ok: false; error: PhoneFailure };
export type PhonePoll = { ok: true; view: PhoneCallView } | { ok: false; error: PhoneFailure };
export type PhoneHangup = { ok: true; ticket: string } | { ok: false; error: PhoneFailure };

export const PHONE_FAILURE_LINES: Record<PhoneFailure, string> = {
  bad_ticket: "이 전화 요청은 끝났어요. 다시 부탁해 주세요.",
  already: "이 전화는 이미 걸었어요.",
  daily_limit: "오늘 걸 수 있는 전화를 다 썼어요. 내일 다시 채워져요.",
  unreachable: "전화를 걸지 못했어요. 잠시 뒤 다시 부탁해 주세요.",
};

const GRACE_MS = 30 * 60_000;
const scriptOf = (ticket: PhoneTicket, maxSeconds: number) => phoneScript({ purpose: ticket.title, counterpart: ticket.counterpart, questions: ticket.questions, business: ticket.business ?? null, maxSeconds });
const baseView = (ticket: PhoneTicket): PhoneCallView => ({ callId: ticket.id, title: ticket.title, counterpart: ticket.counterpart, live: true, hangupRequested: Boolean(ticket.hangupAt), ...(ticket.startedAt ? { startedAt: ticket.startedAt } : {}), lines: [] });

async function liveTicket(owner: string, token: unknown, deps: PhoneDeps): Promise<PhoneTicket | null> {
  const ticket = await readTicket(token, deps.key, deps.now());
  return ticket && ticket.stage === "live" && ticket.owner === owner && ticket.vendorCallId && ticket.startedAt ? ticket : null;
}

export async function startCall(owner: string, token: unknown, deps: PhoneDeps): Promise<PhoneStart> {
  const ticket = await readTicket(token, deps.key, deps.now());
  if (!ticket || ticket.stage !== "ask" || ticket.owner !== owner) return { ok: false, error: "bad_ticket" };
  if (!(await deps.firstTime("talk-call-start", `${owner}:${ticket.id}`))) return { ok: false, error: "already" };
  if (!(await deps.countDaily(owner))) return { ok: false, error: "daily_limit" };
  const script = scriptOf(ticket, deps.maxSeconds);
  let placed: { vendorCallId: string };
  try { placed = await deps.vendor.place({ callId: ticket.id, to: ticket.to, script }); }
  catch { return { ok: false, error: "unreachable" }; }
  const startedAt = deps.now();
  const live: PhoneTicket = { ...ticket, stage: "live", vendor: deps.vendor.info.id, vendorCallId: placed.vendorCallId, startedAt, exp: startedAt + deps.maxSeconds * 1000 + GRACE_MS };
  return { ok: true, ticket: await signTicket(live, deps.key), view: baseView(live) };
}

export async function pollCall(owner: string, token: unknown, deps: PhoneDeps): Promise<PhonePoll> {
  const ticket = await liveTicket(owner, token, deps);
  if (!ticket) return { ok: false, error: "bad_ticket" };
  const now = deps.now(), script = scriptOf(ticket, deps.maxSeconds);
  let status;
  try { status = await deps.vendor.status({ vendorCallId: ticket.vendorCallId!, script, startedAt: ticket.startedAt!, ...(ticket.hangupAt ? { hangupAt: ticket.hangupAt } : {}), now }); }
  catch { return { ok: true, view: baseView(ticket) }; }
  // 최대 길이를 넘겼는데 아직 안 끝났으면 서버가 끊는다(한 번)
  if (status.phase !== "ended" && now >= ticket.startedAt! + deps.maxSeconds * 1000 && await deps.firstTime("talk-call-cap", `${owner}:${ticket.id}`)) await deps.vendor.hangup({ vendorCallId: ticket.vendorCallId! }).catch(() => undefined);
  const lines = mergeTranscript([], Array.isArray(status.transcript) ? status.transcript : []);
  const ended = status.phase === "ended";
  const outcome = ended ? outcomeOf(status.outcome) : undefined;
  const answeredAt = typeof status.answeredAt === "number" ? status.answeredAt : undefined;
  const endedAt = ended ? (typeof status.endedAt === "number" ? status.endedAt : now) : undefined;
  if (ended && await deps.firstTime("talk-call-minutes", `${owner}:${ticket.id}`)) await deps.addMinutes(owner, callMinutes({ answeredAt, endedAt })).catch(() => undefined);
  // 화면에 보낼 칸만 — 업체가 더 보낸 것(녹음 주소 · 소리 · 원래 응답)은 여기서 버린다
  const view: PhoneCallView = {
    ...baseView(ticket), live: !ended, lines,
    ...(answeredAt ? { answeredAt } : {}), ...(endedAt ? { endedAt } : {}), ...(outcome ? { outcome } : {}),
    ...(ended ? { summary: outcome === "answered" ? groundedSummary(status.analysis, lines) : null } : {}),
  };
  return { ok: true, view };
}

export async function hangupCall(owner: string, token: unknown, deps: PhoneDeps): Promise<PhoneHangup> {
  const ticket = await liveTicket(owner, token, deps);
  if (!ticket) return { ok: false, error: "bad_ticket" };
  if (ticket.hangupAt) return { ok: true, ticket: await signTicket(ticket, deps.key) };
  if (await deps.firstTime("talk-call-hangup", `${owner}:${ticket.id}`)) await deps.vendor.hangup({ vendorCallId: ticket.vendorCallId! }).catch(() => undefined);
  return { ok: true, ticket: await signTicket({ ...ticket, hangupAt: deps.now() }, deps.key) };
}
