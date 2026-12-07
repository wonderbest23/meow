import type { TalkMessage } from "./protocol";

/*
 * 말풍선 반응 — 길게 누르면 누른 말풍선 바로 위에 흰 알약 반응 줄(이모지 7개 + 더보기)이 뜬다(참고 앱 실측 10 §3-7, 값은 lib/talk/measured.json react).
 * 근거: 앱 코드 사실 — 반응은 말풍선 단위(ChatReaction(actor, part, at) · ChatSyncReaction(targetId, part, actor, emoji, at)), '이모지 더 보기'(명세 01 §2-6).
 *   고르면   그 말풍선(part = 한 답 안의 몇 번째 말풍선)에 손님 반응 하나를 적는다 — 이미 있으면 바꾼다. 이 기기 대화 기록에 남는다(lib/talk/storage.ts)
 *   단 뒤     구현(대입) 말풍선 아래 모서리에 걸친 흰 알약(app/plan/talk/TalkReactions.tsx) — 누르면 내 반응을 뗀다
 *   더 보기   구현(실측 12-23) 아래 이모지 시트(TALK_EMOJI_GROUPS) — 고르면 같은 반응
 *   AI 반응   구현(실측 12-23) 참고 앱 AI 는 반응을 달지 않는다(손님 말 30여 개에 0개) — 우리 AI 도 달지 않는다. 기록 모양(actor)은 앱 코드대로 둘을 받아 둔다
 * 규칙 시험: scripts/talk-extras.test.ts
 */
/** 반응 줄의 이모지 — 실측 순서 그대로 */
export const TALK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "👏", "🔥"] as const;
/** 이모지 더 보기 판 — 구현(실측 12-23): 맨 위 분류 10개 → 분류마다 소제목 + 7칸 격자, 끝없이 스크롤(검색 없음). 첫 분류 '최근 사용'은 이 기기에서 고른 것(없으면 반응 줄 7개).
 *  분류 이름은 휴대폰 기본 이모지 판의 이름, 낱낱의 이모지는 유니코드 표준 이모지(그림은 기기 글꼴) */
