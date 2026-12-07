/*
 * 끝말 거름 — 두뇌가 손님에게 쓴 말(finish.summary · give_up.reason · ask_human.message · ask_choice.question — 엔진 runner.ts 가 모두 이 그물로)에서 두뇌 자신의 도구 · 능력 · 한계 이야기를 뺀다.
 * 지시문 규칙(claude-brain.ts FINISH_WORDS_RULE)이 먼저고, 이것은 코드 쪽 그물이다. 사이트 · 사업마다 다른 말이 아니라 '도구 이야기'라는 한 종류의 표.
 * 2026-12-07 운영 끝말: '화면을 직접 볼 수 없어서 장바구니에 담긴 것은 확인하지 못했어요.' · '브라우저를 닫는 기능이 없어서 창은 그대로 열려 있어요.'
 *
 *   clause    까닭 마디만 뺀다(뒤의 사실은 남긴다) — '화면을 볼 수 없어서 X는 확인하지 못했어요' → 'X는 확인하지 못했어요'
 *   sentence  문장을 통째로 뺀다 — 손님이 할 수 있는 일이 없는 문장
 * 다 빠지면 fallback 한 줄. 규칙 시험: scripts/run-finish-words.test.ts(표의 예마다 빠짐 · 남김을 본다)
 * 이 파일은 다른 파일을 가져오지 않는다.
 */
export type InternalTalk = { id: string; mode: "clause" | "sentence"; pattern: RegExp; /** 이 꼴이 든 문장 — 시험이 걸러지는지 본다 */ examples: readonly string[] };

/** 끝말이 다 걸러졌을 때 한 줄(알림 표 lib/notice/table.ts 의 글과 겹치지 않게 — 작업 서버 이미지는 그 표를 싣지 않는다) */
export const FINISH_FALLBACK = "말씀하신 일을 끝냈어요";

