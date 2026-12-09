import { APPLY_CONSENT_VERSION, type ApplyKind } from "./fields";
import { canMove, checkApply, isApplyId, isApplyState, isCardId, koreaDayStart, MEMO_MAX, mineOf, type ApplyFieldError, type ApplyMine, type ApplyRequest } from "./domain";
import type { ApplyFailure } from "./copy";
import type { ApplyStore } from "./store";

/*
 * 신청 받기 · 보기 · 운영자 처리 — 저장소 · 알림 · 시계를 받아 쓴다(시험은 메모리 저장소와 가짜 알림).
 *   손님 길     submit(신청) · mine(카드 하나의 상태). 상태를 바꾸는 함수가 없다
 *   운영자 길   adminList · adminMove(조건부) · adminMemo — 관리자 세션을 확인한 라우트(app/api/admin/apply)만 부른다
 *   알림        새로 저장된 신청 한 건에 한 번 — notify(종류, 번호)만 받는다(이름 · 전화 · 이메일을 넘기지 않는다). 알림 실패는 신청 결과를 바꾸지 않는다
 *   기록        console 에는 종류 · 번호 · 실패 까닭만
 * 다음 차례(이번에 만들지 않음): adminAttachContract — 운영자가 계약서 PDF 를 붙이면 lib/sign-link 의 서명 링크를 만들어 손님 신청 카드에 띄우는 길. 결제도 그 뒤.
 * 규칙 시험: scripts/apply-request.test.ts
 */
export type ApplyDeps = {
  store: ApplyStore;
  now: () => Date;
  newId: () => string;
  /** 하루 신청 수 한도(계정당) */
  daily: number;
  notify(kind: ApplyKind, id: string): Promise<void>;
};

export type SubmitResult =
  | { ok: true; request: ApplyMine; duplicate: boolean }
  | { ok: false; error: ApplyFailure; fields?: Record<string, ApplyFieldError>; missing?: string[] };

export async function submitApply(deps: ApplyDeps, owner: string, body: unknown): Promise<SubmitResult> {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isCardId(input.card)) return { ok: false, error: "bad_request" };
  // 같은 카드로 이미 냈으면 그 한 건을 돌려준다(두 번 눌러도 한 건 · 한도도 다시 세지 않는다 · 알림도 다시 없다)
  const before = await deps.store.byCard(owner, input.card);
  if (before) return { ok: true, request: mineOf(before), duplicate: true };
  const now = deps.now();
  const checked = checkApply(input.kind, input.values, input.consents, now);
  if (!checked.ok) {
    if (checked.code === "fields") return { ok: false, error: "fields", fields: checked.fields };
    if (checked.code === "consent") return { ok: false, error: "consent", missing: checked.missing };
    return { ok: false, error: "bad_request" };
  }
  if ((await deps.store.countSince(owner, koreaDayStart(now))) >= deps.daily) return { ok: false, error: "daily_limit" };
  const at = now.toISOString();
  const row: ApplyRequest = { id: deps.newId(), owner, cardId: input.card, kind: input.kind as ApplyKind, values: checked.values, consentVersion: APPLY_CONSENT_VERSION, consentedAt: at, state: "new", memo: "", createdAt: at, updatedAt: at };
  if (!(await deps.store.create(row))) {
    const raced = await deps.store.byCard(owner, input.card);
    return raced ? { ok: true, request: mineOf(raced), duplicate: true } : { ok: false, error: "save_failed" };
  }
  console.log("[apply]", JSON.stringify({ event: "received", kind: row.kind, id: row.id }));
  await deps.notify(row.kind, row.id).catch(() => console.warn("[apply]", JSON.stringify({ event: "notify_failed", kind: row.kind, id: row.id })));
  return { ok: true, request: mineOf(row), duplicate: false };
}

/** 카드 하나의 신청 상태 — 없으면 null(아직 안 냄) */
export async function mineApply(deps: Pick<ApplyDeps, "store">, owner: string, cardId: unknown): Promise<ApplyMine | null | "bad"> {
  if (!isCardId(cardId)) return "bad";
  const row = await deps.store.byCard(owner, cardId);
  return row ? mineOf(row) : null;
}

export const ADMIN_LIST_LIMIT = 200;
export const adminListApply = (deps: Pick<ApplyDeps, "store">) => deps.store.list(ADMIN_LIST_LIMIT);

export type AdminResult = { ok: true; request: ApplyRequest } | { ok: false; error: ApplyFailure };
/** 상태 옮기기 — 화면이 본 상태(expected)일 때만, 표의 다음 상태로만 */
export async function adminMoveApply(deps: Pick<ApplyDeps, "store" | "now">, body: unknown): Promise<AdminResult> {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isApplyId(input.id) || !isApplyState(input.expected) || !isApplyState(input.state)) return { ok: false, error: "bad_request" };
  if (!canMove(input.expected, input.state)) return { ok: false, error: "bad_move" };
  const row = await deps.store.byId(input.id);
  if (!row) return { ok: false, error: "not_found" };
  if (!(await deps.store.move(input.id, input.expected, input.state, deps.now().toISOString()))) return { ok: false, error: "conflict" };
  console.log("[apply]", JSON.stringify({ event: "moved", id: input.id, from: input.expected, to: input.state }));
  return { ok: true, request: (await deps.store.byId(input.id)) ?? row };
}

export async function adminMemoApply(deps: Pick<ApplyDeps, "store" | "now">, body: unknown): Promise<AdminResult> {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isApplyId(input.id) || typeof input.memo !== "string" || input.memo.length > MEMO_MAX) return { ok: false, error: "bad_request" };
  if (!(await deps.store.setMemo(input.id, input.memo.trim(), deps.now().toISOString()))) return { ok: false, error: "not_found" };
  const row = await deps.store.byId(input.id);
  return row ? { ok: true, request: row } : { ok: false, error: "not_found" };
}
