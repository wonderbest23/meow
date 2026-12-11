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
/** ' ·' · ' ,' · ' /'(고르는 말 사이 가름 — 14차 5 '/ 세금계산서를 발행해요')의 앞 빈칸 — 가름 글자는 앞 줄 끝에 남는다 */
const SPACE_BEFORE_MARK = /[ \t]+([·,，/])/g;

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
/*
 * 2026-12-10 점검 12 · 13차(iOS 앱): 아직 갈린 자리 — '… · 월' / '결제 40,000원' · '세' / '곳이 같아요.' · '<프레디의' / '피자가게 2>' · '(관납료' / '포함)' · '(수도권' / '일부)' ·
 *   '(신용평점 839점' / ' 이하)이'(빈칸으로 시작하는 줄 — WebKit 은 묶음 경계를 줄바꿈 자리로 보고, pre-wrap 말풍선은 줄 첫머리 빈칸을 지우지 않는다):
 *     (사) 숫자로 시작하는 묶음은 바로 앞 짧은 말 둘까지(표 labelWordsMax · 먼 쪽만 여는 괄호 허용)와 한 묶음
 *     (아) 셈 말(표 numberWords) + 빈칸 하나 + 세는 말(표 counters)로 시작하는 낱말 → 한 묶음
 *     (자) 무리(표 groups — 괄호는 낱말 셋 · 꺾쇠 제목은 다섯 이하)는 여는 글자부터 닫는 글자 낱말까지 통째로 한 묶음. 앞 낱말 끝에 붙은 '여는 괄호 + 한글 1~4자'는
 *          통째로 넘치면 여는 괄호 앞에서 나눈다(사이는 줄바꿈 자리 wbr)
 *     (차) 묶음 바로 뒤의 빈칸 하나는 묶음 끝에 넣는다(묶음 끝 빈칸은 줄 끝에서 사라지고, 줄은 그 뒤에서 바뀐다)
 *     모두 폭 상한(다) 이하일 때만 — 넘으면 예전 규칙. 픽 알약은 줄 이름 끝 낱말과 한 묶음(pickNameParts · 아래)
 * 2026-12-10 점검 14차 5 · 17 · 22(iOS 앱): '7천만' / '원(5년)이에요.' · '‘어벤져스:' / '둠스데이’가' · '3.3%를 떼고 받아요' / '/ 세금계산서를 발행해요':
 *     (타) 숫자 + 단위는 뒤에 괄호 무리가 붙어도 한 묶음 — 단위 뒤 조사 수에서 괄호 무리를 빼고, 통째로 넓으면 괄호 앞에서 나눈다(괄호 쪽이 다음 줄로)
 *     (파) 따옴표 제목(‘…’ · “…” · '…')도 꺾쇠 제목처럼 무리(표 groups)
 *     (하) 고르는 말 사이 ' / '의 앞 빈칸은 줄이 안 바뀌는 빈칸 — '/'로 시작하는 줄 없음('·' · ','와 같다)
 * 2026-12-11 점검 21차 1 ~ 4 · 6 · 16(iOS 앱): '…어디쯤인가요? (집' / '근처 · 상가 밀집 지역 · …' · '포스커넥트 안내 시세 · 카드 단말기' / '유선':
 *     (긴 괄호 무리) 쉼표 마디처럼 ' · ' · ' / ' 마디도 낱말 셋 이하면 한 묶음 — 여는 괄호로 시작하는 첫 마디가 더 길면 여는 괄호 낱말 + 다음 낱말만 한 묶음
 *     (더) 마침표 · 물음표 없이 끝나는 글(이름 · 제목 줄)의 글 끝 ' · ' 뒤 마디(낱말 2~3개)는 한 묶음. 모두 폭 상한 이하일 때만
 */
type BreakGroup = { open: string; close: string; maxWords: number };
type BreakTable = { maxRunEm: number; bubbleRunEm: number; units: string[]; unitTailMax: number; numberWords: string[]; counters: string[]; labelWordsMax: number; clauseWordsMax: number; widowMax: number; widowMinEm: number; boundBefore: string[]; groupScanMax: number; groups: BreakGroup[] };
const BREAKS = breaksTable as unknown as BreakTable;
export const NOWRAP_MAX_EM: number = BREAKS.maxRunEm;
/** 말풍선 안 묶음 폭 상한(표 bubbleRunEm — 말풍선 글 자리는 카드 줄보다 넓다 · 17차 13) */
export const BUBBLE_MAX_EM: number = BREAKS.bubbleRunEm;
const OPENERS = "([（「『【", CLOSERS = ")]）」』】";
/** 묶음 하나 — keep: 줄이 안 바뀌는 묶음(nowrap) · wbr: 바로 앞 조각과 빈칸 없이 붙었지만 그 사이가 줄바꿈 자리(넓은 낱말을 나눈 곳) */
export type LineBreakRun = { text: string; keep: boolean; wbr?: boolean; /** 묶음 바로 뒤 빈칸 하나 — 화면은 white-space: normal(줄 첫머리 · 끝에서 사라진다) */ gap?: boolean };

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
/** 닫힌 괄호 무리 하나('(5년)') — 단위 뒤 조사 수를 셀 때 뺀다 */
const BRACKET_GROUP = /[([（][^()[\]（）]*[)\]）]/g;
const NUMBER_WORDS = new Set(BREAKS.numberWords);
/** 앞 낱말에 붙는 한 글자 매인 말(표 boundBefore) */
const BOUND_BEFORE = new Set(BREAKS.boundBefore);
const COUNTERS = [...BREAKS.counters].sort((a, b) => b.length - a.length);
/** 세는 말로 시작하고 뒤가 조사 · 기호(한글 unitTailMax 자까지)뿐인 낱말인가 */
const counterWord = (word: string | undefined) => word !== undefined && COUNTERS.some((counter) => {
  if (!word.startsWith(counter)) return false;
  const tail = word.slice(counter.length);
  return !/[A-Za-z0-9]/.test(tail) && [...tail].filter((char) => /[가-힣]/.test(char)).length <= BREAKS.unitTailMax;
});

