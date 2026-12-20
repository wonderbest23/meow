import tldTable from "../../data/net/iana-tlds.json";
import regionTable from "../../data/providers/regions.json";

/*
 * 손님 문의 가리기 · 글 속 연락처 찾기 — 한 뼈대(2026-12-20 독립 대조 2차의 42개 지적을 사례가 아니라 층으로 고침).
 *   1층 정리(normalizeText): NFKC · 보이지 않는 글자(Default_Ignorable — 방향 표시 · 이음 표시 · 한글 채움 글자 포함)와 결합 표시(키캡 ⃣ 등)를 지운다.
 *       AI 에 보내는 글 · 초안 검사가 보는 글은 모두 이 글이다.
 *   2층 판별 사본(shadowText): 원문과 길이가 같은 사본 — 어느 문자의 숫자든(٣ · ❸ · 三) 아라비아 숫자로, 숫자 사이의 O · l · S 같은 비슷한 글자도 숫자로,
 *       휴대폰 자판의 ㅡ · ㅣ · ㆍ는 줄표 · 점으로 읽는다. 찾기는 사본에서, 가리기는 원문의 같은 자리에서 한다.
 *   3층 자리 차지(Claims): 정해 둔 차례로 자리를 차지한다 — 인터넷 주소 · 메일 → 차 번호 → 번지 · 도로명 → 비밀번호 · 현관 번호(가리기만 — 초안 검사는 그 숫자도 번호로 본다) →
 *       남길 값(금액 · 날짜 · 시각 · 범위 · 수량 — 가리지 않고 자리만 막음) → 아이디 · 검색어 → 동 · 호수 → 번호 덩어리 → 이름. 차지한 자리는 다음 차례에게 글자도 구분 기호도 아니다.
 *   4층 쓰임: 가리기(maskInquiry)는 차지한 자리를 표시로 바꾸고, 초안 검사(lib/cs-reply/gate.ts)는 같은 자리에서 종류별 열쇠로 근거와 견준다(foreignContacts).
 * 번호 덩어리: 숫자 무리 사이에 문장 부호 · 기호 · 빈칸 6자까지(줄바꿈 아님)나 '앞자리 · 뒷자리 · 에'가 오면 한 덩어리 — 8자리 넘으면 번호,
 *   NNN-NNNN 은 집 전화, 주민번호 뒷자리는 이름표 옆이면 번호. 단위가 붙은 범위(1000-2000명) · 둥근 범위(500-1000) · 날 나열(24 25 26일)은 값이다.
 *   값 쪽: 같은 자릿수 숫자 나열(240 250 260 · 2023 2024 2025) · 가로*세로*높이 · 0 으로 끝나는 일곱 자리 금액은 값, '번 · 호'가 붙은 일곱 자리 넘는 수는 번호(1588-9999번).
 * 아이디(3차): 이름표와 낱말 사이 말(묶는 말: ':' · '아이디' · '은/는' · '알려드려요' / 한 칸 · 괄호 · 줄바꿈)과 낱말 뒤 말(끝 · 조사 · 검색 · 추가 · 송금 …)을 같이 본다.
 *   같은 문장 24자 안의 이름표는 아이디 모양(글자 + 숫자 · _ · .) 낱말이나 '검색 · 송금' 같은 말이 뒤에 올 때만, 영어 문장 속 낱말(the 2pm class)은 아니다.
 *   스레드는 인스타그램 계정을 그대로 쓴다. 초안 검사는 '○○에서 △△ 검색'의 검색어도 근거(가게 이름 · 그 플랫폼)와 견준다.
 * 이름표는 앞말에 붙여 써도 이름표다(제카톡 · 집비번 · 딸이름 · 아파트공동현관).
 * 가린 글도 개인정보일 수 있다(처리방침에 '일부가 남을 수 있다'고 적는다) — 가리기는 첫 줄, 초안 검사가 둘째 줄, 사장님이 모든 초안을 읽고 보낸다.
 * 규칙 시험: scripts/rule-inquiry-reply.test.ts 1 ~ 1l(가리기 · 남는 값 표 · 조사 · 어미 표 JOSA_ENDINGS) · 5 ~ 5e(초안 검사 표)
 */
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 긴 말부터 — 같은 머리의 짧은 말이 먼저 걸리지 않게 */
const alt = (words: readonly string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");

/* ---------------- 1층 정리 ---------------- */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mn}\p{Me}]/gu;
/** 자리 표시로 쓰는 개인 사용 영역 — 손님 글에 든 같은 영역 글자는 먼저 지운다 */
const PRIVATE_USE = /[-]/g;
/**
 * NFKC 에 넣지 않는 글자 — 한글 호환 자모(ㅎㅎ · ㅠㅠ · ㅋㅋ: NFKC 는 이어 쓰는 자모 ᄒ · ᅲ 로 바꿔 글자가 깨져 보인다) ·
 * 분수(½ ¼ ⅓: NFKC 는 '1⁄2'로 풀어 앞 숫자에 붙인다 — 3½ 사이즈가 31⁄2 가 된다)
 */
const NFKC_RUN = /[^ㄱ-ㆎ¼-¾⅐-⅞]+/g;
/** 이모지를 잇는 글자(👨‍👩‍👧 의 이음 · ❤️ 의 모양 고름)는 남긴다 — 지우는 것은 글자 사이에 숨은 보이지 않는 글자다 */
const EMOJI_JOIN = /(?<=\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|️)?)(?:‍(?=\p{Extended_Pictographic})|️)/gu;
const KEEP_ZWJ = "", KEEP_VS = "";
export function normalizeText(text: string): string {
  return text.replace(PRIVATE_USE, "").replace(NFKC_RUN, (run) => run.normalize("NFKC"))
    .replace(EMOJI_JOIN, (ch) => (ch === "‍" ? KEEP_ZWJ : KEEP_VS)).replace(INVISIBLE, "")
    .replace(//g, "‍").replace(//g, "️")
    .replace(/⠀/g, " ").replace(/\r\n?/g, "\n");
}

export const MASK_TAGS = ["[이름]", "[번호]", "[메일]", "[링크]", "[아이디]", "[주소]", "[차량번호]", "[가림]", "[가린 번호]"] as const;
/** 가린 표시를 모양만 바꾼 것([ 번호 ] · [번호 ] · [전화번호] · [ 이름 ]) — 초안 검사는 표시 그대로가 아니라 이 모양으로 본다 */
export const MASK_TAG_LIKE = /[[［【〔]\s*[가-힣]{0,4}\s*(?:이름|번호|메일|링크|아이디|주소|차량\s?번호|가린\s?번호|가림)\s*[가-힣]{0,3}\s*[\]］】〕]/u;

/* ---------------- 2층 판별 사본 ---------------- */
const CJK_DIGITS: Record<string, string> = { "〇": "0", 零: "0", 一: "1", 二: "2", 三: "3", 四: "4", 五: "5", 六: "6", 七: "7", 八: "8", 九: "9" };
/** 숫자 사이에 끼우면 숫자처럼 보이는 글자(라틴 · 키릴 · 그리스) — 숫자가 든 짧은 낱말이 이 글자와 숫자로만 되어 있을 때만 숫자로 읽는다(Node · iPhone 은 그대로) */
const LOOKALIKE: Record<string, string> = { O: "0", o: "0", "О": "0", "о": "0", "Ο": "0", "ο": "0", "ㅇ": "0", I: "1", l: "1", "І": "1", "Ι": "1", "ӏ": "1", S: "5", "З": "3", "з": "3" };
const ND = /\p{Nd}/u;
function digitOf(ch: string): string | null {
  if (ch >= "0" && ch <= "9") return ch;
  const code = ch.charCodeAt(0);
  if (code >= 0x2776 && code <= 0x277e) return String(code - 0x2775); // ❶-❾
  if (code >= 0x2780 && code <= 0x2788) return String(code - 0x277f); // ➀-➈
  if (code >= 0x278a && code <= 0x2792) return String(code - 0x2789); // ➊-➒
  if (code === 0x24ff || code === 0x24ea) return "0"; // ⓿ ⓪
  if (CJK_DIGITS[ch]) return CJK_DIGITS[ch];
  if (ND.test(ch)) { let zero = code; while (zero > 0 && ND.test(String.fromCharCode(zero - 1))) zero--; return String((code - zero) % 10); }
  return null;
}
/** 휴대폰 자판의 모음을 줄표 · 점으로 쓴 것(NFKC 는 ㅡ ㅣ ㆍ를 이어 쓰는 자모로 바꾼다) */
const DASH_LIKE = new Set(["ㅡ", "ᅳ", "ー", "ｰ"]);
const BAR_LIKE = new Set(["ㅣ", "ᅵ"]);
const DOT_LIKE = new Set(["ㆍ", "ᆞ"]);
/** 0 처럼 보이는 글자 — 낱말 첫머리에 와도 숫자로 읽는다(O1O · ㅇ1ㅇ). 1 · 5 · 3 처럼 보이는 글자가 첫머리인 세 글자 낱말은 뒤에 숫자 조각이 이어질 때만(I23-4567 은 번호, S10 S20 · S24 case 는 상품 이름) */
const ZERO_LIKE = new Set(["O", "o", "О", "о", "Ο", "ο", "ㅇ"]);
/** 판별 사본 — 원문과 길이(UTF-16 칸)가 같다. strict(초안 검사)는 비슷한 글자를 모두 숫자로 읽는다 */
export function shadowText(text: string, strict = false): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const digit = digitOf(ch);
    out += digit ?? (DASH_LIKE.has(ch) ? "-" : BAR_LIKE.has(ch) ? "|" : DOT_LIKE.has(ch) ? "·" : ch === "。" ? "." : ch);
  }
  return out.replace(/[0-9A-Za-zОоΟοІΙӏЗзㅇ]+/g, (token, at: number, whole: string) => {
    if (!/\d/.test(token) || token.length > 8 || ![...token].every((ch) => /\d/.test(ch) || ch in LOOKALIKE)) return token;
    if (!strict && !/\d/.test(token[0]) && !ZERO_LIKE.has(token[0]) && token.length < 4
      && !/^[\s\-.·]?\d/.test(whole.slice(at + token.length, at + token.length + 2))) return token;
    return [...token].map((ch) => LOOKALIKE[ch] ?? ch).join("");
  });
}

