import type { ChannelTarget, SendResult, WorkChannel } from "../notify-work/channels";
import type { WorkNotice } from "../notify-work/content";
import { noticeViolations } from "../notify-work/rules";
import { pushAccount, pushMessage, sendWebPush, type PushDeviceTarget, type PushMessage, type PushSendResult, type VapidConfig } from "./web-push";

/*
 * 웹 푸시를 작업 알림의 '보내는 길' 하나로 — lib/notify-work/channels.ts 의 web_push 자리(모양 · 고르기 규칙은 그대로: 소리 · 밤 · 진행 중 안 보냄).
 * 앱 푸시(app_push)도 같은 WorkChannel 모양 · 같은 내용 한 벌(WorkNotice)을 쓴다 — 기기마다 글을 다시 만들지 않는다.
 *   받을 곳  ChannelTarget.webPush = 그 계정의 켜진 기기들(lib/push/devices.ts)
 *   내용     제목 · 한 줄(문구 표 그대로) + 기기 알림이라 세부 한 줄(그 기기가 '내용 숨김'이면 뺀다)
 *   사라진 구독 → disable(기기 줄 끄기). 한 기기라도 받으면 'sent'
 */
export type WebPushChannelDeps = {
  config: VapidConfig | null;
  enabled: boolean;
  disable(deviceId: string, why: string): Promise<void>;
  fetcher?: typeof fetch;
  now?: () => number;
};
export const devicesOf = (target: ChannelTarget): PushDeviceTarget[] => (Array.isArray(target.webPush) ? (target.webPush as PushDeviceTarget[]) : []);

/** 기기들에 같은 꾸러미 — 기기마다 계정 표 · 내용 숨김만 다르다 */
export async function pushToDevices(devices: readonly PushDeviceTarget[], build: (device: PushDeviceTarget, account: string) => PushMessage, deps: WebPushChannelDeps): Promise<SendResult> {
  if (!deps.enabled || !deps.config) return { status: "not_ready" };
  if (!devices.length) return { status: "no_target" };
  const results: PushSendResult[] = [];
  for (const device of devices.slice(0, 10)) {
    const result = await sendWebPush(device, build(device, await pushAccount(device.userId)), deps.config, { fetcher: deps.fetcher, now: deps.now?.() });
    if (result.status === "gone") await deps.disable(device.deviceId, "gone").catch(() => undefined);
    results.push(result);
  }
  if (results.some((result) => result.status === "sent")) return { status: "sent" };
  if (results.every((result) => result.status === "gone")) return { status: "no_target" };
  return { status: "failed", retryable: results.some((result) => result.status === "failed" && result.retryable) };
}

/** 작업 알림 한 벌 → 꾸러미 */
export function workPushMessage(notice: WorkNotice, account: string, contentHidden: boolean, sound: boolean): PushMessage {
  const detail = !contentHidden && !notice.hidden ? notice.detail : null;
  return pushMessage({ account, kind: "work", tag: notice.slot, stamp: notice.stamp, title: notice.title, body: detail ? `${notice.line} ${detail}` : notice.line, deeplink: notice.link, silent: !sound });
}

export function webPushChannel(deps: WebPushChannelDeps): WorkChannel {
  return {
    id: "web_push", loud: false, canProgress: false, carries: "full", patient: false, wants: "webPush",
    ready: () => deps.enabled && Boolean(deps.config),
    async send(notice, target) {
      if (noticeViolations(notice).length) return { status: "failed", retryable: false };
      return pushToDevices(devicesOf(target), (device, account) => workPushMessage(notice, account, device.contentHidden, notice.sound), deps);
    },
  };
}
