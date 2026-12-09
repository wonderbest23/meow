import { readSignTicket, signSignTicket } from "../integrations/ticket";
import { SIGN_LIMITS, SIGN_LINK_PREFIX } from "./config";
import { certificateOf, DEFAULT_SENDER, SIGN_STATE_RESULT, signedTitle, type SignLinkFailure, type SignPublicFailure } from "./copy";
import {
  cleanAgent, cleanIp, cleanName, cleanReason, cleanStrokes, isSignToken, koreaDate, publicLook, sameName, sha256Hex, tokenHash,
  type PublicLook, type SignMark, type SignRequest, type SignState, type Stroke,
} from "./domain";
import { appendCertificate, readPdfTail } from "./pdf";
import type { SignStore } from "./store";

/*
 * 자체 서명 링크의 흐름 한 곳 — AI 를 부르지 않는다(lib/consent/ai-routes.ts '막지 않는 길'). 업체 · 열쇠 없음.
 *   요청한 손님(로그인 · 대화 카드)
 *     createLink   승인 전 표(provider "own") → 같은 카드는 한 번 → 문서를 서버가 모음함에서 그려 지문(SHA-256) → 하루 상한 → 토큰(해시만 저장) → 링크 · 보낸 뒤 표
 *     linkStatus   보낸 뒤 표로 상태 다시 읽기. 서명이 끝났는데 모음함에 아직 없으면 그때 넣는다(한 번)
 *     cancelLink   기다림일 때만 취소 → 그 링크는 틀린 링크와 같은 404
 *     ownerPdf     서명본 PDF(모음함과 같은 바이트 — 저장한 지문으로 다시 확인)
 *   받은 사람(로그인 없음 · 토큰만)
 *     viewLink     처음 열면 열람 시각을 남긴다. 틀린 · 지난 · 취소된 토큰은 모두 gone(같은 404)
 *     publicDocument · signLink · declineLink · publicSignedPdf
 *   서명      이름이 요청과 같고 · 동의 표시 · 그림 검사 → 문서를 다시 그려 지문이 같아야(바뀌었으면 거절) → 기다림→서명함 조건부 갱신(한 번만) → 서명본을 요청한 계정 모음함에
 * 규칙 시험: scripts/sign-link.test.ts
 */
const DAY_MS = 24 * 60 * 60 * 1000;
export type SignLinkDeps = {
  now(): number;
  store: SignStore;
  /** 보내기 표 서명 열쇠(lib/integrations/config.ts ticketSigningKey) */
  key: string;
  newToken(): string;
  newId(): string;
  /** 하루 상한 — 넘으면 false */
  countDaily(owner: string): Promise<boolean>;
  /** 한 번만 — 처음이면 true(서명본을 모음함에 두 번 넣지 않게) */
  once(bucket: string, id: string): Promise<boolean>;
  /** 모음함 문서를 그날 날짜로 PDF 로 그린다 — 그 계정의 문서 항목만. 없으면 null */
  readPdf(owner: string, artifactId: string, version: number, docDate: string): Promise<Uint8Array | null>;
  font(): Promise<Uint8Array>;
  /** 서명본을 요청한 계정 모음함에 — 새 항목 번호 */
  saveSigned(owner: string, title: string, bytes: Uint8Array): Promise<string | null>;
};
export type Meta = { ip: string | null; agent: string | null };
type Fail<E> = { ok: false; error: E };
const fail = <E>(error: E): Fail<E> => ({ ok: false, error });
const iso = (ms: number) => new Date(ms).toISOString();

async function markOf(input: unknown, meta: Meta, at: number): Promise<SignMark | null> {
  const raw = (input ?? {}) as { name?: unknown; strokes?: unknown };
  const name = cleanName(raw.name), strokes = cleanStrokes(raw.strokes);
  return name && strokes ? { name, strokes, at: iso(at), ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) } : null;
}

