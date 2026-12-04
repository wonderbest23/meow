import { agentReply, compactSaid, connectReply, detectAgentIntent, detectConnectIntent } from "./intent";
import type { AgentConnectTarget, AgentRemoteTarget } from "./intent";
import { asksForTelling } from "./ask-words";

/*
 * 채팅 입력을 가로챌지 정하는 한 곳 — 가로챈 말은 사업 정보 읽기(서버 · AI)로 가지 않으므로 detectAgentIntent 의 ask 보다 좁게 본다.
 * 대화 중 손님 답에는 일 이름과 '하고 싶어 · 신청 · 진행 · 시작해'가 함께 나오는 일이 흔하다
 * ('스마트스토어에 입점하고 싶어요' · '사업자등록은 이미 했고 다음 달에 시작해요' · '지원사업 신청해서 초기 비용을 줄이려고요').
 * 그런 말을 가로채면 손님 답이 저장되지 않는다. 그래서 우리에게 시키는 말로 끝날 때만('…해 줘 · 해 주세요 · 줄래요 · 부탁해요') 가로챈다.
 * 규칙 시험: scripts/agent-chat.test.ts
 */
/* 공백을 모두 뺀 글의 끝으로 견준다 — 띄어쓰기는 뜻을 바꾸지 않는다(2026-12-03 운영: '사업자등록 해줄수있어?' 를 놓쳐 대화 AI 가 "대신 해 드리지 않아요"라고 답했다) */
const REQUEST_END = /(줘|줘요|주세요|주세용|줄래|줄래요|주라|주실래요|주시겠어요|줄수있(어|어요|나요|을까요|니|냐|음)|주실수있(나요|을까요|어요)|해주나요|해주냐|해주시나요|맡겨도(돼|돼요|되나요|될까요)|부탁(해|해요|드려요|합니다|드립니다)?)[.!?~ㅎㅋ]*$/;
/** 할 수 있는지 묻는 꼴 — 답은 물음에 먼저 답하는 말로 시작한다 */
const CAN_YOU = /(줄수있|주실수있|해주나|해주냐|해주시나|맡겨도)[가-힣]*[.!?~ㅎㅋ]*$/;
const MAX_LENGTH = 80;

export type AgentChatReply = { text: string; action: { label: string; href: string } | null; /** 서버에서 대신 진행할 수 있는 일이면 그 자리 표시(lib/agent/intent.ts) */ remote?: AgentRemoteTarget | null; /** 앱 · 서비스 연결 부탁이면 그 서비스 — 화면이 [연결하기]를 단다 */ connect?: AgentConnectTarget | null };

/** 실행 부탁이면 채팅에 띄울 답 한 줄 · 단추, 아니면(일 이름만 나온 질문 · 손님 답 · 다른 말) null — null 이면 예전 흐름 그대로 간다 */
export function agentChatReply(text: string, planId: string): AgentChatReply | null {
  const said = text.replace(/\s+/g, " ").trim();
  const packed = compactSaid(said);
  if (!said || said.length > MAX_LENGTH) return null;
  // 앱 · 서비스 연결 부탁('네이버 연결해 줘' · '쿠팡 연결') — 서비스 이름 + '연결'로 끝나는 짧은 말이거나 시키는 말로 끝날 때만
  const connection = REQUEST_END.test(packed) || /(연결|연동)(하기|할래|할래요|하고싶어(요)?|해)?[.!~]*$/.test(packed) ? detectConnectIntent(said) : null;
  if (connection) { const reply = connectReply(connection, planId); return { text: reply.text, action: reply.action, connect: reply.connect }; }
  if (!REQUEST_END.test(packed)) return null;
  // '설명해 줘 · 알려 주세요'는 일이 아니라 설명을 해 달라는 말 — 대화 AI 가 답한다(그 답 아래에 실행 제안이 붙는다, chat-offer.ts)
  if (asksForTelling(packed)) return null;
  const intent = detectAgentIntent(said);
  if (!intent?.ask) return null;
  const reply = agentReply(intent, planId);
  return intent.recipe.status === "ready" && CAN_YOU.test(packed) ? { ...reply, text: reply.text.replace(`${intent.recipe.title}, `, `${intent.recipe.title}, 해 드릴 수 있어요. `) } : reply;
}
