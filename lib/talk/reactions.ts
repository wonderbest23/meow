import type { TalkMessage } from "./protocol";

/*
 * 말풍선 반응 — 길게 누르면 누른 말풍선 바로 위에 흰 알약 반응 줄(이모지 7개 + 더보기)이 뜬다(참고 앱 실측 10 §3-7, 값은 lib/talk/measured.json react).
 * 근거: 앱 코드 사실 — 반응은 말풍선 단위(ChatReaction(actor, part, at) · ChatSyncReaction(targetId, part, actor, emoji, at)), '이모지 더 보기'(명세 01 §2-6).
 *   고르면   그 말풍선(part = 한 답 안의 몇 번째 말풍선)에 손님 반응 하나를 적는다 — 이미 있으면 바꾼다. 이 기기 대화 기록에 남는다(lib/talk/storage.ts)
 *   실측 대기  반응을 단 뒤 말풍선에 보이는 모양 · '이모지 더 보기'를 누른 뒤 화면 · AI(캐릭터)가 다는 반응은 실측이 없어 아직 그리지 않는다
 * 규칙 시험: scripts/talk-extras.test.ts
 */
/** 반응 줄의 이모지 — 실측 순서 그대로 */
export const TALK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "👏", "🔥"] as const;
export type TalkReaction = { emoji: string; part: number; actor: "user"; at: number };

const EMOJI = /^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;
export const isReactionEmoji = (value: unknown): value is string => typeof value === "string" && value.length <= 16 && EMOJI.test(value);

/** 손님 반응 하나를 적는다 — 같은 말풍선(part)에 있던 손님 반응은 바꾼다 */
export function react(message: TalkMessage, part: number, emoji: string, at: number): TalkMessage {
  if (!isReactionEmoji(emoji) || !Number.isInteger(part) || part < 0 || part > 50) return message;
  const kept = (message.reactions ?? []).filter((item) => !(item.actor === "user" && item.part === part));
  return { ...message, reactions: [...kept, { emoji, part, actor: "user", at }] };
}

/** 저장소에서 읽은 반응 — 모양이 맞는 것만 */
export function cleanReactions(raw: unknown): TalkReaction[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): TalkReaction[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    return isReactionEmoji(row.emoji) && typeof row.part === "number" && Number.isInteger(row.part) && row.part >= 0 && row.part <= 50 && row.actor === "user" && typeof row.at === "number" ? [{ emoji: row.emoji, part: row.part, actor: "user", at: row.at }] : [];
  }).slice(0, 20);
}
