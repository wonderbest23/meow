import breaksTable from "../../data/talk/line-breaks.json";

/*
 * 화면에 그리는 글의 줄바꿈 묶기 — 말풍선 · 비교 카드 줄이 같은 함수를 쓴다(저장된 글 · 복사되는 글은 그대로, 그릴 때만).
 * 2026-12-10 점검 8차 3 · 4 · 14 · 17: 저장된 글에는 줄바꿈이 없는데 화면에서 "1. 어떤 형태로 하실 생각인가요? (" / "혼자 운영하는 …" ·
 *   "울산신용보증재단(" / "052-289-2300)에서" · "226,400원(" / "관납료 · 부가세 포함)"처럼 여는 괄호가 줄 끝에 남고, "· 집이나 방문 출장)"처럼 '·'로 시작하는 줄이 생겼다.
 *   까닭: 대화 틀이 word-break: keep-all 이라 한글 낱말 안에서는 줄을 바꾸지 않지만, iOS WebKit 은 keep-all 에서도 여는 괄호 뒤를 줄바꿈 자리로 본다(크롬은 보지 않는다).
 *   ' · '는 앞뒤 빈칸이 모두 줄바꿈 자리라 어느 엔진이든 '·'가 줄 첫머리에 올 수 있다.
 *   그래서 여는 괄호는 뒤 글자에, 닫는 괄호 · 쉼표는 앞 글자에, 닫는 괄호 뒤 조사는 괄호에 WORD JOINER(U+2060)로 붙이고, ' ·' · ' ,'의 앞 빈칸은 줄이 안 바뀌는 빈칸(U+00A0)으로 바꾼다.
 * 규칙 시험: scripts/rule-line-break-binding.test.ts(함수 · 쓰는 곳) · scripts/ui-rules.d/line-break-binding.mjs(375 · 412px 화면에서 Range 로 줄 첫머리 · 끝을 잰다)
 */
export const WORD_JOINER = "⁠";
const NBSP = " ";
const OPEN_THEN = /([([（「『【])(?=[^\s⁠])/g;
const BEFORE_CLOSE = /([^\s⁠])(?=[)\]）」』】,，])/g;
const CLOSE_PARTICLE = /([)\]）」』】])(?=[가-힣])/g;
const SPACE_BEFORE_MARK = /[ \t]+([·,，])/g;

/** 그릴 글 — 여는 괄호가 줄 끝에, '·' · ',' · ')'가 줄 첫머리에 오지 않게 묶은 글. 같은 글을 다시 넣어도 같다 */
export function bindLineBreaks(text: string): string {
  if (!text) return text;
  return text.replace(OPEN_THEN, `$1${WORD_JOINER}`).replace(BEFORE_CLOSE, `$1${WORD_JOINER}`).replace(CLOSE_PARTICLE, `$1${WORD_JOINER}`).replace(SPACE_BEFORE_MARK, `${NBSP}$1`);
}

