/*
 * 묻는 말 · 알려 달라는 말을 알아보는 낱말 규칙 — 일 이름과 상관없는 말투 규칙만 둔다(일 이름은 intent.ts).
 * 띄어쓰기는 뜻을 바꾸지 않는다: 공백을 모두 뺀 글로 견준다. 쓰는 곳: chat-ask.ts(가로채지 않을 말) · chat-offer.ts(AI 답 아래 제안).
 * 규칙 시험: scripts/agent-offer.test.ts
 */
export const squash = (text: string) => text.replace(/\s+/g, "");
/** 말끝 꾸밈 — 견주기 전에 뗀다 */
const DECOR = /[.!?？~…ㅎㅋㅠㅜ^;,]+$/;
/** 묻는 낱말 */
const ASKING_WORD = /뭐|뭔|무엇|무슨|어떻게|어떡|언제|왜|얼마|어디|누가|몇|어느|어떤/;
/** 묻는 말끝 · 모르겠다는 말끝 */
const ASKING_END = /(나요|까요|가요|니까|을까|할까|될까|일까|는지|인지|모르겠어|모르겠어요|모르겠네요|궁금해|궁금해요|궁금합니다)$/;
/** 알려 달라는 말 — '알려 줘 · 설명해 주세요 · 설명해 줄 수 있어?'. 해 달라는 것이 일이 아니라 설명이다 */
const TELL_ME = /(알려|설명해|가르쳐|말해|얘기해|이야기해|소개해|보여)(줘|줄|주(세|라|실|시|나|냐))[가-힣]*$/;

/** 설명을 해 달라는 부탁인가 — 실행 부탁으로 가로채지 않는다(대화 AI 가 답하고, 그 아래에 실행 제안이 붙는다) */
export const asksForTelling = (text: string) => TELL_ME.test(squash(text).replace(DECOR, ""));

/** 설명 · 답을 바라는 말인가(물음 · 알려 달라는 말) — 손님의 '답'(서술)은 거짓 */
export function asksToExplain(text: string): boolean {
  const said = squash(text);
  if (/[?？]/.test(said) || ASKING_WORD.test(said)) return true;
  const bare = said.replace(DECOR, "");
  return ASKING_END.test(bare) || TELL_ME.test(bare);
}