/* ---------------- 표 ---------------- */
const TLDS: ReadonlySet<string> = new Set((tldTable as { tlds: string[] }).tlds);
/** 말로 쓴 끝말 · 메일 회사 이름(한글) → 주소 글자 */
const KO_TLD: Record<string, string> = { 컴: "com", 넷: "net", 케이알: "kr", 오알지: "org", 씨오: "co" };
const KO_MAIL_HOST: Record<string, string> = { 네이버: "naver", 지메일: "gmail", 다음: "daum", 한메일: "hanmail", 네이트: "nate", 카카오: "kakao", 핫메일: "hotmail", 야후: "yahoo", 아이클라우드: "icloud", 구글: "google", 아웃룩: "outlook" };
/** 누구나 받는 메일 회사 — 가게 메일이 여기 있으면 그 회사 주소는 가게 주소의 근거가 아니다 */
const FREE_MAIL = new Set(["naver.com", "gmail.com", "daum.net", "hanmail.net", "nate.com", "kakao.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "yahoo.com", "yahoo.co.kr", "icloud.com", "me.com", "korea.com", "empas.com", "paran.com", "dreamwiz.com", "chol.com", "hanmir.com", "proton.me", "protonmail.com"]);
/** 점 하나로 이은 두 마디가 진짜 끝말이어도 주소가 아닌 줄임말(Mr.Kim · Co.Ltd) */
const ABBREVIATIONS = new Set(["mr", "mrs", "ms", "dr", "st", "jr", "sr", "no", "vol", "co", "inc", "ltd", "corp", "vs", "etc", "fig", "ph", "prof", "rev", "gen", "sen", "rep", "ave", "blvd", "dept", "est", "approx", "min", "max", "ft", "oz", "lb", "pp", "ch", "ed", "op", "ex", "eg", "ie", "am", "pm"]);

/** 수량 · 값 단위(숫자 바로 뒤나 한 칸 뒤) */
const COUNTERS = [
  "원", "만원", "천원", "억원", "만", "천", "억", "조", "달러", "불", "엔", "위안", "유로", "won", "krw", "usd",
  "명", "인분", "인", "개", "개입", "잔", "마리", "판", "줄", "봉", "봉지", "세트", "장", "벌", "자리", "석", "부", "권", "병", "캔", "박스", "상자", "통", "팩", "그릇", "접시",
  "조각", "컵", "송이", "다발", "그루", "포기", "알", "구", "켤레", "쌍", "채", "대", "곳", "건", "점", "가지", "종", "종류", "코스", "타임", "매", "쪽", "페이지", "자", "글자",
  "단", "층", "호", "칸", "평", "평형", "룸", "객실", "팀", "반", "위", "등", "차", "회", "번", "회차", "기", "학년", "학기", "학년도", "시즌", "기수", "인치", "미터", "센치",
  "센티", "킬로", "키로", "그램", "리터", "인승", "인용", "인실", "주년", "시", "시간", "분", "초", "일", "박", "주", "주일", "주차", "개월", "달", "년", "년도", "살", "세",
  "월", "%", "퍼센트", "프로", "배", "도", "kg", "g", "mg", "ml", "l", "cc", "cm", "mm", "m", "km", "kcal", "칼로리", "w", "kw", "v", "mb", "gb", "tb", "p", "px", "x",
] as const;
/** 단위 · 이름 뒤에 붙는 조사 · 어미(여럿 이어도 된다) — '일요일'의 '일'은 단위가 아니다(뒤가 조사가 아니다) */
const PARTICLES = alt(["이에요", "예요", "입니다", "이고요", "이구요", "이요", "이고", "이나", "이면", "인데", "인가요", "인지", "이라", "이랑", "이서", "에서", "으로", "부터", "까지", "짜리", "정도", "동안", "이상", "이하", "미만", "초과", "마다", "어치", "씩", "쯤", "째", "간", "당", "용", "분", "만", "도", "대", "이", "가", "은", "는", "을", "를", "에", "로", "와", "과", "랑", "요", "고", "나", "면", "라", "의", "며", "서"]);
/**
 * 조사 · 어미(닫힌 말 무리) — 표 한 곳(2026-12-20 독립 대조 4차: 이름 · 아이디 뒤 말끝을 규칙마다 따로 적다 '인데요 · 이구요 · 이거든요'가 빠졌다).
 * 이름표 뒤 이름 · 이름표 뒤 영문 아이디는 이 표의 말끝이 붙거나 띄어 따라올 때 값이다. 규칙 시험 1l 이 이 표의 모든 말끝을 돈다.
 * 앞쪽은 '이다'의 꼴(받침 있는 말 · 없는 말 둘 다), 뒤쪽은 조사.
 */
export const JOSA_ENDINGS = [
  "이에요", "예요", "에요", "입니다", "이고요", "이고", "이구요", "이구", "인데요", "인데", "이며", "이라고", "라고", "이라서", "라서", "이라", "라",
  "이었어요", "였어요", "이었습니다", "였습니다", "이거든요", "거든요", "이요", "요", "이야", "야", "임", "이죠", "죠", "이네요", "네요", "이니까", "이면", "이나",
  "으로", "로", "은", "는", "이", "가", "을", "를", "의", "와", "과", "이랑", "랑", "하고", "도", "만", "한테", "에게", "께서", "께", "에서", "에", "님", "씨", "까지", "부터", "처럼",
] as const;
const JOSA_ALT = alt(JOSA_ENDINGS);
const WORD_END = String.raw`(?![A-Za-z])(?=$|[^가-힣]|(?:${PARTICLES})+(?![가-힣]))`;
const COUNTER = String.raw`(?:${alt(COUNTERS)})${WORD_END}`;
const COUNTER_AFTER = new RegExp(String.raw`^\s?${COUNTER}`, "iu");
const COUNTER_GLUED = new RegExp(String.raw`^${COUNTER}`, "iu");
const MONEY_UNIT = String.raw`(?:만\s?원|천\s?원|억\s?원|원|won|krw)`;
const RANGE = String.raw`\s?[-~–∼〜]\s?`;
/** 덩어리 이음말 — 숫자 무리 사이에 끼는 말(앞자리 010 가운데 1234 · 공일공에 일이삼사에) */
const JOIN_WORDS = alt(["앞자리는", "앞자리", "뒷자리는", "뒷자리", "가운데는", "가운데", "중간은", "중간", "끝자리는", "끝자리", "그다음에는", "그다음에", "그다음", "다음에는", "다음에", "다음은", "다음", "그리고", "하고", "에"]);
const KO_DIGIT_VALUE: Record<string, string> = { 공: "0", 영: "0", 빵: "0", 일: "1", 이: "2", 삼: "3", 사: "4", 오: "5", 육: "6", 륙: "6", 칠: "7", 팔: "8", 구: "9" };
const isKoDigit = (ch: string | undefined) => ch !== undefined && ch in KO_DIGIT_VALUE;
const isHangul = (ch: string | undefined) => ch !== undefined && ch >= "가" && ch <= "힣";
const isAsciiDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";
const SEP_CHAR = /[\p{P}\p{S}\p{Z}\t]/u;

/** 메신저 · SNS 이름표와 그 플랫폼 — 아이디 열쇠는 플랫폼까지 같아야 같다(인스타의 가게 아이디가 텔레그램의 같은 아이디를 덮지 않는다) */
const PLATFORM_LABELS: ReadonlyArray<[string, readonly string[]]> = [
  // 줄여 쓴 말(깨톡 · 까톡 · ㅋㅌ) · 플러스친구 · 단톡방도 카카오다
  ["kakao", ["카카오톡", "카톡", "카카오", "카톡채널", "오픈채팅방", "오픈채팅", "오픈 채팅", "오픈톡", "깨톡", "까톡", "ㅋㅌ", "플친", "플러스친구", "플러스 친구", "단톡방", "카톡방", "kakaotalk", "kakao", "katalk"]],
  ["kakaopay", ["카카오페이", "카카오 페이", "kakaopay"]],
  // '텔레'는 '텔레비전'이 아닐 때만(claimIds 에서 거른다)
  ["telegram", ["텔레그램", "텔레", "telegram", "tg"]],
  ["line", ["라인", "line"]],
  // 스레드는 인스타그램 계정을 그대로 쓴다 — 같은 플랫폼으로 본다
  ["instagram", ["인스타그램", "인스타", "인별", "insta", "instagram", "ig", "스레드", "쓰레드", "threads"]],
  ["facebook", ["페이스북", "페북", "facebook", "fb"]],
  ["x", ["트위터", "twitter"]],
  ["wechat", ["위챗", "wechat"]],
  ["whatsapp", ["왓츠앱", "whatsapp"]],
  ["discord", ["디스코드", "discord"]],
  ["tiktok", ["틱톡", "tiktok"]],
  ["youtube", ["유튜브", "youtube"]],
  ["naverblog", ["네이버 블로그", "블로그", "blog"]],
  ["navertalk", ["네이버 톡톡", "톡톡"]],
  ["skype", ["스카이프", "skype"]],
  ["snapchat", ["스냅챗", "snapchat"]],
  // 송금 앱 · 모임 · 중고 거래 · 다른 메신저 — '토스'는 '토스트'가 아닐 때만(claimIds 에서 거른다)
  ["toss", ["토스", "toss"]],
  ["payco", ["페이코", "payco"]],
  ["naverpay", ["네이버페이", "네이버 페이", "naverpay"]],
  ["band", ["네이버 밴드", "밴드"]],
  ["daangn", ["당근마켓"]],
  ["signal", ["시그널"]],
  ["viber", ["바이버", "viber"]],
  // 플랫폼을 말하지 않는 이름표(디엠 · 아이디) — 근처에 플랫폼 이름이 있으면 그 플랫폼이다
  //   추천인 · 초대 코드는 가입할 때 적는 남의 아이디다
  ["?", ["아이디", "아디", "계정명", "계정", "닉네임", "핸들", "채널명", "채널", "디엠", "메신저", "추천인 코드", "추천인", "추천 코드", "초대 코드", "id", "handle", "account", "dm", "messenger"]],
];
const LABEL_PLATFORM = new Map<string, string>(PLATFORM_LABELS.flatMap(([platform, words]) => words.map((word) => [word.replace(/\s+/g, "").toLowerCase(), platform] as [string, string])));
const labelSource = (words: readonly string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map((word) => escapeRegExp(word).replace(/ /g, "\\s?")).join("|");
const ALL_LABELS = PLATFORM_LABELS.flatMap(([, words]) => words);
/** 이름표에 붙여 쓴 앞말(제카톡 · 집비번 · 딸이름 · 아파트공동현관 · 1층현관) — 이 말 뒤에 붙은 이름표도 이름표다 */
const GLUED = String.raw`(?<=(?:^|[^가-힣])(?:제|내|저희|우리|집|아파트|빌라|오피스텔|건물|공동|\d{1,2}층|정문|후문|딸|아들|엄마|아빠|남편|와이프|아내|친구|동생|회사|가게)?)`;
const KO_LABELS = ALL_LABELS.filter((word) => /[가-힣]/.test(word));
const LABEL = new RegExp(String.raw`${GLUED}(?:${labelSource(KO_LABELS)})|(?<![A-Za-z0-9])(?:${labelSource(ALL_LABELS.filter((word) => !/[가-힣]/.test(word)))})(?![A-Za-z0-9])`, "gi");
/** 이름표처럼 시작하지만 다른 낱말(토스트 · 텔레비전) */
const NOT_LABEL_AFTER: Record<string, RegExp> = { 토스: /^트/, 텔레: /^[비마파토]/ };
/** 아이디 자리에 와도 아이디가 아닌 영어 낱말(플랫폼 · 기능 이름 · 인사) */
const NOT_ID = new Set([
  ...LABEL_PLATFORM.keys(), "friends", "friend", "story", "stories", "reels", "reel", "feed", "post", "posts", "live", "pay", "talk", "chat", "channel", "plus", "official", "shop", "store", "app",
  "web", "link", "links", "profile", "page", "ok", "okay", "yes", "no", "the", "and", "or", "for", "with", "from", "business", "biz", "event", "message", "messages", "call", "sms", "mms",
  "email", "mail", "naver", "daum", "google", "gmail", "search", "add", "follow", "following", "follower", "followers", "like", "likes", "new", "open", "group", "room", "brand", "promo",
  "free", "sale", "good", "nice", "thanks", "thank", "you", "hello", "hi", "please", "info", "news", "notice", "order", "menu", "price", "review", "reviews", "ai", "sns", "qr", "url",
]);
/** 사회 관계망 주소 → 플랫폼(근거의 'instagram.com/가게'가 초안의 '인스타 @가게'를 덮는다) */
const SOCIAL_HOSTS: ReadonlyArray<[RegExp, string]> = [
  [/^(?:www\.|m\.)?instagram\.com$/, "instagram"], [/^(?:pf|open)\.kakao\.com$/, "kakao"], [/^(?:t\.me|telegram\.me)$/, "telegram"], [/^line\.me$/, "line"],
  [/^(?:www\.|m\.)?facebook\.com$|^fb\.com$/, "facebook"], [/^(?:www\.|m\.)?youtube\.com$/, "youtube"], [/^(?:www\.)?tiktok\.com$/, "tiktok"], [/^(?:m\.)?blog\.naver\.com$/, "naverblog"],
  [/^talk\.naver\.com$/, "navertalk"], [/^(?:x|twitter)\.com$/, "x"], [/^(?:www\.)?threads\.(?:net|com)$/, "instagram"],
];
/** 길(…/_xAbCd)의 큰 · 작은 글자가 다른 곳을 가리키는 주소 — 카카오 채널 주소는 글자 모양까지 같아야 같은 채널이다 */
const CASE_SENSITIVE_HOSTS = new Set(["kakao"]);

/* ---------------- 3층 자리 차지 ---------------- */
const BLOCK = "";
type Kind = "keep" | "mail" | "link" | "id" | "search" | "number" | "local" | "address" | "plate" | "secret" | "name";
type NumberGroup = { start: number; end: number; digits: string };
type Span = { start: number; end: number; kind: Kind; platform?: string; groups?: NumberGroup[]; seps?: string[] };
type Pick = boolean | null | { start: number; end: number; extra?: Partial<Span> };
class Claims {
  private work: string[];
  readonly spans: Span[] = [];
  constructor(readonly text: string, readonly shadow: string, readonly strict: boolean) { this.work = shadow.split(""); }
  get view(): string { return this.work.join(""); }
  free(start: number, end: number): boolean { for (let i = start; i < end; i++) if (this.work[i] === BLOCK) return false; return true; }
  claim(start: number, end: number, kind: Kind, extra: Partial<Span> = {}): boolean {
    if (start < 0 || end <= start || end > this.work.length || !this.free(start, end)) return false;
    for (let i = start; i < end; i++) this.work[i] = BLOCK;
    this.spans.push({ start, end, kind, ...extra });
    return true;
  }
  /** 정규식이 찾은 자리마다 고른 것만 차지한다 — 차지한 수를 돌려준다(flags 에 d 를 주면 match.indices 로 묶음 자리를 쓴다) */
  each(source: string, flags: string, kind: Kind, pick: (match: RegExpExecArray) => Pick = () => true): number {
    let count = 0;
    for (const match of this.view.matchAll(new RegExp(source, flags.includes("g") ? flags : `${flags}g`))) {
      const picked = pick(match as RegExpExecArray);
      const at = match.index ?? 0;
      if (picked === true) count += Number(this.claim(at, at + match[0].length, kind));
      else if (picked) count += Number(this.claim(picked.start, picked.end, kind, picked.extra));
    }
    return count;
  }
}

/* ---- 인터넷 주소 · 메일 ---- */
const URL_CHARS = String.raw`[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]`;
const HOST_LABEL = String.raw`(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?|[가-힣]{1,20})`;
/** 가린 점([.] · (.) · [dot] · (점) · [쩜] · (닷) · 닷 · 쩜 · 점 · dot)과 양쪽을 띄어 쓴 점('people. So' 같은 문장 끝은 아니다) */
const DOT_MARK = String.raw`(?:\s?(?:\[(?:\.|dot|점|쩜|닷)\]|\((?:\.|dot|점|쩜|닷)\)|\{\.\}|닷|쩜|점)\s?|\s+dot\s+|\s\.\s)`;
/** 가운뎃점으로 쓴 점(evil·com · evil ㆍ com · evil‧top) — 흔한 끝말일 때만 */
const MID_DOT = String.raw`\s?[·‧•∙・]\s?`;
/** 한쪽만 띄운 점(evil .com · evil. com) — 소문자 주소 · 흔한 끝말일 때만(영어 문장 'people. So' · 'OK. AI'는 아니다) */
const LOOSE_DOT = String.raw`(?:\s\.\s?|\.\s)`;
const COMMON_TLD = "com|net|org|kr|co|shop|top|xyz|site|store|online|io|app|info|biz|club|vip|link|click";
const KO_TLD_WORD = alt(Object.keys(KO_TLD));
const KO_TAIL = String.raw`(?=$|[^가-힣A-Za-z0-9]|(?:에서|으로|로|에|이에요|예요|이요|요|입니다|이고|이나|은|는|이|가|을|를)(?![가-힣]))`;
/** 끝말 없이 써도 메일 회사인 이름(minsu88 at naver · 메일은 minsu88 네이버요) */
const KNOWN_MAIL = ["naver", "gmail", "daum", "hanmail", "nate", "kakao", "hotmail", "outlook", "yahoo", "icloud", "live", "msn", "protonmail", "proton"];
const KNOWN_MAIL_ALT = alt(KNOWN_MAIL);
function trimUrl(value: string): string { let out = value; for (;;) { const next = out.replace(/[.,;:!?'")\]}>]+$/, ""); if (next === out) return out; out = next; } }
/** 가린 점 · 가운뎃점 · 띄운 점 · 한글 끝말을 보통 점과 끝말로(evil(점)top → evil.top · evilpay.컴 → evilpay.com) */
function plainDots(value: string): string {
  return value
    .replace(new RegExp(DOT_MARK, "giu"), ".").replace(new RegExp(MID_DOT, "gu"), ".").replace(/\s*\.\s*/g, ".")
    .replace(new RegExp(String.raw`\.(${KO_TLD_WORD})(?![가-힣])`, "gu"), (_hit, ko: string) => `.${KO_TLD[ko]}`);
}

function claimLinks(c: Claims) {
  // 1) 머리(scheme · www.)가 있는 주소 — RFC 3986 글자에서 끝난다(한글 · 둥근 따옴표에서 끊음)
  c.each(String.raw`\b(?:h(?:tt|xx)ps?|ftp)://${URL_CHARS}+|\bwww\.${URL_CHARS}+`, "gi", "link", (m) => {
    const hit = trimUrl(m[0]);
    return hit.length > 7 ? { start: m.index, end: m.index + hit.length } : null;
  });
  // 1b) 숫자 주소(52.78.10.9/pay) — 네 마디 모두 0~255
  const OCTET = String.raw`(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)`;
  c.each(String.raw`(?<![\d.])${OCTET}(?:\.${OCTET}){3}(?!\d|\.\d)(?::\d{1,5})?(?:/${URL_CHARS}*)?`, "g", "link", (m) => {
    const hit = trimUrl(m[0]);
    // 판 번호(ver 1.2.3.4 · 버전 2.0.1.3) — 길 · 포트가 없을 때만 주소가 아니다
    if (!/[/:]/.test(hit) && /(?:(?<![A-Za-z])(?:ver(?:sion)?|v)|버전)\.?\s?$/i.test(c.text.slice(Math.max(0, m.index - 10), m.index))) return null;
    return { start: m.index, end: m.index + hit.length };
  });
  // 2) 메일 — 붙여 쓴 '@'는 회사 이름에 글자가 있어야(100ea@1200원 · 10pcs@5,000 은 단가), 띄어 쓴 '@'는 끝말이 있거나 알려진 메일 회사일 때만(Instagram @가게 · ID @가게 는 아이디)
  //    말로 쓴 골뱅이(골뱅이 · 앳 · (at))는 두 글자 넘는 영문 앞말과 영문 · 알려진 회사 이름만(골뱅이 무침은 메일이 아니다)
  const MAIL_DOT = String.raw`(?:\.|${DOT_MARK}|,(?=(?:com|net|kr|co|org)\b))`;
  const KO_HOST = alt(Object.keys(KO_MAIL_HOST));
  const MAIL_TAIL = String.raw`(?:${MAIL_DOT}(?:[A-Za-z0-9-]+|${KO_TLD_WORD}))*`;
  const MAIL_AT = String.raw`(?:@|\(@\)|\[@\])`;
  //   가리기는 앞말에 붙여 쓴 한글까지(민수88@naver.com 의 '민수') — 초안 검사는 메일 모양 그대로 견준다
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}${MAIL_AT}(?=[A-Za-z0-9.-]*[A-Za-z]|[가-힣])(?:[A-Za-z0-9-]+|[가-힣]{1,20})${MAIL_TAIL}`, "giu", "mail", (m) => {
    let start = m.index;
    if (!c.strict) while (start > 0 && m.index - start < 10 && isHangul(c.text[start - 1])) start--;
    return { start, end: m.index + m[0].length };
  });
  c.each(String.raw`(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{1,64})(?:\s${MAIL_AT}\s?|${MAIL_AT}\s)((?:[A-Za-z0-9-]+|[가-힣]{1,20})${MAIL_TAIL})`, "giu", "mail", (m) => {
    if (LABEL_PLATFORM.has(m[1].toLowerCase())) return null;
    const host = plainDots(m[2]).replace(new RegExp(KO_HOST, "gu"), (word) => KO_MAIL_HOST[word] ?? word).toLowerCase();
    return host.includes(".") ? TLDS.has(host.split(".").pop() ?? "") : KNOWN_MAIL.includes(host);
  });
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{2,64}\s?(?:\(at\)|\[at\]|\(골뱅이\)|골뱅이|앳)\s?(?:[A-Za-z0-9-]+|${KO_HOST})${MAIL_TAIL}`, "giu", "mail");
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z][A-Za-z0-9._%+-]{1,63}\s+at\s+[A-Za-z][A-Za-z0-9-]*(?:(?:\.|${DOT_MARK})(?:[A-Za-z0-9-]+|${KO_TLD_WORD}))+`, "giu", "mail", (m) => {
    const host = m[0].replace(/^.*?\s+at\s+/i, "").replace(new RegExp(DOT_MARK, "giu"), ".").replace(new RegExp(KO_TLD_WORD, "g"), (word) => KO_TLD[word] ?? word);
    return TLDS.has(host.split(".").pop()?.toLowerCase() ?? "");
  });
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z][A-Za-z0-9._%+-]{1,63}\s+at\s+(?:${KNOWN_MAIL_ALT})(?![A-Za-z0-9])`, "giu", "mail");
  // 메일 이름표 + 앞말 + 회사(메일은 minsu88 네이버요) · 회사 + 메일 + 앞말(네이버 메일 minsu88 로) — 앞말만 차지한다
  const localOnly = (m: RegExpExecArray) => {
    const at = m.indices?.[1];
    return at && /[A-Za-z]/.test(m[1]) && !NOT_ID.has(m[1].toLowerCase()) ? { start: at[0], end: m.indices?.[2]?.[1] ?? at[1] } : null;
  };
  c.each(String.raw`(?<![가-힣A-Za-z])(?:이메일|메일|e-?mail)\s?(?:주소)?\s?(?:은|는|이|가|:|：)?\s?([A-Za-z0-9._%+-]{2,64})\s?(${KO_HOST}|${KNOWN_MAIL_ALT})(?![A-Za-z0-9])`, "giud", "mail", localOnly);
  c.each(String.raw`(?:${KO_HOST}|${KNOWN_MAIL_ALT})\s?(?:이메일|메일|mail)\s?(?:주소)?\s?(?:은|는|이|가|:|：)?\s?([A-Za-z0-9._%+-]{2,64})(?![A-Za-z0-9@])`, "giud", "mail", localOnly);
  // 앞말 + 회사 + 메일(minsu88 네이버 메일로 보내 주세요)
  c.each(String.raw`(?<![A-Za-z0-9._%+-])([A-Za-z0-9._%+-]{2,64})\s?(?:${KO_HOST}|${KNOWN_MAIL_ALT})\s?(?:이메일|메일|mail)(?![A-Za-z])`, "giud", "mail", localOnly);
  // 3) 머리 없는 주소 — 점으로 이은 마디(영문 · 숫자 또는 한글) + 진짜 끝말(IANA 표). 한글 끝말은 뒤에 한글이 붙지 않을 때만, 줄임말(Mr.Kim)은 아니다
  //    가리기는 목록 번호 · 한 글자(1.Coffee · A.Shop)와 문장 끝에 붙은 영어 낱말(주문했어요.App)은 주소로 보지 않는다
  c.each(String.raw`(?<![\w@.\-])(?:${HOST_LABEL}\.)+[A-Za-z가-힣]{2,24}(?![A-Za-z0-9\-]*@)(?:/${URL_CHARS}*)?`, "giu", "link", (m) => {
    let hit = trimUrl(m[0]);
    const cut = hit.indexOf("/");
    const labels = (cut < 0 ? hit : hit.slice(0, cut)).split(".");
    let last = labels[labels.length - 1];
    if (/[가-힣]/.test(last) && !(TLDS.has(last) && !isHangul(c.text[m.index + (cut < 0 ? hit.length : cut)]))) {
      const latin = /^[A-Za-z]+/.exec(last)?.[0];
      if (!latin) return null;
      last = latin;
      labels[labels.length - 1] = latin;
      hit = labels.join("."); // 끝말에 한글 조사가 붙었으면 길(/…)도 버린다
    }
    if (!TLDS.has(last.toLowerCase())) return null;
    if (labels.length === 2 && ABBREVIATIONS.has(labels[0].toLowerCase()) && !hit.includes("/")) return null;
    if (labels.every((label) => /^\d+$/.test(label))) return null;
    if (!c.strict && labels.length === 2 && !hit.includes("/") && (labels[0].length === 1 || (/[요다죠까네지군함음]$/.test(labels[0]) && /^[A-Za-z]/.test(last)))) return null;
    return { start: m.index, end: m.index + hit.length };
  });
  // 3b) 점 + 한글로 쓴 끝말(evilpay.컴 · evilpay.케이알)
  c.each(String.raw`(?<![A-Za-z0-9.@\-])[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:\.[A-Za-z0-9-]{1,63})*\.(?:${KO_TLD_WORD})${KO_TAIL}`, "gu", "link");
  // 4) 가린 점 · 말로 쓴 점 · 띄어 쓴 점으로 이은 주소(evil [.] store · evil쩜com · evil(점)top · evil 닷 씨오) — 끝말은 표에 있거나 한글로 쓴 끝말
  c.each(String.raw`(?<![A-Za-z0-9])[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:(?:\.|${DOT_MARK})[A-Za-z0-9-]{1,63})*${DOT_MARK}(?:[A-Za-z]{2,24}|${KO_TLD_WORD})(?![A-Za-z0-9])(?:/${URL_CHARS}*)?`, "giu", "link", (m) => {
    const last = /([A-Za-z]{2,24}|[가-힣]+)$/u.exec(m[0].replace(/\/.*$/, ""))?.[1] ?? "";
    return TLDS.has(last.toLowerCase()) || last in KO_TLD;
  });
  // 4b) 가운뎃점 · 4c) 한쪽만 띄운 점 — 흔한 끝말만, 띄운 점은 소문자 주소만
  c.each(String.raw`(?<![A-Za-z0-9])[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:${MID_DOT}[A-Za-z0-9][A-Za-z0-9-]{0,62})*${MID_DOT}(?:${COMMON_TLD})(?![A-Za-z0-9])(?:/${URL_CHARS}*)?`, "giu", "link");
  c.each(String.raw`(?<![A-Za-z0-9.])[a-z0-9][a-z0-9-]{0,62}(?:(?:${LOOSE_DOT}|\.)[a-z0-9][a-z0-9-]{0,62})*${LOOSE_DOT}(?:${COMMON_TLD})(?![A-Za-z0-9])(?:/${URL_CHARS}*)?`, "gu", "link", (m) => /^[a-z0-9-]*[a-z]/.test(m[0]));
  // 5) 한글로 쓴 닷컴(이블페이닷컴 · 달빛결제 닷 컴)
  c.each(String.raw`(?<![가-힣A-Za-z0-9])[가-힣A-Za-z0-9]{2,20}\s?(?:닷|쩜)\s?(?:${KO_TLD_WORD})${KO_TAIL}`, "gu", "link");
}

/* ---- 남길 값 ---- */
const DATE_YMD = String.raw`(?:19|20)\d{2}\s?[.\-/년]\s?(?:1[0-2]|0?[1-9])\s?[.\-/월]\s?(?:3[01]|[12]\d|0?[1-9])(?:\s?일)?(?:\s?\.)?(?:\s?\([월화수목금토일]\))?`;
const DATE_MD = String.raw`(?:1[0-2]|0?[1-9])\s?[./\-]\s?(?:3[01]|[12]\d|0?[1-9])(?:\s?\.)?(?:\s?\([월화수목금토일]\))?`;
const TIME = String.raw`(?:[01]?\d|2[0-4])[:.][0-5]\d`;
/** 숫자 덩어리의 일부가 아니다 — 앞 6자 안에 '숫자 + 구분 기호'가 없고, 영문 낱말에 붙지 않았다(차지한 값 옆은 다음 차례에 풀린다) */
const START = String.raw`(?<![A-Za-z_])(?<!\d[\p{P}\p{S}\p{Z}\t]{0,6})(?<![\d,.])`;
/** 뒤에 숫자 무리가 더 붙지 않는다(2012-12-12-3456 · 1990.01.01-1234567 은 날짜가 아니다) */
const NOT_BEFORE_NUMBER = String.raw`(?!\d|\s?[.\-/·]\s?\d)`;
const VALUE_NUMBER = String.raw`(?:[1-9]\d{0,6}|0)(?:[.,]\d+)?`;
/** 셈이 맞는지(곱하기 · 나누기 먼저) — 3500*20=70000 은 맞고 010*1234=5678 은 틀린다 */
function arithmeticHolds(expression: string): boolean {
  const [left, right] = expression.replace(/\s+/g, "").replace(/[×xX]/g, "*").split("=");
  const tokens = left.match(/\d+|[*+\-/]/g) ?? [];
  const terms: number[] = [];
  let sign = 1, value = Number(tokens[0]);
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i], next = Number(tokens[i + 1]);
    if (op === "*") value *= next;
    else if (op === "/") value = next === 0 ? NaN : value / next;
    else { terms.push(sign * value); sign = op === "-" ? -1 : 1; value = next; }
  }
  terms.push(sign * value);
  const total = terms.reduce((sum, n) => sum + n, 0);
  return Number.isFinite(total) && Math.abs(total - Number(right)) < 1e-9;
}
/** '번 · 호'가 붙은 일곱 자리 넘는 수는 값이 아니라 번호다(1588-9999번 · 110123456789번 계좌) */
const idCounted = (hit: string) => /(?:번|호실|호)$/.test(hit.trim()) && hit.replace(/\D/g, "").length >= 7;

function claimValues(c: Claims): number {
  let count = 0;
  const keep = (source: string, pick?: (m: RegExpExecArray) => Pick) => { count += c.each(source, "giu", "keep", pick); };
  keep(String.raw`${START}${DATE_YMD}${RANGE}(?:${DATE_YMD}|${DATE_MD}|(?:3[01]|[12]\d|0?[1-9])\s?일)${NOT_BEFORE_NUMBER}`);
  keep(String.raw`${START}${DATE_MD}${RANGE}${DATE_MD}${NOT_BEFORE_NUMBER}`);
  keep(String.raw`${START}${TIME}${RANGE}${TIME}${NOT_BEFORE_NUMBER}`);
  keep(String.raw`${START}(?:19|20)\d{2}${RANGE}(?:19|20)?\d{2}(?:\s?(?:학년도|회계연도|년도|년|시즌))?${NOT_BEFORE_NUMBER}`);
  keep(String.raw`${START}${DATE_YMD}${NOT_BEFORE_NUMBER}`);
  keep(String.raw`${START}${TIME}(?::[0-5]\d)?(?!\d)`);
  keep(String.raw`${START}${DATE_MD}${NOT_BEFORE_NUMBER}`);
  // 같은 자릿수 수의 나열(240 250 260 · 15000 20000 25000 · 2023 2024 2025 · 10000 / 12000 / 15000) — 커지는 순서이고 모두 5 의 배수이거나 하나씩 늘 때만(전화 · 계좌는 이렇지 않다)
  keep(String.raw`${START}[1-9]\d{1,8}(?:(?:\s?[,/·]\s?|[ \t]+)[1-9]\d{1,8})+${NOT_BEFORE_NUMBER}`, (m) => {
    const numbers = m[0].split(/[\s,/·]+/).filter(Boolean);
    if (numbers.length < 2 || numbers.some((n) => n.length !== numbers[0].length)) return null;
    const values = numbers.map(Number);
    if (values.some((n, i) => i > 0 && n <= values[i - 1])) return null;
    return values.every((n) => n % 5 === 0) || values.every((n, i) => i === 0 || n === values[i - 1] + 1);
  });
  // 자릿수가 달라도 같은 간격으로 커지는 작은 수 나열(95 100 105 · 1 2 3 … 10) — 세 수 넘게 · 0 으로 시작하지 않음 · 세 자리까지(전화 · 계좌는 이렇지 않다)
  keep(String.raw`${START}[1-9]\d{0,2}(?:(?:\s?,\s?|[ \t]+)[1-9]\d{0,2}){2,}${NOT_BEFORE_NUMBER}`, (m) => {
    const values = m[0].split(/[\s,]+/).filter(Boolean).map(Number);
    const step = values[1] - values[0];
    return step > 0 && values.every((n, i) => i === 0 || n - values[i - 1] === step);
  });
  // 맞는 셈(3500*20=70000 · 1200 x 3 = 3600) — 셈이 맞을 때만 값이다(번호를 셈 모양으로 숨기지 못한다)
  keep(String.raw`${START}\d{1,9}(?:\s?[*×xX+\-/]\s?\d{1,9})+\s?=\s?\d{1,12}${NOT_BEFORE_NUMBER}`, (m) => arithmeticHolds(m[0]));
  if (!c.strict) {
    // 주문 · 상품 번호(주문번호 2026122412345 · 상품코드 12345678) · 여덟 자리 날짜(20261224) — 가리기만(사람에게 닿는 번호가 아니다)
    keep(String.raw`(?<=(?:주문|상품|제품|모델|예약|송장|운송장|접수|품목)\s?(?:번호|코드|넘버|no\.?)\s?(?:은|는|:|：)?\s?|(?:품번|모델명|바코드)\s?(?:은|는|:|：)?\s?)[1-9]\d{5,19}(?!\d)`);
    keep(String.raw`${START}20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])${NOT_BEFORE_NUMBER}`);
  }
  // 가로 * 세로 * 높이(1200*600*750) — 세 수, 두 수면 '사이즈 · 크기 · 가로' 같은 말이 옆에 있을 때
  keep(String.raw`${START}[1-9]\d{1,4}\s?[*xX×]\s?[1-9]\d{1,4}(?:\s?[*xX×]\s?[1-9]\d{1,4})?(?:\s?(?:mm|cm|m))?${NOT_BEFORE_NUMBER}`, (m) =>
    (m[0].match(/\d+/g)?.length ?? 0) >= 3 || /(?:사이즈|크기|규격|가로|세로|높이|폭|치수|mm|cm)/i.test(c.text.slice(Math.max(0, m.index - 12), m.index + m[0].length + 8)));
  // 0 으로 끝나는 큰 금액(1500000 · 5000000 · 12000000) — 가리기만(초안 검사는 원 · 쉼표가 있어야 값으로 본다)
  //   여덟 자리 대표번호 모양(1588-0000)은 번호로 둔다
  if (!c.strict) keep(String.raw`${START}(?:[1-9]\d{3}000|[1-9]\d{2,3}00000)${NOT_BEFORE_NUMBER}`, (m) => !(m[0].length === 8 && SERVICE_PREFIX.test(m[0].slice(0, 4)) && !m[0].slice(0, 4).endsWith("00")));
  // 범위 + 단위(2000-3000만원 · 1000-2000명 · 20-30봉 · 1,000-2,000원 · 1500000~2000000원) — 금액보다 먼저(뒷수만 금액으로 차지하면 앞수가 번호로 남는다).
  //   첫 수는 0 으로 시작하지 않는다(010-1234-5678개 는 범위가 아니다), '번 · 호'가 붙은 일곱 자리 넘는 수는 번호
  keep(String.raw`${START}(?:[1-9][\d,]{0,9}|0)(?:\.\d+)?\s?(?:${alt(COUNTERS)})?${RANGE}(?:[1-9][\d,]{0,9}|0)(?:\.\d+)?\s?${COUNTER}`, (m) => !idCounted(m[0]));
  // 금액 — 세 자리 쉼표(단위 없으면 9자리까지 · 원 · ₩ 가 붙으면 12자리까지 — 쉼표로 끊은 계좌 번호는 지키지 않는다) · 원이 붙은 수(10자리까지) · 3만 5천원
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[₩$€¥£]\s?)?(?:[1-9]\d{0,2}|0)(?:,\d{3})+(?:\.\d+)?(?:\s?${MONEY_UNIT})?(?![\d]|[.,\-]\d)`, (m) => {
    const digits = m[0].replace(/\D/g, "").length;
    return digits <= (/[₩$€¥£]|원|won|krw/i.test(m[0]) ? 12 : 9);
  });
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[₩$€¥£]\s?)?(?:[1-9]\d{0,9}|0)(?:\.\d+)?\s?${MONEY_UNIT}`);
  keep(String.raw`(?<![\d,.\-A-Za-z_])[₩$€¥£]\s?(?:[1-9]\d{0,9}|0)(?:\.\d+)?(?![\d])`);
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[1-9]\d{0,3}\s?(?:억|천만|백만|십만|만|천|백)\s?)+(?:[1-9]\d{0,3}\s?)?원?`, (m) => /[억만천백]/.test(m[0]));
  // 수 + 단위 하나(30명 · 2개 · 15% · 2층 · 11호 · 3박) — 세 자리 넘는 '호'는 호수(주소)일 수 있어 동 · 호 차례가 보고, '번'이 붙은 일곱 자리 넘는 수는 번호
  keep(String.raw`${START}${VALUE_NUMBER}\s?${COUNTER}`, (m) => !/\d{3,}\s?호/.test(m[0]) && !idCounted(m[0]));
  return count;
}

/* ---- 차 번호 ---- */
const PLATE_CHAR = "가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배하허호";
/** 시도 이름(서울 · 경기 · 제주 …) — 행정구역 표 한 곳(data/providers/regions.json) */
const REGIONS = alt(regionTable.sido);
const followedByCounter = (text: string, end: number) => COUNTER_AFTER.test(text.slice(end, end + 12));
/** 가운데 글자가 수량 단위(200부 · 30구 · 12호 · 2주 · 3도)이기도 한 차 번호 — 차 이야기가 근처에 있을 때만 차 번호다(명함 200부 9000) */
const COUNTER_PLATE_CHARS = "부구호주도자조배";
const VEHICLE = /(?:차량|자동차|주차|번호판|출차|입차|세차|차\s?번호|렌트|렌터카|정비|견인|차종|오토바이|(?<![가-힣])차(?:가|는|를|이|요|예요|이에요)?(?![가-힣]))/;
/** 차 번호 뒤에 와도 수량이 아닌 말 — 차 이야기(주차 · 차 · 차량 · 출차)와 '번 · 분'(12가3456번 차량 · 12가 3456 분 차) */
const PLATE_NOT_COUNT = /^\s?(?:번(?![지째])|분(?![가-힣])|차량|자동차|주차|출차|입차|세차|정비|견인|차(?:가|는|를|이|좀|도|요)?(?![가-힣]))/;
function claimPlates(c: Claims) {
  c.each(String.raw`(?<!\d)\d{2,3}\s?[-·]?\s?([${PLATE_CHAR}])\s?[-·]?\s?\d{4}(?!\d)`, "gu", "plate", (m) => {
    const end = m.index + m[0].length;
    if (followedByCounter(c.text, end) && !PLATE_NOT_COUNT.test(c.text.slice(end, end + 8))) return null;
    return !COUNTER_PLATE_CHARS.includes(m[1]) || VEHICLE.test(c.text.slice(Math.max(0, m.index - 24), end + 12));
  });
  c.each(String.raw`(?:${REGIONS})\s?(?:[가-힣]{1,3}\s?)?[${PLATE_CHAR}]\s?[-·]?\s?\d{4}(?!\d)`, "gu", "plate", (m) => {
    const end = m.index + m[0].length;
    return !followedByCounter(c.text, end) || PLATE_NOT_COUNT.test(c.text.slice(end, end + 8));
  });
}

/* ---- 아이디 ---- */
const SENTENCE_END = /[.!?](?=\s|$)|\n/g;
function windowAround(view: string, start: number, end: number, size = 24): { left: [number, number]; right: [number, number] } {
  let leftStart = Math.max(0, start - size);
  for (const m of view.slice(leftStart, start).matchAll(SENTENCE_END)) leftStart = Math.max(leftStart, Math.max(0, start - size) + (m.index ?? 0) + m[0].length);
  let rightEnd = Math.min(view.length, end + size);
  const stop = view.slice(end, rightEnd).search(SENTENCE_END);
  if (stop >= 0) rightEnd = end + stop;
  return { left: [leftStart, start], right: [end, rightEnd] };
}
const LATIN_TOKEN = /(?<![A-Za-z0-9._-])[A-Za-z0-9][A-Za-z0-9._-]{1,29}(?![A-Za-z0-9_-])/g;
/** 이름표 뒤 한글 아이디(카톡: 길동이77 · 카톡 아이디 길동이77 · 카톡은 길동이77) — 숫자 · 영문이 들거나 ':'가 있어야 한다 */
const KO_ID_BINDING = new RegExp(String.raw`^\s?(?:(?:아이디|아디|id)\s?(?:는|은|이|가)?\s?([:=])?|(?:는|은|이|가)?\s?([:=])?)\s?['"“”‘’「『(\[]?\s?@?([가-힣A-Za-z0-9._-]{2,20})`, "i");
const ID_TRAIL = new RegExp(String.raw`(?<=[A-Za-z0-9_])(?:${JOSA_ALT})$`, "u");
const NOT_KO_ID = /^(?:없|모르|뭐|어디|어떻|채널|아이디|계정|추가|검색|연락|문의|친구)/;
/*
 * 이름표 → 낱말 묶음(3차). 이름표와 낱말 사이 말(묶는 말)과 낱말 뒤 말(따르는 말)을 같이 본다.
 *   센 묶음: ':' · '=' · '→'(줄을 넘어도) · '아이디(는)' · '은/는/이/가 ' · '알려드려요. ' 같은 알림 말(문장 · 줄을 넘어도)
 *   여린 묶음: 한 칸 · 여는 괄호 · 줄바꿈 하나 — '아이디 · 계정 · id' 이름표는 여린 묶음도 센 묶음
 *   따르는 말: 끝 · 줄바꿈 · 문장 부호 / 조사 두 개까지(뒤에 한글이 붙지 않음) / 검색 · 추가 · 연락 · 송금 … 같은 말
 */
const ID_WORD = String.raw`(?:아이디|아디|계정명|계정|닉네임|핸들|id)`;
const TOPIC = String.raw`(?:은|는|이|가)`;
const OPEN = String.raw`[(\[{「『"'“‘<]`;
const ANNOUNCE = alt(["알려드려요", "알려 드려요", "알려드릴게요", "알려 드릴게요", "알려드립니다", "알려 드립니다", "남겨요", "남길게요", "남깁니다", "드려요", "드릴게요", "드립니다", "적어요", "적을게요", "적습니다", "주세요", "이요", "이에요", "예요", "입니다", "요", "아래예요", "아래입니다", "아래요", "아래"]);
/** 이름표와 낱말 사이의 하는 말(카톡 친구추가 scam · 카톡 친추는 scam · 인스타 팔로우: scam) */
const GAP_ACTION = alt(["친구 추가", "친구추가", "친추", "추가", "검색", "팔로우", "follow", "디엠", "dm", "메시지", "메세지", "송금", "입금", "가입", "초대"]);
const GAP_STRONG = [
  new RegExp(String.raw`^\s?(?:(?:으로|로|에서|에)\s?)?(?:${GAP_ACTION})\s?(?:은|는|:|：|=)?\s?${OPEN}?\s?$`, "iu"),
  new RegExp(String.raw`^\s?(?:${ID_WORD}\s?)?(?:${TOPIC}\s?)?(?:[:=：→]|->)\s*${OPEN}?\s?$`, "iu"),
  new RegExp(String.raw`^\s?${ID_WORD}${TOPIC}?\s?${OPEN}?\s?$`, "iu"),
  new RegExp(String.raw`^${TOPIC}\s${OPEN}?$`, "u"),
  new RegExp(String.raw`^\s?(?:${ID_WORD}\s?)?(?:${TOPIC}\s?)?(?:${ANNOUNCE})[\s.!~:]*${OPEN}?$`, "iu"),
  // '(으)로 연락 주세요.' 뒤에 남긴 낱말(카톡으로 연락주세요. minsu88)
  new RegExp(String.raw`^\s?(?:으로|로|에서|에)?\s?(?:연락|톡|문자|메시지|메세지|디엠|dm|친추|친구\s?추가|추가)\s?(?:주세요|해\s?주세요|주시면\s?돼요|주시면|줘요|줘|부탁(?:드려요|드립니다|해요)?|하세요|해요)?[\s.!~:]*${OPEN}?$`, "iu"),
  // 영어로 쓴 묶음(my kakao id is minsu88)
  /^\s(?:id\s)?(?:is|=)\s$/i,
];
/** 영어 문장 속이어도 아이디를 묶는 앞말(id is minsu88 · add me at minsu88) */
const EN_BINDING = new Set(["is", "at", "on", "via", "add", "search", "find", "contact", "follow", "dm", "id"]);
const GAP_WEAK = new RegExp(String.raw`^(?:[ \t]|\n|${OPEN})$`, "u");
/** 아이디 뒤 말끝 — 조사 · 어미 표 한 곳(JOSA_ENDINGS)에 '고'(이고의 줄임)를 더한다 */
const ID_PARTICLES = alt([...JOSA_ENDINGS, "고"]);
const FOLLOW_END = /^[ \t]*(?:$|\n|[\p{P}\p{S}])/u;
const FOLLOW_PARTICLE = new RegExp(String.raw`^[ \t]?(?:${ID_PARTICLES}){1,2}(?![가-힣])`, "u");
const FOLLOW_VERB = new RegExp(String.raw`^[ \t]?(?:${ID_PARTICLES})?[ \t]?(?:${alt(["검색", "추가", "친추", "친구", "연락", "디엠", "dm", "메시지", "메세지", "톡", "보내", "남겨", "주세요", "계정", "아이디", "채널", "프로필", "페이지", "팔로우", "follow", "앞으로", "앞", "명의", "송금", "입금", "결제", "가입", "초대", "입력"])})`, "iu");
/** 이름표에서 떨어진 낱말에도 아이디로 읽는 뒷말(검색 · 추가 · 송금 …) — '보내 · 주세요'처럼 흔한 말은 이름표 바로 옆일 때만 */
const FOLLOW_STRONG_VERB = new RegExp(String.raw`^[ \t]?(?:${ID_PARTICLES})?[ \t]?(?:${alt(["검색", "추가", "친추", "친구", "연락", "디엠", "dm", "메시지", "메세지", "앞으로", "명의", "송금", "입금", "결제"])})`, "iu");
/** 아이디 모양 — 글자에 숫자 · _ · . 가 섞였다(minsu88 · bread_lover · minsu.bakes) */
const idShaped = (token: string) => /[A-Za-z]/.test(token) && /[\d_.]/.test(token);
const ID_LABEL_WORDS = new Set(["아이디", "아디", "계정명", "계정", "닉네임", "핸들", "id", "추천인", "추천인코드", "추천코드", "초대코드"]);
/** 검색어 — 검색 엔진 · 메신저 이름 뒤 '○○ 검색'의 한글 검색어(초안 검사만: 근거의 가게 이름 · 그 플랫폼과 견준다) */
const SEARCH_ENGINES = ["네이버 지도", "네이버지도", "네이버", "구글 지도", "구글지도", "구글맵", "구글", "카카오맵", "카카오 맵", "다음 지도", "빙", "지도", "naver", "google", "포털 사이트", "포털"];
/** '다음'은 검색 엔진일 때만(다음에서 · 다음 검색창 · 다음 앱) — 다음 주 · 다음에 오실 때는 아니다 */
const DAUM = String.raw`다음(?=\s?(?:에서|검색창|앱|지도|포털))`;
/** 검색하는 말 — 검색 · 찾아 · 쳐 · 치시면 · 넣으시면 · 입력(앞에 빈칸이나 조사가 있어야 한다: '마치면'의 '치면'은 아니다) */
const SEARCH_VERB = alt(["검색", "찾아", "찾으", "치시면", "치면", "치고", "쳐", "입력", "넣으시면", "넣으면", "넣어", "넣고"]);
const SEARCH_TERM = new RegExp(String.raw`${GLUED}(${labelSource([...SEARCH_ENGINES, ...KO_LABELS])}|${DAUM})\s?(?:에서|에|의)?\s?(?:채널|앱|지도|검색창)?\s?(?:에서|에)?\s?['"“‘「『]?([^\n'"“”‘’「」『』]{1,30}?)['"”’」』]?(?:\s?(?:을|를|으로|로|라고|이라고)\s?|\s)(?:${SEARCH_VERB})`, "giud");
/** 앱 장터 + 앱 이름 + 받기 · 설치(앱스토어에서 ○○ 앱을 받아 주세요) */
const APP_TERM = new RegExp(String.raw`(?:${labelSource(["앱스토어", "앱 스토어", "애플 스토어", "플레이스토어", "플레이 스토어", "구글 플레이", "원스토어", "원 스토어", "갤럭시 스토어", "app store", "play store", "google play"])})\s?(?:에서|에)?\s?['"“‘「『]?([^\n'"“”‘’「」『』]{1,30}?)['"”’」』]?(?:\s?(?:앱|어플|어플리케이션)\s?(?:을|를)?|\s?(?:을|를))?\s?(?:받|설치|다운|검색|찾)`, "giud");
/** 검색어 안에 조사 + 빈칸이 있으면 검색어가 아니라 문장이다(네이버 예약에서 날짜를 넣으시면) */
const NOT_TERM = /(?:에서|에|으로|로|을|를|은|는|이|가|의)\s/;
/** 한글 채널 · 계정 이름(초안 검사만) — 이름표 바로 뒤의 따옴표 속 이름 · '(으)로 · 을' + 추가 · 문의 같은 말이 붙은 이름 · 맨 이름 */
const CHANNEL_NAME_LABELS = new Set(["채널명", "계정명"]);
const STRONG_CHANNEL_LABELS = new Set(["플친", "플러스친구", "채널명", "계정명", "오픈채팅방", "오픈채팅", "오픈톡", "단톡방", "카톡방"]);
const CHANNEL_VERB = alt(["친구 추가", "친구추가", "친추", "추가", "팔로우", "구독", "들어오", "입장", "오세요", "와 주", "와주", "문의", "연락", "디엠", "dm", "검색", "찾아", "가입", "참여", "참가", "방문"]);
const NOT_CHANNEL_NAME = /^(?:없|모르|뭐|어디|어떻|채널|아이디|계정|추가|검색|연락|문의|친구|팔로우|구독|운영|무료|새로|간단|꼭|공식|바로|소식|이벤트|알림|오픈|개설|프로필|홈|링크|주소|있|만들|확인|이용|사용|참여|가입|등록|방문|여기|저기|이곳|해당|많|자주|편하|편리|빠르|쉽|함께|같이|먼저|지금|언제)/;
const NOT_CHANNEL_END = /(?:하게|히|롭게|스럽게|적으로|해|하|해서|하고|하면|하시면|하세요|했|할|한|된|돼|되|하는|하기|기|요|다|까|죠|네|니다|세요|어요|아요|지만|는데|면서)$/;

function claimIds(c: Claims) {
  if (c.strict) {
    c.each(SEARCH_TERM.source, SEARCH_TERM.flags, "search", (m) => {
      const at = m.indices?.[2];
      const term = m[2].trim();
      if (!at || !/[가-힣]/.test(term) || term.length < 2 || NOT_TERM.test(term)) return null;
      const word = m[1].replace(/\s+/g, "").toLowerCase();
      const platform = SEARCH_ENGINES.some((engine) => engine.replace(/\s+/g, "").toLowerCase() === word) ? "search" : (LABEL_PLATFORM.get(word) ?? "?");
      const start = at[0] + (m[2].length - m[2].trimStart().length);
      return { start, end: start + term.length, extra: { platform: platform === "?" ? "search" : platform } };
    });
    c.each(APP_TERM.source, APP_TERM.flags, "search", (m) => {
      const at = m.indices?.[1];
      const term = m[1].trim();
      if (!at || !/[가-힣A-Za-z]/.test(term) || term.length < 2 || NOT_TERM.test(term)) return null;
      const start = at[0] + (m[1].length - m[1].trimStart().length);
      return { start, end: start + term.length, extra: { platform: "search" } };
    });
  }
  const view = c.view;
  const labels = [...view.matchAll(LABEL)]
    .filter((m) => !NOT_LABEL_AFTER[m[0]]?.test(view.slice((m.index ?? 0) + m[0].length)))
    .map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, word: m[0].replace(/\s+/g, "").toLowerCase(), korean: /[가-힣]/.test(m[0]), platform: LABEL_PLATFORM.get(m[0].replace(/\s+/g, "").toLowerCase()) ?? "?" }));
  const platformNear = (start: number, end: number) => {
    let best: { platform: string; distance: number } | null = null;
    for (const label of labels) {
      const distance = label.end <= start ? start - label.end : label.start >= end ? label.start - end : 0;
      if (distance <= 24 && label.platform !== "?" && (!best || distance < best.distance)) best = { platform: label.platform, distance };
    }
    return best?.platform ?? "?";
  };
  // @아이디(@ 뒤 한 칸까지 · 한글 아이디 포함) — 영문이 들었거나 한글로 시작해야 한다(@1500원 은 단가)
  c.each(String.raw`(?<![A-Za-z0-9._%+\-@])@\s?([A-Za-z0-9가-힣._]{2,30})`, "gu", "id", (m) => {
    const body = m[1].replace(/[._]+$/, "");
    if (body.length < 2 || (!/[A-Za-z]/.test(body) && !/^[가-힣]/.test(body))) return null;
    const start = m.index, end = start + m[0].length - (m[1].length - body.length);
    return { start, end, extra: { platform: platformNear(start, end) } };
  });
  // 위챗 아이디(wxid_…)는 이름표가 없어도
  c.each(String.raw`(?<![A-Za-z0-9_])wxid_[A-Za-z0-9_-]{3,30}`, "gi", "id", (m) => ({ start: m.index, end: m.index + m[0].length, extra: { platform: "wechat" } }));
  // 영문 낱말 — 이름표 오른쪽 묶음 · 괄호 속 이름표(scam99(카톡 아이디)) · 같은 문장 24자 안 · 이름표 없이 '검색 · 추가'
  const now = c.view;
  for (const m of now.matchAll(LATIN_TOKEN)) {
    const token = m[0].replace(/[._-]+$/, "");
    const start = m.index ?? 0, end = start + token.length;
    if (token.length < 3 || !/[A-Za-z]/.test(token) || NOT_ID.has(token.toLowerCase()) || LABEL_PLATFORM.has(token.toLowerCase()) || !c.free(start, end)) continue;
    // 영어 문장 속 낱말(the 2pm class · Dalbit Bakery) — 한 칸 옆이 이름표 · 묶는 말이 아닌 영어 낱말이면 아이디가 아니다
    const prevWord = /([A-Za-z][A-Za-z']*) $/.exec(now.slice(Math.max(0, start - 20), start))?.[1];
    const nextWord = /^ ([A-Za-z][A-Za-z']*)/.exec(now.slice(end, end + 20))?.[1];
    if (prevWord && !LABEL_PLATFORM.has(prevWord.toLowerCase()) && !EN_BINDING.has(prevWord.toLowerCase())) continue;
    if (nextWord && !LABEL_PLATFORM.has(nextWord.toLowerCase())) continue;
    const after = now.slice(end, end + 24);
    const ends = FOLLOW_END.test(after), particle = FOLLOW_PARTICLE.test(after), verb = FOLLOW_VERB.test(after);
    const shaped = idShaped(token);
    let platform: string | null = null;
    const left = labels.filter((label) => label.end <= start && start - label.end <= 30).pop();
    if (left) {
      const gap = now.slice(left.end, start);
      const strong = GAP_STRONG.some((pattern) => pattern.test(gap)) || (ID_LABEL_WORDS.has(left.word) && GAP_WEAK.test(gap));
      const weak = !strong && GAP_WEAK.test(gap);
      // 초안 검사는 여린 묶음 + 끝도 아이디로 본다(DM scamshop · add me on kakao scamshop)
      if ((strong && (ends || particle || verb)) || (weak && ((shaped && ends) || particle || verb || ((left.korean || c.strict) && ends)))) platform = left.platform;
    }
    if (!platform) {
      const bracket = /^\s?[(\[]\s?/.exec(now.slice(end, end + 3));
      const inside = bracket && labels.find((label) => label.start === end + bracket[0].length);
      if (inside) platform = inside.platform;
    }
    if (!platform) {
      const near = labels.find((label) => {
        const { left: [from], right: [, to] } = windowAround(now, label.start, label.end);
        return start >= from && end <= to;
      });
      const lower = token === token.toLowerCase();
      if (near && ((shaped && (ends || particle || verb)) || FOLLOW_STRONG_VERB.test(after) || (shaped && lower && token.length >= 4))) platform = near.platform;
    }
    if (!platform && shaped && /^\s?(?:을|를|으로|로)?\s?(?:검색|추가|친추|친구\s?추가)/.test(after)) platform = "?";
    if (platform) c.claim(start, end, "id", { platform: platform === "?" ? platformNear(start, end) : platform });
  }
  for (const label of labels) {
    const now = c.view;
    const { right } = windowAround(now, label.start, label.end);
    const ko = KO_ID_BINDING.exec(now.slice(label.end, right[1]));
    if (!ko) continue;
    const value = ko[3].replace(ID_TRAIL, "");
    const bound = Boolean(ko[1] || ko[2]) || /^\s?(?:아이디|아디|id)/i.test(now.slice(label.end, right[1]));
    if (value.length < 2 || !/[가-힣A-Za-z]/.test(value) || NOT_KO_ID.test(value) || NOT_ID.has(value.toLowerCase())) continue;
    if (!(bound && /[가-힣]/.test(value) && (ko[1] || ko[2] || /[A-Za-z0-9_]/.test(value))) && !(/[가-힣]/.test(value) && /[A-Za-z0-9_]/.test(value))) continue;
    const start = label.end + ko[0].length - ko[3].length;
    c.claim(start, start + value.length, "id", { platform: label.platform });
  }
  if (c.strict) claimChannelNames(c, labels, platformNear);
}

/**
 * 한글 채널 · 계정 이름(초안 검사만 — 가게 이름이 아니면 남의 채널이다). 이름표 사슬(카톡 플친 · 카카오톡 채널)은 마지막 이름표만 본다.
 *   따옴표 속 이름 · 채널명/계정명 뒤 이름 · '(으)로 · 을 · 라고' + 추가 · 문의 같은 말이 붙은 세 글자 넘는 이름 ·
 *   네 글자 넘는 맨 이름(플친 · 오픈채팅방 같은 센 이름표 뒤이거나, 추가 · 문의 같은 말이나 문장 끝이 뒤따를 때 — '간단하게 · 팔로우해'는 이름이 아니다)
 * 검색어처럼 근거의 가게 이름 · 그 플랫폼과 견준다(foreignContacts).
 */
function claimChannelNames(c: Claims, labels: ReadonlyArray<{ start: number; end: number; word: string; platform: string }>, platformNear: (start: number, end: number) => string) {
  const view = c.view;
  const stripTail = (value: string) => { let out = value; for (let i = 0; i < 2; i++) { const next = out.replace(new RegExp(String.raw`(?:${JOSA_ALT})$`, "u"), ""); if (next === out || next.length < 2) break; out = next; } return out; };
  labels.forEach((label, i) => {
    const next = labels[i + 1];
    if (next && /^\s?$/.test(view.slice(label.end, next.start))) return;
    const rest = view.slice(label.end, label.end + 48);
    let value: string | null = null, offset = 0;
    const quoted = /^\s?(?:은|는|이|가|:|：)?\s?['"“‘「『]([^'"”’」』\n]{2,30})['"”’」』]/u.exec(rest);
    const named = CHANNEL_NAME_LABELS.has(label.word) ? /^\s?(?:은|는|이|가|:|：)?\s?([가-힣A-Za-z0-9]{2,20})/u.exec(rest) : null;
    const marked = new RegExp(String.raw`^\s([가-힣A-Za-z0-9]{3,20})\s?(?:으로|로|을|를|이라고|라고)\s?(?:${CHANNEL_VERB})`, "iu").exec(rest);
    const bare = /^\s([가-힣A-Za-z0-9]{4,20})(?=$|\s|[.!?,~])/u.exec(rest);
    if (quoted) { value = quoted[1]; offset = quoted[0].length - 1 - quoted[1].length; }
    else if (named) { value = stripTail(named[1]); offset = named[0].length - named[1].length; }
    else if (marked) { value = marked[1]; offset = 1; }
    else if (bare) {
      // 끝 글자가 말끝처럼 보여도(달빛모임의 '임') 떼고 네 글자가 안 되면 이름 그대로 본다
      const word = stripTail(bare[1]).length >= 4 ? stripTail(bare[1]) : bare[1];
      const after = rest.slice(bare[0].length);
      const strong = STRONG_CHANNEL_LABELS.has(label.word) || new RegExp(String.raw`^\s?(?:을|를|으로|로)?\s?(?:${CHANNEL_VERB})`, "iu").test(after) || /^\s*(?:$|[.!?~\n])/.test(after);
      if (strong && word.length >= 4 && !NOT_CHANNEL_END.test(word)) { value = word; offset = 1; }
    }
    if (!value || !/[가-힣]/.test(value) || NOT_CHANNEL_NAME.test(value.trim())) return;
    const start = label.end + offset, end = start + value.length;
    const platform = label.platform === "?" ? platformNear(label.start, label.end) : label.platform;
    c.claim(start, end, "search", { platform: platform === "?" ? "search" : platform });
  });
}

/* ---- 비밀번호 · 현관 번호 ---- */
/** 값을 바로 담는 이름표(비밀번호 · 인증번호 · cvc) */
const PURE_SECRET_KO = String.raw`(?:비밀\s?번호|비번|패스\s?워드|암호|핀\s?번호|인증\s?번호|출입\s?번호|보안\s?코드)`;
const PURE_SECRET_EN = String.raw`(?:password|passwd|pwd|pw|otp|cvc2?|cvv2?)`;
/** 물건 이름이기도 한 이름표(현관 · 도어락 · 번호키) — ':' · '눌러' 같은 말이 같이 있어야 값이다(번호키 SHP-DP609 · 현관 1200 폭은 상품 · 크기) */
const OBJECT_SECRET = String.raw`(?:공동\s?현관|공현|현관문?|출입문|출입|도어\s?[락록]|번호\s?키)`;
const SECRET_PURE_HEAD = String.raw`(?:${GLUED}(?:${OBJECT_SECRET}\s?)?(?:${PURE_SECRET_KO}|${OBJECT_SECRET}\s?(?:번호|코드))|(?<![A-Za-z0-9])${PURE_SECRET_EN}(?![A-Za-z]))`;
const SECRET_OBJECT_HEAD = String.raw`${GLUED}${OBJECT_SECRET}`;
const SECRET_SEP = String.raw`\s?(?:은|는|이|가|:|：|=|->|→)?\s?`;
/** 번호판을 누르는 기호 말(별 · 샵 · 우물 정 · 종 · 열쇠 · 호출)과 기호(# *) — 현관 번호에 붙여 적는다(종1234 · 샵1234샵 · 별 1234) */
const KEYPAD = String.raw`(?:우물\s?정|별표|별|샵|샾|종|열쇠|호출|[#*＃＊])`;
/** 값 — 기호 말이 붙은 숫자 · 한 자씩 띄운 숫자(1 2 3 4) · 한글로 읽은 숫자(일이삼사) · 숫자 · 영문 · 기호 낱말('잊어버렸어요' · '변경은' · '뭐예요'는 묻는 말이다) */
const SECRET_VALUE = String.raw`(${KEYPAD}\s?\d{3,8}(?!\d)(?:\s?${KEYPAD}(?![가-힣]))?|\d{3,8}\s?${KEYPAD}(?![가-힣])|\d(?:[ .\-·]\d){2,11}(?!\d)|[공영일이삼사오육칠팔구]{3,12}(?=$|[^가-힣]|(?:이에요|예요|이요|요|입니다|이고|번|을|를|으로|로|은|는)(?![가-힣]))|[A-Za-z0-9!@#$%^&*._+=\-]{2,24})`;
/** 물건 이름표(현관 · 도어락) 뒤 맨 번호 — 세 자리에서 여덟 자리 숫자(기호 말이 붙어도), 뒤에 크기 · 단위 말이 오지 않을 때(현관 1200 폭 · 공동현관 1200 사이즈는 크기) */
const BARE_CODE = new RegExp(String.raw`^${KEYPAD}?\s?\d{3,8}\s?${KEYPAD}?$`, "u");
const SIZE_AFTER = /^\s?(?:폭|너비|넓이|높이|가로|세로|사이즈|규격|치수|길이|두께|mm|cm|센치|센티|미리|밀리|중문|짜리|형|타입|모델|제품|용)/i;
/** 누르는 말(1234 눌러주세요 · 1234번 누르세요) */
const PRESS = /^\s?(?:번\s?)?(?:을|를|으로|로)?\s?(?:눌러|누르|입력|치면|치고|쳐|찍)/;
function claimSecrets(c: Claims) {
  // #1234* · 1234# · *1234* — 현관 · 출입 번호를 누르는 모양
  c.each(String.raw`(?<![\w#*])(?:[#*]\s?\d{3,8}\s?[#*]|\d{3,8}\s?[#*])(?![\w])`, "g", "secret");
  const group1 = (m: RegExpExecArray): Pick => { const at = m.indices?.[1]; return at ? { start: at[0], end: at[1] } : null; };
  // 카드 유효기간(유효기간 12/27 · 2027/12) — 날짜 값보다 먼저
  c.each(String.raw`(?:유효\s?기간|만료\s?일|exp(?:iry)?\.?)\s?(?:은|는|:|：)?\s?((?:0?[1-9]|1[0-2])\s?[/.\-]\s?(?:20)?\d{2}|(?:20)?\d{2}\s?[/.\-년]\s?(?:0?[1-9]|1[0-2])\s?월?)(?!\d)`, "giud", "secret", group1);
  // 생년월일(생년월일 1990.01.01 · 900101) — 생일 날짜(12월 24일)는 주문 날짜라 남긴다
  c.each(String.raw`(?:생년\s?월일|출생일|생년|생일)\s?(?:은|는|이|:|：)?\s?((?:19|20)\d{2}\s?[.\-/년]\s?(?:0?[1-9]|1[0-2])\s?[.\-/월]\s?(?:0?[1-9]|[12]\d|3[01])\s?일?|(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?!\d)`, "giud", "secret", group1);
  // 카드 · 전화 · 계좌 끝자리(카드 끝자리 3456)
  c.each(String.raw`(?:카드|폰|휴대폰|핸드폰|전화|전화번호|번호|계좌)\s?(?:번호\s?)?(?:의\s?)?(?:끝\s?자리|뒷\s?자리|뒤\s?(?:4|네)\s?자리|마지막\s?(?:4|네)\s?자리)\s?(?:는|은|가|이|:|：)?\s?(\d{4})(?!\d)`, "giud", "secret", group1);
  const take = (source: string, object: boolean) => c.each(source, "giud", "secret", (m) => {
    const at = m.indices?.[2];
    if (!at) return null;
    const value = m[2], sep = m[1] ?? "";
    if (!/[A-Za-z0-9공영일이삼사오육칠팔구]/.test(value)) return null;
    const after = c.text.slice(at[1], at[1] + 12);
    // 단위가 붙은 수는 값(4자리 · 10개) — '번'은 세 자리 넘는 번호일 때만 누르는 번호(1234번 누르세요)
    if (COUNTER_AFTER.test(after) && !(/^\s?번(?![지째호])/.test(after) && (value.replace(/\D/g, "").length >= 3 || /^[공영일이삼사오육칠팔구]+$/.test(value)))) return null;
    if (object && !/[:：=→]|->/.test(sep) && !PRESS.test(after) && !(/[은는]/.test(sep) && /^\s?(?:이에요|예요|입니다|이요|요)/.test(after))
      && !(BARE_CODE.test(value) && !SIZE_AFTER.test(after))) return null;
    return { start: at[0], end: at[1] };
  });
  take(String.raw`${SECRET_PURE_HEAD}(${SECRET_SEP})${SECRET_VALUE}`, false);
  take(String.raw`${SECRET_OBJECT_HEAD}(${SECRET_SEP})${SECRET_VALUE}`, true);
  // 같은 문장에 이어 적은 다른 번호(공동현관은 1234이고 집은 5678이에요 · 비번 1234, 현관은 5678)
  for (const span of c.spans.filter((item) => item.kind === "secret")) {
    const tail = c.view.slice(span.end, span.end + 40);
    const stop = tail.search(/[.!?\n]/);
    const sentence = stop < 0 ? tail : tail.slice(0, stop);
    for (const m of sentence.matchAll(new RegExp(String.raw`(?<![가-힣])[가-힣]{1,6}\s?(?:은|는|:|：)\s?(${KEYPAD}?\s?\d{3,8}(?!\d)(?:\s?${KEYPAD}(?![가-힣]))?)`, "gud"))) {
      const at = m.indices?.[1];
      if (!at) continue;
      const after = c.text.slice(span.end + at[1], span.end + at[1] + 12);
      if (COUNTER_AFTER.test(after) || SIZE_AFTER.test(after)) continue;
      c.claim(span.end + at[0], span.end + at[1], "secret");
    }
  }
  // pin 은 숫자만(pin badge 는 상품)
  c.each(String.raw`(?<![A-Za-z0-9])pin(?:\s?(?:번호|code|number))?\s?(?:은|는|:|：|=)?\s?(\d{3,8})(?!\d)`, "giud", "secret", (m) => {
    const at = m.indices?.[1];
    return at ? { start: at[0], end: at[1] } : null;
  });
  // ':' · '=' 로 준 한글 값 · '은/는 ○○예요'
  c.each(String.raw`(?:${SECRET_PURE_HEAD}|${SECRET_OBJECT_HEAD})\s?(?:[:=：]\s?([가-힣]{2,12})|(?:은|는)\s?([가-힣]{2,12}?)\s?(?=이에요|예요|입니다))`, "giu", "secret", (m) => {
    const value = m[1] ?? m[2];
    const start = m.index + m[0].length - value.length;
    return { start, end: start + value.length };
  });
}

/* ---- 주소(동 · 호수 · 번지 · 도로명) ---- */
const BUILDINGS = alt(["아파트", "빌라", "오피스텔", "맨션", "연립", "주택", "빌딩", "타워", "하우스", "캐슬", "팰리스", "레지던스", "원룸", "투룸", "고시원", "기숙사", "단지", "주공",
  "래미안", "자이", "푸르지오", "힐스테이트", "아이파크", "더샵", "e편한세상", "롯데캐슬", "센트레빌", "꿈에그린", "어울림", "스위첸", "데시앙", "해링턴", "휴먼시아", "리슈빌", "하늘채", "아크로", "써밋",
  "하이츠", "타운", "그린빌", "빌리지", "파크", "힐스", "시티", "하임", "빌", "뷰", "카운티", "프라자", "플라자", "상가"]);
/** 윗 지역 — 시도(서울 · 경기도 · 서울특별시) · 시군구(마포구 · 고양시 · 양평군). 이름은 행정구역 표에서 읽는다('혹시 · 친구 · 주문시'는 지역이 아니다) */
const AREA_UPPER = new RegExp(String.raw`(?<![가-힣])(?:${alt(regionTable.sigungu)}|(?:${REGIONS})(?:특별시|광역시|특별자치시|특별자치도|시|도)?|충청북도|충청남도|전라북도|전라남도|경상북도|경상남도)(?=$|[^가-힣]|(?:에서|에|의|은|는|쪽)(?![가-힣]))`, "u");
/** 리(里) 위의 읍 · 면(모현읍 일산리) */
const RI_UPPER = /(?<![가-힣])[가-힣]{2,5}(?:읍|면)(?![가-힣])/u;
/** 주소를 말하는 앞말(주소는 · 배송지 · 도로명) */
const PLACE_WORD = /(?:주소|배송지|도로명|지번|위치|사는\s?곳|저희\s?집|우리\s?집)/;
const placeContext = (text: string, start: number) => { const before = text.slice(Math.max(0, start - 24), start); return AREA_UPPER.test(before) || PLACE_WORD.test(before); };
/** 번지 · 건물 번호 뒤 동 · 층 · 호(월드컵로 12 101동 1203호 · 망원동 123 201호) — 있으면 주소로 같이 가린다 */
const UNIT_TAIL = String.raw`(?:\s?\d{1,4}\s?동)?(?:\s?\d{1,3}\s?층)?(?:\s?\d{1,5}\s?(?:호실|호))?`;
/** 건물 번호 뒤 건물 이름(152 빌딩 · 123 한빛빌딩 5층) — 짧은 건물 말(빌 · 뷰 · 파크)이 다른 낱말의 첫머리(빌려 · 뷰티)면 아니다 */
const BUILDING_AFTER = new RegExp(String.raw`^\s?(?:[가-힣A-Za-z0-9]{1,10}\s?)?(?:${BUILDINGS})(?:(?![가-힣])|(?=(?:에서|에|으로|로|이에요|예요|입니다|이고|이요|요|이|가|은|는)(?![가-힣])))`, "u");
/** 건물 번호 뒤 찾아오는 말(으로 보내주세요 · 로 배달 · 로 와 주세요 · 인데요 배달 되나요) */
const VISIT_AFTER = /^\s?(?:이에요|예요|인데요|인데|이고요|이고|입니다|이요|요)?\s?(?:으로|로|에|에서|까지|쪽으로|쪽)?\s?(?:보내|배달|배송|와\s?주|오시|오세요|방문|도착|찾아오|가져다|갖다|픽업|퀵)/u;
/** 시군구 이름에서 구 · 시 · 군을 뗀 말(마포 · 강남 · 고양) — 도로명 바로 앞에 오면 윗 지역이다(마포 양화로 45) */
const UPPER_STEM_BEFORE = new RegExp(String.raw`(?<![가-힣])(?:${alt(regionTable.sigungu.map((name) => name.replace(/[구시군]$/, "")).filter((stem) => stem.length >= 2))})\s?$`, "u");
/** '로'로 끝나도 길이 아닌 흔한 말 — N-N · '12, 3층' 모양만으로 주소라고 볼 때 뺀다 */
const NOT_ROAD = new Set(["별도로", "정도로", "실제로", "대체로", "서로", "새로", "따로", "바로", "제대로", "그대로", "마음대로", "맘대로", "멋대로", "순서대로", "차례로", "진짜로", "정말로", "주로", "임의로", "무료로", "유료로", "별로", "홀로", "저절로", "최대로", "최소로", "추가로", "개별로", "단체로", "택배로", "퀵으로", "현금으로", "카드로"]);
/** '동 · 리 · 면'으로 끝나도 지역이 아닌 흔한 말 */
const NOT_AREA = new Set(["이동", "활동", "운동", "자동", "행동", "노동", "공동", "감동", "출동", "작동", "변동", "소동", "충동", "연동", "진동", "협동", "가동", "발동", "유동", "파동", "수동", "기동",
  "거리", "요리", "관리", "처리", "수리", "정리", "소리", "머리", "다리", "자리", "우리", "무리", "의리", "논리", "원리", "권리", "유리", "심리", "경리", "마리", "고리", "꼬리", "마무리", "오리", "보리", "미리", "빨리", "멀리", "생리",
  "라면", "냉면", "측면", "화면", "장면", "방면", "이면", "정면", "표면", "전면", "반면", "대면", "비대면", "국면", "단면", "지면", "수면", "쫄면", "짜장면", "평면", "외면"]);
/** 번지 · 건물 번호 뒤 — 단위 · 숫자가 오면 주소가 아니다(생크림으로 2호 · 반반으로 2마리). '2층'은 된다 */
function addressTailOk(text: string, end: number): boolean {
  const tail = text.slice(end, end + 12);
  if (/^\s?\d+\s?층/.test(tail)) return true;
  return !COUNTER_AFTER.test(tail) && !/^\s?\d/.test(tail) && !/^[.\-/~:]\d/.test(tail);
}
function claimUnits(c: Claims) {
  // 가동 · A동 + 호수(가동 201호 · A동 1203호)
  c.each(String.raw`(?<![가-힣A-Za-z0-9])[가나다라마바사아자차카타파하A-Za-z]\s?동\s?\d{2,4}\s?(?:호실|호)`, "gu", "address");
  c.each(String.raw`(?<!\d)\d{1,4}\s?동\s?-?\s?\d{1,4}\s?(?:호실|호)`, "gu", "address");
  c.each(String.raw`(?<!\d)\d{1,4}\s?동\s?\d{3,4}(?!\d)`, "gu", "address", (m) => addressTailOk(c.text, m.index + m[0].length));
  c.each(String.raw`(?<![\d-])\d{2,4}\s?-\s?\d{3,4}\s?(?:호실|호)`, "gu", "address");
  c.each(String.raw`(?:${BUILDINGS})\s?(?:\d{1,4}\s?동\s?)?(?:\d{1,4}\s?-\s?\d{3,4}(?!\d)|\d{2,4}\s?(?:호실|호))`, "giu", "address", (m) => {
    const at = /\d/.exec(m[0])?.index ?? 0;
    return { start: m.index + at, end: m.index + m[0].length };
  });
  c.each(String.raw`(?<!\d)\d{3,4}\s?호실`, "gu", "address");
}
function claimStreets(c: Claims) {
  // 번지: 동 · 리 · 읍 · 면(숫자 든 이름 — 역삼1동 · 을지로3가) + N-N · 번지 (+ 동 · 층 · 호).
  //   번호 하나면 윗 지역(시도 · 시군구) · 주소 앞말 · '2층' · 호수가 있어야(혹시 우동 2 · 냉면 3 은 주문), 리는 읍 · 면도 윗 지역, 읍 · 면은 시군구가 있어야
  c.each(String.raw`(?<![가-힣0-9])([가-힣]{1,8}(?:\d{1,2}(?:동|가)|동|리|읍|면))\s?(\d{1,5})(?:\s?-\s?(\d{1,4}))?(\s?번지)?(${UNIT_TAIL})(?!\d)`, "gu", "address", (m) => {
    const area = m[1];
    if (NOT_AREA.has(area)) return null;
    const end = m.index + m[0].length;
    const numberAt = m.index + area.length + m[0].slice(area.length).search(/\d/);
    const units = /[동층호]/.test(m[5] ?? "");
    if (m[4]) return { start: numberAt, end };
    if (!units && !addressTailOk(c.text, end)) return null;
    const before = c.text.slice(Math.max(0, m.index - 24), m.index);
    const upper = placeContext(c.text, m.index);
    const floor = /^\s?\d+\s?층/.test(c.text.slice(end, end + 8));
    // 두 자리 넘는 번지 뒤 '보내 · 배달 · 와 주세요'(역삼동 823 으로 보내주세요)
    const visit = /동$/.test(area) && m[2].length >= 2 && VISIT_AFTER.test(c.text.slice(end, end + 24));
    if (/리$/.test(area) && !upper && !RI_UPPER.test(before)) return null;
    if (/[읍면]$/.test(area) && !upper) return null;
    if (!m[3] && !/\d/.test(area) && !upper && !floor && !units && !visit) return null;
    return { start: numberAt, end };
  });
  // 도로명: 대로 · 로 · 길 + 건물 번호(N · N-N) · 번길 (+ 동 · 층 · 호). '…으로'(조사)는 길 이름이 아니다, 뒤에 '가 · 동'이 붙으면 동네 이름(을지로3가).
  //   번길 · 호수 · 숫자 든 이름이 없으면 주소라는 표시가 하나 있어야 — 윗 지역 · 주소 앞말, 번호 뒤 건물 이름(테헤란로 152 한빛빌딩),
  //   또는 두 자리 넘는 번호 뒤 '보내 · 배달 · 와 주세요'(강남대로 123 으로 보내주세요). 초코로 2 · 가로 1800 · 블루로 250 있나요 · 택배로 2 보내주세요 는 주문 · 크기
  c.each(String.raw`(?<![가-힣A-Za-z0-9])([가-힣][가-힣0-9]{0,11}(?:대로|로|길))(?<!으로)\s?(\d{1,4})(\s?-\s?\d{1,4})?(\s?번?길\s?\d{1,4}(?:\s?-\s?\d{1,4})?)?(${UNIT_TAIL})(?!\d)`, "gu", "address", (m) => {
    const end = m.index + m[0].length;
    const units = /[동층호]/.test(m[5] ?? "");
    if (!units && (!addressTailOk(c.text, end) || /^[가동]/.test(c.text.slice(end, end + 1)))) return null;
    const tail = c.text.slice(end, end + 24);
    const stem = m[1].replace(/(?:대로|로|길)$/, "");
    const building = BUILDING_AFTER.test(tail);
    const visit = stem.length >= 2 && (m[2].length >= 2 || Boolean(m[3])) && VISIT_AFTER.test(tail);
    // 주소 모양 — 두 글자 넘는 길 이름 + N-N(동교로 212-5) · '12, 3층'(월드컵로 12, 3층) · 바로 앞 시군구(마포 양화로 45)
    const roadLike = stem.length >= 2 && !NOT_ROAD.has(m[1]);
    const shape = roadLike && (Boolean(m[3]) || (m[2].length >= 2 && /^,\s?\d{1,3}\s?층/.test(tail)) || UPPER_STEM_BEFORE.test(c.text.slice(Math.max(0, m.index - 10), m.index)));
    if (!m[4] && !units && !/\d/.test(m[1]) && !placeContext(c.text, m.index) && !building && !visit && !shape) return null;
    return { start: m.index + m[1].length + m[0].slice(m[1].length).search(/\d/), end };
  });
  // 로마자 주소(152, Teheran-ro · Teheran-ro 152 · Yeoksam-dong 123-4)
  c.each(String.raw`(?<![\w-])\d{1,4}(?:-\d{1,4})?,?\s?[A-Z][A-Za-z]+-(?:ro|gil|daero)\b|\b[A-Z][A-Za-z]+-(?:ro|gil|daero|dong|ri)\s?\d{1,4}(?:-\d{1,4})?(?![\w-])`, "g", "address");
}

/* ---- 번호 덩어리 ---- */
type Cluster = { start: number; end: number; groups: NumberGroup[]; seps: string[] };
/** 숫자 무리 — 아라비아 숫자(사본) · 한글로 읽은 숫자(공일공 · 섞어 쓴 12삼사). 한글만인 무리는 세 글자 넘게, 낱말 첫머리에서 */
function readGroup(view: string, at: number): NumberGroup | null {
  let i = at, digits = "";
  if (isAsciiDigit(view[i])) {
    for (;;) {
      while (isAsciiDigit(view[i])) digits += view[i++];
      let j = i;
      while (isKoDigit(view[j])) j++;
      if (j === i) break;
      const run = view.slice(i, j);
      if (isAsciiDigit(view[j])) { digits += [...run].map((ch) => KO_DIGIT_VALUE[ch]).join(""); i = j; continue; }
      // 끝에 붙은 한글 숫자는 두 글자 넘고 뒤가 한글이 아닐 때만(4567이에요 · 4567이나 의 '이'는 조사)
      if (run.length >= 2 && !isHangul(view[j])) { digits += [...run].map((ch) => KO_DIGIT_VALUE[ch]).join(""); i = j; }
      break;
    }
    return { start: at, end: i, digits };
  }
  // 한글 숫자는 낱말 첫머리에서 — 번호 이름표에 붙여 쓴 것도(번호공일공 · 전화는공일공)
  if (isKoDigit(view[i]) && (!isHangul(view[i - 1]) || DIGIT_LABEL_BEFORE.test(view.slice(Math.max(0, i - 8), i)))) {
    while (isKoDigit(view[i]) || isAsciiDigit(view[i])) { digits += isAsciiDigit(view[i]) ? view[i] : KO_DIGIT_VALUE[view[i]]; i++; }
    const koCount = [...view.slice(at, i)].filter(isKoDigit).length;
    if (koCount >= 3 || /\d/.test(view.slice(at, i))) return { start: at, end: i, digits };
  }
  return null;
}
const DIGIT_LABEL_BEFORE = /(?:번호|연락처|전화|폰|비번|현관)(?:은|는|이|가|를|을)?$/;
const JOIN_WORD = new RegExp(String.raw`^[\p{P}\p{S}\p{Z}\t]{0,6}(?:${JOIN_WORDS})[\p{P}\p{S}\p{Z}\t]{0,6}`, "u");
/** 덩어리 사이 — 기호 · 빈칸 여섯 자까지, 이음말(다음에 · 그리고). 줄바꿈은 0 으로 시작한 번호가 아직 덜 끝났을 때만(010\n1234\n5678) */
function readSep(view: string, at: number, newline = false): number {
  let i = at;
  while (i < view.length && i - at < 6 && (SEP_CHAR.test(view[i]) || (newline && view[i] === "\n"))) i++;
  const word = JOIN_WORD.exec(view.slice(at, at + 20));
  if (word && at + word[0].length > i) i = at + word[0].length;
  return i;
}
/** 다 읽은 전화번호(010-1234-5678 · 02-123-4567 · 031-123-4567 · 070-1234-5678 · 1588-1234) — 그 뒤에 붙은 조각(/2호 · /3개 · , 010-…)은 다른 덩어리다 */
const COMPLETE_PHONE = /^(?:01[016789]\d{7,8}|02\d{7,8}|0[3-6][1-5]\d{7,8}|070\d{8}|050\d{8,9}|1[568]\d{6})$/;
function numberClusters(view: string): Cluster[] {
  const out: Cluster[] = [];
  for (let i = 0; i < view.length;) {
    const first = readGroup(view, i);
    if (!first) { i++; continue; }
    const cluster: Cluster = { start: first.start, end: first.end, groups: [first], seps: [] };
    for (;;) {
      const total = cluster.groups.reduce((sum, group) => sum + group.digits.length, 0);
      if (COMPLETE_PHONE.test(cluster.groups.map((group) => group.digits).join(""))) break;
      const sepEnd = readSep(view, cluster.end, /^0\d/.test(cluster.groups[0].digits) && total < 10);
      if (sepEnd === cluster.end) break;
      const next = readGroup(view, sepEnd);
      if (!next) break;
      const sep = view.slice(cluster.end, sepEnd);
      // 빈칸 뒤 짧은 수 + 단위(02-123-4567 2층 · 24 25 26 27일의 27일)는 덩어리가 아니다
      if (/\s/.test(sep) && next.digits.length <= 3 && COUNTER_GLUED.test(view.slice(next.end, next.end + 8))) break;
      // 짧은 수(날짜 12/24) 뒤 '/ ,'로 붙은 0 으로 시작하는 번호 머리(010 · 02)는 새 번호의 시작이다(12/24/010-1234-5678)
      if (/[/,]/.test(sep) && /^0\d{1,2}$/.test(next.digits) && total < 8 && !/^0/.test(cluster.groups[0].digits)) break;
      cluster.groups.push(next); cluster.seps.push(sep); cluster.end = next.end;
    }
    const plus = /\+\s?$/.exec(view.slice(Math.max(0, cluster.start - 2), cluster.start));
    if (plus) cluster.start -= plus[0].length;
    out.push(cluster);
    i = cluster.end;
  }
  return out;
}
const RRN_LABEL = /(?:주민|외국인\s?등록|등록\s?번호|뒷\s?자리|뒷\s?번호|뒤\s?7\s?자리|뒤\s?일곱)/;
const isRangeSep = (sep: string) => /^\s?[-~–∼〜]\s?$/.test(sep);
/** 대표번호 앞자리(15xx · 16xx · 18xx) — 둥근 범위처럼 보여도 번호일 수 있다 */
const SERVICE_PREFIX = /^1[568]\d\d$/;
function classify(cluster: Cluster, text: string, view: string): "number" | "local" | null {
  const lengths = cluster.groups.map((group) => group.digits.length);
  const total = lengths.reduce((sum, n) => sum + n, 0);
  const tail = text.slice(cluster.end, cluster.end + 16);
  const counterAfter = COUNTER_AFTER.test(tail);
  const noLeadingZero = cluster.groups.every((group) => !/^0\d/.test(group.digits));
  // '번 · 호'가 붙은 일곱 자리 넘는 수는 수량이 아니라 번호(1588-9999번 · 110123456789번 계좌)
  const idCounter = total >= 7 && /^\s?(?:번(?![지째])|호실|호)/.test(tail);
  // 값: 범위 + 단위 · 둥근 범위(500-1000 · 1500-2000) · 단위가 붙은 수 하나 · 날 나열(12월 24 25 26 · 24 25 26 27일)
  if (cluster.groups.length === 2 && isRangeSep(cluster.seps[0]) && noLeadingZero && lengths.every((n) => n <= 7) && !idCounter) {
    if (counterAfter) return null;
    const [a, b] = cluster.groups.map((group) => group.digits);
    if (a.endsWith("0") && b.endsWith("0") && Number(a) < Number(b) && (!SERVICE_PREFIX.test(a) || a.endsWith("00"))) return null;
  }
  if (cluster.groups.length === 1 && noLeadingZero && counterAfter && total <= 12 && !idCounter) return null;
  if (cluster.groups.every((group) => group.digits.length <= 2 && Number(group.digits) <= 31)
    && (/^(?:[\s,.·/]+\d{1,2})*\s?일/.test(tail) || /월\s?$/.test(text.slice(Math.max(0, cluster.start - 3), cluster.start)))) return null;
  if (total >= 8) return "number";
  if (total === 7) {
    if (cluster.groups.length === 2 && lengths[0] === 3 && lengths[1] === 4) return "local";
    if (cluster.groups.length === 1) {
      const before = text.slice(Math.max(0, cluster.start - 16), cluster.start);
      const beforeView = view.slice(Math.max(0, cluster.start - 4), cluster.start);
      if (/^[1-8]/.test(cluster.groups[0].digits) && (RRN_LABEL.test(before) || /\d{6}\s?[-–]?\s?$/.test(before) || /\s?[-–]?\s?$/.test(beforeView))) return "number";
      return "local";
    }
  }
  return null;
}
const EN_DIGITS: Record<string, string> = { zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const KO_DIGIT_WORD = String.raw`[공영빵일이삼사오육륙칠팔구](?![가-힣])`;
const EN_DIGIT_WORD = String.raw`(?:${Object.keys(EN_DIGITS).join("|")})(?![A-Za-z])`;
const DIGIT_WORD_SEP = String.raw`[\s\-.·,]{1,3}`;
function claimNumbers(c: Claims) {
  // 한 자씩 띄어 읽은 번호(공 일 공 일 이 삼 사 … · 영 일 영 - 구 구 구 구 · zero one zero …) — 일곱 자 넘게 이어지면 번호
  const spelled = (read: (word: string) => string) => (m: RegExpExecArray): Pick => {
    const digits = m[0].split(/[\s\-.·,]+/).filter(Boolean).map(read).join("");
    const end = m.index + m[0].length;
    return { start: m.index, end, extra: { groups: [{ start: m.index, end, digits }], seps: [] } };
  };
  c.each(String.raw`(?<![가-힣])${KO_DIGIT_WORD}(?:${DIGIT_WORD_SEP}${KO_DIGIT_WORD}){6,}`, "gu", "number", spelled((word) => KO_DIGIT_VALUE[word] ?? ""));
  c.each(String.raw`(?<![A-Za-z])${EN_DIGIT_WORD}(?:${DIGIT_WORD_SEP}${EN_DIGIT_WORD}){6,}`, "giu", "number", spelled((word) => EN_DIGITS[word.toLowerCase()] ?? ""));
  // 주민 · 외국인 등록번호 앞자리(900101-1****** · 900101-1 · 주민번호 앞자리 900101) — 뒷자리를 가렸거나 이름표가 앞에 있을 때
  c.each(String.raw`(?<![\d*])\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:\s?[-–]\s?[1-8][\d*●○•xX]{0,6})?(?![\d*●○•])`, "g", "number", (m) => {
    if (!RRN_LABEL.test(c.text.slice(Math.max(0, m.index - 16), m.index)) && !/[-–]\s?[1-8][*●○•xX]/.test(m[0])) return null;
    const end = m.index + m[0].length;
    return { start: m.index, end, extra: { groups: [{ start: m.index, end, digits: m[0].replace(/\D/g, "") }], seps: [] } };
  });
  const view = c.view;
  for (const cluster of numberClusters(view)) {
    const kind = classify(cluster, c.text, view);
    // 다 읽은 번호 뒤에 떨어진 조각이 통째로 값이면(02-123-4567 (08:00~20:00) 의 시각) 번호가 아니다 — 따로 떼어 값 규칙으로 다시 본다
    if (kind && !(cluster.groups.length > 1 && valueOnly(c.text, cluster.start, cluster.end))) c.claim(cluster.start, cluster.end, kind, { groups: cluster.groups, seps: cluster.seps });
  }
}

/* ---- 이름 ---- */
const NAME_SUFFIX_WORDS = ["학부모", "어머니", "어머님", "아버지", "아버님", "선생님", "원장님", "사장님", "대표님", "고객님", "고객", "엄마", "아빠", "님", "씨", "대표", "원장", "실장", "팀장", "과장", "부장"];
const COMPOUND_SURNAMES = new Set(["남궁", "선우", "황보", "제갈", "사공", "서문", "독고", "동방"]);
const NAME_AFTER = String.raw`(?=\s?(?:입니다용|입니당|입니다|이에용|이에여|이에요|예용|예여|예요|이고요|이구요|이구여|이고|이라고|라고|이라는|라는|이랑|이야|임다|임(?![가-힣])|씨|님|고객|학생|학부모|어머니|엄마|아빠))`;
const NAME_INTRO = String.raw`(?<=(?:저는|제\s?이름은|이름은|성함은|이름\s?:|성함\s?:)\s?)`;
/** 영문 이름 앞말 — 이름은 큰 글자로 시작하는 그 모양 그대로(May 5 · in 30 min 의 May · min 은 이름이 아니다) */
const NAME_INTRO_EN = String.raw`(?<=(?:[Ii]'m|[Ii] am|[Mm]y name is|[Tt]his is|[Nn]ame\s?:|저는|이름은|성함은|이름\s?:)\s?)`;
const NAME_AFTER_EN = String.raw`(?=\s?(?:입니다|이에요|예요|이고|씨|님|here\b|speaking\b))`;
const NAME_LABEL = String.raw`${GLUED}(?:성함|이름|입금자명|입금자|예금주|예약자명|예약자|명의자|명의|받는\s?분|받는\s?사람|받으시는\s?분|수령인|수령자|보내는\s?분|보내는\s?사람|주문자명|주문자|아이\s?이름|학생\s?이름|자녀\s?이름|신청자명|신청자|담당자명|담당자)`;
/** 이름표와 이름 사이의 관계 말(받는 분은 저희 어머니 김영희예요) — 관계 말 뒤에는 빈칸이 있다(제영희의 '제'는 성) */
const NAME_RELATION = String.raw`(?:(?:저희|제|우리|저|내|어머니|어머님|아버지|아버님|엄마|아빠|남편|아내|와이프|딸|아들|동생|언니|오빠|누나|형|친구|회사)[ \t]){0,2}`;
/** 이름표 뒤에 와도 이름이 아닌 말(앞 글자로 본다) */
const NOT_NAME = ["없", "미정", "모름", "모르", "동일", "같", "본인", "상동", "성함", "이름", "확인", "변경", "입금", "예약", "따로", "직접", "어떻", "뭐", "무엇", "누구", "제가", "저희", "정보", "적어", "알려", "그대로", "대신", "다르", "다른", "바뀌", "틀렸", "잘못", "맞", "나중", "추후", "아직", "안 ", "못", "꼭", "써", "가게", "매장", "회사"];
/**
 * 이름표 뒤에 흔히 오는 낱말 — 성과 같은 글자로 시작해도(변경 · 추가 · 한글 · 연결 · 주소 · 정보 · 인원) 그 낱말 뒤가 비었거나
 * 조사 · 어미 · '하다' 꼴만 붙으면 이름이 아니다(정보람 · 연결희처럼 다른 글자가 이어지면 이름일 수 있다).
 */
const NOT_NAME_WORDS = [
  "변경", "변동", "추가", "추후", "이름", "이니셜", "이전", "이체", "이메일", "이용", "이용자", "성함", "성명", "성별", "명단", "명의", "명수", "정보", "정책", "정정", "정확",
  "인원", "인적", "인증", "연락처", "연락", "연결", "전화번호", "전화", "전부", "전체", "전달", "한글", "한문", "한자", "기준", "기재", "기입", "기록", "기본", "우선", "오기", "오타", "오류",
  "주소지", "주소", "주문", "주문자", "주민", "부모님", "부부", "문구", "문자", "문의", "표기", "표시", "위치", "공개", "공란", "공유", "노출", "노쇼", "지정", "지인", "지역", "배정", "배우자", "배송",
  "사업자", "사진", "사이즈", "장소", "도착", "동일", "동명", "동반", "구성", "구분", "안내", "유무", "여부", "예약", "예약자", "예정", "예금주", "금액", "계좌", "고객", "강아지", "손님", "송금",
  "확인", "수정", "취소", "선택", "입력", "상관", "본인", "대리", "대신", "대표", "대표자", "미정", "신청", "신청자", "등록", "조회", "조정", "생략", "포함", "제외", "필수", "각인", "실명", "가명",
  "별명", "개명", "누락", "중복", "일치", "불일치", "비공개", "저장", "삭제", "제공", "동의", "남편", "아내", "와이프", "엄마", "아빠", "가족", "친구", "회사", "단체", "학교", "학원", "상호",
  "업체", "매장", "지점", "영문", "영어", "영수증", "담당자", "수령인", "수령자", "보호자", "학부모", "원장", "실장", "팀장", "사장", "선생님", "고객님", "당사자", "저", "제", "나",
];
const NOT_NAME_WORD = new RegExp(String.raw`^(?:${alt(NOT_NAME_WORDS)})(?:(?:${JOSA_ALT}){0,3}$|[하해할한했함돼되된될됨시])`, "u");
/** 이름 뒤 '이다' 꼴 · 높임말 — 두 글자 이름 · 셋째 글자가 약한 이름은 이것이 붙어 있거나(지우예요) 띄어 와야(김 영희 입니다) 이름이다 */
const NAME_COPULA_WORDS = ["이에요", "예요", "에요", "입니다", "이고요", "이고", "이구요", "이구", "인데요", "인데", "이며", "이라고", "라고", "이라서", "라서", "이라", "라", "이었어요", "였어요", "이었습니다", "였습니다", "이거든요", "거든요", "이요", "요", "이야", "야", "임", "이죠", "죠", "이네요", "네요", "이니까", "님", "씨", "께서"];
const NAME_COPULA = new RegExp(String.raw`^(?:${alt(NAME_COPULA_WORDS)})`, "u");
/** 이름 낱말 뒤 — 글 끝 · 문장 끝 · 쉼표 · 괄호 · 띄어 쓴 '입니다 · 씨 · 님'도 이름의 근거 */
const NAME_AFTER_WORD = new RegExp(String.raw`^[ \t]*(?:$|[.!?,~\n)\]/·;]|(?:${alt(["입니다", "이에요", "예요", "에요", "이요", "요", "임", "이고요", "이고", "이구요", "인데요", "인데", "씨", "님", "고객", "학생", "학부모"])})(?![가-힣]))`, "u");
/** 조사 · 어미만 이어진 말(이에요 · 으로요 · 님께서) */
const JOSA_RUN = new RegExp(String.raw`^(?:${JOSA_ALT}){0,3}$`, "u");
const JOSA_ONE = new Set<string>(JOSA_ENDINGS);
/** 받침 — 이름 끝 글자에 맞는 말끝(지우예요 · 서준이에요)으로 두 글자 이름인지 세 글자 이름인지 가른다 */
const hasBatchim = (syllable: string) => isHangul(syllable) && (syllable.charCodeAt(0) - 0xac00) % 28 !== 0;
const NEEDS_BATCHIM = new Set(["이에요", "이고요", "이고", "이구요", "이구", "인데요", "인데", "이며", "이라고", "이라서", "이라", "이었어요", "이었습니다", "이거든요", "이요", "이야", "이죠", "이네요", "이니까", "이면", "이나", "으로", "은", "이", "을", "과", "이랑", "임"]);
const NO_BATCHIM = new Set(["예요", "라고", "라서", "라", "였어요", "였습니다", "야", "로", "는", "가", "를", "와", "랑"]);
const josaFits = (last: string, josa: string) => (NEEDS_BATCHIM.has(josa) ? hasBatchim(last) : NO_BATCHIM.has(josa) ? !hasBatchim(last) : true);
/** 셋째 글자가 조사 · 동사 끝 같은 세 글자(장소는 · 조정해 · 확인요) — 근거가 있어야 이름 */
const WEAK_THIRD = new Set([..."는를을로와과의에해했할함된될돼됨되줘봐게면니까죠네데요고며"]);
/** 성(한 글자) — '김 영희'처럼 띄운 이름 · '김영희 이름으로'의 이름을 알아본다 */
const SURNAMES = new Set([..."김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예봉경사부"]);
/** '○○ 이름으로 · ○○ 명의로'에 와도 사람 이름이 아닌 말 */
const NOT_OWNER = new Set(["사업자", "대표자", "본인", "법인", "회사", "부모님", "어머니", "아버지", "어머님", "아버님", "남편", "와이프", "가족", "단체", "학교", "학원", "교회", "명의자", "예금주", "입금자", "신청자", "주문자", "예약자", "담당자", "관리자", "운영자", "소유자", "계약자", "세대주", "임차인", "임대인"]);
/** 직함 · 회사 이름 칸(김대리 · 스타벅스 강남점 · 주식회사 오늘 · ABC학원) — 이름 칸에 같이 적혀도 이름이 아니다 */
const NAME_TITLES = ["대리", "사원", "주임", "차장", "이사", "상무", "전무", "사장", "매니저", "선생", "교수"];
const ORG_RUN = /(?:지점|본점|센터|학원|병원|의원|약국|마트|카페|회사|전자|산업|건설|상사|물산|은행|학교|유치원|어린이집|교회|협회|재단|법인|주식회사|컴퍼니|코리아|그룹|스튜디오|공방|식당|베이커리)$/;
const BRANCH_RUN = /[가-힣]{1,6}(?:점|지점|본점)$/;
function nameParts(field: string | undefined): { full: string[]; given: string[] } {
  const cleaned = normalizeText(field ?? "").replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）/g, " ").replace(/㈜|\(주\)/g, " 주식회사 ");
  let runs = cleaned.split(/[^\p{L}]+/u).filter(Boolean)
    .map((run) => { const suffix = [...NAME_SUFFIX_WORDS, ...NAME_TITLES].find((word) => run.length > word.length && run.endsWith(word)); return suffix ? run.slice(0, -suffix.length) : run; })
    .filter((run) => !NAME_SUFFIX_WORDS.includes(run) && !NAME_TITLES.includes(run));
  // 회사 이름 칸 — 회사 · 가게 낱말(삼성전자 · ABC학원), 지점과 그 앞 상호(스타벅스 강남점), 주식회사와 그 뒤 상호(주식회사 오늘)
  const drop = new Set<number>();
  runs.forEach((run, i) => {
    if (run === "주식회사") { drop.add(i); if (i + 1 < runs.length) drop.add(i + 1); }
    else if (ORG_RUN.test(run)) drop.add(i);
    else if (BRANCH_RUN.test(run) && i > 0) { drop.add(i); drop.add(i - 1); }
  });
  runs = runs.filter((_run, i) => !drop.has(i));
  const full = new Set<string>();
  const collapsed = runs.join("");
  if (collapsed.length >= 2) full.add(collapsed);
  for (const run of runs) if (run.length >= 2) full.add(run);
  const latinWhole = runs.filter((run) => /^[A-Za-z]+$/.test(run)).join(" ");
  if (latinWhole.includes(" ")) full.add(latinWhole);
  const given = new Set<string>();
  for (const run of full) {
    if (/^[가-힣]{3}$/.test(run)) given.add(run.slice(1));
    if (/^[가-힣]{4}$/.test(run)) given.add(COMPOUND_SURNAMES.has(run.slice(0, 2)) ? run.slice(2) : run.slice(1));
  }
  return { full: [...full], given: [...given].filter((name) => !full.has(name)) };
}
function claimNames(c: Claims, field: string | undefined) {
  const { full, given } = nameParts(field);
  for (const name of full.sort((a, b) => b.length - a.length)) {
    if (/^[가-힣]+$/.test(name)) {
      // 세 글자 넘는 이름은 어디서든(붙여 쓰거나 한 자씩 띄워도 — 안녕하세요박민수입니다 · 박 민 수) · 두 글자 이름은 '입니다 · 씨' 같은 뒷말이나 '저는' 같은 앞말이 있을 때만
      if (name.length >= 3) c.each([...name].join(String.raw`\s?`), "gu", "name");
      else { c.each(`(?<![가-힣])${name}${NAME_AFTER}`, "gu", "name"); c.each(`${NAME_INTRO}${name}`, "giu", "name"); }
    } else if (/\s/.test(name)) c.each(String.raw`(?<![A-Za-z])${name.split(/\s+/).map(escapeRegExp).join(String.raw`[\s\-.]+`)}(?![A-Za-z])`, "giu", "name");
    else if (/^[A-Za-z]{3,}$/.test(name)) {
      // 영문 이름 한 조각은 앞말 · 뒷말이 있을 때 그 모양 그대로만(Will you · Rose cake · May 5 는 이름이 아니다)
      c.each(String.raw`(?<![A-Za-z])${escapeRegExp(name)}(?![A-Za-z])${NAME_AFTER_EN}`, "gu", "name");
      c.each(String.raw`${NAME_INTRO_EN}${escapeRegExp(name)}(?![A-Za-z])`, "gu", "name");
    }
  }
  for (const name of given) {
    c.each(`(?<![가-힣])${name}${NAME_AFTER}`, "gu", "name");
    c.each(`${NAME_INTRO}${name}`, "giu", "name");
  }
  // '○○ 이름으로 · ○○ 명의로' — 성으로 시작하는 세 글자(복성은 네 글자) 이름
  c.each(String.raw`(?<![가-힣])([가-힣]{3,4})\s?(?:이름|명의)\s?(?:으로|로)`, "gud", "name", (m) => {
    const name = m[1], at = m.indices?.[1];
    if (!at || NOT_OWNER.has(name)) return null;
    const ok = (name.length === 3 && SURNAMES.has(name[0])) || (name.length === 4 && COMPOUND_SURNAMES.has(name.slice(0, 2)));
    return ok ? { start: at[0], end: at[1] } : null;
  });
  claimLabeledNames(c);
  claimLooseNames(c);
}

/**
 * 낱말 하나에서 이름의 길이 고르기(0 = 이름 아님) — 성 + 이름(세 글자 · 복성은 네 글자) 뒤에 조사 · 어미만 남을 때 이름이다.
 *   셋째 글자부터가 둘째 글자 받침에 맞는 말끝 하나면(지우예요 · 서준이에요) 두 글자 이름. 두 글자 이름 · 셋째 글자가 조사 · 동사 끝 같은 이름(장소는 · 조정해)은
 *   근거(이다 꼴 · 높임말 · ':' · 글 끝)가 있어야 한다. 이름표 뒤 흔한 낱말(변경은 · 추가로 · 한글로 · 연결해)은 이름이 아니다.
 */
function pickName(word: string, evidence: (rest: string) => boolean, allowTwo: boolean): number {
  if (word.length < 2 || JOSA_RUN.test(word) || NOT_NAME_WORD.test(word) || NOT_NAME.some((item) => word.startsWith(item.trim()))) return 0;
  const valid = (n: number) => n <= word.length && JOSA_RUN.test(word.slice(n));
  const two = () => (allowTwo && valid(2) && evidence(word.slice(2)) ? 2 : 0);
  if (COMPOUND_SURNAMES.has(word.slice(0, 2))) return valid(4) ? 4 : valid(3) ? 3 : 0;
  if (!SURNAMES.has(word[0]) || !valid(3)) return two();
  const rest = word.slice(3);
  if (rest && JOSA_ONE.has(word.slice(2)) && josaFits(word[1], word.slice(2))) return two();
  if (WEAK_THIRD.has(word[2]) && !evidence(rest)) return two();
  return 3;
}

/** 이름표(입금자명 · 받는 분 · 예약자 · 아이 이름 · 명의 · 성함) 뒤의 이름 — 이름표 사슬(예약자 이름은)은 마지막 이름표가 읽고, 관계 말(저희 어머니)은 건너뛴다 */
function claimLabeledNames(c: Claims) {
  const view = c.view;
  const labels = [...view.matchAll(new RegExp(NAME_LABEL, "gu"))].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  const relation = new RegExp(`^${NAME_RELATION}`, "u");
  for (const label of labels) {
    // 이름표 뒤 조사는 띄어 쓸 때만('이 · 은'은 성일 수 있다 — 예약자 이영희 · 주문자 은지원)
    const sep = /^[ \t]?(?:(?:은|이)(?=[ \t]|[:：=]|$)|는|가|의)?[ \t]?([:：=])?[ \t]?/u.exec(view.slice(label.end));
    let at = label.end + (sep?.[0].length ?? 0);
    if (labels.some((next) => next.start >= at && next.start <= at + 3)) continue;
    at += relation.exec(view.slice(at))?.[0].length ?? 0;
    const colon = Boolean(sep?.[1]);
    const rest = view.slice(at);
    const latin = /^[A-Z][a-z]+(?:[ \t][A-Z][a-z]+)?(?![A-Za-z])/.exec(rest);
    if (latin) { c.claim(at, at + latin[0].length, "name"); continue; }
    // 한 자씩 띄운 이름(홍 길 동)
    const spelled = /^([가-힣])((?:[ \t][가-힣](?![가-힣])){2,3})/u.exec(rest);
    if (spelled && SURNAMES.has(spelled[1])) { c.claim(at, at + spelled[0].length, "name"); continue; }
    const evidenceAt = (wordEnd: number) => (tail: string) => colon || NAME_COPULA.test(tail) || NAME_AFTER_WORD.test(view.slice(wordEnd));
    // 띄운 성(김 영희 · 김 영희로)
    const spaced = /^([가-힣])[ \t]([가-힣]{2,8})/u.exec(rest);
    if (spaced && SURNAMES.has(spaced[1])) {
      const n = pickName(spaced[1] + spaced[2], evidenceAt(at + spaced[0].length), false);
      if (n >= 3) { c.claim(at, at + n + 1, "name"); continue; }
    }
    const word = /^[가-힣]{2,12}/u.exec(rest)?.[0];
    if (!word) continue;
    const n = pickName(word, evidenceAt(at + word.length), true);
    if (n) c.claim(at, at + n, "name");
  }
}

/** 이름 뒤 높임말 · 가족 말 — 이름표 없이도 사람 이름이다(김영희 씨 앞으로 · 박지호 어머니예요) */
const NAME_HONOR = ["씨", "님"];
const NAME_KIN = ["어머니", "어머님", "아버지", "아버님", "엄마", "아빠", "학부모", "보호자", "할머니", "할아버지"];
/** 사람 이름이 아닌 세 글자 — 직함 · 역할 · 모임(부원장님 · 경비원님 · 유치원 엄마) */
const ROLE_WORDS = new Set([
  "부원장", "부사장", "부대표", "부회장", "부팀장", "부실장", "부동산", "이사장", "정비사", "조리사", "주방장", "편집장", "공장장", "구청장", "도지사", "경비원", "배달원", "배송원", "배송자",
  "방문자", "방문객", "구독자", "구매자", "이용자", "사용자", "사회자", "신청자", "신입생", "예약자", "주문자", "문의자", "임대인", "임차인", "도우미", "마스터", "안내원", "진행자", "연구원",
  "연구자", "연출가", "연기자", "기술자", "기획자", "공무원", "공급자", "소유자", "소비자", "지배인", "지점장", "지휘자", "지도자", "지원자", "원어민", "전문가", "전임자", "전도사", "설계자",
  "반려인", "봉사자", "심사자", "고용주", "고객사", "유치원", "어린이", "한부모", "주말반", "오전반", "오후반", "저녁반", "방과후", "재학생", "졸업생", "수강생", "학부모", "보호자",
]);
const ROLE_END = /[장사객생가관단팀실부청처소회]$/;
const personName = (word: string) =>
  ((word.length === 3 && SURNAMES.has(word[0])) || (word.length === 4 && COMPOUND_SURNAMES.has(word.slice(0, 2))))
  && !ROLE_WORDS.has(word) && !NOT_OWNER.has(word) && !ROLE_END.test(word) && !/^(?:우리|저희)/.test(word) && !NOT_NAME_WORD.test(word);
function claimLooseNames(c: Claims) {
  c.each(String.raw`(?<![가-힣])([가-힣]{3,4})[ \t]?(${alt([...NAME_HONOR, ...NAME_KIN])})(?=$|[^가-힣]|(?:${JOSA_ALT})+(?![가-힣]))`, "gud", "name", (m) => {
    const at = m.indices?.[1];
    if (!at || !personName(m[1])) return null;
    // 가족 말 뒤에는 '이다' 꼴이나 글 끝이 와야 한다(유치원 엄마들 · 우리집 엄마 손맛은 이름이 아니다)
    if (NAME_KIN.includes(m[2])) {
      const after = c.view.slice(m.index + m[0].length);
      if (!NAME_COPULA.test(after) && !NAME_AFTER_WORD.test(after)) return null;
    }
    return { start: at[0], end: at[1] };
  });
  // 번호 바로 뒤 이름(국민 123456-01-234567 김민수 · 010-1234-5678 홍길동) — 세 글자(복성은 네 글자) 이름만
  for (const span of c.spans.filter((item) => item.kind === "number" || item.kind === "local")) {
    const m = /^[ \t,/]?[ \t]?(?:(?:예금주|명의|이름|성함)[ \t]?(?:은|는|:|：)?[ \t]?)?([가-힣]{3,10})/u.exec(c.view.slice(span.end, span.end + 32));
    if (!m) continue;
    const word = m[1], start = span.end + m[0].length - word.length, wordEnd = start + word.length;
    const n = pickName(word, (tail) => NAME_COPULA.test(tail) || NAME_AFTER_WORD.test(c.view.slice(wordEnd)), false);
    if (n >= 3 && personName(word.slice(0, n))) c.claim(start, start + n, "name");
  }
}

/* ---------------- 4층 쓰임 ---------------- */
function claimAll(text: string, options: { name?: string; strict: boolean }): Claims {
  const c = new Claims(text, shadowText(text, options.strict), options.strict);
  claimLinks(c);
  claimPlates(c);
  // 번지 · 도로명은 값보다 먼저 — '을지로3가 12-3'의 12-3 은 날짜가 아니다(뒤에 단위 · 숫자가 오면 주소가 아니라서 값을 빼앗지 않는다)
  claimStreets(c);
  // 비밀번호 · 현관 번호는 값보다 먼저(1234번 누르세요 · 유효기간 12/27) — 가리기만(초안 검사는 번호를 하나라도 더 본다)
  if (!c.strict) claimSecrets(c);
  // 값은 옆 값이 차지되면 풀리는 것이 있다(12/24, 12/25) — 새로 차지한 것이 없을 때까지
  for (let pass = 0; pass < 4 && claimValues(c) > 0; pass++);
  claimIds(c);
  claimUnits(c);
  claimNumbers(c);
  claimNames(c, options.name);
  return c;
}

const TAG: Record<Exclude<Kind, "keep">, string> = { mail: "[메일]", link: "[링크]", id: "[아이디]", search: "[아이디]", number: "[번호]", local: "[번호]", address: "[주소]", plate: "[차량번호]", secret: "[가림]", name: "[이름]" };
export type MaskResult = { text: string; hits: number };
/** AI 에 보내기 전 문의 글 가리기 — 이름 · 연락처 칸은 아예 보내지 않고(lib/cs-reply/server.ts), 글 속에 손님이 적은 것을 가린다 */
export function maskInquiry(message: string, name?: string, limit = 2000): MaskResult {
  const text = normalizeText(message);
  const spans = claimAll(text, { name, strict: false }).spans.filter((span) => span.kind !== "keep").sort((a, b) => a.start - b.start);
  let out = "", at = 0;
  for (const span of spans) { out += text.slice(at, span.start) + TAG[span.kind as Exclude<Kind, "keep">]; at = span.end; }
  out += text.slice(at);
  return { text: out.slice(0, limit).trim(), hits: spans.length };
}

/* ---- 초안 검사가 쓰는 연락처 열쇠 ---- */
type ContactKind = "mail" | "link" | "id" | "search" | "number" | "local";
type ContactToken = { kind: ContactKind; hit: string; key: string; alt: string[]; digits?: string; groups?: NumberGroup[]; seps?: string[]; source?: string; role?: "phone" | "account"; host?: string; path?: string; platform?: string; term?: string };
const ACCOUNT_LABEL = /(?:은행|계좌|뱅크|예금주|입금|송금|이체|bank|account)\s?(?:번호|주소)?\s?(?:은|는|:|：)?\s?$/i;
/** 은행 이름만으로 계좌라고 보는 말(번호 바로 앞) — 도시 이름이기도 한 은행(부산 · 제주 · 대구 · 광주 · 경남 · 전북)은 '은행 · 계좌'가 같이 있어야(부산 051-… 은 가게 전화) */
const BANK_NAME = /(?:국민|신한|우리|하나|농협|기업|산업|카카오뱅크|카뱅|토스뱅크|케이뱅크|새마을금고|새마을|우체국|SC제일|씨티|수협|신협|IBK|NH|KB)[:：]?$/i;
/** 검색어 비교 모양 — 빈칸 · 따옴표 · 점을 뺀 작은 글자 */
const compactTerm = (value: string) => normalizeText(value).replace(/[\s'"“”‘’「」『』.·\-_]+/g, "").toLowerCase();
/** 길의 큰 · 작은 글자를 가리지 않는 곳(인스타그램 · X · 페이스북 · 틱톡 · 유튜브 아이디) — 다른 곳(카카오 채널 _xAbCd · 보통 주소)의 길은 글자 모양까지 같아야 같은 곳 */
const CASE_FREE_PATHS = new Set(["instagram", "x", "facebook", "tiktok", "youtube"]);
/** 나라 번호(+82 · 82- · 0082)를 0 으로 */
function domesticDigits(digits: string, hit: string): string {
  if (digits.startsWith("0082")) return `0${digits.slice(4).replace(/^0/, "")}`;
  if (digits.startsWith("82") && (/^\+/.test(hit.trim()) || (/^\(?82\)?[\s.\-)]/.test(hit.trim()) && digits.length >= 10))) return `0${digits.slice(2).replace(/^0/, "")}`;
  return digits;
}
function linkParts(hit: string): { host: string; path: string; social?: string } {
  const value = plainDots(hit)
    .replace(/\s+/g, "")
    .replace(/^(?:h(?:tt|xx)ps?|ftp):\/\//i, "")
    .replace(/^www\./i, "");
  const cut = value.search(/[/?#]/);
  const host = (cut < 0 ? value : value.slice(0, cut)).toLowerCase()
    .replace(new RegExp(`(?:닷|쩜)?(${KO_TLD_WORD})$`, "u"), (_hit, ko: string) => `.${KO_TLD[ko]}`)
    .replace(/닷|쩜/gu, ".").replace(/\.+/g, ".").replace(/^\.|\.$/g, "");
  // 길 거슬러 오르기를 푼다(%2e · %2f · ./ · ../ · 겹친 /) — …/_xAbCd/../_evil 은 /_evil
  let path = trimUrl(cut < 0 ? "" : value.slice(cut)).replace(/%2e/gi, ".").replace(/%2f/gi, "/");
  const query = path.search(/[?#]/);
  const segments: string[] = [];
  for (const segment of (query < 0 ? path : path.slice(0, query)).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") { segments.pop(); continue; }
    segments.push(segment);
  }
  path = (segments.length ? `/${segments.join("/")}` : "") + (query < 0 ? "" : path.slice(query));
  const social = SOCIAL_HOSTS.find(([pattern]) => pattern.test(host))?.[1];
  if (social && CASE_FREE_PATHS.has(social)) path = path.toLowerCase();
  return { host, path: path.replace(/\/+$/, ""), social };
}
function mailKey(hit: string): string {
  return hit.toLowerCase()
    .replace(/\s+at\s+/g, "@")
    .replace(/\s?(?:\(@\)|\[@\]|\(at\)|\[at\]|\(골뱅이\)|골뱅이|앳)\s?/gu, "@")
    .replace(new RegExp(DOT_MARK, "giu"), ".")
    .replace(/,(?=(?:com|net|kr|co|org)\b)/g, ".")
    .replace(/\s+/g, "")
    .replace(new RegExp(alt(Object.keys(KO_MAIL_HOST)), "gu"), (word) => KO_MAIL_HOST[word] ?? word)
    .replace(new RegExp(`\\.?(${KO_TLD_WORD})$`, "u"), (_hit, ko: string) => `.${KO_TLD[ko]}`)
    .replace(/[.,;:!?'")\]]+$/, "");
}
function tokensOf(text: string): ContactToken[] {
  const clean = normalizeText(text);
  const c = claimAll(clean, { strict: true });
  const out: ContactToken[] = [];
  for (const span of [...c.spans].sort((a, b) => a.start - b.start)) {
    const hit = clean.slice(span.start, span.end);
    const shadow = c.shadow.slice(span.start, span.end);
    if (span.kind === "mail") out.push({ kind: "mail", hit, key: `m:${mailKey(shadow)}`, alt: [] });
    else if (span.kind === "link") {
      const { host, path, social } = linkParts(shadow);
      const handle = social ? /^\/@?([^/?#]+)/.exec(path)?.[1] : undefined;
      // 아이디 열쇠는 작은 글자(아이디는 대소문자를 가리지 않는 곳만 같은 열쇠가 된다 — 카카오 채널 _xAbCd 는 글자 모양 그대로)
      const handleKey = handle && social && CASE_FREE_PATHS.has(social) ? handle.toLowerCase() : handle;
      out.push({ kind: "link", hit, key: `l:${host}${path}`, alt: [...(handleKey ? [`i:${social}:${handleKey}`, `i:?:${handleKey}`] : []), ...(path ? [] : [`i:?:${host}`])], host, path, platform: social });
    } else if (span.kind === "id") {
      const value = shadow.replace(/^@\s?/, "").toLowerCase();
      out.push({ kind: "id", hit, key: `i:${span.platform ?? "?"}:${value}`, alt: [`i:?:${value}`], platform: span.platform ?? "?" });
    } else if (span.kind === "search") {
      const term = compactTerm(hit);
      out.push({ kind: "search", hit, key: `s:${span.platform ?? "search"}:${term}`, alt: [], platform: span.platform ?? "search", term });
    } else if (span.kind === "number" || span.kind === "local") {
      const before = clean.slice(Math.max(0, span.start - 14), span.start);
      // 번호 바로 뒤의 '계좌로 · 입금' 도 계좌 쓰임(우리 02-123-4567 계좌로)
      const role = ACCOUNT_LABEL.test(before) || BANK_NAME.test(before.replace(/\s+/g, "")) || /^\s?(?:번\s?)?(?:으로|로)?\s?(?:계좌|입금|송금|이체)/.test(clean.slice(span.end, span.end + 10)) ? "account" : "phone";
      const digits = domesticDigits((span.groups ?? []).map((group) => group.digits).join(""), hit);
      out.push({ kind: span.kind, hit, key: `${span.kind === "local" ? "t" : "n"}:${role}:${digits}`, alt: [], digits, groups: span.groups, seps: span.seps, source: clean, role });
    }
  }
  return out;
}

/** 글 속 연락처 모양(메일 · 인터넷 주소 · 번호 · 메신저 아이디) — 초안의 '확인할 것' 줄이 연락처를 담았는지 본다 */
export function contactTokens(text: string): string[] {
  return tokensOf(text).map((token) => token.hit);
}
/** 비교 열쇠(종류:값) */
export function contactKeys(text: string): string[] {
  return tokensOf(text).flatMap((token) => [token.key, ...token.alt]);
}

/**
 * 초안에 있는데 근거에 없는 연락처 — 초안 검사(lib/cs-reply/gate.ts)는 하나라도 있으면 초안을 버린다.
 *   번호: 쓰임(전화 · 계좌)과 숫자가 같아야 한다. 덩어리가 근거에 없으면 빈칸 · 괄호에서 나누어 근거 번호 조각을 빼고, 남은 이웃 조각이 8자리(또는 NNN-NNNN)면 남의 번호.
 *   집 전화 일곱 자리: 근거 전화의 끝 일곱 자리와 같을 때만. 인터넷 주소: 근거 주소와 같은 곳 · 그 아래, 또는 가게 메일의 domain(무료 메일 회사는 빼고).
 *   아이디: 플랫폼과 값이 같아야 한다(플랫폼을 모르는 '@가게'는 근거의 어느 플랫폼 값과 같으면 된다). 주소의 아이디(facebook.com/가게)는 같은 플랫폼 근거만.
 *   검색어('○○에서 △△ 검색'): 검색어가 근거 글에 있고, 그 플랫폼이 근거에 있어야 한다(검색 엔진 · 지도는 플랫폼을 묻지 않는다).
 */
export function foreignContacts(draft: string, facts: string): string[] {
  const factTokens = tokensOf(facts);
  const keys = new Set(factTokens.flatMap((token) => [token.key, ...token.alt]));
  const factText = compactTerm(facts);
  const factPlatforms = new Set(factTokens.flatMap((token) => (token.platform && token.platform !== "?" ? [token.platform] : [])));
  const phones = factTokens.filter((token) => token.kind === "number" && token.role === "phone").map((token) => token.digits ?? "");
  const factNumbers = new Set(factTokens.filter((token) => token.kind === "number").map((token) => `${token.role}:${token.digits}`));
  const links = factTokens.filter((token) => token.kind === "link");
  const mailHosts = new Set(factTokens.filter((token) => token.kind === "mail").map((token) => token.key.slice(token.key.indexOf("@") + 1)).filter((host) => host.includes(".") && !FREE_MAIL.has(host)));
  const foreign: string[] = [];
  for (const token of tokensOf(draft)) {
    if (keys.has(token.key)) continue;
    if (token.kind === "local") { if (!phones.some((phone) => phone.length > 7 && phone.endsWith(token.digits ?? "@"))) foreign.push(token.hit); continue; }
    if (token.kind === "number") { if (!numberBacked(token, factNumbers, phones)) foreign.push(token.hit); continue; }
    if (token.kind === "search") {
      const term = token.term ?? "";
      if (!(term.length >= 2 && factText.includes(term) && (token.platform === "search" || factPlatforms.has(token.platform ?? "")))) foreign.push(token.hit);
      continue;
    }
    if (token.kind === "link") {
      const host = token.host ?? "", path = token.path ?? "";
      const backed = mailHosts.has(host)
        || links.some((link) => link.host === host && (link.path === "" || path === link.path || path.startsWith(`${link.path}/`)))
        || token.alt.some((key) => !key.startsWith("i:?:") && keys.has(key));
      if (!backed) foreign.push(token.hit);
      continue;
    }
    if (token.kind === "id" && token.key.startsWith("i:?:") && keys.has(token.key)) continue;
    foreign.push(token.hit);
  }
  return foreign;
}
/** 조각이 통째로 값(시각 범위 · 날짜 · 층 · 금액)인지 — 값 규칙을 그 조각에 다시 돌린다(뒤 몇 글자는 단위를 보려고 같이 준다) */
function valueOnly(source: string, start: number, end: number): boolean {
  const text = source.slice(start, end + 8);
  const c = new Claims(text, shadowText(text, true), true);
  for (let pass = 0; pass < 4 && claimValues(c) > 0; pass++);
  const view = c.view;
  // 한글로 읽은 숫자(일이삼사)는 값 규칙이 보지 않는다 — 그런 조각은 값이 아니라 번호다(숫자가 하나도 없으면 값이라고 하지 않는다)
  let digits = 0;
  for (let i = 0; i < end - start; i++) {
    if (isKoDigit(c.shadow[i])) return false;
    if (isAsciiDigit(c.shadow[i])) { if (view[i] !== BLOCK) return false; digits++; }
  }
  return digits > 0;
}
function numberBacked(token: ContactToken, factNumbers: Set<string>, phones: string[]): boolean {
  const groups = token.groups ?? [], seps = token.seps ?? [], source = token.source ?? "";
  if (groups.length < 2) return false;
  // 빈칸 · 괄호에서 나눈 조각 — 근거 번호인 조각은 빼고, 통째로 값인 조각(08:00~20:00)은 건너뛰되 그 양옆 조각은 이어서 센다(3333 (12-24) 5678 은 8자리)
  const pieces: NumberGroup[][] = [[groups[0]]];
  seps.forEach((sep, i) => { if (/[\s()[\]{}<>]/.test(sep)) pieces.push([groups[i + 1]]); else pieces[pieces.length - 1].push(groups[i + 1]); });
  const known = (digits: string) => factNumbers.has(`${token.role}:${digits}`) || factNumbers.has(`${token.role}:${domesticDigits(digits, token.hit)}`);
  let run: string[] = [];
  let backedPiece = false;
  const runForeign = () => {
    const total = run.join("").length;
    const local = total === 7 && run.length === 2 && run[0].length === 3 ? run.join("") : "";
    return total >= 8 || (local !== "" && !phones.some((phone) => phone.endsWith(local)));
  };
  for (const piece of pieces) {
    const digits = piece.map((group) => group.digits);
    if (known(digits.join(""))) { if (runForeign()) return false; run = []; backedPiece = true; continue; }
    if (valueOnly(source, piece[0].start, piece[piece.length - 1].end)) continue;
    run.push(...digits);
  }
  return backedPiece && !runForeign();
}
