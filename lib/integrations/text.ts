import type { KeyRing } from "../agent/vault-sealed/crypto";
import type { ConnectStore } from "../connect/store";
import { openIntegrationKeys } from "./service";
import { IntegrationError, type SmsPort } from "./sms/port";
import { readTextTicket, type TextTicket } from "./ticket";
import { NIGHT_LINE, quietHours, isAdText } from "./text-rules";

/*
 * 문자 · 알림톡 보내기(승인 카드의 [보내기] 뒤) — 화면은 보내기 표(lib/integrations/ticket.ts)만 보낸다.
 *   순서  표(서명 · 주인 · 기한) → 같은 표는 한 번(firstTime) → 밤 · 광고 다시 보기 → 하루 건수(받는 사람 수만큼) → 연결 열쇠 열기
 *         → '보냄' 기록(pending — 적지 못하면 보내지 않는다) → 업체 → 결과 기록(ok / error)
 *   기록  시각 · 업체 · 행동 · 결과만. 번호 · 글 · 열쇠는 기록 · 답 · 로그 어디에도 없다
 * 규칙 시험: scripts/integrations-send.test.ts
 */
export type TextDeps = {
  key: string;
  now(): number;
  store: ConnectStore;
  ring: KeyRing;
  sms(id: string): SmsPort | null;
  /** 이 일이 처음인가(공유 카운터 한 칸) */
  firstTime(bucket: string, id: string): Promise<boolean>;
  /** 하루 건수를 하나 센다 — 상한 안이면 true */
  countDaily(owner: string): Promise<boolean>;
};
export type TextFailure = "bad_ticket" | "already" | "night" | "daily_limit" | "not_connected" | "log_failed" | "bad_key" | "vendor_down" | "vendor_refused";
export const TEXT_FAILURE_LINES: Record<TextFailure, string> = {
  bad_ticket: "이 문자 요청은 끝났어요. 다시 부탁해 주세요.",
  already: "이 문자는 이미 보냈어요.",
  night: NIGHT_LINE,
  daily_limit: "오늘 보낼 수 있는 문자를 다 썼어요. 내일 다시 채워져요.",
  not_connected: "문자 업체 연결이 없어요. 나 › 앱 · 서비스 연결에서 연결해 주세요.",
  log_failed: "기록을 남기지 못해 보내지 않았어요. 잠시 뒤 다시 눌러 주세요.",
  bad_key: "업체 열쇠가 맞지 않아 보내지 못했어요. 연결을 다시 해 주세요.",
  vendor_down: "업체가 지금 답하지 않아 보내지 못했어요. 잠시 뒤 다시 눌러 주세요.",
  vendor_refused: "업체가 보내기를 받지 않았어요. 발신번호 · 잔액을 확인해 주세요.",
};
export type TextResult = { ok: true; accepted: number; failed: number; line: string } | { ok: false; error: TextFailure };

export async function sendText(owner: string, token: unknown, deps: TextDeps): Promise<TextResult> {
  const ticket: TextTicket | null = await readTextTicket(token, deps.key, deps.now());
  if (!ticket || ticket.owner !== owner || !ticket.to.length) return { ok: false, error: "bad_ticket" };
  if (quietHours(new Date(deps.now()))) return { ok: false, error: "night" };
  if (ticket.type !== "ATA" && isAdText(ticket.text)) return { ok: false, error: "bad_ticket" };
  const port = deps.sms(ticket.provider);
  if (!port) return { ok: false, error: "not_connected" };
  const opened = await openIntegrationKeys(deps.store, deps.ring, owner, ticket.provider).catch(() => null);
  if (!opened) return { ok: false, error: "not_connected" };
  if (!(await deps.firstTime("integ-text-send", `${owner}:${ticket.id}`))) return { ok: false, error: "already" };
  for (let i = 0; i < ticket.to.length; i++) if (!(await deps.countDaily(owner))) return { ok: false, error: "daily_limit" };
  // 보내기 전에 기록 — 적지 못하면 보내지 않는다(번호 · 글은 싣지 않는다)
  try { await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: ticket.type === "ATA" ? "alimtalk" : "text", result: "pending" }); }
  catch { return { ok: false, error: "log_failed" }; }
  try {
    const out = await port.send(opened.keys, ticket.type === "ATA" && ticket.template
      ? { kind: "ATA", from: ticket.from, to: ticket.to, channelId: ticket.template.channelId, templateId: ticket.template.id, variables: ticket.template.values }
      : { kind: ticket.type === "LMS" ? "LMS" : "SMS", from: ticket.from, to: ticket.to, text: ticket.text });
    await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: ticket.type === "ATA" ? "alimtalk" : "text", result: out.accepted > 0 ? "ok" : "error" }).catch(() => undefined);
    const what = ticket.type === "ATA" ? "알림톡" : "문자";
    const line = out.failed ? `${what} ${out.accepted}건을 보냈어요. ${out.failed}건은 업체가 받지 않았어요.` : `${what} ${out.accepted}건을 보냈어요.`;
    return { ok: true, accepted: out.accepted, failed: out.failed, line };
  } catch (error) {
    await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: ticket.type === "ATA" ? "alimtalk" : "text", result: "error" }).catch(() => undefined);
    return { ok: false, error: error instanceof IntegrationError ? error.code : "vendor_down" };
  }
}
