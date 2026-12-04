import { chooseChannels, trimFor, type ChannelId, type ChannelTarget, type SkipWhy, type WorkChannel, type WorkNoticePrefs } from "./channels";
import { buildWorkNotice, type NoticeKey, type WorkEvent, type WorkNotice } from "./content";
import { inQuietHours, isNewer, nextQuietEnd, noticeViolations } from "./rules";

/*
 * 작업 알림 한 번 — "상태 변화 한 번 → 보낼지 말지 → 어느 길로 → 보냄 기록". 시험: scripts/notify-work.test.ts
 *
 * 쓰는 법: 작업의 상태가 바뀌는 자리에서 dispatchWorkNotice(fromRunState(run, owner), deps) 하나만 부른다.
 *          미룬 것(밤 · '직접 하실 일' 메일 기다림 · 다시 보내기)은 5분 예약 실행이 flushDeferredNotices(deps) 로 보낸다.
 * 두 함수는 던지지 않는다 — 알림이 안 되어도 작업은 멈추지 않는다.
 * 저장(NoticeStore): 운영은 DB 표 work_notice_*(store-supabase.ts), 표가 없거나 DB 모드가 아니면 메모리. 실제로 부르는 곳은 server.ts
 * (작업 서버가 상태를 알리는 POST /api/agent/runs/:id/event · 5분 예약 실행).
 */

export { MAIL_NEED_WAIT_MS } from "./channels";

/** 보냄 기록 한 줄 — 내용은 없다(누가 · 어느 자리 · 어느 길 · 결과뿐) */
export type NoticeRecord = { slot: string; stamp: number; channel: ChannelId; key: NoticeKey; owner: string; result: "sent" | "failed"; at: number };
/** 미뤄 둔 알림 — notice 는 그 길에 실어도 되는 것만 남긴 것(trimFor) */
export type DeferredNotice = { slot: string; stamp: number; channel: ChannelId; until: number; owner: string; runId: string; notice: WorkNotice; attempt: number; /** 받을 곳을 다시 찾는 봉인된 표(handle.ts) — 받을 곳 자체(메일 주소)는 미뤄 둔 것에 두지 않는다 */ route?: string | null };

export interface NoticeStore {
  /** 이 자리의 번호를 올린다 — 지금까지보다 클 때만 true(한 번에 한 쪽만 true 가 되어야 한다) */
  advance(slot: string, stamp: number, owner?: string): Promise<boolean>;
  latest(slot: string): Promise<number | null>;
  /** 같은 자리 · 같은 번호 · 같은 길은 한 번만 — 처음 맡은 쪽만 true */
  claim(slot: string, stamp: number, channel: ChannelId, meta?: { owner: string; key: NoticeKey }): Promise<boolean>;
  /** 보내지 못했을 때 맡은 것을 놓는다(다시 보내기용) */
  release(slot: string, stamp: number, channel: ChannelId): Promise<void>;
  record(row: NoticeRecord): Promise<void>;
  /** 미뤄 둔다 — 같은 자리 · 같은 길에 이미 있으면 바꾼다 */
  defer(item: DeferredNotice): Promise<void>;
  /** 때가 된 것을 꺼낸다(꺼낸 것은 목록에서 빠진다) */
  takeDue(now: number): Promise<DeferredNotice[]>;
  /** 이 자리의 옛 번호로 미뤄 둔 것을 버린다 */
  dropDeferred(slot: string, belowStamp: number): Promise<void>;
}

/** 메모리 저장 — 시험과 개발용. 운영에서는 요청마다 사라지므로 DB 구현으로 바꿔 끼운다 */
export function memoryNoticeStore(): NoticeStore & { records(): Promise<NoticeRecord[]>; pending(): Promise<DeferredNotice[]> } {
  const stamps = new Map<string, number>();
  const claims = new Set<string>();
  const rows: NoticeRecord[] = [];
  let deferred: DeferredNotice[] = [];
  const claimKey = (slot: string, stamp: number, channel: ChannelId) => `${slot}|${stamp}|${channel}`;
  return {
    async advance(slot, stamp) { if (!isNewer(stamp, stamps.get(slot))) return false; stamps.set(slot, stamp); return true; },
    async latest(slot) { return stamps.get(slot) ?? null; },
    async claim(slot, stamp, channel) { const key = claimKey(slot, stamp, channel); if (claims.has(key)) return false; claims.add(key); return true; },
    async release(slot, stamp, channel) { claims.delete(claimKey(slot, stamp, channel)); },
    async record(row) { rows.push(row); },
    async defer(item) { deferred = [...deferred.filter((other) => !(other.slot === item.slot && other.channel === item.channel)), item]; },
    async takeDue(now) { const due = deferred.filter((item) => item.until <= now); deferred = deferred.filter((item) => item.until > now); return due; },
    async dropDeferred(slot, belowStamp) { deferred = deferred.filter((item) => !(item.slot === slot && item.stamp < belowStamp)); },
    async records() { return rows.map((row) => ({ ...row })); },
    async pending() { return deferred.map((item) => ({ ...item })); },
  };
}

