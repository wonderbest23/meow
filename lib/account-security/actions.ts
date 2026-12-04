import type { Envelope } from "../agent/vault-sealed/crypto";
import { fail, ok, type ActionResult, type ActionTable, type DocStore, type ScreenSection } from "../system-actions/core";
import { newRecoveryCodes, newSmsCode, newTotpSecret, normalizeRecovery, otpauthUri, sha256Hex, verifyTotp } from "./totp";

/*
 * 계정 보호(내 전화번호 인증 · 전화번호 로그인 · 2단계 인증 · 인증 앱 · 본인 재확인 · 로그인된 기기 · 나라 · 사업 데이터 초기화).
 * 동작 이름 · 값 이름은 참고 앱 그대로(앱 코드 defpackage/dha.java 83~84 · 141~157행, 명세 05 의 7장 I):
 *   profile_phone_request(phone!, challenge_id, current_method, current_code, carrier) · profile_phone_verify(code!, phone!) · profile_phone_not_received
 *   phone_sign_in_request(phone!, region!, carrier) · phone_sign_in_verify(code!) · phone_sign_in_not_received          ← 로그인 전 길(app/api/account-security/phone-sign-in)
 *   second_factor_send_code · second_factor_verify(method!, code!) · second_factor_cancel
 *   authenticator_enroll_begin · authenticator_enroll_confirm(enrollment!, code!) · authenticator_recovery_rotate(code!) · authenticator_disable(code!)
 *   factor_proof_begin(method) · factor_proof_confirm(challenge_id!, method!, code!)
 *   login_session_revoke(login_session_id!) · login_session_revoke_others · account_market_update(market!, consents, marketing) · reset_account_data
 * 화면 자리: 명세 10 의 12-3 '계정 보호' 허브(흰 카드 · 줄 52 — 2단계 인증 · 로그인된 기기 · 앱 잠금). 앱 잠금은 앱 쪽(#602) 몫이라 여기 줄이 없다.
 * 값을 못 본 곳은 대입: 인증번호 6자리 · 5분 · 5번(국내 문자 인증 관례 = 우리 진행 단계 안내 번호 등록과 같은 값), 다시 보내기 30초, 본인 재확인 5분.
 * 민감한 동작(인증 앱 끄기 · 다른 기기 모두 로그아웃 · 사업 데이터 초기화)은 2단계 인증을 켠 계정이면 5분 안의 본인 재확인이 있어야 한다.
 * 문자는 SmsPort(업체 연결부) — 지금은 가짜 구현만(합성 미리보기). 업체 열쇠 이름: ACCOUNT_SMS_PROVIDER · ACCOUNT_SMS_API_KEY · ACCOUNT_SMS_SENDER.
 */
export const ACCOUNT_SECURITY_ACTIONS = [
  "profile_phone_request", "profile_phone_verify", "profile_phone_not_received",
  "second_factor_send_code", "second_factor_verify", "second_factor_cancel",
  "authenticator_enroll_begin", "authenticator_enroll_confirm", "authenticator_recovery_rotate", "authenticator_disable",
  "factor_proof_begin", "factor_proof_confirm", "login_session_revoke", "login_session_revoke_others", "account_market_update", "reset_account_data",
] as const;
export const PHONE_SIGN_IN_ACTIONS = ["phone_sign_in_request", "phone_sign_in_verify", "phone_sign_in_not_received"] as const;
export const SECURITY_LIMITS = { codeMs: 5 * 60_000, tries: 5, resendMs: 30_000, proofMs: 5 * 60_000, enrollMs: 10 * 60_000, notReceivedMax: 3 } as const;
export const CARRIERS = ["SKT", "KT", "LGU", "MVNO"] as const;
/** 나라(시장) — 지금 서비스하는 곳은 한국뿐. 다른 나라를 고르면 저장하고 '열리면 알려 드릴게요'(대기) */
export const MARKETS = ["KR", "US", "JP", "GLOBAL"] as const;
export const OPEN_MARKETS: readonly string[] = ["KR"];

