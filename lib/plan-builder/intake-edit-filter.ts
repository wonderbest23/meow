/**
 * 계획서가 있는 사업의 "채팅으로 수정하기" — AI를 부르기 전에 규칙으로 먼저 거른다(소유자 결정 2026-10-07).
 * 다른 사업으로 바꾸기, 말투·문체 다듬기, 사업과 관계없는 말은 AI 비용 없이 정해진 답으로 끝낸다.
 * 그 밖의 말은 AI에 넘긴다 — 단어 목록으로 '사업 관련'을 가리면 "배달도 같이 할래", "커피 말고 디저트도 팔래" 같은
 * 정상 요청까지 막혔다(검토 2026-10-07). AI 쪽은 짧은 고정 프롬프트에 계획서당 하루 EDIT_DAILY_LIMIT회로 묶여 있다.
 */
export type EditRoute = "empty" | "new_business" | "style" | "off_topic" | "in_scope";

const NEW_BUSINESS = /(?:다른|딴|새로운?|새)\s*(?:사업|아이템|창업)|사업\s*(?:을|를)?\s*(?:바꾸|바꿀|변경|갈아)|업종\s*(?:을|를)?\s*(?:바꾸|바꿀|변경)|처음부터\s*다시|(?:사업|가게|창업|업종|카페|식당|음식점|쇼핑몰|학원|네일|펜션|앱|편의점|미용실)\s*(?:으로|로)\s*(?:할래|하고\s*싶|바꿀|바꿔|갈래|가자|정할래)/;
const STYLE = /말투|어투|문체|톤|공손|친근하게|딱딱|부드럽게|자연스럽게|매끄럽게|길게\s*(?:써|바꿔|늘려)|짧게\s*(?:써|바꿔|줄여)|맞춤법|띄어쓰기|오타|멋있게|있어\s*보이게|문장\s*(?:을|를)?\s*(?:다듬|고쳐)|표현\s*(?:을|를)?\s*(?:바꿔|다듬)/;
// 사업 내용이 전혀 없는 잡담만 AI 없이 끝낸다. 날씨는 짧은 인사말만 — "날씨 추워지면 아이스크림 손님 줄지 않을까"는 사업 걱정이다(2026-12-01 점검).
const CHITCHAT = /^(?:[ㅋㅎㅠㅜ.!?~\s]+|(?:안녕|하이|헬로|ㅎㅇ)\S*|(?:고마워|감사|땡큐|수고)\S*(?:\s*\S+)?|(?:너|넌|당신)\s*(?:는|은)?\s*(?:누구|뭐|정체)\S*|(?:오늘\s*)?날씨\S*(?:\s*(?:어때|어떄|좋다|좋네|좋아|덥다|춥다)\S*)?|(?:심심|배고파|졸려)\S*)$/;

export function classifyEditRequest(text: string): EditRoute {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) return "empty";
  if (NEW_BUSINESS.test(value)) return "new_business";
  if (STYLE.test(value) && !/\d/.test(value)) return "style";
  return CHITCHAT.test(value) || value.replace(/[^가-힣a-zA-Z0-9]/g, "").length < 2 ? "off_topic" : "in_scope";
}

/** Fixed replies for requests that never reach the AI. */
export const EDIT_REPLIES: Record<Exclude<EditRoute, "in_scope">, string> = {
  empty: "바꾸고 싶은 내용을 적어 주세요. 예: 주 고객을 1인 가구로, 판매 채널에 인스타그램 추가",
  new_business: "지금 계획서는 이 사업 기준이에요. 다른 사업은 왼쪽 위 \"새 대화\"에서 따로 시작할 수 있어요.",
  style: "말투나 문체는 바꾸지 않아요. 가격·고객·상품·목표처럼 계획서 내용을 바꾸고 싶으면 말씀해 주세요.",
  off_topic: "이 대화에서는 계획서 내용 수정만 도와드려요. 예: 주 고객을 1인 가구로, 판매 채널에 인스타그램 추가",
};

/** 고맙다는 말 — '바꾸고 싶은 내용을 말씀해 주세요'로 받으면 어색하다(2026-12-01 운영 점검: "고마워요"에 수정 안내가 나왔다) */
const THANKS = /^(?:고마워|감사|땡큐|수고)/;
export const THANKS_REPLY = "도움이 됐다니 다행이에요. 더 궁금한 점이 있으면 편하게 물어보세요.";
/** 규칙으로 끝내는 말의 정해진 답 — 고맙다는 말은 인사로 받는다 */
export function editFixedReply(route: Exclude<EditRoute, "in_scope">, text: string, beforeDocument: boolean) {
  if (route === "off_topic" && THANKS.test(text.replace(/\s+/g, " ").trim())) return THANKS_REPLY;
  return (beforeDocument ? EDIT_REPLIES_BEFORE_DOCUMENT : EDIT_REPLIES)[route];
}

/**
 * 계획서 전(사업 방향만 정리한 상태)에 같은 요청이 왔을 때 — '계획서' 대신 '사업 방향' 말로(2026-11-17).
 * 이때 바꿀 내용은 묻지 않고 바로 넣고 방향을 다시 정리하므로 "바로 넣을게요"라고 알린다.
 */
export const EDIT_REPLIES_BEFORE_DOCUMENT: Record<Exclude<EditRoute, "in_scope">, string> = {
  empty: "바꾸고 싶은 내용을 적어 주세요. 예: 주 고객을 대학생으로, 가격을 2만원으로",
  new_business: "지금 대화는 이 사업 기준이에요. 다른 사업은 왼쪽 위 \"새 대화\"에서 따로 시작할 수 있어요.",
  style: "말투나 문체는 바꾸지 않아요. 가격·고객·상품처럼 바꾸고 싶은 내용을 말씀해 주시면 바꿀 내용을 먼저 보여 드릴게요.",
  off_topic: "가격·고객·상품처럼 바꾸고 싶은 내용이 있으면 말씀해 주세요. 바꿀 내용을 먼저 보여 드릴게요.",
};

/** 목적격 조사 — 받침이 있으면 '을', 없으면 '를'(한글이 아닌 끝 글자는 '을') */
export function objectParticle(word: string): "을" | "를" {
  const last = word.trim().at(-1) ?? "";
  const code = last.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return "을";
  return code % 28 ? "을" : "를";
}

/** 주격 보조사 — 받침이 있으면 '은', 없으면 '는'(한글이 아닌 끝 글자는 '은') */
export function topicParticle(word: string): "은" | "는" {
  return objectParticle(word) === "을" ? "은" : "는";
}

/** Requests to change the plan's facts per plan per day, on top of the account-wide AI limit. */
export const EDIT_DAILY_LIMIT = 20;
