import raw from "../../data/talk/customer-words.json";
import { shapeLightQuestions } from "./light-questions";
import { dropRepeatedBlocks } from "./repeat-blocks";
import { listTitleSeparator, numberedItemsOnOwnLines } from "./list-items";
import { hasFinalConsonant } from "../josa";
import { namesBusiness, namesSavedBusiness } from "./business-line";

/*
 * 손님이 읽는 글의 기술 말 거르기 — 낱말은 data/talk/customer-words.json 한 곳.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 휴대폰으로 이어 간 일의 말풍선에 '구글이 서버 브라우저 접속을 막아서'가 나왔고,
 *   생각함 덩어리에 "'닫기' 링크 누르는 중" · "사이트에 접속하는 중" 같은 화면 조작 줄이 그대로 보였다.
 *   ① 걸음 줄: 팝업 · 광고 닫기처럼 손님에게 뜻 없는 줄은 빼고(null), 남은 줄의 기술 말은 쉬운 말로 바꾼다
 *   ② 손님에게 나가는 고정 한 줄: 기술 말이 든 문장은 싣지 않는다(hasBanned)
 * 규칙 시험: scripts/rule-customer-words.test.ts
 */
type Words = { banned: string[]; dropSteps: string[]; swaps: Array<[string, string]>; internal: { sentences: string[]; asideTopic: string; filler: string; earlierTopic: string[]; announce: string; cardNarration: string[] }; source: { rule: string; paren: string; sentence: string; notName: string; latinNouns: string[]; latinAlone: string }; latin: { token: string; allowed: string[]; glosses: Array<{ term: string; word: string }>; plain: Array<{ term: string; word: string }> }; phrasing: { stacked: string; phone: string; emptyAlt: string }; state: { patterns: string[]; results: string[]; clause: string; fact: string; restate: string; priceWords: string; line: string; priceLine: string; retry: string; referBack: string; rule: string }; identifiers: { snake: string; camel: string; /** 밑줄 없는 한 낱말 도구 이름(시험이 등록된 도구 이름 전부가 걸리는지 센다) */ toolWords: string[] }; selfConduct: { sentences: string[]; askAction: string[] } };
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
/*
 * ⑥-2 한 말풍선에 출처 문장은 하나(2026-12-10 점검 10차 20 '부가가치세법 제36조 제1항 제2호 기준이에요. 국세청 안내와 국가법령정보센터 기준이에요.').
 *   문단(빈 줄로 나뉜 덩어리 = 말풍선)마다 출처 문장('<이름> 기준이에요.')이 둘 이상이면 마지막 자리에 하나로 — 'A와 B 기준이에요.'(받침에 맞게 와/과, 이름에 이미 와/과가 있으면 쉼표).
 *   같은 이름은 한 번. 날짜 기준 · 문장 속 기준은 출처 문장이 아니다(표 source.notName). 규칙 시험: scripts/rule-source-own-sentence.test.ts 4번
 */
