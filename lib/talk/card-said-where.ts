import raw from "../../data/talk/card-said-where.json";
import repeatRaw from "../../data/talk/repeat-blocks.json";
import { TALK_LIMITS } from "./config";
import { historyTurnCut } from "./history-text";
import type { TalkCard } from "./protocol";
import { cardPlaces } from "./result-cards";
import { DROP_ASIDE, editSentences } from "./sentences";

/*
 * 카드가 어디 있는지 말하는 문장은 맞아야 한다 — 모든 카드 한 곳(엔진 확정 답 lib/talk/engine.ts close · 낱말은 data/talk/card-said-where.json).
 * 2026-12-13 운영(iOS 앱, #906 배포 뒤): 예전 서류 카드가 있는 대화에서 "카페 영업신고 서류 챙겨 줘" →
 *   "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요. 서류는 5개이고, …" · "카드에서 이미 가지고 있는 서류는 …" · "카드를 새로 띄웠어요. …" 뒤에 새 서류 카드가 글 아래에.
 *   첫 문장은 카드가 '위에 · 이미' 있다고 하고 셋째는 '새로 띄웠다'고 했다 — 서로 어긋나고 첫 문장은 방향이 틀렸다.
 *   계획서 카드만 이 규칙이 있었다(lib/talk/plan-optional.ts settle · #903) — 다른 카드를 낸 차례의 글은 아무도 보지 않았다.
 * 판정 뼈대 하나(독립 대조 4차 뒤 2026-12-14 — 낱말 꼴을 더하는 대신 '자리가 정해지는가'로 가른다). 문장마다:
 *   ① 후보 카드 — 문장이 가리키는 종류(카드 바로 앞 이름 · 주제 '서류는' · 자리 말 바로 앞 낱말 '서류를 · 서류가 · 서류도 위에' · 그 카드에만 있는 동작 말)의 카드.
 *      이름이 없으면 이 차례 카드 + 앞 대화(기기가 보낸 기록의 카드 줄 — historyCardKinds) 카드 전부. 앞 대화 카드는 위,
 *      이 차례 카드는 화면과 같은 자리 판정(lib/talk/result-cards.ts cardPlaces — 결과 표 · 첫 줄 아래 카드는 글 위일 수 있다)으로 위 · 아래.
 *   ② 문장이 말하는 자리 — 같은 꼴(shapes)을 위 · 아래 두 낱말 묶음(place)으로 읽는다. 위쪽 말과 아래쪽 말을 함께 쓰면 두 카드를 가르는 말 — 그대로.
 *      자리 말 없이 '새로 · 방금 띄웠어요 · 카드에 정리했어요 · 띄울게요'는 이 차례에 냈다는 말 — 이 차례 후보가 없으면 뺀다(조건 · 나중 말이 붙은 약속은 그대로).
 *   ③ 후보가 없으면 그 문장은 사실이 아니다 — 뺀다. 후보가 모두 한 자리면 자리가 정해진다 — 문장의 자리 말이 다르면 그 자리로 고친다.
 *      후보가 위 · 아래로 갈리면 자리를 못 정한다 — 그대로(main 보다 나빠지지 않게). 하나 예외: 자리 말이 걸린 마디의 끝말이 이 차례가 담았다는 동작
 *      (정리해 두었어요 · 담았고 · 정리해 두었으니)이고 옛것 · 새것을 가르는 말(예전 · 지난번 · 원래 · 새 · 이번)이 없으면 이 차례 후보만 본다(2026-12-13 운영 문장).
 *   ④ 고치기는 자리 낱말만 — 공간 말은 같은 조사의 맞은편 말(위에 → 아래에 · 위의 → 아래의 · 위쪽 → 아래쪽), 때 말(앞에서 · 앞서 · 아까 · 이미 + 바로 뒤 이미)은 '아래에'(뒤가 카드면 '아래').
 *      자리 구절 · 카드 낱말 · 문장 첫 종류 구절 · 담았다 · 있다는 끝말 · 조사를 걷어 내고 남는 말(숫자 · 다른 명사 · '예요')이 없을 때만 문장을 뺀다 — 사실은 사라지지 않는다.
 *   ⑤ 빼서 글이 비면 한 줄 — 카드를 낸 차례: 그 카드의 표 줄(계획서) → 도구가 쓴 한 줄(turn.say — 말 먼저 줄) → 표의 기본 줄 / 카드가 없는 차례: 도구가 쓴 한 줄 → 표의 줄.
 *   ⑥ 조건 · 나중 말이 붙은 약속('지역을 알려 주시면 아래에 카드로 정리해 드릴게요' · '원하시면 아래 카드에 정리해 드릴게요')은 지금 있는 카드에 대한 말이 아니다 — 자리 말이 있어도 그대로.
 *      다만 자리 말이 걸린 마디가 이미 담았다는 끝말('…에 정리해 두었으니, … 있으면')이면 지금 카드에 대한 말이라 판정한다(독립 대조 5차).
 *   ⑦ 기록은 최근 차례만 실린다(lib/talk/config.ts TALK_LIMITS.historyTurns — 기기 · 서버 · 엔진이 같은 값으로 자른다). 기록이 그만큼 차면 더 오래된 카드가 잘렸을 수 있다 —
 *      위쪽 후보 '없음'은 모름: 알려진 후보가 없으면 그대로, 알려진 후보가 모두 아래여도 위에 모르는 카드가 있을 수 있어 갈린 것으로 본다(담았다는 끝말 예외는 그대로).
 *      한 차례 글은 카드 줄을 남기고 가운데를 줄인다(lib/talk/history-text.ts clipHistoryText — 서비스 · 엔진 · 모델이 같은 기록). 그래도 카드 줄을 잃었을 수 있는 차례
 *      (글 상한에 닿았는데 줄인 표시가 없음 — historyTurnCut)가 있으면 같은 까닭으로 위쪽 '없음'은 모름(독립 대조 6차).
 *   '카드 매출 · 신용카드 · 카드로 결제 · 카드 한도 · 카드 대신'은 화면 카드가 아니다(notCard). '카드' 낱말이 없으면 종류 이름 + 띄우다 · 위에 정리했어요 · 위에 있어요 꼴일 때만 카드 문장.
 * 번호 · 줄표 목록 줄은 건드리지 않는다(번호가 어긋나지 않게 — lib/talk/repeat-blocks.ts 와 같은 줄 표). 바뀐 것이 없으면 같은 글.
 * 규칙 시험: scripts/rule-card-said-where.test.ts(이 규칙) · scripts/rule-plan-card-this-turn.test.ts(계획서 카드 — earlier · shown 을 같이 쓴다)
 */
