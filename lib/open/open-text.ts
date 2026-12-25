/*
 * 열린 사업에 올리는 글 거르기 — 연락처 · 링크 · 투자 모집. AI 를 부르지 않는다.
 *   1 편다   보이는 글로 바꾼다: 전각 글자(NFKC) · 보이지 않는 글자 · 숫자 사이의 o · 한 글자씩 띄운 말
 *   2 본다   연락처  번호는 '전화번호의 꼴'로(구분 글자가 무엇이든 · 숫자를 한글로 적어도), 아이디는 '앱 이름 + 영문 낱말'로, 주소는 '영문.영문'의 꼴로 — 끝 글자나 낱말을 외우지 않는다
 *            투자    문장마다 '돈 말 + 읽는 사람에게 지금 권하거나 약속하는 말'이 함께 있을 때만. 지난 일 · 아니라는 말 · 남의 말 · 직원과 가족 · 은행 이자 · '○○에 투자하세요' 같은 조언은 막지 않는다
 *   사람이 작정하고 숨긴 글까지 모두 잡지는 못한다. 나머지는 신고(lib/reports)가 맡는다.
 * 막을 글 · 지날 글의 표: scripts/open-text.test.ts
 */
/** 보이지 않는 글자 — 그림 글자를 잇는 이음(U+200D)만 남긴다 */
const UNSEEN = /(?<!\p{Extended_Pictographic}[\ufe0f\u{1f3fb}-\u{1f3ff}]?)\u200d|\u200d(?!\p{Extended_Pictographic})|(?!\u200d)[\p{Cf}\u034f\u115f\u1160\u17b4\u17b5\u3164\uffa0]/gu;

/** 한 줄 글 — 보이지 않는 글자를 지우고, 제어 글자 · 줄바꿈은 빈칸 하나로. 넘치면 null */
export function openText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(UNSEEN, "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replace(/\s+/g, " ").trim();
  return text.length <= max ? text : null;
}

/** 대문자는 그대로 둔 편 글 — 상호(Nail.Art)와 주소(nail.art)를 가른다 */
function spread(value: string): string {
  return value.normalize("NFKC").replace(UNSEEN, "")
    .replace(/(?<=\d[^\p{L}\p{N}]{0,3})[oOㅇᄋ○〇]|[oOㅇᄋ○〇](?=[^\p{L}\p{N}]{0,3}\d)/gu, "0").replace(/(?<=\d)[oOㅇᄋ○〇](?=[^\p{L}\p{N}]{0,3}\d)/gu, "0")
    .replace(/(?<=\d)[ㅡᅳ](?=\d)/g, "-")
    .replace(/(?<![가-힣])(?:[가-힣]\s){3,}[가-힣](?![가-힣])/g, (run) => run.replace(/\s/g, ""))
    .replace(/\s+/g, " ");
}
/** 견줄 때만 쓰는 편 글 — 화면에 나가는 글은 바꾸지 않는다 */
export const flatText = (value: string): string => spread(value).toLowerCase();

/** 같은 글인지 견줄 때 — 글자와 숫자만 */
export const bareText = (value: string): string => flatText(value).replace(/[^\p{L}\p{N}]+/gu, "");