const SOURCE_SENTENCE = new RegExp(WORDS.source.sentence), NOT_SOURCE_NAME = new RegExp(WORDS.source.notName);
const sourceName = (sentence: string) => { const name = sentence.trim().match(SOURCE_SENTENCE)?.[1]?.trim(); return name && !NOT_SOURCE_NAME.test(name) ? name : null; };
const joinNames = (names: readonly string[]) => (names.length === 2 && !names.some((name) => /[와과]\s/.test(name) || name.includes(",")) ? `${names[0]}${hasFinalConsonant(names[0]!) ? "과" : "와"} ${names[1]}` : names.join(", "));
export function mergeSourceSentences(text: string): string {
  return text.split(/(\n[ \t]*\n)/).map((block) => {
    const lines = block.split("\n").map((line) => { const lead = line.match(/^\s*/)?.[0] ?? ""; return { lead, sentences: line.trim() ? line.trim().split(/(?<=[.!?。])\s+/) : [] }; });
    const spots = lines.flatMap((line, row) => line.sentences.flatMap((sentence, col) => (sourceName(sentence) ? [{ row, col, name: sourceName(sentence)! }] : [])));
    if (spots.length < 2) return block;
    const names = [...new Set(spots.map((spot) => spot.name))], last = spots.at(-1)!;
    for (const spot of spots) lines[spot.row]!.sentences[spot.col] = spot === last ? `${joinNames(names)} 기준이에요.` : "";
    return lines.map((line) => ({ ...line, sentences: line.sentences.filter(Boolean) })).filter((line, row) => line.sentences.length || !spots.some((spot) => spot.row === row))
      .map((line) => (line.sentences.length ? `${line.lead}${line.sentences.join(" ")}` : line.lead)).join("\n");
  }).join("");
}
/*
 * ⑥-3 출처 문장의 영문 이름(2026-12-11 점검 23차 22 '2026년 12월 개봉작을 정리한 PPSS와 뉴스버즈 기사 기준이에요.' — 'PPSS'가 무엇인지 모른다).
 *   '<이름> 기준이에요.' 문장에서 홀로 선 영문 낱말(앞뒤에 한글이 붙지 않음 · 표 latin.allowed 아님)이 출처 이름이면: 다른 이름과 와 · 과 · 쉼표로 이어져 있으면 그 이음째 빼고,
 *   혼자면 무엇인지로 — 앞에 꾸밈말이 있으면 영문만 빼고('…정리한 기사'), 없으면 표 source.latinAlone('찾아본 기사'). 영문 뒤 낱말이 표 latinNouns(기사 · 자료 …)가 아니면('OECD 통계')
 *   이름의 일부라 그대로. 한글 이름을 지어내지 않는다. 지침의 출처 문장 규칙(source.rule)이 먼저 막는다. 규칙 시험: scripts/rule-source-name-readable.test.ts
 */