type Kind = { names: string[]; cards: string[]; acts: string[] };
type Place = { where: string; near: string; at: string };
type Table = {
  earlier: string; shown: string; earlierMore: string; shownBare: string; notCard: string; card: string; nameBefore: string; topic: string; argument: string; subject: string;
  place: { above: Place; below: Place }; shapes: Record<string, string>; exists: string; shownFinal: string; now: { adn: string; pred: string };
  past: string; will: string; later: string; madeVerb: string; madeTail: string; madeClause: string; predicate: string; filler: string;
  belowWord: string; oldWords: string; newWords: string; swap: Record<string, string>; time: string; fix: { timeVerb: string; timeCard: string };
  kinds: Record<string, Kind>; history: { heads: Array<[string, string]>; shown: string; acts: Record<string, string> }; lead: { cards: Record<string, string>; card: string; noCard: string };
};
const TABLE = raw as unknown as Table;
const REPEAT = (repeatRaw as unknown as { sentences: { condition: string } }).sentences;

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
const BASE: Record<string, string> = {
  card: TABLE.card, names: NAMES, madeVerb: TABLE.madeVerb, madeTail: TABLE.madeTail, before: `${TABLE.earlier}|${TABLE.earlierMore}`,
  shown: TABLE.shown, exists: TABLE.exists, shownFinal: TABLE.shownFinal,
  places: [TABLE.place.above, TABLE.place.below].flatMap((place) => [place.where, place.near, place.at]).join("|"),
};
/** 표의 {이름} 자리를 채운다 — 채운 글에 또 {이름}이 있으면 한 번 더(정규식 {0,2} 같은 수는 건드리지 않는다) */
const fill = (pattern: string, words: Record<string, string> = {}) => {
  const all = { ...BASE, ...words };
  let out = pattern;
  for (let round = 0; round < 6 && /\{[a-zA-Z]+\}/.test(out); round += 1) out = out.replace(/\{([a-zA-Z]+)\}/g, (hole, key: string) => all[key] ?? hole);
  return out;
};
const re = (pattern: string, flags = "", words: Record<string, string> = {}) => new RegExp(fill(pattern, words), flags);
const NOT_CARD = re(TABLE.notCard, "g"), NAME_BEFORE = re(TABLE.nameBefore), TOPIC = re(TABLE.topic, "g"), ARGUMENT = re(TABLE.argument, "g"), SUBJECT = re(TABLE.subject);
const SHOWN_BARE = re(TABLE.shownBare), NOW_ADN = re(TABLE.now.adn), NOW_PRED = re(TABLE.now.pred), PAST = re(TABLE.past), WILL = re(TABLE.will), LATER = re(TABLE.later);
const MADE_CLAUSE = re(TABLE.madeClause), BELOW_WORD = re(TABLE.belowWord), OLD_WORDS = re(TABLE.oldWords), NEW_WORDS = re(TABLE.newWords);
const CARD_ALL = re(TABLE.card, "g"), PREDICATE = re(TABLE.predicate, "g"), FILLER = new RegExp(TABLE.filler), TIME = new RegExp(TABLE.time), CARD_NEXT = re("^\\s*{card}");
const CONDITION = new RegExp(REPEAT.condition);
/** 화면 카드가 아닌 '카드'(카드 매출 · 신용카드 …) 자리에 놓는 글자 — 고친 뒤 원래 글로 되돌린다 */
const HOLE = "\u0000";

