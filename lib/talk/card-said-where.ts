import raw from "../../data/talk/card-said-where.json";
import repeatRaw from "../../data/talk/repeat-blocks.json";
import type { TalkCard } from "./protocol";
import { cardPlaces } from "./result-cards";

/*
 * 카드가 어디 있는지 말하는 문장은 맞아야 한다 — 모든 카드 한 곳(엔진 확정 답 lib/talk/engine.ts close · 낱말은 data/talk/card-said-where.json).
 * 2026-12-13 운영(iOS 앱, #906 배포 뒤): 예전 서류 카드가 있는 대화에서 "카페 영업신고 서류 챙겨 줘" →
 *   "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요. 서류는 5개이고, …" · "카드에서 이미 가지고 있는 서류는 …" · "카드를 새로 띄웠어요. …" 뒤에 새 서류 카드가 글 아래에.
 *   첫 문장은 카드가 '위에 · 이미' 있다고 하고 셋째는 '새로 띄웠다'고 했다 — 서로 어긋나고 첫 문장은 방향이 틀렸다.
 *   계획서 카드만 이 규칙이 있었다(lib/talk/plan-optional.ts settle · #903) — 다른 카드를 낸 차례의 글은 아무도 보지 않았다.
 * 엔진이 이 차례에 나간 카드(도구 · 차례 끝 보장이 context.emit 으로 낸 모든 카드)와 그 자리(lib/talk/result-cards.ts cardPlaces — 화면과 같은 판정)를 넘긴다. 문장마다:
 *   ① 가리키는 카드 — '카드' 바로 앞 종류 이름(서류 카드 · 계획서 카드), 없으면 문장 주제(서류는 · 가격은 …), 없으면 그 카드에만 있는 동작 말(서류 카드 '있어요' · 서명 · 비교 · 가장 싼 곳 — 표 acts),
 *      그것도 없으면 대화(이 차례 카드 + 앞 대화 기록)에 카드 종류가 딱 하나일 때 그 종류. 하나로 못 정하면 자리 말을 고치지 않는다 — 틀렸을 수 있는 자리 말이면 문장을 뺀다(엉뚱한 카드로 안내하지 않게).
 *      '카드 매출 · 신용카드 · 카드 결제 · 카드로 결제 · 계산 · 내다'는 화면 카드가 아니다(notCard).
 *   ② 이 차례에 그 카드가 있다 — 그 카드가 모두 이 문장 아래에 그려지는데 '위에 · 앞에서 · 이미 · 아까 띄운 카드'라고 하면 틀린 말.
 *      카드가 문장보다 위에 그려지면(맡긴 일의 결과 표 · 가격 비교 첫 줄 아래 카드 뒤의 글) '위 카드'는 맞는 말 — 그대로.
 *      위쪽 말과 아래쪽 말을 함께 쓴 문장은 두 카드를 가르는 말 — 그대로. '카드' 낱말 없는 '서류는 위에 정리했어요 · 담았어요'도 자리 말 문장이다.
 *      같은 종류 카드가 앞 대화(위)에도 있으면 '위 · 앞에서'는 그 카드를 가리키는 맞는 말일 수 있다 — 그대로. 자리 말이 걸린 마디의 끝말이 담았다는 동작(정리해 두었어요 · 담았고 · 정리해 두었으니)이고
 *      옛것 · 새것을 가르는 말(예전 · 지난번 · 원래 · 새 · 이번)이 없을 때만 틀린 말로 본다.
 *      고치기: 카드가 어디 있는지만 말한 문장(한 마디 — 쉼표 · '…고' 같은 이음 없음 · 끝말이 '띄웠어요 · 정리해 두었어요 · 카드에 있어요')은 뺀다 — 그 문장이 말하는 것은 이 차례 카드가 그대로 보인다.
 *        다른 말이 든 문장(사실을 이은 문장 · '눌러 주세요' 같은 부탁)은 한 글자도 버리지 않고 자리 말만 '아래'로 — 정보를 버리는 것이 조금 어색한 문장보다 나쁘다.
 *   ③ 이 차례에 그 카드가 없다 — '새로 · 방금 띄웠어요 · 카드에 정리했어요 · 카드를 띄울게요'(지금 냈다는 말)는 틀린 말이라 뺀다(조건 · 나중 말이 붙은 다음 약속 '알려 주시면 …'은 그대로).
 *      자리만 '아래'라고 한 문장('아래 카드에서 … 눌러 주세요')은 앞 대화(기기가 보낸 기록의 카드 줄 — historyCardKinds)에 같은 종류 카드가 있으면 그 카드가 위에 있다 —
 *        카드가 어디 있는지만 말한 문장이 아니면 자리 말만 '위'로 고쳐 남긴다(손님이 할 일을 알려 주는 말은 사라지지 않는다). 앞 대화에 그 종류 카드가 없으면 뺀다. 이름 없는 '카드'는 앞 대화의 어떤 카드든.
 *      '앞에서 · 위에 띄운 카드'는 예전 카드를 가리키는 맞는 말일 수 있다 — 그대로(계획서 카드는 #903 규칙이 더 엄하다: 이 차례에 없으면 가리키는 문장을 뺀다).
 *   ④ 빼서 글이 비면 한 줄 — 카드를 낸 차례: 그 카드의 표 줄(계획서) → 도구가 쓴 한 줄(turn.say — 말 먼저 줄) → 표의 기본 줄 / 카드가 없는 차례: 도구가 쓴 한 줄 → 표의 줄.
 * 번호 · 줄표 목록 줄은 건드리지 않는다(번호가 어긋나지 않게 — lib/talk/repeat-blocks.ts 와 같은 줄 표). 바뀐 것이 없으면 같은 글.
 * 규칙 시험: scripts/rule-card-said-where.test.ts(이 규칙) · scripts/rule-plan-card-this-turn.test.ts(계획서 카드 — earlier · shown 을 같이 쓴다)
 */