export type DispatchDeps = {
  store: NoticeStore;
  channels: readonly WorkChannel[];
  /** 손님의 알림 설정 */
  prefsFor(owner: string): Promise<WorkNoticePrefs>;
  /** 손님의 받을 곳(메일 주소 등) — 보내는 그 순간에만 읽는다. 미뤄 둔 것에는 저장하지 않는다(route 는 그 손님을 다시 찾는 봉인된 표) */
  targetFor(owner: string, route?: string | null): Promise<ChannelTarget>;
  /** 손님이 지금 그 작업 화면을 보고 있는가(rules.ts isWatching 으로 판단해 돌려준다) */
  watching(owner: string, runId: string, now: number): Promise<boolean>;
  now: number;
  /** '직접 하실 일' 메일을 기다리는 시간 — 0 이면 바로 */
  mailNeedWaitMs?: number;
};
export type DispatchResult = { outcome: "handled" | "stale" | "watching" | "invalid" | "trouble"; sent: ChannelId[]; deferred: ChannelId[]; skipped: Array<{ channel: ChannelId; why: SkipWhy }> };
export type FlushResult = { sent: ChannelId[]; dropped: number; kept: number };

/** 다시 보내기 — 5분 뒤, 두 번까지 */
export const RETRY_WAIT_MS = 5 * 60_000, MAX_RETRIES = 2;

type Delivery = "sent" | "retry" | "dropped";
/** 길 하나로 보낸다 — 한 번만 맡고(claim), 결과를 적고, 잠깐의 실패는 다시 보내기로 미룬다 */
async function deliver(deps: DispatchDeps, channel: WorkChannel, notice: WorkNotice, runId: string, attempt: number, route: string | null): Promise<Delivery> {
  const { store, now } = deps;
  const trimmed = trimFor(channel, notice);
  if (noticeViolations(trimmed).length) return "dropped";
  if (!(await store.claim(trimmed.slot, trimmed.stamp, channel.id, { owner: trimmed.owner, key: trimmed.key }))) return "dropped";
  let result: Awaited<ReturnType<WorkChannel["send"]>>;
  // 발송기가 던지면 갔는지 알 수 없다 — 두 번 가지 않게 다시 보내지 않는다
  try { result = await channel.send(trimmed, await deps.targetFor(notice.owner, route)); } catch { result = { status: "failed", retryable: false }; }
  if (result.status === "not_ready" || result.status === "no_target") { await store.release(trimmed.slot, trimmed.stamp, channel.id); return "dropped"; }
  await store.record({ slot: trimmed.slot, stamp: trimmed.stamp, channel: channel.id, key: trimmed.key, owner: trimmed.owner, result: result.status === "sent" ? "sent" : "failed", at: now });
  if (result.status === "sent") return "sent";
  if (!result.retryable || attempt >= MAX_RETRIES) return "dropped";
  await store.release(trimmed.slot, trimmed.stamp, channel.id);
  await store.defer({ slot: trimmed.slot, stamp: trimmed.stamp, channel: channel.id, until: now + RETRY_WAIT_MS, owner: trimmed.owner, runId, notice: trimmed, attempt: attempt + 1, route });
  return "retry";
}

