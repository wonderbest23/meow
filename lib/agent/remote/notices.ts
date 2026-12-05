import { landingEmailConfiguration } from "../../landing/lead-email";
import { finishHandoffRun, handoffEnabled } from "../../handoff/handoffs";
import { handoffStoreServer } from "../../handoff/server";
import { standardChannels, type ChannelTarget } from "../../notify-work/channels";
import { flushDeferredNotices, memoryNoticeStore, type DispatchDeps, type FlushResult, type NoticeStore } from "../../notify-work/dispatch";
import { noticeHandleSecret, openNoticeHandle, sealNoticeHandle } from "../../notify-work/handle";
import { isWatching } from "../../notify-work/rules";
import { fallbackNoticeStore, supabaseNoticeStore } from "../../notify-work/store-supabase";
import { getServerSupabase } from "../../persistence";
import { appPushChannelFromEnv } from "../../push/app-channel";
import { pushEnabled } from "../../push/config";
import { serverWorkPrefsStore } from "../../prefs/work-notice-prefs-server";
import { webPushChannelServer, webPushTarget } from "../../push/server";
import { runnerConfig } from "./config";
import { AGENT_KEY_HEADER } from "./token";

/*
 * 서버 작업 알림을 실제로 잇는 자리(서버 전용 — lib/notify-work 는 순수 부품, 여기가 DB · 메일 설정 · 계정 정보 · 작업 서버를 끼운다). 부르는 곳 두 군데:
 *   1. POST /api/agent/runs/:id/event — 작업 서버가 상태가 바뀔 때(app/api/agent/runs/[id]/event/route.ts → lib/agent/remote/events.ts)
 *   2. 5분 예약 실행(sweepLeadNotifications → flushWorkNoticesNow) — 미뤄 둔 알림('직접 하실 일' 메일 3분 기다림 · 밤 · 다시 보내기)
 * 저장: DB 모드면 운영 표(lib/notify-work/store-supabase.ts), 표가 없거나 DB 가 없으면 이 서버의 메모리.
 * 받을 곳: 계정의 확인된 메일 주소(Supabase 계정 정보) — 보내는 순간에만 읽고 어디에도 남기지 않는다. 앱 알림을 켰으면(PUSH_ENABLED) 그 계정의 등록 기기.
 * 메일 발송기: 기존 lib/landing/lead-email.ts(Resend). 설정이 없으면 메일 길은 '아직 없음'.
 */
const memory = globalThis as typeof globalThis & { __workNoticeMemory?: NoticeStore };
export function workNoticeStore(): NoticeStore {
  const db = getServerSupabase();
  const fallback = (memory.__workNoticeMemory ??= memoryNoticeStore());
  return fallbackNoticeStore(db ? supabaseNoticeStore(db) : null, fallback);
}

/** 계정의 확인된 메일 주소 · 앱 알림(계정만 — 기기 · 토큰은 보내는 순간 lib/push/app-channel.ts 가 찾는다) — 없으면 받을 곳 없음 */
export async function accountTarget(userId: string): Promise<ChannelTarget> {
  const db = getServerSupabase();
  if (!db) return {};
  const push: ChannelTarget = pushEnabled() ? { iosPush: { userId } } : {};
  const found = await db.auth.admin.getUserById(userId).catch(() => null);
  const user = found?.data?.user;
  return user?.email && user.email_confirmed_at ? { email: user.email, ...push } : push;
}

/** 작업 서버에 그 작업의 '손님 화면이 마지막으로 붙어 있던 시각'을 묻는다 — 미뤄 둔 알림을 보내기 직전에. 못 물으면 null(보고 있지 않은 것으로) */
export async function runnerSeenAt(runId: string, owner: string, fetcher: typeof fetch = fetch): Promise<number | null> {
  const config = runnerConfig();
  if (!config || !/^[A-Za-z0-9_-]{1,80}$/.test(runId)) return null;
  try {
    const res = await fetcher(`${config.url}/runs/${encodeURIComponent(runId)}`, { headers: { [AGENT_KEY_HEADER]: config.key, accept: "application/json" }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000) });
    if (res.status !== 200) return null;
    const json = await res.json().catch(() => null) as { owner?: unknown; seenAt?: unknown } | null;
    return json?.owner === owner && typeof json.seenAt === "number" ? json.seenAt : null;
  } catch { return null; }
}

/** 알림 한 번에 쓰는 준비물 — userId 가 있으면(이벤트) 그 계정으로, 없으면(미뤄 둔 것) 봉인된 표를 열어 찾는다 */
export function workNoticeDeps(input: { now?: number; userId?: string; seenAt?: number | null; store?: NoticeStore } = {}): DispatchDeps {
  const secret = noticeHandleSecret(process.env);
  const now = input.now ?? Date.now();
  return {
    store: input.store ?? workNoticeStore(),
    channels: standardChannels({ mail: landingEmailConfiguration(), webPush: webPushChannelServer(), iosPush: appPushChannelFromEnv() }),
    // 손님 알림 설정 — 내 설정 화면이 쓰는 것과 같은 저장(DB 표 · 표가 없으면 이 서버의 메모리, lib/prefs/work-notice-prefs.ts)
    prefsFor: (owner) => serverWorkPrefsStore().read(owner),
    async targetFor(owner, route) {
      const userId = input.userId ?? (await openNoticeHandle(secret, route, owner));
      // 메일 주소 + 켜 둔 브라우저(웹 푸시 — 스위치가 꺼져 있으면 비어 있다)
      return userId ? { ...(await accountTarget(userId)), ...(await webPushTarget(userId)) } : {};
    },
    async watching(owner, runId, at) {
      // 이벤트: 작업 서버가 실어 보낸 시각. 미뤄 둔 것: 보내기 직전에 작업 서버에 다시 묻는다
      const seenAt = input.seenAt !== undefined ? input.seenAt : await runnerSeenAt(runId, owner);
      return isWatching(seenAt, at);
    },
    now,
  };
}

/** 작업을 시작할 때 작업 서버에 맡기는 봉인된 표 — 비밀값이 없으면 null(알림 없이 돈다) */
export async function noticeHandleFor(userId: string, owner: string): Promise<string | null> {
  const secret = noticeHandleSecret(process.env);
  return secret ? sealNoticeHandle(secret, { userId, owner }) : null;
}

/** 이벤트 길의 준비물 — 열쇠 · 봉인 비밀값 · 이 계정에 보낼 알림 준비물 */
export function runEventDeps() {
  return { runnerKey: runnerConfig()?.key ?? null, handleSecret: noticeHandleSecret(process.env), dispatchDeps: (userId: string, seenAt: number | null) => workNoticeDeps({ userId, seenAt }),
    // 이름 붙은 큰 일(TALK_HANDOFF_ENABLED) — 이어 둔 작업이 끝나면 결과 한 장
    ...(handoffEnabled() ? { onRunEnd: (runId: string, end: { status: "done" | "failed" | "stopped"; summary: string }) => finishHandoffRun(handoffStoreServer(), runId, end, new Date()) } : {}) };
}

/** 5분 예약 실행 — 때가 된 미뤄 둔 알림을 보낸다. 던지지 않는다 */
export async function flushWorkNoticesNow(): Promise<FlushResult> {
  return flushDeferredNotices(workNoticeDeps());
}