/** '믿을 수 있는 픽' 알약 폭 어림(줄 이름 글자 크기 배수 — 알약 글 12px 굵게 일곱 자 + 좌우 8 · 이름 15px 기준 약 6.2em, 여유를 두어 6.5) */
export const PICK_BADGE_EM = 6.5;
/**
 * 표가 붙는 줄(줄 이름 칸)에서 '끝 괄호 무리 + 표'가 한 줄로 설 수 있는 폭(이름 글자 크기 배수) — 320 폭 가격 비교 카드 이름 칸 약 13.6em 실측(사진 없는 줄 · 15px)에서 여유를 두어 13.4.
 * 2026-12-11 사장님이 본 375 화면: '세무회계 상수(김광택' / '세무사) [픽]' — 괄호 무리 안에서 갈렸다. 무리 + 표가 이 폭 안이면 무리 앞에서 줄을 바꾼다('세무회계 상수' / '(김광택 세무사) [픽]')
 */
export const TAG_LINE_EM = 13.4;
/** 글 끝의 닫힌 괄호 무리가 시작하는 자리(없으면 -1) — '상수(김광택 세무사)' → 2 */
const tailGroupAt = (text: string) => { const found = /[([（][^([（)\]）]*[)\]）]$/.exec(text); return found ? found.index : -1; };
/**
 * 글 + 끝 표 나눔 — 글의 묶음들(lineBreakRuns) 가운데 마지막 묶음(그냥 글이면 마지막 낱말)을 tail 로 떼어 표와 한 묶음으로 그리게 한다(components/bound-text.tsx boundTextWithTag).
 * 떼어 낸 앞 빈칸은 사이 빈칸 조각(gap)으로 runs 끝에 둔다. 끝 묶음 + 표가 상한을 넘으면 그 묶음의 마지막 빈칸에서 갈라 마지막 낱말만 표와 묶는다.
 * 그 낱말 + 표 폭(PICK_BADGE_EM)도 상한을 넘으면 tail 은 null(묶지 않는다 — 옆으로 넘치지 않게).
 * 2026-12-11 사장님 '제목 옆에 카테고리 하나로' — 표만 홀로 다음 줄에 서지 않는다. 규칙 시험: scripts/rule-card-text-plain.test.ts · scripts/rule-line-break-binding.test.ts 7
 */
