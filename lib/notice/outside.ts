import { nativePlatform } from "../native-app";
import type { RenderedNotice } from "./table";

/*
 * 앱 밖 길 — 연결 자리만(2026-12-05). 알림 자료 표(lib/notice/table.ts)의 한 벌을 받아 앱 밖(알림 창)으로 넘긴다.
 *   스위치   NEXT_PUBLIC_NOTICE_OUTSIDE=1 일 때만(기본 꺼짐 — 꺼져 있으면 지금과 똑같다)
 *   웹      아무것도 안 함(브라우저 알림은 서버 작업 알림 lib/notify-work · lib/push 가 따로 보낸다)
 *   앱      기기 부품 다리로 넘길 자리(postToDevice) — 아직 알림 메서드가 있는 앱 부품이 없어 늘 '다리 없음'.
 *           앱 부품(OneulDevice)에 notice 메서드를 지으면: lib/native-device.ts 의 부품 타입 표에 notice 를 더하고(scripts/capacitor-plugin-methods.test.ts 가
 *           안드로이드 · iOS 둘 다 선언됐는지 본다) postToDevice 를 그 호출로 바꾼다
 * 실제 푸시 발송 · 잠금 화면 진행 카드 · 네이티브 코드는 여기서 짓지 않는다. 글은 표가 채운 그대로 넘기고 여기서 만들지 않는다.
 * 규칙 시험: scripts/notice-table.test.ts
 */
export const NOTICE_OUTSIDE_SWITCH = "NEXT_PUBLIC_NOTICE_OUTSIDE";
/** 스위치 — 빌드 때 박히는 공개 값(Next 는 process.env.NEXT_PUBLIC_* 를 글자 그대로 바꿔 넣는다) */
export function outsideEnabled(value: string | undefined = process.env.NEXT_PUBLIC_NOTICE_OUTSIDE): boolean { return value === "1"; }

/** 앱 밖으로 넘기는 알림 한 벌 — 표가 채운 글 그대로. 앱 부품은 글을 만들지 않는다 */
export type DeviceNoticeInput = { key: string; frame: "progress" | "line" | "dialog"; title: string; body: string; meta: string | null; tone: string; buttons: ReadonlyArray<{ label: string; act: string }> };
/** 기기 부품 다리 자리 — 아직 앱 부품에 알림 메서드가 없다(위 설명). 늘 false = 아무것도 하지 않음 */
export async function postToDevice(_input: DeviceNoticeInput): Promise<boolean> { return false; }

export type OutsideResult = { sent: true } | { sent: false; why: "switch_off" | "not_outside" | "web" | "no_bridge" };
export type OutsideDeps = { enabled: boolean; platform: () => "ios" | "android" | null; post: (input: DeviceNoticeInput) => Promise<boolean> };

/** 넘기는 모양 — 표가 채운 글 그대로(칸 이름만 고른다) */
export function outsidePayload(notice: RenderedNotice): DeviceNoticeInput {
  return { key: notice.key, frame: notice.frame, title: notice.title, body: notice.body, meta: notice.meta, tone: notice.tone, buttons: notice.buttons.map((button) => ({ label: button.label, act: button.act })) };
}

/** 표의 한 벌을 앱 밖으로 — 스위치 꺼짐 · 앱 밖으로 보내지 않는 줄 · 웹 · 다리 없는 앱이면 아무것도 하지 않고 까닭을 돌려준다 */
export async function sendOutside(notice: RenderedNotice, deps: Partial<OutsideDeps> = {}): Promise<OutsideResult> {
  const enabled = deps.enabled ?? outsideEnabled();
  if (!enabled) return { sent: false, why: "switch_off" };
  if (!notice.outside) return { sent: false, why: "not_outside" };
  if (!(deps.platform ?? nativePlatform)()) return { sent: false, why: "web" };
  return (await (deps.post ?? postToDevice)(outsidePayload(notice))) ? { sent: true } : { sent: false, why: "no_bridge" };
}