/*
 * 줄이 안 바뀌는 묶음(nowrap) — 2026-12-10 점검 9차 2 · 6 · 14 · 17 · 20: WORD JOINER 를 넣었는데도 iOS 앱(WebKit · word-break: keep-all · text-wrap: pretty)에서
 *   "팔고 싶으세요? (" / "명품 좋아하는 …" · "226,400원(" / "관납료 · …"처럼 여는 괄호가 줄 끝에 남았다 → 괄호 둘레를 white-space: nowrap 묶음으로.
 * 2026-12-10 점검 10차 14 · 17 · 22: 괄호 둘레만 묶자 WebKit 이 빈칸 없는 낱말 안에서 줄을 바꿨다 — "복합상표 총 226," / "400원(관납료 …"(12자 상한이 숫자 가운데를 잘랐고
 *   ',' 뒤가 줄바꿈 자리) · "연 4.72%" / "예요." · "7천만" / "원," · "기준으로는 '" / "어벤져스: …". 유니코드 줄바꿈 종류에 기대지 않는 규칙 하나 — 줄은 빈칸(빈칸 · 탭 · 줄바꿈)에서만 바뀐다:
 *     (가) 숫자 · 괄호 · 따옴표 · 기호가 든 빈칸 없는 낱말(끝의 . ? ! : 는 빼고 본다)은 통째로 한 묶음
 *     (나) 숫자 낱말 + 빈칸 하나 + 단위 낱말(표 data/talk/line-breaks.json units — '7천만 원' · '3만 원' · '5 곳')은 그 빈칸을 U+00A0 으로 바꾼 한 묶음
 *     (다) 묶음 폭은 표의 maxRunEm 이하(widthEm 어림 — 320px 화면 가장 좁은 글 자리 실측에서). 더 넓은 낱말은 여는 괄호 앞 · 닫는 괄호와 쉼표 뒤(없으면 상한 자리)에서
 *          조각으로 나누고, 조각 사이는 줄바꿈 자리(wbr — boundText 가 그린다). 어느 조각도 상한을 넘지 않는다(옆으로 넘침 없음)
 *     (라) 예전 규칙 그대로 — 여는 괄호는 뒤 글자와 같은 조각 · '·' · ',' · ')'로 줄이 시작하지 않는다(bindLineBreaks)
 * 2026-12-10 점검 11차(iOS 앱): 숫자 앞 짧은 말이 줄 끝에 홀로 — '월 결제' / '40,000원' · '복합상표 총' / '226,400원' · '최고' / '24만 원 이상' · '만' / '39세' · '신용평점' / '839점' ·
 *   '(공과금' / '155,000원 별도)', 날짜가 갈림 — '2027년 6월' / '30일(수)' · '5월 1일~5월' / '31일':
 *     (마) 빈칸 하나로 이어진 날짜 낱말(숫자 + 년 · 월 · 일로 시작 — '2027년' · '30일(수)' · '1일~5월')은 통째로 한 묶음
 *     (바) 숫자로 시작하는 묶음(가 · 나 · 마)은 바로 앞 짧은 말 하나(여는 괄호 + 한글 1~4자, 숫자 없음, 앞이 빈칸이나 글 첫머리)와 U+00A0 으로 한 묶음
 *         짧은 말이 앞 낱말 끝에 여는 괄호로 붙어 있으면('240,900원(공과금 155,000원 별도)') 그 낱말을 여는 괄호 앞에서 나눠(사이는 줄바꿈 자리 wbr) 괄호 쪽을 숫자와 묶는다
 *     둘 다 폭 상한(다) 이하일 때만 — 넘으면 따로(예전 규칙)
 * 화면 쪽: components/bound-text.tsx boundText · 규칙 시험: scripts/rule-line-break-binding.test.ts · scripts/ui-rules.d/line-break-binding.mjs
 */
type BreakTable = { maxRunEm: number; units: string[]; unitTailMax: number };
const BREAKS = breaksTable as unknown as BreakTable;
export const NOWRAP_MAX_EM: number = BREAKS.maxRunEm;
const OPENERS = "([（「『【", CLOSERS = ")]）」』】";
/** 묶음 하나 — keep: 줄이 안 바뀌는 묶음(nowrap) · wbr: 바로 앞 조각과 빈칸 없이 붙었지만 그 사이가 줄바꿈 자리(넓은 낱말을 나눈 곳) */
export type LineBreakRun = { text: string; keep: boolean; wbr?: boolean };

/**
 * 글 폭 어림(글자 크기 배수) — 진짜 WebKit 실측(2026-12-10 · 말풍선 글꼴 16px: 한글 0.865 · 숫자 0.61 · % 0.906 · 영문 a 0.53 · m 0.85 · A 0.65 · W 0.95 · 쉼표 · 마침표 · 따옴표 0.28 · 괄호 0.36 · 빈칸 0.26)보다
 * 조금 넓게: 한글 · 한자 · 전각 · 그림 글자 0.9, 숫자 0.62, 영문 소문자 0.66 · 대문자 0.82, % 0.92, 빈칸 0.27, 그 밖 기호 0.45. 묶음 글자(U+2060)는 0
 */