/* ── 요청한 손님 ── */
export type CreateResult = { ok: true; live: string; link: string } | Fail<SignLinkFailure>;
export async function createLink(owner: string, token: unknown, ownerMarkInput: unknown, meta: Meta, deps: SignLinkDeps): Promise<CreateResult> {
  const now = deps.now();
  const ticket = await readSignTicket(token, deps.key, now);
  if (!ticket || ticket.stage !== "ask" || ticket.owner !== owner || ticket.provider !== "own") return fail("bad_ticket");
  if (await deps.store.byTicket(owner, ticket.id)) return fail("already");
  const ownerMark = ownerMarkInput == null ? null : await markOf(ownerMarkInput, meta, now);
  if (ownerMarkInput != null && !ownerMark) return fail("bad_mark");
  const docDate = koreaDate(now);
  const pdf = await deps.readPdf(owner, ticket.artifactId, ticket.version, docDate).catch(() => null);
  if (!pdf) return fail("no_document");
  if (pdf.length > SIGN_LIMITS.pdfBytes) return fail("too_big");
  const tail = readPdfTail(pdf);
  if (!tail) return fail("pdf_failed");
  if (!(await deps.countDaily(owner))) return fail("daily_limit");
  const raw = deps.newToken();
  const days = Math.min(SIGN_LIMITS.maxDays, Math.max(SIGN_LIMITS.minDays, Math.round(ticket.days) || 7));
  const row: SignRequest = {
    id: deps.newId(), tokenHash: await tokenHash(raw), owner, ticketId: ticket.id, artifactId: ticket.artifactId, version: ticket.version, title: ticket.title,
    docDate, docHash: await sha256Hex(pdf), docBytes: pdf.length, pages: tail.count, signerName: ticket.signer.name,
    senderName: ownerMark?.name ?? (cleanName(ticket.sender) ?? ""), ownerMark, state: "waiting", createdAt: iso(now), expiresAt: iso(now + days * DAY_MS),
    openedAt: null, signerMark: null, declinedAt: null, declineReason: null, canceledAt: null, signedHash: null, signedBytes: null, signedArtifactId: null,
  };
  try {
    if (!(await deps.store.create(row))) return fail("already");
    await deps.store.addEvent({ requestId: row.id, kind: "created", at: row.createdAt, ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) });
    if (ownerMark) await deps.store.addEvent({ requestId: row.id, kind: "owner_signed", at: ownerMark.at, ip: ownerMark.ip, agent: ownerMark.agent });
  } catch { return fail("save_failed"); }
  const live = await signSignTicket({ ...ticket, stage: "live", documentId: row.id, exp: now + (days + 30) * DAY_MS }, deps.key);
  return { ok: true, live, link: `${SIGN_LINK_PREFIX}${raw}` };
}

async function ownRow(owner: string, token: unknown, deps: SignLinkDeps): Promise<SignRequest | null> {
  const ticket = await readSignTicket(token, deps.key, deps.now());
  if (!ticket || ticket.stage !== "live" || ticket.owner !== owner || ticket.provider !== "own" || !ticket.documentId) return null;
  return deps.store.byId(owner, ticket.documentId).catch(() => null);
}

/** 원본을 다시 그려 지문이 같을 때만 */
async function original(row: SignRequest, deps: SignLinkDeps): Promise<Uint8Array | null> {
  const pdf = await deps.readPdf(row.owner, row.artifactId, row.version, row.docDate).catch(() => null);
  return pdf && pdf.length === row.docBytes && (await sha256Hex(pdf)) === row.docHash ? pdf : null;
}
async function buildSigned(row: SignRequest, deps: SignLinkDeps): Promise<Uint8Array | null> {
  const pdf = await original(row, deps);
  if (!pdf || row.state !== "signed") return null;
  try { return appendCertificate(pdf, await deps.font(), certificateOf(row, await deps.store.events(row.id))); } catch { return null; }
}
/** 서명본을 모음함에 — 한 번만. 넣었으면 항목 번호 */
async function finalize(row: SignRequest, deps: SignLinkDeps): Promise<string | null> {
  if (row.signedArtifactId) return row.signedArtifactId;
  if (!(await deps.once("sign-link-save", row.id))) return null;
  const bytes = await buildSigned(row, deps);
  if (!bytes) return null;
  const artifactId = await deps.saveSigned(row.owner, signedTitle(row.title), bytes).catch(() => null);
  await deps.store.move(row.id, "signed", { signedHash: await sha256Hex(bytes), signedBytes: bytes.length, signedArtifactId: artifactId }).catch(() => false);
  if (artifactId) await deps.store.addEvent({ requestId: row.id, kind: "saved", at: iso(deps.now()), ip: "", agent: "" }).catch(() => undefined);
  return artifactId;
}

