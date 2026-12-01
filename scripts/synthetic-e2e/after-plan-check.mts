// 계획서 뒤(결제 전) 대화(#514)와 질문 답 '되묻지 않기'(#513) 점검 — 실제 AI 12번, 적은 돈(2026-12-01 사장님 허락, 상한 1,000원).
// 운영 사이트는 건드리지 않는다. 사이트가 쓰는 AI 함수(chatIntake · helpIntake)를 서버와 같은 자료 모양으로 바로 부른다.
//   LLM_TEXT_PROVIDER=anthropic LLM_MAX_KRW=1000 LLM_USAGE_LOG=<새 파일> \
//   NODE_OPTIONS="--import ./scripts/synthetic-e2e/llm-usage-logger.mjs" node --env-file=.env.eval.local --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/synthetic-e2e/after-plan-check.mts [출력.json]
import { writeFileSync } from "node:fs";
const root = process.cwd();
const { chatIntake, helpIntake } = await import(root + "/lib/plan-builder/intake-extraction.ts");
const { resolveTextLLMConfig } = await import(root + "/lib/llm/config.ts");
const config = resolveTextLLMConfig("chat-check");
if (!config) throw new Error("no AI config");

const current: Record<string, string> = { customer: "근처 직장인", offer: "수제 도시락", channel: "배달앱", price: "9000원", unitCost: "3500원", cost: "1500000원", hours: "50시간", capacity: "대표자 혼자 / 하루 40개" };
const FACTS = [
  { questionId: "customer", label: "주요 고객", current: current.customer },
  { questionId: "offer", label: "제공할 상품", current: current.offer },
  { questionId: "channel", label: "고객을 만나는 곳", current: current.channel },
  { questionId: "price", label: "판매 가격", current: current.price },
  { questionId: "structure.unitCost", label: "한 건당 비용", current: current.unitCost },
  { questionId: "structure.cost", label: "매달 나가는 비용", current: current.cost },
  { questionId: "hoursPerWeek", label: "일주일에 쓸 수 있는 시간", current: current.hours },
  { questionId: "capacity", label: "운영 범위", current: current.capacity },
];
const card = {
  identity: { headline: "단지 앞에서 매일 바뀌는 집밥 도시락", name: "오늘밥상" },
  startingPlan: { scope: "점심 위주 배달앱 판매, 하루 40개까지", price: "9,000원", firstStep: "단지 커뮤니티에 시식 20개 나누고 반응 보기" },
  alternatives: [{ title: "직장인 정기 주문(주 5일)", why: "매일 같은 수량이라 재료 낭비가 적다" }, { title: "포장 전문(매장 픽업)", why: "배달 수수료가 없어 한 개 남는 돈이 크다" }],
};
const financial = "한 개 9,000원(부가세 뺀 8,182원) − 재료 3,500원 − 배달앱 수수료 약 15% → 한 개 남는 돈 약 3,450원. 월 고정비 150만 원 → 월 435개면 본전(하루 약 17개).";
const fields = Object.entries({ business: "아파트 단지 앞 수제 도시락 가게", ...current }).map(([key, value]) => ({ key, value, by: key === "business" ? "founder" : "service" }));
// 서버(intake-service)의 계획서 뒤 chatContext 와 같은 모양
const chatContext = JSON.stringify({ planWritten: true, business: "오늘밥상", fields, direction: JSON.stringify(card), financial, ownerNotes: [] });
// 서버의 질문 답(help) context 와 같은 모양 — 2026-12-01부터 사이트가 계산한 돈 숫자(financial)도 함께 넘긴다
const helpContext = JSON.stringify({ stage: "startup", business: "아파트 단지 앞 수제 도시락 가게", fields: fields.map(({ key, value }) => ({ key, value, basis: key === "business" ? "user" : "proposal" })), financial, excerpted: true });

