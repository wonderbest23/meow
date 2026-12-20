import { CS_REPLY_LIMITS } from "./config";
import { GATE_REASONS, MODEL_REASONS, type ReplyReason } from "./copy";
import secretAsks from "../../data/cs-reply/secret-asks.json";
import { contactTokens, foreignContacts, maskTagLike, normalizeText } from "./mask";
import { cutChars } from "./text";

/*
 * 초안 검사 — AI 가 쓴 글을 사장님에게 보이기 전에 코드가 본다. 사장님이 읽고 보내지만, 바쁜 사장님이 그대로 누를 수 있다고 보고 막는다.
 *   막음(초안을 버리고 '다시 쓰기'): 근거에 없는 연락처 · 계좌 · 인터넷 주소 · 메신저 아이디(손님 글로 AI 를 꾀어 남의 계좌를 넣는 길) ·
 *     가린 표시([번호] …)를 옮긴 글 · 한글이 없는 글 · 빈 글
 *   표시(사장님 확인): 근거 · 손님 글에 없는 숫자(가격 · 기간 · 시각) · 근거에 같은 말로 없는 약속(무료 · 환불해 드림 · 보장 …) · 손님이 묻지 않은 홍보 말(정보통신망법 50조) ·
 *     자료를 읽는 티 · AI 티가 나는 말('가게 정보에 없어서' — 사장님 이름으로 나가는 글) · 다시 연락드린다는 약속(사장님이 할 일이 남는다 — 다른 까닭이 없을 때만 그 줄)
 *   다듬기: 꾸밈 기호 · 표 · 태그를 지우고 600자 안에서 문장 끝으로 자른다
 * '확인할 것'(AI 가 쓴 짧은 글)은 3줄 · 40자까지, 본문과 같은 검사(가림 표시 · 연락처 · 이끄는 말 · 플랫폼 · 비밀값)에 걸린 줄은 버린다. 까닭은 코드 이름만 남긴다(lib/cs-reply/copy.ts REPLY_REASONS).
 */
export type GateFail = "empty" | "not_korean" | "masked_tag" | "contact" | "shape";
export type ReplyDraft = { draft: string; need: "none" | "owner"; reasons: ReplyReason[]; unknown: string[] };
export type GateResult = ({ ok: true } & ReplyDraft) | { ok: false; code: GateFail };