type Purpose = "profile_phone" | "second_factor" | "factor_proof" | "sign_in";
export type Pending = { purpose: Purpose; challengeId: string; codeHash: string; phoneHash: string | null; phone: Envelope | null; carrier: string | null; expiresAt: string; sentAt: string; tries: number; notReceived: number };
export type AccountSecurityDoc = {
  phone: { envelope: Envelope; masked: string; carrier: string | null; verifiedAt: string } | null;
  phoneHash: string | null;
  /** 전화번호 로그인이 계정을 찾을 때 쓴다(번호를 확인한 계정만) */
  userId: string | null;
  pending: Pending | null;
  totp: { state: "off" | "pending" | "on"; enrollment: string | null; secret: Envelope | null; recovery: string[]; usedCounter: number; since: string | null };
  proofUntil: string | null;
  secondFactor: { sessionId: string | null; passedAt: string | null; canceledAt: string | null };
  market: { market: string; consents: string[]; marketing: boolean; waitlisted: boolean; updatedAt: string | null };
  resetAt: string | null;
};
export const freshAccountSecurity = (): AccountSecurityDoc => ({
  phone: null, phoneHash: null, userId: null, pending: null, proofUntil: null, resetAt: null,
  totp: { state: "off", enrollment: null, secret: null, recovery: [], usedCounter: -1, since: null },
  secondFactor: { sessionId: null, passedAt: null, canceledAt: null },
  market: { market: "KR", consents: [], marketing: false, waitlisted: false, updatedAt: null },
});
export function normalizeAccountSecurity(raw: unknown): AccountSecurityDoc {
  const base = freshAccountSecurity();
  if (!raw || typeof raw !== "object") return base;
  const doc = raw as Partial<AccountSecurityDoc>;
  return { ...base, ...doc, totp: { ...base.totp, ...(doc.totp ?? {}) }, secondFactor: { ...base.secondFactor, ...(doc.secondFactor ?? {}) }, market: { ...base.market, ...(doc.market ?? {}) } };
}

export type LoginSession = { id: string; createdAt: string; lastSeenAt: string | null; device: string };
export type SmsPort = { send(phone: string, text: string): Promise<{ ok: boolean }> };
export type SessionsPort = { list(userId: string): Promise<LoginSession[]>; revoke(userId: string, sessionId: string): Promise<number>; revokeOthers(userId: string, keep: string | null): Promise<number> };
export type ResetPort = { reset(input: { userId: string; ownerHash: string }): Promise<{ tables: string[] }> };
export type SealPort = { seal(kind: string, plain: string): Promise<Envelope>; open(kind: string, envelope: Envelope): Promise<string> };
export type AccountSecurityCtx = {
  owner: string; userId: string; account: string; sessionId: string | null; now: Date;
  store: DocStore<AccountSecurityDoc>; sms: SmsPort | null; sessions: SessionsPort; reset: ResetPort; sealer: SealPort; random(): string;
};

/** 국내 휴대폰 번호(010 · 011 · 016~019)만 — +82 · 공백 · 하이픈은 지운다 */
export function normalizeMobile(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+82/, "0");
  return /^01[016789]\d{7,8}$/.test(digits) ? digits : null;
}
export const maskMobile = (phone: string) => `${phone.slice(0, 3)}-••••-${phone.slice(-4)}`;
export const phoneHashOf = (phone: string) => sha256Hex(`oneul-phone:${phone}`);
const codeHashOf = (challengeId: string, code: string) => sha256Hex(`${challengeId}:${code}`);
const later = (now: Date, ms: number) => new Date(now.getTime() + ms).toISOString();
const past = (iso: string | null, now: Date) => !iso || Date.parse(iso) <= now.getTime();

