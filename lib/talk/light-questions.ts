import raw from "../../data/talk/light-questions.json";

/*
 * 가벼운 질문 답의 모양 — 고정 말은 코드가 쓴다(표 data/talk/light-questions.json 한 곳).
 * 2026-12-10 점검 8차 1 · 2 · 3 · 4 · 6: 7차까지 "되짚기 + 까닭 + '건너뛰셔도 돼요.' + 번호 질문 둘"이던 첫마디 답이, 지침이 조금 바뀌자(#848 — 도구 목록 · [오늘] 줄 · 사실 질문 줄)
 *   "먼저 한 가지만 짐작으로 정리해 둘게요. … 나머지 값은 제가 임시로 정해 두고 나중에 바꿀 수 있어요." · "먼저 제가 이해한 내용을 짧게 정리할게요."(뒤에 정리 없음)로 흔들리고
 *   '건너뛰셔도 괜찮아요.'가 따로 말풍선이 됐다. 모양이 AI 글에만 달려 있으면 지침이 조금만 바뀌어도 흔들린다.
 *   질문 줄(번호 · 물음표 · 괄호 안 ' · ' 보기)이 하나나 둘인 답이면:
 *     ① AI 가 쓴 건너뛰기 말(skipSentences)은 어디에 있든 문장째 빼고  ② 첫 문단의 빈 말(filler — 알리기만 하는 말 · 임시로 정해 둔다는 말)도 문장째 빼고
 *     ③ 건너뛰기 한 줄(skip)은 첫 문단 끝에 한 번(질문 바로 앞 · 같은 말풍선 — 질문 문단은 앞 문단에 붙는다, lib/talk/bubbles.ts)
 *     ④ 질문 앞 글은 남은 문장 중 첫 문장(되짚기) 하나만 — 둘째 문장(까닭 · 알림)은 뺀다(9차 1 · 3)
 *   같은 글을 다시 넣어도 같다. 규칙 시험: scripts/rule-light-question-shape.test.ts
 * 2026-12-10 점검 10차 5: ④ 가 질문한 차례의 답('유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요' → 언제 내는지 · 20일 · 출처)까지 첫 문장만 남기고 잘랐다 — 글만 보고 정했기 때문.
 *   그래서 고정 말은 첫마디 차례에만: 이 차례의 손님 말(message)이 있고, 물음이 아니고(isAsking), 질문 앞 글에 사실(숫자 · 출처 문장 — 표 factLead)이 없을 때.
 *   손님 말을 아는 곳은 엔진(lib/talk/engine.ts — 확정 답을 한 번 거른다)뿐이다. 손님 말 없이 부르면(화면이 말풍선마다 다시 거르는 lib/talk/stream-events.ts talkBubbles) 고치지 않는다.
 */
type Table = { skip: string; question: string; maxQuestions: number; skipSentences: string[]; filler: string[]; askCues: string[]; intentEnds: string[]; askStrong: string[]; factLead: string };
const TABLE = raw as unknown as Table;
export const LIGHT_SKIP: string = TABLE.skip;
export const LIGHT_QUESTION = new RegExp(TABLE.question);
const SKIPS = TABLE.skipSentences.map((pattern) => new RegExp(pattern));
const FILLERS = TABLE.filler.map((pattern) => new RegExp(pattern));
const ASKS = TABLE.askCues.map((pattern) => new RegExp(pattern));
const INTENT_ENDS = TABLE.intentEnds.map((pattern) => new RegExp(pattern));
const ASK_STRONG = TABLE.askStrong.map((pattern) => new RegExp(pattern));
const FACT_LEAD = new RegExp(TABLE.factLead);
/** 손님 말이 물음인가 — 물음표 · 물음 끝('까요 · 나요 · 는지 · ㄹ지') · '모르겠 · 궁금 · 고민' · 물음 낱말(표 askCues). 물은 차례의 답은 고정 말을 붙이지 않는다(2026-12-10 점검 10차 5) */
export function isAsking(message: string): boolean {
  const said = message.trim();
  if (ASK_STRONG.some((pattern) => pattern.test(said))) return true;
  // 뜻을 밝힌 말('~려고요' · '~싶어요' · '~준비 중이에요')로 끝나면 물음 낱말이 끼어 있어도 첫마디다(2026-12-10 점검 11차 · 표 intentEnds · scripts/rule-intent-not-question.test.ts)
  if (isIntentLine(said)) return false;
  return ASKS.some((pattern) => pattern.test(said));
}

