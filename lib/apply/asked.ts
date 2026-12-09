import { randomUUID } from "node:crypto";
import raw from "../../data/talk/ask-kinds.json";
import { matchService } from "../providers/services";
import type { TalkToolContext } from "../talk/tools";
import { applyCard } from "./card";
import { APPLY_SAY } from "./copy";
import type { ApplyKind } from "./fields";
import { applyPrefill } from "./tool";

/*
 * 손님이 사무실 계약 · 세무사 상담을 '신청하겠다'고 했나 — 하면 그 차례에 신청 카드가 나온다(되묻지 않는다).
 * 2026-12-09 손님 대화 점검 3차 12: "… 계약 신청까지 하고 싶어요"에 AI 가 "신청서를 띄워 드릴까요?"만 묻고 카드를 내지 않았다.
 *   종류     서비스 표(data/providers/services.json)의 next 가 office · tax 인 줄
 *   신청 말  data/talk/ask-kinds.json applyWords(신청하고 싶 · 계약 신청 · 연결해 주 · 상담 받고 싶 …) — 묻기만 하는 말("세무사 비용 얼마예요?")은 아니다
 *   두 곳에서 쓴다: start_work 가 이 말에 불리면 일 대신 카드(lib/talk/tools.ts) · AI 가 말만 하고 끝나면 차례 끝 덧붙임(app/api/talk/route.ts ensure)
 * 규칙 시험: scripts/rule-apply-asked-card.test.ts
 */
const APPLY_WORDS = (raw as { applyWords: string[] }).applyWords;

export function applyAsked(text: unknown): ApplyKind | null {
  const said = typeof text === "string" ? text.replace(/\s+/g, " ").slice(0, 600) : "";
  if (!said || !APPLY_WORDS.some((word) => said.includes(word))) return null;
  const next = matchService(said).next;
  return next === "office" || next === "tax" ? next : null;
}

/** 신청 카드 하나를 낸다(지역 · 대화 칸은 손님 말에서만 채움) — 그 종류의 한 줄을 돌려준다 */
export function emitApplyCard(context: TalkToolContext, kind: ApplyKind): string {
  context.emit({ type: "card", card: applyCard(`asked-${randomUUID().slice(0, 12)}`, kind, applyPrefill(kind, { kind }, context.said, context.now())) });
  return APPLY_SAY[kind];
}

/**
 * 차례 끝 덧붙임 — 신청 흐름이 켜져 있고(context.apply) 손님이 신청하겠다고 했는데 이 차례에 신청 카드가 아직 없으면 카드를 내고 한 줄을 돌려준다.
 * 그 밖에는 빈 글(아무것도 하지 않는다)
 */
export function applyCardIfAsked(context: TalkToolContext, message: string, seen: { shown: boolean; said?: string; cards?: number }): string {
  if (!context.apply || seen.shown) return "";
  const kind = applyAsked(message);
  return kind ? emitApplyCard(context, kind) : "";
}

/** 차례 끝 덧붙임 두 개를 잇는다 — 신청 카드 줄 먼저, 그다음 원래 덧붙임(출처 줄). 둘 다 빈 글이면 빈 글 */
export function withApplyEnsure(base: ((said: string, cards: number) => string) | undefined, apply: (said: string, cards: number) => string): (said: string, cards: number) => string {
  return (said, cards) => [apply(said, cards), base?.(said, cards) ?? ""].filter(Boolean).join(" ");
}
