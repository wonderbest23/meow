import type { BrainwaveNode } from "../../components/brainwave-page";
import { reserveDailyUsage, type DailyUsageStore } from "../daily-usage";
import { anthropicConfigFrom } from "../llm/config";
import { completeJson, type LLMConfig } from "../llm/complete";
import { withUsageContext } from "../llm/usage-context";
import { loadBrainwavePageServer } from "../landing/brainwave/load";
import type { LandingDraft, LandingLeadRecord, LandingSiteRecord } from "../landing/domain";
import { findLandingLeadForSite, getLandingForProject, setLandingLeadHandled } from "../landing/repository";
import { CS_REPLY_BASIS, CS_REPLY_LIMITS, CS_REPLY_MODEL, CS_REPLY_OWNER_CONSENT_VERSION, CS_REPLY_USAGE_KIND, csReplyEnabled, replyAllowed, type ReplyBasis } from "./config";
import type { ReplyReason } from "./copy";
import { buildFacts, publishedConfig } from "./facts";
import { gateDraft, replyShapeOk } from "./gate";
import { maskInquiry } from "./mask";
import { REPLY_JSON_SCHEMA, REPLY_SYSTEM, replyUserText } from "./prompt";
import { sensitiveKind } from "./sensitive";
import { defaultReplyStore, type ReplyRow, type ReplyStore, type SentVia } from "./store";

/*
 * 홈페이지 문의 AI 답 초안 — 사장님 쪽 흐름 한 곳(길 app/api/projects/[projectId]/landing/replies).
 *   AI 를 부르는 때는 하나: 사장님이 문의를 열 때(또는 [다시 쓰기]). 예약 · 자동 실행 없음 — 사장님의 AI 국외 이전 동의 문(middleware)을 늘 지난다.
 *   부르기 전에 모두 본다: 스위치 · 이 사장님의 홈페이지 · 그 홈페이지의 문의 · 켬 · 손님이 본 안내 판 · 거부 · 민감한 내용 · 하루 한도 · 겹침(rev).
 *   보내는 것: 홈페이지에 공개한 내용(lib/cs-reply/facts.ts)과 가린 문의 글(lib/cs-reply/mask.ts)뿐 — 이름 · 전화 · 메일 칸은 보내지 않는다.
 *   받는 곳은 Anthropic 하나(정해 둔 모델 CS_REPLY_MODEL, 다른 회사로 넘기지 않음 — allowFallback:false).
 *   AI 답은 코드 검사(lib/cs-reply/gate.ts)를 지나야 사장님에게 보인다. 실패 · 한도는 글이 아니라 상태 이름으로 돌려준다.
 */
type Env = Record<string, string | undefined>;
export type CompleteReply = (input: { system: string; user: string }) => Promise<Record<string, unknown> | null>;
export type ReplyDeps = {
  env?: Env;
  now?: () => number;
  store?: ReplyStore;
  usage?: DailyUsageStore;
  complete?: CompleteReply;
  site?: (projectId: string, ownerHash: string) => Promise<LandingSiteRecord | null>;
  lead?: (siteId: string, leadId: string) => Promise<LandingLeadRecord | null>;
  tree?: (config: LandingDraft) => Promise<BrainwaveNode | null>;
  markHandled?: (projectId: string, ownerHash: string, leadId: string) => Promise<{ handledAt: string | null } | null | "unsupported">;
  /** 지금 손님 쪽 방식(시험이 바꿔 볼 때만 준다. 없으면 lib/cs-reply/config.ts CS_REPLY_BASIS) */
  basis?: ReplyBasis;
};

export type ReplyState =
  | { kind: "off" }
  | { kind: "none" }
  | { kind: "refused" }
  | { kind: "skipped"; why: "sensitive" | "no_message" }
  | { kind: "pending" }
  | { kind: "drafting" }
  | { kind: "ready"; draft: string; need: "none" | "owner"; reasons: ReplyReason[]; unknown: string[]; regenLeft: number; retryFailed: boolean; sentVia: SentVia | null }
  | { kind: "failed"; regenLeft: number }
  | { kind: "limit" }
  | { kind: "not_published" };