/** 인증번호를 만들어 보낸다(문자 업체가 없으면 멈춘다 — 보낸 척하지 않는다) */
async function sendCode(ctx: AccountSecurityCtx, doc: AccountSecurityDoc, purpose: Purpose, phone: string, carrier: string | null): Promise<ActionResult> {
  if (doc.pending && doc.pending.purpose === purpose && !past(later(new Date(doc.pending.sentAt), SECURITY_LIMITS.resendMs), ctx.now)) return fail("TOO_SOON", "방금 보냈어요. 30초 뒤에 다시 받을 수 있어요.");
  if (!ctx.sms) return fail("SMS_NOT_CONNECTED", "문자 보내는 업체를 연결하기 전이에요. 인증 앱으로 해 주세요.");
  const challengeId = ctx.random();
  const code = newSmsCode();
  const sent = await ctx.sms.send(phone, `[오늘창업] 인증번호 ${code} — 5분 안에 넣어 주세요. 다른 사람에게 알려 주지 마세요.`);
  if (!sent.ok) return fail("SMS_FAILED", "문자를 보내지 못했어요. 잠시 후 다시 해 주세요.");
  doc.pending = { purpose, challengeId, codeHash: await codeHashOf(challengeId, code), phoneHash: await phoneHashOf(phone), phone: await ctx.sealer.seal("pending-phone", phone), carrier, expiresAt: later(ctx.now, SECURITY_LIMITS.codeMs), sentAt: ctx.now.toISOString(), tries: 0, notReceived: doc.pending?.purpose === purpose ? doc.pending.notReceived : 0 };
  return ok(`${maskMobile(phone)}로 인증번호를 보냈어요.`, { challenge_id: challengeId });
}
/** 인증번호 확인 — 5분 · 5번. 틀리면 남은 횟수, 다 쓰면 다시 받기 */
async function checkCode(doc: AccountSecurityDoc, purpose: Purpose, code: string, now: Date, challengeId?: string): Promise<{ ok: true; pending: Pending } | { ok: false; result: ActionResult }> {
  const pending = doc.pending;
  if (!pending || pending.purpose !== purpose || (challengeId && pending.challengeId !== challengeId)) return { ok: false, result: fail("NO_CHALLENGE", "먼저 인증번호를 받아 주세요.") };
  if (past(pending.expiresAt, now)) { doc.pending = null; return { ok: false, result: fail("CODE_EXPIRED", "인증번호 시간이 지났어요. 다시 받아 주세요.") }; }
  if (!/^\d{6}$/.test(code) || (await codeHashOf(pending.challengeId, code)) !== pending.codeHash) {
    pending.tries += 1;
    if (pending.tries >= SECURITY_LIMITS.tries) { doc.pending = null; return { ok: false, result: fail("CODE_LOCKED", "5번 틀렸어요. 인증번호를 다시 받아 주세요.") }; }
    return { ok: false, result: fail("CODE_WRONG", `인증번호가 맞지 않아요. ${SECURITY_LIMITS.tries - pending.tries}번 더 할 수 있어요.`) };
  }
  doc.pending = null;
  return { ok: true, pending };
}
/** 2단계 인증을 켠 계정이면 5분 안 본인 재확인이 있어야 한다 */
export const proofFresh = (doc: AccountSecurityDoc, now: Date) => doc.totp.state !== "on" || !past(doc.proofUntil, now);
const needProof = () => fail("PROOF_REQUIRED", "본인 확인이 먼저 필요해요. '본인 확인'에서 인증 앱 번호를 넣어 주세요.");
/** 이 로그인(세션)이 2단계 인증을 아직 안 거쳤는가 */
export const secondFactorPending = (doc: AccountSecurityDoc, sessionId: string | null) => doc.totp.state === "on" && Boolean(sessionId) && doc.secondFactor.sessionId !== sessionId;

async function update(ctx: AccountSecurityCtx, run: (doc: AccountSecurityDoc) => Promise<ActionResult>): Promise<ActionResult> {
  const doc = await ctx.store.read(ctx.owner);
  const result = await run(doc);
  await ctx.store.write(ctx.owner, doc);
  return result;
}
/** 인증 앱 번호 또는 복구 코드 하나 — 맞으면 true(복구 코드는 쓰면 없어진다 · TOTP 칸은 다시 못 쓴다) */
async function totpOrRecovery(ctx: AccountSecurityCtx, doc: AccountSecurityDoc, code: string): Promise<boolean> {
  if (doc.totp.state !== "on" || !doc.totp.secret) return false;
  const secret = await ctx.sealer.open("totp", doc.totp.secret);
  const counter = await verifyTotp(secret, code.trim(), ctx.now, doc.totp.usedCounter);
  if (counter !== null) { doc.totp.usedCounter = counter; return true; }
  const hash = await sha256Hex(`recovery:${normalizeRecovery(code)}`);
  const at = doc.totp.recovery.indexOf(hash);
  if (at < 0) return false;
  doc.totp.recovery.splice(at, 1);
  return true;
}
async function recoverySet(): Promise<{ plain: string[]; hashes: string[] }> {
  const plain = newRecoveryCodes();
  return { plain, hashes: await Promise.all(plain.map((code) => sha256Hex(`recovery:${code}`))) };
}