/** 손님 말의 마지막 문장이 뜻을 밝힌 말('~려고요' · '~싶어요' · '~준비 중이에요' — 표 intentEnds)로 끝나는가 */
export function isIntentLine(message: string): boolean {
  const said = message.trim();
  const last = (said.split(/(?<=[.!?。])\s+/).filter(Boolean).at(-1) ?? said).replace(/[\s.!~…ㅎㅋ^]+$/, "");
  return INTENT_ENDS.some((pattern) => pattern.test(last));
}

const sentencesOf = (line: string) => line.trim().split(/(?<=[.!?。])\s+/).filter(Boolean);
/** 손님 말의 문장 수 */
export const sentenceCount = (message: string): number => sentencesOf(message).length;
/** 글에 가벼운 질문 줄(번호 · 물음표 · 괄호 안 ' · ' 보기)이 하나 이상, 표 maxQuestions 이하로 있는가 — 첫마디 답을 이미 썼는가(lib/talk/engine.ts) */
export function hasLightQuestions(text: string): boolean {
  const count = text.split("\n").filter((line) => LIGHT_QUESTION.test(line)).length;
  return count > 0 && count <= TABLE.maxQuestions;
}
/** 첫마디 차례의 글에서 빈 말(표 filler — 저장 · 짐작 · 임시로 정해 둠 · 나중에 바꿀 수 있음을 알리는 문장)을 문장째 뺀다 — 질문 줄이 없는 글에도(lib/talk/biz-opening.ts) */
export function dropFillerSentences(text: string): string {
  return text.split("\n").map((line) => {
    if (!line.trim() || LIGHT_QUESTION.test(line)) return line;
    const kept = sentencesOf(line).filter((sentence) => !isFiller(sentence));
    return kept.length ? kept.join(" ") : null;
  }).filter((line): line is string => line !== null).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
const isSkip = (sentence: string) => SKIPS.some((pattern) => pattern.test(sentence));
const isFiller = (sentence: string) => FILLERS.some((pattern) => pattern.test(sentence.trim()));

/** 첫마디 차례(손님 말이 물음이 아님)의 질문 줄이 하나나 둘인 답이면 고정 말을 코드가 맞춘 글, 아니면 같은 글. message(이 차례의 손님 말)가 없으면 늘 같은 글 */
export function shapeLightQuestions(text: string, message?: string): string {
  if (message === undefined || isAsking(message)) return text;
  const lines = text.split("\n");
  const at = lines.flatMap((line, index) => (LIGHT_QUESTION.test(line) ? [index] : []));
  if (!at.length || at.length > TABLE.maxQuestions) return text;
  const first = at[0]!, last = at.at(-1)!;
  // 질문 줄 사이에 다른 글이 끼면 이 모양이 아니다
  if (lines.slice(first, last + 1).some((line) => line.trim() && !LIGHT_QUESTION.test(line))) return text;
  // 질문 앞에 글(되짚기)이 없는 답 · 질문 줄만 인용한 글은 이 모양이 아니다
  if (!lines.slice(0, first).some((line) => line.trim())) return text;
  // 질문 앞 글에 사실(숫자 · 출처 문장)이 있으면 답이 든 글이다 — 손대지 않는다(10차 5)
  if (lines.slice(0, first).some((line) => FACT_LEAD.test(line))) return text;
  // 질문 앞 글은 되짚기 첫 문장 하나만(2026-12-10 점검 9차 1 · 3: '말씀하신 내용만 가지고 먼저 방향을 잡아 볼게요.' · '어떻게 팔지가 방향을 가장 많이 바꿔요.' — 지침만으로는 둘째 문장이 붙었다)
  const lead = lines.slice(0, first).flatMap((line) => sentencesOf(line)).filter((sentence) => !isSkip(sentence) && !isFiller(sentence)).slice(0, 1).join(" ");
  const questions = lines.slice(first, last + 1).filter((line) => line.trim()).map((line) => line.trim());
  const rest = lines.slice(last + 1).map((line) => (line.trim() ? sentencesOf(line).filter((sentence) => !isSkip(sentence)).join(" ") || null : "")).filter((line): line is string => line !== null)
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return [`${lead ? `${lead} ` : ""}${LIGHT_SKIP}`, questions.join("\n"), rest].filter(Boolean).join("\n\n");
}