type Kind = { names: string[]; cards: string[]; acts: string[] };
type Table = {
  earlier: string; shown: string; earlierMore: string; notCard: string; card: string; nameBefore: string; topic: string;
  shownBare: string; aboveAdn: string; aboveNear: string; abovePred: string; abovePlace: string; later: string; madeVerb: string; madeTail: string; madeClause: string; aboveMade: string; belowWord: string; oldWords: string; newWords: string; belowNear: string; belowAdn: string; belowNow: string; nowPred: string; past: string; will: string; pureEnd: string; joiner: string;
  fix: { adn: string; pred: string; aboveNear: string; aboveAdn: string }; kinds: Record<string, Kind>;
  history: { heads: Array<[string, string]>; shown: string; acts: Record<string, string> }; lead: { cards: Record<string, string>; card: string; noCard: string };
};
const TABLE = raw as unknown as Table;
const REPEAT = (repeatRaw as unknown as { sentences: { condition: string; list: string } }).sentences;

/** 카드 자리 낱말(앞에서 · 위에 · 이미 …) · 보였다는 낱말(띄 · 보여 드 …) — 계획서 카드 규칙(lib/talk/plan-optional.ts)도 이것을 쓴다 */
export const CARD_EARLIER = new RegExp(TABLE.earlier);
export const CARD_SHOWN = new RegExp(TABLE.shown);

const flat = (name: string) => name.replace(/\s+/g, "");
/** 이름 → 종류 줄 · 카드 열쇠(kind · result 는 result:what) → 종류 줄 */
const KIND_OF_NAME = new Map(Object.entries(TABLE.kinds).flatMap(([kind, row]) => row.names.map((name) => [flat(name), kind] as const)));
const KIND_OF_CARD = new Map(Object.entries(TABLE.kinds).flatMap(([kind, row]) => row.cards.map((key) => [key, kind] as const)));
const cardKey = (card: TalkCard) => (card.kind === "result" ? `result:${card.what}` : card.kind);
const kindOfCard = (card: TalkCard) => KIND_OF_CARD.get(cardKey(card)) ?? cardKey(card);
/** 카드의 종류 줄 열쇠(표 kinds) — 규칙 시험이 기록 줄 읽기를 맞춰 본다 */
export const cardGroup = kindOfCard;
/** 그 카드에만 있는 동작 말(서류 카드 '있어요' · 서명 · 비교 · 가장 싼 곳) → 종류 */
const ACTS = Object.entries(TABLE.kinds).flatMap(([kind, row]) => row.acts.map((word) => [new RegExp(word), kind] as const));
const NAMES = [...KIND_OF_NAME.keys()].sort((a, b) => b.length - a.length).map((name) => [...name].join("\\s*")).join("|");
const fill = (pattern: string) => pattern
  .replace(/\{card\}/g, TABLE.card).replace(/\{names\}/g, NAMES).replace(/\{madeVerb\}/g, TABLE.madeVerb).replace(/\{madeTail\}/g, TABLE.madeTail)
  .replace(/\{before\}/g, `${TABLE.earlier}|${TABLE.earlierMore}`).replace(/\{shown\}/g, TABLE.shown);