const CODE = { kind: "text", max: 12, required: true } as const;
export const ACCOUNT_SECURITY_TABLE: ActionTable<AccountSecurityCtx> = {
  profile_phone_request: {
    params: { phone: { kind: "text", max: 20, required: true }, challenge_id: { kind: "text", max: 64 }, current_method: { kind: "enum", values: ["sms", "totp"] }, current_code: { kind: "text", max: 12 }, carrier: { kind: "enum", values: CARRIERS } },
    run: (v, ctx) => update(ctx, async (doc) => {
      const phone = normalizeMobile(v.phone as string);
      if (!phone) return fail("BAD_PHONE", "휴대폰 번호(010으로 시작)를 넣어 주세요.");
      // 이미 인증한 번호를 바꿀 때는 지금 수단으로 한 번 더 확인한다(참고 앱 current_method · current_code)
      if (doc.phone && doc.totp.state === "on" && !(v.current_code && await totpOrRecovery(ctx, doc, v.current_code as string)) && !proofFresh(doc, ctx.now)) return needProof();
      return sendCode(ctx, doc, "profile_phone", phone, (v.carrier as string | undefined) ?? null);
    }),
  },
  profile_phone_verify: {
    params: { code: CODE, phone: { kind: "text", max: 20, required: true } },
    run: (v, ctx) => update(ctx, async (doc) => {
      const phone = normalizeMobile(v.phone as string);
      if (!phone) return fail("BAD_PHONE", "휴대폰 번호(010으로 시작)를 넣어 주세요.");
      const checked = await checkCode(doc, "profile_phone", v.code as string, ctx.now);
      if (!checked.ok) return checked.result;
      if (checked.pending.phoneHash !== await phoneHashOf(phone)) return fail("PHONE_CHANGED", "인증번호를 받은 번호와 달라요. 다시 받아 주세요.");
      doc.phone = { envelope: await ctx.sealer.seal("phone", phone), masked: maskMobile(phone), carrier: checked.pending.carrier, verifiedAt: ctx.now.toISOString() };
      doc.phoneHash = checked.pending.phoneHash;
      doc.userId = ctx.userId;
      return ok("전화번호를 확인했어요.");
    }),
  },
  profile_phone_not_received: { params: {}, run: (_v, ctx) => update(ctx, async (doc) => notReceived(doc, "profile_phone")) },

  second_factor_send_code: {
    params: {},
    run: (_v, ctx) => update(ctx, async (doc) => {
      if (doc.totp.state !== "on") return fail("NOT_ENABLED", "2단계 인증이 꺼져 있어요.");
      if (!doc.phone) return fail("NO_PHONE", "확인한 전화번호가 없어요. 인증 앱 번호를 넣어 주세요.");
      return sendCode(ctx, doc, "second_factor", await ctx.sealer.open("phone", doc.phone.envelope), doc.phone.carrier);
    }),
  },
  second_factor_verify: {
    params: { method: { kind: "enum", values: ["sms", "totp", "recovery"], required: true }, code: CODE },
    run: (v, ctx) => update(ctx, async (doc) => {
      if (doc.totp.state !== "on") return fail("NOT_ENABLED", "2단계 인증이 꺼져 있어요.");
      if (v.method === "sms") { const checked = await checkCode(doc, "second_factor", v.code as string, ctx.now); if (!checked.ok) return checked.result; }
      else if (!await totpOrRecovery(ctx, doc, v.code as string)) return fail("CODE_WRONG", "번호가 맞지 않아요.");
      doc.secondFactor = { sessionId: ctx.sessionId, passedAt: ctx.now.toISOString(), canceledAt: null };
      return ok("2단계 인증을 마쳤어요.");
    }),
  },
  second_factor_cancel: {
    params: {},
    run: (_v, ctx) => update(ctx, async (doc) => {
      if (doc.pending?.purpose === "second_factor") doc.pending = null;
      doc.secondFactor = { ...doc.secondFactor, canceledAt: ctx.now.toISOString() };
      // 취소하면 이 로그인을 끝낸다(2단계를 건너뛴 채 남지 않게)
      if (ctx.sessionId) await ctx.sessions.revoke(ctx.userId, ctx.sessionId);
      return ok("2단계 인증을 취소했어요. 다시 로그인해 주세요.", { signed_out: true });
    }),
  },

  authenticator_enroll_begin: {
    params: {},
    run: (_v, ctx) => update(ctx, async (doc) => {
      if (doc.totp.state === "on") return fail("ALREADY_ON", "인증 앱이 이미 켜져 있어요.");
      const secret = newTotpSecret();
      const enrollment = ctx.random();
      doc.totp = { ...doc.totp, state: "pending", enrollment, secret: await ctx.sealer.seal("totp", secret), since: ctx.now.toISOString() };
      // 비밀 글은 이 응답에서 한 번만 보인다(저장은 봉인된 것만)
      return ok("인증 앱에 아래 글을 넣고, 앱에 나온 6자리 번호로 확인해 주세요.", { enrollment, secret, uri: otpauthUri(secret, ctx.account), show: `인증 앱 열쇠: ${secret.replace(/(.{4})/g, "$1 ").trim()}` });
    }),
  },
  authenticator_enroll_confirm: {
    params: { enrollment: { kind: "text", max: 64, required: true }, code: CODE },
    run: (v, ctx) => update(ctx, async (doc) => {
      if (doc.totp.state !== "pending" || doc.totp.enrollment !== v.enrollment || !doc.totp.secret) return fail("NO_ENROLLMENT", "등록을 처음부터 다시 해 주세요.");
      if (past(later(new Date(doc.totp.since ?? 0), SECURITY_LIMITS.enrollMs), ctx.now)) { doc.totp = freshAccountSecurity().totp; return fail("ENROLL_EXPIRED", "10분이 지났어요. 등록을 다시 시작해 주세요."); }
      const counter = await verifyTotp(await ctx.sealer.open("totp", doc.totp.secret), v.code as string, ctx.now);
      if (counter === null) return fail("CODE_WRONG", "번호가 맞지 않아요. 앱에 지금 나온 번호를 넣어 주세요.");
      const codes = await recoverySet();
      doc.totp = { ...doc.totp, state: "on", enrollment: null, recovery: codes.hashes, usedCounter: counter, since: ctx.now.toISOString() };
      doc.secondFactor = { sessionId: ctx.sessionId, passedAt: ctx.now.toISOString(), canceledAt: null };
      return ok("2단계 인증을 켰어요. 복구 코드를 안전한 곳에 적어 두세요 — 다시 보여 드리지 않아요.", { recovery_codes: codes.plain, show: codes.plain.join("\n") });
    }),
  },
  authenticator_recovery_rotate: {
    params: { code: CODE },
    run: (v, ctx) => update(ctx, async (doc) => {
      if (!await totpOrRecovery(ctx, doc, v.code as string)) return fail("CODE_WRONG", "인증 앱 번호가 맞지 않아요.");
      const codes = await recoverySet();
      doc.totp.recovery = codes.hashes;
      return ok("복구 코드를 새로 만들었어요. 예전 코드는 이제 쓸 수 없어요.", { recovery_codes: codes.plain, show: codes.plain.join("\n") });
    }),
  },
  authenticator_disable: {
    params: { code: CODE },
    run: (v, ctx) => update(ctx, async (doc) => {
      if (doc.totp.state !== "on") return fail("NOT_ENABLED", "인증 앱이 꺼져 있어요.");
      if (!await totpOrRecovery(ctx, doc, v.code as string)) return fail("CODE_WRONG", "인증 앱 번호가 맞지 않아요.");
      doc.totp = freshAccountSecurity().totp;
      doc.proofUntil = null;
      return ok("2단계 인증을 껐어요.");
    }),
  },

  factor_proof_begin: {
    params: { method: { kind: "enum", values: ["sms", "totp"] } },
    run: (v, ctx) => update(ctx, async (doc) => {
      if ((v.method ?? "totp") === "sms") {
        if (!doc.phone) return fail("NO_PHONE", "확인한 전화번호가 없어요.");
        return sendCode(ctx, doc, "factor_proof", await ctx.sealer.open("phone", doc.phone.envelope), doc.phone.carrier);
      }
      if (doc.totp.state !== "on") return fail("NOT_ENABLED", "인증 앱이 꺼져 있어요.");
      const challengeId = ctx.random();
      doc.pending = { purpose: "factor_proof", challengeId, codeHash: "", phoneHash: null, phone: null, carrier: null, expiresAt: later(ctx.now, SECURITY_LIMITS.codeMs), sentAt: ctx.now.toISOString(), tries: 0, notReceived: 0 };
      return ok("인증 앱의 6자리 번호를 넣어 주세요.", { challenge_id: challengeId });
    }),
  },
  factor_proof_confirm: {
    params: { challenge_id: { kind: "text", max: 64, required: true }, method: { kind: "enum", values: ["sms", "totp", "recovery"], required: true }, code: CODE },
    run: (v, ctx) => update(ctx, async (doc) => {
      if (v.method === "sms") { const checked = await checkCode(doc, "factor_proof", v.code as string, ctx.now, v.challenge_id as string); if (!checked.ok) return checked.result; }
      else {
        const pending = doc.pending;
        if (!pending || pending.purpose !== "factor_proof" || pending.challengeId !== v.challenge_id || past(pending.expiresAt, ctx.now)) return fail("NO_CHALLENGE", "본인 확인을 다시 시작해 주세요.");
        if (!await totpOrRecovery(ctx, doc, v.code as string)) {
          pending.tries += 1;
          if (pending.tries >= SECURITY_LIMITS.tries) doc.pending = null;
          return fail("CODE_WRONG", "번호가 맞지 않아요.");
        }
        doc.pending = null;
      }
      doc.proofUntil = later(ctx.now, SECURITY_LIMITS.proofMs);
      return ok("본인 확인을 마쳤어요. 5분 동안 민감한 설정을 바꿀 수 있어요.");
    }),
  },

  login_session_revoke: {
    params: { login_session_id: { kind: "text", max: 64, required: true, pattern: /^[0-9a-f-]{8,64}$/i } },
    run: async (v, ctx) => {
      if (v.login_session_id === ctx.sessionId) return fail("CURRENT_SESSION", "지금 쓰는 기기는 로그아웃 단추로 끝내 주세요.");
      const removed = await ctx.sessions.revoke(ctx.userId, v.login_session_id as string);
      return removed ? ok("그 기기에서 로그아웃했어요.") : fail("NOT_FOUND", "이미 로그아웃된 기기예요.");
    },
  },
  login_session_revoke_others: {
    params: {},
    run: async (_v, ctx) => {
      if (!proofFresh(await ctx.store.read(ctx.owner), ctx.now)) return needProof();
      const removed = await ctx.sessions.revokeOthers(ctx.userId, ctx.sessionId);
      return ok(removed ? `다른 기기 ${removed}곳에서 로그아웃했어요.` : "다른 곳에 로그인된 기기가 없어요.");
    },
  },
  account_market_update: {
    params: { market: { kind: "enum", values: MARKETS, required: true }, consents: { kind: "list", max: 10, item: 40 }, marketing: { kind: "bool" } },
    run: (v, ctx) => update(ctx, async (doc) => {
      const market = v.market as string;
      const waitlisted = !OPEN_MARKETS.includes(market);
      doc.market = { market, consents: (v.consents as string[] | undefined) ?? doc.market.consents, marketing: typeof v.marketing === "boolean" ? v.marketing : doc.market.marketing, waitlisted, updatedAt: ctx.now.toISOString() };
      return ok(waitlisted ? "그 나라는 아직 준비 중이에요. 열리면 알려 드릴게요. 그동안은 한국 기준으로 써요." : "나라를 바꿨어요.");
    }),
  },
  reset_account_data: {
    params: { confirm: { kind: "text", max: 20, required: true } },
    run: async (v, ctx) => {
      // R-MEM-5 — 사업 데이터 초기화 ≠ 탈퇴. 기억 · 대화 · 연결(로그인 상태)을 지우고 계정 · 결제 기록은 남긴다(lib/account-security/reset.ts)
      if (v.confirm !== "초기화") return fail("CONFIRM_REQUIRED", "'초기화'라고 써야 지워요.");
      if (!proofFresh(await ctx.store.read(ctx.owner), ctx.now)) return needProof();
      const done = await ctx.reset.reset({ userId: ctx.userId, ownerHash: ctx.owner });
      await update(ctx, async (doc) => { doc.resetAt = ctx.now.toISOString(); return ok(""); });
      return ok("사업 데이터를 지웠어요. 계정과 결제 기록은 그대로예요.", { tables: done.tables });
    },
  },
};
function notReceived(doc: AccountSecurityDoc, purpose: Purpose): ActionResult {
  if (!doc.pending || doc.pending.purpose !== purpose) return fail("NO_CHALLENGE", "먼저 인증번호를 받아 주세요.");
  doc.pending.notReceived += 1;
  // 다시 받기 대기를 풀어 준다 — 단, 세 번까지(그 뒤는 문의로)
  if (doc.pending.notReceived > SECURITY_LIMITS.notReceivedMax) return fail("ASK_SUPPORT", "문자가 계속 안 오면 고객 지원으로 알려 주세요. 스팸함 · 차단 번호도 한번 봐 주세요.");
  doc.pending.sentAt = new Date(0).toISOString();
  return ok("다시 받기를 눌러 주세요. 스팸 문자함도 한번 봐 주세요.");
}

