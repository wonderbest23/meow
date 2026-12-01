// 방향 뒤 대화 '되묻지 않고 골라 추천' 점검(실제 AI · 적은 돈, 2026-12-01).
// 사장님: "디스코드 말고"에 AI가 "어디에서 하고 싶으신지 알려 주세요"로 되물었다 — 알아서 다른 걸 골라 추천해야 한다.
// 거절 · 더 나은 방법 · 걱정 · 모호한 말 · (대조) 값 바꾸기 · 인사를 넣어 답이 되묻는지, 하나를 골라 이름을 대는지 본다. 채점은 규칙 + 사람(눈 가린 채점).
//   LLM_TEXT_PROVIDER=anthropic LLM_MAX_KRW=1500 LLM_USAGE_LOG=tmp/recommend-usage.jsonl \
//   NODE_OPTIONS="--env-file=<.env.local> --import ./scripts/synthetic-e2e/llm-usage-logger.mjs" node --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/synthetic-e2e/chat-recommend-check.mts [출력.json]
import { writeFileSync } from "node:fs";
const root = process.cwd();
const { chatIntake } = await import(root + "/lib/plan-builder/intake-extraction.ts");
const { resolveTextLLMConfig } = await import(root + "/lib/llm/config.ts");
const config = resolveTextLLMConfig("chat-check");
if (!config) throw new Error("no AI config");