const re = (pattern: string, flags = "") => new RegExp(fill(pattern), flags);
const NOT_CARD = re(TABLE.notCard, "g"), NAME_BEFORE = re(TABLE.nameBefore), TOPIC = re(TABLE.topic, "g");
const ABOVE_ADN = re(TABLE.aboveAdn, "g"), ABOVE_NEAR = re(TABLE.aboveNear, "g"), ABOVE_PRED = re(TABLE.abovePred, "g"), ABOVE_PLACE = re(TABLE.abovePlace, "g");
const BELOW_NEAR = re(TABLE.belowNear, "g"), BELOW_ADN = re(TABLE.belowAdn, "g"), BELOW_NOW = re(TABLE.belowNow);
const SHOWN_BARE = re(TABLE.shownBare), NOW_PRED = re(TABLE.nowPred), PAST = re(TABLE.past), WILL = re(TABLE.will), LATER = re(TABLE.later), PURE_END = re(TABLE.pureEnd), JOINER = re(TABLE.joiner);
const MADE_CLAUSE = re(TABLE.madeClause), ABOVE_MADE = re(TABLE.aboveMade, "g"), BELOW_WORD = re(TABLE.belowWord), OLD_WORDS = re(TABLE.oldWords), NEW_WORDS = re(TABLE.newWords);
const CONDITION = new RegExp(REPEAT.condition), LIST_LINE = new RegExp(REPEAT.list);
/** 화면 카드가 아닌 '카드'(카드 매출 · 신용카드 …) 자리에 놓는 글자 — 고친 뒤 원래 글로 되돌린다 */
const HOLE = "\u0000";

/** 문장이 가리키는 카드 종류 — '카드' 바로 앞 이름, 없으면 문장 주제. 둘 다 없으면 null(이름 없는 카드) */
function kindsOf(sentence: string): Set<string> | null {
  const named = new Set<string>();
  for (const hit of sentence.matchAll(/카드/g)) {
    const name = sentence.slice(0, hit.index).match(NAME_BEFORE)?.groups?.name;
    if (name) named.add(KIND_OF_NAME.get(flat(name)) ?? "");
  }
  if (named.size) return named;
  for (const hit of sentence.matchAll(TOPIC)) named.add(KIND_OF_NAME.get(flat(hit.groups?.name ?? "")) ?? "");
  return named.size ? named : null;
}
/**
 * 문장이 가리키는 카드 종류 하나 — 종류 낱말 · 주제(kindsOf), 없으면 그 카드에만 있는 동작 말(acts), 그것도 없으면 대화(이 차례 카드 + 앞 대화 기록)에 카드 종류가 딱 하나일 때 그 종류.
 * 여러 종류를 가리키거나 하나로 못 정하면 null — 자리 말을 고치지 않는다(엉뚱한 카드로 안내하지 않게)
 */