/** 자리 — 위(앞 대화 · 글보다 위에 그려진 카드) · 아래(글보다 아래에 그려진 이 차례 카드) */
type Side = "above" | "below";
/** 자리를 말하는 꼴(shapes) 하나를 위 · 아래 낱말 묶음으로 — 꼴은 하나, 낱말 묶음만 둘. 모든 꼴은 자리 말(where)에서 시작한다 */
const shapesFor = (side: Side) => Object.entries(TABLE.shapes).map(([name, shape]) => [name, re(shape, "g", { ...TABLE.place[side] })] as const);
const SHAPES: Record<Side, ReadonlyArray<readonly [string, RegExp]>> = { above: shapesFor("above"), below: shapesFor("below") };
/** '카드' 낱말 없이도 카드 문장일 수 있는 꼴 — '서류는 위에 정리했어요' · '서류는 위에 있어요' */
const BARE_SHAPES = [...SHAPES.above, ...SHAPES.below].filter(([name]) => name === "made" || name === "bare").map(([, pattern]) => pattern);

const test = (pattern: RegExp, text: string) => { pattern.lastIndex = 0; const hit = pattern.test(text); pattern.lastIndex = 0; return hit; };

/** 문장이 가리키는 카드 종류 — '카드' 바로 앞 이름, 없으면 주제(서류는), 없으면 자리 말 바로 앞 낱말(서류를 · 서류가 · 서류도 위에). 다 없으면 null(이름 없는 카드) */
function kindsOf(sentence: string): Set<string> | null {
  const named = new Set<string>();
  for (const hit of sentence.matchAll(/카드/g)) {
    const name = sentence.slice(0, hit.index).match(NAME_BEFORE)?.groups?.name;
    if (name) named.add(KIND_OF_NAME.get(flat(name)) ?? "");
  }
  for (const pattern of [TOPIC, ARGUMENT]) {
    if (named.size) break;
    for (const hit of sentence.matchAll(pattern)) named.add(KIND_OF_NAME.get(flat(hit.groups?.name ?? "")) ?? "");
  }
  return named.size ? named : null;
}
/** 문장이 이름으로 가리키는 카드 종류 — 규칙 시험이 기록 줄 머리의 카드 이름을 맞춰 본다 */
export const kindsSaid = (sentence: string) => kindsOf(sentence);
/** 문장이 가리키는 종류들 — 종류 낱말 · 주제 · 자리 말 앞 낱말(kindsOf), 없으면 그 카드에만 있는 동작 말(acts). 다 없으면 null — 이름 없는 문장 */
function pointedKinds(sentence: string): Set<string> | null {
  const said = kindsOf(sentence);
  if (said) return said;
  const acted = new Set(ACTS.filter(([word]) => word.test(sentence)).map(([, kind]) => kind));
  return acted.size ? acted : null;
}

