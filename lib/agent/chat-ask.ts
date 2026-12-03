import { agentReply, detectAgentIntent } from "./intent";
import type { AgentRemoteTarget } from "./intent";

/*
 * 채팅 입력을 가로챌지 정하는 한 곳 — 가로챈 말은 사업 정보 읽기(서버 · AI)로 가지 않으므로 detectAgentIntent 의 ask 보다 좁게 본다.
 * 대화 중 손님 답에는 일 이름과 '하고 싶어 · 신청 · 진행 · 시작해'가 함께 나오는 일이 흔하다
 * ('스마트스토어에 입점하고 싶어요' · '사업자등록은 이미 했고 다음 달에 시작해요' · '지원사업 신청해서 초기 비용을 줄이려고요').
 * 그런 말을 가로채면 손님 답이 저장되지 않는다. 그래서 우리에게 시키는 말로 끝날 때만('…해 줘 · 해 주세요 · 줄래요 · 부탁해요') 가로챈다.
 * 규칙 시험: scripts/agent-chat.test.ts
 */
const REQUEST_END = /(줘|줘요|주세요|주세용|줄래|줄래요|주라|주실래요|주시겠어요|줄\s*수\s*있(어|어요|나요|을까요|니)|주실\s*수\s*있(나요|을까요)|부탁(해|해요|드려요|합니다|드립니다)?)\s*[.!?~ㅎㅋ]*$/;
const MAX_LENGTH = 80;

export type AgentChatReply = { text: string; action: { label: string; href: string } | null; /** 서버에서 대신 진행할 수 있는 일이면 그 자리 표시(lib/agent/intent.ts) */ remote?: AgentRemoteTarget | null };

/** 실행 부탁이면 채팅에 띄울 답 한 줄 · 단추, 아니면(일 이름만 나온 질문 · 손님 답 · 다른 말) null — null 이면 예전 흐름 그대로 간다 */
export function agentChatReply(text: string, planId: string): AgentChatReply | null {
  const said = text.replace(/\s+/g, " ").trim();
  if (!said || said.length > MAX_LENGTH || !REQUEST_END.test(said)) return null;
  const intent = detectAgentIntent(said);
  return intent?.ask ? agentReply(intent, planId) : null;
}
