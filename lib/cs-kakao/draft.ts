import type { BrainwaveNode } from "../../components/brainwave-page";
import { composeDraft, defaultFactsTree, readFactsTree, takeDraftSlots, type CompleteReply } from "../cs-reply/compose";
import { CS_REPLY_LIMITS } from "../cs-reply/config";
import { CS_REPLY_MODEL } from "../cs-reply/model";
import { publishedConfig } from "../cs-reply/facts";
import { sensitiveKind } from "../cs-reply/sensitive";
import { completeReplyWithAnthropic } from "../cs-reply/server";
import type { DailyUsageStore } from "../daily-usage";
import type { LandingDraft } from "../landing/domain";
import { iso, kakaoReplyStateOf, ownedThread, regenLeft, resolveKakao, roundOf, siteAiOn, type KakaoDeps, type KakaoReplyState } from "./server";
import type { KakaoMessage } from "./store";

/*
 * 카카오 AI 답 초안 — 사장님이 대화를 열 때 · [다시 쓰기]에서만 AI 를 부른다(이 파일만 AI 에 닿는다 — AI 국외 이전 동의 문을 지나는 길).
 * 홈페이지 문의 · 톡톡과 같은 엔진 · 같은 하루 한도(lib/cs-reply/compose.ts).
 * 보내는 말: 홈페이지 AI 답 초안이 켜져 있고 · 손님이 안내의 [14세 이상 · AI 동의]를 눌렀고(aiChoice consented) · 그 뒤에 온 이번 차례의 글만(aiOk).
 *   민감한 말이 있으면 보내지 않는다.
 * AI 를 부르기 바로 앞 · 저장 직전에 대화 줄을 다시 읽어 그 사이 거절했으면(단추 · 글) 부르지 않거나 초안을 버린다 — DB 에도 두지 않는다.
 */
export type KakaoDraftDeps = KakaoDeps & {
  usage?: DailyUsageStore;
  complete?: CompleteReply;
  tree?: (config: LandingDraft) => Promise<BrainwaveNode | null>;
};

/** AI 에 보낼 글 — 차례의 말을 뒤에서부터 글자 한도까지(앞이 잘리면 최근 말이 남는다) */
export function kakaoRoundText(messages: readonly KakaoMessage[]): string {
  const lines: string[] = [];
  let size = 0;
  for (const message of [...messages].reverse()) {
    if (size + message.text.length + 1 > CS_REPLY_LIMITS.messageChars) break;
    lines.unshift(message.text);
    size += message.text.length + 1;
  }
  return lines.join("\n");
}