/** 후보 카드 하나 — 이 차례 카드인지 · 이 문장 아래에 그려지는지 */
type Candidate = { now: boolean; below: boolean };
/** 후보 — 가리킨 종류의 카드(이름 없으면 전부): 이 차례 카드는 화면 자리 판정으로 위 · 아래, 앞 대화 카드는 위 */
function candidatesOf(kinds: Set<string> | null, at: number, cards: readonly TalkCard[], places: Map<TalkCard, number>, earlier: Set<string>): Candidate[] {
  const pointed = (kind: string) => kinds === null || kinds.has(kind);
  return [
    ...cards.filter((card) => pointed(kindOfCard(card))).map((card) => ({ now: true, below: (places.get(card) ?? Number.POSITIVE_INFINITY) > at })),
    ...[...earlier].filter(pointed).map(() => ({ now: false, below: false })),
  ];
}
const split = (pool: readonly Candidate[]) => pool.some((one) => one.below) && pool.some((one) => !one.below);

/** 문장에서 자리를 말한 곳 — 꼴마다 자리 말(where)의 처음 · 끝과 꼴 전체의 끝 */
type Hit = { start: number; whereEnd: number; end: number };
const hitsOf = (side: Side, sentence: string): Hit[] => SHAPES[side].flatMap(([, pattern]) => [...sentence.matchAll(pattern)].map((hit) => ({ start: hit.index ?? 0, whereEnd: (hit.index ?? 0) + (hit.groups?.where ?? "").length, end: (hit.index ?? 0) + hit[0].length })));
/** 자리 말이 걸린 마디의 끝말이 만들기 · 보이기 동작(정리해 두었어요 · 담았고 · 정리해 두었으니 · 띄웠는데) — 이 차례가 그 카드에 담았다는 말 */
const madeWhere = (sentence: string, hits: readonly Hit[]) => hits.some((hit) => MADE_CLAUSE.test(sentence.slice(hit.start)));
/** '새로 띄웠어요' · '카드에 정리했어요' · '카드를 띄울게요'(조건 · 나중 말이 붙은 다음 약속은 아니다) — 이 차례에 카드를 냈다는 말 */
const saysShownNow = (sentence: string) => NOW_ADN.test(sentence) || NOW_PRED.test(sentence) || PAST.test(sentence) || (WILL.test(sentence) && !CONDITION.test(sentence) && !LATER.test(sentence));

