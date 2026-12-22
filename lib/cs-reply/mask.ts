import leadWords from "../../data/cs-reply/lead-words.json";
import nameChars from "../../data/cs-reply/name-chars.json";
import nameCommonWords from "../../data/cs-reply/name-common-words.json";
import contactPlatforms from "../../data/cs-reply/contact-platforms.json";
import placeholderSlots from "../../data/cs-reply/placeholder-slots.json";
import nameLabels from "../../data/cs-reply/name-labels.json";
import nameLikeNouns from "../../data/cs-reply/name-like-nouns.json";
import surnameTable from "../../data/cs-reply/surnames.json";
import tldTable from "../../data/net/iana-tlds.json";
import regionTable from "../../data/providers/regions.json";
import { cutChars } from "./text";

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
/** 제어 글자(줄바꿈 · 탭 빼고)와 짝 없는 반쪽 글자는 지운다 — 화면에 안 보이고 DB · AI 에서 글을 깨뜨린다(대조 7차 낮음) */
const CONTROL_OR_LONE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export function normalizeText(text: string): string {
  return text.replace(CONTROL_OR_LONE, "").replace(PRIVATE_USE, "").replace(NFKC_RUN, (run) => run.normalize("NFKC"))
    .replace(EMOJI_JOIN, (ch) => (ch === "‍" ? KEEP_ZWJ : KEEP_VS)).replace(INVISIBLE, "")
    .replace(//g, "‍").replace(//g, "️")
    .replace(/⠀/g, " ").replace(/\r\n?/g, "\n");
}

export const MASK_TAGS = ["[이름]", "[번호]", "[메일]", "[링크]", "[아이디]", "[주소]", "[차량번호]", "[가림]", "[가린 번호]"] as const;
/**
 * 가린 표시를 모양만 바꾼 것 — 초안 검사는 표시 그대로가 아니라 이 모양으로 본다(약속 D3, 규칙 시험 5h).
 *   괄호: 어떤 여닫는 괄호든([] () {} <> 〈〉 《》 【】 「」 『』 ［］ 〔〕 （）) — 안에 가림 말 하나(앞말 네 글자 · 붙은 뒷말 두 글자까지: [ 번호 ] · [휴대폰번호] · (번호) · [phone])
 */
const MASK_TAG_WORDS_KO = ["이름", "성함", "번호", "연락처", "전화", "휴대폰", "핸드폰", "메일", "링크", "주소", "아이디", "계좌", "카드", "차량\\s?번호", "가린\\s?번호", "가림"];
const MASK_TAG_WORDS_EN = ["phone", "tel", "e-?mail", "mail", "link", "url", "address", "name", "id", "account", "number", "card"];
/**
 * 사람 · 연락 자리 말(채워 넣으라는 빈칸) — 괄호 속이 이것뿐이면 가림 표시와 같다(약속 D3): (고객명) · (고객 이름) · [수령인] · (예약자명) · (받는 분 성함) · {customer_name} · [user phone].
 *   한국어: (고객 · 주문 · 예약 · 수령 · 받는 분 · 회원 · 신청 · 구매 · 손님 · 입금 · 보내는 분) + (명 · 이름 · 성함 · 자 · 인 · 자명 · 님 · 분 · 연락처 · 번호 · 전화)
 *   영어: (customer · user · client · recipient · buyer · guest) + 밑줄 · 빈칸 + (name · phone · tel · number · id · email · mail), 또는 그 앞말 하나만
 */
const PERSON_SLOT_KO = String.raw`(?:받는|받으시는|보내는|보내시는|주문하신|예약하신)\s?분(?:\s?(?:성함|이름|연락처|번호))?|(?:고객|주문|예약|수령|받는\s?분|받으시는\s?분|회원|신청|구매|손님|입금|보내는\s?분|담당)\s?(?:님\s?)?(?:명|이름|성함|자|인|자명|자\s?이름|자\s?성함|님|분|연락처|번호|전화번호|전화|휴대폰)`;
const PERSON_SLOT_EN = String.raw`(?:customer|user|client|recipient|buyer|guest|member|first|last|full)(?:[_\s\-.]?(?:name|phone|tel|number|no|id|email|mail))?`;
/** 틀 자리({{customer_name}} · {{이름}} · \${name}) — 무엇이 들었든 채워지지 않은 빈칸이다 */
const TEMPLATE_SLOT = String.raw`\{\{\s*[^{}\n]{1,40}?\s*\}\}|\$\{[^{}\n]{1,40}\}`;
export const MASK_TAG_LIKE = new RegExp(String.raw`[[［【〔]\s*[가-힣]{0,4}\s*(?:이름|번호|메일|링크|아이디|주소|차량\s?번호|가린\s?번호|가림)\s*[가-힣]{0,3}\s*[\]］】〕]|[\[［【〔(（{<〈《「『]\s*(?:[가-힣]{0,4}(?:${MASK_TAG_WORDS_KO.join("|")})[가-힣]{0,2}|(?:${MASK_TAG_WORDS_EN.join("|")})|${PERSON_SLOT_KO}|${PERSON_SLOT_EN})\s*[\]］】〕)）}>〉》」』]|${TEMPLATE_SLOT}`, "iu");
/*
 * 가림 표시 · 빈칸 자리 한 함수(약속 D3 '어떤 괄호든 가림 말이 들어 있으면 버린다' · 대조 6차 2 · 3) — 초안 검사가 본문 · 확인할 것 줄 모두에 쓴다.
 *   ① 모양 풀기: HTML 엔티티(&#91; · &lbrack;)를 풀고 역슬래시를 지운다(\[이름\]).
 *   ② 짝이 맞는 괄호(어떤 모양이든)는 안을 빈칸 · 꾸밈 기호 · 숫자를 지우고 본다 — 앞쪽에 가림 말이 있고 뒤 군말이 짧거나(이름1 · 이름: · 이 름) '가렸어요 · 생략' 같은 말 · 다른 가림 말이면(이름/번호) 가림 표시.
 *      괄호 안이 사람 자리뿐이거나(고객 · your name) 표의 홀로 쓰는 말(개인정보 · 비공개)이어도. 사장님이 채울 값 자리(날짜 · 시간 · 금액 · 상품명)는 그대로.
 *   ③ 짝이 안 맞는 괄호: 여는 괄호 바로 뒤 가림 말(뒤가 글자가 아니거나 조사 · 님) · 닫는 괄호 바로 앞 가림 말.
 *   ④ 괄호 없는 빈칸: 빈 이름(○○○ 님 · 홍길동 고객님) · 빈 번호(010-XXXX-XXXX) · 틀 자리(%s · {0} · #이름#).
 *   표: data/cs-reply/placeholder-slots.json
 */
const OPEN_BRACKETS = "[［【〔(（{<〈《「『«‹⟦⦗❲⁅⟨⎡〚〖〘﹝﹇";
const CLOSE_BRACKETS = "]］】〕)）}>〉》」』»›⟧⦘❳⁆⟩⎤〛〗〙﹞﹈";
const LOOSE_OPEN = "[［【〔〈《«‹⟦⦗❲⁅⟨⎡〚〖〘﹝﹇";
const LOOSE_CLOSE = "]］】〕〉》»›⟧⦘❳⁆⟩⎤〛〗〙﹞﹈";
const bracketClass = (chars: string) => `[${chars.replace(/[\]\\^-]/g, "\\$&")}]`;
const slotCompact = (value: string) => value.toLowerCase().replace(/[\s\p{P}\p{S}\d]+/gu, "");
const SLOT_TAG_ALT = alt(placeholderSlots.tagWords);
const SLOT_KEEP = new Set(placeholderSlots.keep.map(slotCompact));
const SLOT_STANDALONE = new Set(placeholderSlots.standalone.map(slotCompact));
const SLOT_TAG_AFTER = new RegExp(String.raw`^(?:은|는|이|가|을|를|의|도)?(?:${alt(placeholderSlots.tagAfter)})`, "u");
const SLOT_PERSON = new RegExp(String.raw`^(?:${alt(placeholderSlots.person.map(slotCompact))})(?:${alt(placeholderSlots.contact.map(slotCompact))}|명|님|분)?$`, "u");
const SLOT_EN = new RegExp(String.raw`(?<![a-z])(?:${alt(placeholderSlots.tagWordsEn)})(?![a-z])`, "iu");
const SLOT_CLOSED = new RegExp(String.raw`${bracketClass(OPEN_BRACKETS)}([^${OPEN_BRACKETS.replace(/[\]\\^-]/g, "\\$&")}${CLOSE_BRACKETS.replace(/[\]\\^-]/g, "\\$&")}\n]{0,30})${bracketClass(CLOSE_BRACKETS)}`, "gu");
const SLOT_OPEN_AFTER = new RegExp(String.raw`^[\s*_~\x60'"“‘]{0,3}(?:[가-힣]{1,3}[ \t])?(?:${SLOT_TAG_ALT})(?:님|씨|께|은|는|이|가|을|를|의|으로|로|과|와)?(?![가-힣])`, "u");
const SLOT_CLOSE_BEFORE = new RegExp(String.raw`(?:^|[^가-힣])(?:[가-힣]{1,3}[ \t])?(?:${SLOT_TAG_ALT})[\s*_~\x60'"”’.,:;\-\d]{0,3}$`, "u");
/** 꾸밈 기호로 감싼 가림 말(*이름* · _번호_ · |주소| · **이름**) · 가렸다고 밝힌 자리(가린 번호로 · 가려진 이름) */
const SLOT_WRAPPED = new RegExp(String.raw`([*_|~]{1,2})\s?(?:${SLOT_TAG_ALT})\s?\1|(?:가린|가려진|가림\s?처리된|가림\s?처리한|마스킹된|마스킹\s?처리된|비공개\s?처리된)\s?(?:${SLOT_TAG_ALT})`, "u");
const SLOT_TEMPLATE = new RegExp(String.raw`%s(?![a-z])|\{\d\}|([#$%@])\s?(?:${SLOT_TAG_ALT}|name|phone)\s?\1`, "iu");
const SLOT_NAME_DUMMY = new RegExp(String.raw`(?<![\p{L}\d])(?:${alt(placeholderSlots.nameDummies)})\s?(?:${alt(placeholderSlots.nameDummyAfter)})|[(（]\s*[)）]\s?(?:${alt(placeholderSlots.nameDummyAfter)})`, "u");
const SLOT_PHONE_DUMMY = new RegExp(String.raw`\d{2,4}\s?[-.]\s?(?:${alt(placeholderSlots.phoneDummies)})\s?[-.]\s?(?:${alt(placeholderSlots.phoneDummies)}|\d{4})`, "u");
const ENTITY: Record<string, string> = { lbrack: "[", rbrack: "]", lsqb: "[", rsqb: "]", lt: "<", gt: ">", lpar: "(", rpar: ")", laquo: "«", raquo: "»", lsaquo: "‹", rsaquo: "›", amp: "&", quot: "\"", apos: "'", nbsp: " ", lcub: "{", rcub: "}", lbrace: "{", rbrace: "}" };
const codePoint = (value: number, whole: string) => (Number.isInteger(value) && value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : whole);
/** 가림 표시를 숨기는 모양(HTML 엔티티 · 역슬래시)을 푼다 — 판별용(사장님이 보는 글은 그대로) */
export function unhideMarks(text: string): string {
  let out = normalizeText(text);
  for (let pass = 0; pass < 2; pass++) out = out.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));?/giu, (whole, dec?: string, hex?: string, name?: string) => (dec ? codePoint(Number(dec), whole) : hex ? codePoint(parseInt(hex, 16), whole) : ENTITY[(name ?? "").toLowerCase()] ?? whole));
  return out.replace(/\\/g, "");
}
function slotInside(content: string): boolean {
  const compact = slotCompact(content);
  if (!compact || SLOT_KEEP.has(compact)) return false;
  if (SLOT_STANDALONE.has(compact) || SLOT_PERSON.test(compact)) return true;
  const tag = new RegExp(SLOT_TAG_ALT, "u").exec(compact);
  // 괄호 안이 가림 말로 시작할 때만(이름1 · 이름: · 이름/번호) — 앞에 다른 말이 있으면 글의 풀이다(scam99(카톡 아이디) · (매장 주소))
  if (tag && tag.index === 0) {
    const rest = compact.slice(tag.index + tag[0].length);
    if (rest.length <= 3 || SLOT_TAG_AFTER.test(rest) || new RegExp(SLOT_TAG_ALT, "u").test(rest)) return true;
  }
  return SLOT_EN.test(content) && content.trim().split(/\s+/).length <= 3;
}
export function maskTagLike(text: string): boolean {
  const view = unhideMarks(text);
  if (MASK_TAG_LIKE.test(view) || SLOT_TEMPLATE.test(view) || SLOT_WRAPPED.test(view) || SLOT_NAME_DUMMY.test(view) || SLOT_PHONE_DUMMY.test(view)) return true;
  for (const m of view.matchAll(SLOT_CLOSED)) if (slotInside(m[1])) return true;
  for (let i = 0; i < view.length; i++) {
    const ch = view[i];
    if (LOOSE_OPEN.includes(ch)) {
      const ahead = view.slice(i + 1, i + 31);
      // 여는 괄호 바로 뒤 가림 말 + 조사 · 님(뒤에 닫는 괄호가 멀리 있어도 — '[이름님 안녕하세요 …]'), 군말 없이 닫히지 않으면 가림 말만으로
      const open = SLOT_OPEN_AFTER.exec(view.slice(i + 1, i + 16));
      if (open && (/(?:님|씨|께|은|는|이|가|을|를|의|으로|로|과|와)$/u.test(open[0]) || ![...ahead].some((next) => CLOSE_BRACKETS.includes(next)))) return true;
    } else if (LOOSE_CLOSE.includes(ch)) {
      const behind = view.slice(Math.max(0, i - 30), i);
      if (![...behind].some((prev) => OPEN_BRACKETS.includes(prev)) && SLOT_CLOSE_BEFORE.test(view.slice(Math.max(0, i - 15), i))) return true;
    }
  }
  return false;
}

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
  }).replace(SPELLED_RUN, (run) => run.replace(SPELLED_WORD, (word) => {
    const digit = SPELLED_DIGITS[word.toLowerCase()];
    return digit ? digit + " ".repeat(word.length - 1) : word;
  }));
}
/**
 * 말로 읽은 숫자(번호를 '하나'로 · nine nine) — 다른 숫자 곁에 이어질 때만 숫자로 읽는다(사본에서 숫자 하나 + 빈칸, 길이는 그대로).
 *   '하나 120000원' · 'one cake' 처럼 숫자 곁이 아니거나 값 곁이면 번호 덩어리가 되지 않는다(값이 먼저 자리를 차지한다)
 */