/** 기본 AI 부르기 — Anthropic 열쇠만 쓴다(OpenAI 설정 · 대신 부르기 없음) */
export const completeReplyWithAnthropic: CompleteReply = async ({ system, user }) => {
  const base = anthropicConfigFrom();
  if (!base) return null;
  const config: LLMConfig = { provider: "anthropic", apiKey: base.apiKey, model: CS_REPLY_MODEL };
  return completeJson(config, {
    kind: CS_REPLY_USAGE_KIND, system, user,
    jsonSchema: { name: "inquiry_reply", schema: REPLY_JSON_SCHEMA as unknown as Record<string, unknown> }, anthropicJsonSchema: true,
    maxOutputTokens: CS_REPLY_LIMITS.maxOutputTokens, timeoutMs: CS_REPLY_LIMITS.timeoutMs, allowFallback: false,
    validateJson: replyShapeOk,
  });
};

const defaults = {
  site: getLandingForProject,
  lead: findLandingLeadForSite,
  // 홈페이지 판을 쓰는데 나무를 못 읽으면 '없음'이 아니라 실패 — 숨긴 섹션을 가려낼 수 없다(초안을 쓰지 않는다)
  tree: async (config: LandingDraft) => {
    const page = config.pageData?.brainwave?.page;
    if (!page) return null;
    const root = (await loadBrainwavePageServer(page))?.root;
    if (!root) throw new Error("CS_REPLY_TREE");
    return root;
  },
  markHandled: (projectId: string, ownerHash: string, leadId: string) => setLandingLeadHandled(projectId, ownerHash, leadId, true),
};

function resolve(deps: ReplyDeps) {
  return {
    env: deps.env ?? process.env,
    now: deps.now ?? Date.now,
    store: deps.store ?? defaultReplyStore(),
    usage: deps.usage,
    complete: deps.complete ?? completeReplyWithAnthropic,
    site: deps.site ?? defaults.site,
    lead: deps.lead ?? defaults.lead,
    tree: deps.tree ?? defaults.tree,
    markHandled: deps.markHandled ?? defaults.markHandled,
    basis: deps.basis ?? CS_REPLY_BASIS,
  };
}

/** 이 사장님의 홈페이지 — 남의 프로젝트면 PROJECT_NOT_FOUND(있는지도 알리지 않는다) */
async function ownedSite(projectId: string, ownerHash: string, deps: ReturnType<typeof resolve>) {
  if (!csReplyEnabled(deps.env)) throw new Error("CS_REPLY_OFF");
  const site = await deps.site(projectId, ownerHash).catch((error: unknown) => { if (error instanceof Error && error.message === "PROJECT_NOT_FOUND") return null; throw error; });
  if (!site) throw new Error("PROJECT_NOT_FOUND");
  return site;
}
async function ownedLead(site: LandingSiteRecord, leadId: string, deps: ReturnType<typeof resolve>) {
  const lead = await deps.lead(site.id, leadId);
  if (!lead || lead.siteId !== site.id) throw new Error("LEAD_NOT_FOUND");
  return lead;
}

/** 한 문의에 AI 를 부를 수 있는 남은 횟수 — 쓰다 끊긴 것(잠금이 풀려 다시 '대기'가 된 것)도 센다 */
const attemptsLeft = (row: ReplyRow) => Math.max(0, CS_REPLY_LIMITS.attemptsPerLead - row.attempts);
const regenLeft = (row: ReplyRow) => Math.min(Math.max(0, CS_REPLY_LIMITS.regenPerLead - row.regenerations), attemptsLeft(row));
const leaseLive = (row: ReplyRow, now: number) => Boolean(row.leaseUntil && Date.parse(row.leaseUntil) > now);

export function replyStateOf(row: ReplyRow, now: number, basis: ReplyBasis = CS_REPLY_BASIS): ReplyState {
  if (row.aiChoice === "refused" || row.status === "refused") return { kind: "refused" };
  // 손님이 본 안내의 방식 · 고름이 지금 방식에서 AI 로 보내도 되는 것이어야(동의 방식이면 동의 안내에서 '동의'를 고른 기록만) — 아니면 기록이 없는 것과 같다
  if (!replyAllowed(row, basis)) return { kind: "none" };
  if (row.status === "skipped") return { kind: "skipped", why: row.errorCode === "no_message" ? "no_message" : "sensitive" };
  if (row.status === "drafting" && leaseLive(row, now)) return { kind: "drafting" };
  if (row.draft && (row.status === "ready" || row.status === "drafting" || row.status === "failed"))
    return { kind: "ready", draft: row.draft, need: row.need, reasons: row.reasons as ReplyReason[], unknown: row.unknown, regenLeft: regenLeft(row), retryFailed: row.status !== "ready" || Boolean(row.errorCode), sentVia: row.sentVia };
  if (row.status === "failed") return { kind: "failed", regenLeft: regenLeft(row) };
  // 쓰다 끊긴 문의가 다시 '대기'로 돌아와도 횟수를 다 썼으면 더 부르지 않는다(2026-12-20 독립 대조: 열 때마다 다시 불렀다)
  if (attemptsLeft(row) === 0) return { kind: "failed", regenLeft: 0 };
  return { kind: "pending" };
}

