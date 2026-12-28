import raw from "../../data/talk/repeat-blocks.json";
import { isListLine, sentencesOf } from "./sentences";

/*
 * 한 차례 답은 같은 글을 두 번 보이지 않는다 — 한 곳(값은 data/talk/repeat-blocks.json).
 * 2026-12-11 손님 대화 점검 18차 2: 답(되짚기 + 번호 질문 둘)이 한 말 안에 똑같이 두 번(말풍선 둘). AI 가 답을 쓰고 도구를 부른 뒤
 *   (우리 도구 → 다음 걸음 · 웹 검색 → 같은 걸음 · 서버 도구 이어 가기 → 다음 걸음) 같은 답을 다시 썼고, 엔진(lib/talk/engine.ts)은 걸음 글을 빈 줄로 이어 붙여 그대로 확정 답으로 냈다.
 *   그 글은 질문 줄이 넷이라 가벼운 질문 답의 고정 말(lib/talk/light-questions.ts)도 건너뛰었다.
 * 덩어리(문단 · 말풍선)의 글자(공백을 뺀 것)가 앞에 남긴 덩어리들의 글자에 이미 다 들어 있으면 뺀다 — 공백 · 줄 · 문단 나눔만 다른 다시 씀도 같은 글이다.
 *   짧은 덩어리(minChars 미만)는 혼자서는 빼지 않고, 빠진 덩어리 바로 옆일 때만 함께 뺀다.
 * 쓰는 곳: 손님 글이 되는 곳(lib/talk/customer-words.ts customerText — 엔진 확정 답 · 기록, 가벼운 질문 모양보다 먼저)과
 *   화면 말풍선(lib/talk/stream-events.ts talkBubbles — 흐르는 동안 · 예전 기록 · 끝난 답 다시 받기). 규칙 시험: scripts/rule-no-repeat-in-turn.test.ts
 */
const MIN_CHARS: number = (raw as { minChars: number }).minChars;
const bare = (text: string) => text.replace(/\s+/g, "");

/*
 * 다시 쓴 답인가 — 앞 글에 다 든 덩어리가 이어진 자리(run)가 답의 처음부터 다시 쓴 것이거나, 앞 글의 큰 몫일 때만 뺀다. 한 번 다시 쓴 답이면 그 뒤의 든 덩어리도 모두 뺀다.
 * 2026-12-27: 리뷰 답글 셋의 같은 맺음말('다음에도 정성껏 준비하겠습니다.')이 둘째 · 셋째에서 지워졌다 — 손님이 하나씩 복사해 쓰는 글이라 저마다 있어야 한다(scripts/rule-common-base.test.ts 7-2).
 *   그 예외는 보낼 글을 쓰는 차례(drafts — lib/talk/common-base.ts draftTurn)와 엔진이 이미 거른 확정 답에만. 다른 차례는 예전 그대로 앞에 다 든 덩어리를 뺀다 — 도구 뒤에 질문만 다시 쓴 글이 두 번 보였다(독립 대조).
 */
const REWRITE = (raw as { rewrite: { startChars: number; /** 글마다 같은 맺음말 + 인사가 짧은 답글 묶음의 절반을 넘기도 해서 넉넉히 */ share: number } }).rewrite;

