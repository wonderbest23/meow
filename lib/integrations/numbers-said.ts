/*
 * 글에 적힌 수 — '9천원' · '9,000원' · '구천 원' · '만이천원'은 같은 수로 견준다. 읽는 곳: 계약서 약속의 근거(document-promises.ts) · AI 가 넘긴 시급이 손님 말에 있나(document-fields.ts) · 이 대화에서 쓴 계약서인가(contract-person.ts)
 * 규칙 시험: scripts/rule-doc-edit-changes.test.ts ⑤ · scripts/rule-sign-doc-terms.test.ts 6-8)
 */
const DIGIT = "영일이삼사오육칠팔구", UNIT: Record<string, number> = { 십: 10, 백: 100, 천: 1000, 만: 10_000, 억: 100_000_000 };
/** '9천' · '1만5천' · '오십만' → 수. 만 · 억은 앞에 쌓인 수에 곱한다 */
function valueOf(text: string): number {
  let total = 0, block = 0, now: number | null = null;
  for (const [part] of text.replace(/[,\s]/g, "").matchAll(/\d+(?:\.\d+)?|[가-힣]/g)) {
    const unit = UNIT[part];
    if (!unit) { now = DIGIT.includes(part) ? DIGIT.indexOf(part) : Number(part); continue; }
    if (unit < 10_000) block += (now ?? 1) * unit; else { total += ((block + (now ?? 0)) || 1) * unit; block = 0; }
    now = null;
  }
  return total + block + (now ?? 0);
}
/** 글에 적힌 수 — '9천원' · '9,000원' · '구천 원'은 같은 수다(한글로 쓴 수는 '원 · 개월'이 붙은 것만). 단위(만 · 천)로 이어진 것만 한 수다 — '매달 10, 5만원'은 10 과 5만 */
const NUMBER = "\\d+(?:,\\d{3})*(?:\\.\\d+)?", UNITS = "\\s*[십백천만억]+", NUMBERS = new RegExp(`(?:${NUMBER}${UNITS}\\s*)*${NUMBER}(?:${UNITS})?|[영일이삼사오육칠팔구십백천만억]{1,24}(?=\\s*(?:원|개월|퍼센트|프로))|(?<![가-힣])[일이삼사오육칠팔구]?[십백][일이삼사오육칠팔구십]*(?=\\s*(?:일|시간|분|명|회)(?![가-힣]))|(?<![가-힣])[일이삼사오육칠팔구십백천]+[십백천만억](?![가-힣]*[개년월일])`, "g");
/** 우리말로 센 수 — '석 달' · '두 배' */
const NATIVE: Record<string, number> = { 한: 1, 두: 2, 세: 3, 석: 3, 네: 4, 넉: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20 }, NATIVES = new RegExp(`(?<![가-힣])(${Object.keys(NATIVE).join("|")})(?=\\s*(?:달|배|번|시간|명|주|해|끼|잔|개|날))`, "g"), DAYS: Record<string, number> = { 이틀: 2, 사흘: 3, 나흘: 4, 닷새: 5, 열흘: 10, 보름: 15 };
export const numbersIn = (text: string) => { const plain = text.normalize("NFKC"); return [...[...plain.matchAll(NUMBERS)].map(([run]) => valueOf(run)), ...[...plain.matchAll(NATIVES)].map(([, word]) => NATIVE[word!]!), ...Object.keys(DAYS).filter((word) => plain.includes(word)).map((word) => DAYS[word]!)]; };
/** 글에 적힌 금액('원'이 붙은 수) */
export const moneyIn = (text: string) => [...text.normalize("NFKC").matchAll(new RegExp(`(?:(?<!\\d)${NUMBER}(?:${UNITS})?|[일이삼사오육칠팔구십백천만억]{1,24})\\s*원`, "g"))].flatMap(([run]) => numbersIn(run));
/** 금액일 수 있는 수 — 바로 뒤에 날짜 · 시간 · 횟수 단위가 붙은 수('12월 20일 · 5시 · 3개월')는 뺀다. '시급 11500으로'처럼 '원' 없이 말한 것은 남는다. '20일'을 시급 20원의 근거로 삼았다(2026-12-28 독립 대조) */
const COUNTED = /(?<![\d,.])\d[\d,.]*(?=(?:년|월(?!급)|일(?!급|당)|시(?!급)|분|명|개|주(?!급)|세|살|번|호|층|동|회|차|끼|잔|%|퍼센트|프로))/g;
export const amountsIn = (text: string) => numbersIn(text.normalize("NFKC").replace(COUNTED, " "));
/** 올리고 내리는 폭 — '시급 500원 올려 주세요 · 500원 더 줄게요 · 10% 인상'. 그 수는 새 시급이 아니라 바뀌는 폭이다('12,000원으로 올려'는 새 시급) */
const CHANGED = new RegExp(`(?<![\\d,.])(${NUMBER}(?:${UNITS})?|(?<![가-힣])[일이삼사오육칠팔구십백천만억]{1,24})\\s*(원|%|퍼센트|프로)\\s*(?:씩|만|을|를|정도)?\\s*(더\\s*(?=줄|주|드|쳐|얹)|(?:더\\s*)?(?:올려|올리|올릴|올렸|인상|높여|높이|내려|내리|내릴|낮춰|낮추|깎|줄여|줄이))`, "g");
/** 바뀌는 폭을 덜어 낸 글 */
export const withoutChange = (text: string) => text.normalize("NFKC").replace(CHANGED, " ");
/** 지금 금액에 이 말대로 올리거나 내린 금액 — 그런 말이 없으면 빈 목록 */
export function changedFrom(amount: number, text: string): number[] {
  return [...text.normalize("NFKC").matchAll(CHANGED)].flatMap(([, run, unit, verb]) => {
    const size = numbersIn(`${run}원`)[0] ?? 0, by = unit === "원" ? size : Math.round((amount * size) / 100), next = /^(?:더\s*)?(?:올|인|높|$)/.test(verb!) ? amount + by : amount - by;
    return size > 0 && next > 0 ? [next] : [];
  });
}
/** 손님이 말한 금액 전부 — 말한 금액과, 그 위에 차례로 올리고 내린 금액(많아도 40개) */
export function amountsOver(lines: readonly string[]): Set<number> {
  const all = new Set<number>();
  for (const line of lines) { const text = String(line ?? ""); for (const amount of amountsIn(withoutChange(text))) all.add(amount); for (const amount of [...all].slice(-40)) for (const next of changedFrom(amount, text)) all.add(next); }
  return all;
}