const CAUSE = "(?:어서|아서|으므로|기\\s*때문에|는\\s*바람에)";
/** '화면이'와 '보이지 않아' 사이에 끼는 꾸미는 말(0~2개) — 정해진 낱말 · '-히 · -하게' 꼴 */
const SEE_ADVERBS = "(?:(?:제대로|잘|아직|지금|전혀|정확히|직접|완전히|분명히|또렷이|도무지|여전히|계속|현재|더|다시|충분히|[가-힣]{1,4}(?:히|하게))\\s+){0,2}";
/** 못 봄 · 안 보임 · 표시 안 됨 + 까닭을 잇는 끝 — 문장 끝('보이지 않아요')은 아니다(뒤에 한글이 붙지 않을 때만) */
const NOT_SEEN = [
  "(?:보이|표시되|나타나)지\\s*않(?:아서|아|으므로|기\\s*때문에|는\\s*바람에)",
  "안\\s*(?:보여서|보여|보이므로|보이기\\s*때문에|보이는\\s*바람에|표시돼서|표시되어서|표시돼)",
  "(?:보|읽|확인하)지\\s*못(?:해서|해|하므로|하기\\s*때문에|한\\s*바람에)",
  "못\\s*(?:봐서|봐|보아서|보므로|보기\\s*때문에|읽어서|확인해서)",
].join("|");
export const INTERNAL_TALK: readonly InternalTalk[] = [
  { id: "see_screen", mode: "clause", pattern: new RegExp(`화면(?:을|이)?\\s*(?:직접\\s*)?(?:볼|보지|확인할|읽을)\\s*수\\s*(?:가\\s*)?없${CAUSE},?\\s*`), examples: ["화면을 직접 볼 수 없어서 장바구니에 담긴 것은 확인하지 못했어요.", "화면을 볼 수 없기 때문에 결과는 확인하지 못했어요."] },
  // 2026-12-07 운영 넘겨받기 글: '장바구니 버튼을 눌렀지만 화면이 보이지 않아 담긴 것을 확인하지 못했어요.' · 다음 실행: '화면이 제대로 보이지 않아 …'(꾸미는 말이 낀 꼴)
  // '화면(이 · 을) + 꾸미는 말 0~2개 + 못 봄 · 안 보임 · 표시 안 됨 + 까닭 잇는 말' 전반 — 꾸미는 말은 정해진 낱말과 '-히 · -하게' 꼴만(사이트 사실 '화면이 바뀌어서 버튼이 …'는 잡지 않는다)
  { id: "screen_not_shown", mode: "clause", pattern: new RegExp(`화면(?:이|가|을|를|은|는)?\\s*${SEE_ADVERBS}(?:${NOT_SEEN})(?![가-힣])\\s*,?\\s*`), examples: ["장바구니 버튼을 눌렀지만 화면이 보이지 않아 담긴 것을 확인하지 못했어요.", "화면이 안 보여서 결과를 확인하지 못했어요.", "화면이 제대로 보이지 않아 장바구니에 담겼는지 확인하지 못했어요.", "화면을 잘 못 봐서 결과를 확인하지 못했어요.", "화면이 제대로 표시되지 않아 담겼는지 확인하지 못했어요.", "화면을 정확히 확인하지 못해서 담겼는지 모르겠어요."] },
  { id: "see_screen_bare", mode: "sentence", pattern: /화면(?:을|이)?\s*(?:직접\s*)?(?:볼|보지|확인할|읽을)\s*수\s*(?:가\s*)?없/, examples: ["저는 화면을 직접 볼 수 없어요.", "화면을 볼 수가 없었어요."] },
  { id: "browser", mode: "sentence", pattern: /(?:브라우저|browser)[^.!?]*(?:닫|열려|열어\s*두|그대로)|(?:창|탭)(?:을|를|은|는)?\s*닫는\s*(?:기능|도구|방법)/i, examples: ["브라우저를 닫는 기능이 없어서 창은 그대로 열려 있어요.", "브라우저 창은 열어 두었어요.", "탭을 닫는 기능이 없어요."] },
  { id: "own_tools", mode: "sentence", pattern: /(?:도구|툴)(?:이|가|은|는)?\s*없|(?:제게|저에게|저한테|저는|제가)[^.!?]*(?:기능|도구|권한)(?:이|가|은|는)?\s*없/, examples: ["그 일을 할 도구가 없어서 멈췄어요.", "제게는 창을 닫는 기능이 없어요."] },
  { id: "screenshot", mode: "sentence", pattern: /스크린\s*샷|screenshot|화면\s*(?:그림|캡처|이미지)(?:을|를|이|가)?\s*(?:받|찍|볼|못)/i, examples: ["스크린샷을 다시 받아 확인했어요.", "화면 그림을 받지 못했어요."] },
  { id: "coordinates", mode: "sentence", pattern: /좌표|coordinate/i, examples: ["좌표로 단추를 눌렀어요."] },
];

/** 거르지 않아야 하는 끝말 — 사이트 · 손님 일에 대한 말(시험이 그대로 남는지 본다) */
export const KEEP_EXAMPLES: readonly string[] = [
  "'어린 왕자' 1권을 장바구니에 담았어요.",
  "그 뒤 나온 작은 창은 닫았어요.",
  "장바구니 보기는 누르지 않았고 결제도 하지 않았어요.",
  "화면에 '장바구니에 담았습니다' 알림이 떴어요.",
  "이 사이트에는 예약 기능이 없어서 전화로 문의하셔야 해요.",
  "장바구니 개수가 1로 바뀌었어요.",
  "청소 도구 세트를 장바구니에 담았어요.",
  "평점은 4.5점이고 가격은 12,500원이에요.",
];

/** 문장 나누기 — 마침표 뒤에 빈칸이 올 때만(3.5 · 1.2만 같은 숫자는 나누지 않는다) */
const SENTENCES = (text: string) => text.split(/(?<=[.!?。])\s+/);

/** 끝말에서 도구 이야기를 뺀다. 다 빠지면 fallback */
export function cleanFinishWords(text: string, fallback: string): string {
  const kept: string[] = [];
  for (const raw of SENTENCES(text)) {
    let sentence = raw.trim();
    if (!sentence) continue;
    let drop = false;
    for (const rule of INTERNAL_TALK) {
      if (!rule.pattern.test(sentence)) continue;
      if (rule.mode === "sentence") { drop = true; break; }
      sentence = sentence.replace(rule.pattern, "").trim();
    }
    if (drop || !/[가-힣]{2}/.test(sentence)) continue;
    kept.push(sentence);
  }
  const out = kept.join(" ").replace(/\s+/g, " ").trim();
  return out || fallback;
}