/** 앞에 쓴 글을 다시 쓴 덩어리를 뺀 목록 — 바뀐 것이 없으면 같은 목록. drafts: 글마다 같은 문단이 있어도 되는 글(다시 쓴 답만 뺀다) */
export function uniqueBlocks(blocks: readonly string[], options: { drafts?: boolean } = {}): string[] {
  const drop = repeatedBlocks(blocks, options);
  return blocks.filter((_block, index) => !drop[index]);
}
/** 덩어리마다 다시 쓴 것인가 */
export function repeatedBlocks(blocks: readonly string[], options: { drafts?: boolean } = {}): boolean[] {
  const keys = blocks.map(bare);
  const drop = blocks.map(() => false);
  // 긴 덩어리 — 앞에 남긴 글자에 다 들었고, 그 이어진 자리가 다시 쓴 답이면 뺀다
  let seen = "", rewriting = !options.drafts;
  // 첫 덩어리에 이어 둘째 덩어리까지 그 차례로 다시 나왔나 — 첫 덩어리만 다시 나온 것은 글마다 같은 인사일 수 있다
  const restarts = (at: number, end: number) => at + 1 < end && keys[at + 1] !== "" && seen.startsWith(keys[at] + keys[at + 1]);
  for (let index = 0; index < keys.length;) {
    if (!(keys[index].length >= MIN_CHARS && seen.includes(keys[index]))) { seen += keys[index]; index++; continue; }
    let end = index;
    while (end < keys.length && seen.includes(keys[end])) end++;
    const rest = (from: number) => keys.slice(from, end).join("").length;
    // 다시 쓰기 시작한 자리 — 답의 첫 덩어리가 다시 나온 곳(그 앞의 든 덩어리는 글마다 같은 맺음말일 수 있어 남긴다), 없으면 이어진 자리가 앞 글의 큰 몫일 때 통째로
    if (!rewriting) {
      let from = index;
      while (from < end && !(keys[from] && rest(from) >= REWRITE.startChars && restarts(from, end))) from++;
      // 첫머리 한 줄('답글을 써 봤어요')은 빼고 다시 쓴 답 — 앞 글과 똑같이 이어지는 자리부터(그 앞의 맺음말은 마지막 글의 것이다)
      if (from === end) { from = index; while (from < end && !(rest(from) >= seen.length * REWRITE.share && (seen + keys.slice(index, from).join("")).includes(keys.slice(from, end).join("")))) from++; }
      if (from === end) from = rest(index) >= seen.length * REWRITE.share ? index : end;
      rewriting = from < end;
      for (; index < from; index++) seen += keys[index];
    }
    for (; index < end; index++) if (keys[index].length >= MIN_CHARS) drop[index] = true; else seen += keys[index];
  }
  // 짧은 덩어리 — 빠진 덩어리 바로 옆이고 앞 글에 들었으면 함께 뺀다
  let before = "";
  keys.forEach((key, index) => {
    if (key && key.length < MIN_CHARS && (drop[index - 1] || drop[index + 1]) && before.includes(key)) drop[index] = true;
    if (!drop[index]) before += key;
  });
  return drop;
}

/** 글 안의 같은 문단(빈 줄로 나뉜 덩어리)을 한 번만 — 바뀐 것이 없으면 같은 글 */
export function dropRepeatedBlocks(text: string, options: { drafts?: boolean } = {}): string {
  const blocks = text.split(/\n[ \t]*\n+/);
  if (blocks.length < 2) return text;
  const kept = uniqueBlocks(blocks, options);
  return kept.length === blocks.length ? text : kept.join("\n\n");
}

