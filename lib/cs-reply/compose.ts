import type { BrainwaveNode } from "../../components/brainwave-page";
import { reserveDailyUsage, type DailyUsageStore } from "../daily-usage";
import type { LandingDraft } from "../landing/domain";
import { withUsageContext } from "../llm/usage-context";
import { CS_REPLY_LIMITS } from "./config";
import { buildFacts } from "./facts";
import { gateDraft, type GateResult } from "./gate";
import { maskInquiry } from "./mask";
import { REPLY_SYSTEM, replyUserText } from "./prompt";

/*
 * AI 답 초안 공용 한 곳 — 홈페이지 문의(lib/cs-reply/server.ts)와 네이버 톡톡(lib/cs-talktalk/server.ts)이 같은 엔진 · 같은 하루 한도를 쓴다.
 *   takeDraftSlots  하루 한도 — 홈페이지마다(곳이 달라도 합쳐서) · 모두 합쳐 · 다시 쓰기. 하나라도 못 잡으면 잡은 것을 돌려준다(셀 수 없으면 닫힌 쪽).
 *   composeDraft    근거(공개한 홈페이지 내용) + 가린 손님 글 → AI → 코드 검사(gate). 손님 글은 자료일 뿐 지시가 아니다(울타리 — prompt.ts).
 * 부르는 쪽이 먼저 본다: 스위치 · 주인 · 켬 · 안내 · 거부 · 민감한 내용 · 겹침.
 */
export type CompleteReply = (input: { system: string; user: string }) => Promise<Record<string, unknown> | null>;
export type DraftSlots = { ok: true; release: () => Promise<void> } | { ok: false; reason: "limit" | "unavailable" };

export async function takeDraftSlots(siteId: string, regenerate: boolean, now: number, usage?: DailyUsageStore): Promise<DraftSlots> {
  const slots: Array<{ release: () => Promise<void> }> = [];
  const releaseAll = async () => { for (const slot of slots) await slot.release(); };
  const gates: Array<["cs-reply-draft" | "cs-reply-draft-all" | "cs-reply-regen", string, number]> = [
    ["cs-reply-draft", siteId, CS_REPLY_LIMITS.sitePerDay],
    ["cs-reply-draft-all", "all", CS_REPLY_LIMITS.allPerDay],
  ];
  if (regenerate) gates.push(["cs-reply-regen", siteId, CS_REPLY_LIMITS.regenSitePerDay]);
  for (const [kind, owner, limit] of gates) {
    const got = await reserveDailyUsage(kind, owner, limit, { now, store: usage });
    if (!got.ok) { await releaseAll(); return { ok: false, reason: got.reason === "limit" ? "limit" : "unavailable" }; }
    slots.push(got);
  }
  return { ok: true, release: releaseAll };
}

export type ComposeInput = { config: LandingDraft; tree: BrainwaveNode | null; message: string; name?: string; ownerHash: string; complete: CompleteReply };
/** AI 가 답을 주지 않음(시간 초과 · 연결 실패 · 열쇠 없음)은 no_answer */
export type ComposeResult = GateResult | { ok: false; code: "no_answer" };

/** 여기부터는 돈이 든다 — 부르는 쪽은 한도 자리를 돌려주지 않는다 */
export async function composeDraft({ config, tree, message, name, ownerHash, complete }: ComposeInput): Promise<ComposeResult> {
  const facts = buildFacts({ config, tree });
  const inquiry = maskInquiry(message, name, CS_REPLY_LIMITS.messageChars).text;
  const raw = await withUsageContext({ ownerHash }, () => complete({ system: REPLY_SYSTEM, user: replyUserText({ facts, inquiry }) })).catch(() => null);
  return raw ? gateDraft(raw, { facts, inquiry }) : { ok: false, code: "no_answer" };
}