export async function siteReplyState(projectId: string, ownerHash: string, deps: ReplyDeps = {}): Promise<{ enabled: boolean; published: boolean }> {
  const r = resolve(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  return { enabled: (await r.store.readSite(site.id))?.enabled === true, published: publishedConfig(site) !== null };
}

/** 켜기는 로그인한 계정만(재위탁 동의를 계정에 남긴다) · 끄기는 누구든 주인이면 */
export async function setSiteReply(projectId: string, identity: { hash: string; userId: string | null }, enabled: boolean, deps: ReplyDeps = {}): Promise<{ enabled: boolean }> {
  const r = resolve(deps);
  const site = await ownedSite(projectId, identity.hash, r);
  if (enabled && !identity.userId) throw new Error("ACCOUNT_LOGIN_REQUIRED");
  const saved = await r.store.writeSite(site.id, enabled, enabled && identity.userId ? { version: CS_REPLY_OWNER_CONSENT_VERSION, userId: identity.userId } : null, r.now());
  return { enabled: saved.enabled };
}

export async function leadReplyState(projectId: string, ownerHash: string, leadId: string, deps: ReplyDeps = {}): Promise<ReplyState> {
  const r = resolve(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const lead = await ownedLead(site, leadId, r);
  if ((await r.store.readSite(site.id))?.enabled !== true) return { kind: "off" };
  const row = await r.store.readReply(lead.id, site.id);
  return row ? replyStateOf(row, r.now(), r.basis) : { kind: "none" };
}

export async function draftLeadReply(projectId: string, ownerHash: string, leadId: string, options: { regenerate?: boolean } = {}, deps: ReplyDeps = {}): Promise<ReplyState> {
  const r = resolve(deps);
  const regenerate = options.regenerate === true;
  const site = await ownedSite(projectId, ownerHash, r);
  const lead = await ownedLead(site, leadId, r);
  if ((await r.store.readSite(site.id))?.enabled !== true) return { kind: "off" };
  const row = await r.store.readReply(lead.id, site.id);
  if (!row) return { kind: "none" };
  const now = r.now();
  const state = replyStateOf(row, now, r.basis);
  const mayWrite = state.kind === "pending" || (regenerate && (state.kind === "ready" || state.kind === "failed") && state.regenLeft > 0);
  if (!mayWrite) return state;
  const config = publishedConfig(site);
  if (!config) return { kind: "not_published" };
  const message = lead.message ?? "";
  const skip = !message.trim() ? "no_message" : sensitiveKind(message) ? "sensitive" : null;
  if (skip) {
    const saved = await r.store.update(row, { status: "skipped", errorCode: skip, leaseUntil: null }, now);
    return saved ? replyStateOf(saved, now, r.basis) : { kind: "skipped", why: skip };
  }

  // 하루 한도 — 홈페이지마다 · 모두 합쳐 · 다시 쓰기. 하나라도 못 잡으면 잡은 것을 돌려주고 부르지 않는다(셀 수 없으면 닫힌 쪽)
  const slots: Array<{ release: () => Promise<void> }> = [];
  const take = async (kind: "cs-reply-draft" | "cs-reply-draft-all" | "cs-reply-regen", owner: string, limit: number) => {
    const got = await reserveDailyUsage(kind, owner, limit, { now, store: r.usage });
    if (got.ok) slots.push(got);
    return got;
  };
  const gates = [() => take("cs-reply-draft", site.id, CS_REPLY_LIMITS.sitePerDay), () => take("cs-reply-draft-all", "all", CS_REPLY_LIMITS.allPerDay)];
  if (regenerate) gates.push(() => take("cs-reply-regen", site.id, CS_REPLY_LIMITS.regenSitePerDay));
  for (const gate of gates) {
    const got = await gate();
    if (!got.ok) {
      for (const slot of slots) await slot.release();
      if (got.reason === "limit") return { kind: "limit" };
      return state.kind === "pending" ? { kind: "failed", regenLeft: regenLeft(row) } : state;
    }
  }

  const giveBack = async () => { for (const slot of slots.splice(0)) await slot.release(); };

  // 겹침 막기 — 먼저 잡은 요청만 AI 를 부른다. 저장이 던져도 잡은 자리는 돌려준다(돈이 들기 전)
  const claimed = await r.store.update(row, { status: "drafting", leaseUntil: new Date(now + CS_REPLY_LIMITS.leaseMs).toISOString(), attempts: row.attempts + 1, regenerations: row.regenerations + (state.kind === "pending" ? 0 : 1) }, now)
    .catch(async (error: unknown) => { await giveBack(); throw error; });
  if (!claimed) {
    await giveBack();
    const fresh = await r.store.readReply(lead.id, site.id);
    return fresh ? replyStateOf(fresh, r.now(), r.basis) : { kind: "drafting" };
  }

  // 근거를 못 만들면(홈페이지 나무를 못 읽음) 쓰지 않는다 — 숨긴 섹션의 글이 섞일 수 있다(닫힌 쪽).
  // AI 를 부르지 않았으니 자리 · 횟수는 돌려주고, 다시 쓰기로 다시 할 수 있는 실패로 둔다(옛 초안이 있으면 그대로)
  let tree: BrainwaveNode | null;
  try {
    tree = await r.tree(config);
  } catch {
    await giveBack();
    const saved = await r.store.update(claimed, { status: claimed.draft ? "ready" : "failed", errorCode: "facts_unavailable", leaseUntil: null, attempts: row.attempts, regenerations: row.regenerations }, r.now());
    console.warn("[cs-reply]", JSON.stringify({ event: "draft_failed", code: "facts_unavailable" }));
    return saved ? replyStateOf(saved, r.now(), r.basis) : { kind: "failed", regenLeft: regenLeft(row) };
  }
  const facts = buildFacts({ config, tree });
  // 이름 · 전화 · 메일 칸 값은 글 속 어디에 다시 적혀 있어도 가린다(칸 자체는 AI 에 보내지 않는다 — 규칙 시험 6h)
  const inquiry = maskInquiry(message, { name: lead.name, phone: lead.phone, email: lead.email }, CS_REPLY_LIMITS.messageChars).text;
  // 여기부터는 돈이 든다 — 한도 자리를 돌려주지 않는다
  const raw = await withUsageContext({ ownerHash }, () => r.complete({ system: REPLY_SYSTEM, user: replyUserText({ facts, inquiry }) })).catch(() => null);
  const gated = raw ? gateDraft(raw, { facts, inquiry }) : { ok: false as const, code: "no_answer" };
  const finished = r.now();
  if (!gated.ok) {
    const saved = await r.store.update(claimed, { status: claimed.draft ? "ready" : "failed", errorCode: gated.code, leaseUntil: null }, finished);
    console.warn("[cs-reply]", JSON.stringify({ event: "draft_failed", code: gated.code }));
    return saved ? replyStateOf(saved, finished, r.basis) : { kind: "failed", regenLeft: regenLeft(claimed) };
  }
  const saved = await r.store.update(claimed, { status: "ready", draft: gated.draft, need: gated.need, reasons: gated.reasons, unknown: gated.unknown, model: CS_REPLY_MODEL, errorCode: null, draftedAt: new Date(finished).toISOString(), leaseUntil: null }, finished);
  return saved ? replyStateOf(saved, finished, r.basis) : { kind: "drafting" };
}

/** [문자로 보내기] · [메일로 보내기]를 누른 기록 — 보낸 글은 적지 않는다. 문의를 '처리 완료'로 표시한다 */
export async function recordReplySent(projectId: string, ownerHash: string, leadId: string, sent: { via: SentVia; edited: boolean }, deps: ReplyDeps = {}): Promise<{ handledAt: string | null }> {
  const r = resolve(deps);
  const site = await ownedSite(projectId, ownerHash, r);
  const lead = await ownedLead(site, leadId, r);
  await r.store.markSent(lead.id, site.id, sent.via, sent.edited, r.now());
  const handled = await r.markHandled(projectId, ownerHash, lead.id);
  return { handledAt: handled && handled !== "unsupported" ? handled.handledAt : null };
}
