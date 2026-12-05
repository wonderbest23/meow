import { sendLandingLeadEmail, type LeadEmailPayload } from "../landing/lead-email";
import { isNeedKey, type WorkNotice } from "./content";
import { inQuietHours, nextQuietEnd, noticeViolations } from "./rules";

/*
 * 작업 알림을 '보내는 길' — 수단마다 같은 모양(send(내용, 받을 곳))이라 나중 수단을 끼우기만 하면 된다. 시험: scripts/notify-work.test.ts
 *   메일      지금 쓸 수 있다(기존 메일 발송 lib/landing/lead-email.ts 그대로)
 *   브라우저 알림  lib/push/channel.ts(웹 푸시 · WEB_PUSH_ENABLED + VAPID 열쇠가 있을 때만)
 *   아이폰 · 안드로이드 앱 알림  lib/push/app-channel.ts(앱 푸시 · 진행 표시) — PUSH_ENABLED 를 켜고 애플 · 파이어베이스 열쇠가 있을 때만
 *   문자 · 카카오 알림톡   아직 없음 — '아직 없음'을 돌려주는 자리만
 * 어느 길로 보낼지는 chooseChannels 가 고른다(손님 설정 · 수단 가능 여부 · 밤 금지 시간).
 */

export const CHANNEL_IDS = ["mail", "alimtalk", "sms", "web_push", "ios_push"] as const;
export type ChannelId = typeof CHANNEL_IDS[number];
/** 설정 화면 · 운영 화면에 보일 수단 이름 */
export const CHANNEL_NAME: Record<ChannelId, string> = { mail: "메일", alimtalk: "카카오 알림톡", sms: "문자", web_push: "브라우저 알림", ios_push: "아이폰 알림" };

/** 받을 곳 — 수단마다 필요한 것 하나. 값은 기록 · 로그에 남기지 않는다 */
export type ChannelTarget = { email?: string | null; phone?: string | null; webPush?: unknown; iosPush?: unknown };
export type SendResult =
  | { status: "sent"; id?: string }
  /** 아직 만들지 않았거나 설정이 없는 수단 */
  | { status: "not_ready" }
  /** 이 손님에게는 받을 곳이 없다 */
  | { status: "no_target" }
  | { status: "failed"; retryable: boolean };

export interface WorkChannel {
  id: ChannelId;
  /** 울리는 수단(문자 · 알림톡) — 밤에는 미루거나 건너뛰고, 둘 중 하나로만 보낸다 */
  loud: boolean;
  /** 이미 간 알림을 고칠 수 있는가(진행 표시) — 고칠 수 없는 수단에는 진행 중 걸음을 보내지 않는다 */
  canProgress: boolean;
  /** fixed: 표의 문구와 주소만 싣는다(우리 손을 떠나 남의 서비스에 남는 길) · full: 사이트 이름 · 세부도 싣는다(기기 알림) */
  carries: "fixed" | "full";
  /** 늦게 봐도 되는 길 — '직접 하실 일'은 잠깐 기다렸다가 보낸다(그 사이 화면을 열면 보내지 않는다) */
  patient: boolean;
  /** 받을 곳의 어느 칸을 쓰는가 */
  wants: keyof ChannelTarget;
  ready(): boolean;
  send(notice: WorkNotice, target: ChannelTarget): Promise<SendResult>;
}

/** 이 길에 실어도 되는 것만 남긴다 — fixed 길에는 사이트 이름 · 세부 · 진행률이 아예 건너가지 않는다 */
export function trimFor(channel: Pick<WorkChannel, "carries">, notice: WorkNotice): WorkNotice {
  return channel.carries === "full" ? notice : { ...notice, detail: null, siteName: null, progress: null };
}

