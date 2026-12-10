import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 손님이 새 주제를 꺼내면 답은 새 주제로 바로 간다 — 앞 주제를 말하지 않고, 무엇부터 할지 묻지 않는다.
 *   앞 차례가 답을 받지 못한 질문으로 끝났어도(코드가 쓴 고정 질문 — 도구의 before · 보기 칩 등) 마찬가지다.
 * 2026-12-10 손님 대화 점검 7차 1: 앞 차례가 서명 부탁(코드가 쓴 근로계약서 고정 질문 셋)이었고, 손님이 "동네에 작은 꽃집을 열고 싶어요"를 보냈더니
 *   "방금 근로계약서 얘기를 하던 중이라 헷갈리지 않게 여쭤볼게요. 알바생 서명 건도 이어서 진행할까요, 아니면 꽃집 준비가 먼저인가요?"가 나왔다.
 *   6차의 '…얘기는 잠시 두고' 거르기(rule-no-internal-words)와 같은 자리 · 같은 모양으로 이 갈래 전체를 덮는다.
 * 칸(실제 AI 0):
 *   1) 점검 7차 1의 글 그대로 — 첫 말풍선은 '꽃집을 열고 싶으시군요.'만, 둘째 말풍선은 그대로
 *   2) 같은 갈래의 다른 모양(아까 · 앞에서 · 하던 중 · 이어서/계속 … 아니면 … 먼저/부터) — 문장째 빠진다 · 그 문장을 알리던 여는 말('먼저 알려 드릴 게 있어요.')도 함께
 *   3) 사업 안의 진짜 고르기 질문 · '이어서'가 든 보통 안내 · 여는 말 뒤에 진짜 내용이 오면 — 그대로
 *   4) 코드가 글을 쓰는 도구(before)는 모두 자기가 쓴 글을 알아본다(wrote) — 그 글이 바로 앞 AI 차례면 AI 에게 '서비스가 쓴 배경, 할 일 아님' 한 줄이 손님 말 블록에 붙는다
 *   5) 바로 앞 AI 차례가 AI 가 쓴 보통 글이면 그 줄은 없다(배경 줄이 늘 붙지 않는다)
 *   6) 지침(GENERAL_LATEST)이 이 모양들 · 답 못 받은 질문(서비스가 쓴 고정 질문 · 보기 칩)을 들어 말하지 말라고 한다 · 낱말은 표 한 곳(data/talk/customer-words.json)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const CASE1_ONE = "꽃집을 열고 싶으시군요. 먼저 알려 드릴 게 있어요. 방금 근로계약서 얘기를 하던 중이라 헷갈리지 않게 여쭤볼게요. 알바생 서명 건도 이어서 진행할까요, 아니면 꽃집 준비가 먼저인가요?";
const CASE1_TWO = "꽃집 이야기부터 정리해 볼게요. 두 가지만 골라 주세요. 건너뛰셔도 돼요.\n\n1. 어떤 꽃집인가요? (생화 매장 판매 · 꽃다발 예약 주문 · 화분과 식물 위주)\n2. 손님은 누가 올 것 같나요? (근처 주민 · 선물 사려는 직장인 · 행사 주문 고객)";