function pointedKind(sentence: string, cards: readonly TalkCard[], earlier: Set<string>): string | null {
  const said = kindsOf(sentence) ?? (() => { const acted = new Set(ACTS.filter(([word]) => word.test(sentence)).map(([, kind]) => kind)); return acted.size ? acted : null; })();
  if (said) return said.size === 1 ? [...said][0]! : null;
  const all = new Set([...cards.map(kindOfCard), ...earlier]);
  return all.size === 1 ? [...all][0]! : null;
}
const test = (pattern: RegExp, text: string) => { pattern.lastIndex = 0; const hit = pattern.test(text); pattern.lastIndex = 0; return hit; };
/** '위에 · 앞에서 · 이미 띄운 카드' · '위 카드' · '카드는 앞에서 띄웠어요' · '지난번 카드로 정리했어요' · '카드는 위에 있어요' · '서류는 위에 정리했어요' */
const ABOVE_ALL = [ABOVE_ADN, ABOVE_NEAR, ABOVE_PRED, ABOVE_PLACE, ABOVE_MADE];
const saysAbove = (sentence: string) => ABOVE_ALL.some((pattern) => test(pattern, sentence));
/** 자리 말이 걸린 마디의 끝말이 만들기 · 보이기 동작(정리해 두었어요 · 담았고 · 정리해 두었으니 · 띄웠는데) — 이 차례가 그 카드에 담았다는 말 */
const madeWhere = (sentence: string) => ABOVE_ALL.some((pattern) => [...sentence.matchAll(new RegExp(pattern.source, "g"))].some((hit) => MADE_CLAUSE.test(sentence.slice(hit.index))));
/** '새로 띄웠어요' · '카드에 정리했어요' · '카드를 띄울게요'(조건 · 나중 말이 붙은 다음 약속은 아니다) — 이 차례에 카드를 냈다는 말 */
const saysShownNow = (sentence: string) => BELOW_NOW.test(sentence) || NOW_PRED.test(sentence) || PAST.test(sentence) || (WILL.test(sentence) && !CONDITION.test(sentence) && !LATER.test(sentence));
/** '아래 카드' · '아래에 있는 카드' — 자리만 아래라고 한 말 */
const saysBelow = (sentence: string) => test(BELOW_NEAR, sentence) || test(BELOW_ADN, sentence);
/** 카드가 어디 있는지만 말한 문장 — 이음 없는 한 마디 + 보였다 · 있다 끝말 */
const onlySaysWhere = (sentence: string) => !JOINER.test(sentence) && PURE_END.test(sentence.trim());
/** 자리 말만 '아래'로 — 다른 글자는 그대로 */
const moveBelow = (sentence: string) => sentence
  .replace(ABOVE_ADN, (...args) => `${TABLE.fix.adn}${(args.at(-1) as { card: string }).card}`)
  .replace(ABOVE_NEAR, (...args) => { const groups = args.at(-1) as { lead: string; card: string }; return `${groups.lead}${TABLE.fix.adn}${groups.card}`; })
  .replace(ABOVE_PRED, (...args) => `${TABLE.fix.pred}${(args.at(-1) as { rest: string }).rest}`)
  .replace(ABOVE_PLACE, (...args) => { const groups = args.at(-1) as { card: string; topic: string; rest: string }; return `${groups.card}${groups.topic} ${TABLE.fix.pred}${groups.rest}`; })
  .replace(ABOVE_MADE, (...args) => `${TABLE.fix.pred}${(args.at(-1) as { rest: string }).rest}`)
  .replace(/[ \t]{2,}/g, " ");
/** 자리 말만 '위'로 — 앞 대화의 카드를 가리킨다(다른 글자는 그대로) */
const moveAbove = (sentence: string) => sentence
  .replace(BELOW_ADN, (...args) => { const groups = args.at(-1) as { verb: string; card: string }; return `${TABLE.fix.aboveAdn}${groups.verb} ${groups.card}`; })
  .replace(BELOW_NEAR, (...args) => { const groups = args.at(-1) as { lead: string; card: string }; return `${groups.lead}${TABLE.fix.aboveNear}${groups.card}`; })
  .replace(/[ \t]{2,}/g, " ");

const HISTORY_SHOWN = new RegExp(TABLE.history.shown);
/**
 * 앞 대화에 있던 카드 종류(표 kinds 의 열쇠) — 기기가 보내는 기록(lib/talk/storage.ts talkHistory)의 AI 차례 카드 줄에서 읽는다. 종류를 모르는 결과물은 ''(이름 없는 카드).
 * 기록은 글뿐이다(TalkHistoryTurn = 역할 + 글) — 카드는 talkHistory 가 줄마다 '(… 카드: …)' 머리로 적어 보낸다. 머리 표: data/talk/card-said-where.json history
 */