/* ── 로그인 전: 전화번호 로그인(참고 앱 phone_sign_in_*) ── 같은 번호를 확인해 둔 계정에만 문자가 간다. 없는 번호라도 '보냈어요'로 같게 답한다(가입 여부를 흘리지 않음) */
export type PhoneSignInDeps = {
  now: Date; random(): string; sms: SmsPort | null; sealerFor(owner: string): SealPort;
  findByPhone(phoneHash: string): Promise<{ owner: string; userId: string } | null>;
  store: DocStore<AccountSecurityDoc>;
  signInLink(userId: string): Promise<string | null>;
};
export async function phoneSignIn(action: string, values: Record<string, unknown>, challenge: string | null, deps: PhoneSignInDeps): Promise<{ result: ActionResult; challenge?: string | null; redirect?: string }> {
  const same = ok("번호가 맞으면 인증번호가 가요. 받은 번호를 넣어 주세요.");
  if (action === "phone_sign_in_request") {
    const phone = typeof values.phone === "string" ? normalizeMobile(values.phone) : null;
    if (!phone || values.region !== "KR") return { result: fail("BAD_PHONE", "한국 휴대폰 번호(010으로 시작)를 넣어 주세요.") };
    const hash = await phoneHashOf(phone);
    const found = await deps.findByPhone(hash);
    const token = `${deps.random()}.${hash}`;
    if (!found) return { result: same, challenge: token };
    const doc = await deps.store.read(found.owner);
    const sent = await sendCode({ owner: found.owner, userId: found.userId, account: "", sessionId: null, now: deps.now, store: deps.store, sms: deps.sms, sessions: NO_SESSIONS, reset: NO_RESET, sealer: deps.sealerFor(found.owner), random: deps.random }, doc, "sign_in", phone, typeof values.carrier === "string" ? values.carrier : null);
    if (!sent.ok) return { result: sent };
    await deps.store.write(found.owner, doc);
    return { result: same, challenge: `${(sent.data as { challenge_id: string }).challenge_id}.${hash}` };
  }
  const [challengeId, hash] = (challenge ?? "").split(".");
  if (!challengeId || !hash) return { result: fail("NO_CHALLENGE", "먼저 인증번호를 받아 주세요.") };
  const found = await deps.findByPhone(hash);
  if (action === "phone_sign_in_not_received") {
    if (!found) return { result: ok("다시 받기를 눌러 주세요. 스팸 문자함도 한번 봐 주세요.") };
    const doc = await deps.store.read(found.owner);
    const result = notReceived(doc, "sign_in");
    await deps.store.write(found.owner, doc);
    return { result };
  }
  const code = typeof values.code === "string" ? values.code.trim() : "";
  if (!found) return { result: fail("CODE_WRONG", "인증번호가 맞지 않아요.") };
  const doc = await deps.store.read(found.owner);
  const checked = await checkCode(doc, "sign_in", code, deps.now, challengeId);
  await deps.store.write(found.owner, doc);
  if (!checked.ok) return { result: checked.result };
  const link = await deps.signInLink(found.userId);
  if (!link) return { result: fail("SIGN_IN_FAILED", "로그인을 마치지 못했어요. 이메일로 로그인해 주세요.") };
  return { result: ok("확인했어요. 로그인할게요."), challenge: null, redirect: link };
}
const NO_SESSIONS: SessionsPort = { list: async () => [], revoke: async () => 0, revokeOthers: async () => 0 };
const NO_RESET: ResetPort = { reset: async () => ({ tables: [] }) };