/* ── 연락처 ── */
const S = "[^\\p{L}\\p{N}]{0,3}";
const any = (...parts: string[]) => new RegExp(parts.join("|"), "u");
/** 한글로 적은 숫자 — 번호를 볼 때만 숫자로 읽는다('공일공' · '오육칠팔') */
const SPOKEN: Record<string, string> = { 공: "0", 영: "0", 일: "1", 이: "2", 삼: "3", 사: "4", 오: "5", 육: "6", 륙: "6", 칠: "7", 팔: "8", 구: "9" };
const digits = (text: string) => text.replace(/[공영일이삼사오육륙칠팔구]/g, (letter) => SPOKEN[letter]!);
/** 우리나라 전화번호의 꼴 — 0(또는 82) + 지역 · 휴대폰 번호 + 일곱 · 여덟 자리. 큰 돈(30,000,000)의 가운데 0 은 앞에 숫자가 있어 걸리지 않는다 */
const NUMBER = `(?<!\\d)(?<!\\d[,.])(?:0|8${S}2${S}0?)${S}(?:2|[3-6]${S}[0-5]|[78]${S}0|1${S}[016789]|5${S}0${S}\\d)(?:${S}\\d){7,8}`;
const PHONE = new RegExp(`${NUMBER}(?!\\d)`, "u");
/** 한글 숫자가 섞인 번호 — 뒤에 붙은 '이에요'의 '이'도 숫자로 읽히므로 끝을 보지 않는다 */
const MIXED = new RegExp(NUMBER, "u");
/** 대표 번호(1588-1234) — 값의 폭('1500-2000원')도, 빈칸으로 늘어놓은 수('1800 2500 3200만')도 아니다 */
const DESK_HEAD = "(?<!\\d)(?<!\\d[,.])(?:15(?:22|33|44|51|55|66|77|88|99)|16(?:00|11|44|60|61|66|68|70|77|88|99)|18(?:00|11|33|44|51|55|66|77|88|99))";
const DESK_TAIL = "\\d{4}(?!\\d)(?!\\s*(?:원|만|천|명|개|년|그릇|건|%))";
const DESK = any(`${DESK_HEAD}(?![^\\p{L}\\p{N},]{0,3}\\s\\s?\\d)[^\\p{L}\\p{N},\\s]{0,3}${DESK_TAIL}`, `(?<!\\d{3}\\s)${DESK_HEAD}\\s${DESK_TAIL}(?!\\s\\d{3})`);
/** 말로 적은 점 — '이름 점 com' · '이름 닷컴' */
const DOTTED = /[a-z0-9-]{2,}\s?(?:점|닷)\s?(?:com|net|kr|컴|넷|케이알)(?![a-z])/;
const MAIL = /[a-z0-9._%+-]{2,}\s?(?:@|골뱅이)\s?(?:[a-z0-9-]+\s?\.\s?[a-z]{2,}|naver|gmail|daum|hanmail|kakao|nate|outlook|hotmail|icloud)/;
/** 주소 — 어디서나 쓰는 끝(com · net · org · kr)은 어떻게 적어도 */
const LINK = any(
  "https?:", "www\\s?\\.", "://", "[\\p{L}\\p{N}-]\\.(?:com|net|org|kr)(?![a-z])", "[\\p{L}\\p{N}-]\\s\\.\\s?(?:com|net|org|kr|shop|store)(?![a-z])", "[a-z0-9-]\\.\\s(?:com|net|org|kr)(?![a-z])",
  "[가-힣]\\.한국(?:/|\\s*$)",
  // 영문.영문/영문 — 뒤에 길이 붙으면 상호가 아니다
  "(?<![a-z0-9])[a-z0-9-]{2,}\\.[a-z]{2,}/[a-z0-9]",
);
/** 끝이 소문자인 '이름.끝' — 상호(Nail.Art)와 달리 주소는 소문자로 적는다. 앞이 한글 · 한 글자이면 흔한 끝만, 영문 낱말이면 무엇이든(파일 이름과 Dr. · Co. 같은 줄임말은 빼고) */
const DOT = any(
  "[\\p{L}\\p{N}-]\\.(?:shop|store|io|me|co|app|site|link|ly|gg|xyz|info|biz|ai|tk|dev|page|pro|online|tv|cc|to|so|us|jp|cn|top|vip|club|live|today|space|website|art|cafe|im|be|in|gl|do)(?![A-Za-z])",
  "(?<![A-Za-z0-9.-])(?!(?:[Dd]r|[Mm]r|[Mm]rs|[Mm]s|[Ss]t|[Nn]o|[Vv]ol|[Vv]s|[Cc]o|[Ff]eat|[Ee]tc)\\.)(?=[0-9-]*[A-Za-z])[A-Za-z0-9-]{2,}\\.(?!(?:pdf|jpe?g|png|gif|xlsx?|docx?|pptx?|hwpx?|txt|csv|zip|mp[34]|js|ts)(?![A-Za-z]))[a-z]{2,}(?![A-Za-z])",
);
/** 앱 이름 뒤에 와도 아이디가 아닌 영문 — 앱 안의 말과 다른 앱 이름 */
const APP_WORD = "(?:reels?|stor(?:y|ies)|feeds?|posts?|lives?|ads?|shop(?:ping)?|store|smart|channels?|biz|business|official|marketing|followers?|likes?|hashtags?|direct|message|messenger|profile|event|coupon|reviews?|photos?|videos?|contents?|insights?|brand|daily|vlog|menu|design|sns|online|follow|order|open|talk|chat|friends|pay|map|api|bot|web|mobile|meta|line|link|pro|lite|insta(?:gram)?|kakao(?:talk)?|facebook|youtube|tiktok|threads?|telegram|naver|google|blog|band|twitter)";
const ID = "@?(?=[0-9._-]*[a-z])[a-z0-9][a-z0-9._-]{2,}";
/** 앱 말이 아닌 네 글자 넘는 영문 낱말 */
const NICK = `(?!${APP_WORD}(?![a-z0-9._-]))(?=[0-9._-]*[a-z])[a-z0-9][a-z0-9._-]{3,}`;
/** 이름만으로 대화 앱인 것 · 다른 뜻도 있는 것(생산 라인 · 밴드 공연 · 카카오 회사) */
const APP = "(?:카카오톡|카톡|오픈\\s?채팅(?:방)?|텔레그램|위챗|인스타(?:그램)?|페이스북|페북|스레드|디엠|(?<![a-z])(?:insta(?:gram)?|kakaotalk|telegram|wechat)(?![a-z]))";
const APP_LOOSE = `(?:${APP}|카카오|라인|밴드|(?<![a-z])(?:kakao|dm|line|ig)(?![a-z]))`;
const CHAT = any(
  `${APP_LOOSE}\\s*(?:(?:아이디|id|계정|주소|링크|방)\\s*)+(?:은|는|이|가)?\\s*[:=]?\\s*${ID}`,
  `${APP_LOOSE}\\s*[:=@]\\s*(?!${APP_WORD}(?![a-z0-9._-]))${ID}`,
  `${APP}\\s?(?:(?:친구|친추|검색|문의|상담|예약|추가)\\s?){0,2}(?:으로|로|에서|에|은|는|이|가)?${S}${NICK}`,
  // 뜻이 여럿인 이름은 숫자나 밑줄이 든 낱말만(라인 abc123)
  `${APP_LOOSE}${S}(?=[a-z.-]*[0-9_])[a-z][a-z0-9._-]{3,}`,
  // 아이디가 앞에(my_shop 인스타로) — 숫자나 밑줄이 든 낱말만
  `(?<![\\p{L}\\p{N}._-])(?=[a-z.-]*[0-9_])[a-z][a-z0-9._-]{3,}\\s?${APP}`,
  "(?:오픈\\s?채팅(?:방)?|카톡방|단톡방)\\s*(?:(?:링크|주소|코드)\\s*)+[:=](?!\\s*(?:없|안|못|미정|준비))",
  // 사이트/아이디
  `(?:스마트\\s?스토어|(?<![a-z])smartstore|네이버|인스타(?:그램)?|유튜브|블로그|틱톡|모두|링크트리|(?<![a-z])(?:insta(?:gram)?|naver|blog|youtube|tiktok|facebook|linktree|modoo))/${NICK}`,
  "(?<![\\p{L}\\p{N}])@(?=[0-9._]*[a-z])[a-z0-9._]{3,}",
);
const contact = (text: string, cased: string) => [PHONE, DESK, DOTTED, MAIL, LINK, CHAT].some((rule) => rule.test(text)) || (digits(text) !== text && MIXED.test(digits(text))) || DOT.test(cased);

