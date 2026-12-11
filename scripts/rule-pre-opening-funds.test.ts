import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 아직 문을 열기 전(준비 중 · 열려고 · 창업 예정 · 사업자등록 전)이라고 말한 손님이 정책자금 · 대출을 물으면, 답은
 *   ① 정책자금은 사업자등록을 마친 뒤에 신청한다는 문장과 ② 예비창업자가 볼 곳 한 문장(확인된 표의 신청 사이트 · 전화)을 담는다.
 *   이미 가게를 하는 손님 · 단계를 말하지 않은 손님은 지금 답 그대로. 정책자금 질문이 아니면 붙지 않는다. AI 가 이미 말했으면 겹치지 않는다.
 * 2026-12-11 손님 대화 점검 24차 17: "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요" — 답이 일반경영안정자금 "업력과 상관없이 소상공인이 받을 수 있어요" ·
 *   청년고용연계자금 · 신용취약소상공인자금과 한도 · 금리를 댔지만, 사업자등록 뒤에야 신청할 수 있다는 말이 없어 지금 바로 신청할 수 있다고 읽혔다.
 * 구조: 단계 판단은 한 곳(lib/talk/business-line.ts foundingStage — 표 data/talk/business-line.json stage) · 문장은 확인된 표 한 곳(data/facts/policy-funds.json preOpening)
 *   → 상태 덩어리 줄(lib/facts/policy-funds.ts preOpeningState) → 확정 답(lib/talk/engine.ts close → preOpeningTail)이 빠진 문장만 첫 문단 바로 뒤에 넣는다(28차 17 — 답 앞에 넣지 않음).
 * 칸(실제 AI 0원): 준비 중 × 자금 질문 → 문장 있음 / 가게 하는 중 × 자금 질문 → 없음 / 준비 중 × 다른 질문 → 없음 / AI 가 이미 말함 → 겹치지 않음 /
 *   단계 판단 말투 여러 가지(가장 최근 말이 이긴다) / 표의 출처 · 전화가 공식 표와 같음 / 엔진 · /api/talk 이 잇는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
const squash = (text: string) => text.replace(/\s+/g, "");

const ASK = "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요";
const RUNNING = "울산에서 카페를 3년째 운영 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요";
// 24차 17 답(줄인 것) — 사업자등록 말이 없다
const REPLY = "울산에서 카페를 준비 중이시면 소상공인시장진흥공단 자금을 먼저 보세요.\n\n- 일반경영안정자금: 업력과 상관없이 소상공인이 받을 수 있어요. 한도 7천만 원, 연 4.72%예요.\n- 청년고용연계자금: 업력 3년 미만 청년 대표면 한도 7천만 원, 연 4.12%예요.\n\n예산이 다 나가면 마감하니 소상공인정책자금 사이트나 전화 1533-0100에서 지금 공고를 확인해 보세요.";

type PreOpening = { say: { registration: string; prefounder: string; prefounderShort: string }; source: { name: string; url: string }; checked: string; fact: string };