/** 숫자 읽기 표 한 곳 — 고유어(하나 둘 셋 넷 …)는 둘 이상 붙어 쓴 덩어리(하나둘셋넷)이거나 다른 숫자 곁일 때만 */
const NATIVE_DIGITS: Record<string, string> = { 하나: "1", 둘: "2", 셋: "3", 넷: "4", 다섯: "5", 여섯: "6", 일곱: "7", 여덟: "8", 아홉: "9" };
const NATIVE_END = String.raw`(?:(?![가-힣])|(?=[공영일이삼사오육칠팔구]{2}))`;
const NATIVE_RUN = String.raw`(?<![가-힣])(?:${Object.keys(NATIVE_DIGITS).join("|")}){2,}${NATIVE_END}`;
const SPELLED_DIGITS: Record<string, string> = { ...NATIVE_DIGITS, zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const HANA = String.raw`(?<![가-힣])하나(?=[공영일이삼사오육칠팔구0-9]|[^가-힣]|$)`;
const SPELLED_WORD = new RegExp(String.raw`${HANA}|(?:${Object.keys(NATIVE_DIGITS).join("|")})(?=(?:${Object.keys(NATIVE_DIGITS).join("|")})*${NATIVE_END})|(?<![A-Za-z])(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)(?![A-Za-z])`, "giu");
const SPELLED_ITEM = String.raw`(?:${NATIVE_RUN}|${HANA}|(?<![A-Za-z])(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)(?![A-Za-z])|[0-9]+|[공영일이삼사오육칠팔구]{2,})`;
const SPELLED_RUN = new RegExp(String.raw`${SPELLED_ITEM}(?:[\s\-.,]{0,3}${SPELLED_ITEM})+`, "giu");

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
/** 덩어리 이음말 — 숫자 무리 사이에 끼는 말(앞자리 010 가운데 1234 · 공일공에 일이삼사에 · 줄표를 읽은 '다시') */
const JOIN_WORDS = alt(["다시", "앞자리는", "앞자리", "뒷자리는", "뒷자리", "가운데는", "가운데", "중간은", "중간", "끝자리는", "끝자리", "그다음에는", "그다음에", "그다음", "다음에는", "다음에", "다음은", "다음", "그리고", "하고", "에"]);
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
  ["?", ["아이디", "아디", "계정명", "계정", "닉네임", "닉", "핸들", "채널명", "채널", "디엠", "메신저", "추천인 코드", "추천인", "추천 코드", "초대 코드", "id", "handle", "account", "dm", "messenger"]],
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
  // 연락 · 판매 플랫폼 표(data/cs-reply/contact-platforms.json)의 주소 — 근거에 이 주소가 있으면 그 플랫폼을 수단으로 써도 된다
  [/^(?:m\.)?booking\.naver\.com$/, "naverbooking"], [/^gift\.kakao\.com$/, "kakaogift"], [/^(?:wa\.me|(?:www\.|api\.)?whatsapp\.com)$/, "whatsapp"],
  [/^(?:www\.)?band\.us$/, "band"], [/^(?:discord\.gg|(?:www\.)?discord\.com)$/, "discord"],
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
  /** 차지한 자리를 BLOCK 으로 바꾼 글 — 판정마다 읽으므로 배열을 다시 잇지 않고 차지할 때 그 자리만 바꿔 둔다(되풀이 글에서 읽을 때마다 2000자를 다시 이으면 느리다) */
  private current: string;
  readonly spans: Span[] = [];
  constructor(readonly text: string, readonly shadow: string, readonly strict: boolean) { this.work = shadow.split(""); this.current = shadow; }
  get view(): string { return this.current; }
  private memos = new Map<string, { view: string; value: unknown }>();
  /** 글(view)이 그대로인 동안 같은 계산을 다시 하지 않는다 — 번호 덩어리 읽기는 여러 규칙이 쓰고, 그 사이 차지한 자리가 없으면 결과가 같다. 돌려받은 값은 고치지 않는다 */
  memo<T>(key: string, make: () => T): T {
    const hit = this.memos.get(key);
    if (hit && hit.view === this.current) return hit.value as T;
    const value = make();
    this.memos.set(key, { view: this.current, value });
    return value;
  }
  free(start: number, end: number): boolean { for (let i = start; i < end; i++) if (this.work[i] === BLOCK) return false; return true; }
  claim(start: number, end: number, kind: Kind, extra: Partial<Span> = {}): boolean {
    if (start < 0 || end <= start || end > this.work.length || !this.free(start, end)) return false;
    for (let i = start; i < end; i++) this.work[i] = BLOCK;
    this.current = this.current.slice(0, start) + BLOCK.repeat(end - start) + this.current.slice(end);
    this.spans.push({ start, end, kind, ...extra });
    return true;
  }
  /** 정규식이 찾은 자리마다 고른 것만 차지한다 — 차지한 수를 돌려준다(flags 에 d 를 주면 match.indices 로 묶음 자리를 쓴다) */
  each(source: string, flags: string, kind: Kind, pick: (match: RegExpExecArray) => Pick = () => true, on: "view" | "text" = "view"): number {
    let count = 0;
    for (const match of (on === "text" ? this.text : this.view).matchAll(new RegExp(source, flags.includes("g") ? flags : `${flags}g`))) {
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
  // 1a) http 가 아닌 머리의 주소(kakaotalk://open · intent://evil#Intent · market://details?id=…) — 앱을 바로 여는 주소도 주소다
  c.each(String.raw`\b[A-Za-z][A-Za-z0-9+.\-]{1,30}://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+`, "g", "link", (m) => {
    const hit = trimUrl(m[0]);
    return hit.length > 6 ? { start: m.index, end: m.index + hit.length } : null;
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
  //   가리기는 앞말에 붙여 쓴 한글까지(민수88@naver.com 의 '민수') — 초안 검사는 메일 모양 그대로 견준다.
  //   앞말이 한글뿐인 메일(민수@naver.com)은 두 쪽 모두 한글 앞말까지 메일이다(약속 G2) — 끝말(.com) 있는 회사 이름일 때만(@가게 는 아이디)
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{0,64}${MAIL_AT}(?=[A-Za-z0-9.-]*[A-Za-z]|[가-힣])(?:[A-Za-z0-9-]+|[가-힣]{1,20})${MAIL_TAIL}`, "giu", "mail", (m) => {
    let start = m.index;
    const local = m[0].length - m[0].replace(/^[A-Za-z0-9._%+-]+/, "").length;
    if (!local) {
      if (!isHangul(c.text[start - 1]) || !new RegExp(String.raw`^${MAIL_AT}[A-Za-z0-9-]+${MAIL_DOT}`, "iu").test(m[0])) return null;
      while (start > 0 && m.index - start < 10 && isHangul(c.text[start - 1])) start--;
    } else if (!c.strict) while (start > 0 && m.index - start < 10 && isHangul(c.text[start - 1])) start--;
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
  // 읽어 쓴 메일(minsu88 네이버 닷컴 · hong_99 다음 닷 넷 · minsu88 naver.com) — 앞말 + 메일 회사 + 닷 · 점 + 끝말
  c.each(String.raw`(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{2,64}(?:\s?(?:${KO_HOST})|\s(?:${KNOWN_MAIL_ALT}))\s?(?:닷|쩜|점|\.)\s?(?:${KO_TLD_WORD}|com|net|kr|co\.kr)(?![A-Za-z])${KO_TAIL}`, "giu", "mail", (m) => /[A-Za-z]/.test(m[0].split(/\s/)[0]) || null);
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
/** 주문 · 예약 · 운송장 · 상품 번호 이름표와 그 값(가리기가 남긴다 — 사람에게 닿는 번호가 아니다) */
const ORDER_LABEL = String.raw`(?:(?:주문|상품|제품|모델|예약|예매|송장|운송장|접수|품목|등기|배송|티켓|거래|승인)\s?(?:번호|코드|넘버|no\.?)|품번|모델명|바코드|운송장|송장)`;
/**
 * 영문 앞글자가 붙은 번호(ORD-2026-1222-9 · A-2026-1222-3 · R20261222-5) — 낱말 하나 통째일 때만:
 *   아이디 · 이름의 뒷토막(kim_park1588… · kim.park1588… · Do-yun-1588… · O'Neil010…)에서 시작하지 않는다
 */
const ORDER_PREFIXED = /(?<![A-Za-z\d_.@'’\-])[A-Za-z]{1,4}-?\d[\dA-Za-z]*(?:-\d[\dA-Za-z]*)*(?![A-Za-z\d])/gu;
/** 주문 · 예약 말(어느 꼴이든) */
const ORDER_WORD = /(?:주문|예약|예매|접수|배송|송장|운송장|결제|구매|택배)/u;
/** 주문 이름표 바로 뒤(주문번호 · 예약번호는 · 운송장: … — 영문 앞글자 IBK- · R 이 끼어도) — 그 자리의 첫 번호는 주문 번호다 */
const ORDER_LABEL_BEFORE = new RegExp(String.raw`${ORDER_LABEL}\s?(?:은|는|이|가|:|：|-)?\s?#?[A-Za-z]{0,4}[-#]?$`, "iu");
/** 이름표 바로 뒤 한 번호 — 줄표로 이은 한 낱말(R-20261224-001 · #A123 · 2026-1224-0012). 빈칸 뒤는 다른 번호다(1234-5678 110-123-456789) */
const ORDER_NUMBER = new RegExp(String.raw`${ORDER_LABEL}\s?(?:은|는|이|가|:|：|-)?\s?(#?[A-Za-z]{0,4}[-#]?\d[A-Za-z\d]*(?:-\d[A-Za-z\d]*)*)(?![A-Za-z\d])`, "giud");
/** '번 · 호'가 붙은 일곱 자리 넘는 수는 값이 아니라 번호다(1588-9999번 · 110123456789번 계좌) */
/** 대표번호 꼴(15xx-xxxx · 16xx-xxxx · 18xx-xxxx)은 단위가 붙어도 범위 값이 아니라 번호다(1588-8843x2 · 1588-8843개) — 둥글게 커지는 범위(1650-1800kcal · 1500-2000원)만 값 */
const servicePhoneRange = (a: string, b: string) => /^1[568]\d\d$/.test(a) && b.length === 4 && !(a.endsWith("0") && b.endsWith("0") && Number(a) < Number(b));
const idCounted = (hit: string) => /(?:번|호실|호)$/.test(hit.trim()) && hit.replace(/\D/g, "").length >= 7;

function claimValues(c: Claims): number {
  let count = 0;
  const keep = (source: string, pick?: (m: RegExpExecArray) => Pick) => { count += c.each(source, "giu", "keep", pick); };
  /** 'x' 로 끝난 단위 바로 뒤에 숫자가 오면 단위가 아니라 곱하기 꼬리다(8843x2 · 15883118x2 · 30-74478159x0507) */
  const multiplierTail = (m: RegExpExecArray) => /x$/i.test(m[0]) && /\d/.test(c.view[m.index + m[0].length] ?? "");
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
  // 여덟 자리 날짜(20261224) — 가리기만(사람에게 닿는 번호가 아니다). 주문 · 예약 번호는 값 규칙이 아니라 '숫자 먼저' 차례가 본다(claimOrderLabels · claimOrderWords)
  if (!c.strict) keep(String.raw`${START}20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])${NOT_BEFORE_NUMBER}`);
  // 가로 * 세로 * 높이(1200*600*750) — 세 수, 두 수면 '사이즈 · 크기 · 가로' 같은 말이 옆에 있을 때
  keep(String.raw`${START}[1-9]\d{1,4}\s?[*xX×]\s?[1-9]\d{1,4}(?:\s?[*xX×]\s?[1-9]\d{1,4})?(?:\s?(?:mm|cm|m))?${NOT_BEFORE_NUMBER}`, (m) =>
    (m[0].match(/\d+/g)?.length ?? 0) >= 3 || /(?:사이즈|크기|규격|가로|세로|높이|폭|치수|mm|cm)/i.test(c.text.slice(Math.max(0, m.index - 12), m.index + m[0].length + 8)));
  // 0 으로 끝나는 큰 금액(1500000 · 5000000 · 12000000) — 가리기만(초안 검사는 원 · 쉼표가 있어야 값으로 본다)
  //   여덟 자리 대표번호 모양(1588-0000)은 번호로 둔다
  if (!c.strict) keep(String.raw`${START}(?:[1-9]\d{3}000|[1-9]\d{2,3}00000)${NOT_BEFORE_NUMBER}`, (m) => !(m[0].length === 8 && SERVICE_PREFIX.test(m[0].slice(0, 4)) && !m[0].slice(0, 4).endsWith("00")));
  // 범위 + 단위(2000-3000만원 · 1000-2000명 · 20-30봉 · 1,000-2,000원 · 1500000~2000000원) — 금액보다 먼저(뒷수만 금액으로 차지하면 앞수가 번호로 남는다).
  //   첫 수는 0 으로 시작하지 않는다(010-1234-5678개 는 범위가 아니다), '번 · 호'가 붙은 일곱 자리 넘는 수는 번호
  keep(String.raw`${START}(?:[1-9][\d,]{0,9}|0)(?:\.\d+)?\s?(?:${alt(COUNTERS)})?${RANGE}(?:[1-9][\d,]{0,9}|0)(?:\.\d+)?\s?${COUNTER}`, (m) => {
    const [a = "", b = ""] = m[0].match(/\d[\d,]*/g) ?? [];
    return !idCounted(m[0]) && !servicePhoneRange(a, b) && !multiplierTail(m);
  });
  // 금액 — 세 자리 쉼표(단위 없으면 9자리까지 · 원 · ₩ 가 붙으면 12자리까지 — 쉼표로 끊은 계좌 번호는 지키지 않는다) · 원이 붙은 수(10자리까지) · 3만 5천원
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[₩$€¥£]\s?)?(?:[1-9]\d{0,2}|0)(?:,\d{3})+(?:\.\d+)?(?:\s?${MONEY_UNIT})?(?![\d]|[.,\-]\d)`, (m) => {
    const digits = m[0].replace(/\D/g, "").length;
    return digits <= (/[₩$€¥£]|원|won|krw/i.test(m[0]) ? 12 : 9);
  });
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[₩$€¥£]\s?)?(?:[1-9]\d{0,9}|0)(?:\.\d+)?\s?${MONEY_UNIT}`);
  keep(String.raw`(?<![\d,.\-A-Za-z_])[₩$€¥£]\s?(?:[1-9]\d{0,9}|0)(?:\.\d+)?(?![\d])`);
  keep(String.raw`(?<![\d,.\-A-Za-z_])(?:[1-9]\d{0,3}\s?(?:억|천만|백만|십만|만|천|백)\s?)+(?:[1-9]\d{0,3}\s?)?원?`, (m) => /[억만천백]/.test(m[0]));
  // 수 + 단위 하나(30명 · 2개 · 15% · 2층 · 11호 · 3박) — 세 자리 넘는 '호'는 호수(주소)일 수 있어 동 · 호 차례가 보고, '번'이 붙은 일곱 자리 넘는 수는 번호
  //   곱하기 꼬리(8843x2)는 값으로 굳히지 않고 번호 덩어리 차례가 본다
  keep(String.raw`${START}${VALUE_NUMBER}\s?${COUNTER}`, (m) => !/\d{3,}\s?호/.test(m[0]) && !idCounted(m[0]) && !multiplierTail(m));
  return count;
}

/*
 * ---- 주문 · 예약 번호(남김) — 숫자 먼저(가리기 숙제 2026-12-21) ----
 * 주문 번호 규칙을 사례마다 고치면(대조 11 · 12차) 고칠 때마다 다른 번호가 새서, 차례를 한 규칙으로 정한다:
 *   전화 · 계좌 · 카드 꼴 덩어리(contactOf)가 먼저 번호이고, 주문 번호 규칙은 그 덩어리와 겹치는 낱말을 남기지 못한다.
 *   ① 이름표 길(주문번호 · 예약번호 · 운송장 …) — 이름표 바로 뒤 한 번호만. 아이디 규칙보다 먼저 본다(이름표가 가장 센 근거다)
 *   ② 주문 말 길(주문했어요 A-20261220-3) — 아이디 규칙과 '숫자 먼저' 뒤에 본다(아이디 한가운데를 잘라 가지 않는다 · 번호 꼴은 이미 가려져 있다)
 * 초안 검사(strict)는 주문 번호를 남기지 않는다 — 가린 손님 글에 남은 번호만 되받게 둔다(약속 D4)
 */
function claimOrderLabels(c: Claims, contacts: ReadonlyArray<Cluster>) {
  const view = c.view;
  c.each(ORDER_NUMBER.source, ORDER_NUMBER.flags, "keep", (m) => {
    const at = m.indices?.[1];
    if (!at) return null;
    const start = at[0];
    let end = at[1];
    // 빈칸으로 나눈 운송장 꼴(6012 3456 7890) — 숫자만 · 같은 길이 무리 · 모두 열네 자리까지일 때만 한 번호다(카드 네 무리 · 뒤에 온 계좌는 다른 번호)
    if (/^\d+$/.test(m[1])) {
      const more = new RegExp(String.raw`^(?:[ \t]\d{${m[1].length}}(?![\dA-Za-z]|[-./]\d)){1,3}`).exec(view.slice(end, end + 64));
      if (more && (m[1].length + more[0].replace(/\D/g, "").length) <= 14) end += more[0].length;
    }
    const digits = view.slice(start, end).replace(/\D/g, "");
    // 01X 로 시작하는 수는 이름표가 붙어도 휴대폰 번호 쪽이다(덜 적은 번호 포함). 주문 번호는 스무 자리까지다 — 그보다 긴 숫자는 번호 규칙이 본다
    if (digits.length < 5 || digits.length > 20 || /^01[016789]/.test(digits)) return null;
    if (contacts.some((cluster) => cluster.start < end && start < cluster.end)) return null;
    return { start, end };
  });
}
function claimOrderWords(c: Claims) {
  // 같은 마디에 주문 · 예약 말(앞뒤 어디든: 주문했어요 · 예약했는데 · 주문건)이 있고 영문 앞글자가 붙은 번호(ORD- · A- · R20261222-5)
  c.each(ORDER_PREFIXED.source, ORDER_PREFIXED.flags, "keep", (m) => {
    // 01 로 시작해도 주문 번호다(R0191234 — 대조 9차 권함 9). 열 자리 넘는 휴대폰 꼴은 '숫자 먼저'가 이미 번호로 차지했다
    if (m[0].replace(/\D/g, "").length < 5) return null;
    const clauseStart = Math.max(c.text.lastIndexOf("\n", m.index), ...[".", "!", "?"].map((mark) => c.text.lastIndexOf(mark, m.index - 1)));
    const nextStop = c.text.slice(m.index + m[0].length).search(/[\n.!?]/);
    const clause = c.text.slice(clauseStart + 1, nextStop < 0 ? undefined : m.index + m[0].length + nextStop);
    return ORDER_WORD.test(clause) ? { start: m.index, end: m.index + m[0].length } : null;
  });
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
const PLATE_NOT_COUNT = new RegExp(String.raw`^\s?(?:번(?![지째])|분(?![가-힣])|차량|자동차|주차|출차|입차|세차|정비|견인|차(?:${JOSA_ALT}|좀)*(?![가-힣]))`, "u");
function claimPlates(c: Claims) {
  c.each(String.raw`(?<!\d)\d{2,3}\s?[-·]?\s?([${PLATE_CHAR}])\s?[-·]?\s?\d{4}(?!\d)`, "gu", "plate", (m) => {
    const end = m.index + m[0].length;
    // 뒤의 '차'는 조사가 무엇이든 차 이야기다(34나 5678 차예요 · 차로) — 수량 단위(1000원)만 차 번호가 아니다
    if (followedByCounter(c.text, end) && !PLATE_NOT_COUNT.test(c.text.slice(end, end + 8))) return null;
    return !COUNTER_PLATE_CHARS.includes(m[1]) || VEHICLE.test(c.text.slice(Math.max(0, m.index - 24), end + 12));
  });
  c.each(String.raw`(?:${REGIONS})\s?(?:[가-힣]{1,3}\s?)?(?:\d{1,2}\s?)?[${PLATE_CHAR}]\s?[-·]?\s?\d{4}(?!\d)`, "gu", "plate", (m) => {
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
/** 번호 바로 앞까지 이어진 영문 낱말 머리(서른 자까지) — 번호가 붙어 서른 자를 넘긴 낱말(dalbit_bakery_official_fan-010-5512-8843)은 LATIN_TOKEN 이 읽지 못한다 */
const LATIN_HEAD_BEFORE = /(?<![A-Za-z0-9._-])[A-Za-z][A-Za-z0-9._-]{1,29}$/;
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
/** '아이디 · 계정 · id'라고 적고 바로 댄 자리(라인 아이디 moon42 · 카카오톡 id: cake) — 문장이 끊기면(계정. …) 아니다 */
const NAMED_ID_GAP = new RegExp(String.raw`^\s?${ID_WORD}${TOPIC}?\s?(?:[:=：]\s?)?$`, "iu");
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

/** 모델명 뒤 흔한 이름씨(흔한 낱말 표 data/cs-reply/lead-words.json + 수리 · 디자인 같은 일 말) */
const MODEL_NOUN_AFTER = new RegExp(String.raw`^[ \t]?(?:${alt([...leadWords.nouns.filter((word) => /^[가-힣]{2,}$/.test(word)), "수리", "디자인", "모델", "사이즈", "견적", "버전", "스타일", "색상", "컬러", "도안", "시안", "케이스", "부품", "교체", "세트"])})`, "u");
/**
 * 아이디 규칙은 번호 덩어리를 자르지 않는다(숫자 먼저) — 전화 · 계좌 꼴이 아이디 낱말 안에서 시작해 낱말 끝을 넘어 이어지면(jiwoo_kim010 5512 8843 · kim010\n5512\n8843)
 *   아이디는 번호 앞까지다. 돌려주는 값은 아이디의 끝 자리이고, 번호 앞에 아이디로 볼 글자가 없으면 -1
 */
function idEndBefore(view: string, contacts: ReadonlyArray<Cluster>, start: number, end: number): number {
  const cut = contacts.find((cluster) => cluster.start > start && cluster.start < end && cluster.end > end);
  if (!cut) return end;
  const head = view.slice(start, cut.start).replace(/[._\-\s]+$/u, "");
  return head.length >= 2 && /[A-Za-z가-힣]/u.test(head) ? start + head.length : -1;
}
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
  // 아이디 규칙들이 같이 쓰는 번호 덩어리(전화 · 계좌 · 카드 꼴) — 아이디는 번호를 자르지 않는다
  const contacts = contactClusters(c);
  // @아이디(@ 뒤 한 칸까지 · 한글 아이디 포함) — 영문이 들었거나 한글로 시작해야 한다(@1500원 은 단가)
  c.each(String.raw`(?<![A-Za-z0-9._%+\-@])@\s?([A-Za-z0-9가-힣._]{2,30})`, "gu", "id", (m) => {
    const body = m[1].replace(/[._]+$/, "");
    if (body.length < 2 || (!/[A-Za-z]/.test(body) && !/^[가-힣]/.test(body))) return null;
    const start = m.index, end = idEndBefore(c.view, contacts, start, start + m[0].length - (m[1].length - body.length));
    return end > start + 1 ? { start, end, extra: { platform: platformNear(start, end) } } : null;
  });
  // 위챗 아이디(wxid_…)는 이름표가 없어도
  c.each(String.raw`(?<![A-Za-z0-9_])wxid_[A-Za-z0-9_-]{3,30}`, "gi", "id", (m) => ({ start: m.index, end: m.index + m[0].length, extra: { platform: "wechat" } }));
  // 영문 낱말 — 이름표 오른쪽 묶음 · 괄호 속 이름표(scam99(카톡 아이디)) · 같은 문장 24자 안 · 이름표 없이 '검색 · 추가'
  const now = c.view;
  const words: Array<{ start: number; raw: string }> = [];
  for (const m of now.matchAll(LATIN_TOKEN)) words.push({ start: m.index ?? 0, raw: m[0] });
  // 번호가 붙어 서른 자를 넘긴 낱말은 위에서 읽히지 않는다 — 번호 앞 머리가 서른 자 안이면 번호 끝까지를 한 낱말로 읽는다(아이디인지는 아래에서 같은 규칙으로 본다)
  for (const cluster of contacts) {
    const head = LATIN_HEAD_BEFORE.exec(now.slice(Math.max(0, cluster.start - 31), cluster.start));
    if (!head) continue;
    const start = cluster.start - head[0].length;
    if (words.some((word) => word.start <= start && start < word.start + word.raw.length)) continue;
    words.push({ start, raw: now.slice(start, cluster.start) + (/^[A-Za-z0-9._-]+/.exec(now.slice(cluster.start, cluster.end))?.[0] ?? "") });
  }
  words.sort((a, b) => a.start - b.start);
  for (const word of words) {
    const token = word.raw.replace(/[._-]+$/, "");
    const start = word.start, end = start + token.length;
    // 번호 덩어리 한가운데서 시작한 낱말은 아이디가 아니라 번호의 조각이다
    if (contacts.some((cluster) => cluster.start <= start && cluster.end > end)) continue;
    // 낱말 안에서 시작하는 번호(dalbit_blue899-1588-1440 · jiwoo_kim010 5512 8843)
    const inner = contacts.find((cluster) => cluster.start > start && cluster.start < end);
    if (token.length < 3 || !/[A-Za-z]/.test(token) || NOT_ID.has(token.toLowerCase()) || LABEL_PLATFORM.has(token.toLowerCase()) || !c.free(start, end)) continue;
    // 영어 문장 속 낱말(the 2pm class · Dalbit Bakery) — 한 칸 옆이 이름표 · 묶는 말이 아닌 영어 낱말이면 아이디가 아니다
    const prevWord = /([A-Za-z][A-Za-z']*) $/.exec(now.slice(Math.max(0, start - 20), start))?.[1];
    //   옆 낱말이 숫자에 붙은 앞글자(KB1234… · A-1588… · Kim010-…)면 영어 낱말이 아니다 — 그 옆 아이디를 놓치지 않는다
    const nextWord = /^ ([A-Za-z][A-Za-z']*)(?![A-Za-z0-9_]|[-.]\d)/.exec(now.slice(end, end + 40))?.[1];
    if (prevWord && !LABEL_PLATFORM.has(prevWord.toLowerCase()) && !EN_BINDING.has(prevWord.toLowerCase())) continue;
    if (nextWord && !LABEL_PLATFORM.has(nextWord.toLowerCase())) continue;
    const after = now.slice(end, end + 24);
    const ends = FOLLOW_END.test(after), particle = FOLLOW_PARTICLE.test(after), verb = FOLLOW_VERB.test(after);
    const shaped = idShaped(token);
    let platform: string | null = null, named = false;
    const left = labels.filter((label) => label.end <= start && start - label.end <= 30).pop();
    if (left) {
      const gap = now.slice(left.end, start);
      // '아이디 · 계정 · id'라고 적고 바로 댄 낱말(라인 아이디 moon42 예약 확인)
      named = ID_LABEL_WORDS.has(left.word) ? /^\s?(?:[:=：]\s?)?$/.test(gap) : NAMED_ID_GAP.test(gap);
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
      // 번호를 품은 낱말(dalbit_blue899-1588-1440)은 이름표 옆 창에서 시작하면 된다 — 번호가 붙어 길어졌다고 아이디가 아니게 되지 않는다.
      //   글자로 시작하는 낱말만이다 — 숫자로 시작하는 머리(21758x02-… 의 21758x)는 수에 붙은 단위 · 곱하기 꼬리라 낱말이 통째로 창에 들어야 한다
      const headed = inner !== undefined && /^[A-Za-z]/.test(token);
      const near = labels.find((label) => {
        const { left: [from], right: [, to] } = windowAround(now, label.start, label.end);
        return start >= from && (headed ? start : end) <= to;
      });
      const lower = token === token.toLowerCase();
      // 뒤에 흔한 이름씨가 붙은 모델명(gram15 수리 · xmas2 디자인)은 메신저 이름표 근처여도 아이디가 아니다
      //   일곱 자리 넘는 숫자 · 전화번호 꼴이 든 낱말(kim_park18994820 예약 · blue89-1588-1440 예약)은 모델명이 아니다 — 번호를 품은 아이디다
      //   '아이디'라고 적고 바로 댄 낱말도 모델명이 아니다
      const modelName = MODEL_NOUN_AFTER.test(after) && !named && !/\d{7}/.test(token) && !contacts.some((cluster) => cluster.start < end && start < cluster.end);
      if (near && !modelName && ((shaped && (ends || particle || verb)) || FOLLOW_STRONG_VERB.test(after) || (shaped && lower && token.length >= 4))) platform = near.platform;
    }
    if (!platform && shaped && /^\s?(?:을|를|으로|로)?\s?(?:검색|추가|친추|친구\s?추가)/.test(after)) platform = "?";
    const stop = platform ? idEndBefore(now, contacts, start, end) : -1;
    if (platform && stop > start) c.claim(start, stop, "id", { platform: platform === "?" ? platformNear(start, end) : platform });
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
    const stop = idEndBefore(now, contacts, start, start + value.length);
    if (stop > start) c.claim(start, stop, "id", { platform: label.platform });
  }
  if (c.strict) claimChannelNames(c, labels, platformNear);
  else { claimMailNear(c); claimNicknames(c, labels, contacts); }
}

/** 메일 회사 말 · 메일 이름표(약속 G2) — 같은 마디 12자 안의 아이디 모양 낱말(네이버 minsu88 · 지메일은 hong1234 · 메일: hong1234 (네이버))은 메일 앞말이다 */
const MAIL_WORD = new RegExp(String.raw`(?:${alt([...Object.keys(KO_MAIL_HOST).filter((word) => word !== "카카오" && word !== "다음"), "다음 메일", "다음메일", "카카오 메일", "카카오메일", "이메일", "메일"])})|(?<![A-Za-z])(?:${KNOWN_MAIL_ALT}|e-?mail|mail)(?![A-Za-z])`, "giu");
function claimMailNear(c: Claims) {
  const view = c.view;
  const words = [...view.matchAll(MAIL_WORD)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
  if (!words.length) return;
  for (const m of view.matchAll(LATIN_TOKEN)) {
    const token = m[0].replace(/[._-]+$/, "");
    const start = m.index ?? 0, end = start + token.length;
    if (!idShaped(token) || NOT_ID.has(token.toLowerCase()) || !c.free(start, end)) continue;
    const near = words.some((word) => {
      const between = word.end <= start ? view.slice(word.end, start) : word.start >= end ? view.slice(end, word.start) : "";
      return between.length <= 12 && !/[.!?\n]/.test(between.replace(/\.(?=[A-Za-z0-9])/g, ""));
    });
    if (near) c.claim(start, end, "mail");
  }
}

/**
 * 아이디 이름표 뒤 낱말(약속 G2) — 글자 종류와 상관없이(한글 별명 · 영문 · 숫자): 카톡아이디는 민수짱 입니다 · 당근 닉네임 망원동불주먹 · 제 인스타는 민수빵집 이에요.
 *   아이디 · 닉네임 · 계정 같은 이름표는 바로 뒤 낱말, 플랫폼 이름표(카톡 · 인스타)는 '은 · 는 · 이 · 가 · :'로 묶을 때만.
 *   낱말 뒤는 끝 · 문장 부호 · 조사 · '이다' 꼴만 와야 한다(닉네임 각인 되나요 · 인스타는 처음이에요는 아니다 — 흔한 말 표 NOT_NICKNAME)
 */
const NICK_LABELS = new Set(["아이디", "아디", "계정명", "계정", "닉네임", "닉", "핸들", "id", "채널명"]);
const NICK_TAIL = new RegExp(String.raw`^(?:${alt([...JOSA_ENDINGS, "고", "입니당", "이에여", "예여", "이에용", "예용"])})?(?=$|[^가-힣A-Za-z0-9])`, "u");
const NAME_COPULA_WORDS = ["이에요", "예요", "에요", "입니다", "이고요", "이고", "이구요", "이구", "인데요", "인데", "이며", "이라고", "라고", "이라서", "라서", "이라", "라", "이었어요", "였어요", "이었습니다", "였습니다", "이거든요", "거든요", "이요", "요", "이야", "야", "임", "이죠", "죠", "이네요", "네요", "이니까", "님", "씨", "께서"];
/** 아이디 뒤 띄어 쓴 '이다' 꼴 · 조사 — 이름 말끝 표(NAME_COPULA_WORDS)에서 만든다(수진이 에요 · 빵순이 예여) */
const NICK_AFTER = new RegExp(String.raw`^(?:[ \t]*(?:$|\n|[\p{P}\p{S}])|[ \t]+(?:${alt([...NAME_COPULA_WORDS, "에여", "이에여", "예여", "입니당", "으로", "로", "인데"])})(?![가-힣]))`, "u");
/** 아이디 자리의 술어(몰라요 · 까먹었어요 · 잠겼어요 · 넣어주세요 · 빨라요) — 아이디가 아니다 */
const NICK_PREDICATE = /(?:어요|아요|워요|라요|래요|세요|해요|돼요|나요|가요|까요|네요|죠|어|아|다|니다|습니다|ㅂ니다|겠어요|봐요|줘요)$/u;
const NOT_NICKNAME = /^(?:없|모르|모름|뭐|어디|어떻|채널|아이디|계정|추가|검색|연락|문의|친구|처음|괜찮|안|비공개|공개|같|동일|아직|따로|나중|저|제|내|본인|이름|각인|변경|삭제|탈퇴|만들|있|잊|기억|확인|알려|보내|남겨|적어|바뀌|바꿨|바꿀|오픈|개설|운영|팔로우|디엠|메시지|보고|보시|봤|통해|하나|두|여러|새|예전|옛|원래|지금|요즘|잘|자주|매일|가게|매장|공식|사진|게시|글|댓글|좋아요|후기|리뷰|프로필|링크|주소|번호|전화|문자|톡|이거|그거|저거|여기|거기|위|아래|다음|이번|오늘|내일)/;
function claimNicknames(c: Claims, labels: ReadonlyArray<{ start: number; end: number; word: string; platform: string }>, contacts: ReadonlyArray<Cluster>) {
  const view = c.view;
  // 별명 낱말 안에서 번호가 시작해 낱말 끝을 넘어 이어지면 별명은 번호 앞까지다(아이디 kim010\n5512\n8843)
  const claimNick = (start: number, end: number, platform: string) => { const stop = idEndBefore(view, contacts, start, end); if (stop > start) c.claim(start, stop, "id", { platform }); };
  labels.forEach((label, i) => {
    const next = labels[i + 1];
    if (next && next.start - label.end <= 2) return;
    // 이름표에 붙여 쓴 '아이디 · 닉네임'(카톡아이디는)도 아이디 이름표다
    const bind = /^(?:[ \t]?(아이디|아디|닉네임|계정명|계정|id))?[ \t]?(?:(은|는|이|가)[ \t]?)?(?:([:：=])[ \t]?)?['"“‘「『(]?[ \t]?/iu.exec(view.slice(label.end));
    const nick = NICK_LABELS.has(label.word) || Boolean(bind?.[1]);
    // 플랫폼 이름표는 '은 · 는 · :'로 묶을 때만(카톡이 빨라요 · 인스타가 최고예요는 아이디가 아니다)
    if (!bind || (!nick && !(bind[2] === "은" || bind[2] === "는") && !bind[3])) return;
    const start = label.end + bind[0].length;
    const word = /^[가-힣A-Za-z0-9._]{2,20}/u.exec(view.slice(start))?.[0]?.replace(/[._]+$/u, "");
    if (!word || word.length < 2 || /^\d/.test(word) || !c.free(start, start + word.length)) return;
    if (/[가-힣]$/.test(word) && NICK_PREDICATE.test(word)) return;
    // 띄어 쓴 '이다' 꼴이 뒤따르면 낱말 통째로(수진이 에요)
    if (/^[ \t]+[가-힣]/.test(view.slice(start + word.length)) && NICK_AFTER.test(view.slice(start + word.length)) && !NOT_NICKNAME.test(word)) { claimNick(start, start + word.length, label.platform); return; }
    // 낱말을 이름(앞)과 말끝(뒤)으로 — 가장 긴 이름부터, 말끝이 조사 · '이다' 꼴이거나 없을 때
    for (let n = 2; n <= word.length; n++) {
      const stem = word.slice(0, n), tail = word.slice(n);
      if (!NICK_TAIL.test(tail) || (tail && NICK_TAIL.exec(tail)?.[0] !== tail)) continue;
      if (NOT_NICKNAME.test(stem) || (NOT_CHANNEL_END.test(stem) && /[가-힣]$/.test(stem))) break;
      if (!NICK_AFTER.test(view.slice(start + word.length)) && tail === "") break;
      if (tail && !/^(?:[ \t]*(?:$|\n|[\p{P}\p{S}])|[ \t]+)/u.test(view.slice(start + word.length))) break;
      if (tail && /^[ \t]+[가-힣]/.test(view.slice(start + word.length)) && !NICK_AFTER.test(view.slice(start + word.length))) break;
      claimNick(start, start + n, label.platform);
      break;
    }
  });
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
/** 생년월일 날짜 — 두 자리 · 네 자리 해 + 월 + 일(점 · 줄표 · 빗금 · 년월일) · 여섯 · 여덟 자리 */
const BIRTH_DATE = String.raw`(?:(?:19|20)?\d{2}\s?[.\-/]\s?(?:0?[1-9]|1[0-2])\s?[.\-/]\s?(?:0?[1-9]|[12]\d|3[01])\.?|(?:19|20)?\d{2}\s?년\s?(?:0?[1-9]|1[0-2])\s?월\s?(?:0?[1-9]|[12]\d|3[01])\s?일|(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))`;
/** 누르는 말(1234 눌러주세요 · 1234번 누르세요) */
const PRESS = /^\s?(?:번\s?)?(?:을|를|으로|로)?\s?(?:눌러|누르|입력|치면|치고|쳐|찍)/;
function claimSecrets(c: Claims) {
  // #1234* · 1234# · *1234* — 현관 · 출입 번호를 누르는 모양
  c.each(String.raw`(?<![\w#*])(?:[#*]\s?\d{3,8}\s?[#*]|\d{3,8}\s?[#*])(?![\w])`, "g", "secret");
  const group1 = (m: RegExpExecArray): Pick => { const at = m.indices?.[1]; return at ? { start: at[0], end: at[1] } : null; };
  // 카드 유효기간(유효기간 12/27 · 2027/12) — 날짜 값보다 먼저
  c.each(String.raw`(?:유효\s?기간|만료\s?일|exp(?:iry)?\.?)\s?(?:은|는|:|：)?\s?((?:0?[1-9]|1[0-2])\s?[/.\-]\s?(?:20)?\d{2}|(?:20)?\d{2}\s?[/.\-년]\s?(?:0?[1-9]|1[0-2])\s?월?)(?!\d)`, "giud", "secret", group1);
  // 생년월일(생년월일 1990.01.01 · 900101) — 생일 날짜(12월 24일)는 주문 날짜라 남긴다
  //   생년월일의 모든 모양(약속 G1): 이름표 뒤 두 자리 · 네 자리 해 날짜(90.01.01 · 1990년 1월 1일 · 900101), 날짜 + '생'(1990년 1월 1일생 · 900101생 · 3월 2일생인데).
  //   '생일' 이름표는 날 받는 날(생일 케이크 2026.12.24 픽업)과 겹쳐 지난 해(19xx · 200x · 201x)만
  c.each(String.raw`(?:생년\s?월일|출생일|생년|출생)\s?(?:은|는|이|:|：)?\s?(${BIRTH_DATE})(?!\d)`, "giud", "secret", group1);
  c.each(String.raw`생일\s?(?:은|는|이|:|：)?\s?((?:19\d{2}|20[01]\d)\s?[.\-/년]\s?(?:0?[1-9]|1[0-2])\s?[.\-/월]\s?(?:0?[1-9]|[12]\d|3[01])\s?일?|(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?!\d)`, "giud", "secret", group1);
  c.each(String.raw`(?<!\d)(${BIRTH_DATE}|(?:1[0-2]|0?[1-9])\s?월\s?(?:3[01]|[12]\d|0?[1-9])\s?일)\s?생(?=$|[^가-힣]|(?:이에요|이예요|이고요|이고|이구요|인데요|인데|이라서|이라|입니다|이요|이며|이니까|이세요|이신데|이에여|임)(?![가-힣]))`, "giud", "secret", group1);
  // 카드 · 전화 · 계좌 끝자리(카드 끝자리 3456)
  c.each(String.raw`(?:카드|폰|휴대폰|핸드폰|전화|전화번호|번호|계좌)\s?(?:번호\s?)?(?:의\s?)?(?:끝\s?자리|뒷\s?자리|뒤\s?(?:4|네)\s?자리|마지막\s?(?:4|네)\s?자리)\s?(?:는|은|가|이|:|：)?\s?(\d{4})(?!\d)`, "giud", "secret", group1);
  //   끝자리 이름표의 모든 꼴(약속 G1) — 위치 말(끝 · 뒷 · 뒤 · 마지막) × (번호 · 자리 · N자리 · 네 자리), 빈칸 자유, 같은 문장 12자 안의 네 자리 수
  c.each(String.raw`(?:끝|뒷|뒤|마지막)\s?(?:번호|자리|[1-9]\s?자리|네\s?자리)(?:\s?(?:는|은|가|이|:|：))?[^\n.!?\d]{0,12}?(?<!\d)(\d{4})(?!\d)`, "giud", "secret", group1);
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
/**
 * 주소 앞말 표 한 곳(약속 G3) — 주소 · 배송지 · 사는 곳 · 저희 집, '(배달 · 배송 · 택배)? + (받을 · 받는 · 보낼 · 보내는 · 갈 · 이사 갈 · 오실) 곳'.
 *   도로명 판정(placeContext)과 세 자리 호수 판정(UNIT_PLACE_BEFORE)이 같이 쓴다
 */
const PLACE_WORD_SOURCE = String.raw`(?:주소지?|배송지|배달지|수령지|도로명|지번|위치|사는\s?곳|저희\s?집|우리\s?집|(?:배달|배송|택배|퀵|반찬|물건|케이크|상품)?\s?(?:받을|받는|받으실|보낼|보내는|보내실|갈|가실|이사\s?갈|오실|올|배달할|배송할)\s?(?:곳|데|집|주소))`;
const PLACE_WORD = new RegExp(PLACE_WORD_SOURCE, "u");
const placeContext = (text: string, start: number) => { const before = text.slice(Math.max(0, start - 24), start); return AREA_UPPER.test(before) || PLACE_WORD.test(before); };
/** 번지 · 건물 번호 뒤 동 · 층 · 호(월드컵로 12 101동 1203호 · 망원동 123 201호) — 있으면 주소로 같이 가린다 */
const UNIT_TAIL = String.raw`(?:\s?\d{1,4}\s?동)?(?:\s?\d{1,3}\s?층)?(?:\s?\d{1,5}\s?(?:호실|호))?`;
/** 건물 번호 뒤 건물 이름(152 빌딩 · 123 한빛빌딩 5층) — 짧은 건물 말(빌 · 뷰 · 파크)이 다른 낱말의 첫머리(빌려 · 뷰티)면 아니다 */
const BUILDING_AFTER = new RegExp(String.raw`^\s?(?:[가-힣A-Za-z0-9]{1,10}\s?)?(?:${BUILDINGS})(?:(?![가-힣])|(?=(?:에서|에|으로|로|이에요|예요|입니다|이고|이요|요|이|가|은|는)(?![가-힣])))`, "u");
/** 건물 번호 뒤 찾아오는 말(으로 보내주세요 · 로 배달 · 로 와 주세요 · 인데요 배달 되나요) */
const VISIT_AFTER = /^\s?(?:이에요|예요|인데요|인데|이고요|이고|입니다|이요|요)?\s?(?:으로|로|에|에서|까지|쪽으로|쪽)?\s?(?:보내|배달|배송|와\s?주|오시|오세요|방문|도착|찾아오|가져다|갖다|픽업|퀵)/u;
/** 시군구 이름에서 구 · 시 · 군을 뗀 말(마포 · 강남 · 고양) — 도로명 바로 앞에 오면 윗 지역이다(마포 양화로 45) */
const UPPER_STEM_BEFORE = new RegExp(String.raw`(?<![가-힣])(?:${alt(regionTable.sigungu.map((name) => name.replace(/[구시군]$/, "")).filter((stem) => stem.length >= 2))})\s?$`, "u");
/** 도로명 번호 뒤 같은 마디의 층 · 호 · 지하(건물 이름 · 쉼표 · 괄호를 두 번까지 건넌다) */
const ROAD_UNIT = String.raw`(?:지하\s?)?(?:[A-Za-z]?\d{1,5}\s?(?:동|층|호실|호)(?![가-힣])|[A-Za-z]?\d{1,5}\s?(?:동|층|호실|호)(?=(?:으로|로|에|이에요|예요|입니다|이고|이요|요|까지|은|는|이|가|을|를)(?![가-힣]))|[Bb]\d{1,2}(?![\dA-Za-z]))`;
const ROAD_CHAIN = new RegExp(String.raw`^(?:[ \t]?,?[ \t]?(?:\([^)\n]{1,15}\)|[가-힣A-Za-z]{2,15}(?![가-힣A-Za-z])))?(?:[ \t]?,?[ \t]?(?:\([^)\n]{1,15}\)|[가-힣A-Za-z]{2,15}(?![가-힣A-Za-z])))?[ \t]?,?[ \t]?${ROAD_UNIT}(?:[ \t]?,?[ \t]?${ROAD_UNIT})*`, "u");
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
  // 호수는 건물 이름 표 없이(약속 G3) — 네 자리 넘는 호수 · B(지하) 호수는 어디서든, 세 자리 호수는 주소 말(주소 · 배송지 · 동 · 길 · 건물 · 지하)이 앞에 있거나
  //   배달 말(문 앞 · 배달 · 보내 · 놔 · 퀵)이 뒤에 올 때(펜션 101호 예약 · 201호 스튜디오 대관 · 3층 312호 매장은 가게의 방이라 남긴다)
  c.each(String.raw`(?<![\dA-Za-z\-])\d{4,5}\s?(?:호실|호)(?!선)`, "gu", "address");
  c.each(String.raw`(?<![\dA-Za-z\-])[Bb]\d{1,4}\s?(?:호실|호)`, "gu", "address");
  c.each(String.raw`(?<![\dA-Za-z\-])\d{3}\s?(?:호실|호)(?!선)`, "gu", "address", (m) => {
    const end = m.index + m[0].length;
    const before = c.text.slice(Math.max(0, m.index - 30), m.index).split(/[.!?\n]/).pop() ?? "";
    return UNIT_PLACE_BEFORE.test(before) || DELIVERY_AFTER.test(c.text.slice(end, end + 24));
  });
}
/** 세 자리 호수 앞 주소 말 — 주소 앞말 · 윗 지역 · 동 번호 · 길 · 건물 이름 표 · 지하 */
const UNIT_PLACE_BEFORE = new RegExp(String.raw`(?:${PLACE_WORD_SOURCE}|\d\s?동|[가-힣](?:로|길)\s?\d|지하|(?:${BUILDINGS})|(?:배달|배송|택배|퀵)(?:\s?(?:은|는|이|가|을|를|으로|로|해|해서|해\s?주|부탁|요청|주소))?)`, "u");
/** 호수 뒤 배달 말(1203호 문 앞에 · 302호로 배송 · 502 호 문 앞에 둬 주세요) */
const DELIVERY_AFTER = /^\s?(?:으로|로|에|에다|에서|까지|쪽|쪽으로)?\s?(?:문\s?앞|앞에|앞으로|보내|배달|배송|놔|놓아|둬|두고|두세요|퀵|택배|도착|와\s?주|오시|가져다|갖다|올려|맡겨)/u;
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
    // 같은 마디 안에서 건물 이름 · 쉼표 · 괄호를 건너 이어지는 층 · 호 · 지하(약속 G3: 양화로 45 메세나폴리스 1203호 · 독막로 3길 12-5 (서교동) 101호) — 한 덩어리로 가린다
    const chain = ROAD_CHAIN.exec(c.text.slice(m.index + m[0].length, m.index + m[0].length + 48));
    const end = m.index + m[0].length + (chain?.[0].length ?? 0);
    const units = /[동층호]/.test(m[5] ?? "") || Boolean(chain);
    // 붙여 쓴 도로명 번호(테헤란로152 · 올림픽로300) — 두 글자 넘는 길 이름 + 두 자리 넘는 번호
    const glued = !/\s/.test(m[0].slice(m[1].length, m[1].length + 1)) && m[2].length >= 2 && m[1].replace(/(?:대로|로|길)$/, "").length >= 2 && !NOT_ROAD.has(m[1]);
    if (!units && (!addressTailOk(c.text, end) || /^[가동]/.test(c.text.slice(end, end + 1)))) return null;
    const tail = c.text.slice(end, end + 24);
    const stem = m[1].replace(/(?:대로|로|길)$/, "");
    const building = BUILDING_AFTER.test(tail);
    const visit = stem.length >= 2 && (m[2].length >= 2 || Boolean(m[3])) && VISIT_AFTER.test(tail);
    // 주소 모양 — 두 글자 넘는 길 이름 + N-N(동교로 212-5) · '12, 3층'(월드컵로 12, 3층) · 바로 앞 시군구(마포 양화로 45)
    const roadLike = stem.length >= 2 && !NOT_ROAD.has(m[1]);
    const shape = roadLike && (Boolean(m[3]) || (m[2].length >= 2 && /^,\s?\d{1,3}\s?층/.test(tail)) || UPPER_STEM_BEFORE.test(c.text.slice(Math.max(0, m.index - 10), m.index)));
    if (!m[4] && !units && !glued && !/\d/.test(m[1]) && !placeContext(c.text, m.index) && !building && !visit && !shape) return null;
    return { start: m.index + m[1].length + m[0].slice(m[1].length).search(/\d/), end };
  });
  // 로마자 주소(152, Teheran-ro · Teheran-ro 152 · Yeoksam-dong 123-4)
  c.each(String.raw`(?<![\w-])\d{1,4}(?:-\d{1,4})?,?\s?[A-Z][A-Za-z]+-(?:ro|gil|daero)\b|\b[A-Z][A-Za-z]+-(?:ro|gil|daero|dong|ri)\s?\d{1,4}(?:-\d{1,4})?(?![\w-])`, "g", "address");
}

/* ---- 번호 덩어리 ---- */
/** lineJoined — 0 으로 시작하지 않는 덩어리가 줄바꿈을 넘어 이어졌다(계좌 110-123\n456789 · 카드 네 줄). 이런 덩어리는 열 자리를 넘어야 번호다 */
type Cluster = { start: number; end: number; groups: NumberGroup[]; seps: string[]; lineJoined?: boolean };
/** 숫자 무리 — 아라비아 숫자(사본) · 한글로 읽은 숫자(공일공 · 섞어 쓴 12삼사). 한글만인 무리는 세 글자 넘게, 낱말 첫머리에서 */
function readGroup(view: string, at: number, minKo = 3): NumberGroup | null {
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
    // 이어지는 조각(덩어리의 둘째 무리부터)은 한글 숫자 두 글자도 무리다(일이삼사오육 공일 이삼사오육칠의 '공일') — 낱말이 거기서 끝날 때만
    if (koCount >= 3 || /\d/.test(view.slice(at, i)) || (koCount >= minKo && !isHangul(view[i]))) return { start: at, end: i, digits };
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
/** 다 읽은 전화번호(010-1234-5678 · 02-123-4567 · 031-123-4567 · 070-1234-5678 · 080-123-4567 · 1588-1234) — 그 뒤에 붙은 조각(/2호 · /3개 · , 010-…)은 다른 덩어리다 */
const COMPLETE_PHONE = /^(?:01[016789]\d{7,8}|02\d{7,8}|0[3-6][1-5]\d{7,8}|070\d{8}|080\d{7,8}|050\d{8,9}|1[568]\d{6})$/;
/** 국내 번호의 머리 — COMPLETE_PHONE 갈래마다의 앞 두세 자리(01X · 02 · 0NN · 050 · 070 · 080 · 15 · 16 · 18) */
const PHONE_HEAD = /^(?:01[016789]|02|0[3-6][1-5]|0[578]0|1[568])/;
/** 더 읽으면 다 읽힌 전화번호가 될 수 있는가 — 세 자리를 읽고도 번호 머리가 아니면 더 읽지 않는다(82 0 82 0 … 같은 글에서 무리마다 열세 자리씩 읽어 보지 않는다). 나라 번호를 붙여 쓴 꼴(8210…)은 끝까지 읽어야 안다 */
function phonePossible(domestic: string): boolean { return domestic.length < 3 || PHONE_HEAD.test(domestic) || /^(?:00)?82/.test(domestic); }
/** 번호 자리(전화 · 계좌 · 카드)가 될 수 있는 가장 짧은 숫자 수 — COMPLETE_PHONE 에서 가장 짧은 대표번호(15xx · 16xx · 18xx + 네 자리). 계좌 · 카드는 이보다 길다 */
const SHORTEST_CONTACT = 8;
/** 나라 번호(82 · 0082)를 뗀 국내 번호 꼴 — 무리가 나뉘어 있으면(82-10-5512-8843) 어느 번호든, 붙여 썼으면(821055128843) 휴대폰만(82 로 시작하는 주문 번호와 가른다) */
function domesticPhone(digits: string[]): string {
  const joined = digits.join("");
  if (digits.length > 1 && /^(?:00)?82$/.test(digits[0])) return `0${joined.slice(digits[0].length).replace(/^0/, "")}`;
  const glued = /^(?:00)?82(10\d{8})$/.exec(joined);
  return glued ? `0${glued[1]}` : joined;
}
/** 그 무리만으로 전화번호의 머리(010 · 02 · 031 · 070 …)이거나 한 덩어리로 다 적은 0 으로 시작하는 번호인가 — 0106-1296-24 의 0106 은 계좌 토막이다 */
const headGroup = (digits: string) => /^(?:01[016789]|02|0[3-6][1-5]|0[78]0|050\d)$/.test(digits) || (/^0/.test(digits) && COMPLETE_PHONE.test(digits));
/** 이 무리에서 새 전화번호가 시작해 다 읽히는가(0 · 82 로 시작할 때, 줄 첫머리에서는 대표번호 15xx · 16xx · 18xx 도 읽어 본다) — 빈칸 · 줄바꿈 뒤에서 이렇게 시작하는 번호는 앞 덩어리에 붙지 않는다 */
function phoneStartsAt(view: string, first: NumberGroup, service = false): boolean {
  if (!/^(?:0|82$|0082$)/.test(first.digits) && !(service && /^1[568]\d\d(?:\d{4})?$/.test(first.digits))) return false;
  const digits = [first.digits];
  for (let end = first.end, total = first.digits.length; total <= 13;) {
    // 세 자리가 차야 번호 머리인지 알 수 있고, 여덟 자리가 차기 전에는 다 읽힌 번호일 수 없다
    if (total >= 3) {
      const domestic = domesticPhone(digits);
      if (!phonePossible(domestic)) return false;
      if (total >= SHORTEST_CONTACT && COMPLETE_PHONE.test(domestic)) return true;
    }
    const sepEnd = readSep(view, end, /^0\d/.test(first.digits) && total < 10);
    const next = sepEnd === end ? null : readGroup(view, sepEnd, 2);
    if (!next) return false;
    digits.push(next.digits); end = next.end; total += next.digits.length;
  }
  return false;
}
/**
 * 같은 줄의 빈칸 · 쉼표 · 빗금 뒤에서 전화번호가 시작할 때, 그 앞 토막이 다른 값인가 — 아니면 덩어리가 통째로 한 번호다(띄어 쓴 계좌 301 1588 1234 · 1002 02 123 4567).
 *   덩어리를 만들 때(numberClusters)와 번호 자리를 정할 때(phoneStart) 같은 답을 쓴다. 앞 토막을 떼면 끝 토막이 가게 번호와 같아 보여 초안 검사가 근거에 없는 계좌를 놓치고,
 *   가리기에서는 계좌의 앞자리가 남는다(대조 3차). 그래서 다른 값이라는 근거가 있을 때만 뗀다:
 *   - 초안 검사(strict)는 떼지 않는다 — 덩어리를 통째로 근거와 견준다(main 과 같다)
 *   - 주문 이름표 바로 뒤의 첫 번호는 주문 번호다(주문번호 1234 5678 010 5512 8843 · 예약번호 IBK-2026-0012 010 5512 8843) — 이름표가 가장 센 근거다
 *   - 그 밖에는 사이에 쉼표가 끼었을 때만 뗀다(1203, 010 5512 8843 — 계좌 말 · 은행 이름 바로 뒤의 351, 0106-1296-24 는 한 계좌라 떼지 않는다). 빈칸 · 줄표 · 점 · 빗금은 어떻게 섞어 적든 한 번호를 잇는 사이다 — 은행 이름이 번호와 떨어져 있거나 없는 계좌
 *     (농협 김민수 352 - 0234 - 5678 - 93)를 객실 번호 · 수량 뒤의 전화번호와 가를 수 없어, 근거를 늘려 떼는 대신 통째로 가린다(대조 4차)
 */
function headApart(text: string, strict: boolean, start: number, end: number, gap: string): boolean {
  if (strict) return false;
  const before = text.slice(Math.max(0, start - 24), start);
  // 줄표 · 점으로만 붙은 사이는 앞 숫자가 영문에 붙은 아이디일 때만 묻는다(kim88-010-…) — 은행 글자(KB301-1588-1234)는 아이디가 아니다
  if (!/[\s,/]/.test(gap)) return !BANK_CODE_BEFORE.test(before);
  return ORDER_LABEL_BEFORE.test(before) || (gap.includes(",") && !BANK_CODE_BEFORE.test(before) && !accountSpot(text, start, end));
}
const blankOnly = (sep: string) => /^[\p{Zs}\t]+$/u.test(sep);
/** 날짜 · 시각으로 시작하는가 — 12/24 · 12.24 · 14:30 · 2026.12.24 · 2026-12-24(뒤에 숫자가 더 붙으면 번호) */
const WHEN_AT = /^(?:(?:0?[1-9]|1[0-2])[/.](?:0?[1-9]|[12]\d|3[01])|(?:[01]?\d|2[0-4]):[0-5]\d|20\d\d[-./](?:0?[1-9]|1[0-2])[-./](?:0?[1-9]|[12]\d|3[01]))(?![-./]?\d)/;
/** 덩어리 앞 숫자가 영문 · 밑줄에 붙었는가(kim88-010-… · abc1-1588-…) — 그 숫자는 아이디 · 주문 번호의 끝이다 */
const gluedBefore = (view: string, start: number) => /(?:[A-Za-z]|(?<![가-힣])_)[-.#]?$/.test(view.slice(Math.max(0, start - 3), start));
/** 한 줄 안에서 이 무리부터 이어지는 사슬(네 무리까지) — 다음 줄 첫머리가 그것만으로 값인지 보려고 읽는다 */
function lineChain(view: string, first: NumberGroup): Cluster {
  const chain: Cluster = { start: first.start, end: first.end, groups: [first], seps: [] };
  while (chain.groups.length < 4) {
    const sepEnd = readSep(view, chain.end);
    const next = sepEnd === chain.end ? null : readGroup(view, sepEnd, 2);
    // 한글로 읽은 조각('500-1000 사이'의 '사이')은 이 사슬의 무리가 아니다
    if (!next || !/\d/.test(view.slice(next.start, next.end))) break;
    chain.seps.push(view.slice(chain.end, sepEnd)); chain.groups.push(next); chain.end = next.end;
  }
  return chain;
}
function numberClusters(view: string, text = view, strict = false): Cluster[] {
  const out: Cluster[] = [];
  for (let i = 0; i < view.length;) {
    const first = readGroup(view, i);
    if (!first) { i++; continue; }
    const cluster: Cluster = { start: first.start, end: first.end, groups: [first], seps: [] };
    // 덩어리의 숫자 수 · 이은 숫자 · 모두 한 자리인지는 이어 센다 — 무리마다 처음부터 다시 세면 긴 되풀이 덩어리(1-1-1-…)에서 길이의 제곱으로 늘었다(대조 11차 5).
    //   다 읽은 전화번호는 열두 자리까지라 그보다 길면 이은 숫자를 더 들고 있지 않는다
    let total = first.digits.length, joined = first.digits, allSingle = first.digits.length === 1, completeAt = -1;
    // 지금까지가 '한 줄에 한 무리'뿐인가 · 무리가 모두 네 자리인가 — 줄을 넘어 이을지 볼 때 쓴다
    // 한글 뒤에서는 0 으로 시작하는 수(달빛0610)일 때만 아이디의 끝으로 본다 — 부산1002-02-… · 카뱅-3333-02-… 는 계좌다(대조 8차)
    const letterLed = (gluedBefore(view, cluster.start) || (/^0/.test(first.digits) && /\p{L}[-.#_]?$/u.test(view.slice(Math.max(0, cluster.start - 2), cluster.start)))) && !BANK_CODE_BEFORE.test(text.slice(Math.max(0, cluster.start - 24), cluster.start));
    let plainLines = true, allFour = first.digits.length === 4;
    for (;;) {
      const complete = total <= 12 && COMPLETE_PHONE.test(joined);
      // 다 읽은 전화번호 · 거기에 두 자리까지 꼬리가 붙은 번호(010-5512-8843-1)는 끝난 번호다 — 세 자리 넘게 붙으면 더 긴 번호(1566-1234-567890)
      if (complete) completeAt = total;
      const ended = completeAt >= 0 && total - completeAt <= 2;
      // 줄바꿈으로 이어 읽는 때 — 0 으로 시작한 번호가 아직 덜 끝났을 때(010\n1234\n5678), 그리고 줄 끝 세 자리 넘는 무리 바로 다음 줄이 세 자리 넘는 무리로 시작할 때
      //   (계좌 110-123\n456789 · 카드 1234\n5678\n9012\n3456 — 다 읽은 전화번호 뒤 · 열여섯 자리를 채운 뒤는 잇지 않는다)
      const zeroLed = /^0\d/.test(cluster.groups[0].digits) && total < 10;
      const lineJoin = !complete && total < 16 && cluster.groups[cluster.groups.length - 1].digits.length >= 3;
      const sepEnd = readSep(view, cluster.end, zeroLed || lineJoin);
      if (sepEnd === cluster.end) break;
      let next = readGroup(view, sepEnd, 2);
      if (!next) break;
      const overLine = !zeroLed && view.slice(cluster.end, sepEnd).includes("\n");
      if (overLine && !(next.digits.length >= 3 && /^[ \t]*\n[ \t]*$/.test(view.slice(cluster.end, sepEnd)))) break;
      // 줄을 넘어 잇는 것은 둘뿐이다 — 줄표로 이어 쓰던 번호가 줄에서 끊긴 것(110-123⏎456789 · 110⏎123-456789: 어느 한쪽이 여러 무리 사슬)과
      //   한 줄에 네 자리씩 적은 카드(1234⏎5678⏎9012⏎3456). 줄마다 하나씩 적은 수(객실 1203⏎1204⏎1205 · 치수 230⏎240⏎250)는 잇지 않는다
      let cardLine = false;
      if (overLine) {
        const nextMulti = /^[-.]\d/.test(view.slice(next.end, next.end + 2));
        const wrapped = nextMulti || (cluster.groups.length > 1 && !plainLines);
        // 다음 줄도 네 자리 하나뿐이어야 한다 — 다음 줄이 여러 무리(방 1203⏎1588 8843)면 그 줄은 제 번호다(대조 10차 뒤)
        cardLine = !wrapped && plainLines && allFour && next.digits.length === 4 && lineChain(view, next).groups.length === 1;
        if (!wrapped && !cardLine) break;
      }
      // 빈칸 · 줄바꿈 · 쉼표 · 빗금 뒤에서 새로 시작해 다 읽히는 전화번호는, 줄을 넘겼거나 앞 덩어리가 이미 다 적은 전화번호이거나, 앞 토막이 다른 값일 때(headApart) 제 덩어리다(주문번호 1234 5678 010 5512 8843).
      //   아니면 앞 토막과 한 덩어리다(계좌 301 010 5512 8843). 지금 덩어리가 0 으로 시작한 번호를 읽는 중이면 그 번호의 무리다(010 0123 4567)
      const gap = view.slice(cluster.end, sepEnd);
      // 주문 이름표 바로 뒤의 번호에 이어진 날짜 · 시각(예약번호 1234 12/24 14:30)은 다른 값이다 — 여덟 자리로 이어 읽지 않는다(대조 9차)
      if (!strict && blankOnly(gap) && WHEN_AT.test(view.slice(next.start, next.start + 12)) && ORDER_LABEL_BEFORE.test(text.slice(Math.max(0, cluster.start - 24), cluster.start))) break;
      // 글자에 붙은 첫 숫자는 아이디 · 주문 번호의 끝일 수 있다 — 번호에 섞이기 전에 나눈다(가리기만. 계좌 자리는 통째로):
      //   ① 뒤에서 0 으로 시작하는 전화번호가 다 읽히면(yuna02 010 5512 8843 · A-20261224-3 010-…) ② 붙은 숫자가 0 으로 시작하는데 번호 머리가 아니면(yuna0610 110 247 …) 새 번호다
      //   ③ 은행 글자로 된 아이디(KB02 010 …)도, 붙은 수가 0 으로 시작하는 두세네 자리뿐이고 뒤가 번호 머리면 계좌가 아니다
      if (!strict && cluster.groups.length === 1 && /^0\d{1,3}$/.test(first.digits) && gluedBefore(view, cluster.start) && /[\s,/]/.test(gap) && headGroup(next.digits) && phoneStartsAt(view, next)) break;
      if (letterLed && !strict && (((headGroup(next.digits) || /^(?:00)?82$/.test(next.digits)) && phoneStartsAt(view, next))
        || (cluster.groups.length === 1 && /^0\d{3}$/.test(first.digits) && !/^050\d$/.test(first.digits) && /[\s,/]/.test(gap)))
        && !accountSpot(text, cluster.start, cluster.end)) break;
      if (!/^0/.test(cluster.groups[0].digits) && /[\s,/]/.test(gap)
        && phoneStartsAt(view, next)
        // 앞 덩어리가 이미 다 적은 전화번호인지는 열세 자리(82 포함) 안일 때만 읽는다 — 긴 사슬을 무리마다 처음부터 다시 읽지 않는다(대조 5차)
        && (gap.includes("\n") || (total <= 13 && COMPLETE_PHONE.test(domesticPhone(cluster.groups.map((group) => group.digits)))) || headApart(text, strict, cluster.start, next.end, gap))) break;
      // 줄 첫머리의 대표번호(정원 120\n1588-1234)는 앞줄 끝 수에 붙지 않는다. 앞줄 끝 덩어리나 다음 줄 첫 사슬이 그것만으로 값(831\n500-1000 사이)이거나,
      //   다음 줄 첫 사슬이 그것만으로 번호(123-4567\n123-4568 — 두 줄에 적은 번호 둘)여도 잇지 않는다
      //   네 자리 줄 카드 쪽은 여기서 따지지 않는다 — 네 줄이 다 차야 카드 꼴이고, 그때 값인지는 덩어리 판정(classify)이 본다
      if (overLine && !cardLine) {
        const chain = lineChain(view, next);
        if (phoneStartsAt(view, next, true) || valueShaped(cluster, view) || valueShaped(chain, view) || classify(chain, view, view) !== null) break;
      }
      // 한글 숫자 두 글자 조각은 한글로 읽은 무리 사이에 낄 때만(일이삼사오육 공일 이삼사오육칠) — '500-1000 사이'의 '사이'는 아니다
      if (next.digits.length === 2 && !/\d/.test(view.slice(next.start, next.end))) {
        const last = cluster.groups[cluster.groups.length - 1];
        const after = readSep(view, next.end);
        if (/\d/.test(view.slice(last.start, last.end)) || after === next.end || !readGroup(view, after)) next = null;
      }
      if (!next) break;
      const sep = view.slice(cluster.end, sepEnd);
      // 다 읽은 전화번호 뒤 — 줄표 · 점 하나로 바로 붙은 숫자 꼬리(02-123-4567-9 · 1566-1234-567890)는 같은 덩어리(더 긴 번호), 한 자씩 띄운 번호(0 1 0 1 2 …)는 끝까지 읽는다.
      //   빈칸 · 빗금 · 쉼표 뒤 조각(/2호 · , 010-… · 010-5512-8843-1 010\n1234\n5678 의 둘째 번호)은 다른 덩어리다
      if (ended && !/^[-.]$/.test(sep) && !(allSingle && next.digits.length === 1 && /^[ \t]+$/.test(sep))) break;
      // 다섯 자리 넘는 금액 조각(35000)은 금액이 아닌 조각과 이어 번호를 만들지 않는다
      const bigAmount = (digits: string) => digits.length >= 5 && AMOUNT_PIECE.test(digits);
      if (bigAmount(cluster.groups[cluster.groups.length - 1].digits) !== bigAmount(next.digits)) break;
      // 빈칸 뒤 짧은 수 + 단위(02-123-4567 2층 · 24 25 26 27일의 27일)는 덩어리가 아니다
      if (/\s/.test(sep) && next.digits.length <= 3 && COUNTER_GLUED.test(view.slice(next.end, next.end + 8))) break;
      // 짧은 수(날짜 12/24) 뒤 '/ ,'로 붙은 0 으로 시작하는 번호 머리(010 · 02)는 새 번호의 시작이다(12/24/010-1234-5678)
      if (/[/,]/.test(sep) && /^0\d{1,2}$/.test(next.digits) && total < 8 && !/^0/.test(cluster.groups[0].digits)) break;
      cluster.groups.push(next); cluster.seps.push(sep); cluster.end = next.end;
      if (overLine) cluster.lineJoined = true; else plainLines = false;
      allFour &&= next.digits.length === 4;
      total += next.digits.length;
      if (total <= 12) joined += next.digits;
      allSingle &&= next.digits.length === 1;
    }
    const plus = /\+\s?$/.exec(view.slice(Math.max(0, cluster.start - 2), cluster.start));
    if (plus) cluster.start -= plus[0].length;
    out.push(cluster);
    i = cluster.end;
  }
  return out;
}
const RRN_LABEL = /(?:주민|외국인\s?등록|등록\s?번호|뒷\s?자리|뒷\s?번호|뒤\s?7\s?자리|뒤\s?일곱)/;
/** 금액 조각 — 0 으로 시작하지 않고 00 으로 끝나는 4~7자리(35000 · 1500 · 1200000) */
const AMOUNT_PIECE = /^[1-9]\d{1,4}00$/;
const isRangeSep = (sep: string) => /^\s?[-~–∼〜]\s?$/.test(sep);
/** 대표번호 앞자리(15xx · 16xx · 18xx) — 둥근 범위처럼 보여도 번호일 수 있다 */
const SERVICE_PREFIX = /^1[568]\d\d$/;
/** 값 꼴 덩어리 — 범위 + 단위 · 둥근 범위(500-1000 · 1500-2000) · 단위가 붙은 수 하나 · 날 나열(12월 24 25 26 · 24 25 26 27일) · 금액 나열 */
function valueShaped(cluster: Cluster, text: string): boolean {
  const lengths = cluster.groups.map((group) => group.digits.length);
  const total = lengths.reduce((sum, n) => sum + n, 0);
  const tail = text.slice(cluster.end, cluster.end + 16);
  // 'x' 바로 뒤에 숫자가 오면 단위가 아니라 곱하기 꼬리다(15883118x2)
  const counterAfter = COUNTER_AFTER.test(tail) && !/^\s?x\d/i.test(tail);
  const noLeadingZero = cluster.groups.every((group) => !/^0\d/.test(group.digits));
  // '번 · 호'가 붙은 일곱 자리 넘는 수는 수량이 아니라 번호(1588-9999번 · 110123456789번 계좌)
  const idCounter = total >= 7 && /^\s?(?:번(?![지째])|호실|호)/.test(tail);
  if (cluster.groups.length === 2 && isRangeSep(cluster.seps[0]) && noLeadingZero && lengths.every((n) => n <= 7) && !idCounter) {
    const [a, b] = cluster.groups.map((group) => group.digits);
    if (counterAfter && !servicePhoneRange(a, b)) return true;
    if (a.endsWith("0") && b.endsWith("0") && Number(a) < Number(b) && (!SERVICE_PREFIX.test(a) || a.endsWith("00"))) return true;
  }
  // 수 하나 + 단위 — 영문 단위(x · p · m · g …)가 붙은 수는 일곱 자리까지만 값이다(206497531309x 는 번호)
  if (cluster.groups.length === 1 && noLeadingZero && counterAfter && total <= (/^\s?[A-Za-z]/.test(tail) ? 7 : 12) && !idCounter) return true;
  if (cluster.groups.every((group) => group.digits.length <= 2 && Number(group.digits) <= 31)
    && (/^(?:[\s,.·/]+\d{1,2})*\s?일/.test(tail) || /월\s?$/.test(text.slice(Math.max(0, cluster.start - 3), cluster.start)))) return true;
  // 원 없이 적은 가격 나열 · 덧셈(35000 30000 · 18000, 15000 · 25000+22000) — 0 으로 시작하지 않고 00 으로 끝나는 4~7자리 조각만이면 값(약속 G5)
  return cluster.groups.length >= 2 && cluster.groups.every((group) => AMOUNT_PIECE.test(group.digits));
}
function classify(cluster: Cluster, text: string, view: string): "number" | "local" | null {
  const lengths = cluster.groups.map((group) => group.digits.length);
  const total = lengths.reduce((sum, n) => sum + n, 0);
  // 줄바꿈을 넘어 이은 덩어리는 열 자리를 넘어야 번호다(계좌 · 카드 · 전화) — 줄 끝과 다음 줄 첫머리의 수 둘(1203\n1204 두 방)은 번호가 아니다
  if (cluster.lineJoined && total < 10) return null;
  //   한 줄에 한 무리씩만 이은 덩어리(1203\n1204\n1205)는 네 자리 네 줄 카드 꼴일 때만 번호다
  if (cluster.lineJoined && cluster.seps.every((sep) => sep.includes("\n")) && !cardShaped(cluster)) return null;
  if (valueShaped(cluster, text)) return null;
  // 한 자씩 띄어 쓴 숫자(0 1 0 9 8 7 6 · 영어 · 한글로 읽은 한 자씩)는 한 덩어리로 — 한글로 읽은 번호와 같은 길이 규칙
  if (cluster.groups.length >= 7 && lengths.every((n) => n === 1)) return total >= 8 ? "number" : "local";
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
/*
 * ---- 숫자 먼저(가리기 숙제 2026-12-21) — 전화 · 계좌 · 카드 꼴 덩어리 ----
 * 이 꼴의 덩어리는 주문 번호 규칙(이름표 · 주문 말)과 아이디 규칙이 남기기 전에 번호로 차지한다. 앞에 영문 · 아이디 · 이름이 붙어도(Kim010-… · kim_park1588…) 같다.
 */
/**
 * 전화번호 꼴 — 무리 경계에 맞춰 다 읽히는 전화번호가 들어 있는 덩어리.
 *   · 첫 무리부터 다 읽히는 번호(010-5512-8843 · 02-123-4567 · 080-712-9876 · 82-10-5512-8843 · 1588-1234). 0 · 82 로 시작하면 뒤에 어떤 꼬리가 붙어도(…-1 · …-12 34),
 *     대표번호(15xx · 16xx · 18xx)는 바로 붙은 두 자리 꼬리까지(1588-1234-1) — 1601-5512-3456 은 네 자리씩 세 무리인 운송장 꼴이다
 *   · 01X 로 시작하는 열 자리 넘는 덩어리(0105512884312 — 번호에 꼬리를 붙여 쓴 것)
 *   · 사슬 안쪽에서 0 · 82 로 시작해 다 읽히는 번호(kim88-010-5512-8843), 앞 숫자가 세 자리 이하일 때의 대표번호(blue89-1588-1440 — ORD-2026-1612-0001 의 1612-0001 은 주문 번호의 토막)
 */
function phoneStart({ groups, seps }: Cluster, glued = false, apart: (sep: string) => boolean = () => true): number {
  const digits = groups.map((group) => group.digits);
  const service = (lead: string) => /^1[568]/.test(lead);
  /** from 번째 무리에서 시작해 다 읽히는 전화번호의 끝 무리(없으면 -1) — 전화번호는 열세 자리(82 포함)를 넘지 않는다 */
  const completeFrom = (from: number): number => {
    // 전화번호는 0 · 1(15 · 16 · 18) · 8(82)로만 시작한다
    if (!"018".includes(digits[from][0])) return -1;
    const part: string[] = [];
    for (let j = from, length = 0; j < digits.length; j++) {
      length += digits[j].length;
      if (length > 13) break;
      part.push(digits[j]);
      // 세 자리가 차야 번호 머리인지 알 수 있고, 여덟 자리가 차기 전에는 다 읽힌 번호일 수 없다
      if (length < 3) continue;
      const domestic = domesticPhone(part);
      if (!phonePossible(domestic)) break;
      if (length >= SHORTEST_CONTACT && COMPLETE_PHONE.test(domestic)) return j;
    }
    return -1;
  };
  // 꼬리 — 빈칸 없이 바로 붙은 무리만 센다(1588-1234-1 의 1). 빈칸 뒤는 다른 수다(1588-1234-1 1234 …)
  const shortTail = (last: number) => { let n = 0; for (let k = last + 1; k < digits.length && n <= 2 && !/\s/.test(seps[k - 1] ?? ""); k++) n += digits[k].length; return n <= 2; };
  const phoneFrom = (from: number) => { const last = completeFrom(from); return last >= 0 && (!service(digits[from]) || shortTail(last)); };
  if (phoneFrom(0)) return 0;
  let before = 0, head = "";
  for (const group of digits) { if (head.length < 10) head += group; }
  if (/^01[016789]\d{7}/.test(head)) return 0;
  for (let i = 1; i < digits.length; i++) {
    before += digits[i - 1].length;
    if (!((/^0/.test(digits[i]) || /^(?:00)?82$/.test(digits[i]) || (before <= 3 && service(digits[i]))) && phoneFrom(i))) continue;
    // 앞 토막이 다른 낱말 · 다른 값일 때만 거기서부터가 번호다. 아니면 덩어리가 통째로 한 번호다(headApart)
    const sep = seps[i - 1] ?? "";
    // 줄을 넘긴 뒤 시작한 번호 — 앞줄의 수는 다른 값이다(정원 120⏎1588-1234)
    if (/[\n\r]/.test(sep)) return i;
    // 줄표 · 점으로만 이어진 숫자(301-1588-1234 · 110-010-2222-3333)는 통째로 한 번호다 — 앞 숫자가 영문에 붙은 아이디 · 주문 번호의 끝(kim88-010-…)일 때만 뗀다
    if (!/[\s,/]/.test(sep)) return glued && (headGroup(digits[i]) || !/^0/.test(digits[i])) && apart(sep) ? i : 0;
    return apart(sep) ? i : 0;
  }
  return -1;
}
/**
 * 카드 번호 꼴(네 자리 네 무리 · 4-6-5) · 주민등록번호 꼴(생년월일 여섯 자리 + 1~8 로 시작하는 일곱 자리) —
 *   카드는 한 가지 사이 글자로 쓴다. 줄표와 빈칸이 섞인 네 무리(R-2026-0012 1588 1234)는 다른 번호 둘이 나란히 온 것이다
 */
function cardShaped({ groups, seps }: Cluster): boolean {
  const lengths = groups.length <= 4 ? groups.map((group) => group.digits.length).join("-") : "";
  if (lengths === "4-4-4-4" || lengths === "4-6-5") return new Set(seps.map((sep) => sep.trim() || " ")).size <= 1;
  return groups.length === 2 && /^\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/.test(groups[0].digits) && /^[1-8]\d{6}$/.test(groups[1].digits);
}
/**
 * 계좌 꼴 — 은행 글자(KB · NH · IBK …)가 바로 앞에 붙었거나 계좌 말(계좌 · 예금주) 바로 뒤의 열한 자리 넘는 사슬. 사이에 영문 앞글자(계좌 R1234… · 계좌 A511-…)가 끼어도 계좌다.
 *   계좌 번호는 열한 자리부터다 — KB2026122401(열 자리) · KB12345678(여덟 자리)은 주문 번호 꼴이다.
 *   돌려주는 값은 같이 가릴 앞글자 길이(은행 글자 · 영문 앞글자)이고, 계좌 꼴이 아니면 -1
 */
const BANK_CODE_BEFORE = /(?<![A-Za-z])(?:KB|NH|IBK|SC|KEB|KDB|DGB|BNK|MG|SH|JB)[ \t]?[-_.:：]?[ \t]?$/iu;
const ACCOUNT_WORD_BEFORE = /(?:계좌|예금주|account)\s?(?:번호)?\s?(?:은|는|:|：)?\s?((?:[A-Za-z]{1,4}-?)?)$/iu;
function accountLead(cluster: Cluster, text: string): number {
  // 은행 글자 · 계좌 말에 바로 이어진 사슬(빈칸 앞까지)만 센다 — KB12345678 110-123-456789 의 KB12345678 은 여덟 자리 주문 번호다
  let total = 0;
  for (let i = 0; i < cluster.groups.length && !(i > 0 && /\s/.test(cluster.seps[i - 1] ?? "")); i++) total += cluster.groups[i].digits.length;
  if (total < 11) return -1;
  const before = text.slice(Math.max(0, cluster.start - 20), cluster.start);
  const bank = BANK_CODE_BEFORE.exec(before);
  if (bank) return bank[0].length;
  const word = ACCOUNT_WORD_BEFORE.exec(before);
  return word ? word[1].length : -1;
}
/**
 * 전화 · 계좌 · 카드 꼴 덩어리의 번호 자리 — 아니면 null.
 *   전화번호가 덩어리 안쪽에서 시작하면(kim88-010-5512-8843 · blue89 1588-1440) 그 무리부터가 번호 자리다(앞 숫자는 아이디 · 주문 번호의 토막이라 다른 규칙이 본다)
 */
function contactOf(cluster: Cluster, text: string, view: string, strict: boolean): (Cluster & { lead: number }) | null {
  // 가장 짧은 번호(대표번호 1588-1234)가 여덟 자리다 — 그보다 짧은 덩어리는 전화 · 계좌 · 카드가 될 수 없으니 판정을 돌리지 않는다(숫자 하나짜리 무리가 가득한 글이 느려지지 않는다)
  let digits = 0;
  for (const group of cluster.groups) digits += group.digits.length;
  if (digits < SHORTEST_CONTACT) return null;
  const kind = classify(cluster, text, view);
  // 값으로 읽힌 덩어리(범위 1500-2000 · 날 나열 · 금액 나열)는 값이다 — 한 무리짜리는 단위가 붙어 값처럼 보여도(15883118x2) 전화번호 꼴이면 번호다
  if (!kind && cluster.groups.length > 1) return null;
  // 덩어리 앞 숫자가 영문 · 밑줄에 붙었는가(kim88-010-… · abc1-1588-…) — 그 숫자는 아이디 · 주문 번호의 끝이다
  const glued = gluedBefore(view, cluster.start);
  const from = phoneStart(cluster, glued, (sep) => headApart(text, strict, cluster.start, cluster.end, sep));
  if (from === 0) return { ...cluster, lead: 0 };
  if (from > 0) {
    // 전화번호 앞 토막이 그것만으로 카드 · 주민번호 꼴이면(901225-1234567-010-…) 덩어리 전체가 번호 자리다
    const head = { start: cluster.start, end: cluster.groups[from - 1].end, groups: cluster.groups.slice(0, from), seps: cluster.seps.slice(0, from - 1) };
    if (cardShaped(head)) return { ...cluster, lead: 0 };
    return { start: cluster.groups[from].start, end: cluster.end, groups: cluster.groups.slice(from), seps: cluster.seps.slice(from), lead: 0 };
  }
  if (kind !== "number") return null;
  if (cardShaped(cluster)) return { ...cluster, lead: 0 };
  const lead = accountLead(cluster, text);
  if (lead >= 0) return { ...cluster, lead };
  // 빈칸으로 나뉜 사슬 가운데 카드 · 주민번호 꼴 사슬이 있으면 그 사슬이 번호 자리다(주문번호 901225-1234567 12345 — 뒤에 다른 수가 와도 주문 번호가 되지 않는다)
  const chain = spacedChains(cluster).find(cardShaped);
  return chain ? { ...chain, lead: 0 } : null;
}
/** 덩어리를 빈칸 자리에서 나눈 사슬들 — 빈칸이 없으면 덩어리 그대로 하나 */
function spacedChains(cluster: Cluster): Cluster[] {
  const out: Cluster[] = [];
  let from = 0;
  for (let i = 1; i <= cluster.groups.length; i++) {
    if (i < cluster.groups.length && !/\s/.test(cluster.seps[i - 1] ?? "")) continue;
    out.push({ start: cluster.groups[from].start, end: cluster.groups[i - 1].end, groups: cluster.groups.slice(from, i), seps: cluster.seps.slice(from, i - 1) });
    from = i;
  }
  return out;
}
function contactClusters(c: Claims): ReadonlyArray<Cluster & { lead: number }> {
  return c.memo("contacts", () => {
    const view = c.view;
    const out: Array<Cluster & { lead: number }> = [];
    for (const cluster of clustersOf(c)) { const contact = contactOf(cluster, c.text, view, c.strict); if (contact) out.push(contact); }
    return out;
  });
}
/** 지금 글의 번호 덩어리 — 글이 그대로면 다시 읽지 않는다 */
function clustersOf(c: Claims): ReadonlyArray<Cluster> { return c.memo("clusters", () => numberClusters(c.view, c.text, c.strict)); }
/** 번호 바로 뒤에 빈칸 · 줄표 · 점으로 이어진 세 자리에서 여섯 자리까지 한 토막 — 그 뒤로 숫자가 더 이어지면(2026-12-24 · 110-123⏎456789) 다른 값 · 다른 번호의 머리라 아니다 */
const LOOSE_TAIL = /^[\p{Zs}\t\n]{0,2}[-.]?[\p{Zs}\t\n]{0,2}(?<!\d)\d{3,6}(?![-./:]?\d|[\p{Zs}\t\n]\d{3}(?!\d{0,2}\s?(?:호|층|개|명|원)))/u;
function claimContacts(c: Claims) {
  const contacts = contactClusters(c);
  for (const [at, cluster] of contacts.entries()) {
    const extra = { groups: cluster.groups, seps: cluster.seps };
    // 글자에 붙은 숫자에서 시작한 번호(yuna0610 010 5512 | 8843 · hong1588 5512 | 8843)는 아이디 끝 숫자가 번호에 섞여 끝이 어디인지 확실하지 않다 — 뒤따르는 서너 자리 토막까지 같이 가린다(대조 6차). 아이디 글자는 이미 차지돼 있어 가리기 전 글(shadow)로 본다
    //   계좌 자리(은행 이름 · 계좌 말 바로 뒤)에서 전화번호 꼴로 읽힌 번호(기업은행 025-696126-98 | 195)도 끝이 확실하지 않아 같다
    if (!c.strict && (/[\p{L}_][-.#]?$/u.test(c.shadow.slice(Math.max(0, cluster.start - 2), cluster.start)) || accountSpot(c.shadow, cluster.start, cluster.end))) {
      const rest = LOOSE_TAIL.exec(c.view.slice(cluster.end, cluster.end + 24));
      // 뒤 토막이 금액(15000)이거나 제 번호의 머리면(Kim010-5512-8843-1 010⏎1234⏎5678) 그 번호가 스스로 가려진다
      const own = rest !== null && AMOUNT_PIECE.test(rest[0].replace(/\D/g, "")) || rest !== null && (contacts[at + 1]?.start ?? Infinity) < cluster.end + rest[0].length;
      // 단위가 붙은 수(2000원 · 100개)는 값이다 — '번'은 번호에 붙는 말이라 단위로 보지 않는다(8843번이에요)
      const after = rest ? c.view.slice(cluster.end + rest[0].length, cluster.end + rest[0].length + 16) : "";
      if (rest && !own && (!COUNTER_AFTER.test(after) || /^\s?번/.test(after)) && c.claim(cluster.start - cluster.lead, cluster.end + rest[0].length, "number", extra)) continue;
    }
    // 가리기에서는 계좌의 은행 글자 · 영문 앞글자도 번호와 같이 가린다(KB1234… → [번호]). 초안 검사는 숫자 자리만 번호다
    if (!c.strict && cluster.lead > 0 && c.claim(cluster.start - cluster.lead, cluster.end, "number", extra)) continue;
    c.claim(cluster.start, cluster.end, "number", extra);
  }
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
  for (const cluster of clustersOf(c)) {
    const kind = classify(cluster, c.text, view);
    // 다 읽은 번호 뒤에 떨어진 조각이 통째로 값이면(02-123-4567 (08:00~20:00) 의 시각) 번호가 아니다 — 따로 떼어 값 규칙으로 다시 본다
    if (kind && !(cluster.groups.length > 1 && valueOnly(c.text, cluster.start, cluster.end))) c.claim(cluster.start, cluster.end, kind, { groups: cluster.groups, seps: cluster.seps });
  }
}

/* ---- 이름 ---- */
const NAME_SUFFIX_WORDS = ["학부모", "어머니", "어머님", "아버지", "아버님", "선생님", "원장님", "사장님", "대표님", "고객님", "고객", "엄마", "아빠", "님", "씨", "대표", "원장", "실장", "팀장", "과장", "부장"];
const COMPOUND_SURNAMES = new Set(surnameTable.compound);
const NAME_AFTER = String.raw`(?=\s?(?:입니다용|입니당|입니다|이에용|이에여|이에요|예용|예여|예요|이고요|이구요|이구여|이고|이라고|라고|이라는|라는|이랑|이야|임다|임(?![가-힣])|씨|님|고객|학생|학부모|어머니|엄마|아빠))`;
const NAME_INTRO = String.raw`(?<=(?:저는|제\s?이름은|이름은|성함은|이름\s?:|성함\s?:)\s?)`;
/** 영문 이름 앞말 — 이름은 큰 글자로 시작하는 그 모양 그대로(May 5 · in 30 min 의 May · min 은 이름이 아니다) */
const NAME_INTRO_EN = String.raw`(?<=(?:[Ii]'m|[Ii] am|[Mm]y name is|[Tt]his is|[Nn]ame\s?:|저는|이름은|성함은|이름\s?:)\s?)`;
const NAME_AFTER_EN = String.raw`(?=\s?(?:입니다|이에요|예요|이고|씨|님|here\b|speaking\b))`;
/**
 * 센 이름표(약속 G4) — data/cs-reply/name-labels.json 한 곳에서 짜임으로 만든다: 줄마다 줄기 × 붙는 말(고객명 · 회원 이름 · 예약자 성함 · 주문하시는 분 · 받는 사람 · 수령인),
 *   홀로 쓰는 이름표(성함 · 성명 · 예금주 · 원생 · Name). 빈칸은 자유(예약자 성함 · 예약자성함). 긴 것부터 맞춘다
 */
const NAME_LABEL_WORDS = [
  ...nameLabels.rows.flatMap((row) => row.stems.flatMap((stem) => row.ends.map((end) => `${stem} ${end}`))),
  ...nameLabels.rows.flatMap((row) => row.stems.filter((stem) => /[자인]$|분$|사람$/.test(stem) || nameLabels.single.includes(stem))),
  ...nameLabels.single,
];
const NAME_LABEL_ALT = [...new Set(NAME_LABEL_WORDS)].sort((a, b) => b.length - a.length).map((word) => word.split(/\s+/).map(escapeRegExp).join(String.raw`\s?`)).join("|");
const NAME_LABEL = String.raw`${GLUED}(?:${NAME_LABEL_ALT})`;
/**
 * 여린 사람 이름표(약속 G4) — 가족 · 관계 말 · 신랑 · 신부 · 대표 · 직함, '-자 · -인 · -주'로 끝나는 사람 이름표(세대주 · 관리인 · 동반자).
 *   뒤 낱말이 이름 모양(성 + 두 글자, 복성 + 두 글자)이고 이름 뒤에 근거(이다 꼴 · 높임말 · 끝 · 쉼표 · 생일 · 명의 …)가 올 때만 이름이다(아이 장난감 있나요는 아니다)
 */
const WEAK_NAME_LABEL = new RegExp(String.raw`(?<![가-힣])(?:${alt(["엄마", "아빠", "어머니", "어머님", "아버지", "아버님", "남편", "아내", "와이프", "딸", "아들", "아이", "자녀", "동생", "언니", "오빠", "누나", "형", "할머니", "할아버지", "손녀", "손자", "조카", "친구", "신랑", "신부", "대표", "원장", "사장", "선생님", "담임", "강사", "기사"])}|[가-힣]{1,3}(?:자|인|주))(?:명)?(?=[ \t:：=]|(?:은|는|이|가|의)[ \t:：=])`, "gu");
/** '-자 · -인 · -주'로 끝나도 사람 이름표가 아닌 흔한 말(혼자 · 확인 · 맥주) */
const NOT_PERSON_LABEL = new Set(["남자", "여자", "혼자", "과자", "모자", "의자", "감자", "부자", "글자", "숫자", "문자", "액자", "상자", "이자", "원자", "유자", "왕자", "탁자", "투자", "그러자", "확인", "본인", "개인", "성인", "미인", "원인", "요인", "승인", "할인", "사인", "맥주", "소주", "이번주", "다음주", "지난주", "매주", "한주", "사주", "전주", "안주", "청주", "원주", "광주", "제주", "공주", "상주", "영주", "주주", "조인", "로그인", "디자인", "와인", "커피인", "주인", "부인", "현금인", "카드인"]);
/** 이름표와 이름 사이의 관계 말(받는 분은 저희 어머니 김영희예요) — 관계 말 뒤에는 빈칸이 있다(제영희의 '제'는 성) */
const NAME_RELATION = String.raw`(?:(?:저희|제|우리|저|내|어머니|어머님|아버지|아버님|엄마|아빠|남편|아내|와이프|딸|아들|동생|언니|오빠|누나|형|친구|회사)[ \t]){0,2}`;
/** 이름표 뒤에 와도 이름이 아닌 말(앞 글자로 본다) */
const NOT_NAME = ["없", "미정", "모름", "모르", "동일", "같", "본인", "상동", "성함", "이름", "확인", "변경", "입금", "예약", "따로", "직접", "어떻", "뭐", "무엇", "누구", "제가", "저희", "정보", "적어", "알려", "그대로", "대신", "다르", "다른", "바뀌", "틀렸", "잘못", "맞", "나중", "추후", "아직", "안 ", "못", "꼭", "써", "가게", "매장", "회사"];
/**
 * 이름표 뒤에 흔히 오는 낱말 — 성과 같은 글자로 시작해도(변경 · 추가 · 한글 · 연결 · 주소 · 정보 · 인원) 그 낱말 뒤가 비었거나
 * 조사 · 어미 · '하다' 꼴만 붙으면 이름이 아니다(정보람 · 연결희처럼 다른 글자가 이어지면 이름일 수 있다).
 */
const NOT_NAME_WORDS = [
  "변경", "변동", "추가", "추후", "이름", "이니셜", "이전", "이체", "이메일", "이용", "이용자", "성함", "성별", "명단", "명의", "명수", "정보", "정책", "정정", "정확",
  "인원", "인적", "인증", "연락처", "연락", "연결", "전화번호", "전화", "전부", "전체", "전달", "한글", "한문", "한자", "기준", "기재", "기입", "기록", "기본", "우선", "오기", "오타", "오류",
  "주소지", "주소", "주문", "주문자", "주민", "부모님", "부부", "문구", "문자", "문의", "표기", "표시", "위치", "공개", "공란", "공유", "노출", "노쇼", "지정", "지인", "지역", "배정", "배우자", "배송",
  "사업자", "사진", "사이즈", "장소", "도착", "동일", "동명", "동반", "구성", "구분", "안내", "유무", "여부", "예약", "예약자", "예정", "예금주", "금액", "계좌", "고객", "강아지", "손님", "송금",
  "확인", "수정", "취소", "선택", "입력", "상관", "본인", "대리", "대신", "대표", "대표자", "미정", "신청", "신청자", "등록", "조회", "조정", "생략", "포함", "제외", "필수", "각인", "실명", "가명",
  "별명", "개명", "누락", "중복", "일치", "불일치", "비공개", "저장", "삭제", "제공", "동의", "남편", "아내", "와이프", "엄마", "아빠", "가족", "친구", "회사", "단체", "학교", "학원", "상호",
  "업체", "매장", "지점", "영문", "영어", "영수증", "담당자", "수령인", "수령자", "보호자", "학부모", "원장", "실장", "팀장", "사장", "선생님", "고객님", "당사자", "저", "제", "나",
  // 2026-12-20 독립 대조 5차(너무 가림 21 · 22): 이름표 뒤 술어 · 흔한 낱말 — 모자라면 더 가릴 뿐이다(남기는 표)
  "부재", "부재중", "마감", "계신", "계시", "정말", "진짜", "혹시", "지금", "오늘", "내일", "모레", "어제", "이번", "다음", "지난", "나중", "전부", "모두", "다들", "각각", "한분", "한명",
  "주부", "학생", "신랑", "신부", "주인", "기사", "정상", "장난감", "유모차", "이유식", "고구마", "김치", "김밥", "강아지", "고양이", "한국인", "외국인", "정회원", "회원", "신입", "신규",
  "기존", "단골", "처음", "방문", "문의자", "부탁", "감사", "고맙", "수고", "반갑", "안녕", "죄송", "미안", "괜찮", "가능", "불가", "직접", "같이", "함께", "혼자", "둘이", "셋이", "가족",
  "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주", "강남", "강북", "홍대", "신촌", "명동", "성수",
  "오후", "오전", "저녁", "아침", "점심", "주말", "평일", "연락", "결제", "현금", "카드", "계약", "견적", "상담", "추천", "선물", "생일", "생신", "기념", "축하", "결혼", "돌잔치", "백일",
];
const NOT_NAME_WORD = new RegExp(String.raw`^(?:${alt([...NOT_NAME_WORDS, ...nameLikeNouns.words])})(?:(?:${JOSA_ALT}){0,3}$|[하해할한했함돼되된될됨시인중꺼거것]|가요|나요|세요|요)`, "u");
/** 이름 뒤 '이다' 꼴 · 높임말 — 두 글자 이름 · 셋째 글자가 약한 이름은 이것이 붙어 있거나(지우예요) 띄어 와야(김 영희 입니다) 이름이다 */
const NAME_COPULA = new RegExp(String.raw`^(?:${alt(NAME_COPULA_WORDS)})`, "u");
/** 이름 낱말 뒤 — 글 끝 · 문장 끝 · 쉼표 · 괄호 · 띄어 쓴 '입니다 · 씨 · 님'도 이름의 근거 */
const NAME_AFTER_WORD = new RegExp(String.raw`^[ \t]*(?:$|[.!?,~\n)\]/·;]|(?:${alt(["입니다", "이에요", "예요", "에요", "이요", "요", "임", "이고요", "이고", "이구요", "인데요", "인데", "씨", "님", "고객", "학생", "학부모"])})(?![가-힣]))`, "u");
/** 조사 · 어미만 이어진 말(이에요 · 으로요 · 님께서) */
const JOSA_RUN = new RegExp(String.raw`^(?:${JOSA_ALT}){0,3}$`, "u");
/** 이름 뒤 말끝 — 조사 · 어미 표에 '고 · 고요 · 구요'(이고의 줄임: 김영희고)를 더한다. '가요 · 나요'(계신가요 · 있나요)는 술어 끝이라 아니다 */
const NAME_TAIL_RUN = new RegExp(String.raw`^(?!가요|나요)(?:${alt([...JOSA_ENDINGS, "고요", "구요", "고", "구"])}){0,3}$`, "u");
const JOSA_ONE = new Set<string>(JOSA_ENDINGS);
/** 받침 — 이름 끝 글자에 맞는 말끝(지우예요 · 서준이에요)으로 두 글자 이름인지 세 글자 이름인지 가른다 */
const hasBatchim = (syllable: string) => isHangul(syllable) && (syllable.charCodeAt(0) - 0xac00) % 28 !== 0;
const NEEDS_BATCHIM = new Set(["이에요", "이고요", "이고", "이구요", "이구", "인데요", "인데", "이며", "이라고", "이라서", "이라", "이었어요", "이었습니다", "이거든요", "이요", "이야", "이죠", "이네요", "이니까", "이면", "이나", "으로", "은", "이", "을", "과", "이랑", "임"]);
const NO_BATCHIM = new Set(["예요", "라고", "라서", "라", "였어요", "였습니다", "야", "로", "는", "가", "를", "와", "랑"]);
const josaFits = (last: string, josa: string) => (NEEDS_BATCHIM.has(josa) ? hasBatchim(last) : NO_BATCHIM.has(josa) ? !hasBatchim(last) : true);
/** 셋째 글자가 조사 · 동사 끝 같은 세 글자(장소는 · 조정해 · 확인요) — 근거가 있어야 이름 */
const WEAK_THIRD = new Set([..."는를을로와과의에해했할함된될돼됨되줘봐게면니까죠네데요고며"]);
/**
 * 성(한 글자) — 이름 후보는 이 성으로 시작해야 한다(약속 G4). 출처: 통계청 2015 인구주택총조사 성씨 · 본관 집계의 인구 상위 성(희성은 뺐다 —
 *   빠진 성의 이름은 이름 칸 · 이름표로만 가린다). 복성은 COMPOUND_SURNAMES.
 */
const SURNAMES = new Set(surnameTable.single);
const SURNAME_CHARS = [...SURNAMES].filter((name) => name.length === 1).join("");
/** 이름 글자 표(data/cs-reply/name-chars.json — 사람이 정한 표) */
const NAME_FIRST = new Set(nameChars.first);
const NAME_LAST = new Set(nameChars.last);
const OLD_FIRST = new Set(nameChars.oldFirst);
const OLD_LAST = new Set(nameChars.oldLast);
/** 이름 두 글자(첫 · 끝)가 같은 세대 짝인지 — 젊은 세대 짝(지 + 안) 또는 4050 · 6070 세대 짝(말 + 순 · 춘 + 식) */
const givenPair = (first: string, last: string) => (NAME_FIRST.has(first) && NAME_LAST.has(last)) || (OLD_FIRST.has(first) && OLD_LAST.has(last));
/**
 * 이름 모양 한 곳(약속 G4 · G5) — 성 + 이름 첫 글자 + 이름 끝 글자(두 글자 이름은 성 + 첫 · 끝 둘 다 되는 글자, 복성은 네 글자).
 *   이름 칸 밖의 모든 이름 규칙(자기 소개 · 이름표 · 높임말 · 번호 옆 · 둘째 이름)이 이 판정을 거친다. 마카롱 · 백설기 · 금요일 · 한의원은 이 모양이 아니다
 */
function nameShape(name: string): boolean {
  if (name.length === 2) return SURNAMES.has(name[0]) && NAME_FIRST.has(name[1]) && NAME_LAST.has(name[1]);
  if (name.length === 3) return SURNAMES.has(name[0]) && givenPair(name[1], name[2]) && !NOT_NAME_WORD.test(name);
  if (name.length === 4) return COMPOUND_SURNAMES.has(name.slice(0, 2)) && givenPair(name[2], name[3]);
  return false;
}
/** 이름 뒤가 술어 끝이면(오시나요 · 계신가요 · 빨라요) 이름이 아니다 */
const PREDICATE_END = /(?:나요|가요|까요|세요|어요|아요|워요|라요|네요|래요|게요|데요|대요|지요|죠|냐|니|나)$/u;
/**
 * 술어로 끝난 낱말인지(오시나요 · 계시나 · 있니) — 성 + 두 글자로 '-나 · -니'에서 끝난 낱말은 이름이다(김미나 · 이하나 · 최지니, 대조 6차 9).
 *   다만 '-나 · -니' 바로 앞이 술어 꼴(시 · 으 · 되 · 있 · 었 · 겠 …)이면 술어다
 */
const predicateWord = (word: string, tail: string) =>
  (tail === "요" || tail === "") && PREDICATE_END.test(word)
  && !(tail === "" && word.length === 3 && /[나니]$/u.test(word) && !/(?:시|으|되|돼|있|없|었|았|겠|했|오|가|계|셨|였|왔|봤|줬)[나니]$/u.test(word));
/** 이름표 뒤 '안'으로 시작해도 성 '안'의 이름(안지영 · 안채원) — 부정 '안'은 술어 글자가 붙을 때만(안 해요 · 안돼요 · 안했어요) */
const NEGATIVE_AN = /^안(?:[해했하돼되됨될된할함갈가와올오줘줌]|$)/u;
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
/*
 * 이름 칸 조각(대조 6차 막음 1 · 약속 G4) — 이름 칸 값은 정해진 값이다. 글 속 어디서든 그 조각과 같은 낱말이면 가린다(문맥을 묻지 않는다).
 *   조각: 이름 칸을 글자 낱말(\p{L} 이어진 것 — 이모지 · 기호 · 숫자는 뺀다)로 나누고 글자 종류(한글 · 한자 · 가나 · 그 밖)마다 끊는다.
 *     덧말(님 · 엄마 · 맘 · 고객 · 직함)과 이름표(예약자 · 주문자) · 회사 낱말(삼성전자 · 강남점 · 주식회사 ○○)은 뺀다.
 *     한글 세 · 네 글자 이름은 성 표(복성 포함)로 성을 뗀 '이름만' 조각도 만든다. 뗀 성 한 글자는 씨 · 님 · 직함 앞에서만.
 *   낱말 경계: 앞은 글자가 아니고, 뒤는 글자가 아니거나 조사 · 이다 꼴 · 씨 · 님 · 애칭 '이' · 엄마 · 맘이 붙은 뒤 끝. 낱말 속(custom · kimchi · 하늘색)은 그대로.
 *     한자 · 가나는 낱말 사이를 띄우지 않는 글이라 어디서든 가린다.
 *   라틴 · 키릴 같은 큰 · 작은 글자가 있는 조각은 글자 크기와 상관없이 — 두 글자 이하 조각은 큰 · 작은 글자까지 같을 때만(an · jo 는 영어 낱말이다).
 *   흔한 낱말이기도 한 조각(data/cs-reply/name-common-words.json — 지우 · 수정 · 하나 · May · Will)도 같다 — 낱말 뜻으로 쓴 자리(하나만 주세요 · 수정 가능한가요)도 가린다(대조 9차).
 *     문맥으로 이름 자리와 낱말 자리를 가르는 판정은 대조마다 한쪽이 새거나 한쪽이 너무 가렸다(7 · 8 · 9차). 칸 값은 손님 스스로 적은 이름이라 개인정보 쪽을 고른다 —
 *     그 손님의 초안이 조금 덜 정확할 수 있고, 사장님이 읽고 고친다.
 *     영문 조각도 같다(Will you · rose cake · with May 도 가린다). 달 이름 + 날짜 수(May 5 · 5 May · May 2027)만 날짜로 둔다.
 *     두 글자 이하 라틴 조각(Jo · An)과 한글 한 글자 조각(박 · 율)은 글을 너무 많이 지우므로 이름 자리에서만 가린다(Jo Malone · An apple · Jo말론).
 *   전화 칸: 숫자만 뽑아 글 속 같은 숫자 줄(가운데 구분 글자 무관, 국가 번호 · 뒤 여덟 자리 포함)을 줄 전체 [번호]로. 메일 칸: 같은 메일은 큰 · 작은 글자와 상관없이 [메일].
 */
export type MaskFields = { name?: string | null; phone?: string | null; email?: string | null };
/** 이름으로도 흔히 쓰는 낱말 표만(덧말을 떼지 않는 꼴 판단용) */
const COMMON_NAME_KO = new Set<string>(nameCommonWords.ko);
/** 영문 달 이름 — 날짜 수와 붙으면(May 5) 이름 칸 값과 같아도 날짜로 둔다 */
const MONTH_EN = /^(?:january|february|march|april|may|june|july|august|september|october|november|december)$/iu;
/** 조각 뒤에 붙어도 이름인 말 — 조사 · 이다 꼴 표(JOSA_ENDINGS · NAME_COPULA_WORDS) + 이고의 줄임 · 부름말 · 가족 말 */
const PIECE_TAIL_WORDS = [...JOSA_ENDINGS, ...NAME_COPULA_WORDS, "고요", "구요", "고", "구", "아", "야", "네", "맘", "엄마", "아빠", "님께", "씨께", "입니당", "이에여", "예여", "인가요", "이세요", "세요"];
const PIECE_TAIL = String.raw`(?:${alt(PIECE_TAIL_WORDS)}){1,4}(?![가-힣])`;
/**
 * 사람 이름 뒤에 붙여 쓰는 말(닫힌 표, 대조 7차 막음 1 나) — 조사(보다 · 밖에 · 한테서 …) · 소유(꺼 · 거) · 이름표(이름으로 · 명의로 · 앞으로) · 존칭 · 친족 ·
 *   맺음(드림 · 올림) · 생일. 이 말로 이어지면 뒤에 무엇이 붙어도(지호꺼랑 · 지호이름으로) 이름이다. 여기 없는 글자로 이어지면 낱말 속이다(현수막 · 한별자리 · 민수산물)
 */
const PERSON_TAIL_WORDS = ["보다", "밖에", "마저", "조차", "만큼", "처럼", "같이", "한테서", "에게서", "더러", "보고", "뿐", "야말로", "이든", "든", "이나", "이란", "란", "이라니", "라니", "이었", "였", "일 거", "인지", "이름", "명의", "앞으로", "생일", "드림", "올림", "배상",
  "아버지", "어머니", "할머니", "할아버지", "누나", "언니", "오빠", "형", "동생", "이모", "삼촌", "고모", "쌤", "샘", "선생님", "군", "양", "회원", "대리", "원장님", "네", "이네", "꺼", "거", "것", "이꺼", "이거", "예약", "주문", "입금",
  // 대조 8차 권함 6 — 줄인 조사(껀 · 한텐 · 에겐) · 이다 꼴(잖아 · 니까 · 여서 · 래요 · 일 텐데 · 일까) · 사람 말(어머님 · 친구 · 돌잔치 · 결혼식 · 번호 · 말고 · 대신 · 포함)
  "껀", "한텐", "에겐", "마다", "잖", "니까", "여서", "래요", "래서", "일텐", "일 텐", "일까", "일걸", "일지", "어머님", "아버님", "할머님", "할아버님", "친구", "돌잔치", "결혼식", "번호", "말고", "대신", "포함", "남편", "아내", "와이프", "신랑", "신부", "아들", "학생", "고객"];
/** 이름 곁에만 오는 것 — 낱자(ㅎㅎ · ㅠㅠ — 낱말을 잇지 못한다) · 애칭 '이' + 사람 말(도현이형) · '외 2명' */
const PIECE_AFTER = String.raw`(?=$|\P{L}|[ㄱ-ㅎㅏ-ㅣ]|${PIECE_TAIL}|이?(?:${alt(PERSON_TAIL_WORDS)})|외[ \t]?[\d두세네여몇${BLOCK}])`;
/** 흔한 낱말 조각의 이름 근거(앞) — 자기 소개 · 센 이름표 */
const COMMON_BEFORE = new RegExp(String.raw`(?:(?:저는|제\s?이름은|이름은|성함은|이름\s?[:：]|성함\s?[:：])|(?:${NAME_LABEL_ALT})\s?(?:은|는|[:：])?)\s?$|(?:[Ii]'m|[Ii] am|[Mm]y name is|[Tt]his is|[Ii]t'?s|[Ii]t is|[Nn]ame\s?[:：]|[Bb]est,|[Tt]hanks,|[Rr]egards,|[Ss]incerely,|[Cc]heers,)\s?$`, "u");
/** 이름 칸 조각이 괄호 안에 홀로 있거나(케이크 문의예요 (지우)) 한 줄에 홀로 있으면(끝에 적은 이름) 이름 자리다 */
const SENTENCE_END_BEFORE = new RegExp(String.raw`(?:[.!?~]|[\d${BLOCK}][ \t]*[,，])[ \t]*$`, "u");
/** 끝인사 뒤 줄 끝의 조각(감사합니다 지우 · 수고하세요^^ 지우 · 감사합니다ㅎㅎ 지우, 대조 8차 권함 5) */
const CLOSING_BEFORE = /(?:감사합니다|감사해요|감사드려요|감사드립니다|고맙습니다|고마워요|수고하세요|수고하십시오|부탁드립니다|부탁드려요|부탁해요|좋은\s?하루\s?되세요)[ \t.!~^ㅎㅋㅠㅜ♡♥:)]*$/u;
function aloneSlot(view: string, at: number, end: number): boolean {
  if (/[(（[]$/u.test(view.slice(Math.max(0, at - 1), at)) && /^[)）\]]/u.test(view.slice(end, end + 1))) return true;
  // 따옴표로 싼 조각("다인" 으로 찾아 주세요) · 줄 · 문장 첫머리에서 쉼표로 부른 조각(다인, 내일 4시 방문 예정입니다)
  if (/["'“‘「『]$/u.test(view.slice(Math.max(0, at - 1), at)) && /^["'”’」』]/u.test(view.slice(end, end + 1))) return true;
  if (/(?:^|[\n.!?][ \t]*)$/u.test(view.slice(Math.max(0, at - 3), at)) && /^[ \t]?[,，]/u.test(view.slice(end, end + 2))) return true;
  const lineStart = view.lastIndexOf("\n", at - 1) + 1, lineEnd = view.indexOf("\n", end);
  const rest = view.slice(end, lineEnd === -1 ? view.length : lineEnd);
  // 줄 첫머리에서 그림 글자로 이어진 조각(지우😊 문의드려요) · 문장 끝 · 번호 뒤 쉼표 다음 줄 끝의 조각(감사합니다.지우 · 010-1234-5678, 지우)
  if (/^[ \t]*$/u.test(view.slice(lineStart, at)) && /^\p{Extended_Pictographic}/u.test(rest)) return true;
  if (/^[ \t.!~]*$/u.test(rest) && (SENTENCE_END_BEFORE.test(view.slice(Math.max(0, at - 4), at)) || CLOSING_BEFORE.test(view.slice(Math.max(0, at - 20), at)))) return true;
  return /^[ \t\-~·]*$/u.test(view.slice(lineStart, at)) && /^[ \t.!~,\-·]*$/u.test(view.slice(end, lineEnd === -1 ? view.length : lineEnd)) && view.slice(lineStart, at).length + (lineEnd === -1 ? view.length : lineEnd) - end < 8;
}
/** 라틴 조각 뒤 이름 근거 — here · speaking · 한국어 조사 · 이다 꼴 */
/** 띄어 쓴 한 글자 조각 뒤의 이름 말 — 박 드림 · 박 엄마예요 · 박 이름으로 · 박 010- · 박 생일 축하해 */
const SINGLE_NEXT = ["드림", "올림", "엄마", "아빠", "맘", "어머니", "이름", "앞으로", "명의", "입니다", "이에요", "예요", "이고", "고객", "생일", "축하", "010", "011", "016", "017", "019", "+82"];
const EN_SLOT_BEFORE = /(?:(?<!\p{L})(?:for|under|by|from|call|dear|hi|hello|hey|love|cheers|birthday|ms\.?|mr\.?|mrs\.?|miss|dr\.?|this is|it is|it's)[ \t]+|[—–:：][ \t]*)$/iu;
const EN_SLOT_AFTER = /^(?:['’]s(?!\p{L})|[ \t]+(?:here|speaking|will|from|again)(?!\p{L}))/iu;
// 흔한 영어 낱말이기도 한 조각(May · Rose · Summer) 뒤에 바로 붙은 한글은 이름 꼬리(조사 · 이다 꼴 · 사람 말)일 때만 이름 근거다 — Summer세일 · Rose골드는 낱말
const LATIN_AFTER = new RegExp(String.raw`^(?:[ \t]+(?:here|speaking)\b|[ \t]?(?:입니다|이에요|예요|이고|씨|님|라고|이라고)|[ㄱ-ㅎㅏ-ㅣ]|${PIECE_TAIL}|이?(?:${alt(PERSON_TAIL_WORDS)}))`, "u");
const SCRIPT_RUN = /(\p{Script=Hangul}+)|([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+)|([^\P{L}\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)/gu;
const FIELD_LABELS = new Set(NAME_LABEL_WORDS.map((word) => word.replace(/\s+/g, "")));
type FieldPiece = { text: string; script: "ko" | "cjk" | "cased"; from: "field" | "given" | "surname" };
function fieldPieces(field: string | undefined | null): FieldPiece[] {
  const runs = normalizeText(field ?? "").replace(/㈜|\(주\)/g, " 주식회사 ").split(/[^\p{L}]+/u).filter(Boolean)
    // 덧말(님 · 맘 · 직함)을 뗀다 — 다만 떼기 전 꼴이 흔한 이름 표의 이름이면(꽃님 · 별님, 성 붙은 김꽃님도) 떼지 않는다(대조 7차)
    .map((run) => {
      if (COMMON_NAME_KO.has(run) || (run.length >= 3 && SURNAMES.has(run[0]) && COMMON_NAME_KO.has(run.slice(1)))) return run;
      const suffix = [...NAME_SUFFIX_WORDS, ...NAME_TITLES, "맘"].find((word) => run.length > word.length && run.endsWith(word) && /[가-힣]/.test(run)); return suffix ? run.slice(0, -suffix.length) : run;
    })
    .filter((run) => !NAME_SUFFIX_WORDS.includes(run) && !NAME_TITLES.includes(run) && !FIELD_LABELS.has(run));
  const drop = new Set<number>();
  runs.forEach((run, i) => {
    if (run === "주식회사") { drop.add(i); if (i + 1 < runs.length) drop.add(i + 1); }
    else if (ORG_RUN.test(run)) drop.add(i);
    else if (BRANCH_RUN.test(run) && i > 0) { drop.add(i); drop.add(i - 1); }
  });
  const pieces = new Map<string, FieldPiece>();
  // 줄표 · 따옴표로 이은 라틴 이름(Ji-ho · O'Brien)은 이은 꼴과 붙인 꼴도 조각이다(Minji · Jiho)
  for (const m of normalizeText(field ?? "").matchAll(/[^\P{L}\p{Script=Hangul}\p{Script=Han}]+(?:[-'’][^\P{L}\p{Script=Hangul}\p{Script=Han}]+)+/gu)) {
    pieces.set(m[0].toLowerCase(), { text: m[0], script: "cased", from: "field" });
    const joined = m[0].replace(/[-'’]/g, "");
    pieces.set(joined.toLowerCase(), { text: joined, script: "cased", from: "field" });
  }
  const put = (piece: FieldPiece) => { const key = piece.script === "cased" ? piece.text.toLowerCase() : piece.text; if (!pieces.has(key) || pieces.get(key)?.from !== "field") pieces.set(key, piece); };
  runs.forEach((run, i) => {
    if (drop.has(i)) return;
    for (const m of run.matchAll(SCRIPT_RUN)) {
      const [text, ko, cjk] = m;
      if (ko) {
        put({ text, script: "ko", from: "field" });
        if (text.length === 3 && SURNAMES.has(text[0])) { put({ text: text.slice(1), script: "ko", from: "given" }); put({ text: text[0], script: "ko", from: "surname" }); }
        if (text.length === 4) {
          const compound = COMPOUND_SURNAMES.has(text.slice(0, 2));
          if (compound || SURNAMES.has(text[0])) put({ text: text.slice(compound ? 2 : 1), script: "ko", from: "given" });
        }
      } else if (cjk) { if (text.length >= 2) put({ text, script: "cjk", from: "field" }); }
      else if (text.length >= 2) put({ text, script: "cased", from: "field" });
    }
  });
  return [...pieces.values()].sort((a, b) => b.text.length - a.text.length);
}
function claimFieldNames(c: Claims, field: string | undefined | null, only?: (piece: FieldPiece) => boolean) {
  // 거른 조각(고유어 숫자 꼴 — 하나)은 원문에 맞춘다: 사본에서는 숫자 곁의 '하나'가 숫자로 바뀌어 있다
  const on = only ? "text" : "view";
  for (const piece of fieldPieces(field)) {
    if (only && !only(piece)) continue;
    const body = escapeRegExp(piece.text);
    if (piece.script === "cjk") { c.each(body, "gu", "name"); continue; }
    if (piece.script === "cased") {
      const short = piece.text.length <= 2, month = MONTH_EN.test(piece.text);
      // 경계는 글자 종류로 본다(대조 8차 막음 1) — 영문 이름 앞뒤에 바로 붙은 한글 · 낱자는 영문 낱말을 잇지 못하니 이름 곁이다(Daniel이름으로 · 저Daniel인데요 · Danielㅎㅎ)
      c.each(String.raw`(?<![^\P{L}\p{Script=Hangul}])${body}(?![^\P{L}\p{Script=Hangul}])`, short ? "gu" : "giu", "name", (m) => {
        const at = m.index ?? 0, end = at + m[0].length, view = c.view;
        // 세 글자 넘는 조각은 이름 칸 값이라 영어 낱말 뜻(Will you · rose cake · with May)이어도 가린다(대조 9차) — 달 이름 + 날짜 수(May 5 · 5 May · May 2027)만 날짜로 둔다
        if (!short) return !(month && (/^[ \t]*(?:\d{1,2}|(?:19|20)\d{2})(?!\d)/u.test(view.slice(end, end + 6)) || /(?<!\d)\d{1,2}(?:st|nd|rd|th)?[ \t]+$/u.test(view.slice(Math.max(0, at - 6), at))));
        if (COMMON_BEFORE.test(view.slice(Math.max(0, at - 24), at)) || LATIN_AFTER.test(view.slice(end, end + 12))) return true;
        // 영어 이름 자리(대조 7차 막음 1 가) — for · under · by · call · Dear · Ms. · Happy Birthday · love · 줄표 뒤 / 's · will · from 앞 / 줄 · 괄호에 홀로
        //   for May 5 · by June 3 처럼 숫자가 바로 따르면 날짜다
        if ((EN_SLOT_BEFORE.test(view.slice(Math.max(0, at - 16), at)) && !/^[ \t]+\d/u.test(view.slice(end, end + 4))) || EN_SLOT_AFTER.test(view.slice(end, end + 12)) || aloneSlot(view, at, end)) return true;
        // 영어 낱말 · 숫자와 빈칸만 두고 이어지면 낱말이다(Jo Malone · An apple · So 2 seats)
        // 바로 앞 · 뒤 낱말이 이미 가린 같은 이름 조각이면 이름의 한 조각이다(Nguyễn Văn An 의 An)
        if (new RegExp(`${BLOCK}[ \t]+$`, "u").test(view.slice(Math.max(0, at - 4), at)) || new RegExp(`^[ \t]+${BLOCK}`, "u").test(view.slice(end, end + 4))) return true;
        // 두 글자 이하 조각(Jo · An)에 한글이 바로 붙으면 이름 꼬리(조사 · 이다 꼴 · 사람 말 — 위 LATIN_AFTER)가 아닌 한 낱말이다(Jo말론)
        if (/^[가-힣]/u.test(view.slice(end, end + 1)) || /[가-힣]$/u.test(view.slice(Math.max(0, at - 1), at))) return false;
        return !(/[\p{Script=Latin}\d][ \t]+$/u.test(view.slice(Math.max(0, at - 30), at)) || /^[ \t]+[\p{Script=Latin}\d]/u.test(view.slice(end, end + 4)));
      });
      continue;
    }
    // 한글
    if (piece.from === "surname") { c.each(String.raw`(?<![가-힣])${body}(?=[ \t]?(?:씨|님|고객|${alt(NAME_TITLE_WORDS)}))`, "gu", "name"); continue; }
    // 한 글자 조각(박 · 김씨의 김)은 이름 자리에서만 — 씨 · 님 · 직함 · 조사 앞, 띄운 이름 말(드림 · 엄마 · 이름으로 · 번호) 앞, 줄 끝 · 홀로, 자기 소개 · 끝인사 뒤
    //   (1박 2일 · 김 두 봉지 · 박 터지게는 그대로)
    if (piece.text.length === 1) {
      c.each(String.raw`(?<![\p{L}\d])${body}(?=[ \t]?(?:씨|님|${alt(NAME_TITLE_WORDS)})|${PIECE_TAIL}|[ \t]+(?:${alt(SINGLE_NEXT)}|${BLOCK})|[ \t.!~,]*(?:$|\n)|[ \t]+[\p{Script=Latin}]|[ \t]?[,，/])`, "gu", "name", (m) => {
        const at = m.index ?? 0, view = c.view, after = view.slice(at + 1, at + 4);
        // 뒤가 영문 낱말 · 쉼표뿐이면 앞이 이름 자리(이름표 · 자기 소개 · 끝인사)일 때만
        if (!/^(?:[ \t]+\p{Script=Latin}|[ \t]?[,，/](?![ \t.!~,]*(?:$|\n)))/u.test(after)) return true;
        return COMMON_BEFORE.test(view.slice(Math.max(0, at - 24), at)) || /(?:[Ii]t'?s|[Bb]est,|[Tt]hanks,?|[Rr]egards,|-)\s?$/u.test(view.slice(Math.max(0, at - 12), at));
      });
      continue;
    }
    // 두 글자 넘는 한글 조각은 끝 · 낱자 · 조사 · 이다 꼴 · 사람 이름 뒤에 붙는 말(PERSON_TAIL_WORDS — 지호이름으로 · 지호생일 · 서진한테서 · 김준드림)로 이어지면 이름이다(대조 7차 막음 1 나).
    //   흔한 낱말이기도 한 조각(지우 · 하나 · 수정)도 같다 — 낱말 뜻으로 쓴 자리도 가린다(대조 9차). 다른 글자로 이어지면 낱말 속이라 둔다(현수막 · 하늘색 · 한별자리)
    // 칸에 이름만 적고 글에는 성을 붙여 쓴 꼴(칸 민수 · 글 김민수가 · 남궁민수가)도 같은 사람이다(대조 8차 권함 2) — 성 + 조각 전체를 가린다
    const surnamed = piece.text.length === 2 && piece.from === "field" ? `(?:${alt([...COMPOUND_SURNAMES])}|[${SURNAME_CHARS}])?` : "";
    c.each(String.raw`(?<!\p{L})${surnamed}${body}${PIECE_AFTER}`, "gu", "name", () => true, on);
  }
}
/** 전화 칸 · 메일 칸 — 같은 값이면 줄 전체를 가린다(구분 글자 무관) */
function claimFieldMail(c: Claims, email: string | undefined | null) {
  const mail = normalizeText(email ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(mail)) return;
  c.each(String.raw`(?<![A-Za-z0-9._%+-])${escapeRegExp(mail)}(?![A-Za-z0-9-])`, "giu", "mail");
}
function claimFieldPhone(c: Claims, phone: string | undefined | null) {
  const digits = shadowText(normalizeText(phone ?? ""), true).replace(/\D/g, "");
  if (digits.length < 7) return;
  const variants = new Set([digits]);
  if (digits.startsWith("0")) variants.add(`82${digits.slice(1)}`);
  if (digits.length >= 10) variants.add(digits.slice(-8));
  for (const value of [...variants].sort((a, b) => b.length - a.length)) c.each(String.raw`(?<![\d+])${value.startsWith("82") ? String.raw`\+?[ \t]?` : ""}${value.split("").join(String.raw`[^\d\p{L}\n]{0,3}`)}(?!\d)`, "gu", "number");
}
function claimNames(c: Claims, field: string | undefined) {
  const { full, given } = nameParts(field);
  for (const name of full.sort((a, b) => b.length - a.length)) {
    if (/^[가-힣]+$/.test(name)) {
      // 세 글자 넘는 이름은 어디서든(붙여 쓰거나 한 자씩 띄워도 — 안녕하세요박민수입니다 · 박 민 수) · 두 글자 이름은 '입니다 · 씨' 같은 뒷말이나 '저는' 같은 앞말이 있을 때만
      if (name.length >= 3) c.each([...name].join(String.raw`(?:\s?|[\-.,/*_·]{1,2})`), "gu", "name");
      else { c.each(`(?<![가-힣])${name}${NAME_AFTER}`, "gu", "name"); c.each(`${NAME_INTRO}${name}`, "giu", "name"); }
    } else if (/\s/.test(name)) c.each(String.raw`(?<![A-Za-z])${name.split(/\s+/).map(escapeRegExp).join(String.raw`[\s\-.]+`)}(?![A-Za-z])`, "giu", "name");
    else if (/^[A-Za-z]{3,}$/.test(name)) {
      // 영문 이름 한 조각은 앞말 · 뒷말이 있을 때 그 모양 그대로만(Will you · Rose cake · May 5 는 이름이 아니다)
      c.each(String.raw`(?<![A-Za-z])${escapeRegExp(name)}(?![A-Za-z])${NAME_AFTER_EN}`, "gu", "name");
      c.each(String.raw`${NAME_INTRO_EN}${escapeRegExp(name)}(?![A-Za-z])`, "gu", "name");
    }
  }
  // 이름 칸 조각은 문맥 없이 낱말 경계에서 모두(여러 조각을 이은 꼴 · 한 자씩 띄운 꼴은 위에서 먼저)
  claimFieldNames(c, field);
  for (const name of given) {
    c.each(`(?<![가-힣])${name}${NAME_AFTER}`, "gu", "name");
    c.each(`${NAME_INTRO}${name}`, "giu", "name");
  }
  // '○○ 이름으로 · ○○ 명의로' — 성으로 시작하는 세 글자(복성은 네 글자) 이름
  c.each(String.raw`(?<![가-힣])([가-힣]{3,4})\s?(?:이름|명의)\s?(?:으로|로)`, "gud", "name", (m) => {
    const name = m[1], at = m.indices?.[1];
    if (!at || NOT_OWNER.has(name)) return null;
    return personName(name) ? { start: at[0], end: at[1] } : null;
  });
  claimIntroNames(c);
  claimLabeledNames(c);
  claimWeakLabeledNames(c);
  claimLooseNames(c);
  claimSecondNames(c);
}

/** 이름 + 말끝을 나눈다 — 이름 모양(성 + 두 글자 · 복성 + 두 글자)이고 말끝이 표(tails)에 있을 때 이름 길이, 아니면 0 */
function splitName(token: string, tails: ReadonlySet<string>, allowTwo = false): number {
  for (const n of [3, 4, 2]) {
    if (n > token.length || !tails.has(token.slice(n))) continue;
    const name = token.slice(0, n);
    if (predicateWord(token, token.slice(n))) continue;
    if (n === 2 ? allowTwo && nameShape(name) && !NOT_NAME_WORD.test(name) && !NAME_LAST_NOT.has(name[1]) && josaFits(name[1], token.slice(2) || "이에요") : personName(name) && (!/^(?:으로|로)/.test(token.slice(n)) || josaFits(name[n - 1], token.slice(n).startsWith("으") ? "으로" : "로"))) return n;
  }
  return 0;
}
/** 자기 소개 뒤 말끝(박지호입니다 · 박지호라고 · 홍길동이고요 · 김민수인데요) — 빈 말끝은 띄어 쓴 '입니다'가 뒤따를 때 */
const INTRO_TAILS = new Set(["입니다", "입니당", "이에요", "예요", "이에여", "예여", "이라고", "라고", "이고요", "이구요", "고요", "구요", "이고", "인데요", "인데", "이요", "임다", ""]);
const QUOTE_TAILS = new Set(["이라고", "라고"]);
const SPACED_COPULA = /^[ \t]+(?:입니다|이에요|예요|이라고|라고|이고요|인데요)(?![가-힣])/u;
/**
 * 자기 소개(약속 G4) — 이름 칸과 다른 이름도: 저는 X라고 합니다 · 저는 X입니다 · 인사 뒤 'X입니다' · 글 첫머리 'X입니다.' ·
 *   '[주문 · 예약 · 문의 · 연락 · 전화 · 구매 · 결제 · 입금 · 신청 · 방문 · 상담]한 X입니다 · 인데요' · '예약은 X로 했어요'.
 *   이름은 이름 모양이어야 한다(성 + 두 글자). 두 글자 이름은 '저는 X라고'에서만(저는 학생입니다 · 저는 주부입니다는 아니다)
 */
function claimIntroNames(c: Claims) {
  const view = c.view;
  const take = (source: string, tails: ReadonlySet<string>, allowTwo = false) => c.each(source, "gud", "name", (m) => {
    const at = m.indices?.[1];
    if (!at) return null;
    const token = m[1];
    for (const n of [3, 4, 2]) {
      const tail = token.slice(n);
      if (n > token.length || !tails.has(tail)) continue;
      if (tail === "" && !copulaAfter(c.text.slice(at[1]))) continue;
      if (splitName(token, new Set([tail]), allowTwo && QUOTE_TAILS.has(tail)) === n) return { start: at[0], end: at[0] + n };
    }
    return null;
  });
  const TOKEN = String.raw`([가-힣]{2,10})(?=$|[^가-힣])`;
  take(String.raw`(?:(?<![가-힣])저는|(?<![가-힣])전|본인은)[ \t]?${TOKEN}`, INTRO_TAILS, true);
  take(String.raw`(?:(?<![가-힣])저|(?<![가-힣])네)[ \t,]+${TOKEN}`, INTRO_TAILS);
  // 뒷말로 본다(자리와 상관없이) — 'X(이)라고 합니다 · 해요', 'X(으)로 예약 · 주문했', '-(으)ㄴ · 던 X입니다'
  take(String.raw`(?<![가-힣])${TOKEN}(?=[ \t]?(?:합니다|해요|하는데|하고|합니당|하구요|한답니다))`, QUOTE_TAILS, true);
  // 'X(으)로 예약했 · 주문해 뒀'처럼 끝난 일만(한정식으로 예약하고 싶어요는 상품이다)
  take(String.raw`(?<![가-힣])([가-힣]{3,6})(?=[ \t]?(?:예약|주문|접수|결제|신청|예매)[ \t]?(?:했|해[ \t]?(?:놨|뒀|둠|드렸)|됐|되어|돼[ \t]?있|해[ \t]?놓))`, new Set(["으로", "로"]));
  c.each(String.raw`(?<=(?<![가-힣])([가-힣]{1,6})[ \t])([가-힣]{3,10})(?=$|[^가-힣])`, "gud", "name", (m) => {
    const before = m[1], at = m.indices?.[2];
    const last = before[before.length - 1];
    // 앞 낱말이 꾸미는 꼴(-ㄴ · -은 · -던: 남긴 · 상담받은 · 했던)일 때만
    if (!at || !(/던$/.test(before) || (isHangul(last) && (last.charCodeAt(0) - 0xac00) % 28 === 4))) return null;
    for (const n of [3, 4]) {
      const tail = m[2].slice(n);
      if (!INTRO_TAILS.has(tail) || splitName(m[2], new Set([tail])) !== n) continue;
      if (tail === "" && !copulaAfter(c.text.slice(at[0] + n))) continue;
      return { start: at[0], end: at[0] + n };
    }
    return null;
  });
  take(String.raw`(?:안녕하세요|안녕하십니까|안녕하세여|안녕하세용|반갑습니다|수고하십니다|수고하세요)[\s,.!~]*${TOKEN}`, INTRO_TAILS);
  take(String.raw`^[\s]*${TOKEN}`, INTRO_TAILS);
  take(String.raw`(?:주문|예약|문의|연락|전화|구매|결제|입금|신청|방문|상담|등록|가입|접수|예매)[ \t]?(?:한|했던|했었던|하신|드린|드렸던|해[ \t]?둔|해[ \t]?드린)[ \t]?${TOKEN}`, INTRO_TAILS);
  take(String.raw`(?:예약|주문|입금|신청|접수|예매|결제)(?:은|는)[ \t]?([가-힣]{3,10})(?=[ \t]?(?:했|해|하|되|돼|넣|부탁))`, new Set(["으로", "로"]));
}

/** 여린 이름표 뒤 이름의 근거 — 이다 꼴 · 높임말 · 끝 · 쉼표 · 생일 · 명의 · 앞으로 */
const WEAK_NAME_AFTER = /^[ \t]?(?:님|씨|선생님|명의|이름|생일|생신|앞으로|께|에게|한테)/u;
/** 이름 뒤 괄호(나이 · 관계 — 이혜원(32) · 박지안(6세))를 건넌다 */
const skipNameParen = (after: string) => after.replace(/^[ \t]*[(（][^)）\n]{1,10}[)）]/u, "");
/** 이름 뒤 이다 꼴 — 띄어 쓴 것(이혜원 입니다) 또는 괄호 뒤에 붙은 것(안미숙(58)입니다) */
const copulaAfter = (after: string) => { const rest = skipNameParen(after); return SPACED_COPULA.test(rest) || (rest !== after && NAME_COPULA.test(rest)); };
/** 이름씨구 — 이름 자리 뒤에 이어지면 이름이 아니라 상품 말(정기권 회원 · 한라봉 2박스 · 이용권 사용 · 홍삼정 구매) */
const PRODUCT_AFTER = /^[ \t]?(?:\d+\s?(?:박스|개|팩|병|장|판|세트|봉|kg|g|인분|통|단|묶음|상자)|(?:회원|사용|구매|주문|결제|이용|예약|신청|구독|충전|포장|배송|선물|세트|상품|메뉴|추가)(?![가-힣]))/u;
/**
 * 이름 뒤 근거 한 함수(약속 G4) — 붙은 말끝(이다 꼴 · 높임말) · 띄어 쓴 이다 꼴 · 끝 · 구분 글자 · 괄호(나이 · 관계) 뒤 이다 꼴 · 다음 낱말 종류.
 *   자기 소개 · 센 이름표 · 여린 이름표 · 둘째 이름이 모두 이 함수를 쓴다
 */
function nameEvidence(text: string, end: number, tail = ""): boolean {
  if (tail && (NAME_COPULA.test(tail) || /^(?:님|씨|께|에게|한테)/u.test(tail))) return true;
  const raw = text.slice(end);
  if (NAME_NEXT_KIND.test(raw)) return true;
  const after = skipNameParen(raw);
  return NAME_AFTER_WORD.test(after) || WEAK_NAME_AFTER.test(after) || NAME_NEXT_KIND.test(after) || SPACED_COPULA.test(after) || (after !== raw && NAME_COPULA.test(after));
}
/** 이름 뒤 다음 낱말의 종류가 근거(약속 G4) — 사람 이름표 · 여는 괄호 · 수 + 나이 · 사람 단위(7살 · 두 명) */
const NAME_NEXT_KIND = /^[ \t]?(?:[(（]|(?:넣어|써\s?주|새겨|적어)|\d+\s?(?:살|세|명|개월|학년|분)|(?:한|두|세|네|다섯)\s?(?:명|분|살)|(?:신랑|신부|엄마|아빠|아이|딸|아들|남편|아내|이름|성함|연락처|전화|번호)(?![가-힣]))/u;
function claimWeakLabeledNames(c: Claims) {
  const view = c.view;
  const strong = [...view.matchAll(new RegExp(NAME_LABEL, "gu"))].map((m) => m.index ?? 0);
  for (const m of view.matchAll(WEAK_NAME_LABEL)) {
    const word = m[0].replace(/명$/, "");
    if (NOT_PERSON_LABEL.has(word) || (!/^(?:엄마|아빠|어머니|어머님|아버지|아버님|남편|아내|와이프|딸|아들|아이|자녀|동생|언니|오빠|누나|형|할머니|할아버지|손녀|손자|조카|친구|신랑|신부|대표|원장|사장|선생님|담임|강사|기사)$/.test(word) && !/[자인주]$/.test(word))) continue;
    const end = (m.index ?? 0) + m[0].length;
    const sep = /^[ \t]?(?:(?:은|는|이|가|의)(?=[ \t]|[:：=]))?[ \t]?(?:[:：=][ \t]?)?/u.exec(view.slice(end));
    const at = end + (sep?.[0].length ?? 0);
    if (at === end || strong.some((start) => start >= at && start <= at + 3)) continue;
    const token = /^[가-힣]{3,12}/u.exec(view.slice(at))?.[0];
    if (!token) continue;
    for (const n of [3, 4]) {
      const name = token.slice(0, n), tail = token.slice(n);
      if (n > token.length || !personName(name) || !NAME_TAIL_RUN.test(tail)) continue;
      const after = view.slice(at + token.length);
      if (predicateWord(token, tail)) continue;
      void after;
      if (!nameEvidence(c.text, at + token.length, tail)) continue;
      c.claim(at, at + n, "name");
      break;
    }
  }
}

/** 한 문장의 둘째 이름(약속 G4) — 'A가 아니라 B' · 'A, B' · 'A와 B' — 가린 이름 뒤 같은 문장의 이름 모양 낱말 */
function claimSecondNames(c: Claims) {
  for (const span of c.spans.filter((item) => item.kind === "name")) {
    const view = c.view;
    const rest = view.slice(span.end, span.end + 40).split(/[.!?\n]/)[0];
    const m = /^[가-힣]{0,4}[ \t]?(?:아니라|아니고|말고|대신에?|아닌)[ \t,]?([가-힣]{3,10})(?=$|[^가-힣])|^[가-힣]{0,3}[ \t]?(?:,|와|과|랑|이랑|하고|및|그리고)[ \t]?([가-힣]{3,10})(?=$|[^가-힣])/u.exec(rest);
    const token = m?.[1] ?? m?.[2];
    if (!m || !token) continue;
    const start = span.end + m[0].length - token.length;
    for (const n of [3, 4]) {
      const tail = token.slice(n);
      if (n > token.length || !personName(token.slice(0, n)) || !NAME_TAIL_RUN.test(tail)) continue;
      if (!nameEvidence(c.text, start + token.length, tail)) continue;
      c.claim(start, start + n, "name");
      break;
    }
  }
}

/**
 * 낱말 하나에서 이름의 길이 고르기(0 = 이름 아님) — 성 + 이름(세 글자 · 복성은 네 글자) 뒤에 조사 · 어미만 남을 때 이름이다.
 *   셋째 글자부터가 둘째 글자 받침에 맞는 말끝 하나면(지우예요 · 서준이에요) 두 글자 이름. 두 글자 이름 · 셋째 글자가 조사 · 동사 끝 같은 이름(장소는 · 조정해)은
 *   근거(이다 꼴 · 높임말 · ':' · 글 끝)가 있어야 한다. 이름표 뒤 흔한 낱말(변경은 · 추가로 · 한글로 · 연결해)은 이름이 아니다.
 */
function pickName(word: string, evidence: (rest: string) => boolean, allowTwo: boolean, loose = false): number {
  const n = pickNameLength(word, evidence, allowTwo);
  if (!n) return 0;
  const name = word.slice(0, n), tail = word.slice(n);
  // 술어 끝(오시나요의 '오시나' + '요')은 이름이 아니다
  if (predicateWord(word, tail)) return 0;
  // 이름 모양 한 곳(nameShape). 센 이름표 + ':' 같은 뚜렷한 근거(loose)면 세 글자 넘는 이름은 성만 맞아도 받는다(표에 없는 글자의 이름)
  if (nameShape(name)) return n;
  return loose && n >= 3 && (SURNAMES.has(name[0]) || COMPOUND_SURNAMES.has(name.slice(0, 2))) && !NOT_NAME_WORD.test(name) ? n : 0;
}
function pickNameLength(word: string, evidence: (rest: string) => boolean, allowTwo: boolean): number {
  if (word.length < 2 || JOSA_RUN.test(word) || NOT_NAME_WORD.test(word) || NEGATIVE_AN.test(word) || NOT_NAME.some((item) => !item.endsWith(" ") && word.startsWith(item))) return 0;
  const valid = (n: number) => n <= word.length && NAME_TAIL_RUN.test(word.slice(n));
  // 두 글자 이름도 성으로 시작해야 한다(약속 G4 — 초코 · 계신 · 있나는 이름이 아니다)
  const two = () => (allowTwo && SURNAMES.has(word[0]) && valid(2) && evidence(word.slice(2)) ? 2 : 0);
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
    const sep = /^[ \t]?(?:(?:은|이)(?=[ \t]|[:：=]|$)|는|가|의)?[ \t]?([:：=]|\n)?[ \t]?/u.exec(view.slice(label.end));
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
    const evidenceAt = (wordEnd: number) => (tail: string) => colon || nameEvidence(c.text, wordEnd, tail);
    // 띄운 성(김 영희 · 김 영희로)
    const spaced = /^([가-힣])[ \t]([가-힣]{2,8})/u.exec(rest);
    if (spaced && SURNAMES.has(spaced[1])) {
      const n = pickName(spaced[1] + spaced[2], evidenceAt(at + spaced[0].length), false);
      if (n >= 3) { c.claim(at, at + n + 1, "name"); continue; }
    }
    const word = /^[가-힣]{2,12}/u.exec(rest)?.[0];
    if (!word) continue;
    // 이름 뒤 수 + 단위(예약자: 성인 2명)면 사람 이름이 아니라 인원이다
    if (/^[ \t]?\d+\s?(?:명|개|분|인|세트|장|팀)/u.test(c.text.slice(at + word.length))) continue;
    let n = pickName(word, evidenceAt(at + word.length), true);
    // 센 이름표 뒤는 이름 글자 표를 보지 않는다 — '성 + 한글'이면 받는다(김말순 · 피정숙 · 남궁옥분). 다만 칸 값이 이름 하나일 때만:
    //   뒤가 근거(끝 · 구분 글자 · 이다 꼴 · 괄호 · 사람 단위)여야 하고, 이름씨구(정기권 회원 · 한라봉 2박스 · 이용권 사용)면 상품 말이다
    if (!n) {
      const m = pickNameLength(word, evidenceAt(at + word.length), false);
      const name = word.slice(0, m), tail = word.slice(m);
      const surname = SURNAMES.has(name[0]) || COMPOUND_SURNAMES.has(name.slice(0, 2));
      if (m >= 3 && surname && !NOT_NAME_WORD.test(name) && !predicateWord(word, tail) && nameEvidence(c.text, at + word.length, tail) && !PRODUCT_AFTER.test(c.text.slice(at + word.length))) n = m;
    }
    if (n) c.claim(at, at + n, "name");
  }
}

/** 이름 뒤 높임말 · 가족 말 — 이름표 없이도 사람 이름이다(김영희 씨 앞으로 · 박지호 어머니예요) */
/** 이름표 · 번호와 이름 사이 구분 한 표(약속 G4) — 빈칸 · 줄바꿈 하나 · 쉼표 · 빗금 · 콜론 · 여는 괄호 */
const NAME_SEP = String.raw`[ \t]?(?:[,/:：(（]|\n)?[ \t]?`;
/** 이름 뒤 직함 표 한 곳(약속 G4) — 직함 + (님 · 쌤)?, 직함이 둘 이어져도(디자이너 쌤). 업종 직함(디자이너 · 트레이너 · 코치 · 매니저 · 플로리스트 · 프로)과 쌤 · 샘 */
const NAME_TITLE_WORDS = ["선생", "사장", "대표", "원장", "실장", "팀장", "과장", "부장", "차장", "기사", "교수", "작가", "강사", "디자이너", "트레이너", "코치", "매니저", "플로리스트", "프로", "대리", "주임", "고객", "회원", "쌤", "샘"];
const NAME_HONOR_SOURCE = String.raw`(?:씨|님|(?:${alt(NAME_TITLE_WORDS)})(?:[ \t]?(?:${alt(NAME_TITLE_WORDS)}))?(?:님|쌤)?)`;
const NAME_HONOR = ["씨", "님", ...NAME_TITLE_WORDS.flatMap((word) => [`${word}님`, word])];
/** '씨' 뒤 씨앗 말(고구마 씨 뿌리기 · 수박 씨를 심어요)은 높임말이 아니다 */
const SEED_AFTER = /^[ \t]?(?:뿌리|심|앗|발아|를|을|가\s?(?:나|자라|싹)|없는|있는|빼)/u;
const NAME_KIN = ["어머니", "어머님", "아버지", "아버님", "엄마", "아빠", "학부모", "보호자", "할머니", "할아버지"];
/** 사람 이름이 아닌 세 글자 — 직함 · 역할 · 모임(부원장님 · 경비원님 · 유치원 엄마) */
const ROLE_WORDS = new Set([
  "부원장", "부사장", "부대표", "부회장", "부팀장", "부실장", "부동산", "이사장", "정비사", "조리사", "주방장", "편집장", "공장장", "구청장", "도지사", "경비원", "배달원", "배송원", "배송자",
  "방문자", "방문객", "구독자", "구매자", "이용자", "사용자", "사회자", "신청자", "신입생", "예약자", "주문자", "문의자", "임대인", "임차인", "도우미", "마스터", "안내원", "진행자", "연구원",
  "연구자", "연출가", "연기자", "기술자", "기획자", "공무원", "공급자", "소유자", "소비자", "지배인", "지점장", "지휘자", "지도자", "지원자", "원어민", "전문가", "전임자", "전도사", "설계자",
  "반려인", "봉사자", "심사자", "고용주", "고객사", "유치원", "어린이", "한부모", "주말반", "오전반", "오후반", "저녁반", "방과후", "재학생", "졸업생", "수강생", "학부모", "보호자",
]);
const ROLE_END = /[장사객생가관단팀실부청처소회]$/;
/** 이름 끝 글자가 될 수 없는 글자 — 조사 · 술어 끝(정말로 · 오세요 · 이번엔) · 가게 · 지점 말(강남점 · 김밥집) */
const NAME_LAST_NOT = new Set([...WEAK_THIRD, ..."점집요다까엔만죠네님씨들께"]);
/** 이름 모양(약속 G4) — 성 + 두 글자(복성 + 두 글자), 직함 · 역할 · 흔한 낱말 · 직함 붙은 성(김대리 · 박과장)이 아니다 */
const personName = (word: string) =>
  ((word.length === 3 && SURNAMES.has(word[0])) || (word.length === 4 && COMPOUND_SURNAMES.has(word.slice(0, 2))))
  && !ROLE_WORDS.has(word) && !NOT_OWNER.has(word) && !ROLE_END.test(word) && !/^(?:우리|저희)/.test(word) && !NOT_NAME_WORD.test(word)
  && !NAME_LAST_NOT.has(word[word.length - 1]) && !NAME_TITLES.includes(word.slice(1)) && !NAME_SUFFIX_WORDS.includes(word.slice(1)) && nameShape(word);
/** 축하 · 기념 말(레터링 · 문구 속 이름 자리: 축 김영철 정년퇴임 · 박지안 돌 축하) */
const CELEBRATION = String.raw`(?:정년\s?퇴임|퇴임|퇴직|승진|생일|생신|결혼|개업|창업|돌|백일|환갑|칠순|팔순|구순|고희|졸업|입학|취임|전역|합격|당선|은퇴|수상|기념)`;
function claimLooseNames(c: Claims) {
  // 축하 문구 속 이름(약속 G4) — '축(하) + 이름' 또는 '이름(님 · 씨) + 축하 말', 이름 모양만
  c.each(String.raw`(?<![가-힣])(?:(?:축|祝)(?:하|하해)?[ \t]?)?([가-힣]{3,4})(?:[ \t]?(?:님|씨|선생님|교수님|부장님|과장님|팀장님|원장님|대표님))?[ \t]?${CELEBRATION}(?![가-힣]{2})`, "gud", "name", (m) => {
    const at = m.indices?.[1];
    return at && personName(m[1]) ? { start: at[0], end: at[1] } : null;
  });
  c.each(String.raw`(?<![가-힣])(?:축|祝)[ \t]([가-힣]{3,4})(?=[ \t]|$)`, "gud", "name", (m) => {
    const at = m.indices?.[1];
    return at && personName(m[1]) ? { start: at[0], end: at[1] } : null;
  });
  c.each(String.raw`(?<![가-힣])([가-힣]{3,4})[ \t]?(${NAME_HONOR_SOURCE}|${alt(NAME_KIN)})(?=$|[^가-힣]|(?:${JOSA_ALT})+(?![가-힣]))`, "gud", "name", (m) => {
    const at = m.indices?.[1];
    if (!at || !personName(m[1])) return null;
    if (m[2] === "씨" && SEED_AFTER.test(c.view.slice(m.index + m[0].length))) return null;
    // 가족 말 뒤에는 '이다' 꼴이나 글 끝이 와야 한다(유치원 엄마들 · 우리집 엄마 손맛은 이름이 아니다)
    if (NAME_KIN.includes(m[2])) {
      const after = c.view.slice(m.index + m[0].length);
      if (!NAME_COPULA.test(after) && !NAME_AFTER_WORD.test(after)) return null;
    }
    return { start: at[0], end: at[1] };
  });
  // 번호 바로 앞 이름(약속 G4: 김영희 010-… · 홍길동(010-…) · 홍길동 / 010-… · 이수진, 010-…) — 이름 모양만
  for (const span of c.spans.filter((item) => item.kind === "number" || item.kind === "local")) {
    const m = new RegExp(String.raw`(?<![가-힣])([가-힣]{3,4})${NAME_SEP}$`, "u").exec(c.view.slice(Math.max(0, span.start - 10), span.start));
    if (!m) continue;
    const start = span.start - m[0].length;
    if (personName(m[1])) c.claim(start, start + m[1].length, "name");
  }
  // 번호 바로 뒤 이름(국민 123456-01-234567 김민수 · 010-1234-5678 홍길동) — 세 글자(복성은 네 글자) 이름만
  for (const span of c.spans.filter((item) => item.kind === "number" || item.kind === "local")) {
    const m = new RegExp(String.raw`^${NAME_SEP}(?:(?:예금주|명의|이름|성함)[ \t]?(?:은|는|:|：)?[ \t]?)?([가-힣]{3,10})`, "u").exec(c.view.slice(span.end, span.end + 32));
    if (!m) continue;
    const word = m[1], start = span.end + m[0].length - word.length, wordEnd = start + word.length;
    const n = pickName(word, (tail) => NAME_COPULA.test(tail) || NAME_AFTER_WORD.test(c.view.slice(wordEnd)), false);
    if (n >= 3 && personName(word.slice(0, n))) c.claim(start, start + n, "name");
  }
}

/* ---------------- 4층 쓰임 ---------------- */
function claimAll(text: string, options: { name?: string; phone?: string | null; email?: string | null; strict: boolean }): Claims {
  const c = new Claims(text, shadowText(text, options.strict), options.strict);
  // 손님이 칸에 적은 메일 · 전화는 정해진 값 — 다른 규칙보다 먼저 줄 전체를 차지한다(뒷번호 9876-5432 의 앞 조각만 가려지지 않게)
  claimFieldMail(c, options.email);
  claimLinks(c);
  claimFieldPhone(c, options.phone);
  // 이름 칸 조각이 고유어 숫자 꼴(하나)이면 숫자 읽기보다 먼저 이름 자리를 본다(예약자 하나 4명 · 010-…, 하나 — 대조 8차 권함 3). 이름 자리가 없으면(하나 120000원) 숫자 · 값 차례로 간다
  claimFieldNames(c, options.name, (piece) => Object.hasOwn(NATIVE_DIGITS, piece.text));
  claimPlates(c);
  // 번지 · 도로명은 값보다 먼저 — '을지로3가 12-3'의 12-3 은 날짜가 아니다(뒤에 단위 · 숫자가 오면 주소가 아니라서 값을 빼앗지 않는다)
  claimStreets(c);
  // 비밀번호 · 현관 번호는 값보다 먼저(1234번 누르세요 · 유효기간 12/27) — 가리기만(초안 검사는 번호를 하나라도 더 본다)
  if (!c.strict) claimSecrets(c);
  // 값은 옆 값이 차지되면 풀리는 것이 있다(12/24, 12/25) — 새로 차지한 것이 없을 때까지
  for (let pass = 0; pass < 4 && claimValues(c) > 0; pass++);
  // 숫자 먼저(가리기 숙제 2026-12-21) — 전화 · 계좌 · 카드 꼴 덩어리는 주문 번호 규칙 · 아이디 규칙보다 먼저 번호다.
  //   이름표 뒤 주문 번호(가장 센 근거)는 그 덩어리와 겹치지 않을 때만 남기고, 아이디를 통째로 가린 다음 번호 꼴을 차지하고, 그 뒤에야 주문 말 곁 영문 앞글자 번호를 남긴다
  if (!c.strict) claimOrderLabels(c, contactClusters(c));
  claimIds(c);
  claimContacts(c);
  if (!c.strict) claimOrderWords(c);
  claimUnits(c);
  claimNumbers(c);
  claimNames(c, options.name);
  return c;
}

const TAG: Record<Exclude<Kind, "keep">, string> = { mail: "[메일]", link: "[링크]", id: "[아이디]", search: "[아이디]", number: "[번호]", local: "[번호]", address: "[주소]", plate: "[차량번호]", secret: "[가림]", name: "[이름]" };
export type MaskResult = { text: string; hits: number };
/** AI 에 보내기 전 문의 글 가리기 — 이름 · 연락처 칸은 아예 보내지 않고(lib/cs-reply/server.ts), 글 속에 손님이 적은 것을 가린다 */
export function maskInquiry(message: string, field?: string | null | MaskFields, limit = 2000): MaskResult {
  const text = normalizeText(message);
  const fields: MaskFields = typeof field === "object" && field !== null ? field : { name: field };
  const spans = claimAll(text, { name: fields.name ?? undefined, phone: fields.phone, email: fields.email, strict: false }).spans.filter((span) => span.kind !== "keep").sort((a, b) => a.start - b.start);
  let out = "", at = 0;
  for (const span of spans) { out += text.slice(at, span.start) + TAG[span.kind as Exclude<Kind, "keep">]; at = span.end; }
  out += text.slice(at);
  return { text: cutChars(out, limit).trim(), hits: spans.length };
}

/* ---- 초안 검사가 쓰는 연락처 열쇠 ---- */
type ContactKind = "mail" | "link" | "id" | "search" | "number" | "local";
type ContactToken = { kind: ContactKind; hit: string; key: string; alt: string[]; digits?: string; groups?: NumberGroup[]; seps?: string[]; source?: string; role?: "phone" | "account"; host?: string; path?: string; platform?: string; term?: string };
const ACCOUNT_LABEL = /(?:은행|계좌|뱅크|예금주|입금|송금|이체|bank|account)\s?(?:번호|주소)?\s?(?:은|는|:|：)?\s?$/i;
/** 은행 이름만으로 계좌라고 보는 말(번호 바로 앞) — 도시 이름이기도 한 은행(부산 · 제주 · 대구 · 광주 · 경남 · 전북)은 '은행 · 계좌'가 같이 있어야(부산 051-… 은 가게 전화) */
const BANK_NAME = /(?:국민|신한|우리|하나|농협|기업|산업|카카오뱅크|카뱅|토스뱅크|케이뱅크|새마을금고|새마을|우체국|SC제일|씨티|수협|신협)[:：]?$/i;
/** 영문 은행 글자 — 앞에 다른 영문이 붙으면 아이디 · 낱말의 끝이다(jinh02 의 nh). 빈칸을 없애지 않은 글에서 본다(Roy NH 02-… 의 NH 는 은행) */
const BANK_LETTERS = /(?<![A-Za-z])(?:IBK|NH|KB)\s?[:：]?\s*$/i;
/** 번호가 계좌로 쓰인 자리인가 — 바로 앞의 계좌 말 · 은행 이름(계좌는 … · 국민 …) 또는 번호 바로 뒤의 '계좌로 · 입금'(우리 02-123-4567 계좌로) */
function accountSpot(clean: string, start: number, end: number): boolean {
  // 계좌 말과 번호 사이의 줄표 · 밑줄(계좌-1002-… · 카뱅_3333-…)은 건너뛴다
  const before = clean.slice(Math.max(0, start - 14), start).replace(/[-_.]\s?$/, "");
  return ACCOUNT_LABEL.test(before) || BANK_NAME.test(before.replace(/\s+/g, "")) || BANK_LETTERS.test(before) || /^\s?(?:번\s?)?(?:으로|로)?\s?(?:계좌|입금|송금|이체)/.test(clean.slice(end, end + 10));
}
/** 검색어 비교 모양 — 빈칸 · 따옴표 · 점을 뺀 작은 글자 */
/** 완성형 한글만 든 말은 정리 · 줄임이 그대로다(정리 · NFKC · 소문자 모두 바꾸지 않는다) — 긴 낱말을 여러 번 견줄 때 정리를 건너뛴다(대조 11차 4) */
const HANGUL_ONLY = /^[가-힣]*$/u;
const compactTerm = (value: string) => (HANGUL_ONLY.test(value) ? value : normalizeText(value).replace(/[\s'"“”‘’「」『』.·\-_]+/g, "").toLowerCase());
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
      const role = accountSpot(clean, span.start, span.end) ? "account" : "phone";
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
/**
 * 번호 꼬리 한 곳(약속 D1) — 근거 번호 바로 뒤의 내선(내선 89 · ext. 89) · 이어 번호(~8 · /9 · , 9) · 샵 번호(#3 · (#3) · (3번))는 번호의 일부다.
 *   근거에 같은 번호 + 같은 꼬리 숫자가 있을 때만 둔다(값 단위가 붙으면 꼬리가 아니다: ~8시 · , 3명)
 */
const NUMBER_TAIL = /^(?:\s?[,(]?\s?(?:내선|ext\.?|extension|교환)\s?(?:번호)?\s?:?\s?(\d{1,6})|\s?[~～/,]\s?(\d{1,4})(?![\d.:\-]|\s?(?:원|월|일|시|분|초|명|개|층|호|%|세|살|박|인|년|주|kg|g|cm|mm|m|번째|차|회))|\s?[(（]\s?#?\s?(\d{1,4})\s?번?\s?[)）]|\s?#\s?(\d{1,4})(?!\d))/iu;
/** 근거에서 읽은 허락 목록 — 한 초안 검사 안에서 본문 · 확인할 것 줄마다 같은 근거를 다시 읽지 않게 마지막 근거 하나를 기억한다(대조 7차 막음 2) */
type FactIndex = { factTokens: ContactToken[]; allowedWords: LeadAllowed; keys: Set<string>; factPlatforms: Set<string>; phones: string[]; factNumbers: Set<string>; links: ContactToken[]; mailHosts: Set<string>; factsText: string };
let lastFacts: { facts: string; index: FactIndex } | null = null;
function factIndex(facts: string): FactIndex {
  if (lastFacts?.facts === facts) return lastFacts.index;
  const factTokens = tokensOf(facts);
  const allowedWords = leadAllowed(facts);
  const factPlatforms = new Set(factTokens.flatMap((token) => (token.platform && token.platform !== "?" ? [token.platform] : [])));
  for (const code of factPlatforms) allowedWords.add(PLATFORM_KEY(code));
  const index: FactIndex = {
    factTokens, allowedWords, factPlatforms,
    keys: new Set(factTokens.flatMap((token) => [token.key, ...token.alt])),
    phones: factTokens.filter((token) => token.kind === "number" && token.role === "phone").map((token) => token.digits ?? ""),
    factNumbers: new Set(factTokens.filter((token) => token.kind === "number").map((token) => `${token.role}:${token.digits}`)),
    links: factTokens.filter((token) => token.kind === "link"),
    mailHosts: new Set(factTokens.filter((token) => token.kind === "mail").map((token) => token.key.slice(token.key.indexOf("@") + 1)).filter((host) => host.includes(".") && !FREE_MAIL.has(host))),
    factsText: normalizeText(facts),
  };
  lastFacts = { facts, index };
  return index;
}
export function foreignContacts(draft: string, facts: string): string[] {
  const { allowedWords, keys, factPlatforms, phones, factNumbers, links, mailHosts, factsText } = factIndex(facts);
  const foreign: string[] = [];
  const draftTokens = tokensOf(draft);
  const draftText = normalizeText(draft);
  // 같은 번호가 두 번 나오면 각 자리의 꼬리를 따로 본다(대조 7차 권함 3 — 늘 첫 자리만 보던 것)
  const nextAt = new Map<string, number>();
  for (const token of draftTokens) {
    // 번호 바로 뒤의 내선(02-123-4567 내선 89)은 근거에 같은 내선이 있을 때만 — 근거 번호여도 내선은 따로 본다
    if (token.kind === "number" || token.kind === "local") {
      const at = draftText.indexOf(token.hit, nextAt.get(token.hit) ?? 0);
      if (at >= 0) nextAt.set(token.hit, at + token.hit.length);
      const tail = at < 0 ? null : NUMBER_TAIL.exec(draftText.slice(at + token.hit.length));
      const tailDigits = tail ? (tail[1] ?? tail[2] ?? tail[3] ?? tail[4]) : "";
      const last = (token.digits ?? token.hit.replace(/\D/g, "")).slice(-4);
      if (tail && !new RegExp(String.raw`${last}[^\d\n]{1,14}${tailDigits}(?!\d)`, "u").test(factsText.replace(/(\d)[\s\-.](?=\d)/gu, "$1"))) { foreign.push(`${token.hit}${tail[0]}`); continue; }
    }
    if (keys.has(token.key)) continue;
    if (token.kind === "local") { if (!phones.some((phone) => phone.length > 7 && phone.endsWith(token.digits ?? "@"))) foreign.push(token.hit); continue; }
    if (token.kind === "number") { if (!numberBacked(token, factNumbers, phones)) foreign.push(token.hit); continue; }
    if (token.kind === "search") {
      // 검색어도 이끄는 말의 대상과 한 규칙(약속 D2 — targetForeign) + 플랫폼이 근거의 플랫폼이어야 한다
      if (searchTermForeign(token.hit, allowedWords) || !(token.platform === "search" || factPlatforms.has(token.platform ?? ""))) foreign.push(token.hit);
      continue;
    }
    if (token.kind === "link") {
      // 길 · 물음표 꼬리까지 근거와 같아야 한다(근거 링크보다 긴 길 · 꼬리는 버림, 약속 D1) — 가게 메일의 domain 은 맨 주소만,
      //   주소 속 아이디(instagram.com/가게)는 길이 그 아이디 한 마디일 때만 근거 아이디와 견준다. http 가 아닌 머리(kakaotalk:// · intent://)는 근거 주소와 같을 수 없다
      const host = token.host ?? "", path = token.path ?? "";
      const backed = (mailHosts.has(host) && path === "")
        || links.some((link) => link.host === host && path === link.path)
        || (/^\/@?[^/?#]+$/.test(path) && token.alt.some((key) => !key.startsWith("i:?:") && keys.has(key)));
      if (!backed) foreign.push(token.hit);
      continue;
    }
    if (token.kind === "id" && token.key.startsWith("i:?:") && keys.has(token.key)) continue;
    foreign.push(token.hit);
  }
  // 이미 연락처 열쇠로 판정한 구간은 비우고 이끄는 말을 본다(한 구간은 한 판정)
  let rest = normalizeText(draft);
  for (const token of draftTokens) rest = rest.split(token.hit).join(JUDGED);
  return [...foreign, ...leadTargets(rest, allowedWords), ...platformMeans(rest, allowedWords, compactTerm(facts))];
}

/*
 * 근거에 없는 연락 · 판매 플랫폼(약속 D2 · 대조 6차 12) — 표 한 곳(data/cs-reply/contact-platforms.json)의 플랫폼을 초안이 수단으로 쓰면
 *   (○○으로 연락 · ○○에서 구매 · ○○ 아이디 · ○○ DM) 근거 · 손님 글에 그 플랫폼(이름 · 주소)이 있어야 한다.
 *   strict 이름은 같은 마디의 연락 · 판매 말과 함께면, loose 이름(라인 · 당근 · 밴드 — 흔한 낱말과 같은 글자)은 메신저 말이 바로 붙거나 '(으)로 연락 · 문의'일 때만.
 */
const PLATFORM_ROWS = contactPlatforms.platforms.map((row) => ({ code: row.code, strict: row.strict, loose: row.loose, names: [...row.strict, ...row.loose].map(compactTerm) }));
const MESSENGER_HEAD = alt(contactPlatforms.messengerHeads);
const MEANS_VERB = alt(contactPlatforms.meansVerbs);
const PLATFORM_EDGE = String.raw`(?<![가-힣A-Za-z0-9])`;
const PLATFORM_SLOT = String.raw`(?:에서는|에서도|에서|으로는|으로도|으로|로는|로도|로|에|을\s?통해|를\s?통해|의)?`;
const PLATFORM_STRICT = new RegExp(String.raw`${PLATFORM_EDGE}(${labelSource(PLATFORM_ROWS.flatMap((row) => row.strict))})(?![A-Za-z0-9])${PLATFORM_SLOT}(?=\s?(?:${MESSENGER_HEAD})(?![가-힣])|[^.!?\n]{0,20}?(?:${MEANS_VERB}))`, "giu");
const PLATFORM_LOOSE = new RegExp(String.raw`${PLATFORM_EDGE}(${labelSource(PLATFORM_ROWS.flatMap((row) => row.loose))})(?:\s?(?:${MESSENGER_HEAD})(?![가-힣])|(?:으로|로)\s?(?:${alt(contactPlatforms.loosePlace)}))`, "giu");
function platformMeans(text: string, allowed: LeadAllowed, factsCompact: string): string[] {
  const out: string[] = [];
  for (const pattern of [PLATFORM_STRICT, PLATFORM_LOOSE]) {
    for (const m of text.matchAll(pattern)) {
      const name = compactTerm(m[1]);
      const row = PLATFORM_ROWS.find((item) => item.names.includes(name));
      if (!row || allowed.has(PLATFORM_KEY(row.code)) || row.names.some((alias) => factsCompact.includes(alias) && !(alias.length <= 2 && row.loose.map(compactTerm).includes(alias)))) continue;
      // 뒤에서 아니라고 하면(텔레그램으로는 연락드리지 않아요) 수단이 아니다
      if (/^[^.!?\n]{0,24}?(?:않|안\s?(?:해|하|받)|없|어려|못\s?(?:해|하|드)|불가|안\s?돼|안\s?됩)/u.test(text.slice((m.index ?? 0) + m[0].length))) continue;
      out.push(m[1]);
    }
  }
  return out;
}

/*
 * 이끄는 말의 대상(약속 D2) — 한 함수가 판정한다. 모양이 없는 연락 길(쿠팡에서 이블케이크 검색 · 이블페이에 가입 · 박사기 앞으로 송금 · 예금주는 박사기)도 버린다.
 *   장터 이름 표로 막지 않고 말로 본다.
 *   ① 이끄는 말을 두 갈래로 나눈다 — 다른 연락 길로 보내는 말(검색 · 친구 추가 · 팔로우 · 구독 · 설치 · 다운 · 가입 · 접속 · 송금 · 입금 · 이체)은 늘,
 *      어디에나 쓰는 말(입력 · 추가 · 찾 · 받 · 쳐 · 넣)은 같은 마디에 플랫폼 자리('○○에서 · ○○에', ○○ = 플랫폼 낱말)나 친구 · 채널 말이 있을 때만.
 *      이름씨로 쓴 '추가'(추가예요 · 추가 금액 · 2,000원 추가)는 이끄는 말이 아니다. 주문 · 결제 · 예약 · 신청은 '○○에서 · ○○에'만 본다.
 *   ② 이끄는 말 앞 같은 마디의 낱말(셋까지)을 거슬러 모은다 — 술어 꼴 · 이음 이름씨(후 · 뒤 · 전 · 때 · 시 · 다음)에서 멈춘다.
 *   ③ 조사(와 · 과 · 하고 · 랑 포함)를 떼고 흔한 낱말(data/cs-reply/lead-words.json)을 뺀 나머지 덩어리는 허락 목록의 이어진 낱말과 같아야 한다.
 *      허락 목록 = 근거의 이름 줄(가게 이름 · 채널 · 인스타그램 · 메일 · 예약 · 온라인 가게 주소 — 소개 · 상품 · 질문 같은 설명 줄은 아니다) + 가린 손님 글 + 이름표 없는 줄.
 *      빈칸 차이(동네빵집 / 동네 빵집)만 이어 붙여 견주고, 낱말 경계를 넘는 우연한 겹침('주문 케이크' 속 '문케이크')은 허락하지 않는다.
 *   이미 연락처 열쇠로 판정된 구간(번호 · 메일 · 링크 · 아이디)은 다시 보지 않는다 — 한 구간은 한 판정만 받는다(foreignContacts 가 그 구간을 비워 넘긴다).
 *   검색어 구간(claimIds 의 search)도 이 함수의 targetForeign 으로 판정한다.
 */
const LEAD_COMMON = new Set([...leadWords.nouns, ...leadWords.adverbs].map((word) => word.toLowerCase()));
const LEAD_PLATFORMS = new Set(leadWords.platforms.map((word) => word.toLowerCase()));
/**
 * 흔한 말 · 플랫폼 표에 든 말인가 — 표의 가장 긴 말보다 두 배 넘게 긴 말은 소문자로 바꿔도 표에 있을 수 없다(소문자는 글자 수를 반 아래로 줄이지 않는다).
 *   긴 낱말(되풀이 글 '깔고깔고…')을 낱말마다 통째로 소문자로 바꾸지 않는다(같은 결과, 대조 11차 4)
 */
const LEAD_WORD_MAX = Math.max(...[...LEAD_COMMON, ...LEAD_PLATFORMS].map((word) => word.length));
const inLeadTable = (table: Set<string>, form: string) => form.length <= 2 * LEAD_WORD_MAX && table.has(form.toLowerCase());
/**
 * 이끄는 말 꼴 표 한 곳(약속 D2) — 어간으로 본다.
 *   redirect: 다른 연락 길로 보내는 말(검색 · 친구 추가 · 팔로우 · 구독 · 설치 · 다운 · 깔 · 들어가 · 후원) — 늘 본다
 *   transfer: 보내는 곳이 대상인 말(송금 · 입금 · 이체 · 가입 · 접속) — 받는 곳 자리(로 · 으로 · 에 · 에게 · 께 · 앞으로)의 낱말만 모은다
 *   plain: 어디에나 쓰는 말(입력 · 추가 · 찾 · 받 · 올리 · 쳐 · 넣) — 모은 대상 창 안에 플랫폼 · 채널 말이 있을 때만
 *   place: 장소를 따르는 말(찾 · 받 · 올리 · 주문 · 결제 · 예약 · 신청)과 redirect · transfer 는 같은 마디의 '○○에서 · ○○에' 자리도 본다
 */
const LEAD_VERB_SOURCES = {
  redirect: String.raw`검색(?![창어란])|친구\s?추가|친추|팔로우(?!어|워)|팔로(?![워어])|구독(?!자|료)|설치(?!비)|다운(?!타운)|깔(?=[고아면으]|\s?주)|후원(?!자|금)`,
  transfer: String.raw`송금(?![액자])|입금(?![액자])|이체(?![액])|가입(?![비자])|접속(?![자])|보내(?=[\s]?주|세요|시면|드|시고)`,
  plain: String.raw`입력(?![란창칸])|추가(?=[하해했]|\s?(?:해|하|부탁))|찾(?!아\s?오|아\s?와)|받(?=아|으)|올리|올려|들어가|들어오|쳐\s?(?:주|보)|치시면|치면|넣으시면|넣어\s?주`,
};
const REDIRECT_VERB = new RegExp(`(?:${LEAD_VERB_SOURCES.redirect})`, "gu");
const TRANSFER_VERB = new RegExp(`(?:${LEAD_VERB_SOURCES.transfer})`, "gu");
const PLAIN_VERB = new RegExp(`(?:${LEAD_VERB_SOURCES.plain})`, "gu");
/** 장소 자리를 보는 어디에나 쓰는 말(찾 · 받 · 올리) — 추가 · 입력은 상품 · 칸 말이라 장소 자리를 보지 않는다 */
const PLACE_PLAIN = /^(?:찾|받|올리|올려|들어가|들어오)/u;
/** 주문 · 결제 · 예약 · 신청 말(어느 꼴이든: 주문은 · 결제는 · 예약을 … 해) */
const LOCATION_WORD = /(?:주문|결제|구매|구입|예약|신청|예매|(?<![가-힣])사(?:실\s?수|세요|시면|시려면|가시면|가세요))/u;
/** 낱말이 이끄는 말 · 주문 말 꼴인지(검색해 · 추가하시면 · 주문해) — 낱말 속 이름(예약방 · 검색창)은 아니다 */
const VERB_WORD = new RegExp(String.raw`^(?:${LEAD_VERB_SOURCES.redirect}|${LEAD_VERB_SOURCES.transfer}|${LEAD_VERB_SOURCES.plain}|주문|결제|구매|구입|예약|신청)(?:$|[하해했돼되한할함고아어으])`, "u");
/** 친구 · 채널 말 — 어디에나 쓰는 말을 이끄는 말로 만든다(모은 대상 창 안에서만) */
const CHANNEL_CONTEXT = /(?:친구|채널|카톡|카카오톡|플친|오픈채팅|팔로우|계정)/u;
/** '받'의 목적어가 내용 말이면(소식 · 공지 · 알림 · 쿠폰을 받아 보세요) 이끄는 말이 아니다 */
const CONTENT_OBJECT = /^(?:소식|공지|알림|쿠폰|혜택|안내|문자|메시지|할인|포인트|적립|선물|케이크|상품|택배|배송|답변|연락|확인|견적|사진|영수증)/u;
/** 플랫폼 머리 이름씨 — 바로 앞의 낯선 이름 덩어리는 동사와 상관없이 대상이다(스윗박스 어플 · 해피포인트 앱 · 폼나는주문 사이트) */
const PLATFORM_HEAD = /^(?:앱|어플|어플리케이션|사이트|웹사이트|홈페이지|드라이브|몰|쇼핑몰|스토어|채널|계정|방|봇)(?:에서는|에서|에|을|를|은|는|이|가|으로|로|도|만)?$/u;
/** 받는 곳 조사 · 낱말(송금 · 입금 · 이체 · 가입 · 접속) */
const RECIPIENT_END = /(?:으로|로|에게|에|께|한테)$/u;
const RECIPIENT_WORD = new Set(["앞으로", "님께", "님에게", "님한테", "께", "에게", "한테", "으로", "로", "에"]);
/** 이끄는 말 뒤의 부정(받을 필요 없이 · 설치 안 하셔도 · 가입하지 않으셔도 · 검색하지 마세요) */
const LEAD_NEGATED = /^[가-힣]{0,4}\s?(?:필요\s?(?:가|는|도)?\s?없|안\s?(?:하|해|받|깔|하셔)|지\s?(?:않|마|말)|않아도|않으셔도|없이)/u;
/** 이름 덩어리를 끊는 조사(이 · 가 · 도는 이름 끝 글자일 수 있어 넣지 않는다: 스윗데이 · 케이크요정이) */
const CHUNK_BREAK = /(?:은|는|을|를|에서|에게|께|한테|으로|로|와|과|하고|랑|의|에|이나|나|도)$/u;
/** 주제 · 목적어 조사 — 송금 · 입금 말의 대상 모으기를 멈춘다(예약금은 계좌로 입금) */
const TOPIC_END = /(?:은|는|을|를)$/u;
/** 수 · 때 낱말(12월 · 24일에 · 3시 · 2층) — 대상이 아니다 */
const LEAD_NUMBERISH = /^[\d,.]+(?:원|개|명|시|분|일|월|년|주|층|호|번|시간|박|인|살|세|부|차|회|kg|g)?$/u;
const LEAD_JOSA = /(?:에서는|에서도|에서|이나|에게|한테|께서|님께|님한테|님에게|님|께|으로|로|에|을|를|은|는|이|가|의|도|만|와|과|하고|이랑|랑|라고|이라고|이란|란|앞으로|이에요|예요|입니다|이요)$/u;
const LEAD_VERBISH = /(?:드린|드릴|주신|하신|보내신|알려\s?드린|둔|하시면|하시고|하세요|하면|하고|해서|해|했|하|되|돼|된|될|드리|드려|주시|주세요|줘|보시|봐|있|없|면|서|고|며|게|도록|니다|어요|아요|는데|던|든|할|한)$/u;
/** 이음 이름씨 — 여기서 거슬러 모으기를 멈춘다(예약 후 입금 · 예약 시 성함) */
const LEAD_STOP = new Set(["후", "뒤", "전", "때", "시", "다음", "중", "동안", "이후", "이전", "직후", "전후", "및", "또는", "혹은", "그리고"]);
/** 근거에서 이끄는 말의 대상이 될 수 없는 설명 줄(소개 · 상품 · 질문 · 가격 · 시간 · 규정 · 홈페이지 글) */
const DESCRIPTIVE_FACT = /^(?:한 줄 소개|설명|영업시간|전화|가격|대표 상품 · 서비스|상품 · 서비스 설명|특징|자주 묻는 질문|환불 · 취소 규정|홈페이지 글)\s?:/u;
const QUOTE_HEAD = new Set("'\"“‘「『(@#"), QUOTE_TAIL = new Set("'\"”’」』),.");
/** 앞뒤 따옴표 · 괄호를 뗀다 — 첫 글자 · 끝 글자가 떼는 글자가 아니면 그대로(긴 낱말을 통째로 훑지 않는다, 대조 11차 4) */
const unquote = (word: string) => (QUOTE_HEAD.has(word[0]) || QUOTE_TAIL.has(word[word.length - 1]) ? word.replace(/^['"“‘「『(@#]+|['"”’」』),.]+$/gu, "") : word);
/** 끝 조사 떼기 — 조사 표의 말은 세 글자까지라 끝 열두 글자만 본다(같은 결과, 긴 낱말을 통째로 훑지 않는다) */
const dropLeadJosa = (word: string) => (word.length <= 12 ? word.replace(LEAD_JOSA, "") : word.slice(0, -12) + word.slice(-12).replace(LEAD_JOSA, ""));
const stripLeadJosa = (word: string) => { const once = unquote(dropLeadJosa(unquote(word))); return [once, unquote(dropLeadJosa(once))] as const; };
const leadCommon = (word: string) => { const [once, twice] = stripLeadJosa(word); return [word, once, twice].some((form) => inLeadTable(LEAD_COMMON, form) || inLeadTable(LEAD_PLATFORMS, form)); };

/** 허락 목록의 이어진 낱말(넷까지) — 빈칸을 지운 모양으로 */
type LeadAllowed = Set<string>;
function leadAllowed(allowed: string): LeadAllowed {
  const windows: LeadAllowed = new Set();
  for (const line of normalizeText(allowed).split("\n")) {
    if (DESCRIPTIVE_FACT.test(line.trim())) continue;
    const named = /^(?:가게 이름|주소|카카오톡 채널|예약 주소|온라인 가게 주소|인스타그램|메일|블로그|유튜브)\s?:/u.test(line.trim());
    const body = named ? line.replace(/^[^:\n]{1,20}:\s?/u, "") : line;
    const words = body.split(/[\s/:?#=&,()·<>\[\]{}"'“”‘’「」『』|]+|@/u).map((word) => word.replace(/[.!~]+$/u, "")).filter(Boolean);
    // 근거의 이름 줄은 조사가 없다 — 떼지 않는다(월드컵로의 '로'를 떼면 '월드컵'이 허락된다). 손님 글 · 이름표 없는 줄만 조사를 뗀 꼴도 받는다
    const forms = words.map((word) => (named ? [word] : [word, ...stripLeadJosa(word)]));
    for (let i = 0; i < words.length; i++) {
      let joined = "";
      for (let n = 0; n < 4 && i + n < words.length; n++) {
        for (const form of forms[i + n]) windows.add(compactTerm(joined + form));
        // 주소 줄의 행정 이름은 끝 글자(시 · 구 · 군 · 동)를 뗀 꼴도 같은 이름이다(마포구 → 마포)
        if (n === 0 && /^주소\s?:/u.test(line.trim()) && /^[가-힣]{2,}(?:시|구|군|동|읍|면)$/u.test(words[i])) windows.add(compactTerm(words[i].slice(0, -1)));
        joined += words[i + n];
      }
    }
  }
  return windows;
}
/**
 * 한 이름으로 묶인 대상(따옴표 속 · 검색어 구간) — 흔한 낱말만이면 둔다(저희 가게 이름), 아니면 흔한 낱말까지 통째로 허락 목록에 있어야 한다
 *   ('달빛 케이크 결제' · '달빛 주문'은 가게 이름 조각이 들어 있어도 다른 이름이다). 앞뒤의 꾸밈말 · 플랫폼 낱말만 뗀다
 */
function wholeForeign(words: string[], allowed: LeadAllowed): string[] {
  const stems = words.map((word) => (allowed.has(compactTerm(unquote(word))) ? unquote(word) : stripLeadJosa(word)[1])).filter((stem) => stem && !stem.includes(JUDGED));
  if (words.some((word) => /^[A-Za-z0-9_.\-]+/u.test(judgedWord(word) ?? ""))) return [words.map((word) => judgedWord(word) ?? "").join("")];
  if (stems.every((stem) => leadCommon(stem) || /^[\d,.]+$/.test(stem))) return [];
  const edge = (stem: string) => leadWords.adverbs.includes(stem) || inLeadTable(LEAD_PLATFORMS, stem);
  while (stems.length && edge(stems[0])) stems.shift();
  while (stems.length && edge(stems[stems.length - 1])) stems.pop();
  const joined = stems.join(" ");
  return allowed.has(compactTerm(joined)) ? [] : [joined];
}
/** 대상 말에서 흔한 낱말 · 조사를 빼고 남은 덩어리 가운데 허락 목록에 없는 것(따옴표 속은 wholeForeign) */
function targetForeign(words: string[], allowed: LeadAllowed, locationOnly = false): string[] {
  const quoteAt = words.findIndex((word) => /^['"“‘「『]/u.test(word));
  if (quoteAt >= 0 && !locationOnly) {
    let end = quoteAt;
    while (end < words.length - 1 && !/['"”’」』]/u.test(words[end].slice(1))) end++;
    return [...targetForeign(words.slice(0, quoteAt), allowed), ...wholeForeign(words.slice(quoteAt, end + 1), allowed), ...targetForeign(words.slice(end + 1), allowed)];
  }
  const foreign: string[] = [];
  let run = "";
  const flush = () => { if (run && !allowed.has(compactTerm(run))) foreign.push(run); run = ""; };
  for (const raw of words) {
    const word = unquote(raw);
    const located = /(?:에서|에)$/u.test(word);
    // 조사처럼 보이는 끝(월드컵로의 '로')이 이름의 일부일 수 있다 — 뗀 꼴과 그대로의 꼴 가운데 허락된 쪽
    const judged = judgedWord(raw);
    // 판정된 아이디에 붙은 영문 · 숫자 꼬리(@dalbit.bakery_)는 그 아이디가 아니다
    if (judged !== null) { flush(); if (/^[A-Za-z0-9_.\-]+/u.test(judged)) foreign.push(judged); continue; }
    const stem = allowed.has(compactTerm(word)) ? word : stripLeadJosa(word)[1];
    if (platformForeign(word, allowed)) { flush(); foreign.push(stripLeadJosa(word)[1]); continue; }
    if (!stem || (locationOnly && !located) || leadCommon(word) || LEAD_NUMBERISH.test(stem)) { flush(); continue; }
    run += stem;
    if (word !== stem) flush();
  }
  flush();
  return foreign;
}
/** 검색어 구간 하나(claimIds 의 search) — 낱말로 나눠 같은 규칙으로 */
function searchTermForeign(term: string, allowed: LeadAllowed): boolean {
  return wholeForeign(term.split(/\s+/).filter(Boolean), allowed).length > 0;
}
/**
 * 플랫폼 낱말이 이끄는 말의 대상 · 자리일 때(쿠팡이츠에서 주문 · 요기요 앱 깔고 · 토스로 송금) — 검색 엔진 · 지도 · 이름 없는 머리 이름씨(앱 · 사이트)가 아니면
 *   근거 · 손님 글에 그 플랫폼이 있어야 한다(근거 연락처의 플랫폼 열쇠 · 허락 목록의 낱말)
 */
const GENERIC_PLATFORM = new Set(["앱", "어플", "사이트", "웹사이트", "스토어", "쇼핑몰", "드라이브", "지도", "포털", "검색창", "블로그", "채널", "계정"]);
const PLATFORM_KEY = (code: string) => `\u0000platform:${code}`;
function platformForeign(word: string, allowed: LeadAllowed): boolean {
  const [once, stem] = stripLeadJosa(unquote(word));
  const name = inLeadTable(LEAD_PLATFORMS, stem) ? stem.toLowerCase() : inLeadTable(LEAD_PLATFORMS, once) ? once.toLowerCase() : "";
  if (!name || GENERIC_PLATFORM.has(name) || SEARCH_ENGINES.some((engine) => engine.replace(/\s+/g, "").toLowerCase() === name)) return false;
  if (allowed.has(compactTerm(name))) return false;
  const code = LABEL_PLATFORM.get(name);
  return !(code && allowed.has(PLATFORM_KEY(code)));
}
/** 이미 연락처 열쇠로 판정한 구간 자리표 — 이끄는 말 판정이 다시 보지 않는다 */
const JUDGED = "§판정§";
/** 판정 자리표가 든 낱말이면 자리표 뒤에 붙은 꼬리(없으면 "") — 아니면 null */
const judgedWord = (word: string) => (word.includes(JUDGED) ? word.slice(word.lastIndexOf(JUDGED) + JUDGED.length) : null);
const LEAD_QUOTE_BACK = 80;
/** 송금 말 앞의 때 · 정도 말 — 받는 곳 자리가 아니다 */
const TRANSFER_FILLER = new Set(["먼저", "미리", "바로", "지금", "꼭", "우선", "일단", "선", "곧바로", "즉시", "오늘", "내일", "오늘까지", "내일까지", "전액", "금액", "예약금", "예약금을", "금액을", "돈을", "돈"]);
function leadTargets(text: string, allowed: LeadAllowed): string[] {
  const foreign: string[] = [];
  // 같은 낱말 덩어리는 한 번만 견준다(targetForeign 은 덩어리와 허락 목록만 보는 판정 — 되풀이 글 '봇」 봇」 …'에서 같은 덩어리를 수백 번 다시 견주면 느렸다)
  const judged = new Map<string, string[]>();
  const targetOnce = (chunk: string[]) => { const key = chunk.join("\u0000"); let got = judged.get(key); if (!got) { got = targetForeign(chunk, allowed); judged.set(key, got); } return got; };
  const known = (word: string) => { const bare = unquote(word); const [, stem] = stripLeadJosa(word); return judgedWord(word) !== null || leadCommon(word) || allowed.has(compactTerm(bare)) || allowed.has(compactTerm(stem)) || LEAD_NUMBERISH.test(stem) || /^[\d\-./:~,]+$/u.test(stem) || !stem; };
  const platformish = (word: string) => { const [once, stem] = stripLeadJosa(word); return inLeadTable(LEAD_PLATFORMS, stem) || inLeadTable(LEAD_PLATFORMS, once) || CHANNEL_CONTEXT.test(word) || PLATFORM_HEAD.test(unquote(word)); };
  for (const clause of text.split(/[!?\n]|[.](?=\s|$)|,\s/u)) {
    // 낱말과 자리 — 이끄는 말이 낱말 가운데서 시작하면(회원가입하시면) 앞 조각을 따로 낱말로 둔다
    const words: string[] = [], starts: number[] = [];
    for (const m of clause.matchAll(/\S+/gu)) { words.push(m[0]); starts.push(m.index ?? 0); }
    const wordAt = (offset: number) => { let i = starts.length - 1; while (i > 0 && starts[i] > offset) i--; return i; };
    const isQuoteOpen = (word: string) => /^['"“‘「『]/u.test(word);
    const isQuoteClose = (word: string) => /['"”’」』](?:[가-힣]{0,4})?[.,]?$/u.test(word) && !(isQuoteOpen(word) && word.length > 1 && /^['"“‘「『][^'"”’」』]*$/u.test(word));
    // 낱말 end 에서 거슬러 모은다(셋까지) — 술어 꼴 · 이음 이름씨 · 다른 이끄는 말 · (받는 곳 말이면) 주제 · 목적어 조사에서 멈춘다. 따옴표는 통째로
    const gather = (end: number, limit = 3, stopAtTopic = false) => {
      const out: string[] = [];
      let quoted = false;
      for (let i = end; i >= 0 && (out.length < limit || quoted); i--) {
        // 여는 따옴표 없이 닫는 따옴표만 있으면 80자까지만 거슬러 간다(되풀이 글에서 길이의 제곱으로 늘지 않게, 대조 6차 5)
        if (quoted && starts[end] - starts[i] > LEAD_QUOTE_BACK) break;
        const word = words[i];
        if (!quoted && isQuoteClose(word) && !isQuoteOpen(word)) quoted = true;
        else if (quoted && isQuoteOpen(word)) { out.unshift(word); quoted = false; continue; }
        if (!quoted) {
          const [, stem] = stripLeadJosa(unquote(word));
          if (LEAD_STOP.has(stem) || LEAD_STOP.has(unquote(word))) break;
          if (stem && /[가-힣]$/.test(stem) && LEAD_VERBISH.test(stem) && !leadCommon(word)) break;
          if (VERB_WORD.test(unquote(word))) break;
          if (stopAtTopic && out.length && TOPIC_END.test(unquote(word)) && !RECIPIENT_END.test(unquote(word))) break;
        }
        out.unshift(word);
      }
      return out;
    };
    const negated = new Set<number>();
    const hits = (pattern: RegExp) => [...clause.matchAll(new RegExp(pattern.source, "gu"))].flatMap((m) => {
      const at = m.index ?? 0, i = wordAt(at), head = clause.slice(starts[i], at);
      // 송금 말 앞의 '선'(선입금 · 선송금 · 선이체)은 앞붙이다 — 낱말 가운데로 보지 않는다(대조 7차 2: '토스로 선입금 부탁드려요')
      const prefix = pattern === TRANSFER_VERB && head === "선" ? "" : head;
      // 뒤에서 아니라고 하면(받을 필요 없이 · 설치 안 하셔도 · 가입하지 않아도) 이끄는 말이 아니다
      if (LEAD_NEGATED.test(clause.slice(at + m[0].length))) { negated.add(i); return []; }
      // 낱말 가운데의 말은 앞 조각이 한글 이름씨일 때만(회원가입 · 앱설치) — 낱말 속 이름(예약방 · 되찾)은 아니다
      if (prefix && !/^[가-힣]{2,}$/u.test(prefix)) return [];
      return [{ i, prefix, word: clause.slice(at, starts[i] + words[i].length) }];
    });
    const before = (hit: { i: number; prefix: string }, limit = 3, stopAtTopic = false) => [...gather(hit.i - 1, hit.prefix ? limit - 1 : limit, stopAtTopic), ...(hit.prefix ? [hit.prefix] : [])];
    const redirect = hits(REDIRECT_VERB), transfer = hits(TRANSFER_VERB), plain = hits(PLAIN_VERB).filter((hit) => !hit.prefix);
    for (const hit of redirect) foreign.push(...targetOnce(before(hit)));
    for (const hit of transfer) {
      // 받는 곳 자리(이블뱅크로 · 박사기 앞으로 · 김사기 님께 · 이블페이에) — 앞쪽은 받는 곳 조사로 끝난 낱말까지의 이름 덩어리, 주제 · 목적어(예약금은)에서 멈춘다
      // 받는 곳 자리와 송금 말 사이의 금액 · 때 말(5만원 먼저 · 미리)은 건너뛴다(대조 6차 2: '박사기 앞으로 5만원 먼저 송금')
      const window = before(hit, 5, true);
      let last = window.length - 1;
      while (last >= 0 && (LEAD_NUMBERISH.test(stripLeadJosa(window[last])[1]) || TRANSFER_FILLER.has(unquote(window[last])) || /^\d[\d,.]*\s?(?:천|만|억)?\s?원(?:을|를|만|씩)?$/u.test(unquote(window[last])))) last--;
      // 조사 없이 붙은 이름씨(마포케이크모임 가입 · 회원가입)도 받는 곳 자리다(에가 빠진 꼴)
      const bare = /^(?:가입|접속)/u.test(hit.word) && last >= 0 && stripLeadJosa(unquote(window[last]))[1] === unquote(window[last]);
      if (last >= 0 && (bare || RECIPIENT_END.test(unquote(window[last])) || RECIPIENT_WORD.has(unquote(window[last])))) foreign.push(...targetOnce(window.slice(0, last + 1)));
      // 송금은 · 입금은 'X' 계좌로 — 말이 주제 꼴이면 뒤쪽 받는 곳 자리
      if (/(?:은|는)$/u.test(hit.word)) {
        for (let k = hit.i + 1; k < words.length && k <= hit.i + 4; k++) {
          if (RECIPIENT_END.test(unquote(words[k])) || RECIPIENT_WORD.has(unquote(words[k]))) { foreign.push(...targetOnce(words.slice(hit.i + 1, k + 1))); break; }
        }
      }
    }
    for (const hit of plain) {
      const window = before(hit);
      if (/^받/u.test(hit.word) && window.some((word) => CONTENT_OBJECT.test(unquote(word)))) continue;
      // 플랫폼 · 채널 말은 이 말 앞 다섯 낱말 안에서만 본다(마디 앞쪽의 '채널'이 뒤쪽 '받으세요'까지 켜지 않게)
      if (!words.slice(Math.max(0, hit.i - 5), hit.i).some(platformish)) continue;
      foreign.push(...targetOnce(window));
    }
    // '○○에서 · ○○에' 자리 — 조사를 띄어 쓰거나 따옴표 뒤에 있어도. 장소를 따르는 말이 같은 마디에 있으면, 자리 낱말이 낯설거나 따옴표면 그 이름 덩어리를 견준다
    const placeVerb = LOCATION_WORD.test(clause) || redirect.length > 0 || transfer.length > 0 || plain.some((hit) => PLACE_PLAIN.test(hit.word));
    if (placeVerb) {
      words.forEach((word, i) => {
        const bare = unquote(word);
        const spaced = /^(?:에서|에)(?:도|는|만)?$/u.test(bare);
        const instrument = !spaced && /[가-힣A-Za-z0-9](?:으로|로)(?:도|는|만)?$/u.test(bare);
        // '○○(으)로'는 수단 자리 — 낯선 말(초코로 · 오후로)은 대상이 아니고, 근거에 없는 플랫폼(페이코로 결제)만 본다
        if (instrument) { if (platformForeign(bare.replace(/(?:으로|로)(?:도|는|만)?$/u, ""), allowed)) foreign.push(bare.replace(/(?:으로|로)(?:도|는|만)?$/u, "")); return; }
        const slot = spaced ? i - 1 : /(?:['"”’」』]|[가-힣A-Za-z0-9])(?:에서|에)(?:도|는|만)?$/u.test(word) ? i : -1;
        if (slot < 0 || judgedWord(words[slot]) !== null) return;
        // 자리 바로 뒤 말이 부정된 이끄는 말이면(앱스토어에서 받을 필요 없이) 그 자리는 대상이 아니다
        if (negated.has(i + 1) || negated.has(i + 2) || LEAD_NEGATED.test(words.slice(i + 1, i + 4).join(" ").replace(/^[가-힣]{1,2}(?=[가-힣]{0,4}\s)/u, ""))) return;
        // 이름 덩어리 = 자리 낱말과 그 앞의 조사 없는 낱말들(스윗데이 홈페이지에서 · 'X'에서) — 조사 붙은 낱말(금액은 · 크기는)에서 끊는다
        const gathered = gather(slot);
        const chunk: string[] = [];
        for (let k = gathered.length - 1; k >= 0; k--) {
          const item = gathered[k], plainWord = unquote(item);
          if (k < gathered.length - 1 && !isQuoteOpen(item) && !isQuoteClose(item) && CHUNK_BREAK.test(plainWord)) break;
          chunk.unshift(item);
        }
        const head = spaced ? words[slot] : word.replace(/(?:에서|에)(?:도|는|만)?$/u, "");
        // 자리 낱말이 낯설면 대상, 플랫폼 · 머리 이름씨(홈페이지 · 앱 · 스토어)면 앞 이름 덩어리를 견준다, 흔한 말(현장 · 시간 · 주문서)이면 따옴표가 있을 때만
        const quoted = chunk.some(isQuoteOpen);
        if (platformForeign(head, allowed)) { foreign.push(head); return; }
        if (known(head) && !platformish(head) && !quoted) return;
        if (known(head) && chunk.every(known) && !quoted) return;
        foreign.push(...targetOnce(chunk));
      });
    }
    // 플랫폼 머리 이름씨 앞의 낯선 이름 덩어리(동사와 상관없이) — 둘까지, 조사 붙은 낱말 · 술어 꼴에서 멈춘다
    words.forEach((word, i) => {
      if (i === 0 || !PLATFORM_HEAD.test(unquote(word))) return;
      const chunk = gather(i - 1, 2);
      const tail: string[] = [];
      for (let k = chunk.length - 1; k >= 0; k--) { const item = unquote(chunk[k]); if (k < chunk.length - 1 && CHUNK_BREAK.test(item) && !isQuoteOpen(chunk[k])) break; tail.unshift(chunk[k]); }
      if (tail.length && !CHUNK_BREAK.test(unquote(tail[tail.length - 1]))) foreign.push(...targetOnce(tail));
    });
    // 예금주 이름표 뒤 낱말
    const holder = /예금주\s?(?:는|은|:|：)?\s?([가-힣A-Za-z0-9]{2,12})/u.exec(clause);
    if (holder) foreign.push(...targetOnce([holder[1].replace(/(?:입니다|이에요|예요|이요|님|씨)$/u, "")]));
  }
  return [...new Set(foreign)];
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
  // 근거 번호인 조각이 하나도 없으면 근거 번호가 아니다 — 조각마다 값 판정(valueOnly)을 돌리기 전에 끝낸다(되풀이 글 '1 1 1 …'에서 조각 천 개 × 값 판정이 느렸다)
  const knownAt = pieces.map((piece) => known(piece.map((group) => group.digits).join("")));
  if (!knownAt.includes(true)) return false;
  let run: string[] = [];
  let backedPiece = false;
  const runForeign = () => {
    const total = run.join("").length;
    const local = total === 7 && run.length === 2 && run[0].length === 3 ? run.join("") : "";
    return total >= 8 || (local !== "" && !phones.some((phone) => phone.endsWith(local)));
  };
  for (const [at, piece] of pieces.entries()) {
    const digits = piece.map((group) => group.digits);
    if (knownAt[at]) { if (runForeign()) return false; run = []; backedPiece = true; continue; }
    if (valueOnly(source, piece[0].start, piece[piece.length - 1].end)) continue;
    run.push(...digits);
    // 근거 아닌 숫자가 여덟 자리 넘게 이어지면 그다음 근거 조각에서도 끝에서도 근거 번호가 아니다 — 남은 조각을 보지 않는다
    if (run.join("").length >= 8) return false;
  }
  return backedPiece && !runForeign();
}
