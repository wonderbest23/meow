import type { BrainwaveNode } from "../../components/brainwave-page";
import { composeDraft, defaultFactsTree, readFactsTree, takeDraftSlots, type CompleteReply } from "../cs-reply/compose";
import { CS_REPLY_LIMITS } from "../cs-reply/config";
import { CS_REPLY_MODEL } from "../cs-reply/model";
import { publishedConfig } from "../cs-reply/facts";
import { sensitiveKind } from "../cs-reply/sensitive";
import { completeReplyWithAnthropic } from "../cs-reply/server";
import type { DailyUsageStore } from "../daily-usage";
import type { LandingDraft } from "../landing/domain";
import type { TalkMessage } from "./store";
import { iso, ownedThread, regenLeft, resolveTalk, roundOf, siteAiOn, talkReplyStateOf, type TalkDeps, type TalkReplyState } from "./server";

/*
 * 네이버 톡톡 AI 답 초안 — 사장님이 대화를 열 때 · [다시 쓰기]에서만 AI 를 부른다(이 파일만 AI 에 닿는다 — AI 국외 이전 동의 문을 지나는 길).
 * 홈페이지 문의와 같은 엔진 · 같은 하루 한도(lib/cs-reply/compose.ts).
 * 보내는 말: 홈페이지 AI 답 초안이 켜져 있고 · 거절하지 않았고 · 만 14세 이상이고 · 안내를 본 뒤에 온 이번 차례의 말만. 민감한 말이 있으면 보내지 않는다.
 * 저장 직전에 대화 줄을 다시 읽어 그 사이 거절 · 만 14세 미만이 되었으면 초안을 버린다(받는 길은 거절을 말보다 먼저 적는다 — inbound.ts).
 */
export type TalkDraftDeps = TalkDeps & {
  usage?: DailyUsageStore;
  complete?: CompleteReply;
  tree?: (config: LandingDraft) => Promise<BrainwaveNode | null>;
};