/** 초안 쓰기 — 부를 수 없으면 상태만 돌려준다 */
export async function draftKakaoReply(projectId: string, ownerHash: string, threadId: string, options: { regenerate?: boolean } = {}, deps: KakaoDraftDeps = {}): Promise<KakaoReplyState> {
  const r = resolveKakao(deps);
  const complete = deps.complete ?? completeReplyWithAnthropic;
  const regenerate = options.regenerate === true;
  const { site, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const aiOn = await siteAiOn(site.id, r);
  const messages = await r.store.listMessages(thread.id);
  const now = r.now();
  const state = kakaoReplyStateOf(thread, messages, now, aiOn);
  const mayWrite = state.kind === "pending" || (regenerate && (state.kind === "ready" || state.kind === "failed") && state.regenLeft > 0);
  if (!mayWrite || thread.aiChoice !== "consented") return state;
  const config = publishedConfig(site);
  if (!config) return { kind: "not_published" };
  const round = roundOf(messages);
  if (!round.last) return state;
  const newRound = thread.draftUpTo !== round.last.id;
  const text = kakaoRoundText(round.eligible);
  const skip = !text.trim() ? "no_message" : sensitiveKind(text) ? "sensitive" : null;
  if (skip) {
    const saved = await r.store.updateDraft(thread, { draftStatus: "skipped", errorCode: skip, draftUpTo: round.last.id, draft: null, leaseUntil: null }, now);
    return saved ? kakaoReplyStateOf(saved, messages, now, aiOn) : { kind: "skipped", why: skip };
  }
  const slots = await takeDraftSlots(site.id, regenerate && !newRound, now, deps.usage);
  if (!slots.ok) {
    if (slots.reason === "limit") return { kind: "limit" };
    return state.kind === "pending" ? { kind: "failed", regenLeft: newRound ? CS_REPLY_LIMITS.regenPerLead : regenLeft(thread) } : state;
  }
  // 겹침 막기 — 먼저 잡은 요청만 AI 를 부른다. 새 차례면 옛 초안은 버리고 부른 수 · 다시 쓰기 수를 새로 센다
  const claimed = await r.store.updateDraft(thread, {
    draftStatus: "drafting", leaseUntil: iso(now + CS_REPLY_LIMITS.leaseMs), attempts: newRound ? 1 : thread.attempts + 1, draftUpTo: round.last.id, errorCode: null,
    ...(newRound ? { draft: null, regenerations: 0 } : { regenerations: thread.regenerations + (regenerate ? 1 : 0) }),
  }, now).catch(async (error: unknown) => { await slots.release(); throw error; });
  if (!claimed) {
    await slots.release();
    const fresh = await r.store.threadById(thread.id, site.id);
    return fresh ? kakaoReplyStateOf(fresh, await r.store.listMessages(thread.id), r.now(), aiOn) : { kind: "drafting" };
  }
  // AI 를 부르기 바로 앞에서 대화 줄을 한 번 더 읽는다 — 읽은 뒤 · 잡기 사이에 온 거절(거절은 rev 를 올리지 않는다)이면 부르지 않는다(톡톡과 같다)
  const before = await r.store.threadById(thread.id, site.id).catch(() => null);
  if (!before || before.aiChoice !== "consented") {
    await slots.release();
    await r.store.updateDraft(claimed, { draftStatus: "none", draft: null, leaseUntil: null, errorCode: null }, now).catch(() => null);
    return before ? kakaoReplyStateOf(before, await r.store.listMessages(thread.id).catch(() => messages), r.now(), aiOn) : { kind: "none" };
  }
  // 근거를 못 만들면(홈페이지 나무를 못 읽음) 쓰지 않는다 — 숨긴 섹션의 글이 섞일 수 있다(닫힌 쪽 · 홈페이지 문의 · 톡톡과 같은 길). AI 를 부르지 않았으니 자리 · 횟수는 돌려준다(다시 쓰기로 다시)
  const read = await readFactsTree(() => (deps.tree ?? defaultFactsTree)(config));
  if (!read.ok) {
    await slots.release();
    const saved = await r.store.updateDraft(claimed, { draftStatus: claimed.draft ? "ready" : "failed", errorCode: "facts_unavailable", leaseUntil: null, attempts: newRound ? 0 : thread.attempts, regenerations: newRound ? 0 : thread.regenerations }, r.now());
    console.warn("[cs-kakao]", JSON.stringify({ event: "draft_failed", code: "facts_unavailable" }));
    return saved ? kakaoReplyStateOf(saved, messages, r.now(), aiOn) : { kind: "failed", regenLeft: regenLeft(thread) };
  }
  // 여기부터는 돈이 든다 — 한도 자리를 돌려주지 않는다
  const gated = await composeDraft({ config, tree: read.tree, message: text, ownerHash, complete });
  const finished = r.now();
  // AI 를 부르는 동안 손님이 거절했으면(단추 · 글) 그 초안은 남기지 않는다
  const latest = await r.store.threadById(thread.id, site.id).catch(() => null);
  if (!latest || latest.aiChoice !== "consented") {
    await r.store.updateDraft(claimed, { draftStatus: "none", draft: null, leaseUntil: null, errorCode: null }, finished).catch(() => null);
    return latest ? kakaoReplyStateOf(latest, messages, finished, aiOn) : { kind: "none" };
  }
  if (!gated.ok) {
    const saved = await r.store.updateDraft(claimed, { draftStatus: claimed.draft ? "ready" : "failed", errorCode: gated.code, leaseUntil: null }, finished);
    console.warn("[cs-kakao]", JSON.stringify({ event: "draft_failed", code: gated.code }));
    return saved ? kakaoReplyStateOf(saved, messages, finished, aiOn) : { kind: "failed", regenLeft: regenLeft(claimed) };
  }
  const saved = await r.store.updateDraft(claimed, { draftStatus: "ready", draft: gated.draft, need: gated.need, reasons: gated.reasons, unknown: gated.unknown, model: CS_REPLY_MODEL, errorCode: null, draftedAt: iso(finished), leaseUntil: null }, finished);
  return saved ? kakaoReplyStateOf(saved, messages, finished, aiOn) : { kind: "drafting" };
}
