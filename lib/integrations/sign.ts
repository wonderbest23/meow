import type { KeyRing } from "../agent/vault-sealed/crypto";
import type { ConnectStore } from "../connect/store";
import type { SignPort, SignState } from "./esign/port";
import { openIntegrationKeys } from "./service";
import { IntegrationError } from "./sms/port";
import { readSignTicket, signSignTicket, type SignTicket } from "./ticket";

/*
 * 서명 요청(승인 카드의 [서명 요청 보내기] 뒤) · 상태 다시 읽기 · 끝나면 서명본을 모음함에.
 *   보내기  표(서명 · 주인 · 기한 · 승인 전) → 같은 표는 한 번 → 하루 상한 → 열쇠 → 문서는 **서버가 모음함에서** 읽는다(화면이 보낸 파일 바이트를 믿지 않는다 — readPdf)
 *           → '보냄' 기록(적지 못하면 보내지 않는다) → 업체 → '보낸 뒤' 표(업체 문서 번호)
 *   읽기    보낸 뒤 표로 상태(기다림 · 끝남 · 거절 · 처리 중). 끝났으면 서명본을 한 번만 모음함에 넣는다(공유 카운터)
 *   기록    시각 · 업체 · 행동 · 결과만(서명자 이름 · 연락처 · 문서 내용 없음)
 * 규칙 시험: scripts/integrations-send.test.ts
 */
export type SignDeps = {
  key: string;
  now(): number;
  store: ConnectStore;
  ring: KeyRing;
  sign(id: string): SignPort | null;
  firstTime(bucket: string, id: string): Promise<boolean>;
  countDaily(owner: string): Promise<boolean>;
  /** 모음함의 문서를 PDF 로 — 그 계정의 항목만. 없으면 null */
  readPdf(owner: string, artifactId: string, version: number): Promise<{ bytes: Uint8Array; pages: number } | null>;
  /** 서명본을 모음함에 — 새 항목 번호 */
  saveSigned(owner: string, title: string, bytes: Uint8Array): Promise<string | null>;
};
export type SignFailure = "bad_ticket" | "already" | "daily_limit" | "not_connected" | "no_document" | "log_failed" | "bad_key" | "vendor_down" | "vendor_refused";
export const SIGN_FAILURE_LINES: Record<SignFailure, string> = {
  bad_ticket: "이 서명 요청은 끝났어요. 다시 부탁해 주세요.",
  already: "이 서명 요청은 이미 보냈어요.",
  daily_limit: "오늘 보낼 수 있는 서명 요청을 다 썼어요. 내일 다시 채워져요.",
  not_connected: "전자서명 업체 연결이 없어요. 나 › 앱 · 서비스 연결에서 연결해 주세요.",
  no_document: "모음함에서 문서를 찾지 못했어요.",
  log_failed: "기록을 남기지 못해 보내지 않았어요. 잠시 뒤 다시 눌러 주세요.",
  bad_key: "업체 열쇠가 맞지 않아 보내지 못했어요. 연결을 다시 해 주세요.",
  vendor_down: "업체가 지금 답하지 않아요. 잠시 뒤 다시 해 주세요.",
  vendor_refused: "업체가 서명 요청을 받지 않았어요. 모두싸인 요금제 · API 승인을 확인해 주세요.",
};
export const SIGN_STATE_LINES: Record<SignState, string> = { waiting: "서명을 기다리고 있어요.", done: "서명이 끝났어요.", declined: "서명이 거절되거나 취소됐어요.", processing: "모두싸인이 문서를 처리하고 있어요." };
export type SignSend = { ok: true; live: string } | { ok: false; error: SignFailure };
export type SignCheck = { ok: true; state: SignState; artifactId?: string; line: string } | { ok: false; error: SignFailure };
const DAY_MS = 24 * 60 * 60 * 1000;

export async function requestSignature(owner: string, token: unknown, deps: SignDeps): Promise<SignSend> {
  const ticket: SignTicket | null = await readSignTicket(token, deps.key, deps.now());
  if (!ticket || ticket.stage !== "ask" || ticket.owner !== owner) return { ok: false, error: "bad_ticket" };
  const port = deps.sign(ticket.provider);
  const opened = port ? await openIntegrationKeys(deps.store, deps.ring, owner, ticket.provider).catch(() => null) : null;
  if (!port || !opened) return { ok: false, error: "not_connected" };
  const pdf = await deps.readPdf(owner, ticket.artifactId, ticket.version).catch(() => null);
  if (!pdf) return { ok: false, error: "no_document" };
  if (!(await deps.firstTime("integ-sign-send", `${owner}:${ticket.id}`))) return { ok: false, error: "already" };
  if (!(await deps.countDaily(owner))) return { ok: false, error: "daily_limit" };
  try { await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: "signature", result: "pending" }); }
  catch { return { ok: false, error: "log_failed" }; }
  try {
    const { documentId } = await port.create(opened.keys, { title: ticket.title, pdf: pdf.bytes, pages: pdf.pages, signer: ticket.signer, days: ticket.days });
    await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: "signature", result: "ok" }).catch(() => undefined);
    const now = deps.now();
    return { ok: true, live: await signSignTicket({ ...ticket, stage: "live", documentId, exp: now + (ticket.days + 30) * DAY_MS }, deps.key) };
  } catch (error) {
    await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "send", tool: "signature", result: "error" }).catch(() => undefined);
    return { ok: false, error: error instanceof IntegrationError ? error.code : "vendor_down" };
  }
}

export async function checkSignature(owner: string, token: unknown, deps: SignDeps): Promise<SignCheck> {
  const ticket = await readSignTicket(token, deps.key, deps.now());
  if (!ticket || ticket.stage !== "live" || ticket.owner !== owner || !ticket.documentId) return { ok: false, error: "bad_ticket" };
  const port = deps.sign(ticket.provider);
  const opened = port ? await openIntegrationKeys(deps.store, deps.ring, owner, ticket.provider).catch(() => null) : null;
  if (!port || !opened) return { ok: false, error: "not_connected" };
  try {
    const { state } = await port.status(opened.keys, ticket.documentId);
    if (state !== "done") return { ok: true, state, line: SIGN_STATE_LINES[state] };
    // 서명본은 한 번만 모음함에 — 두 번째부터는 상태만
    if (!(await deps.firstTime("integ-sign-save", `${owner}:${ticket.id}`))) return { ok: true, state, line: SIGN_STATE_LINES.done };
    const bytes = await port.download(opened.keys, ticket.documentId);
    const artifactId = await deps.saveSigned(owner, `${ticket.title} (서명본)`, bytes).catch(() => null);
    await deps.store.log({ ownerHash: owner, connectionId: opened.record.id, provider: ticket.provider, action: "save", tool: "signature", result: artifactId ? "ok" : "error" }).catch(() => undefined);
    return { ok: true, state, ...(artifactId ? { artifactId } : {}), line: artifactId ? "서명이 끝났어요. 서명본을 모음함에 넣었어요." : "서명이 끝났어요. 서명본은 모두싸인에서 받아 주세요." };
  } catch (error) {
    return { ok: false, error: error instanceof IntegrationError ? error.code : "vendor_down" };
  }
}