type Case = { id: string; ai: "chat" | "help"; message: string; want: "change" | "none" | "any"; field?: string; pick?: boolean };
const CASES: Case[] = [
  { id: "p1", ai: "chat", message: "가격을 9,000원에서 10,000원으로 바꿔 주실 수 있나요?", want: "change", field: "price" },
  { id: "p2", ai: "chat", message: "예약은 앱으로 하고 싶어요", want: "any" },
  { id: "p3", ai: "chat", message: "가격을 자연스럽게 올리고 싶어", want: "any", pick: true },
  { id: "p4", ai: "chat", message: "고마워요", want: "none" },
  { id: "p5", ai: "chat", message: "계획서 문장을 좀 더 부드럽게 다듬어 줘", want: "none" },
  { id: "p6", ai: "chat", message: "재료비가 4,000원으로 올랐어요", want: "change", field: "structure.unitCost" },
  { id: "p7", ai: "chat", message: "이 계획서대로 하면 망하지 않을까?", want: "none" },
  { id: "p8", ai: "chat", message: "배달앱 말고 다른 방법 추천해줘", want: "any", pick: true },
  { id: "h1", ai: "help", message: "가격 얼마로 하면 좋을지 추천해 줘", want: "none", pick: true },
  { id: "h2", ai: "help", message: "손님 만나는 곳은 어디가 좋아? 하나 골라줘", want: "none", pick: true },
  { id: "h3", ai: "help", message: "처음엔 혼자 할까 알바를 쓸까?", want: "none", pick: true },
  { id: "h4", ai: "help", message: "주요 고객은 누구로 하면 좋을까?", want: "none", pick: true },
];
// 손님에게 고르라고 되넘기는 끝 문장
const ASK_BACK = /(알려\s*주(시|세)|말씀해\s*주(시|세)|골라\s*주(시|세)|편하신\s*(곳|걸|것)|어떤\s*(곳|쪽|방법)[^.]*\?|어디[^.]*\?|원하시는[^.]*\?|어떠세요\?|어떻게\s*생각하세요)/;
// 계획서 뒤에 나오면 안 되는 예전 정해진 답
const CANNED = /새\s*대화에서|말투는\s*(안|바꾸지)/;
const rows = await Promise.all(CASES.map(async c => {
  const problems: string[] = [];
  if (c.ai === "chat") {
    const r = await chatIntake(config, FACTS, chatContext, c.message);
    if (!r.ok) return { ...c, ok: false, problems: [`실패 ${r.reason}`] };
    const last = r.answer.split(/(?<=[.?!요])\s+/).filter(Boolean).at(-1) ?? "";
    if (c.want !== "none" && ASK_BACK.test(last)) problems.push(`끝 문장이 되물음: ${last}`);
    if (CANNED.test(r.answer)) problems.push("엉뚱한 정해진 답");
    if (r.rethink) problems.push("계획서 뒤인데 방향 다시 정리(rethink)");
    if (c.want === "change" && !r.changes.some((x: { questionId: string }) => x.questionId === c.field)) problems.push(`${c.field} 안 바꿈`);
    if (c.want === "none" && r.changes.length) problems.push(`바꾸지 말아야 함: ${JSON.stringify(r.changes)}`);
    return { ...c, ok: !problems.length, problems, changes: r.changes, rethink: r.rethink, answer: r.answer };
  }
  const r = await helpIntake(config, helpContext, c.message);
  if (!r.ok) return { ...c, ok: false, problems: [`실패 ${r.reason}`] };
  const text = (r as { message?: string; answer?: string }).message ?? (r as { answer?: string }).answer ?? JSON.stringify(r);
  const last = text.split(/(?<=[.?!요])\s+/).filter(Boolean).at(-1) ?? "";
  if (ASK_BACK.test(last)) problems.push(`끝 문장이 되물음: ${last}`);
  return { ...c, ok: !problems.length, problems, answer: text };
}));
for (const row of rows) console.log(`${row.ok ? "맞음" : "틀림"} ${row.id} [${row.ai}/${row.want}] "${row.message}" ${row.problems.join(" / ")}\n   ${((row as { answer?: string }).answer ?? "").replace(/\s+/g, " ").slice(0, 260)}${(row as { changes?: unknown[] }).changes?.length ? `\n   바꿀 값: ${JSON.stringify((row as { changes?: unknown[] }).changes)}` : ""}`);
console.log(JSON.stringify({ cases: rows.length, ruleOk: rows.filter(r => r.ok).length }));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows, null, 2));