export function tagTailRuns(text: string, max: number = NOWRAP_MAX_EM): { runs: LineBreakRun[]; tail: string | null } {
  const runs = lineBreakRuns(text.trim(), max);
  const last = runs.at(-1);
  if (!last) return { runs, tail: null };
  const fits = (piece: string) => widthEm(piece) + PICK_BADGE_EM <= max;
  if (last.keep) {
    if (fits(last.text)) return { runs: runs.slice(0, -1), tail: last.text };
    // 끝 괄호 무리 + 표가 한 줄(TAG_LINE_EM)에 서면 무리 앞에서 줄을 바꾼다 — 무리 안('(김광택' / '세무사)')에서 가르지 않는다. 무리 앞이 빈칸이면 사이 빈칸 조각, 붙어 있으면 줄바꿈 자리(wbr)
    const open = tailGroupAt(last.text);
    if (open >= 0 && widthEm(last.text.slice(open)) + PICK_BADGE_EM <= TAG_LINE_EM) {
      const head = last.text.slice(0, open), before = head.replace(/[\s\u00a0\u2060]+$/, "");
      const joint: LineBreakRun[] = before ? [before.length < head.length ? { text: " ", keep: false, gap: true } : { text: "", keep: false, wbr: true }] : last.wbr ? [{ text: "", keep: false, wbr: true }] : [];
      return { runs: [...runs.slice(0, -1), ...(before ? [{ ...last, text: before }] : []), ...joint], tail: last.text.slice(open) };
    }
    // 무리 + 표도 한 줄에 못 서면(긴 괄호 무리) 묶음의 마지막 빈칸에서 한 번만 가른다: 표만 홀로 줄을 차지하는 것보다 무리가 갈리는 쪽
    const cut = Math.max(last.text.lastIndexOf("\u00a0"), last.text.lastIndexOf(" "));
    const word = cut < 0 ? "" : last.text.slice(cut + 1);
    if (!word || !fits(word)) return { runs, tail: null };
    return { runs: [...runs.slice(0, -1), { ...last, text: last.text.slice(0, cut) }, { text: " ", keep: false, gap: true }], tail: word };
  }
  const at = last.text.lastIndexOf(" ");
  const word = at < 0 ? last.text : last.text.slice(at + 1);
  if (!word || !fits(word)) return { runs, tail: null };
  const rest = at < 0 ? [] : [{ text: last.text.slice(0, at), keep: false, ...(last.wbr ? { wbr: true } : {}) }, { text: " ", keep: false, gap: true }];
  return { runs: [...runs.slice(0, -1), ...rest.filter((run) => run.text)], tail: at < 0 && last.wbr ? null : word };
}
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
      // (타) 단위 바로 뒤 괄호 무리('원(5년)이에요.')는 뒤 조사 수에서 뺀다 — 14차 17 '7천만' / '원(5년)이에요.'
      const tail = next.slice(part.length).replace(BRACKET_GROUP, "");
      return !/[A-Za-z]/.test(tail) && [...tail].filter((char) => /[가-힣]/.test(char)).length <= BREAKS.unitTailMax;
    });
    if (fits) return words.length;
  }
  return 0;
}
/** 상한보다 넓은 낱말을 조각으로 — 여는 괄호 앞 · 닫는 괄호와 쉼표 · '·' · '/' 뒤를 먼저, 없으면 상한 안 가장 먼 자리(여는 괄호 바로 뒤 · 닫는 괄호 · 쉼표 바로 앞은 피한다) */
function splitWide(token: string, max: number = NOWRAP_MAX_EM): string[] {
  const chars = [...token], out: string[] = [];
  let start = 0;
  while (start < chars.length) {
    if (widthEm(chars.slice(start).join("")) <= max) { out.push(chars.slice(start).join("")); break; }
    let best = -1, soft = -1;
    for (let k = start + 1; k < chars.length; k++) {
      if (widthEm(chars.slice(start, k).join("")) > max) break;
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

/** 큰 자리로 끝나는 숫자 낱말 — 나눠 쓴 금액의 앞 조각('11만' · '1억' · '3천' · '(2천만') */
const AMOUNT_PART = /^[([（]?\d[\d,.]*[십백천만억조]+$/;
/** 짧은 괄호 무리 — items[at] 이 여는 괄호로 시작하고, 그 무리가 표 groups 의 낱말 수 안에서 닫히나 */
function shortGroupAt(items: readonly Item[], at: number): boolean {
  const first = items[at]!.text, open = first[0]!;
  const group = BREAKS.groups.find((item) => item.open === open);
  if (!group) return false;
  let words = 0;
  for (let k = at; k < items.length; k += 2) {
    const item = items[k]!;
    if (item.kind === "space" || item.kind === "wide") return false;
    words += item.text.split(NBSP).length;
    if (words > group.maxWords) return false;
    if (item.text.indexOf(group.close, k === at ? 1 : 0) >= 0) return true;
    if (items[k + 1]?.text !== " ") return false;
  }
  return false;
}
/** (너) 여는 괄호 앞 줄바꿈 자리 없애기 — lineBreakRuns 3-3 */
function attachShortGroups(items: Item[], max: number): void {
  for (let k = 1; k < items.length; k++) {
    const cur = items[k]!;
    if (cur.kind === "space" || !/^[(（]/.test(cur.text) || !shortGroupAt(items, k)) continue;
    // 바로 앞: 빈칸 없이 붙은 조각(wbr) 또는 글 가운데의 빈칸 하나
    const spaced = items[k - 1]!.text === " ";
    const at = spaced ? k - 2 : k - 1;
    const prev = items[at];
    if (!prev || prev.kind === "space" || prev.kind === "wide" || (!spaced && !cur.wbr)) continue;
    if (spaced && /[.!?…:]$/.test(prev.text)) continue;
    const joint = spaced ? NBSP : "";
    const words = prev.text.split(NBSP);
    let from = -1;
    // 숫자 + 단위('7천만 원' · '12 만 원')는 가르지 않는다 — 숫자가 든 낱말 · 여러 낱말 단위의 앞 낱말 바로 뒤에서는 나누지 않는다
    const unitHead = (word: string) => /\d/.test(word) || UNITS.some((unit) => unit.includes(" ") && unit.split(" ")[0] === word);
    for (let m = 0; m < words.length; m++) if ((m === 0 || !unitHead(words[m - 1]!)) && widthEm(`${words.slice(m).join(NBSP)}${joint}${cur.text}`) <= max) { from = m; break; }
    if (from < 0) continue;
    const head = words.slice(0, from).join(NBSP), tail = `${words.slice(from).join(NBSP)}${joint}${cur.text}`;
    const next: Item[] = head ? [{ text: head, kind: "keep", ...(prev.wbr ? { wbr: true } : {}) }, { text: " ", kind: "space" }, { text: tail, kind: "keep" }] : [{ text: tail, kind: "keep", ...(prev.wbr ? { wbr: true } : {}) }];
    items.splice(at, k - at + 1, ...next);
    k = at + next.length - 1;
  }
}

export function lineBreakRuns(text: string, max: number = NOWRAP_MAX_EM): LineBreakRun[] {
  if (!text) return [{ text, keep: false }];
  const tokens = text.split(/([ \t\n\r]+)/);
  // 0) (거) 나눠 쓴 한 금액('11만 2,500원' · '1억 2천만 원' · '3천 500원') — 큰 자리(십 · 백 · 천 · 만 · 억 · 조)로 끝나는 숫자 낱말 + 빈칸 하나 + 숫자로 시작하는 낱말은 한 낱말(사이는 U+00A0).
  //    2026-12-10 점검 17차 19: 비교 카드 가격 줄 '… 올린 값 11만' / '2,500원)' · '18만' / '7,500원)'. 폭 상한 이하일 때만
  for (let i = 0; i + 2 < tokens.length; i++) {
    while (i + 2 < tokens.length && AMOUNT_PART.test(tokens[i]!) && tokens[i + 1] === " " && /^\d/.test(tokens[i + 2]!) && widthEm(`${tokens[i]}${NBSP}${tokens[i + 2]}`) <= max) {
      tokens.splice(i, 3, `${tokens[i]}${NBSP}${tokens[i + 2]}`);
    }
  }
  // 1) 낱말 → 항목: 빈칸 · 그냥 낱말 · 묶음(기호 든 낱말 · 숫자 + 단위) · 넓은 낱말
  const items: Item[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (!token) continue;
    if (SPACE_RUN.test(token)) { items.push({ text: token, kind: "space" }); continue; }
    // (아) 셈 말 + 세는 말('세 곳이')
    if (NUMBER_WORDS.has(token) && tokens[i + 1] === " " && counterWord(tokens[i + 2]) && widthEm(`${token}${NBSP}${tokens[i + 2]}`) <= max) { items.push({ text: `${token}${NBSP}${tokens[i + 2]}`, kind: "keep" }); i += 2; continue; }
    if (!special(token)) { items.push({ text: token, kind: "plain" }); continue; }
    const units = unitAfter(tokens, i);
    const joined = units ? tokens.slice(i, i + 1 + 2 * units).map((piece) => (piece === " " ? NBSP : piece)).join("") : "";
    if (units && widthEm(joined) <= max) { items.push({ text: joined, kind: "keep" }); i += 2 * units; continue; }
    // (타) 숫자 + 단위 + 괄호 무리가 통째로 넓으면 괄호 앞에서 나눈다 — 단위는 숫자와, 괄호 무리는 다음 줄로 갈 수 있다(사이는 줄바꿈 자리 wbr)
    if (units) {
      const cut = joined.search(/[([（]/);
      const head = cut > 0 ? joined.slice(0, cut) : "", rest = cut > 0 ? joined.slice(cut) : "";
      if (head && !/[\s\u00a0]$/.test(head) && widthEm(head) <= max) {
        items.push({ text: head, kind: "keep" }, { text: rest, kind: widthEm(rest) <= max ? "keep" : "wide", wbr: true });
        i += 2 * units;
        continue;
      }
    }
    if (widthEm(token) <= max) { items.push({ text: token, kind: "keep", date: DATE_WORD.test(token) }); continue; }
    items.push({ text: token, kind: "wide" });
  }
  const fits = (left: string, right: string) => widthEm(`${left}${NBSP}${right}`) <= max;
  // 1-2) (자) 무리 — 꺾쇠 제목 · 짧은 괄호 무리를 통째로(여는 글자가 든 묶음부터 짝 닫는 글자가 든 낱말까지, 빈칸 하나씩)
  for (let k = 0; k < items.length; k++) {
    const first = items[k]!;
    if (first.kind !== "keep") continue;
    let found: { group: BreakGroup; at: number } | null = null;
    for (const group of BREAKS.groups) {
      const at = first.text.lastIndexOf(group.open);
      // 여닫는 글자가 같은 따옴표(')는 낱말 첫머리(또는 여는 괄호 바로 뒤)에 있을 때만 여는 글자 — 낱말 끝의 '는 닫는 글자
      if (at < 0 || (group.open === group.close && at > 0 && !OPENERS.includes(first.text[at - 1]!))) continue;
      if (first.text.indexOf(group.close, at + group.open.length) < 0 && (!found || at > found.at)) found = { group, at };
    }
    if (!found) continue;
    const { group, at } = found;
    let end = k, words = first.text.slice(at).split(NBSP).length, closed = false;
    while (!closed && words <= group.maxWords) {
      const gap = items[end + 1], next = items[end + 2];
      const same = group.open === group.close;
      if (gap?.text !== " " || !next || next.kind === "space" || next.kind === "wide" || (same ? next.text.startsWith(group.open) : next.text.includes(group.open))) break;
      end += 2;
      words += next.text.split(NBSP).length;
      closed = same ? next.text.indexOf(group.close) > 0 : next.text.includes(group.close);
    }
    if (!closed || words > group.maxWords) continue;
    const prefix = first.text.slice(0, at);
    const body = [first.text.slice(at), ...items.slice(k + 2, end + 1).filter((_, index) => index % 2 === 0).map((item) => item.text)].join(NBSP);
    if (widthEm(`${prefix}${body}`) <= max) items.splice(k, end - k + 1, { text: `${prefix}${body}`, kind: "keep" });
    // 앞 낱말 끝에 붙은 여는 글자(소상공인(신용평점 · 7천만 원(5년,) — 통째로 넘치면 여는 글자 앞에서 나눈다(앞 조각도 묶음 · 사이는 줄바꿈 자리)
    else if (prefix && !/\s$/.test(prefix) && widthEm(body) <= max) items.splice(k, end - k + 1, { text: prefix, kind: "keep" }, { text: body, kind: "keep", wbr: true });
  }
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
  //    앞 낱말 끝에 여는 괄호로 붙은 짧은 말 — 여는 괄호 앞에서 나눠 괄호 쪽을 숫자와(사이는 줄바꿈 자리)
  for (let k = 2; k < items.length; k++) {
    const word = items[k - 2]!, gap = items[k - 1]!, number = items[k]!;
    if (number.kind !== "keep" || !STARTS_NUMBER.test(number.text) || gap.text !== " " || word.kind !== "keep") continue;
    const match = word.text.match(TAIL_LABEL);
    if (!match || !fits(match[2]!, number.text)) continue;
    // 15차 18: 앞 낱말째 숫자와 통째로 상한 이하면 나누지 않고 한 묶음('한 곳(수수료 240,900원,' — 셈 말 + 세는 말도 함께)
    if (fits(word.text, number.text)) { items.splice(k - 2, 3, { text: `${word.text}${NBSP}${number.text}`, kind: "keep", ...(word.wbr ? { wbr: true } : {}) }); continue; }
    items.splice(k - 2, 3, { text: match[1]!, kind: "keep" }, { text: `${match[2]}${NBSP}${number.text}`, kind: "keep", wbr: true });
  }
  // 3) (바) 짧은 말 + 빈칸 하나 + 숫자로 시작하는 묶음 → 한 묶음(짧은 말 앞은 빈칸이나 글 첫머리)
  //    (사) 짧은 말 둘까지 — 가까운 쪽은 한글만, 먼 쪽은 여는 괄호 허용 · 먼 쪽 앞도 빈칸이나 글 첫머리.
  //    숫자 묶음 끝에 여는 괄호가 붙어 통째로는 넘치면('복합상표 총 226,400원(관납료') 마지막 여는 괄호 앞에서 나눠 숫자 쪽을 짧은 말과 묶는다(사이는 줄바꿈 자리)
  //    고르는 차례: 짧은 말 둘 + 숫자 묶음 통째 → 짧은 말 둘 + 여는 괄호 앞 → 짧은 말 하나 + 통째 → 짧은 말 하나 + 여는 괄호 앞. 모두 폭 상한 이하일 때만
  for (let k = 2; k < items.length; k++) {
    const label = items[k - 2]!, gap = items[k - 1]!, number = items[k]!;
    if (number.kind !== "keep" || !STARTS_NUMBER.test(number.text) || gap.text !== " ") continue;
    if ((label.kind !== "plain" && label.kind !== "keep") || !SHORT_LABEL.test(label.text)) continue;
    if (k > 2 && items[k - 3]!.kind !== "space") continue;
    const far = items[k - 4], farGap = items[k - 3];
    const farOk = BREAKS.labelWordsMax >= 2 && far !== undefined && farGap?.text === " " && /^[가-힣]{1,4}$/.test(label.text) && (far.kind === "plain" || far.kind === "keep") && SHORT_LABEL.test(far.text) && (k < 5 || items[k - 5]!.kind === "space");
    const cut = number.text.search(/[([（][^([（]*$/);
    // 나누는 것은 닫히지 않은 여는 괄호('226,400원(관납료')나 여러 낱말 괄호 무리('90,000원(관납료 포함)인') 앞만 — 날짜 · 붙은 짧은 괄호('30일(수)')는 나누지 않는다
    const rest = cut > 0 ? number.text.slice(cut) : "";
    // (타) 숫자 + 단위 바로 뒤 짧은 괄호 무리('7천만 원(5년)이에요.')도 짧은 말과 통째로 넘칠 때는 괄호 앞에서 — 짧은 말 · 숫자 · 단위가 한 줄, 괄호 무리는 다음 줄로 갈 수 있다(14차 17)
    const before = cut > 0 ? number.text.slice(0, cut).replace(/\u00a0/g, " ") : "";
    const unitHead = UNITS.some((unit) => before.endsWith(unit) && /[\d ]$/.test(before.slice(0, -unit.length)));
    const head = cut > 0 && !number.date && !/\s$/.test(number.text.slice(0, cut)) && (!/[)）]/.test(rest) || rest.includes(NBSP) || unitHead) ? number.text.slice(0, cut) : null;
    const choices: Array<{ from: number; text: string; rest: string | null }> = [];
    if (farOk) choices.push({ from: k - 4, text: `${far!.text}${NBSP}${label.text}${NBSP}${number.text}`, rest: null });
    if (farOk && head) choices.push({ from: k - 4, text: `${far!.text}${NBSP}${label.text}${NBSP}${head}`, rest: number.text.slice(cut) });
    choices.push({ from: k - 2, text: `${label.text}${NBSP}${number.text}`, rest: null });
    if (head) choices.push({ from: k - 2, text: `${label.text}${NBSP}${head}`, rest: number.text.slice(cut) });
    const chosen = choices.find((choice) => widthEm(choice.text) <= max);
    if (!chosen) continue;
    items.splice(chosen.from, k - chosen.from + 1, { text: chosen.text, kind: "keep" }, ...(chosen.rest ? [{ text: chosen.rest, kind: "keep" as const, wbr: true }] : []));
    k = chosen.from;
  }
  // 3-2) (카) 긴 괄호 무리(무리 표의 낱말 수 · 폭을 넘어 통째로 못 묶은 것) 안에서는 쉼표로 가른 마디마다 — 낱말 2~3개 · 폭 상한 이하인 마디('부가세 포함,' · '주차 별도)이에요.')를 한 묶음.
  //      2026-12-10 점검 15차 18 '한 곳(수수료 240,900원, 부가세' / ' 포함, 공과금 155,000원' / '별도)이에요.'
  const clauseMax = BREAKS.clauseWordsMax;
  for (let k = items.length - 1; k >= 0; k--) {
    const first = items[k]!;
    if (first.kind === "space") continue;
    const at = Math.max(...[...OPENERS].map((open) => first.text.lastIndexOf(open)));
    if (at < 0) continue;
    const close = CLOSERS[OPENERS.indexOf(first.text[at]!)]!;
    if (first.text.indexOf(close, at) > 0) continue;
    // 닫는 괄호가 든 낱말까지(빈칸 하나씩) — 무리 낱말 수 상한 groupScanMax
    let end = -1;
    for (let j = k + 2, words = 1; j < items.length && words <= BREAKS.groupScanMax; j += 2, words++) {
      if (items[j - 1]!.text !== " " || items[j]!.kind === "space" || items[j]!.kind === "wide") break;
      if (items[j]!.text.includes(close)) { end = j; break; }
    }
    if (end < 0) continue;
    // 마디 나누기 — 여는 괄호로 시작하는 첫 낱말은 첫 마디에 든다(앞 낱말에 붙은 여는 괄호면 빼고)
    const starts = at === 0 || OPENERS.includes(first.text[0]!) ? k : k + 2;
    const segments: Array<[number, number]> = [];
    let from = starts;
    // 마디 끝 — 쉼표로 끝나는 낱말, 또는 바로 뒤가 가름 낱말 ' · ' · ' / '(고르는 말 무리 — 2026-12-11 점검 21차 1 '(집' / '근처 · 상가 밀집 지역 · …')
    for (let j = starts; j <= end; j += 2) {
      if (j === end || /[,，]$/.test(items[j]!.text) || /^[·/]$/.test(items[j + 2]?.text ?? "")) { segments.push([from, j]); from = j + 2; }
    }
    for (const [first, e] of segments.reverse()) {
      // 마디가 가름 글자 낱말 하나('·' · ',' · '/')로 시작하면 그 글자는 빼고 묶는다 — 묶음이 '·'로 시작하면 그 줄이 '·'로 시작한다.
      //   빠진 '·'는 아래 '묶음 바로 뒤의 ' ·''로 앞 묶음 끝에 붙는다('…(관납료 ·' / '부가세 포함)인' — '·'로 끝나는 줄은 괜찮다). 2026-12-11 점검 20차 14(말풍선 상한)
      const s = /^[·,，/]$/.test(items[first]!.text) && first + 2 <= e ? first + 2 : first;
      const words = items.slice(s, e + 1).filter((_, index) => index % 2 === 0);
      const count = words.reduce((sum, item) => sum + item.text.split(NBSP).length, 0);
      if (words.length < 2) continue;
      // 여는 괄호로 시작하는 첫 마디가 길면(낱말 clauseWordsMax 개 넘음) 여는 괄호 낱말과 다음 낱말만 한 묶음 — '(혼자' 가 혼자 줄 끝에 남지 않게(21차)
      if (count > clauseMax) {
        const pair = `${words[0]!.text}${NBSP}${words[1]!.text}`;
        if (s === starts && OPENERS.includes(words[0]!.text[0]!) && words[0]!.text.split(NBSP).length + words[1]!.text.split(NBSP).length === 2 && widthEm(pair) <= max) items.splice(s, 3, { text: pair, kind: "keep", ...(words[0]!.wbr ? { wbr: true } : {}) });
        continue;
      }
      const whole = words.map((item) => item.text).join(NBSP);
      // 닫는 괄호 뒤 조사까지 든 마지막 마디가 넘치면 따로 둔다 — 빈칸 없는 낱말('별도)이에요.')은 가르지 않는다(5번 (가))
      if (widthEm(whole) <= max) items.splice(s, e - s + 1, { text: whole, kind: "keep", ...(words[0]!.wbr ? { wbr: true } : {}) });
    }
  }
  // 3-2b) (더) 글 끝 ' · ' 뒤 짧은 마디 — 마침표 · 물음표 없이 끝나는 글(비교 카드 줄 이름 같은 이름 · 제목 줄)의 마지막 가름 낱말 뒤 마디가 낱말 2~clauseWordsMax 개 · 폭 상한 이하면 한 묶음.
  //      2026-12-11 점검 21차 16: '포스커넥트 안내 시세 · 카드 단말기' / '유선' — 줄은 ' · ' 뒤에서 바뀐다. 문장(말풍선 글)은 그대로
  if (!/[.!?…。]$/.test(text.trim())) {
    let dot = -1;
    for (let k = items.length - 1; k >= 0; k--) if (items[k]!.kind !== "space" && /^[·/]$/.test(items[k]!.text)) { dot = k; break; }
    const tail = dot >= 0 ? items.slice(dot + 2) : [];
    if (dot >= 0 && items[dot + 1]?.text === " " && tail.length >= 3 && tail.length % 2 === 1 && tail.every((item, index) => (index % 2 ? item.text === " " : item.kind === "plain" || item.kind === "keep"))) {
      const words = tail.filter((_, index) => index % 2 === 0), whole = words.map((item) => item.text).join(NBSP);
      const count = words.reduce((sum, item) => sum + item.text.split(NBSP).length, 0);
      if (count <= clauseMax && widthEm(whole) <= max) items.splice(dot + 2, tail.length, { text: whole, kind: "keep" });
    }
  }
  // 3-2b') (서) 쌍점 뒤 — ':'로 끝나는 낱말과 같은 줄의 다음 낱말은 한 묶음(줄이 ':'로 끝나지 않게). 목록 이름 속 ':'('극장판 짱구는 못말려: 기기괴괴! …')가
  //      줄바꿈 자리가 되지 않는다. 2026-12-11 점검 30차 22(375pt): '2. 극장판 짱구는 못말려:' / '기기괴괴! 나의 요괴 바캉스:'. 앞 낱말이 시각 · 숫자 꼴('10:30')은 ':'로 끝나지 않아 그대로 ·
  //      다음 낱말이 넓은 낱말 · 줄바꿈 뒤면 그대로 · 폭 상한 이하일 때만. 규칙 시험: scripts/rule-list-title-colon.test.ts
  for (let k = 0; k + 2 < items.length; k++) {
    const word = items[k]!, gap = items[k + 1]!, next = items[k + 2]!;
    if ((word.kind !== "plain" && word.kind !== "keep") || !/[^:：\s]{1}[:：]$/.test(word.text) || gap.text !== " " || (next.kind !== "plain" && next.kind !== "keep") || next.wbr) continue;
    // 묶음은 카드 상한(NOWRAP_MAX_EM) 이하 — 말풍선에서도 넓은 쌍점 묶음을 만들지 않는다(쌍점 뒤 묶기는 바람일 뿐, 넘치면 예전 그대로)
    if (widthEm(`${word.text}${NBSP}${next.text}`) > Math.min(max, NOWRAP_MAX_EM)) continue;
    items.splice(k, 3, { text: `${word.text}${NBSP}${next.text}`, kind: "keep", ...(word.wbr ? { wbr: true } : {}) });
  }
  // 3-2c) (머) 줄 끝 짧은 낱말 — 줄(글 끝 · 줄바꿈 앞)의 마지막 낱말이 숫자 · 기호 없는 그냥 낱말이고 표의 widowMax 자 이하(문장 부호 포함)면 바로 앞 낱말과 한 묶음(마지막 줄에 짧은 낱말 하나만 남지 않게).
  //      2026-12-11 점검 22차 7 · 9 · 13(iOS 앱): 신청 카드 한 줄 '…확인만 해' / '주세요.' · 비교 카드 줄 이름 '…법인등기' / '단독'. 앞 낱말이 가름 글자('·' · ',' · '/')면 그대로(줄이 '·'로 시작하지 않게) · 폭 상한 이하일 때만
  //      2026-12-11 점검 23차 7 · 8 · 9 · 10 · 12: 묶어도 '해 주세요.'(두 낱말 · 6자 이하)가 둘째 줄에 홀로 — 줄 끝 묶음은 폭이 표의 widowMinEm(신청 카드 한 줄 글 자리의 ⅓쯤) 이상이 될 때까지
  //      앞 낱말을 더 묶는다('확인만 해 주세요.'). 끝 낱말이 숫자 · 기호 없는 짧은 그냥 낱말(widowMax 자 이하)이고 그 줄이 폭 상한보다 넓을 때만 ·
  //      더 묶을 때는 문장 끝(. ? !)을 넘지 않는다 · 폭 상한 이하일 때만.
  //      줄 끝 묶음(≤ 폭 상한 ≤ 글 자리)은 마지막 줄로 낱말을 옮길 뿐이라 줄 수가 늘거나 옆으로 넘치지 않는다
  const joinable = (gap: Item | undefined, prev: Item | undefined, tail: string) => gap?.text === " " && prev !== undefined && (prev.kind === "plain" || prev.kind === "keep") && !/^[·,，/]$/.test(prev.text) && fits(prev.text, tail);
  for (let k = items.length - 1; k >= 2; k--) {
    const tail = items[k]!;
    const lineEnd = k === items.length - 1 || (items[k + 1]!.kind === "space" && /\n/.test(items[k + 1]!.text) && (k + 1 === items.length - 1 || /^[ \t]*\n/.test(items[k + 1]!.text)));
    if (!lineEnd || tail.kind !== "plain" || tail.wbr || tail.text.includes(NBSP) || [...tail.text].length > BREAKS.widowMax) continue;
    // 더 묶는 것은 그 줄이 가장 좁은 글 자리(폭 상한)보다 넓어 둘째 줄이 생길 수 있을 때만 — 한 줄에 드는 짧은 글은 예전 그대로
    let start = k;
    while (start > 0 && !(items[start - 1]!.kind === "space" && /\n/.test(items[start - 1]!.text))) start--;
    const wraps = widthEm(items.slice(start, k + 1).map((item) => item.text).join("")) > max;
    let at = k, block = tail.text, wbr = false, first = true;
    while (at >= 2 && (first || (wraps && widthEm(block) < BREAKS.widowMinEm))) {
      const gap = items[at - 1], prev = items[at - 2];
      if (!joinable(gap, prev, block) || (!first && /[.!?…。]$/.test(prev!.text))) break;
      block = `${prev!.text}${NBSP}${block}`;
      wbr = Boolean(prev!.wbr);
      at -= 2;
      first = false;
    }
    if (at === k) continue;
    items.splice(at, k - at + 1, { text: block, kind: "keep", ...(wbr ? { wbr: true } : {}) });
    k = at;
  }
  // 3-2d) (버) 한 글자 매인 말(표 boundBefore — 중 · 수 · 것 · 때 …) — 빈칸 하나 뒤 그 한 글자만 있는 낱말은 바로 앞 낱말과 한 묶음(그 말로 줄이 시작하지 않게).
  //      2026-12-11 점검 24차(iOS 앱): '가장 저렴한 값(월 77,000원)인 곳' / '중 후기가 가장 많은 곳은 …'. 그 줄이 폭 상한보다 넓을 때만(한 줄 글은 예전 그대로) ·
  //      앞 낱말이 가름 글자면 그대로 · 폭 상한 이하일 때만. 줄 끝 짧은 낱말(머)이 먼저 묶은 것은 건드리지 않는다
  for (let k = 2; k < items.length; k++) {
    const word = items[k]!;
    if (word.kind !== "plain" || !BOUND_BEFORE.has(word.text)) continue;
    let start = k, end = k;
    while (start > 0 && !(items[start - 1]!.kind === "space" && /\n/.test(items[start - 1]!.text))) start--;
    while (end + 1 < items.length && !(items[end + 1]!.kind === "space" && /\n/.test(items[end + 1]!.text))) end++;
    if (widthEm(items.slice(start, end + 1).map((item) => item.text).join("")) <= max) continue;
    if (!joinable(items[k - 1], items[k - 2], word.text)) continue;
    const prev = items[k - 2]!;
    items.splice(k - 2, 3, { text: `${prev.text}${NBSP}${word.text}`, kind: "keep", ...(prev.wbr ? { wbr: true } : {}) });
    k -= 2;
  }
  // 3-3) (너) 짧은 괄호 무리는 앞 낱말에 붙는다 — 여는 괄호 바로 앞(빈칸 없이 붙은 자리 · 글 가운데의 빈칸 하나)이 줄바꿈 자리면 그 괄호로 줄이 시작한다.
  //      2026-12-10 점검 17차 13 · 14: '…과밀억제권역' / '(수도권 일부)에 있으면…' · '(관납료 · 부가세 포함)'. 무리(표 groups 의 괄호 — 낱말 maxWords 개 이하에서 닫힘)가 짧으면
  //      앞 묶음의 뒤 낱말을 될 수 있는 대로 많이 괄호 쪽으로 옮겨 한 묶음 — 앞 낱말 하나 + 괄호까지도 폭 상한을 넘으면 예전 그대로(넘침 없음이 먼저). 문장 첫머리의 괄호는 그대로
  attachShortGroups(items, max);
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
    else splitWide(item.text, max).forEach((piece, index) => push({ text: piece, keep: special(piece), ...(index || item.wbr ? { wbr: true } : {}) }));
  }
  // 묶음 바로 뒤의 ' ·' · ' ,'는 묶음 안으로(줄이 안 바뀌는 빈칸 + 기호) — 넓은 묶음 끝에서 '·'가 다음 줄 첫머리로 가지 않게(크롬 · WebKit 모두 묶음 경계를 줄바꿈 자리로 본다)
  //   통째로 넘치면 묶음을 나눠 뒤 조각 끝에 붙인다 — 닫히지 않은 마지막 여는 괄호 앞('복합상표 총 226,400원' / '(관납료 ·' — 사이는 줄바꿈 자리) →
  //   짧은 말과 숫자 사이('수수료' / '150,000원(부가세 별도) ·' — 사이는 빈칸). '·'로 끝나는 줄은 괜찮고 '·'로 시작하는 줄은 안 된다(2026-12-11 점검 20차 14 · 말풍선 상한)
  for (let k = 0; k + 1 < runs.length; k++) {
    const next = runs[k + 1]!;
    const mark = next.keep ? null : next.text.match(/^[ \t]+[·,，/]/);
    if (!runs[k]!.keep || !mark) continue;
    if (widthEm(`${runs[k]!.text}${mark[0]}`) > max) {
      const whole = runs[k]!, text = whole.text, fitsWith = (rest: string) => widthEm(`${rest}${mark[0]}`) <= max;
      const open = text.search(/[([（][^([（]*$/), openRest = open > 0 ? text.slice(open) : "";
      // 닫히지 않은 여는 괄호 앞에서만(닫힌 짧은 괄호 무리는 앞 낱말에 붙어 있어야 한다 — 10번 (너))
      if (open > 0 && !/[\s\u00a0]$/.test(text.slice(0, open)) && !/[)）]/.test(openRest) && fitsWith(openRest)) {
        runs.splice(k, 1, { text: text.slice(0, open), keep: true, ...(whole.wbr ? { wbr: true } : {}) }, { text: openRest, keep: true, wbr: true });
        k++;
      } else {
        // 짧은 말 + 숫자 묶음(3번 (바) · (사))의 숫자 앞 빈칸 — 뒤 조각이 숫자로 시작하는 자리 가운데 가장 앞(숫자와 함께 남는 말이 가장 많은 자리)
        const at = [...text.matchAll(/\u00a0(?=[([（]?\d)/g)].map((match) => match.index!).find((index) => fitsWith(text.slice(index + 1)));
        if (at === undefined) continue;
        runs.splice(k, 1, { text: text.slice(0, at), keep: true, ...(whole.wbr ? { wbr: true } : {}) }, { text: " ", keep: false }, { text: text.slice(at + 1), keep: true });
        k += 2;
      }
    }
    const run = runs[k]!;
    run.text += mark[0];
    next.text = next.text.slice(mark[0].length);
    if (!next.text) runs.splice(k + 1, 1);
  }
  // (차) 묶음 바로 뒤 빈칸 하나는 따로 '사이 빈칸' 조각(gap) — WebKit 은 묶음 경계(빈칸 앞)를 줄바꿈 자리로 봐서, pre-wrap 말풍선에서 빈칸이 다음 줄 첫머리에 남았다(12차 17 ' 이하)이').
  //     boundText 가 사이 빈칸을 white-space: normal 로 그려 줄 첫머리 · 끝에서 사라지게 한다(빈칸을 묶음 끝에 넣으면 WebKit 이 그 빈칸만 다음 줄로 넘겼다 — 실측)
  for (let k = 0; k + 1 < runs.length; k++) {
    const run = runs[k]!, next = runs[k + 1]!;
    if (!run.keep || next.keep || next.gap || next.text[0] !== " ") continue;
    if (next.text === " ") { next.gap = true; continue; }
    next.text = next.text.slice(1);
    runs.splice(k + 1, 0, { text: " ", keep: false, gap: true });
  }
  // (차-2) 묶음 바로 앞의 빈칸 하나도 따로 '사이 빈칸' 조각 — WebKit 은 묶음 앞 경계도 줄바꿈 자리로 봐서, 그냥 글 끝 빈칸이 다음 줄 첫머리에 남았다
  //       (2026-12-10 점검 15차 18 '부가세' / ' 포함, 공과금 155,000원'). 어느 말풍선이든 줄은 빈칸으로 시작하지 않는다
  for (let k = 1; k < runs.length; k++) {
    const before = runs[k - 1]!, run = runs[k]!;
    if (!run.keep || run.wbr || before.keep || before.gap || !before.text.endsWith(" ") || before.text.endsWith("\n ")) continue;
    if (before.text === " ") { before.gap = true; continue; }
    before.text = before.text.slice(0, -1);
    runs.splice(k, 0, { text: " ", keep: false, gap: true });
    k++;
  }
  if (runs.length === 1 && !runs[0]!.keep) return [{ text: bindLineBreaks(text), keep: false }];
  return runs.map((run) => ({ ...run, text: bindLineBreaks(run.text) }));
}