export const TALK_EMOJI_GROUPS: readonly { name: string; emojis: readonly string[] }[] = [
  { name: "이모티콘 및 감정", emojis: ["😀", "😃", "😄", "😁", "😆", "🥹", "😅", "🤣", "😂", "🙂", "😉", "😊", "😇", "🥰", "😍", "🤩", "😘", "😋", "😛", "😜", "🤪", "😎", "🥳", "🤔", "🫡", "🤗", "🤭", "😏", "😌", "😴", "😮", "😯", "😲", "🤯", "😱", "😢", "😭", "😤", "😡", "🥺", "😳", "🙄", "😬", "🫠", "🤤", "😷"] },
  { name: "사람", emojis: ["👍", "👎", "👏", "🙌", "🙏", "💪", "🤝", "👌", "✌️", "🤞", "🫶", "👋", "🤙", "👊", "✊", "☝️", "👆", "👇", "👈", "👉", "🫵", "👀", "🧠", "🙋", "🙆", "🙅", "🤷", "🤦", "💁", "🧑‍💻", "🧑‍🍳", "🧑‍💼"] },
  { name: "동물 및 자연", emojis: ["🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯", "🦁", "🐮", "🐷", "🐸", "🐵", "🐔", "🐧", "🐦", "🐥", "🦄", "🐝", "🦋", "🐢", "🐙", "🐳", "🌸", "🌷", "🌹", "🌻", "🍀", "🌿", "🌳", "🌈", "☀️", "🌙", "⭐", "🌟", "✨", "⚡", "❄️", "🔥", "🌊"] },
  { name: "음식", emojis: ["🍎", "🍊", "🍋", "🍌", "🍉", "🍇", "🍓", "🍑", "🥝", "🍅", "🥑", "🌽", "🥕", "🍞", "🧀", "🍳", "🍔", "🍟", "🍕", "🌭", "🌮", "🍜", "🍣", "🍱", "🍙", "🍚", "🍲", "🥟", "🍰", "🎂", "🍩", "🍪", "☕", "🍵", "🧋", "🍺", "🥤"] },
  { name: "활동", emojis: ["⚽", "🏀", "🏈", "⚾", "🎾", "🏐", "🏓", "🏸", "⛳", "🎯", "🎮", "🎲", "🧩", "🎨", "🎬", "🎤", "🎧", "🎸", "🎹", "🏆", "🥇", "🎉", "🎊", "🎁", "🎈"] },
  { name: "여행 및 장소", emojis: ["🚗", "🚕", "🚌", "🚚", "🚲", "🛵", "✈️", "🚀", "🚢", "🚉", "🏠", "🏡", "🏢", "🏪", "🏫", "🏥", "🏦", "🏭", "⛺", "🗺️", "🗼", "🏝️", "⛰️", "🌋"] },
  { name: "사물", emojis: ["📱", "💻", "⌨️", "🖨️", "📷", "📺", "⏰", "💡", "🔋", "🔑", "🔒", "🛒", "💰", "💳", "🧾", "📈", "📉", "📊", "📌", "📎", "✏️", "📝", "📅", "📦", "✉️", "📮", "📚", "🔍"] },
  { name: "기호", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "💯", "💢", "💥", "💫", "💦", "💨", "✅", "☑️", "✔️", "❌", "⭕", "❗", "❓", "‼️", "⚠️", "🚫", "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪", "➕", "➖", "➡️", "⬅️", "⬆️", "⬇️", "🔄", "🆗", "🆕", "🔝"] },
  { name: "깃발", emojis: ["🇰🇷", "🇺🇸", "🇯🇵", "🇨🇳", "🇬🇧", "🇫🇷", "🇩🇪", "🇻🇳", "🇹🇭", "🏁", "🚩", "🏳️"] },
];
export const TALK_MORE_EMOJIS: readonly string[] = TALK_EMOJI_GROUPS.flatMap((group) => group.emojis);
export type TalkReaction = { emoji: string; part: number; actor: "user" | "assistant"; at: number };

const EMOJI = /^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;
export const isReactionEmoji = (value: unknown): value is string => typeof value === "string" && value.length <= 16 && (EMOJI.test(value) || /^\p{Regional_Indicator}{2}$/u.test(value));

/** 반응 하나를 적는다 — 같은 말풍선(part)에 있던 같은 쪽(손님 · AI) 반응은 바꾼다 */
export function react(message: TalkMessage, part: number, emoji: string, at: number, actor: TalkReaction["actor"] = "user"): TalkMessage {
  if (!isReactionEmoji(emoji) || !Number.isInteger(part) || part < 0 || part > 50) return message;
  const kept = (message.reactions ?? []).filter((item) => !(item.actor === actor && item.part === part));
  return { ...message, reactions: [...kept, { emoji, part, actor, at }] };
}
/** 내 반응 떼기 — 반응 알약을 누르면 */
export function unreact(message: TalkMessage, part: number, actor: TalkReaction["actor"] = "user"): TalkMessage {
  const kept = (message.reactions ?? []).filter((item) => !(item.actor === actor && item.part === part));
  return kept.length === (message.reactions ?? []).length ? message : { ...message, reactions: kept };
}

/** 저장소에서 읽은 반응 — 모양이 맞는 것만 */
export function cleanReactions(raw: unknown): TalkReaction[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): TalkReaction[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    return isReactionEmoji(row.emoji) && typeof row.part === "number" && Number.isInteger(row.part) && row.part >= 0 && row.part <= 50 && (row.actor === "user" || row.actor === "assistant") && typeof row.at === "number" ? [{ emoji: row.emoji, part: row.part, actor: row.actor, at: row.at }] : [];
  }).slice(0, 20);
}
