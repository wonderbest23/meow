import raw from "../../data/talk/customer-words.json";

/*
 * 손님이 읽는 글의 기술 말 거르기 — 낱말은 data/talk/customer-words.json 한 곳.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 휴대폰으로 이어 간 일의 말풍선에 '구글이 서버 브라우저 접속을 막아서'가 나왔고,
 *   생각함 덩어리에 "'닫기' 링크 누르는 중" · "사이트에 접속하는 중" 같은 화면 조작 줄이 그대로 보였다.
 *   ① 걸음 줄: 팝업 · 광고 닫기처럼 손님에게 뜻 없는 줄은 빼고(null), 남은 줄의 기술 말은 쉬운 말로 바꾼다
 *   ② 손님에게 나가는 고정 한 줄: 기술 말이 든 문장은 싣지 않는다(hasBanned)
 * 규칙 시험: scripts/rule-customer-words.test.ts
 */
type Words = { banned: string[]; dropSteps: string[]; swaps: Array<[string, string]>; internal: { sentences: string[]; asideTopic: string; filler: string; earlierTopic: string[]; announce: string }; source: { rule: string; paren: string }; identifiers: { snake: string; camel: string; /** 밑줄 없는 한 낱말 도구 이름(시험이 등록된 도구 이름 전부가 걸리는지 센다) */ toolWords: string[] } };
const WORDS = raw as unknown as Words;
export const CUSTOMER_BANNED: readonly string[] = WORDS.banned;

/*
 * ③ AI 가 쓴 글의 내부 이름 — 도구 이름(find_priced_providers) · 낱말을 붙여 쓴 영문 이름(showPriceCompare)이 든 문장은 손님 글에 싣지 않는다(2026-12-09 점검 5차 11:
 *   말풍선 하나가 통째로 "find_priced_providers를 바로 불러요."). 지침에 '쓰지 말라'고 적는 것만으로는 막지 못해, 글이 말풍선 · 기록이 되는 곳에서 코드가 뺀다.
 *   주소 · 메일 안의 글자는 보지 않는다(경로의 밑줄은 이름이 아니다). 규칙 시험: scripts/rule-no-tool-names.test.ts
 */