export function widthEm(text: string): number {
  let sum = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (char === WORD_JOINER || code === 0xfe0f) continue;
    if (/[0-9]/.test(char)) sum += 0.62;
    else if (/[a-z]/.test(char)) sum += 0.66;
    else if (/[A-Z]/.test(char)) sum += 0.82;
    else if (char === "%") sum += 0.92;
    else if (/[ \u00a0\t]/.test(char)) sum += 0.27;
    else if (code < 0x2190 && !/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(char)) sum += 0.45;
    else sum += 0.9;
  }
  return Math.round(sum * 100) / 100;
}
const SPACE_RUN = /^[ \t\n\r]+$/;
/** 묶어야 할 낱말 — 한글 · 영문 글자가 아닌 글자(숫자 · 괄호 · 따옴표 · % · ~ · , · - · / · 그림 글자 …)가 든 낱말. 끝의 . ? ! : 는 빼고 본다. 한 글자 낱말('·')은 안에 줄바꿈 자리가 없다 */
const special = (token: string) => [...token].length > 1 && /[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z]/.test(token.replace(/[.?!…:;]+$/, ""));
const NUMBER_WORD = /\d[\d,.]*[십백천만억조]*$/;
const UNITS = [...BREAKS.units].sort((a, b) => b.length - a.length);
/** tokens[at](숫자 낱말) 뒤에 빈칸 하나씩 끼고 이어지는 단위 — 맞으면 단위가 차지한 낱말 수 */
function unitAfter(tokens: readonly string[], at: number): number {
  const word = tokens[at]!;
  if (!/\d/.test(word) || !NUMBER_WORD.test(word)) return 0;
  for (const unit of UNITS) {
    const words = unit.split(" ");
    const fits = words.every((part, k) => {
      const sep = tokens[at + 1 + 2 * k], next = tokens[at + 2 + 2 * k];
      if (sep !== " " || next === undefined) return false;
      if (k < words.length - 1) return next === part;
      if (!next.startsWith(part)) return false;
      const tail = next.slice(part.length);
      return !/[A-Za-z]/.test(tail) && [...tail].filter((char) => /[가-힣]/.test(char)).length <= BREAKS.unitTailMax;
    });
    if (fits) return words.length;
  }
  return 0;
}
/** 상한보다 넓은 낱말을 조각으로 — 여는 괄호 앞 · 닫는 괄호와 쉼표 · '·' · '/' 뒤를 먼저, 없으면 상한 안 가장 먼 자리(여는 괄호 바로 뒤 · 닫는 괄호 · 쉼표 바로 앞은 피한다) */
function splitWide(token: string): string[] {
  const chars = [...token], out: string[] = [];
  let start = 0;
  while (start < chars.length) {
    if (widthEm(chars.slice(start).join("")) <= NOWRAP_MAX_EM) { out.push(chars.slice(start).join("")); break; }
    let best = -1, soft = -1;
    for (let k = start + 1; k < chars.length; k++) {
      if (widthEm(chars.slice(start, k).join("")) > NOWRAP_MAX_EM) break;
      const before = chars[k - 1]!, after = chars[k]!;
      if (OPENERS.includes(before) || CLOSERS.includes(after) || /[,，·.%]/.test(after)) continue;
      soft = k;
      if (OPENERS.includes(after) || CLOSERS.includes(before) || /[,，·/]/.test(before)) best = k;
    }
    const cut = best > start ? best : soft > start ? soft : start + 1;
    out.push(chars.slice(start, cut).join(""));
    start = cut;
  }
  return out;
}

/**
 * 그릴 조각 — 기호 든 낱말 · 숫자 + 단위는 keep(줄이 안 바뀌는 묶음), 나머지는 그대로. 조각마다 bindLineBreaks 를 거친 글이라
 * 이어 붙여 묶음 글자(U+2060)를 빼고 U+00A0 을 빈칸으로 돌리면 원래 글이다. keep 조각은 NOWRAP_MAX_EM 폭 이하. 묶을 낱말이 없으면 조각 하나
 */