/* ── 메일 ── */
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
/** 메일 글 — 제목 · 한 줄 · [확인하기] 주소뿐. 사이트 이름 · 세부 · 본인 정보는 재료로 쓰지 않는다 */
export function buildWorkMail(notice: WorkNotice, from: string, to: string): LeadEmailPayload {
  return { from, to, subject: `[오늘창업] ${notice.title}`, text: [notice.title, notice.line, "", `${notice.action.label}: ${notice.link}`].join("\n") };
}
export type MailChannelDeps = {
  /** landingEmailConfiguration() 의 결과 — 없으면 '아직 없음' */
  config: { key: string; from: string; replyTo?: string } | null;
  /** 발송기 — 시험은 가짜를 넣는다 */
  send?: typeof sendLandingLeadEmail;
  transport?: typeof fetch;
};
export function mailChannel(deps: MailChannelDeps): WorkChannel {
  const send = deps.send ?? sendLandingLeadEmail;
  return {
    id: "mail", loud: false, canProgress: false, carries: "fixed", patient: true, wants: "email",
    ready: () => Boolean(deps.config),
    async send(notice, target) {
      const config = deps.config;
      if (!config) return { status: "not_ready" };
      if (noticeViolations(notice).length) return { status: "failed", retryable: false };
      const to = typeof target.email === "string" ? target.email.trim() : "";
      if (!EMAIL.test(to)) return { status: "no_target" };
      const payload = buildWorkMail(notice, config.from, to);
      // 같은 자리 · 같은 번호는 메일 회사 쪽에서도 한 번만 받는다
      const result = await send(config.replyTo ? { ...payload, replyTo: config.replyTo } : payload, config.key, `work-notice/${notice.slot}/${notice.stamp}`, deps.transport);
      return result.ok ? { status: "sent", id: result.providerId } : { status: "failed", retryable: result.retryable };
    },
  };
}

/* ── 아직 없는 수단의 자리 — 만들 때 이 자리를 진짜 구현으로 바꾼다 ── */
const SHAPE: Record<Exclude<ChannelId, "mail">, Pick<WorkChannel, "loud" | "canProgress" | "carries" | "patient" | "wants">> = {
  alimtalk: { loud: true, canProgress: false, carries: "fixed", patient: false, wants: "phone" },
  sms: { loud: true, canProgress: false, carries: "fixed", patient: false, wants: "phone" },
  web_push: { loud: false, canProgress: true, carries: "full", patient: false, wants: "webPush" },
  ios_push: { loud: false, canProgress: true, carries: "full", patient: false, wants: "iosPush" },
};
export function pendingChannel(id: Exclude<ChannelId, "mail">): WorkChannel {
  return { id, ...SHAPE[id], ready: () => false, send: async () => ({ status: "not_ready" }) };
}
/** 수단 다섯 개 — 순서가 곧 고르는 차례(알림톡이 문자보다 먼저) */
/** webPush: 웹 푸시 길(lib/push/channel.ts) · iosPush: 앱 알림 길(lib/push/app-channel.ts, 이름은 운영 DB 제약 때문에 ios_push 그대로) — 주지 않으면 '아직 없음' 자리 */
export function standardChannels(deps: { mail: MailChannelDeps["config"]; send?: MailChannelDeps["send"]; transport?: typeof fetch; webPush?: WorkChannel; iosPush?: WorkChannel }): WorkChannel[] {
  return [mailChannel({ config: deps.mail, send: deps.send, transport: deps.transport }), pendingChannel("alimtalk"), pendingChannel("sms"), deps.webPush ?? pendingChannel("web_push"), deps.iosPush ?? pendingChannel("ios_push")];
}

/* ── 어느 길로 보낼지 ── */
/** 손님 설정 — enabled: 작업 알림 전체 · progress: 진행 중 걸음 · done: 끝난 소식 · hidden: 내용 숨김 · off: 꺼 둔 수단. '직접 하실 일'과 실패는 전체를 끄지 않는 한 간다 */
export type WorkNoticePrefs = { enabled: boolean; progress: boolean; done: boolean; hidden: boolean; off: readonly ChannelId[] };
export const DEFAULT_WORK_PREFS: WorkNoticePrefs = { enabled: true, progress: true, done: true, hidden: false, off: [] };