/*
 * 한 차례에 같은 내용의 문장은 한 번 — 덩어리(위)보다 작은 단위. 2026-12-13 운영(iOS 앱, '카페 영업신고 서류 챙겨 줘' 한 차례):
 *   도구 앞 "카페 영업신고 서류를 공식 목록으로 다시 띄울게요. 신고 전에 식품위생교육을 먼저 받아야 해요."
 *   도구 뒤 "카페 영업신고 서류 목록을 카드에 정리했어요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요." — 같은 사실 두 번, '띄울게요' 뒤 '정리했어요'.
 *   덩어리 글자가 달라(괄호 '(6시간)' · 앞 문장) 위의 덩어리 거르기를 지났다.
 * 구조(값은 data/talk/repeat-blocks.json sentences):
 *   ① 문장마다 뜻 열쇠 — 괄호 안 말 · 굵게 표시를 빼고, 군말을 빼고, 낱말 끝 조사를 떼고, 마지막 낱말은 끝말을 떼서 띄어 쓰기 없이 잇는다(묻는 말은 '?'를 앞에).
 *      같은 열쇠(minKeyChars 이상)면 같은 내용이다 — 괄호로 덧붙인 말 · 조사 · 끝말 · 띄어쓰기 · '꼭' 같은 군말만 다른 다시 씀. 낱말 하나 · 숫자 · '없'이 다르면 다른 문장.
 *   ② 같은 내용이면 나중에 말한 자리 하나만 남긴다 — 도구 뒤 글은 도구 결과를 보고 쓴 답이라 그 덩어리를 그대로 두고, 앞서 미리 한 말을 뺀다(묻는 말로 끝나는 차례 모양도 그대로).
 *      괄호 말: 한쪽에만 있으면 합쳐 괄호 붙은 글을 나중 자리에 쓴다(운영 사례 '(6시간)'). 둘 다 있으면 낱말(공백 · 쉼표 · 가운뎃점으로 나눔)이
 *      모두 같을 때만 같은 문장이다 — 숫자는 정확히 같은 수('6시간' · '16시간', '3일' · '13일'은 다름), 낱말이 하나라도 더 있으면('5년' · '5년, 거치 2년') 둘 다 둔다.
 *   ③ '할게요'(will) 뒤에 같은 동작 · 같은 대상의 '했어요'(did)가 오면 '할게요'를 뺀다.
 *      같은 동작: 동사 마디의 앞머리가 같은 묶음(verbFamilies — 보여 주기 · 찾기 · 확인 · 만들기 · 비교). 묶음이 다르면('만들어 드릴게요' · '확인했어요') 둘 다 남는다.
 *      같은 대상: 동사 마디를 뺀 열쇠 낱말에서 '카드 · 목록' 같은 보이기 말과 '이번에는 · 한 번 더 · 새로 · 다시 · 방금' 같은 언제 · 어떻게 말을 뺀 것이 한쪽에 다 든다.
 *        (2026-12-14 운영 '이번에는 카드를 한 번 더 띄울게요.' 뒤 '카드를 새로 띄웠어요.' — 언제 · 어떻게 말을 대상으로 세어 둘 다 남았다.) 대상이 없는 '할게요'('찾아볼게요.')는 같은 묶음이면 짝.
 *      조건이 붙은 '할게요'('원하시면 · 알려 주시면 … 해 드릴게요')는 다음 차례 약속이라 짝짓지 않는다.
 *   번호 · 줄표 목록 줄은 건드리지 않는다(번호가 어긋나지 않게). 언제나 한 문장은 남는다(빈 글이 되면 원래 글).
 * 쓰는 곳: 엔진 확정 답의 마지막 고치기(lib/talk/engine.ts close) — 확정 답이 화면 말 · 기록을 바꾸므로 흐르는 동안 앞 말풍선에 보였던 글도 같은 길로 고쳐진다.
 * 규칙 시험: scripts/rule-one-turn-no-repeat.test.ts
 */