export type LinkStatus = { ok: true; state: SignState; opened: boolean; ended: boolean; line: string; artifactId?: string } | Fail<SignLinkFailure>;
export async function linkStatus(owner: string, token: unknown, deps: SignLinkDeps): Promise<LinkStatus> {
  const row = await ownRow(owner, token, deps);
  if (!row) return fail("not_found");
  if (row.state === "signed") {
    const artifactId = row.signedArtifactId ?? await finalize(row, deps);
    return { ok: true, state: "signed", opened: true, ended: true, line: artifactId ? SIGN_STATE_RESULT.signed : SIGN_STATE_RESULT.signedNoSave, ...(artifactId ? { artifactId } : {}) };
  }
  if (row.state === "declined") return { ok: true, state: row.state, opened: true, ended: true, line: SIGN_STATE_RESULT.declined };
  if (row.state === "canceled") return { ok: true, state: row.state, opened: Boolean(row.openedAt), ended: true, line: SIGN_STATE_RESULT.canceled };
  return { ok: true, state: "waiting", opened: Boolean(row.openedAt), ended: false, line: row.openedAt ? SIGN_STATE_RESULT.opened : SIGN_STATE_RESULT.waiting };
}

export async function cancelLink(owner: string, token: unknown, meta: Meta, deps: SignLinkDeps): Promise<{ ok: true; line: string } | Fail<SignLinkFailure>> {
  const row = await ownRow(owner, token, deps);
  if (!row) return fail("not_found");
  const at = iso(deps.now());
  if (!(await deps.store.move(row.id, "waiting", { state: "canceled", canceledAt: at }).catch(() => false))) return fail("not_waiting");
  await deps.store.addEvent({ requestId: row.id, kind: "canceled", at, ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) }).catch(() => undefined);
  return { ok: true, line: SIGN_STATE_RESULT.canceled };
}

/** 새 링크 받기 — 기다림일 때만 새 난수 토큰으로 바꾼다(옛 링크는 그 순간부터 틀린 링크와 같은 404). 원래 토큰은 어디에도 남기지 않으므로 다시 보여 줄 수 없다 */
export async function relink(owner: string, token: unknown, meta: Meta, deps: SignLinkDeps): Promise<{ ok: true; link: string } | Fail<SignLinkFailure>> {
  const row = await ownRow(owner, token, deps);
  if (!row) return fail("not_found");
  if (publicLook(row, deps.now()) !== "open") return fail("not_waiting");
  const raw = deps.newToken();
  if (!(await deps.store.move(row.id, "waiting", { tokenHash: await tokenHash(raw) }).catch(() => false))) return fail("not_waiting");
  await deps.store.addEvent({ requestId: row.id, kind: "relinked", at: iso(deps.now()), ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) }).catch(() => undefined);
  return { ok: true, link: `${SIGN_LINK_PREFIX}${raw}` };
}

/** 서명본 PDF — 저장한 지문과 같을 때만(모음함에 넣은 바이트와 같다) */
async function signedBytes(row: SignRequest, deps: SignLinkDeps): Promise<Uint8Array | null> {
  const bytes = await buildSigned(row, deps);
  if (!bytes) return null;
  if (row.signedHash && (await sha256Hex(bytes)) !== row.signedHash) return null;
  return bytes;
}
export async function ownerPdf(owner: string, token: unknown, deps: SignLinkDeps): Promise<{ ok: true; name: string; bytes: Uint8Array } | Fail<SignLinkFailure>> {
  const row = await ownRow(owner, token, deps);
  if (!row || row.state !== "signed") return fail("not_found");
  const bytes = await signedBytes(row, deps);
  return bytes ? { ok: true, name: `${signedTitle(row.title)}.pdf`, bytes } : fail("pdf_failed");
}

/* ── 받은 사람(토큰) ── */
async function byToken(token: unknown, deps: SignLinkDeps): Promise<SignRequest | null> {
  if (!isSignToken(token)) return null;
  return deps.store.byTokenHash(await tokenHash(token)).catch(() => null);
}
/** 받은 사람 화면에 보이는 값 — 연락처 · 지문 · 기록은 싣지 않는다 */
export type PublicView = { look: Exclude<PublicLook, "gone">; title: string; sender: string; signer: string; pages: number; expiresAt: string; signedAt: string | null; ownerSigned: boolean };
const viewOf = (row: SignRequest, look: Exclude<PublicLook, "gone">): PublicView => ({
  look, title: row.title, sender: row.ownerMark?.name || row.senderName || DEFAULT_SENDER, signer: row.signerName, pages: row.pages, expiresAt: row.expiresAt, signedAt: row.signerMark?.at ?? null, ownerSigned: Boolean(row.ownerMark),
});