export function historyCardKinds(history: ReadonlyArray<{ role: string; text: string }>): Set<string> {
  const kinds = new Set<string>();
  for (const turn of history) {
    if (turn.role !== "assistant") continue;
    for (const raw of turn.text.split("\n")) {
      const line = raw.trim();
      if (!line.startsWith("(")) continue;
      const head = TABLE.history.heads.find(([mark]) => line.startsWith(mark));
      if (head) { kinds.add(head[1]); continue; }
      const shown = line.match(HISTORY_SHOWN)?.groups;
      if (!shown) continue;
      const act = TABLE.history.acts[shown.act];
      kinds.add(act ?? kindsOf(`${shown.title} 카드`)?.values().next().value ?? "");
    }
  }
  return kinds;
}

type Verdict = { keep: true } | { drop: true } | { text: string };
function judge(sentence: string, at: number, cards: readonly TalkCard[], places: Map<TalkCard, number>, earlier: Set<string>): Verdict {
  const holes: string[] = [];
  const scrub = sentence.replace(NOT_CARD, (word) => { holes.push(word); return HOLE; });
  const restore = (text: string) => text.replace(new RegExp(HOLE, "g"), () => holes.shift() ?? "");
  // '카드' 낱말 없이 '서류는 앞에서 이미 띄워 드렸어요' — 주제가 카드 종류이고 '띄우다'(이 앱에서 카드를 내는 말)일 때만 카드 문장으로 본다
  const bare = !scrub.includes("카드");
  if (bare && !SHOWN_BARE.test(scrub) && !test(ABOVE_MADE, scrub)) return { keep: true };
  if (bare && !kindsOf(scrub)) return { keep: true };
  const kind = pointedKind(scrub, cards, earlier);
  const below = (card: TalkCard) => (places.get(card) ?? Number.POSITIVE_INFINITY) > at;
  const here = kind === null ? [] : cards.filter((card) => kindOfCard(card) === kind);
  if (saysAbove(scrub)) {
    // 위쪽 말과 아래쪽 말을 함께 쓴 문장('위 카드에서 표시한 건 … 아래 카드에 담았어요') — 두 카드를 가르는 말: 고치지 않는다
    if (BELOW_WORD.test(scrub)) return { keep: true };
    // 하나로 못 정함 — 이 차례 카드가 이 문장 아래에 있으면 '위 · 앞'이 틀렸을 수 있다: 엉뚱한 카드로 고치지 않고 뺀다. 이 차례 카드가 없거나 모두 위면 그대로(예전 · 위 카드)
    // 다만 옛것을 가리키는 말(예전 · 지난번 · 원래 …)이 있고 앞 대화에 카드가 있으면 예전 카드를 가리키는 맞는 말 — 그대로
    if (kind === null) return cards.some(below) && !(earlier.size && OLD_WORDS.test(scrub)) ? { drop: true } : { keep: true };
    // ② 이 차례에 그 카드가 있고 모두 이 문장 아래 — '위 · 앞 · 이미'가 틀린 말: 어디 있는지만 말한 문장은 빼고, 아니면 자리 말만 '아래'로
    if (!here.length || !here.every(below)) return { keep: true };
    // 같은 종류 카드가 앞 대화(위)에도 있다 — '위 · 앞에서'는 실제로 위에 있는 그 카드를 가리킬 수 있어 맞는 말. 자리 말이 걸린 마디의 끝말이 담았다는 동작(정리해 두었어요 · 담았고 · 정리해 두었으니)이고
    // 옛것 · 새것을 가르는 말(예전 · 지난번 · 원래 · 새 · 이번)이 없을 때만 틀린 말(2026-12-13 운영 '카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요')
    if (earlier.has(kind) && (!madeWhere(scrub) || OLD_WORDS.test(scrub) || NEW_WORDS.test(scrub))) return { keep: true };
    return onlySaysWhere(scrub) ? { drop: true } : { text: restore(moveBelow(scrub)) };
  }
  if (here.length) return { keep: true };
  // ③ 이 차례에 그 카드가 없다(또는 하나로 못 정함) — '새로 · 방금 띄웠어요 · 띄울게요'(지금 냈다는 말)는 뺀다. 못 정해도 이 차례에 카드가 있으면 맞는 말일 수 있다 — 그대로
  if (saysShownNow(scrub)) return kind === null && cards.length ? { keep: true } : { drop: true };
  if (!saysBelow(scrub)) return { keep: true };
  // 자리만 '아래'라고 한 문장 — 못 정하면 이 차례 카드가 이 문장 아래에 있을 때만 그대로, 아니면 뺀다.
  // 정해졌는데 이 차례에 없으면 앞 대화에 그 종류 카드가 있을 때만 그 카드(위)를 가리킨다: 할 일을 알려 주는 말이면 자리 말만 '위'로, 없으면 뺀다
  if (kind === null) return cards.some(below) ? { keep: true } : { drop: true };
  if (!earlier.has(kind) || onlySaysWhere(scrub)) return { drop: true };
  return { text: restore(moveAbove(scrub)) };
}

