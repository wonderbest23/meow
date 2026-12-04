import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentChatReply } from "../lib/agent/chat-ask";
import { AGENT_RECIPES } from "../lib/agent/recipes";

/*
 * 실행형 에이전트 ↔ 채팅 연결 규칙 — 일이 몇 가지로 늘어도 지켜야 하는 것.
 * 1) 판단 · 문구는 lib/agent 규칙만 쓴다(chat-ask.ts 가 detectAgentIntent · agentReply 를 부른다). 화면 코드에 일 이름 · 낱말 규칙을 따로 두지 않는다
 * 2) 가로챈 말은 서버 · AI 로 가지 않는다 — 가로채는 함수 안에 send · fetch 가 없고, 답 부품도 부르지 않는다
 * 3) 입력창에서 보낸 말(보내기 단추 · 엔터)은 모두 한 곳(submitTyped)을 지나고, 그곳은 가로채기를 먼저 묻는다
 * 4) 부탁이 아니면(일 이름만 나온 질문 · 일 이름이 들어간 손님 답 · 다른 말) null — 예전 흐름 그대로(손님 답을 잃지 않는다)
 * 5) 답 한 줄('…, 계획서대로 준비했어요.') + 핵심 값 세 줄(준비 화면과 같은 값) + 단추 하나. 공통 버튼(AppButton)으로, 주소는 준비 화면(/plan/agent…?planId=)
 * 6) 저장 모양을 바꾸지 않는다 — 화면 전용 말(timeline local)로만 그린다
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const intake = read("../app/plan/chat/BusinessIntake.tsx");
const turn = read("../app/plan/chat/intake-ui/AgentTurn.tsx");
const gate = read("../lib/agent/chat-ask.ts");

// 1) 규칙은 lib/agent 한 곳
assert.match(gate, /import \{ agentReply, compactSaid, connectReply, detectAgentIntent, detectConnectIntent \} from "\.\/intent"/, "채팅 가로채기 규칙은 lib/agent/intent 를 쓴다");
assert.match(gate, /detectAgentIntent\(said\)/); assert.match(gate, /if \(!intent\?\.ask\) return null;\s+const reply = agentReply\(intent, planId\);/, "ask 가 참일 때만 답한다");
assert.ok(!/fetch\(|\/api\/|llm|anthropic|openai/i.test(gate), "가로채기 규칙은 서버 · AI 를 부르지 않는다");
assert.deepEqual(intake.match(/^import .*lib\/agent\/.*$/gm), ['import { agentChatReply } from "../../../lib/agent/chat-ask";'], "대화 칸이 lib/agent 에서 가져오는 것은 chat-ask 하나");
assert.ok(!/detectAgentIntent|agentReply\(/.test(intake) && !/detectAgentIntent|agentReply\(/.test(turn), "화면 코드는 판단을 직접 하지 않는다");
assert.ok(!/사업자\s*등록|통신\s*판매|상표/.test(intake.split("const interceptAgentAsk")[1].split("const submitTyped")[0]), "가로채기에 일 이름 규칙을 따로 두지 않는다");

// 2) 가로챈 말은 서버로 가지 않는다
const start = intake.indexOf("const interceptAgentAsk = () => {");
const end = intake.indexOf("const submitTyped = ");
assert.ok(start > 0 && end > start, "가로채기 함수와 보내기 한 곳이 있다");
const body = intake.slice(start, end);
assert.match(body, /agentChatReply\(said, plan\.planId\)/, "가로채기는 agentChatReply 에게 묻는다");
assert.ok(!/\bsend\(|\bfetch\(|sendStudioChat\(|sendSectionEdit\(|submitComposer\(|submitStudio\(|startProposal\(|liveComment\.request|readTypedAnswer\(|storeComposerNote\(/.test(body), "가로채기 안에서는 서버 · AI 로 보내는 함수를 부르지 않는다");
assert.ok(!/fetch\(|"use server"|\/api\//.test(turn), "답 부품은 서버를 부르지 않는다");
assert.match(body, /if \(!reply\) return false;/, "부탁이 아니면 아무것도 바꾸지 않고 false");
assert.ok(body.indexOf("if (!reply) return false;") < body.indexOf("setAgentTurns("), "부탁이 아닐 때는 화면 상태를 건드리기 전에 나간다");

// 3) 입력창 보내기는 한 곳을 지난다
assert.match(intake, /const submitTyped = \(\) => \{ if \(interceptAgentAsk\(\)\) return; if \(studioRoute\) submitStudio\(\); else submitComposer\(\); \};/, "가로채기를 먼저 묻고, 아니면 예전 두 길 그대로");
assert.match(intake, /onSubmit=\{event => \{ event\.preventDefault\(\);[^\n]*submitTyped\(\); \}\}>/, "보내기 단추(폼 제출)는 submitTyped");
assert.match(intake, /composerEnterSends\([^\n]*\{ event\.preventDefault\(\); submitTyped\(\); \}/, "엔터도 submitTyped");
assert.equal(intake.match(/interceptAgentAsk\(\)/g)?.length, 1, "가로채는 곳은 하나");

// 4) 부탁일 때만 — 일 이름만 나온 질문 · 사업 이야기 · 인사는 예전 흐름
for (const said of ["사업자등록이 뭐야?", "사업자등록은 언제 해야 하나요?", "동네에서 반찬가게를 열고 싶어요", "안녕하세요", "월 300만원", "", "통신판매업 신고는 꼭 필요한가요?",
  // 질문에 답하다 보면 일 이름과 '하고 싶어 · 신청 · 진행 · 시작해'가 함께 나온다 — 손님 답이지 우리에게 시키는 말이 아니다
  "스마트스토어에 입점하고 싶어요", "정부 지원사업 신청을 도와주는 컨설팅", "상품 등록을 대신 해 주는 서비스예요", "인스타에 올려서 홍보할래요", "사업자등록은 이미 했고 다음 달에 시작해요",
  "지원사업 신청해서 초기 비용을 줄이려고요", "상표 등록 진행 중이에요", "사업자등록 해 줘. 그리고 가격은 8,000원이에요", `사업자등록 ${"꼭 ".repeat(40)}해 줘`]) assert.equal(agentChatReply(said, "plan_1"), null, `가로채면 안 되는 말: ${said}`);

// 5) 답 한 줄 + 단추 하나(준비 화면 주소) — 알아듣는 모든 일에서
const ASKS: Array<[string, string]> = [["biz-registration", "사업자등록 해 줘"], ["biz-registration", "사업자등록 해줘요!"], ["biz-registration", "사업자등록 대신 해줄 수 있어?"], ["mail-order", "통신판매업 신고 대신 해 주세요"], ["domain", "도메인 등록 도와줘"], ["smartstore-join", "스마트스토어 입점 진행해 주세요."], ["gov-support", "지원사업 신청 부탁해요"], ["office-search", "소호 오피스 찾아 줘"], ["office-search", "비상주 사무실 알아봐 줘"], ["office-search", "해외 법인 주소 찾아 주세요"]];
for (const [id, said] of ASKS) {
  const reply = agentChatReply(said, "plan a/1");
  assert.ok(reply, `부탁을 알아듣는다: ${said}`);
  const recipe = AGENT_RECIPES.find(item => item.id === id)!;
  assert.ok(reply.text.startsWith(recipe.title), `${said}: 답은 그 일 이름으로 시작`);
  assert.ok(!reply.text.includes("\n") && reply.text.length <= 160, `${said}: 한 줄`);
  assert.ok(reply.action && reply.action.label.length <= 12, `${said}: 단추 하나`);
  if (recipe.status === "ready") { const tail = recipe.page?.reply ?? "계획서대로 준비했어요."; assert.ok([`${recipe.title}, ${tail}`, `${recipe.title}, 해 드릴 수 있어요. ${tail}`].includes(reply.text), `${said}: 열린 일의 답(할 수 있는지 물었으면 '해 드릴 수 있어요'가 먼저)`); assert.equal(reply.action!.label, recipe.page?.label ?? "넣을 내용 보기"); }
  assert.match(reply.action!.href, /^\/plan\/agent(\/[a-z-]+)?\?planId=plan%20a%2F1$/, `${said}: 준비 화면 주소(사업 번호는 주소용으로 바꿔서)`);
}
assert.match(turn, /import \{ AppButton \} from "\.\.\/\.\.\/\.\.\/\.\.\/components\/app-button"/, "공통 버튼");
assert.equal(turn.match(/<AppButton /g)?.length, 1, "단추는 하나");
assert.match(turn, /<AppButton href=\{turn\.action\.href\}/, "단추는 준비 화면으로 가는 링크");
assert.ok(!/<button|<a |<Link/.test(turn), "따로 만든 단추 · 링크를 쓰지 않는다");
assert.equal(turn.match(/<p>/g)?.length, 2, "손님 말 한 줄 · 답 한 줄 — 도움말을 덧붙이지 않는다");
assert.match(turn, /\{turn\.remote && <AgentSummary planId=\{turn\.remote\.planId\} recipeId=\{turn\.remote\.recipeId\} \/>\}/, "열린 일의 답에는 핵심 값 세 줄이 붙는다");
assert.ok(turn.indexOf("<p>{turn.text}</p>") < turn.indexOf("<AgentSummary") && turn.indexOf("<AgentSummary") < turn.indexOf("<AgentRemoteSlot"), "답 한 줄 → 핵심 값 → 단추 순서");

// 6) 화면 전용 말 — 저장 모양은 그대로
assert.match(intake, /key: `agent:\$\{turn\.id\}`, place: \{ kind: "local" as const, after: turn\.after, at: turn\.at \}, value: <AgentTurn turn=\{turn\} \/>/, "한 목록(timeline)의 화면 전용 말로 그린다");
assert.match(intake, /agentTurns\.planId === plan\.planId \?/, "다른 사업의 답이 섞이지 않는다");

// 7) 띄어쓰기 · 가능 질문(2026-12-03 운영: "사업계획서전에 사업자등록 해줄수있어?" 가 대화 AI 로 가서 "대신 해 드리지 않아요"라는 답이 나갔다)
//    규칙: 띄어쓰기는 뜻을 바꾸지 않는다 — 같은 말의 공백을 빼거나 넣어도 결과가 같다. '해 줄 수 있어? · 해 주나요 · 맡겨도 돼요'는 실행 부탁이다
{
  const squeeze = (text: string) => text.replace(/\s+/g, "");
  const spread = (text: string) => text.replace(/(줄)(수)(있)/g, "$1 $2 $3").replace(/해(줘|주|줄)/g, "해 $1");
  const asks = ["사업계획서전에 사업자등록 해줄수있어?", "사업자등록 해 줄 수 있어?", "사업자등록 해줄 수 있나요", "사업자 등록 해 주실 수 있을까요?", "사업자등록도 해주나요?", "사업자등록 맡겨도 돼요?",
    "사업자등록 대신 해줄수있어요?", "사업자등록해줘", "사업자등록 해주세요", "사업자등록 좀 부탁드려요"];
  for (const said of asks) for (const form of [said, squeeze(said), spread(said)]) {
    const reply = agentChatReply(form, "plan_1");
    assert.ok(reply, `실행 부탁으로 알아들어야 한다: ${form}`);
    assert.match(reply!.text, /사업자등록/, form);
    assert.ok(reply!.action?.href.includes("/plan/agent/biz-registration"), form);
  }
  // 할 수 있는지 묻는 말에는 물음에 먼저 답한다
  assert.match(agentChatReply("사업계획서전에 사업자등록 해줄수있어?", "plan_1")!.text, /^사업자등록, 해 드릴 수 있어요\. 계획서대로 준비했어요\.$/);
  assert.doesNotMatch(agentChatReply("사업자등록 해 줘", "plan_1")!.text, /해 드릴 수 있어요/);
  // 손님의 답 · 다른 뜻의 질문은 띄어쓰기를 바꿔도 가로채지 않는다
  for (const said of ["사업자등록은 이미 했고 다음 달에 시작해요", "사업자등록이 가능한 업종인가요?", "사업자등록 없이도 돼요?", "사업자등록이 뭐야?", "상품 등록을 대신 해 주는 서비스예요", "스마트스토어에 입점하고 싶어요"])
    for (const form of [said, squeeze(said)]) assert.equal(agentChatReply(form, "plan_1"), null, `가로채면 안 되는 말: ${form}`);
}

console.log("agent chat: 실행 부탁은 서버 없이 답 한 줄 · 단추 하나, 나머지는 예전 흐름");