/** 상태 변화 한 번을 알린다 — route: 받을 곳을 다시 찾는 봉인된 표(미뤄 둔 것을 나중에 보낼 때 쓴다) */
export async function dispatchWorkNotice(event: WorkEvent, deps: DispatchDeps, options: { route?: string | null } = {}): Promise<DispatchResult> {
  const route = options.route ?? null;
  const result: DispatchResult = { outcome: "handled", sent: [], deferred: [], skipped: [] };
  try {
    const { store, now } = deps;
    const prefs = await deps.prefsFor(event.owner);
    const notice = buildWorkNotice(event, { hidden: prefs.hidden });
    if (noticeViolations(notice).length) return { ...result, outcome: "invalid" };
    // 1. 옛 소식 · 같은 소식은 버린다(같은 번호는 여기서 한 번만 통과한다)
    if (!(await store.advance(notice.slot, notice.stamp, event.owner))) return { ...result, outcome: "stale" };
    // 새 소식이 왔으니 이 작업의 미뤄 둔 옛 소식은 버린다
    await store.dropDeferred(notice.slot, notice.stamp);
    // 2. 지금 그 화면을 보고 있으면 보내지 않는다
    if (await deps.watching(event.owner, event.runId, now)) return { ...result, outcome: "watching" };
    // 3. 어느 길로 — 길마다 보냄 / 미룸 / 건너뜀
    const plans = chooseChannels(notice, { prefs, channels: deps.channels, target: await deps.targetFor(event.owner, route), now, mailNeedWaitMs: deps.mailNeedWaitMs });
    for (const plan of plans) {
      const id = plan.channel.id;
      if (plan.action === "skip") { result.skipped.push({ channel: id, why: plan.why }); continue; }
      const toSend = { ...notice, sound: plan.sound };
      if (plan.action === "defer") {
        await store.defer({ slot: notice.slot, stamp: notice.stamp, channel: id, until: plan.until, owner: event.owner, runId: event.runId, notice: trimFor(plan.channel, toSend), attempt: 0, route });
        result.deferred.push(id);
        continue;
      }
      const delivery = await deliver(deps, plan.channel, toSend, event.runId, 0, route);
      if (delivery === "sent") result.sent.push(id); else if (delivery === "retry") result.deferred.push(id);
    }
    return result;
  } catch { return { ...result, outcome: "trouble" }; }
}

/** 미뤄 둔 알림 가운데 때가 된 것을 보낸다 — 5분 예약 실행이 부른다. 그 사이 새 소식이 왔거나 손님이 화면을 열었으면 버린다 */
export async function flushDeferredNotices(deps: DispatchDeps): Promise<FlushResult> {
  const result: FlushResult = { sent: [], dropped: 0, kept: 0 };
  try {
    const { store, now } = deps;
    for (const item of await store.takeDue(now)) {
      try {
        const channel = deps.channels.find((candidate) => candidate.id === item.channel);
        const prefs = await deps.prefsFor(item.owner);
        const stillWanted = channel?.ready() && prefs.enabled && !prefs.off.includes(item.channel) && (await store.latest(item.slot)) === item.stamp && !(await deps.watching(item.owner, item.runId, now));
        if (!channel || !stillWanted) { result.dropped += 1; continue; }
        // 울리는 수단은 꺼낸 때가 밤이면 다시 아침으로
        if (channel.loud && inQuietHours(now)) { await store.defer({ ...item, until: nextQuietEnd(now) }); result.kept += 1; continue; }
        // 기다리는 사이 '내용 숨김'을 켰으면 숨긴 글로 다시 만든다
        const notice = prefs.hidden && !item.notice.hidden ? hide(item.notice) : item.notice;
        const delivery = await deliver(deps, channel, notice, item.runId, item.attempt, item.route ?? null);
        if (delivery === "sent") result.sent.push(item.channel); else if (delivery === "retry") result.kept += 1; else result.dropped += 1;
      } catch { result.dropped += 1; }
    }
  } catch { /* 저장이 안 되면 다음 실행이 다시 본다 */ }
  return result;
}

/** 이미 만든 알림을 '내용 숨김' 글로 바꾼다 — 문구는 다시 표에서 */
function hide(notice: WorkNotice): WorkNotice {
  const kind = notice.key.startsWith("need_") ? { kind: "needs_human" as const, need: notice.key.slice(5) as never } : { kind: notice.key as "running" | "done" | "failed" | "stopped" };
  const hidden = buildWorkNotice({ runId: "", owner: notice.owner, stamp: notice.stamp, status: kind }, { hidden: true });
  return { ...notice, title: hidden.title, line: hidden.line, detail: null, siteName: null, progress: null, hidden: true };
}