/* ── 투자 모집 — 문장마다, 돈 말 + 읽는 사람에게 지금 하는 말 ── */
const END = "\\s*(?:$|[~)!,:·/])";
/** 지금 찾거나 받는다 — '받았어요' · '받고 싶었지만' 같은 지난 일은 아니다 */
const SEEK = `(?:구(?:해|합|하고\\s?있|함)|찾(?:아요|습니다|고\\s?있(?:어|습)|는\\s?(?:중|분))|받(?:아요|습니다|고\\s?싶(?:어|습)|고\\s?있(?:어|습)|는\\s?중)|모(?:셔|십|시고|집니|아요)|기다(?:려요|립니다|리고\\s?있(?:어|습))|원(?:해요|합니다)|부탁|해\\s?주(?:세요|실|시면))`;
/** 이름씨로 부른다 — 뒤가 끝나거나 청하는 말일 때만('투자 문의가 와서' · '모집이 어려웠어요'는 이야기다) */
const CALL = `(?:모집|구인|급구|대?환영|문의|연락|상담|제안|제의|유치|참여|설명회|디엠|dm|쪽지|톡)(?:을|를|은|도|는)?(?:${END}|\\s?(?:대?환영|주(?:세요|실|시면)|오(?:세요|시면)|하세요|(?:[가-힣]{1,4}(?:으로|로|에)${END})|바랍|바라|희망(?:해|합|${END})|가능(?:해|합|${END})|중(?:이에|입|${END})|해요|합니다|함|하고\\s?있(?:어|습)|하실|해\\s?주(?:세요|실|시면)|${SEEK}))`;
/** 약속 — 보장(아니라는 말 · 은행 상품 · 남이 했다는 말은 약속이 아니다) */
const HEARSAY = "[^.!?]{0,20}(?:믿|속[았지는은]|조심|의심|거짓|사기|주의|피하|걸러|거르|위험)";
const SURE = `보장(?!\\s?(?:은|이|도|할\\s?수)?\\s?(?:없|안|못|아니))(?!\\s?(?:되|하)지)(?!\\s?(?:되는|하는|된|해\\s?주는)\\s?(?:적금|예금|통장|보험))(?!${HEARSAY})`;
const GIVE = `(?:드려|드립|드릴|돌려\\s?(?:드려|드립|드릴)|나눠\\s?(?:드려|드립|드릴)|지급(?:해\\s?(?:요|드)|합니다|하겠|할게|${END})|${SURE})`;
/** 돌려주는 돈 — 은행에 내는 이자는 아니다 */
const RETURN = "(?:배당금?|(?<!(?:대출|은행|카드|적금|예금)\\s?)이자|수익금?|이익|원금)";
/** 우리와 함께 일하거나 사는 사람에게 주는 것은 모집이 아니다 */
const OURS = /(?:직원|알바|아르바이트|기사|강사|작가|디자이너|셰프|쉐프|동업자|점주|가맹점|거래처|건물주|집주인|가족|부모|부모님|아버지|어머니|친구|은행|단체|재단|보육원)(?:들|분들|분|님|님들)?(?:에게도|에게|께도|께|한테|에)\s/;
/** '○○에(를) 투자하세요'의 ○○ — 돈이 아니면 조언이다 */
const ADVICE = "(?<!(?<!(?:돈|자금|원|억|만|천))(?:에|에게|에도|에만|에는|한테|을|를|부터|까지|\\s데)\\s?(?:[가-힣]{1,5}\\s){0,2})";
const OWN_SHOP = "(?:저희|우리|제|이)\\s?(?:가게|사업|회사|브랜드|매장|아이템)?에(?:도|만)?\\s?(?:[가-힣]{1,4}\\s){0,2}투자\\s?(?:하세요|해\\s?주(?:세요|실|시면)|하실|하시면|하면)";
const WHO = "투자(?:자|금|처)?(?:님|분)?(?:들)?(?:을|를|이|은|도|에|의)?";
const RAISE = any(
  `${WHO}\\s?${SEEK}`, `${WHO}\\s?(?:[가-힣]{1,3}\\s)?${CALL}`, `투자(?:자|처)?[^.!?]{0,12}(?:분|사람|곳)(?:들)?(?:은|이|을)?\\s?(?:${CALL}|${SEEK})`,
  `투자\\s?(?:가능(?:해요|합니다|${END})|원하(?:시는|는|실)\\s?분|관심\\s?있(?:으시면|으신\\s?분|는\\s?분))`, `투자금[^.!?]{0,8}돌려\\s?(?:드려|드립|드릴)`, "(?:만|억|천)\\s?원?(?:을|만)?\\s?(?:넣으|맡기)시면",
  "투자금\\s?(?:을\\s?)?모(?:아요|읍니다|으고\\s?있|으는\\s?중|을게)",
  `투자\\s?(?:하실|할)\\s?(?:분|사람|곳|회사|업체)(?:들)?(?:을|를|은|이)?(?:${END}|\\s?(?:${SEEK}|${CALL}|계(?:신|시)|있(?:으신|나요)|오세요|말씀))`,
  `${ADVICE}투자\\s?하세요`, OWN_SHOP,
  `${ADVICE}투자\\s?하(?:시)?면[^.!?]{0,15}(?:지분|배당|이자|원금|수익금?\\s?(?:의\\s?)?\\d|드려|드립|돌려|\\d배)`, "투자\\s?하시면[^.!?]{0,15}(?:수익|%|배로)",
  `(?:지분|주식)\\s?(?:을|를|도)?\\s?\\d*\\s?%?\\s?(?:을|를)?\\s?(?:드려|드립|드릴|나눠\\s?(?:드|줄|가실)|팔아요|팝니다|판매(?:해요|합니다|${END})|양도(?:해요|합니다|하실|${END})|참여\\s?(?:하실|환영|모집|하세요))`,
  `확정\\s?(?:수익|이자|배당)(?!\\s?(?:은|이|도)?\\s?(?:아니|없|못|안))`, `고수익\\s?(?:${SURE}|투자)`, "수익\\s?배분(?:해|을)\\s?(?:드|약속)",
  `원금\\s?(?:손실|손해)\\s?(?:은|이|도|위험이?|걱정(?:은|이)?)?\\s?(?:전혀\\s)?(?:없(?:어요|습니다|음|는\\s?(?:투자|상품|사업|구조)|${END})|제로|0\\s?%)`,
  `(?:펀딩|출자)\\s?(?:을|를)?\\s?(?:받(?:아요|습니다|고\\s?있(?:어|습)|는\\s?중)|하실\\s?분|해\\s?주(?:세요|실)|${CALL})`,
  "(?:돈|자금)\\s?(?:을\\s?)?(?:넣으실|대실|(?:대|맡겨|빌려|보태|지원해|투자해)\\s?주(?:실|세요|시면)|맡기실)",
);
const PROMISE = any(`${RETURN}[^.!?]{0,8}${GIVE}`, `(?:월|연|매달|매월|매년)\\s?(?:이자|수익|배당)?\\s?\\d+(?:\\.\\d+)?\\s?(?:%|퍼센트|프로)(?:\\s?(?:이자|수익|배당)[^.!?]{0,8})?\\s?${GIVE}`);
const raises = (text: string) => text.split(/(?:[.!?…](?!\d)|\n)+/).map((line) => line.trim()).some((line) => RAISE.test(line) || (PROMISE.test(line) && !OURS.test(line)));

/** 올릴 수 없는 글이면 까닭 */
export function openTextProblem(...texts: string[]): "OPEN_CONTACT" | "OPEN_MONEY" | null {
  for (const raw of texts) {
    const text = flatText(raw);
    if (contact(text, spread(raw))) return "OPEN_CONTACT";
    if (raises(text)) return "OPEN_MONEY";
  }
  return null;
}