export async function viewLink(token: unknown, meta: Meta, deps: SignLinkDeps): Promise<PublicView | null> {
  const row = await byToken(token, deps);
  const now = deps.now(), look = publicLook(row, now);
  if (!row || look === "gone") return null;
  if (look === "open" && !row.openedAt) {
    const at = iso(now);
    if (await deps.store.move(row.id, "waiting", { openedAt: at }).catch(() => false)) {
      await deps.store.addEvent({ requestId: row.id, kind: "opened", at, ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) }).catch(() => undefined);
      row.openedAt = at;
    }
  }
  return viewOf(row, look);
}

export async function publicDocument(token: unknown, deps: SignLinkDeps): Promise<{ ok: true; name: string; bytes: Uint8Array } | null> {
  const row = await byToken(token, deps);
  const look = publicLook(row, deps.now());
  if (!row || (look !== "open" && look !== "signed")) return null;
  const pdf = await original(row, deps);
  return pdf ? { ok: true, name: `${row.title}.pdf`, bytes: pdf } : null;
}

export type SignResult = { ok: true; view: PublicView } | Fail<SignPublicFailure>;
export async function signLink(token: unknown, input: unknown, meta: Meta, deps: SignLinkDeps): Promise<SignResult> {
  const row = await byToken(token, deps);
  const now = deps.now(), look = publicLook(row, now);
  if (!row || look === "gone") return fail("gone");
  if (look !== "open") return fail("already");
  const body = (input ?? {}) as { name?: unknown; consent?: unknown; strokes?: unknown };
  if (body.consent !== true) return fail("no_consent");
  if (!sameName(body.name, row.signerName)) return fail("name_mismatch");
  const strokes: Stroke[] | null = cleanStrokes(body.strokes);
  if (!strokes) return fail("bad_strokes");
  // 문서가 요청 때와 같아야 — 다시 그려 지문을 견준다
  if (!(await original(row, deps))) return fail("doc_changed");
  const mark: SignMark = { name: row.signerName, strokes, at: iso(now), ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) };
  const moved = await deps.store.move(row.id, "waiting", { state: "signed", signerMark: mark, openedAt: row.openedAt ?? iso(now) }).catch(() => null);
  if (moved === null) return fail("busy");
  if (!moved) return fail("already");
  await deps.store.addEvent({ requestId: row.id, kind: "signed", at: mark.at, ip: mark.ip, agent: mark.agent }).catch(() => undefined);
  const signed: SignRequest = { ...row, state: "signed", signerMark: mark, openedAt: row.openedAt ?? mark.at };
  await finalize(signed, deps).catch(() => null);
  return { ok: true, view: viewOf(signed, "signed") };
}

export async function declineLink(token: unknown, input: unknown, meta: Meta, deps: SignLinkDeps): Promise<SignResult> {
  const row = await byToken(token, deps);
  const now = deps.now(), look = publicLook(row, now);
  if (!row || look === "gone") return fail("gone");
  if (look !== "open") return fail("already");
  const reason = cleanReason((input as { reason?: unknown } | null)?.reason);
  if (!reason) return fail("bad_reason");
  const at = iso(now);
  if (!(await deps.store.move(row.id, "waiting", { state: "declined", declinedAt: at, declineReason: reason }).catch(() => false))) return fail("already");
  await deps.store.addEvent({ requestId: row.id, kind: "declined", at, ip: cleanIp(meta.ip), agent: cleanAgent(meta.agent) }).catch(() => undefined);
  return { ok: true, view: viewOf({ ...row, state: "declined" }, "declined") };
}

export async function publicSignedPdf(token: unknown, deps: SignLinkDeps): Promise<{ ok: true; name: string; bytes: Uint8Array } | null> {
  const row = await byToken(token, deps);
  if (!row || row.state !== "signed") return null;
  const bytes = await signedBytes(row, deps);
  return bytes ? { ok: true, name: `${signedTitle(row.title)}.pdf`, bytes } : null;
}

/** 화면을 그리기 전에 있는 링크인지만(열람을 남기지 않는다 — 메신저 미리보기 로봇이 주소만 읽어도 '열람'이 되지 않게. 열람은 화면 스크립트의 view 에서) */
export async function peekLink(token: unknown, deps: SignLinkDeps): Promise<PublicLook> {
  return publicLook(await byToken(token, deps), deps.now());
}