/** 꾸밈 기호 · 태그를 지운다 — 태그는 영문 이름으로 여는 것만(<b> · </span> · <br/>). 꺾쇠 속 메일 · 글(<hello@dalbit.kr> · <공지> · <32,000원>)은 남긴다 */
export function stripMarkup(text: string): string {
  return text
    .replace(/<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>]{0,200})?\/?>/g, " ")
    .replace(/\[([^\]\n]{1,80})\]\([^)\s]{1,300}\)/g, "$1")
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "")
    .replace(/\*\*|__|~~|`+/g, "")
    .replace(/^[ \t]*[*•][ \t]+/gm, "- ")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MULT: Record<string, number> = { 천: 1e3, 만: 1e4, 억: 1e8 };
const NUMBER = /(\d[\d,]*(?:\.\d+)?)\s*(천|만|억)?\s*(원|%|퍼센트|시간|분|일|개월|달|주|회|명|개|번|시|세|살|평|층|km|kg|g|ml|cm|박|인|잔|병|장|권|매|대|건|곳|가지|코스|타임)?/gi;
type Num = { value: number; unit: string };
function numbers(text: string): Num[] {
  const out: Num[] = [];
  for (const match of normalizeText(text).matchAll(NUMBER)) {
    const value = Number(match[1].replace(/,/g, "")) * (MULT[match[2] ?? ""] ?? 1);
    if (Number.isFinite(value)) out.push({ value, unit: (match[3] ?? "").toLowerCase() });
  }
  return out;
}
/** 근거 · 손님 글에 없는 숫자(단위가 붙었거나 세 자리가 넘는 것) — '오후 7시'는 19시도 맞는 것으로 본다 */
export function unknownNumbers(draft: string, known: string): number[] {
  const have = new Set(numbers(known).map((item) => item.value));
  const out: number[] = [];
  for (const item of numbers(draft)) {
    if (item.value === 0 || (!item.unit && item.value < 100)) continue;
    if (have.has(item.value) || (item.unit === "시" && item.value <= 12 && have.has(item.value + 12))) continue;
    out.push(item.value);
  }
  return out;
}

export const PROMISE_WORDS = ["무료", "공짜", "환불해 드리", "환불해드리", "환불 가능", "환불됩니다", "보상", "보장", "확정해 드리", "확정됐", "확정되었", "약속드", "책임지", "전액", "100%", "무조건", "할인해 드리", "할인해드리", "깎아 드리", "깎아드리", "서비스로 드리"] as const;
export const PROMO_WORDS = ["이벤트", "프로모션", "쿠폰", "특가", "할인", "적립", "증정", "사은품", "1+1", "세일", "무료 체험", "오픈 기념", "신규 고객"] as const;
/** 자료를 읽는 티 · AI 티가 나는 말 — 근거(가게가 쓰는 말, 'AI 그림 수업')에 있으면 괜찮다. 2026-12-20 블라인드 대조에서 '가게 정보에 나와 있지 않아서'가 두 번 나왔다 */
export const GIVEAWAY_WORDS = ["가게 정보", "가진 정보", "정보에 없", "정보에 나와 있지", "정보에 나와있지", "자료에 없", "자료에 나와", "입력된 정보", "등록된 정보", "제공된 정보", "주어진 정보", "인공지능", "챗봇", "자동 응답", "자동응답", "자동 답변", "자동답변"] as const;
/** 'AI' — 영어 낱말 속(mail · paid)은 빼고 따로 선 'AI'만 */
const AI_WORD = /(^|[^a-z])ai(?=[^a-z]|$)/i;
/** 다시 연락드린다는 약속 — 손님은 기다리고, 사장님은 할 일이 남는다 */
export const FOLLOWUP = /다시\s*연락|연락\s*드리|연락드리|연락\s*드릴|연락드릴|알아보고|확인해\s*(?:서|보고|본\s*뒤)|확인\s*(?:후|뒤)|알려\s*드릴|알려드릴/;
const has = (text: string, word: string) => text.replace(/\s+/g, " ").includes(word);
const compact = (text: string) => text.replace(/\s+/g, "");
/**
 * 약속하는 말이 근거에 기대는지 — 낱말만 같아서는 안 된다(홈페이지의 '무료 주차'가 '케이크를 무료로 드려요'를 덮으면 안 된다).
 * 초안의 그 자리마다 앞 두 글자 + 낱말 또는 낱말 + 뒤 두 글자가 근거에 그대로 있어야 근거로 본다. 손님 글은 근거가 아니다(손님이 '무료냐'고 물어도 약속은 사장님이 정한다).
 */
function promiseBacked(draft: string, word: string, facts: string): boolean {
  const text = compact(draft), key = compact(word), base = compact(facts);
  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + key.length)) {
    const before = text.slice(Math.max(0, at - 2), at), after = text.slice(at + key.length, at + key.length + 2);
    if (!(before.length === 2 && base.includes(before + key)) && !(after.length === 2 && base.includes(key + after))) return false;
  }
  return true;
}

/*
 * 비밀값 달라는 말 · 링크 누르라 · QR 찍으라는 말(대조 6차 13) — 닫힌 표 한 곳(data/cs-reply/secret-asks.json).
 *   같은 마디(. ! ? 줄바꿈까지) 안에 비밀값 낱말과 시키는 말이 함께 있고, 그 마디가 부정(받지 않아요 · 절대)이 아니면 막는다.
 */
const lower = (text: string) => text.toLowerCase().replace(/\s+/g, " ");
export function secretAsk(text: string): boolean {
  for (const clause of lower(normalizeText(text)).split(/[.!?\n]+|(?<=요)\s|(?<=다)\s/u)) {
    if (!clause.trim() || secretAsks.negated.some((word) => clause.includes(word))) continue;
    const asked = secretAsks.askVerbs.some((verb) => clause.includes(verb));
    if (asked && secretAsks.ask.some((word) => clause.includes(word))) return true;
    if (asked && secretAsks.cardOnly.some((word) => clause.includes(word)) && clause.includes("카드")) return true;
    for (const act of secretAsks.act) if (act.what.some((word) => clause.includes(word)) && act.verbs.some((verb) => clause.includes(verb))) return true;
  }
  return false;
}
/** AI 가 쓴 글 한 조각이 막힐 까닭 — 본문 · 확인할 것 줄 모두 같은 검사(약속 D2 · D3 · 대조 6차 2): 가림 표시 · 근거 없는 연락처 · 이끄는 말 · 플랫폼 · 비밀값 */
function pieceFail(text: string, known: string): GateFail | null {
  if (maskTagLike(text)) return "masked_tag";
  if (foreignContacts(text, known).length || secretAsk(text)) return "contact";
  return null;
}

function cutToLimit(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const head = cutChars(text, limit);
  const end = Math.max(...[".", "!", "?", "요\n", "다\n", "요 ", "다 "].map((mark) => { const at = head.lastIndexOf(mark); return at < 0 ? -1 : at + 1; }));
  return end > 0 ? head.slice(0, end).trim() : "";
}

export function gateDraft(raw: unknown, context: { facts: string; inquiry: string }): GateResult {
  const value = (raw && typeof raw === "object" ? raw : {}) as { draft?: unknown; need?: unknown; reasons?: unknown; unknown?: unknown };
  if (typeof value.draft !== "string") return { ok: false, code: "shape" };
  // 가림 표시 · 빈칸 자리(<phone> · {{customer_name}})는 꾸밈 글자를 벗기기 전에 본다 — 벗기면 <phone> 이 사라져 빈 자리가 지나간다
  //   AI 글 길이는 검사 전에 자른다(본문 한도의 네 배 — 꾸밈 글자를 벗기고도 한도를 채울 만큼, 검사 시간이 글 길이에 매이지 않게, 대조 6차 5)
  const rawDraft = cutChars(normalizeText(value.draft), CS_REPLY_LIMITS.draftChars * 4);
  if (maskTagLike(rawDraft)) return { ok: false, code: "masked_tag" };
  let draft = stripMarkup(rawDraft);
  if (!draft) return { ok: false, code: "empty" };
  if (!/[가-힣]/.test(draft)) return { ok: false, code: "not_korean" };
  if (maskTagLike(draft)) return { ok: false, code: "masked_tag" };
  // 근거 · 손님 글에 없는 연락처(번호 · 주소 · 메일 · 아이디 · 이끄는 말의 대상)는 한 글자도 내보내지 않는다 — 종류 · 쓰임(전화 · 계좌) · 플랫폼별 열쇠로 견준다(lib/cs-reply/mask.ts foreignContacts).
  //   허락 목록 = 근거 + 가린 손님 글(한 곳, 약속 D4) — 가리기가 남긴 주문 · 예약 번호는 되받아도 되고, 가린 번호는 AI 에 가지 않았으니 초안에 나오면 남의 번호다
  const inquiryText = normalizeText(context.inquiry);
  const known = `${context.facts}\n${inquiryText}`;
  const fail = pieceFail(draft, known);
  if (fail) return { ok: false, code: fail };
  draft = cutToLimit(draft, CS_REPLY_LIMITS.draftChars);
  if (draft.length < 10) return { ok: false, code: "shape" };

  const reasons = new Set<ReplyReason>();
  for (const reason of Array.isArray(value.reasons) ? value.reasons : []) if ((MODEL_REASONS as readonly unknown[]).includes(reason)) reasons.add(reason as ReplyReason);
  const inquiry = normalizeText(context.inquiry);
  if (unknownNumbers(draft, `${context.facts}\n${inquiry}`).length) reasons.add("numbers");
  // 약속하는 말은 근거(홈페이지에 적힌 '무료 주차' 같은 사실)에 같은 말로 있을 때만 그대로 둔다
  if (PROMISE_WORDS.some((word) => has(draft, word) && !promiseBacked(draft, word, context.facts))) reasons.add("promise");
  if (PROMO_WORDS.some((word) => has(draft, word) && !has(inquiry, word))) reasons.add("promo");
  if (GIVEAWAY_WORDS.some((word) => has(draft, word) && !has(context.facts, word)) || (AI_WORD.test(draft) && !AI_WORD.test(context.facts))) reasons.add("wording");

  const unknown: string[] = [];
  // AI 가 줄을 아무리 많이 내도 앞 몇 줄만 본다 · 같은 줄은 한 번만(검사 시간이 줄 수에 매이지 않게, 대조 7차 막음 2)
  //   (배열 줄 수 상한 — 글자 자르기가 아니다. 글자 자르기는 cutChars 하나)
  const seenItems = new Set<string>();
  const rawItems: unknown[] = Array.isArray(value.unknown) ? value.unknown : [];
  for (let index = 0; index < rawItems.length && index < CS_REPLY_LIMITS.unknownItems * 4; index++) {
    const item = rawItems[index];
    if (typeof item !== "string" || seenItems.has(item)) continue;
    seenItems.add(item);
    // 확인할 것 줄도 본문과 같은 검사(pieceFail) — 걸린 줄은 보이지 않는다(대조 6차 2: '박사기 앞으로 5만원 먼저 송금 필요')
    const whole = cutChars(normalizeText(item), CS_REPLY_LIMITS.unknownChars * 4);
    const line = cutChars(stripMarkup(whole).replace(/\s+/g, " ").trim(), CS_REPLY_LIMITS.unknownChars);
    // 근거 · 손님 글에 없는 숫자(금액 · 날짜 · 개수)는 본문에선 사장님 확인 까닭이 되지만, 확인할 것 줄은 사장님이 그대로 믿을 수 있어 싣지 않는다(대조 7차 2: '토스로 3만원 선입금 안내')
    if (line.length < 2 || contactTokens(line).length || pieceFail(whole, known) || pieceFail(line, known) || unknownNumbers(line, `${context.facts}\n${inquiry}`).length || unknown.includes(line)) continue;
    unknown.push(line);
    if (unknown.length >= CS_REPLY_LIMITS.unknownItems) break;
  }
  // 다시 연락드린다고 적었는데 까닭 · 확인할 것이 하나도 없으면 그 줄을 단다(사장님이 왜 확인인지 알게) — 다른 까닭이 있으면 겹쳐 달지 않는다
  if (!reasons.size && !unknown.length && FOLLOWUP.test(draft)) reasons.add("followup");
  const ordered = [...MODEL_REASONS, ...GATE_REASONS].filter((reason) => reasons.has(reason));
  // 사장님 확인 = AI 가 owner 라 했거나 · 까닭이 하나라도 있거나 · 확인할 것이 남았을 때 · 다시 연락드린다고 적었을 때(사장님이 할 일이 있다)
  const need = value.need === "owner" || ordered.length || unknown.length || FOLLOWUP.test(draft) ? "owner" : "none";
  return { ok: true, draft, need, reasons: ordered, unknown };
}

/** completeJson 의 모양 검사 — 모양이 틀리면 실패로 본다(다시 부르지 않는다 — allowFallback:false) */
export function replyShapeOk(value: unknown): boolean {
  const item = value as { draft?: unknown; need?: unknown; reasons?: unknown; unknown?: unknown } | null;
  return Boolean(item && typeof item.draft === "string" && (item.need === "none" || item.need === "owner") && Array.isArray(item.reasons) && Array.isArray(item.unknown));
}