/** 그 카드를 낸 차례의 글이 비었을 때 한 줄 — 표의 그 카드 줄, 없으면 기본 줄(카드 열쇠: kind · result 는 result:what) */
export const cardLead = (key: string): string => TABLE.lead.cards[key] ?? TABLE.lead.card;

/** 빼서 글이 비었을 때의 한 줄 — 카드를 낸 차례: 그 카드의 표 줄 → 도구가 쓴 한 줄 → 표의 기본 줄 / 없는 차례: 도구가 쓴 한 줄 → 표의 줄 */
function emptyLine(cards: readonly TalkCard[], say: readonly string[]): string {
  const said = [...new Set(say.map((line) => line.trim()).filter(Boolean))].join(" ");
  if (!cards.length) return said || TABLE.lead.noCard;
  return cards.map((card) => TABLE.lead.cards[cardKey(card)]).find(Boolean) ?? (said || TABLE.lead.card);
}

/**
 * 한 차례 확정 답에서 카드 자리가 틀린 문장을 빼거나 자리 말만 고친다 — 바뀐 것이 없으면 같은 글.
 * cards: 이 차례에 나간 카드(나간 차례대로) · say: 도구가 이 차례에 쓴 한 줄들(엔진 turn.say — 말 먼저 줄)
 * history: 기기가 보낸 앞 대화(엔진 input.history) — 이 차례에 없는 카드를 '아래 카드'라고 한 문장을 '위'로 고칠지(앞 대화에 그 종류 카드가 있다) 뺄지 정한다
 * owned: 뒤의 더 좁은 규칙이 맡는 문장(엔진이 정한다 — 서명 카드 없는 차례의 서명 약속은 lib/integrations/sign-follow.ts 가 빼고 필요한 한 문장을 붙인다) — 그대로 둔다
 */
export function cardSaidWhere(text: string, turn: { cards: readonly TalkCard[]; say?: readonly string[]; history?: ReadonlyArray<{ role: string; text: string }>; owned?: (sentence: string) => boolean }): string {
  const cardTalk = (part: string) => part.includes("카드") || SHOWN_BARE.test(part) || test(ABOVE_MADE, part);
  if (!text.trim() || !cardTalk(text)) return text;
  const places = cardPlaces(turn.cards, text), earlier = historyCardKinds(turn.history ?? []);
  let changed = false, offset = 0;
  const lines = text.split("\n").map((line) => {
    const start = offset;
    offset += line.length + 1;
    if (!line.trim() || LIST_LINE.test(line) || !cardTalk(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const body = line.slice(lead.length);
    let cursor = 0, lineChanged = false;
    const kept = body.split(/(?<=[.!?。])\s+/).flatMap((sentence) => {
      const at = start + lead.length + body.indexOf(sentence, cursor);
      cursor = body.indexOf(sentence, cursor) + sentence.length;
      if (turn.owned?.(sentence)) return [sentence];
      const verdict = judge(sentence, at, turn.cards, places, earlier);
      if ("keep" in verdict) return [sentence];
      lineChanged = true;
      return "drop" in verdict ? [] : [verdict.text];
    });
    if (!lineChanged) return line;
    changed = true;
    return kept.length ? `${lead}${kept.join(" ")}` : null;
  });
  if (!changed) return text;
  const out = lines.filter((line): line is string => line !== null).join("\n").replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").replace(/^\s*\n|\n\s*$/g, "").trim();
  return out || emptyLine(turn.cards, turn.say ?? []);
}