type SentenceTable = { minKeyChars: number; particles: string[]; endings: string[]; fillers: string[]; showWords: string[]; cardWords: string[]; mannerWords: string[]; times: string; will: string; did: string; verbFamilies: Record<string, string[]>; condition: string };
const SENTENCES = (raw as unknown as { sentences: SentenceTable }).sentences;
const longestFirst = (list: readonly string[]) => [...list].sort((a, b) => b.length - a.length);
const PARTICLES = longestFirst(SENTENCES.particles), ENDINGS = longestFirst(SENTENCES.endings);
const FILLERS = new Set(SENTENCES.fillers), SHOW_WORDS = new Set(SENTENCES.showWords);
const TIMES = new RegExp(SENTENCES.times, "g");
const WILL = new RegExp(SENTENCES.will), DID = new RegExp(SENTENCES.did), CONDITION = new RegExp(SENTENCES.condition);
const PAREN = /[(（][^()（）]*[)）]/g;
const WORD_BREAK = /[\s,.!?…·:;'"“”‘’「」『』<>~/[\]]+/;
const plainMarks = (text: string) => text.replace(/[*_`#]/g, "");
const stripParticle = (word: string) => { for (const particle of PARTICLES) if (word.length > particle.length && word.endsWith(particle)) return word.slice(0, -particle.length); return word; };
const stripEnding = (word: string) => { for (const ending of ENDINGS) if (word.endsWith(ending)) return word.slice(0, -ending.length); return word; };
/*
 * 대상이 아닌 말 — 보이기 말(카드 · 목록 …)과 언제 · 어떻게 말(이번에는 · 새로 · 다시 · 더 · 방금 …). 표에 적힌 꼴 그대로 둔다.
 *   문장의 낱말이 그 꼴이거나, 조사를 한 번 뗀 꼴이 그 꼴일 때만 뺀다('카드를' → '카드' · '다시는' → '다시').
 *   표의 말 쪽 조사를 떼지 않는다 — '새로' · '바로' · '결과'를 떼면 '새(새 계약서)' · '바' · '결' 같은 숨은 말이 생겨 다른 대상을 같다고 본다.
 *   '이번'은 '이번에(는)'처럼 때를 말할 때만 — '이번 달 · 이번 신고서'의 '이번'은 대상을 가린다(독립 대조 1차 FAIL, 2026-12-14).
 */
const NOT_OBJECT = new Set([...SENTENCES.showWords, ...SENTENCES.mannerWords]);
const notObject = (word: string) => NOT_OBJECT.has(word) || NOT_OBJECT.has(stripParticle(word));
/** 낱말 — 괄호 말 · 표시 · 군말을 뺀 것(조사는 그대로) */
const rawWords = (sentence: string) => plainMarks(sentence).replace(PAREN, "").split(WORD_BREAK).filter((word) => word && !FILLERS.has(word));
/** 열쇠 낱말 — 낱말에서 조사(마지막 낱말은 끝말 — predicate 가 아니면 조사)를 뗀 것 */
function keyWords(sentence: string, predicate = true): string[] {
  const words = rawWords(sentence);
  return words.map((word, index) => (predicate && index === words.length - 1 ? stripEnding(word) : stripParticle(word))).filter(Boolean);
}
/** 괄호 안 말 — 괄호마다 낱말(공백 · 쉼표 · 가운뎃점 · 빗금으로 나눔)을 한 칸 띄워 잇는다. 두 문장의 이 값이 글자 그대로 같을 때만 같은 괄호(숫자도 정확히) */
const detailOf = (sentence: string) => (plainMarks(sentence).match(PAREN) ?? []).map((part) => part.slice(1, -1).split(/[\s,，·、/]+/).filter(Boolean).join(" ")).filter(Boolean).join("|");
/** 동작 묶음 — 동사 마디(will · did 가 맞은 글)의 앞머리로 고른다. 묶음이 없으면 빈 글(짝짓지 않음) */
const FAMILIES = Object.entries(SENTENCES.verbFamilies).flatMap(([family, heads]) => heads.map((head) => [head, family] as const)).sort((a, b) => b[0].length - a[0].length);
export const verbFamily = (verb: string): string => FAMILIES.find(([head]) => verb.trim().startsWith(head))?.[1] ?? "";
/** 할게요 · 했어요의 대상 — 동사 마디를 뺀 열쇠 낱말에서 보이기 말을 뺀 것(한쪽에 든다 ⊆ 로 견줌) */
const objectOf = (sentence: string, verb: RegExp) => new Set(keyWords(plainMarks(sentence).trim().replace(verb, ""), false).filter((word) => !SHOW_WORDS.has(word)));
/** 맨 대상 — 동사 마디와 '한 번 · 두 번'(우리말 수 + 번)을 뺀 낱말에서 보이기 말 · 언제 · 어떻게 말까지 뺀 것(양쪽이 똑같을 때만 짝 — 독립 대조 2차 FAIL) */
const bareObjectOf = (sentence: string, verb: RegExp) => new Set(rawWords(plainMarks(sentence).trim().replace(verb, "").replace(TIMES, " ")).filter((word) => !notObject(word)).map(stripParticle).filter(Boolean));
const within = (small: ReadonlySet<string>, big: ReadonlySet<string>) => [...small].every((word) => big.has(word));
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && within(a, b);
/** 문장의 뜻 열쇠 — 짧으면 빈 글(견주지 않는다) · 묻는 말은 '?'를 앞에 */
const sentenceKey = (sentence: string) => { const key = keyWords(sentence).join(""); return key.length >= SENTENCES.minKeyChars ? `${/[?？]\s*$/.test(sentence) ? "?" : ""}${key}` : ""; };
const CARD_WORDS = new Set(SENTENCES.cardWords);
/** 카드 제목의 낱말(조사 뗀 꼴 함께) — 빈 대상 '했어요'가 가리키는 띄운 카드 */
const titleWords = (titles: readonly string[]) => new Set(titles.flatMap((title) => rawWords(title).flatMap((word) => [word, stripParticle(word)])));
/** 카드 · 목록 · 표 같은 화면에 띄운 것을 말하는 문장인지 */
const saysCard = (sentence: string) => rawWords(sentence).some((word) => CARD_WORDS.has(word) || CARD_WORDS.has(stripParticle(word)));
/** 횟수 — 우리말 수 + '번' 가운데 '한 번 더 · 다시 한 번'(언제 · 어떻게 말)이 아닌 것('두 번 더 · 몇 번 더'는 횟수).
 *  맨 대상으로 짝지을 때는 양쪽 횟수가 똑같아야 한다 — 한쪽에만 있어도 다름('두 번 확인할게요' · '방금 확인했어요' — 독립 대조 3 · 4차 FAIL) */
const countsOf = (sentence: string) => new Set([...plainMarks(sentence).matchAll(TIMES)].filter((hit) => {
  if (!/^한\s*번$/.test(hit[0])) return true;
  const before = hit.input.slice(0, hit.index), after = hit.input.slice(hit.index + hit[0].length);
  return !/^\s*더(?![가-힣])/.test(after) && !/다시\s*$/.test(before);
}).map((hit) => hit[0].replace(/\s+/g, "")));

/**
 * 한 차례 글에서 같은 내용의 문장을 한 번만 — 바뀐 것이 없으면 같은 글.
 * keep: 손님이 복사해 보내는 글(답글 셋 · 문자 둘)을 쓴 마지막 걸음의 글 — 그 안에서 되풀이된 문장은 되풀이된 만큼 남기고, 그보다 많은 것(도구 앞에 미리 쓴 것)만 앞에서부터 뺀다
 */
export function dropRepeatedSentences(text: string, options: { cardTitles?: readonly string[]; keep?: string } = {}): string {
  const shown = titleWords(options.cardTitles ?? []);
  if (!text.trim()) return text;
  type Unit = { text: string; key: string; detail: string; will: Set<string> | null; bareWill: Set<string> | null; counts: Set<string>; card: boolean; family: string; doneFamily: string; dropped: boolean };
  const lines = text.split("\n").map((line) => {
    if (!line.trim() || isListLine(line)) return { lead: "", units: null as Unit[] | null, line };
    const lead = line.match(/^\s*/)?.[0] ?? "";
    return { lead, line, units: sentencesOf(line).map((sentence): Unit => {
      const will = WILL.exec(plainMarks(sentence).trim());
      return { text: sentence, key: sentenceKey(sentence), detail: detailOf(sentence), will: will && !CONDITION.test(sentence) ? objectOf(sentence, WILL) : null, bareWill: will && !CONDITION.test(sentence) ? bareObjectOf(sentence, WILL) : null, counts: countsOf(sentence), card: saysCard(sentence), family: will ? verbFamily(will[0]) : "", doneFamily: "", dropped: false };
    }) };
  });
  let changed = false;
  const seen: Unit[] = [];
  const kept = new Map<string, number>();
  for (const line of (options.keep ?? "").split("\n")) if (line.trim() && !isListLine(line)) for (const sentence of sentencesOf(line)) { const key = sentenceKey(sentence); if (key) kept.set(key, (kept.get(key) ?? 0) + 1); }
  for (const unit of lines.flatMap((line) => line.units ?? [])) {
    // ①② 같은 내용 — 앞 문장을 빼고 이 자리에 더 자세한 글. 괄호 말이 둘 다 있으면 낱말이 모두 같을 때만
    if (unit.key) {
      let extra = seen.filter((before) => !before.dropped && before.key === unit.key).length + 1 - (kept.get(unit.key) ?? 1);
      for (const before of seen) {
        if (before.dropped || before.key !== unit.key) continue;
        if (extra-- <= 0) break;
        if (before.detail && unit.detail && before.detail !== unit.detail) continue;
        if (before.detail && !unit.detail) { unit.text = before.text; unit.detail = before.detail; }
        before.dropped = true; changed = true;
      }
    }
    // ③ 같은 동작 · 같은 대상의 '할게요' 뒤 '했어요' — 앞의 '할게요'를 뺀다(대상이 없는 '할게요'는 같은 동작이면)
    const done = DID.exec(plainMarks(unit.text).trim());
    const family = done ? verbFamily(done[0]) : "";
    if (done && family) {
      const did = objectOf(unit.text, DID), bareDid = bareObjectOf(unit.text, DID), didCounts = countsOf(unit.text);
      let matched = false;
      for (const before of seen) {
        if (before.dropped || !before.will || before.family !== family || kept.has(before.key)) continue;
        // 언제 · 어떻게 말을 뺀 맨 대상은 똑같을 때만 — 한쪽에 든다로 넓히면 '곧 계약서' · '어제 계약서'가 짝이 된다
        if (!before.will.size || within(before.will, did) || (did.size > 0 && within(did, before.will)) || (before.bareWill && same(before.bareWill, bareDid) && same(before.counts, didCounts))) { before.dropped = matched = true; changed = true; }
      }
      // 했어요 쪽 맨 대상이 비고 카드를 말하면('카드를 새로 띄웠어요.') 화면에 띄운 카드를 가리킨다 — 짝이 아직 없으면
      //   그 앞 같은 동작 '했어요'까지 사이의 같은 동작 '할게요'(조건 붙은 것 포함)가 딱 하나이고 카드를 말하며, 그 대상 낱말이 모두 이 차례에 띄운 카드 제목에 있을 때만 그 하나를 뺀다, 횟수가 같을 때.
      //   '내일 · 오늘 저녁에 · 안 · 글로 · 견적서'처럼 제목에 없는 말이 있으면 다른 약속이다(#911 독립 대조 1~3차 FAIL — 낱말 표 대신 띄운 카드로).
      //   2026-12-14 운영 #910 뒤 '카드에 다시 정리할게요.' + '카드를 새로 띄웠어요.' · 카드 말이 없으면 '내일 확인할게요' + '방금 확인했어요'까지 지운다(#911 독립 대조 1차 FAIL)
      if (!matched && !bareDid.size && saysCard(unit.text)) {
        const back = [...seen].reverse(), stop = back.findIndex((before) => before.doneFamily === family);
        const wills = (stop < 0 ? back : back.slice(0, stop)).filter((before) => !before.dropped && before.family === family);
        const [near] = wills;
        if (shown.size && wills.length === 1 && near.will && near.card && near.bareWill && [...near.bareWill].every((word) => shown.has(word)) && same(near.counts, didCounts)) { near.dropped = true; changed = true; }
      }
      unit.doneFamily = family;
    }
    seen.push(unit);
  }
  if (!changed) return text;
  const out = lines.flatMap((line) => {
    if (!line.units) return [line.line];
    const kept = line.units.filter((unit) => !unit.dropped).map((unit) => unit.text);
    return kept.length ? [`${line.lead}${kept.join(" ")}`] : [];
  }).join("\n").replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n").replace(/^\s*\n|\n\s*$/g, "");
  return out.trim() ? out : text;
}