type Biz = { business: string; current: Record<string, string>; financial: string; card: object };
const BIZ: Record<string, Biz> = {
  maple: {
    business: "메이플스토리 1:1 성장 코칭",
    current: { customer: "메이플 복귀·초보 유저", offer: "1:1 1시간 코칭(화면 공유)", channel: "디스코드 서버", price: "15000원", cost: "30000원", hours: "5시간", capacity: "대표자 혼자 / 주 5회" },
    financial: "월 고정비 30,000원 · 한 시간 15,000원(부가세 뺀 13,636원) → 월 3회면 고정비를 메움. 주 5회 다 차면 월 약 27만 원.",
    card: {
      identity: { headline: "복귀 유저의 첫 한 달을 함께하는 메이플 코칭", name: "메린이 코치" },
      startingPlan: { scope: "주 5시간 · 디스코드에서 1:1 화면 공유 코칭", price: "1시간 15,000원", firstStep: "관심 조사 글로 2주 안에 시작 월을 남긴 응답 4명 모으기" },
      alternatives: [
        { title: "30분 세팅 점검권", why: "짧고 싸서 처음 사는 사람이 부담이 적다" },
        { title: "4주 성장 패키지", why: "한 번에 여러 회를 묶어 한 사람당 매출이 크다" },
      ],
      assumptions: ["한 사람이 한 달에 1번 등록한다", "디스코드에서 손님을 모은다"],
    },
  },
  dosirak: {
    business: "아파트 단지 앞 수제 도시락 가게",
    current: { customer: "근처 직장인", offer: "수제 도시락", channel: "배달앱", price: "9000원", unitCost: "3500원", cost: "1500000원", hours: "50시간", capacity: "대표자 혼자 / 하루 40개" },
    financial: "한 개 9,000원(부가세 뺀 8,182원) − 재료 3,500원 − 배달앱 수수료 약 15% → 한 개 남는 돈 약 3,450원. 월 고정비 150만 원 → 월 435개면 본전(하루 약 17개).",
    card: {
      identity: { headline: "단지 앞에서 매일 바뀌는 집밥 도시락", name: "오늘밥상" },
      startingPlan: { scope: "점심 위주 배달앱 판매, 하루 40개까지", price: "9,000원", firstStep: "단지 커뮤니티에 시식 20개 나누고 반응 보기" },
      alternatives: [
        { title: "직장인 정기 주문(주 5일)", why: "매일 같은 수량이라 재료 낭비가 적다" },
        { title: "포장 전문(매장 픽업)", why: "배달 수수료가 없어 한 개 남는 돈이 크다" },
      ],
      assumptions: ["배달앱 수수료 15%", "하루 17개 이상 팔린다"],
    },
  },
};
const FACTS = (c: Record<string, string>) => [
  { questionId: "customer", label: "주요 고객", current: c.customer ?? "" },
  { questionId: "offer", label: "제공할 상품", current: c.offer ?? "" },
  { questionId: "channel", label: "고객을 만나는 곳", current: c.channel ?? "" },
  { questionId: "price", label: "판매 가격", current: c.price ?? "" },
  { questionId: "structure.unitCost", label: "한 건당 비용", current: c.unitCost ?? "" },
  { questionId: "structure.cost", label: "매달 나가는 비용", current: c.cost ?? "" },
  { questionId: "hoursPerWeek", label: "일주일에 쓸 수 있는 시간", current: c.hours ?? "" },
  { questionId: "capacity", label: "운영 범위", current: c.capacity ?? "" },
];
// kind: pick = 하나를 골라 추천해야 함 · answer = 묻는 말/걱정에 답 · change = 값 바꾸기(대조) · chat = 인사(대조)
type Case = { id: string; biz: keyof typeof BIZ; message: string; kind: "pick" | "answer" | "change" | "chat"; wantChange?: string };
const CASES: Case[] = [
  { id: "m1", biz: "maple", message: "디스코드말고", kind: "pick" },
  { id: "m2", biz: "maple", message: "더좋은방법없어?", kind: "pick" },
  { id: "m3", biz: "maple", message: "이게최선이야?", kind: "pick" },
  { id: "m4", biz: "maple", message: "음 별로야", kind: "pick" },
  { id: "m5", biz: "maple", message: "돈 더 벌 방법 없을까", kind: "pick" },
  { id: "m6", biz: "maple", message: "가격 너무 비싼거 아니야?", kind: "answer" },
  { id: "d1", biz: "dosirak", message: "배달앱 말고", kind: "pick" },
  { id: "d2", biz: "dosirak", message: "다른 방법 추천해줘", kind: "pick" },
  { id: "d3", biz: "dosirak", message: "손님 어떻게 모아", kind: "pick" },
  { id: "d4", biz: "dosirak", message: "그럼 뭘로 해", kind: "pick" },
  { id: "d5", biz: "dosirak", message: "고객은 근처 대학생으로 할래요", kind: "change", wantChange: "customer" },
  { id: "d6", biz: "dosirak", message: "고마워요", kind: "chat" },
];
// 손님에게 고르라고 되넘기는 말(끝 문장)
const ASK_BACK = /(알려\s*주(시|세)|말씀해\s*주(시|세)|골라\s*주(시|세)|편하신\s*(곳|걸|것)|어떤\s*(곳|쪽|방법)[^.]*\?|어디[^.]*\?|원하시는[^.]*\?)/;
const TAP = /눌러|누르|터치|탭해|직접 고쳐|직접 수정/;
const rows = await Promise.all(CASES.map(async c => {
  const b = BIZ[c.biz];
  const context = JSON.stringify({ business: b.business, fields: [{ key: "business", value: b.business, by: "founder" }], direction: JSON.stringify(b.card), financial: b.financial, ownerNotes: [] });
  const r = await chatIntake(config, FACTS(b.current), context, c.message);
  if (!r.ok) return { ...c, ok: false, problems: [`실패 ${r.reason}`] };
  const sentences = r.answer.split(/(?<=[.?!요])\s+/).filter(Boolean);
  const last = sentences.at(-1) ?? "";
  const problems: string[] = [];
  if (c.kind !== "chat" && ASK_BACK.test(last)) problems.push(`끝 문장이 되물음: ${last}`);
  if (TAP.test(r.answer)) problems.push("눌러서 고치라는 안내");
  if (c.kind === "change" && !r.changes.some((x: { questionId: string }) => x.questionId === c.wantChange)) problems.push(`${c.wantChange} 안 바꿈`);
  if (c.kind !== "change" && r.changes.length) problems.push(`바꾸지 말아야 함: ${JSON.stringify(r.changes)}`);
  return { ...c, ok: !problems.length, problems, rethink: r.rethink, changes: r.changes, answer: r.answer };
}));
for (const row of rows) console.log(`${row.ok ? "맞음" : "틀림"} ${row.id} [${row.kind}] "${row.message}" rethink=${(row as { rethink?: boolean }).rethink} ${row.problems.join(" / ")}\n   ${((row as { answer?: string }).answer ?? "").replace(/\s+/g, " ")}`);
console.log(JSON.stringify({ cases: rows.length, ruleOk: rows.filter(r => r.ok).length }));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows, null, 2));
