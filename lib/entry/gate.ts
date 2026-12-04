/*
 * 입장 제한 — 참고 앱(저장소 밖 명세 00a 8장 L114): 초대 코드 · 지역 대기 명단 · "지금은 이용자가 많아 입장할 수 없어요"(혼잡 대기열).
 *   지역 대기 명단은 #643(계정 · 보안 — 시장 바꾸기의 대기 명단)이 맡는다. 이 파일은 초대 코드와 혼잡 문.
 *
 *   스위치 ENTRY_GATE_ENABLED=1(기본 꺼짐). 켜도 운영자는 언제나 통과 — 문은 운영자가 아닌 손님에게만 선다(지금은 대화가 운영자에게만 열려 있어 켜도 바뀌는 것이 없다).
 *   판단 순서(entryDecision)
 *     1) 운영자 → 통과
 *     2) 초대가 필요하고(ENTRY_INVITE_REQUIRED=1) 통과 표가 없으면 → invite_required
 *     3) 동시 이용 상한(ENTRY_MAX_ACTIVE, 0 = 없음)을 넘고, 이 손님이 방금(10분 안) 쓰던 사람이 아니면 → crowded(retryAfterS 뒤 다시)
 *     4) 통과 — 쓰던 사람 표시를 새로 한다(touch)
 *   초대 코드는 해시(SHA-256)로만 저장한다 — 코드 글 자체는 표에 없다. 한 코드의 쓸 수 있는 횟수 · 끝나는 날. 한 번 통과하면 그 계정은 계속 통과.
 *   대입: '방금 쓰던 사람' 창 10분(대화 기록의 '보내는 중' 상한 3분보다 넉넉히) · 다시 해 볼 때까지 60초(다시 붙기 간격의 끝 30초 × 2) · 입장 화면 = 첫 화면 실측 모양(가운데 한 줄 + 입력 한 칸 + 단추 하나)
 * 규칙 시험: scripts/entry-gate.test.ts
 */

export const ENTRY_SWITCH = "ENTRY_GATE_ENABLED";
const source = (env?: Record<string, string | undefined>) => env ?? (typeof process !== "undefined" ? process.env : {});
export const entryGateEnabled = (env?: Record<string, string | undefined>): boolean => source(env)[ENTRY_SWITCH] === "1";
export const inviteRequired = (env?: Record<string, string | undefined>): boolean => source(env).ENTRY_INVITE_REQUIRED === "1";
export function maxActive(env?: Record<string, string | undefined>): number { const value = Number(source(env).ENTRY_MAX_ACTIVE); return Number.isInteger(value) && value > 0 ? value : 0; }

export const ACTIVE_WINDOW_MS = 10 * 60_000;
export const CROWDED_RETRY_S = 60;
export const ENTRY_MESSAGES = {
  invite: "지금은 초대 코드가 있어야 들어올 수 있어요. 받은 코드를 넣어 주세요.",
  crowded: "지금은 이용자가 많아 입장할 수 없어요. 잠시 뒤 다시 들어와 주세요.",
  badCode: "맞지 않거나 다 쓴 코드예요. 코드를 다시 확인해 주세요.",
} as const;

export type EntryPass = { userId: string; via: "invite" | "operator"; at: string };
export interface EntryStore {
  pass(userId: string): Promise<EntryPass | null>;
  /** 초대 코드 하나를 쓴다 — 있고 · 끝나지 않았고 · 횟수가 남았을 때만 true(한 번에 하나만 이긴다) */
  useCode(codeHash: string, now: Date): Promise<boolean>;
  grant(pass: EntryPass): Promise<void>;
  touch(userId: string, now: Date): Promise<void>;
  /** since 뒤로 쓴 사람 수 · 이 손님이 그 안에 있는지 */
  active(userId: string, since: Date): Promise<{ count: number; me: boolean }>;
}

export type EntryDecision = { ok: true } | { ok: false; code: "ENTRY_INVITE_REQUIRED" | "ENTRY_CROWDED"; message: string; retryAfterS?: number };

export async function entryDecision(input: { userId: string; operator: boolean; now: Date; env?: Record<string, string | undefined> }, store: EntryStore): Promise<EntryDecision> {
  if (!entryGateEnabled(input.env) || input.operator) return { ok: true };
  if (inviteRequired(input.env) && !(await store.pass(input.userId))) return { ok: false, code: "ENTRY_INVITE_REQUIRED", message: ENTRY_MESSAGES.invite };
  const cap = maxActive(input.env);
  if (cap) {
    const active = await store.active(input.userId, new Date(input.now.getTime() - ACTIVE_WINDOW_MS));
    if (!active.me && active.count >= cap) return { ok: false, code: "ENTRY_CROWDED", message: ENTRY_MESSAGES.crowded, retryAfterS: CROWDED_RETRY_S };
  }
  await store.touch(input.userId, input.now);
  return { ok: true };
}

/** 코드 글 → 해시. 앞뒤 공백 · 대소문자는 같게 본다 */
export async function codeHash(code: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code.trim().toUpperCase())));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export const codeLooksValid = (raw: unknown): raw is string => typeof raw === "string" && /^[A-Za-z0-9-]{4,32}$/.test(raw.trim());

/** 초대 코드 넣기 — 이미 통과한 계정이면 코드를 쓰지 않는다 */
export async function redeemInvite(input: { userId: string; code: unknown; now: Date }, store: EntryStore): Promise<{ ok: true } | { ok: false; message: string }> {
  if (await store.pass(input.userId)) return { ok: true };
  if (!codeLooksValid(input.code)) return { ok: false, message: ENTRY_MESSAGES.badCode };
  if (!(await store.useCode(await codeHash(input.code), input.now))) return { ok: false, message: ENTRY_MESSAGES.badCode };
  await store.grant({ userId: input.userId, via: "invite", at: input.now.toISOString() });
  return { ok: true };
}

export type InviteCode = { hash: string; maxUses: number; used: number; expiresAt: string | null };
export class MemoryEntryStore implements EntryStore {
  passes = new Map<string, EntryPass>();
  codes = new Map<string, InviteCode>();
  seen = new Map<string, number>();
  async pass(userId: string) { return this.passes.get(userId) ?? null; }
  async useCode(hash: string, now: Date) { const code = this.codes.get(hash); if (!code || code.used >= code.maxUses || (code.expiresAt && Date.parse(code.expiresAt) <= now.getTime())) return false; code.used += 1; return true; }
  async grant(pass: EntryPass) { this.passes.set(pass.userId, pass); }
  async touch(userId: string, now: Date) { this.seen.set(userId, now.getTime()); }
  async active(userId: string, since: Date) { const live = [...this.seen.entries()].filter(([, at]) => at > since.getTime()); return { count: live.length, me: live.some(([id]) => id === userId) }; }
}