const SOURCE_TAIL = /^(.*?)\s*(기준(?:이에요|입니다)\.?)$/;
const LATIN_NAME = /(^|[\s,])([A-Za-z][A-Za-z0-9&.'-]*[A-Za-z0-9])(?=$|[\s,]|[와과]\s)/g;
const LATIN_NOUNS = new Set(WORDS.source.latinNouns);
/** 출처 이름 글(문장의 '기준이에요' 앞) → 영문 이름을 뺀 글(바뀐 것이 없으면 같은 글) */
function readableName(name: string): string {
  for (let round = 0; round < 4; round++) {
    const found = [...name.matchAll(LATIN_NAME)].find((match) => !ALLOWED.has(match[2]!.toLowerCase()));
    if (!found) return name;
    const start = found.index! + found[1]!.length, end = start + found[2]!.length;
    const before = name.slice(0, start), after = name.slice(end);
    const joinedAfter = after.match(/^(?:[와과]|\s*,)\s+(?=\S)/);
    const joinedBefore = before.match(/([가-힣A-Za-z0-9)]{2,})(?:[와과]|\s*,)\s+$/);
    if (joinedAfter) { name = `${before}${after.slice(joinedAfter[0].length)}`; continue; }
    if (joinedBefore) { name = `${before.slice(0, before.length - joinedBefore[0].length)}${joinedBefore[1]}${after}`; continue; }
    // 혼자 — 뒤 낱말이 없거나 표의 낱말 하나일 때만(그 밖은 이름의 일부)
    const noun = after.trim();
    if (noun && (!LATIN_NOUNS.has(noun) || !/^\s/.test(after))) return name;
    const lead = before.trim();
    return lead ? `${lead} ${noun || "기사"}` : WORDS.source.latinAlone;
  }
  return name;
}
export function readableSourceNames(text: string): string {
  if (!/[A-Za-z]/.test(text)) return text;
  return text.split("\n").map((line) => {
    if (!/[A-Za-z]/.test(line) || !line.includes("기준")) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    return `${lead}${line.trim().split(/(?<=[.!?。])\s+/).map((sentence) => {
      const match = sentence.match(SOURCE_TAIL);
      if (!match || !/[A-Za-z]/.test(match[1]!)) return sentence;
      const name = readableName(match[1]!);
      return name === match[1] ? sentence : `${name} ${match[2]}`;
    }).join(" ")}`;
  }).join("\n");
}
// 카드를 띄웠다고 되풀이하는 문장도 같은 길로 뺀다(표 internal.cardNarration — 2026-12-13 운영 점검 '카드를 띄웠어요…' 넷)
const CARD_NARRATION = WORDS.internal.cardNarration.map((pattern) => new RegExp(pattern));
const internalIn = (sentence: string) => WORDS.internal.sentences.some((word) => sentence.includes(word)) || CARD_NARRATION.some((pattern) => pattern.test(sentence));
const earlierIn = (text: string) => EARLIER.some((pattern) => pattern.test(text));
/** 문장 하나 → 남길 문장(빼면 '') */
function cleanSentence(sentence: string): string {
  if (internalIn(sentence) || earlierIn(sentence)) return "";
  if (!ASIDE.test(sentence)) return sentence;
  const rest = sentence.replace(ASIDE, "").trim();
  return !rest || FILLER.test(rest) ? "" : rest;
}
/*
 * ⑦ 괄호는 한 줄 안에서 열고 닫는다(2026-12-10 점검 7차 17 · 23 — 저장된 AI 글에 '(' 바로 뒤 줄바꿈: "되세요? (\n만 39세 이하 · 40세 이상)").
 *   여는 괄호로 끝나는 줄은 다음 글과 붙이고(사이 빈 줄도), 한 줄에서 열린 괄호가 바로 다음 줄들(빈 줄 없이, 셋까지)에서 닫히면 빈칸 하나로 잇는다. 닫히지 않으면 그대로.
 *   규칙 시험: scripts/rule-no-dangling-bracket.test.ts
 */
const OPENERS = "([（「『【", CLOSERS = ")]）」』】";
const OPEN_AT_END = /([([（「『【])[ \t]*(?:\n[ \t]*)+/g;
const depthOf = (line: string) => { let depth = 0; for (const char of line) { if (OPENERS.includes(char)) depth++; else if (CLOSERS.includes(char)) depth--; } return depth; };
export function joinBrackets(text: string): string {
  if (!/[([（「『【]/.test(text)) return text;
  const lines = text.replace(OPEN_AT_END, "$1").split("\n"), out: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index]!;
    if (depthOf(line) > 0) {
      let joined = line, end = index;
      while (depthOf(joined) > 0 && end + 1 < lines.length && end - index < 3 && lines[end + 1]!.trim()) { end++; joined = `${joined.trimEnd()} ${lines[end]!.trim()}`; }
      if (depthOf(joined) <= 0) { line = joined; index = end; }
    }
    out.push(line);
  }
  return out.join("\n");
}

/*
 * ⑧ 찾아본 기사의 날수가 오늘과 어긋나면 그 문장을 뺀다(2026-12-10 점검 7차 22: 오늘 12월 10일인데 "12월 8일 개봉한 영화예요. 개봉 6일 만에 누적 관객 …").
 *   글에 'M월 D일 개봉'이 있고 어느 문장이 '개봉 N일 만에(째)'를 말하는데 오늘(한국 시간)까지 지난 날 + 1 보다 N 이 크면 그 문장만 뺀다(개봉일이 오늘보다 뒤면 지난해).
 *   오늘을 넣지 않으면(now 없음) 하지 않는다. 지침(lib/talk/prompt.ts SEARCHED_DATES_RULE)이 먼저 막는다. 규칙 시험: scripts/rule-searched-dates-fit.test.ts
 */
const RELEASED = /(\d{1,2})월\s*(\d{1,2})일(?:에)?\s*개봉/;
const DAY_COUNT = /개봉\s*(\d{1,3})\s*일\s*(?:만에|째)/;
export function dropStaleDayCounts(text: string, now?: Date): string {
  const found = now ? text.match(RELEASED) : null;
  if (!found || !DAY_COUNT.test(text)) return text;
  const kst = new Date(now!.getTime() + 9 * 60 * 60 * 1000), today = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  let released = Date.UTC(kst.getUTCFullYear(), Number(found[1]) - 1, Number(found[2]));
  if (released > today) released = Date.UTC(kst.getUTCFullYear() - 1, Number(found[1]) - 1, Number(found[2]));
  const passed = Math.round((today - released) / 86_400_000);
  const stale = (sentence: string) => { const count = sentence.match(DAY_COUNT); return Boolean(count && Number(count[1]) > passed + 1); };
  return text.split("\n").map((line) => {
    if (!DAY_COUNT.test(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    return `${lead}${line.trim().split(/(?<=[.!?。])\s+/).filter((sentence) => !stale(sentence)).join(" ")}`;
  }).join("\n");
}

/*
 * ⑨ 괄호 안 영문 — 한글 이름 바로 뒤 괄호에 영문 식별자 · 사이트 이름 한 낱말만 있으면 괄호째 뺀다(2026-12-10 점검 8차 22 '박스오피스 순위 사이트(movierank) 기준이에요.').
 *   표의 allowed(PDF · SNS …)는 그대로. 영문 약어(glosses — NCB)에는 쉬운 말: 괄호 밖이면 '신용평점(NCB)', 괄호 안이면 쉬운 말만. 규칙 시험: scripts/rule-source-latin-words.test.ts
 * ⑩ 겹친 말 — '…시면, 원하시면 …' 조건 마디 둘 → 앞 것 하나(8차 22) · 이름 바로 뒤 괄호의 전화번호만 → '…사이트나 전화 1533-0100' · '(전화 …)'(8차 17)
 */
const LATIN = new RegExp(WORDS.latin.token, "g"), ALLOWED = new Set([...WORDS.latin.allowed, ...WORDS.latin.glosses.map((gloss) => gloss.term)].map((word) => word.toLowerCase()));
const STACKED = new RegExp(WORDS.phrasing.stacked, "g");
/** 예 · 아니오 질문 끝의 빈 갈래('…이신가요, 아니면 아닌가요?' → '…이신가요?' — 2026-12-10 점검 14차 17) */
const EMPTY_ALT = new RegExp(WORDS.phrasing.emptyAlt, "g");
const PHONE_PAREN = new RegExp(`([가-힣])[ \\t]?\\([ \\t]*(${WORDS.phrasing.phone})[ \\t]*\\)`, "g");
/** 줄의 index 자리가 괄호 안인가 */
const insideBracket = (line: string, index: number) => { let depth = 0; for (const char of line.slice(0, index)) { if (OPENERS.includes(char)) depth++; else if (CLOSERS.includes(char)) depth = Math.max(0, depth - 1); } return depth > 0; };
export function plainLatin(text: string): string {
  let out = text.replace(LATIN, (whole, before: string, token: string) => (ALLOWED.has(token.toLowerCase()) ? whole : before));
  for (const { term, word } of WORDS.latin.glosses) {
    const pattern = new RegExp(`(?<![A-Za-z])${term}(?![A-Za-z])`, "g");
    if (!pattern.test(out)) continue;
    out = out.split("\n").map((line) => line.split(/(?<=[.!?。])\s+/).map((sentence) => (sentence.includes(word) ? sentence
      : sentence.replace(pattern, (_match, offset: number) => (insideBracket(sentence, offset) ? word : `${word}(${term})`)))).join(" ")).join("\n");
  }
  return out;
}
/** 비교 카드 줄 글(이름 · 가격) — 표의 영문 약어는 쉬운 말로 바꾼다('VAT 포함' → '부가세 포함'). 쉬운 말이 이미 있으면 괄호 속 약어만 뺀다(2026-12-10 점검 9차 11 · scripts/rule-price-kind-rows.test.ts) */
export function plainRowLatin(text: string): string {
  let out = text;
  for (const { term, word } of WORDS.latin.glosses) {
    const bare = new RegExp(`(?<![A-Za-z])${term}(?![A-Za-z])`, "g");
    if (!bare.test(out)) continue;
    out = out.includes(word) ? out.replace(new RegExp(`\\s?\\(\\s*${term}\\s*\\)`, "g"), "").replace(bare, word) : out.replace(bare, word);
  }
  return out;
}
/*
 * ⑪ 영문 파일 이름은 쉬운 말로(표 latin.plain — 2026-12-10 점검 12차 22 '메뉴판 이미지나 PDF를 바로 만들어 드릴 수 있어요'). '<낱말> 파일'은 한 번만,
 *   뒤 조사는 쉬운 말 받침에 맞춘다. 파일 이름(메뉴판.pdf) · 주소 속 글자 · 영문 낱말 속 글자는 그대로. 규칙 시험: scripts/rule-off-topic-tail.test.ts 1
 */
const VOWEL_TO_CONSONANT: Record<string, string> = { 를: "을", 가: "이", 는: "은", 와: "과", 랑: "이랑", 나: "이나", 라: "이라", 야: "이야", 예요: "이에요", 여서: "이어서" };
const PLAIN_FILE = WORDS.latin.plain.map(({ term, word }) => ({ word, pattern: new RegExp(`(?<![A-Za-z0-9._/@-])${term}(?:\\s?파일)?(?![A-Za-z0-9])(예요|여서|[를가는와랑나라야](?![가-힣])|[랑나라야])?`, "g") }));
export function plainFileWords(text: string): string {
  let out = text;
  for (const { word, pattern } of PLAIN_FILE) {
    const final = hasFinalConsonant(word), rieul = final && (word.charCodeAt(word.length - 1) - 0xac00) % 28 === 8;
    out = out.replace(pattern, (_whole, particle: string | undefined) => `${word}${particle ? (final ? VOWEL_TO_CONSONANT[particle] ?? particle : particle) : ""}`);
    // '로'는 ㄹ 받침이면 그대로, 다른 받침이면 '으로'
    if (final && !rieul) out = out.split(`${word}로`).join(`${word}으로`);
  }
  return out;
}
export function plainPhrasing(text: string): string {
  return text.replace(STACKED, "$1, ").replace(EMPTY_ALT, "").replace(PHONE_PAREN, (_whole, before: string, phone: string, offset: number, all: string) => (all.slice(Math.max(0, offset - 2), offset + 1).endsWith("사이트") ? `${before}나 전화 ${phone}` : `${before}(전화 ${phone})`));
}

/*
 * ⑫ 안의 사정을 설명하지 않는다(2026-12-10 점검 13차 18 — 하루 검색 수가 남은 계정에 "검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요." · "앞서 안내한 대로 …"(보이는 차례에 그 안내가 없었다) · "잠시 뒤에 … 다시 찾아 드릴까요?").
 *   안의 사정(검색이 막힘 · 검색 한도 · 도구 · 오류)을 말하는 문장은 결과의 사실 한 줄(표 state.line · 값 말이 들었으면 priceLine)로 바꾸고 같은 줄은 한 번만, 그런 글의 '잠시 뒤에 다시 …' 문장은 뺀다.
 *   앞 차례를 가리키는 여는 말('앞서 안내한 대로')은 그 말만 빼고 사실은 그대로 — 지침(STATE_WORDS_RULE)이 먼저 막는다. 규칙 시험: scripts/rule-no-internal-state.test.ts
 */
export const STATE_WORDS_RULE: string = WORDS.state.rule;
export const STATE_LINES = { line: WORDS.state.line, priceLine: WORDS.state.priceLine } as const;
const STATE = WORDS.state.patterns.map((pattern) => new RegExp(pattern)), STATE_RESULTS = WORDS.state.results.map((pattern) => new RegExp(pattern)), STATE_PRICE = new RegExp(WORDS.state.priceWords), RETRY = new RegExp(WORDS.state.retry), REFER_BACK = new RegExp(WORDS.state.referBack, "g");
/** 글에 안의 사정을 말하는 문장이 있나 */
export const hasInternalState = (text: string): boolean => STATE.some((pattern) => pattern.test(text)) || STATE_RESULTS.some((pattern) => pattern.test(text));
const STATE_CLAUSE = new RegExp(WORDS.state.clause, "g"), STATE_FACT = new RegExp(WORDS.state.fact), STATE_RESTATE = new RegExp(WORDS.state.restate);
/**
 * 안의 사정 문장 → 결과의 사실 한 줄. 뒤 마디가 사정 말 없는 사실('이번 주말 상영작은 확인하지 못했어요.')이면 그 마디, 아니면 표의 한 줄(값 말이 들었으면 priceLine).
 * 2026-12-10 점검 15차 22: "검색 결과가 영화관 상영작과 맞지 않았고, 이번 주말 상영작은 확인하지 못했어요."
 */
function stateFact(sentence: string): string {
  const parts = STATE_RESULTS.some((pattern) => pattern.test(sentence)) ? sentence.split(STATE_CLAUSE) : [];
  for (let index = parts.length - 1; index > 0; index--) {
    const tail = parts.slice(index).join(" ").trim();
    if (STATE_FACT.test(tail) && !hasInternalState(tail)) return /[.!]$/.test(tail) ? tail : `${tail}.`;
  }
  return STATE_PRICE.test(sentence) ? WORDS.state.priceLine : WORDS.state.line;
}
export function dropInternalState(text: string): string {
  let out = text.replace(REFER_BACK, "");
  if (!hasInternalState(out)) return out;
  const said = new Set<string>();
  // 바로 앞 문장을 사실 한 줄로 바꿨나 — 그 뒤 못 한다는 말만 되풀이하는 문장은 뺀다(15차 22 '그래서 지금 상영 중인 영화는 짚어 드리기 어려워요.')
  let replaced = false;
  out = out.split("\n").map((line) => {
    if (!line.trim()) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const kept = line.trim().split(/(?<=[.!?。])\s+/).map((sentence) => {
      if (RETRY.test(sentence)) return "";
      if (replaced && STATE_RESTATE.test(sentence)) return "";
      replaced = false;
      if (!hasInternalState(sentence)) return sentence;
      replaced = true;
      const fact = stateFact(sentence);
      if (said.has(fact)) return "";
      said.add(fact);
      return fact;
    }).filter(Boolean).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null).join("\n");
  return out.replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/** 손님이 읽을 AI 글 — 내부 이름(③) · 내부 자료 이름 · 앞 주제 미루는 말(④) · 앞 주제를 끌어오는 문장(⑤)을 빼고, 괄호에 든 출처 문장은 따로 한 문장으로(⑥), 줄을 건넌 괄호는 한 줄로(⑦), 오늘과 어긋난 날수 문장은 뺀다(⑧ — now 를 넣었을 때). 괄호 안 영문 식별자는 빼고 약어엔 쉬운 말(⑨), 겹친 조건 · 괄호 전화번호는 고친다(⑩), 가벼운 질문 답의 고정 말은 코드가(lib/talk/light-questions.ts). 줄 · 문단 모양은 그대로, 바뀐 것이 없으면 같은 글 */
export function customerText(text: string, options: { now?: Date; /** 이 차례의 손님 말 — 있을 때만 가벼운 질문 답의 고정 말을 맞춘다(엔진 · lib/talk/light-questions.ts) */ message?: string } = {}): string {
  // 같은 문단은 한 번만 — 맨 먼저(질문 줄을 세는 가벼운 질문 모양보다 앞 · 2026-12-11 점검 18차 2 — lib/talk/repeat-blocks.ts)
  // 번호 목록 줄은 제 줄에(2026-12-10 점검 11차 2 — lib/talk/list-items.ts) → 이름이 :를 품은 목록 줄의 구분은 줄표(29차 22) → 그다음 가벼운 질문 모양
  return shapeLightQuestions(listTitleSeparator(numberedItemsOnOwnLines(cleanCustomerText(dropInternalState(plainPhrasing(plainLatin(plainFileWords(dropRepeatedBlocks(text))))), options))), options.message);
}
function cleanCustomerText(text: string, options: { now?: Date }): string {
  const once = readableSourceNames(mergeSourceSentences(dropIdentifierSentences(dropStaleDayCounts(joinBrackets(text), options.now)).replace(SOURCE_PAREN, (_whole, end: string, said: string) => `${end}. ${said.replace(/\s+/g, " ").trim()}.`)));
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

/*
 * ⑪ 내가 누르고 멈추는 것을 말하는 문장은 그 일을 하는 차례에만(2026-12-11 손님 대화 점검 21차 20 — "부가세 간이과세자는 세금계산서를 발행할 수 있어요?"에
 *   "세금계산서 발행은 직접 눌러야 하는 단계라서, 발행할 때는 제가 대신 누르지 않고 그 앞에서 멈춰요."). 대화 지침의 '누가 누르나' 덩어리(lib/agent/press-promise.ts)가
 *   물은 차례엔 말하지 말라고 적지만(모델 몫), 새어 나오면 손님 글이 되는 한 곳(lib/talk/engine.ts close)에서 코드가 뺀다.
 *   acted: 이 차례에 카드를 냈거나 상태 덩어리에 돌고 있는 일 · 기다리는 승인 요청이 있다 · message: 이번 손님 말 — 부탁하는 말(표 selfConduct.askAction)이면 그대로.
 *   문장 표: data/talk/customer-words.json selfConduct.sentences. 손님이 누르는 것을 알려 주는 문장('업체 줄을 누르면 …')은 걸리지 않는다. 규칙 시험: scripts/rule-self-conduct-only-when-asked.test.ts
 */
const SELF_CONDUCT = WORDS.selfConduct.sentences.map((pattern) => new RegExp(pattern)), ASK_ACTION = WORDS.selfConduct.askAction.map((pattern) => new RegExp(pattern));
const selfConductIn = (text: string) => SELF_CONDUCT.some((pattern) => pattern.test(text));
/** 이번 손님 말이 일을 부탁하는 말인가('해 주세요' · '해줘' · '해 줄 수 있어요?' · '부탁' · '맡길게요') */
export const asksForAction = (message: string): boolean => ASK_ACTION.some((pattern) => pattern.test(message.trim()));
/** 그냥 물은 차례면 내가 누르고 멈추는 것을 말하는 문장을 뺀 글 — 줄 · 문단 모양은 그대로, 비게 된 말풍선은 빠진다. 바뀐 것이 없으면 같은 글 */
export function dropUnaskedSelfConduct(text: string, turn: { acted: boolean; message: string }): string {
  if (turn.acted || asksForAction(turn.message) || !selfConductIn(text)) return text;
  const lines = text.split("\n").map((line) => {
    if (!selfConductIn(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const kept = line.trim().split(/(?<=[.!?。])\s+/).filter((sentence) => !selfConductIn(sentence)).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
}

/*
 * ⑨ 지금 이야기하는 사업이 아닌 저장된 사업에 잇는 문장(2026-12-11 점검 22차 20 — 여러 사업을 말한 대화 끝 지식 질문 답에 "중고 명품 가방을 온라인으로 파실 때 …").
 *   상태 덩어리의 표시 줄(lib/talk/business-line.ts savedAsideState — 저장된 사업이 지금 사업이 아닐 때만)이 먼저 막고, 새어 나오면 여기서 — names 는 그 줄이 준 저장된 이름 · 첫 사업 문장.
 *   손님이 이번 말에 그 사업을 말했으면 그대로(표시 줄도 없다). 문장째 빼고 말풍선의 나머지는 그대로, 남는 것이 없으면 말풍선째. 규칙 시험: scripts/rule-saved-business-not-current.test.ts
 */
export function dropSavedBusinessTie(text: string, turn: { names: readonly string[]; message: string }): string {
  // 이번 말이 사업을 말한 차례에는 저장된 사업을 이름으로만 찾는다 — 이번 말의 사업 문장은 빼지 않는다(2026-12-11 점검 23차 · lib/talk/business-line.ts namesSavedBusiness)
  const tied = (part: string) => namesSavedBusiness(part, turn.names, turn.message);
  if (!turn.names.length || namesBusiness(turn.message, turn.names) || !tied(text)) return text;
  const lines = text.split("\n").map((line) => {
    if (!tied(line)) return line;
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const kept = line.trim().split(/(?<=[.!?。])\s+/).filter((sentence) => !tied(sentence)).join(" ");
    return kept ? `${lead}${kept}` : null;
  }).filter((line): line is string => line !== null);
  const left = lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  // 다 빠지면 빈 답 대신 원래 글 — 손님이 아무 답도 못 받는 것보다 낫다
  return left || text;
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