async function main() {
  const words = await import("../lib/talk/customer-words") as Record<string, unknown>;
  const clean = words.customerText as (text: string, options?: { message?: string }) => string;

  await rule("1) 점검 7차 1의 글 그대로 — 첫 말풍선은 새 주제 한 줄만", () => {
    assert.equal(clean(CASE1_ONE), "꽃집을 열고 싶으시군요.");
    // 질문 답의 앞 문단은 한 말풍선으로 모이고 건너뛰기 한 줄은 질문 바로 앞(2026-12-10 점검 8차 — lib/talk/light-questions.ts · scripts/rule-light-question-shape.test.ts)
    // 질문 앞 글은 되짚기 첫 문장 하나만(2026-12-10 점검 9차 1 · 3 — '꽃집 이야기부터 정리해 볼게요. 두 가지만 골라 주세요.'도 빠진다)
    // 고정 말은 첫마디 차례(손님 말이 물음이 아님)에만 — 엔진이 손님 말과 함께 거른다(2026-12-10 점검 10차 5). 7차 1 의 손님 말 그대로
    assert.equal(clean(`${CASE1_ONE}\n\n${CASE1_TWO}`, { message: "동네에 작은 꽃집을 열고 싶어요" }), `꽃집을 열고 싶으시군요. 건너뛰셔도 돼요.\n\n${CASE1_TWO.split("\n\n")[1]}`);
  });

  await rule("2) 같은 갈래의 다른 모양 — 문장째 빠진다(알리는 여는 말도 함께)", () => {
    const tail = "꽃집은 생화 관리가 가장 손이 많이 가요.";
    for (const line of [
      "방금 근로계약서 얘기를 하던 중이라 헷갈리지 않게 여쭤볼게요.",
      "아까 상표 출원 이야기를 나누던 중이라 먼저 여쭤볼게요.",
      "앞에서 서명 건을 진행하던 중이었어요.",
      "알바생 서명 건도 이어서 진행할까요, 아니면 꽃집 준비가 먼저인가요?",
      "근로계약서 얘기를 계속 할까요, 아니면 꽃집부터 볼까요?",
      "서명 건은 마저 진행할까요, 아니면 꽃집 이야기부터 할까요?",
    ]) {
      assert.equal(clean(`꽃집을 열고 싶으시군요. ${line} ${tail}`), `꽃집을 열고 싶으시군요. ${tail}`, line);
      assert.equal(clean(`꽃집을 열고 싶으시군요. 먼저 알려 드릴 게 있어요. ${line} ${tail}`), `꽃집을 열고 싶으시군요. ${tail}`, `여는 말 + ${line}`);
    }
  });

  await rule("3) 진짜 고르기 질문 · '이어서'가 든 보통 안내 · 여는 말 뒤 진짜 내용 — 그대로", () => {
    for (const keep of [
      "꽃다발 예약부터 할까요, 아니면 매장 판매가 먼저인가요?",
      "사업자등록을 마치면 이어서 통신판매업 신고를 진행하면 돼요.",
      "먼저 알려 드릴 게 있어요. 꽃집은 생화 폐기율이 높아요.",
      "방금 말씀하신 예산이면 소형 매장이 맞아요.",
    ]) assert.equal(clean(keep), keep, keep);
  });

  const { talkMessages } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { REQUEST_SIGNATURE_TOOL } = await import("../lib/integrations/tools");
  const asks = await import("../lib/integrations/document-asks");
  const tools = [...TALK_TOOLS, REQUEST_SIGNATURE_TOOL];
  const blocksOf = (history: Array<{ role: "user" | "assistant"; text: string }>) => {
    const messages = (talkMessages as unknown as (input: unknown, tools?: unknown) => Array<{ role: string; content: unknown }>)({ message: "동네에 작은 꽃집을 열고 싶어요", history, state: "[상태]" }, tools);
    const last = messages.at(-1)!;
    return { messages, texts: (Array.isArray(last.content) ? last.content : []).map((block: { text?: string }) => block.text ?? "") };
  };

  await rule("4) 코드가 글을 쓰는 도구는 모두 wrote 를 갖고 · 그 글이 바로 앞이면 '배경' 한 줄이 손님 말 블록에", () => {
    const writers = tools.filter((tool) => typeof (tool as { before?: unknown }).before === "function");
    assert.ok(writers.length > 0, "before 를 가진 도구가 있다");
    for (const tool of writers) assert.equal(typeof (tool as { wrote?: unknown }).wrote, "function", `${tool.name}: before 로 글을 쓰면 wrote(글) 로 자기 글을 알아본다`);
    for (const kind of asks.DOCUMENT_ASK_KINDS) for (const via of ["link", "service"] as const) {
      const said = `알바생이랑 ${kind.names[0]}를 쓰려고 하는데 서명을 받을 수 있게 해 주세요`;
      const { messages, texts } = blocksOf([{ role: "user", text: said }, { role: "assistant", text: asks.documentAskText(kind, via) }]);
      assert.equal(messages.length, 3, "지난 차례는 그대로 남는다(지우지 않는다)");
      assert.equal(texts.at(-1), "동네에 작은 꽃집을 열고 싶어요", "손님 말이 맨 끝");
      const note = texts.find((text) => /background/i.test(text) && /written by the service/i.test(text));
      assert.ok(note, `${kind.id}/${via}: 배경 한 줄이 없다 — ${JSON.stringify(texts)}`);
      assert.match(note!, /not an open task/i);
      assert.match(note!, /which to do first/i);
    }
  });

  await rule("5) 바로 앞이 AI 가 쓴 보통 글이면 배경 줄 없음", () => {
    const { texts } = blocksOf([{ role: "user", text: "상표 출원 비용이 궁금해요" }, { role: "assistant", text: "상표는 한 류에 6만 6천 원부터예요. 몇 류에 내실 건가요?" }]);
    assert.ok(!texts.some((text) => /written by the service/i.test(text)), JSON.stringify(texts));
  });

  await rule("6) 지침이 이 모양들 · 답 못 받은 질문을 들어 말한다 · 낱말은 표 한 곳", async () => {
    const { GENERAL_LATEST } = await import("../lib/talk/prompt");
    assert.match(GENERAL_LATEST, /하던 중이라/, "'방금 … 얘기를 하던 중이라' 모양을 예로");
    assert.match(GENERAL_LATEST, /아니면 [^"]*먼저인가요/, "'… 이어서 진행할까요, 아니면 … 먼저인가요' 모양을 예로");
    assert.match(GENERAL_LATEST, /never ask which to do first/i);
    assert.match(GENERAL_LATEST, /fixed questions the service asked/i, "서비스가 쓴 고정 질문도 배경");
    const table = JSON.parse(read("data/talk/customer-words.json")) as { internal: Record<string, unknown> };
    assert.ok(Array.isArray(table.internal.earlierTopic) && (table.internal.earlierTopic as unknown[]).length >= 2, "앞 주제 문장 모양은 data/talk/customer-words.json internal.earlierTopic");
    assert.equal(typeof table.internal.announce, "string", "알리는 여는 말 모양은 internal.announce");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-topic-switch-clean: all rules passed");
}
void main();