const IDENT = [new RegExp(WORDS.identifiers.snake), new RegExp(WORDS.identifiers.camel), new RegExp(`(?<![\\w./:@#-])(?:${WORDS.identifiers.toolWords.join("|")})(?![\\w/-]|\\.\\w)`)];
const ADDRESS = /\b(?:https?:\/\/|www\.)\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** 글에 내부 이름 모양의 낱말이 들었나(주소 · 메일은 빼고 본다) */
export const hasIdentifier = (text: string): boolean => { const plain = text.replace(ADDRESS, " "); return IDENT.some((pattern) => pattern.test(plain)); };
/** 내부 이름이 든 문장을 뺀 글 — 줄 · 문단 모양은 그대로, 비게 된 줄은 빠지고 빈 줄은 하나로. 바뀐 것이 없으면 같은 글 */
export function dropIdentifierSentences(text: string): string {
  if (!hasIdentifier(text)) return text;
  const lines = text.split("\n").map((line) => {
    if (!hasIdentifier(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const kept = line.trim().split(/(?<=[.!?。])\s+/).filter((sentence) => !hasIdentifier(sentence)).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/*
 * ④ 내부 자료 이름 · 앞 주제를 미루는 여는 말(2026-12-10 점검 6차 17 '확인된 표 기준으로' · 1 · 2 · 3 · 4 · 6 '꽃집 얘기는 잠시 두고, 이쪽부터 볼게요').
 *   지침에도 적었지만(lib/talk/prompt.ts GENERAL_LATEST · 사실 표 머리) 새어 나오면 코드가 뺀다 — 내부 이름 문장 빼기(③)와 같은 자리 · 같은 모양. 규칙 시험: scripts/rule-no-internal-words.test.ts
 */
const ASIDE = new RegExp(WORDS.internal.asideTopic), FILLER = new RegExp(WORDS.internal.filler);
/*
 * ⑤ 앞 주제를 끌어오는 문장(2026-12-10 점검 7차 1 — 앞 차례가 코드가 쓴 서명 고정 질문이었는데 새 주제 '꽃집'에
 *   "방금 근로계약서 얘기를 하던 중이라 헷갈리지 않게 여쭤볼게요. 알바생 서명 건도 이어서 진행할까요, 아니면 꽃집 준비가 먼저인가요?").
 *   ④의 '…얘기는 잠시 두고'와 같은 갈래 — 문장째 빼고, 그 문장을 알리던 여는 말('먼저 알려 드릴 게 있어요.')은 바로 뒤 문장이 빠졌을 때만 함께 뺀다.
 *   지침(lib/talk/prompt.ts GENERAL_LATEST)과 지난 차례 배경 표시(lib/talk/engine.ts talkMessages — 도구의 wrote)가 먼저 막고, 새어 나오면 여기서. 규칙 시험: scripts/rule-topic-switch-clean.test.ts
 */
const EARLIER = WORDS.internal.earlierTopic.map((pattern) => new RegExp(pattern)), ANNOUNCE = new RegExp(WORDS.internal.announce);
/*
 * ⑥ 출처 · 근거는 따로 한 문장(2026-12-10 점검 7차 5 '…신청할 수 있어요(국세청 사업자등록 안내 기준이에요).' — 줄 끝에 '(' 가 홀로 남았다).
 *   지침(사실 표 규칙 · 사실 질문 지침)에 SOURCE_SENTENCE_RULE 을 싣고, 새어 나오면 '…요(… 이에요).' → '…요. … 이에요.'. 규칙 시험: scripts/rule-source-own-sentence.test.ts
 */
export const SOURCE_SENTENCE_RULE: string = WORDS.source.rule;
const SOURCE_PAREN = new RegExp(WORDS.source.paren, "g");
const internalIn = (sentence: string) => WORDS.internal.sentences.some((word) => sentence.includes(word));
const earlierIn = (text: string) => EARLIER.some((pattern) => pattern.test(text));
/** 문장 하나 → 남길 문장(빼면 '') */
function cleanSentence(sentence: string): string {
  if (internalIn(sentence) || earlierIn(sentence)) return "";
  if (!ASIDE.test(sentence)) return sentence;
  const rest = sentence.replace(ASIDE, "").trim();
  return !rest || FILLER.test(rest) ? "" : rest;
}
/** 손님이 읽을 AI 글 — 내부 이름(③) · 내부 자료 이름 · 앞 주제 미루는 말(④) · 앞 주제를 끌어오는 문장(⑤)을 빼고, 괄호에 든 출처 문장은 따로 한 문장으로(⑥). 줄 · 문단 모양은 그대로, 바뀐 것이 없으면 같은 글 */
export function customerText(text: string): string {
  const once = dropIdentifierSentences(text).replace(SOURCE_PAREN, (_whole, end: string, said: string) => `${end}. ${said.replace(/\s+/g, " ").trim()}.`);
  if (!internalIn(once) && !ASIDE.test(once) && !earlierIn(once)) return once;
  const lines = once.split("\n").map((line) => {
    if (!line.trim()) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const sentences = line.trim().split(/(?<=[.!?。])\s+/), cleaned = sentences.map(cleanSentence);
    // 알리는 여는 말은 바로 뒤 문장이 빠졌을 때만 함께 뺀다(뒤에 진짜 내용이 오면 남는다)
    const kept = cleaned.filter((sentence, index) => sentence && !(ANNOUNCE.test(sentence) && index + 1 < sentences.length && !cleaned[index + 1])).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/** 손님 글에 기술 말이 들었나 */
export const hasBanned = (text: string): boolean => CUSTOMER_BANNED.some((word) => text.includes(word));

/** 걸음 줄 하나(이미 '…하는 중' 꼴) → 손님이 볼 줄. 뜻 없는 줄이면 null */
export function customerStepLine(line: string | null): string | null {
  if (!line) return null;
  // 닫기 · 광고 · 팝업을 '누르는' 줄만 뺀다(광고 문구를 채우는 일 같은 줄은 남는다)
  if (/누르는 중$/.test(line) && WORDS.dropSteps.some((word) => line.includes(word))) return null;
  return WORDS.swaps.reduce((text, [from, to]) => text.split(from).join(to), line);
}
