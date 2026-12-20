/**
 * 받침에 따라 조사를 고른다 — '‘스톡사진 판매’(으)로'처럼 둘 다 적지 않게(재검증 2026-10-22).
 * 끝의 따옴표·괄호·공백은 건너뛰고 마지막 글자를 읽은 소리로 받침을 본다(2026-12-20 독립 대조: '스튜디오 3는' · 'N는' · '3예요'가 나왔다).
 *   한글: 그 글자의 받침 · 숫자: 한국어로 읽은 끝소리(3 삼 · 2 이 · 10 십 · 100 백 · 1만 만 · 1조 조, 소수는 끝 숫자) ·
 *   영문: 대문자로 끝나거나 한 글자면 글자 이름(N 엔 · L 엘 · A 에이). 소문자 낱말은 읽는 법을 알 수 없어 받침 없는 쪽을 쓴다.
 */
type Final = "none" | "rieul" | "other";

/** 숫자 0~9 를 읽은 끝소리 — 영 · 일 · 이 · 삼 · 사 · 오 · 육 · 칠 · 팔 · 구 */
const DIGIT_FINAL: readonly Final[] = ["other", "rieul", "none", "other", "none", "none", "other", "rieul", "rieul", "none"];
/** 0 으로 끝나는 수의 자리 이름 — 끝 0 의 개수로: 십 · 백 · 천 · 만(4~7) · 억(8~11) · 조(12~15) */
function placeFinal(zeros: number): Final {
  if (zeros >= 12) return "none"; // 조
  return "other"; // 십 · 백 · 천 · 만 · 억 모두 받침이 있다(ㄹ 아님)
}
/** 영문 글자 이름의 끝소리 — L 엘 · R 알은 ㄹ, M 엠 · N 엔은 받침, 나머지(에이 · 비 · 씨 …)는 받침 없음 */
const LETTER_FINAL: Readonly<Record<string, Final>> = { L: "rieul", R: "rieul", M: "other", N: "other" };

function trimTail(word: string): string {
  // 끝 따옴표를 떼고, 끝 괄호 덧말('촬영(프로필·가족)')은 앞 낱말을 본다 — 조사는 괄호 앞 말에 맞춘다
  let plain = word;
  for (let i = 0; i < 4; i++) {
    const next = plain.replace(/[\s'"‘’“”「」『』.,!?…·]+$/u, "").replace(/\s*\([^()]*\)$|\s*\[[^[\]]*\]$/u, "");
    if (next === plain) break;
    plain = next;
  }
  return plain;
}

/** 끝 글자를 읽은 소리의 받침 — 모르면 null(받침 없는 쪽을 쓴다) */
function finalSound(word: string): Final | null {
  const plain = trimTail(word);
  const code = plain.slice(-1).codePointAt(0);
  if (code != null && code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return jong === 0 ? "none" : jong === 8 ? "rieul" : "other";
  }
  const number = /(\d[\d,]*)(\.\d+)?$/.exec(plain);
  if (number) {
    if (number[2]) return DIGIT_FINAL[Number(number[2].slice(-1))];
    const digits = number[1].replace(/,/g, "");
    const last = Number(digits.slice(-1));
    if (last !== 0) return DIGIT_FINAL[last];
    const zeros = digits.length - digits.replace(/0+$/, "").length;
    return zeros === digits.length ? DIGIT_FINAL[0] : placeFinal(zeros);
  }
  const latin = /[A-Za-z]+$/.exec(plain);
  if (latin) {
    const run = latin[0], letter = run.slice(-1);
    if (run.length === 1 || /[A-Z]/.test(letter)) return LETTER_FINAL[letter.toUpperCase()] ?? "none";
  }
  return null;
}

/** 받침이 있는지 */
export function hasFinalConsonant(word: string): boolean {
  const sound = finalSound(word);
  return sound === "rieul" || sound === "other";
}

/** 으로 / 로 — ㄹ 받침은 '로' */
export function withRo(word: string): string {
  return `${word}${finalSound(word) === "other" ? "으로" : "로"}`;
}

/** 이에요 / 예요 */
export function withIeyo(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "이에요" : "예요"}`;
}

/** 을 / 를 */
export function withEul(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "을" : "를"}`;
}

/** 이 / 가 */
export function withIGa(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "이" : "가"}`;
}

/** 은 / 는 */
export function withEunNeun(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "은" : "는"}`;
}