/** 날짜 낱말 · 짧은 말 · 숫자로 시작하는 묶음 */
const DATE_WORD = /^[([（]?\d{1,4}(?:년|월|일)/;
const SHORT_LABEL = /^[([（「『【]?[가-힣]{1,4}$/;
const STARTS_NUMBER = /^[([（]?\d/;
const TAIL_LABEL = /^(.*[^\s])([([（「『【][가-힣]{1,4})$/;
type Item = { text: string; kind: "space" | "plain" | "keep" | "wide"; date?: boolean; wbr?: boolean };

export function lineBreakRuns(text: string): LineBreakRun[] {
  if (!text) return [{ text, keep: false }];
  const tokens = text.split(/([ \t\n\r]+)/);
  // 1) 낱말 → 항목: 빈칸 · 그냥 낱말 · 묶음(기호 든 낱말 · 숫자 + 단위) · 넓은 낱말
  const items: Item[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (!token) continue;
    if (SPACE_RUN.test(token)) { items.push({ text: token, kind: "space" }); continue; }
    if (!special(token)) { items.push({ text: token, kind: "plain" }); continue; }
    const units = unitAfter(tokens, i);
    const joined = units ? tokens.slice(i, i + 1 + 2 * units).map((piece) => (piece === " " ? NBSP : piece)).join("") : "";
    if (units && widthEm(joined) <= NOWRAP_MAX_EM) { items.push({ text: joined, kind: "keep" }); i += 2 * units; continue; }
    if (widthEm(token) <= NOWRAP_MAX_EM) { items.push({ text: token, kind: "keep", date: DATE_WORD.test(token) }); continue; }
    items.push({ text: token, kind: "wide" });
  }
  const fits = (left: string, right: string) => widthEm(`${left}${NBSP}${right}`) <= NOWRAP_MAX_EM;
  // 2) (마) 빈칸 하나로 이어진 날짜 낱말 → 한 묶음. 통째로 상한을 넘으면 뒤에서부터 묶는다('2027년' | '6월 30일(수)까지예요.' — 달과 날이 먼저 붙는다)
  const isDate = (item: Item | undefined) => item?.kind === "keep" && item.date === true;
  for (let k = 0; k < items.length; k++) {
    if (!isDate(items[k])) continue;
    let end = k;
    while (items[end + 1]?.text === " " && isDate(items[end + 2])) end += 2;
    if (end === k) continue;
    const chain = items.slice(k, end + 1).filter((_, index) => index % 2 === 0).map((item) => item.text);
    const groups: string[] = [];
    for (const word of chain.reverse()) {
      if (groups.length && fits(word, groups[0]!)) groups[0] = `${word}${NBSP}${groups[0]}`;
      else groups.unshift(word);
    }
    const merged = groups.flatMap((text, index) => [...(index ? [{ text: " ", kind: "space" as const }] : []), { text, kind: "keep" as const, date: true }]);
    items.splice(k, end - k + 1, ...merged);
    k += merged.length - 1;
  }
  // 3) (바) 짧은 말 + 빈칸 하나 + 숫자로 시작하는 묶음 → 한 묶음(짧은 말 앞은 빈칸이나 글 첫머리)
  for (let k = 2; k < items.length; k++) {
    const label = items[k - 2]!, gap = items[k - 1]!, number = items[k]!;
    if (number.kind !== "keep" || !STARTS_NUMBER.test(number.text) || gap.text !== " ") continue;
    if ((label.kind !== "plain" && label.kind !== "keep") || !SHORT_LABEL.test(label.text)) continue;
    if (k > 2 && items[k - 3]!.kind !== "space") continue;
    if (!fits(label.text, number.text)) continue;
    items.splice(k - 2, 3, { text: `${label.text}${NBSP}${number.text}`, kind: "keep" });
    k -= 2;
  }
  //    앞 낱말 끝에 여는 괄호로 붙은 짧은 말 — 여는 괄호 앞에서 나눠 괄호 쪽을 숫자와(사이는 줄바꿈 자리)
  for (let k = 2; k < items.length; k++) {
    const word = items[k - 2]!, gap = items[k - 1]!, number = items[k]!;
    if (number.kind !== "keep" || !STARTS_NUMBER.test(number.text) || gap.text !== " " || word.kind !== "keep") continue;
    const match = word.text.match(TAIL_LABEL);
    if (!match || !fits(match[2]!, number.text)) continue;
    items.splice(k - 2, 3, { text: match[1]!, kind: special(match[1]!) ? "keep" : "plain" }, { text: `${match[2]}${NBSP}${number.text}`, kind: "keep", wbr: true });
  }
  // 4) 항목 → 조각
  const runs: LineBreakRun[] = [];
  const push = (run: LineBreakRun) => {
    const last = runs.at(-1);
    if (!run.keep && !run.wbr && last && !last.keep) last.text += run.text;
    else runs.push(run);
  };
  for (const item of items) {
    if (item.kind === "space" || item.kind === "plain") push({ text: item.text, keep: false });
    else if (item.kind === "keep") push({ text: item.text, keep: true, ...(item.wbr ? { wbr: true } : {}) });
    else splitWide(item.text).forEach((piece, index) => push({ text: piece, keep: special(piece), ...(index ? { wbr: true } : {}) }));
  }
  // 묶음 바로 뒤의 ' ·' · ' ,'는 묶음 안으로(줄이 안 바뀌는 빈칸 + 기호) — 넓은 묶음 끝에서 '·'가 다음 줄 첫머리로 가지 않게(크롬 · WebKit 모두 묶음 경계를 줄바꿈 자리로 본다)
  for (let k = 0; k + 1 < runs.length; k++) {
    const run = runs[k]!, next = runs[k + 1]!;
    const mark = next.keep ? null : next.text.match(/^[ \t]+[·,，]/);
    if (!run.keep || !mark || widthEm(`${run.text}${mark[0]}`) > NOWRAP_MAX_EM) continue;
    run.text += mark[0];
    next.text = next.text.slice(mark[0].length);
    if (!next.text) runs.splice(k + 1, 1);
  }
  if (runs.length === 1 && !runs[0]!.keep) return [{ text: bindLineBreaks(text), keep: false }];
  return runs.map((run) => ({ ...run, text: bindLineBreaks(run.text) }));
}