export type SkipWhy = "turned_off" | "not_ready" | "no_target" | "quiet_hours" | "not_for_this" | "other_way" | "watching" | "stale";
/** 보내지 않은 까닭 — 설정 화면 · 운영 화면에 보일 쉬운 말 */
export const SKIP_TEXT: Record<SkipWhy, string> = {
  turned_off: "꺼 두신 알림이에요",
  not_ready: "아직 준비 중인 알림 수단이에요",
  no_target: "받을 곳이 등록돼 있지 않아요",
  quiet_hours: "밤에는 울리는 알림을 보내지 않아요",
  not_for_this: "이 수단으로는 보내지 않는 소식이에요",
  other_way: "다른 수단으로 보내서 겹치지 않게 했어요",
  watching: "지금 화면을 보고 계셔서 보내지 않았어요",
  stale: "더 새로운 소식이 있어 보내지 않았어요",
};

export type ChannelPlan = { channel: WorkChannel } & (
  | { action: "send"; sound: boolean }
  | { action: "defer"; until: number; sound: boolean; why: "quiet_hours" | "wait_for_need" }
  | { action: "skip"; why: SkipWhy }
);
/** '직접 하실 일' 메일을 보내기 전에 기다리는 시간 */
export const MAIL_NEED_WAIT_MS = 3 * 60_000;

const hasTarget = (channel: WorkChannel, target: ChannelTarget) => { const value = target[channel.wants]; return value !== null && value !== undefined && value !== "" && value !== false; };

/**
 * 알림 한 벌을 어느 길로 보낼지 — 길마다 '보냄 / 미룸(언제까지) / 건너뜀(까닭)'.
 *   - 진행 중 걸음 · 손님이 멈춘 일: 고칠 수 있는 자리가 있는 수단에만(소리 없음)
 *   - 울리는 수단(알림톡 · 문자)은 하나만. 밤에는 끝 · 실패 소식을 아침으로 미루고, '직접 하실 일'은 바로 보낸다(손님이 맡긴 일이 지금 기다린다 — 명세 04 규칙 17)
 *   - 기기 알림은 밤에도 가되, 끝 · 실패는 소리 없이. 손님이 방금 시킨 일의 '직접 하실 일'만 소리
 */
export function chooseChannels(notice: WorkNotice, input: { prefs: WorkNoticePrefs; channels: readonly WorkChannel[]; target: ChannelTarget; now: number; mailNeedWaitMs?: number }): ChannelPlan[] {
  const { prefs, target, now } = input;
  const need = isNeedKey(notice.key);
  const quiet = inQuietHours(now);
  const progressNews = notice.key === "running" || notice.key === "stopped";
  const kindOff = !prefs.enabled || (progressNews && !prefs.progress) || (notice.key === "done" && !prefs.done);
  const wait = input.mailNeedWaitMs ?? MAIL_NEED_WAIT_MS;
  let loudTaken = false;
  return input.channels.map((channel): ChannelPlan => {
    if (kindOff || prefs.off.includes(channel.id)) return { channel, action: "skip", why: "turned_off" };
    if (!channel.ready()) return { channel, action: "skip", why: "not_ready" };
    if (progressNews && !channel.canProgress) return { channel, action: "skip", why: "not_for_this" };
    if (!hasTarget(channel, target)) return { channel, action: "skip", why: "no_target" };
    if (channel.loud) {
      if (loudTaken) return { channel, action: "skip", why: "other_way" };
      loudTaken = true;
      // 밤: 끝 · 실패는 아침으로. '직접 하실 일'은 손님이 맡긴 일이 지금 기다리는 것이라 바로(명세 04 규칙 17 — 22시 needs_human → 바로)
      if (quiet && !need) return { channel, action: "defer", until: nextQuietEnd(now), sound: notice.sound, why: "quiet_hours" };
      return { channel, action: "send", sound: notice.sound };
    }
    const sound = notice.sound && (!quiet || need);
    if (need && channel.patient && wait > 0) return { channel, action: "defer", until: now + wait, sound, why: "wait_for_need" };
    return { channel, action: "send", sound };
  });
}