async function main() {
  const funds = await import("../lib/facts/policy-funds") as Record<string, unknown> & typeof import("../lib/facts/policy-funds");
  const line = await import("../lib/talk/business-line") as Record<string, unknown>;
  const preOpeningState = funds.preOpeningState as ((message: string, said: readonly string[]) => string) | undefined;
  const preOpeningIn = funds.preOpeningIn as ((state: string) => string[]) | undefined;
  const preOpeningTail = funds.preOpeningTail as ((text: string, sentences: readonly string[]) => string) | undefined;
  const foundingStage = line.foundingStage as ((said: readonly string[]) => string) | undefined;
  const table = funds.POLICY_FUNDS as unknown as { preOpening?: PreOpening; common: { apply: { name: string; phone: string } } };

  await rule("1) 확인된 표 — 문장 둘 · 공식 출처 · 확인 날짜 · 신청 사이트 이름과 전화는 공통 줄과 같고 금액 · 금리 없음", () => {
    const pre = table.preOpening;
    assert.ok(pre, "data/facts/policy-funds.json preOpening");
    assert.ok(funds.POLICY_FUND_HOSTS.includes(new URL(pre!.source.url).hostname), pre!.source.url);
    assert.match(pre!.checked, /^20\d\d-\d\d-\d\d$/);
    assert.ok(pre!.fact.trim(), "출처 페이지가 적은 사실");
    assert.match(pre!.say.registration, /사업자등록/);
    assert.match(pre!.say.prefounder, /예비창업자/);
    assert.ok(pre!.say.prefounder.includes(table.common.apply.name) && pre!.say.prefounder.includes(`전화 ${table.common.apply.phone}`), "신청 사이트 이름 · 전화는 공통 줄 그대로");
    for (const sentence of Object.values(pre!.say)) {
      assert.ok(!/[A-Za-z]/.test(sentence), `영문 없음: ${sentence}`);
      assert.ok(!/\d[\d,.]*\s*(?:원|만|억|%)/.test(sentence), `지어낸 금액 · 금리 없음: ${sentence}`);
      assert.match(sentence, /[.요]$/);
    }
  });

  await rule("2) 단계 판단 — 준비 중 · 열려고 · 창업 예정 · 사업자등록 전 / 운영 중 · N년째 · 열었어요 / 모름 · 가장 최근 말이 이긴다", () => {
    assert.ok(foundingStage, "lib/talk/business-line.ts foundingStage");
    const preparing = [ASK, "카페 열려고 하는데 대출 받을 수 있나요", "내년 봄에 창업 예정이에요", "아직 사업자등록 전이에요", "예비창업자인데 지원금 있어요?", "분식집 차리려고요", "아직 가게를 열기 전이에요", "꽃집 오픈 준비하고 있어요", "창업 준비를 하고 있어요", "사업자등록을 아직 안 했어요"];
    const running = [RUNNING, "카페를 운영하고 있어요", "식당 한 지 2년 됐어요", "작년에 가게를 열었어요", "사업자등록은 했어요", "미용실 5년째 하고 있어요", "이미 오픈했어요", "편의점을 하고 있는데 대출 알아봐요"];
    const unknown = ["정책자금 받을 수 있는 거 알려 주세요", "소상공인 대출 조건이 뭐예요", "주말에 볼 만한 영화 추천해 주세요", "창업자금 지원되는 저금리 대출 알려 주세요"];
    for (const said of preparing) assert.equal(foundingStage!([said]), "preparing", said);
    for (const said of running) assert.equal(foundingStage!([said]), "running", said);
    for (const said of unknown) assert.equal(foundingStage!([said]), "", said);
    assert.equal(foundingStage!(["카페 준비 중이에요", "정책자금 알려 주세요"]), "preparing", "앞 말의 단계가 남는다");
    assert.equal(foundingStage!(["카페 준비 중이에요", "지난달에 드디어 가게를 열었어요", "정책자금 알려 주세요"]), "running", "가장 최근 말이 이긴다");
    assert.equal(foundingStage!(["카페를 운영하고 있어요", "2호점은 아직 준비 중이에요"]), "preparing", "가장 최근 말이 이긴다");
  });

  await rule("3) 상태 덩어리 — 준비 중 × 자금 질문에만 그 줄 · 가게 하는 중 · 모름 · 다른 질문은 빈 글", () => {
    assert.ok(preOpeningState && preOpeningIn, "lib/facts/policy-funds.ts preOpeningState · preOpeningIn");
    const pre = table.preOpening!;
    const state = preOpeningState!(ASK, [ASK]);
    assert.deepEqual(preOpeningIn!(`[지금 상태]\n${state}\n[다른 줄] 무엇`), [pre.say.registration, pre.say.prefounder]);
    assert.equal(preOpeningState!(RUNNING, [RUNNING]), "", "가게 하는 중");
    assert.equal(preOpeningState!("정책자금 받을 수 있는 거 알려 주세요", ["정책자금 받을 수 있는 거 알려 주세요"]), "", "단계 모름 — 지금 답 그대로");
    assert.equal(preOpeningState!("정책자금 알려 주세요", ["카페 준비 중이에요", "정책자금 알려 주세요"]), state, "앞 말에서 준비 중");
    assert.equal(preOpeningState!("카페 메뉴 가격은 얼마가 좋아요?", ["카페 준비 중이에요", "카페 메뉴 가격은 얼마가 좋아요?"]), "", "자금 질문 아님");
    assert.deepEqual(preOpeningIn!("[지금 상태]\n아무 줄"), []);
  });

  await rule("4) 확정 답 — 빠진 문장만 첫 문단 바로 뒤로(답 앞이 아님 · 답이 이미 신청 안내를 말했으면 짧은 문장) · 이미 말했으면 겹치지 않음 · 줄이 없으면 그대로", () => {
    assert.ok(preOpeningTail, "lib/facts/policy-funds.ts preOpeningTail");
    const pre = table.preOpening!;
    const both = [pre.say.registration, pre.say.prefounder];
    const fixed = preOpeningTail!(REPLY, both);
    const [first, ...rest] = REPLY.split("\n\n");
    // REPLY 는 이미 신청 사이트 · 전화를 말한다 — 예비창업자 문장은 안내 없는 짧은 문장(scripts/rule-added-sentence-after-opening.test.ts)
    assert.equal(fixed, [first, `${pre.say.registration} ${pre.say.prefounderShort}`, ...rest].join("\n\n"), fixed);
    assert.equal(preOpeningTail!(fixed, both), fixed, "두 번 넣어도 같다");
    assert.equal(preOpeningTail!(REPLY, []), REPLY, "줄이 없으면 그대로");
    assert.equal(preOpeningTail!("", both), "", "빈 답은 그대로");
    // AI 가 다른 말로 이미 말함 — 겹치지 않는다
    const said = `정책자금은 사업자등록을 하신 뒤에 신청할 수 있어요.\n\n${REPLY}`;
    assert.equal(preOpeningTail!(said, both), said.replace("\n\n", `\n\n${pre.say.prefounderShort}\n\n`), "등록 문장은 이미 있음 — 예비창업자 문장만, 그 문단 바로 뒤");
    const saidBoth = `사업자등록을 마친 다음에 신청하세요. 예비창업자 지원은 공단에 물어보세요.\n\n${REPLY}`;
    assert.equal(preOpeningTail!(saidBoth, both), saidBoth);
    // '사업자등록'이 신청 순서와 상관없는 말이면 말한 것이 아니다
    const other = `사업자등록번호를 준비해 두세요.\n\n${REPLY}`;
    assert.ok(squash(preOpeningTail!(other, both)).includes(squash(pre.say.registration)));
  });

  await rule("5) 엔진 — 상태 덩어리에 그 줄이 있으면 확정 답 첫 문단 · 없으면(가게 하는 중) 답 그대로", async () => {
    assert.ok(preOpeningState, "preOpeningState");
    const { runTalkTurn } = await import("../lib/talk/engine");
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const reply = async (message: string, state: string) => {
      const events: TalkEvent[] = [];
      const context = { ownerHash: "rule-pre-opening", planId: null, said: [message], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
      const model: TalkModel = async (request) => { request.onText(REPLY); return done(); };
      await runTalkTurn({ message, history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
      return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    };
    const pre = table.preOpening!;
    const preparing = await reply(ASK, `[지금 상태 — 서버가 붙인 자료]\n${funds.policyFundState(ASK)}\n${preOpeningState!(ASK, [ASK])}`);
    assert.equal(preparing.split("\n\n")[0], REPLY.split("\n\n")[0], "답의 첫마디가 첫 문단");
    assert.equal(preparing.split("\n\n")[1], `${pre.say.registration} ${pre.say.prefounderShort}`, preparing);
    const running = await reply(RUNNING, `[지금 상태 — 서버가 붙인 자료]\n${funds.policyFundState(RUNNING)}\n${preOpeningState!(RUNNING, [RUNNING])}`);
    assert.ok(!running.includes("사업자등록") && !running.includes("예비창업자"), running);
  });

  await rule("6) /api/talk 이 손님이 한 말로 그 줄을 싣고 엔진이 확정 답에서 맞춘다", () => {
    assert.match(read("app/api/talk/route.ts"), /preOpeningState\(turn\.message, context\.said\)/);
    assert.match(read("lib/talk/engine.ts"), /preOpeningTail\(final, preOpeningIn\(input\.state\)\)/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-pre-opening-funds: all rules passed");
}
void main();