/** 자리 낱말만 맞은편으로 — 공간 말은 같은 조사의 맞은편 말, 때 말(앞에서 · 앞서 · 아까 · 이미 + 바로 뒤 이미 · 미리)은 '아래에'(뒤가 카드면 '아래') */
function swapWord(word: string, toward: Side, next: string): string {
  const core = word.trim().replace(/(?<=\S)\s*(?:이미|미리)$/, "");
  if (toward === "below" && TIME.test(core)) return CARD_NEXT.test(next) ? TABLE.fix.timeCard : TABLE.fix.timeVerb;
  return TABLE.swap[flat(core)] ?? word;
}
function swapPlaces(sentence: string, hits: readonly Hit[], toward: Side): string {
  let out = "", cursor = 0;
  for (const hit of [...hits].sort((a, b) => a.start - b.start)) {
    if (hit.start < cursor || hit.whereEnd === hit.start) continue;
    out += sentence.slice(cursor, hit.start) + swapWord(sentence.slice(hit.start, hit.whereEnd), toward, sentence.slice(hit.whereEnd));
    cursor = hit.whereEnd;
  }
  return (out + sentence.slice(cursor)).replace(/[ \t]{2,}/g, " ");
}
/** 자리 구절 · 카드 낱말 · 문장 첫 종류 구절 · 담았다 · 있다는 끝말을 걷어 내고 조사 · 다 · 모두 말고 남는 말(숫자 · 다른 명사 · '예요')이 있나 — 있으면 빼지 않는다 */
function leavesFacts(sentence: string, hits: readonly Hit[]): boolean {
  const marked = new Array<boolean>(sentence.length).fill(false);
  const mark = (from: number, to: number) => { for (let at = from; at < to; at += 1) marked[at] = true; };
  const subject = sentence.match(SUBJECT);
  if (subject) mark(0, subject[0].length);
  for (const hit of hits) mark(hit.start, hit.end);
  for (const pattern of [CARD_ALL, PREDICATE]) for (const hit of sentence.matchAll(pattern)) mark(hit.index ?? 0, (hit.index ?? 0) + hit[0].length);
  return [...sentence].map((char, at) => (marked[at] ? "\n" : char)).join("").split("\n").some((run) => !FILLER.test(run));
}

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
const KEEP: Verdict = { keep: true }, DROP: Verdict = { drop: true };
function judge(sentence: string, at: number, cards: readonly TalkCard[], places: Map<TalkCard, number>, earlier: Set<string>, clipped: boolean): Verdict {
  const holes: string[] = [];
  const scrub = sentence.replace(NOT_CARD, (word) => { holes.push(word); return HOLE; });
  const restore = (text: string) => text.replace(new RegExp(HOLE, "g"), () => holes.shift() ?? "");
  // '카드' 낱말 없는 문장 — 종류 이름이 있고 '띄우다'(이 앱에서 카드를 내는 말) · '위에 정리했어요' · '위에 있어요' 꼴일 때만 카드 문장
  if (!scrub.includes("카드") && ((!SHOWN_BARE.test(scrub) && !BARE_SHAPES.some((pattern) => test(pattern, scrub))) || !kindsOf(scrub))) return KEEP;
  const above = hitsOf("above", scrub), below = hitsOf("below", scrub);
  const known = candidatesOf(pointedKinds(scrub), at, cards, places, earlier);
  // 자리 말 없이 '새로 띄웠어요 · 카드에 정리했어요 · 띄울게요' — 이 차례에 냈다는 말: 이 차례 후보가 없으면 틀린 말
  if (!above.length && !below.length) return saysShownNow(scrub) && !known.some((one) => one.now) ? DROP : KEEP;
  // ⑥ 조건 · 나중 말이 붙은 약속은 지금 있는 카드에 대한 말이 아니다 — 그대로. 자리 말이 걸린 마디가 이미 담았다는 끝말이면 지금 카드에 대한 말이라 판정한다
  if ((CONDITION.test(scrub) || LATER.test(scrub)) && !madeWhere(scrub, [...above, ...below])) return KEEP;
  const said: Side = above.length ? "above" : "below";
  // 위쪽 말과 아래쪽 말을 함께 쓴 문장('위 카드에서 표시한 건 … 아래 카드에 담았어요') — 두 카드를 가르는 말: 그대로
  if (said === "above" && BELOW_WORD.test(scrub)) return KEEP;
  // ③ 후보가 없으면 사실이 아니다 — ⑦ 다만 기록이 잘렸을 수 있으면 더 오래된 카드가 있을 수 있어 모름: 그대로
  if (!known.length) return clipped ? KEEP : DROP;
  // ⑦ 기록이 잘렸을 수 있으면 위에 모르는 카드가 하나 있을 수 있다 — 자리가 갈리는지 볼 때만 센다(이것만으로 고치지 않는다)
  const pool = clipped ? [...known, { now: false, below: false }] : known;
  // 후보가 위 · 아래로 갈리면 자리를 못 정한다 — 그대로. 예외: 이 차례가 담았다는 끝말이고 옛것 · 새것을 가르는 말이 없으면 이 차례 후보만 본다
  let settled = pool;
  if (split(settled)) {
    if (said !== "above" || !madeWhere(scrub, above) || OLD_WORDS.test(scrub) || NEW_WORDS.test(scrub)) return KEEP;
    settled = settled.filter((one) => one.now);
    if (split(settled)) return KEEP;
  }
  const truth: Side = settled[0]!.below ? "below" : "above";
  if (truth === said) return KEEP;
  // ④ 자리가 정해졌고 문장이 다르게 말한다 — 남는 사실이 있으면 자리 낱말만 고치고, 없으면(어디 있는지만 말함) 뺀다
  const hits = said === "above" ? above : below;
  return leavesFacts(scrub, hits) ? { text: restore(swapPlaces(scrub, hits, truth)) } : DROP;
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
 * history: 기기가 보낸 앞 대화(엔진 input.history) — 앞 대화 카드(위)도 후보다. 상한(TALK_LIMITS.historyTurns)만큼 차면 잘렸을 수 있어 위쪽 '없음'은 모름
 * owned: 뒤의 더 좁은 규칙이 맡는 문장(엔진이 정한다 — 서명 카드 없는 차례의 서명 약속은 lib/integrations/sign-follow.ts 가 빼고 필요한 한 문장을 붙인다) — 그대로 둔다
 */
export function cardSaidWhere(text: string, turn: { cards: readonly TalkCard[]; say?: readonly string[]; history?: ReadonlyArray<{ role: string; text: string }>; owned?: (sentence: string) => boolean }): string {
  const cardTalk = (part: string) => part.includes("카드") || SHOWN_BARE.test(part) || BARE_SHAPES.some((pattern) => test(pattern, part));
  if (!text.trim() || !cardTalk(text)) return text;
  const places = cardPlaces(turn.cards, text), earlier = historyCardKinds(turn.history ?? []);
  // ⑦ 기록이 상한만큼 찼다 — 엔진 · 기기와 같은 셈(역할 user · assistant, 빈 글 빼고)으로 TALK_LIMITS.historyTurns 이상이면 더 오래된 카드가 잘렸을 수 있다
  const turns = (turn.history ?? []).filter((one) => (one.role === "user" || one.role === "assistant") && one.text.trim());
  // 카드 줄을 잃었을 수 있는 차례(글 상한에서 그냥 잘림 — historyTurnCut)가 있어도 같다
  const clipped = turns.length >= TALK_LIMITS.historyTurns || turns.some((one) => historyTurnCut(one.text));
  // 문장 덜기는 한 곳(lib/talk/sentences.ts editSentences) — 목록 항목(줄마다 번호 · 글머리표 · 하위 항목 · 한 줄에 붙은 번호) 안의 문장도 같은 판정, 머리가 빠지면 항목째
  //   (2026-12-20 PR #961 독립 대조 4차: 목록 줄을 통째로 건너뛰어 '1. 영업신고증이에요. 위에 이미 띄운 카드에서 눌러 주세요.'가 그대로 나갔다 · scripts/rule-card-said-where.test.ts 22)
  //   판정은 문장의 글 속 자리로 한다(카드가 그 문장 위인지 아래인지) — 거름은 줄을 차례로 한 번씩 받으므로 앞에서부터 찾아 간다
  let lineFrom = 0;
  const edited = editSentences(text, (sentences, info) => {
    const start = text.indexOf(info.line, lineFrom);
    lineFrom = start + info.line.length;
    if (!cardTalk(info.line)) return sentences;
    let cursor = start;
    return sentences.map((sentence) => {
      const at = text.indexOf(sentence, cursor);
      cursor = at + sentence.length;
      if (turn.owned?.(sentence)) return sentence;
      const verdict = judge(sentence, at, turn.cards, places, earlier, clipped);
      if ("keep" in verdict) return sentence;
      // 카드 자리 말은 곁말 — 목록 항목의 머리여도 그 문장만 빠지고 뒷 문장(서류 이름 · 값)은 남는다(PR #961 대조 5차 · rule-list-item-head-kept 8)
      return "drop" in verdict ? DROP_ASIDE : verdict.text;
    });
  });
  if (edited === text) return text;
  const out = edited.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").replace(/^\s*\n|\n\s*$/g, "").trim();
  return out || emptyLine(turn.cards, turn.say ?? []);
}