/* ── 화면(명세 10 의 12-3 계정 보호 허브 자리) ── */
export function accountSecurityScreen(doc: AccountSecurityDoc, sessions: LoginSession[], currentSession: string | null, now: Date): ScreenSection[] {
  const totpOn = doc.totp.state === "on";
  const sections: ScreenSection[] = [];
  if (secondFactorPending(doc, currentSession)) sections.push({ id: "second-factor", title: "2단계 인증이 필요해요", rows: [{ id: "verify", label: "이 기기에서 로그인을 마쳐 주세요", buttons: [
    { label: "인증 앱 번호 넣기", action: "second_factor_verify", params: { method: "totp" }, fields: [{ name: "code", label: "6자리 번호", type: "tel", required: true, max: 6 }] },
    ...(doc.phone ? [{ label: "문자로 받기", action: "second_factor_send_code" }] : []),
    { label: "복구 코드 넣기", action: "second_factor_verify", params: { method: "recovery" }, fields: [{ name: "code", label: "복구 코드", required: true, max: 12 }] },
    { label: "취소하고 로그아웃", action: "second_factor_cancel", danger: true },
  ] }] });
  sections.push({ id: "two-step", title: "2단계 인증", rows: [
    { id: "phone", label: "내 전화번호", value: doc.phone ? `${doc.phone.masked} · 확인함` : "확인 전", buttons: [
      { label: doc.phone ? "번호 바꾸기" : "인증번호 받기", action: "profile_phone_request", fields: [{ name: "phone", label: "휴대폰 번호", type: "tel", required: true, max: 20 }, ...(doc.phone && totpOn ? [{ name: "current_code", label: "지금 인증 앱 번호", type: "tel" as const, max: 6 }] : [])] },
      ...(doc.pending?.purpose === "profile_phone" ? [
        { label: "인증번호 넣기", action: "profile_phone_verify", fields: [{ name: "phone", label: "휴대폰 번호", type: "tel" as const, required: true, max: 20 }, { name: "code", label: "인증번호 6자리", type: "tel" as const, required: true, max: 6 }] },
        { label: "문자가 안 와요", action: "profile_phone_not_received" },
      ] : []),
    ] },
    { id: "authenticator", label: "인증 앱", value: totpOn ? `켜짐 · 복구 코드 ${doc.totp.recovery.length}개 남음` : doc.totp.state === "pending" ? "등록 중" : "꺼짐", buttons: totpOn ? [
      { label: "복구 코드 새로 받기", action: "authenticator_recovery_rotate", fields: [{ name: "code", label: "인증 앱 번호", type: "tel", required: true, max: 6 }] },
      { label: "끄기", action: "authenticator_disable", danger: true, fields: [{ name: "code", label: "인증 앱 번호", type: "tel", required: true, max: 6 }] },
    ] : doc.totp.state === "pending" && doc.totp.enrollment ? [
      { label: "번호로 확인", action: "authenticator_enroll_confirm", params: { enrollment: doc.totp.enrollment }, fields: [{ name: "code", label: "앱에 나온 6자리", type: "tel", required: true, max: 6 }] },
      { label: "처음부터", action: "authenticator_enroll_begin" },
    ] : [{ label: "켜기", action: "authenticator_enroll_begin" }] },
    ...(totpOn ? [{ id: "proof", label: "본인 확인", value: past(doc.proofUntil, now) ? "민감한 설정 전에 한 번" : "확인됨 · 5분", buttons: doc.pending?.purpose === "factor_proof"
      ? [{ label: "번호 넣기", action: "factor_proof_confirm", params: { challenge_id: doc.pending.challengeId, method: doc.pending.phone ? "sms" : "totp" }, fields: [{ name: "code", label: "6자리 번호", type: "tel" as const, required: true, max: 6 }] }]
      : [{ label: "인증 앱으로 확인", action: "factor_proof_begin", params: { method: "totp" } }, ...(doc.phone ? [{ label: "문자로 확인", action: "factor_proof_begin", params: { method: "sms" } }] : [])] }] : []),
  ] });
  sections.push({ id: "devices", title: "로그인된 기기", empty: "로그인된 기기를 읽지 못했어요.", rows: sessions.map((session) => ({
    id: session.id, label: session.device || "알 수 없는 기기", value: `${session.id === currentSession ? "지금 이 기기 · " : ""}마지막 ${(session.lastSeenAt ?? session.createdAt).slice(0, 10)}`,
    buttons: session.id === currentSession ? [] : [{ label: "로그아웃", action: "login_session_revoke", params: { login_session_id: session.id }, danger: true }],
  })), buttons: sessions.length > 1 ? [{ label: "다른 기기 모두 로그아웃", action: "login_session_revoke_others", danger: true, confirm: "이 기기만 남기고 모두 로그아웃할까요?" }] : [] });
  sections.push({ id: "market", title: "나라", rows: [{ id: "market", label: "쓰는 나라", value: `${doc.market.market}${doc.market.waitlisted ? " · 열리면 알림" : ""}`, toggle: { action: "account_market_update", params: { market: doc.market.market }, key: "marketing", on: doc.market.marketing }, note: "켜면 새 기능 · 혜택 소식을 받아요(마케팅 수신 동의).", buttons: [{ label: "나라 바꾸기", action: "account_market_update", fields: [{ name: "market", label: `나라 코드(${MARKETS.join(" · ")})`, required: true, max: 6, value: doc.market.market }] }] }] });
  sections.push({ id: "reset", title: "사업 데이터", rows: [{ id: "reset", label: "사업 데이터 초기화", value: doc.resetAt ? `마지막 초기화 ${doc.resetAt.slice(0, 10)}` : undefined, note: "기억 · 대화 · 연결한 로그인을 지워요. 계정과 결제 기록은 남아요(탈퇴와 달라요).", buttons: [{ label: "초기화", action: "reset_account_data", danger: true, fields: [{ name: "confirm", label: "'초기화'라고 써 주세요", required: true, max: 20 }] }] }] });
  return sections;
}