/** AI 에 보낼 글 — 차례의 말을 뒤에서부터 글자 한도까지(앞이 잘리면 최근 말이 남는다) */
export function roundText(messages: readonly TalkMessage[]): string {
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
export async function draftTalkReply(projectId: string, ownerHash: string, threadId: string, options: { regenerate?: boolean } = {}, deps: TalkDraftDeps = {}): Promise<TalkReplyState> {
  const r = resolveTalk(deps);
  const complete = deps.complete ?? completeReplyWithAnthropic;
  const regenerate = options.regenerate === true;
  const { site, thread } = await ownedThread(projectId, ownerHash, threadId, r);
  const aiOn = await siteAiOn(site.id, r);
  const messages = await r.store.listMessages(thread.id);
  const now = r.now();
  const state = talkReplyStateOf(thread, messages, now, aiOn);
  const mayWrite = state.kind === "pending" || (regenerate && (state.kind === "ready" || state.kind === "failed") && state.regenLeft > 0);
  if (!mayWrite) return state;
  const config = publishedConfig(site);
  if (!config) return { kind: "not_published" };
  const round = roundOf(messages);
  if (!round.last) return state;
  const newRound = thread.draftUpTo !== round.last.id;
  const text = roundText(round.eligible);
  // 민감 — 받을 때 글 전체로 본 표시(잘린 뒤에만 있던 말) 또는 보낼 글 그대로
  const skip = !text.trim() ? "no_message" : round.eligible.some((message) => message.sensitive) || sensitiveKind(text) ? "sensitive" : null;
  if (skip) {
    const saved = await r.store.updateDraft(thread, { draftStatus: "skipped", errorCode: skip, draftUpTo: round.last.id, draft: null, leaseUntil: null }, now);
    return saved ? talkReplyStateOf(saved, messages, now, aiOn) : { kind: "skipped", why: skip };
  }
  const slots = await takeDraftSlots(site.id, regenerate && !newRound, now, deps.usage);
  if (!slots.ok) {
    if (slots.reason === "limit") return { kind: "limit" };
    return state.kind === "pending" ? { kind: "failed", regenLeft: newRound ? CS_REPLY_LIMITS.regenPerLead : regenLeft(thread) } : state;
  }
  // 겹침 막기 — 먼저 잡은 요청만 AI 를 부른다. 새 차례면 옛 초안은 버리고(옛 말에 대한 답이다) 부른 수 · 다시 쓰기 수를 새로 센다
  const claimed = await r.store.updateDraft(thread, {
    draftStatus: "drafting", leaseUntil: iso(now + CS_REPLY_LIMITS.leaseMs), attempts: newRound ? 1 : thread.attempts + 1, draftUpTo: round.last.id, errorCode: null,
    ...(newRound ? { draft: null, regenerations: 0 } : { regenerations: thread.regenerations + (regenerate ? 1 : 0) }),
  }, now).catch(async (error: unknown) => { await slots.release(); throw error; });
  if (!claimed) {
    await slots.release();
    const fresh = await r.store.threadById(thread.id, site.id);
    return fresh ? talkReplyStateOf(fresh, await r.store.listMessages(thread.id), r.now(), aiOn) : { kind: "drafting" };
  }
  // 근거를 못 만들면(홈페이지 나무를 못 읽음) 쓰지 않는다 — 숨긴 섹션의 글이 섞일 수 있다(닫힌 쪽). AI 를 부르지 않았으니 자리 · 횟수는 돌려준다(다시 쓰기로 다시)
  const read = await readFactsTree(() => (deps.tree ?? defaultFactsTree)(config));
  if (!read.ok) {
    await slots.release();
    const saved = await r.store.updateDraft(claimed, { draftStatus: claimed.draft ? "ready" : "failed", errorCode: "facts_unavailable", leaseUntil: null, attempts: newRound ? 0 : thread.attempts, regenerations: newRound ? 0 : thread.regenerations }, r.now());
    console.warn("[cs-talktalk]", JSON.stringify({ event: "draft_failed", code: "facts_unavailable" }));
    return saved ? talkReplyStateOf(saved, messages, r.now(), aiOn) : { kind: "failed", regenLeft: regenLeft(thread) };
  }
  // 여기부터는 돈이 든다 — 한도 자리를 돌려주지 않는다
  const gated = await composeDraft({ config, tree: read.tree, message: text, ownerHash, complete });
  const finished = r.now();
  // AI 를 부르는 동안 손님이 거절했거나(단추 · 글) 만 14세 미만으로 밝혀졌으면 그 초안은 남기지 않는다(대조 9 — DB 에도 두지 않는다)
  const latest = await r.store.threadById(thread.id, site.id).catch(() => null);
  if (!latest || latest.aiChoice === "refused" || latest.age === "under14") {
    await r.store.updateDraft(claimed, { draftStatus: "none", draft: null, leaseUntil: null, errorCode: null }, finished).catch(() => null);
    return latest ? talkReplyStateOf(latest, messages, finished, aiOn) : { kind: "none" };
  }
  if (!gated.ok) {
    const saved = await r.store.updateDraft(claimed, { draftStatus: claimed.draft ? "ready" : "failed", errorCode: gated.code, leaseUntil: null }, finished);
    console.warn("[cs-talktalk]", JSON.stringify({ event: "draft_failed", code: gated.code }));
    return saved ? talkReplyStateOf(saved, messages, finished, aiOn) : { kind: "failed", regenLeft: regenLeft(claimed) };
  }
  const saved = await r.store.updateDraft(claimed, { draftStatus: "ready", draft: gated.draft, need: gated.need, reasons: gated.reasons, unknown: gated.unknown, model: CS_REPLY_MODEL, errorCode: null, draftedAt: iso(finished), leaseUntil: null }, finished);
  return saved ? talkReplyStateOf(saved, messages, finished, aiOn) : { kind: "drafting" };
}
