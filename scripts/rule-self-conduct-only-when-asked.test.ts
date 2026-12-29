import assert from "node:assert/strict";

/*
 * 규칙 — '제가 무엇을 누르고 어디서 멈추는지'(되돌리기 어려운 단계 앞에서 멈춘다는 알림)는 그 일을 하는 차례에만 말한다.
 *   손님이 그 일을 해 달라고 했거나(이번 말이 부탁), 일 · 걸음 · 승인 · 신청 · 서명 카드가 화면에 있을 때(이 차례에 카드를 냈거나, 상태 덩어리에 돌고 있는 일 · 기다리는 승인 요청이 있을 때)만.
 *   그냥 물은 차례(지식 질문)의 답에서는 그 문장을 뺀다. 손님이 누르는 것을 알려 주는 문장('업체 줄을 누르면 …')은 그대로.
 * 2026-12-11 손님 대화 점검 21차 20(iOS 앱): "부가세 간이과세자는 세금계산서를 발행할 수 있어요?" — 답은 맞았는데 묻지 않은 말풍선 하나
 *   "세금계산서 발행은 직접 눌러야 하는 단계라서, 발행할 때는 제가 대신 누르지 않고 그 앞에서 멈춰요."
 *   까닭(짐작 — 모델 글): 대화 지침의 '누가 누르나' 덩어리(lib/agent/press-promise.ts pressPromiseRule — 'sign or issue (e-contracts, tax invoices)')가 일 맡기기 줄 안에 늘 실려,
 *   세금계산서라는 낱말만으로 그 약속을 말했다. 지침에 '물은 차례엔 말하지 않는다'를 더하고(모델 몫), 손님 글이 되는 한 곳(lib/talk/engine.ts close)에서 코드가 뺀다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 함수 — {지식 질문} × {21차 20 문장 · 다른 꼴의 멈춤 알림 · 첫 대화 '누가 누르나' 한 줄} → 빠짐, 나머지 말풍선은 그대로
 *   2) 함수 — {부탁하는 말(발행해 주세요 · 신청해줘 · 해 줄 수 있어요? · 맡길게요 …)} → 그대로
 *   3) 함수 — 카드 · 일이 화면에 있는 차례 → 그대로
 *   4) 함수 — 손님이 누르는 것을 알려 주는 문장('누르면' · '눌러 보세요')은 지식 질문에서도 그대로
 *   5) 엔진 — 가짜 AI 가 21차 20 답을 쓰면 마지막 글에 그 문장이 없다 · 같은 글이라도 카드를 낸 차례 · 돌고 있는 일 · 기다리는 승인 요청 · 부탁하는 말이면 남는다
 *   6) 지침 — '누가 누르나' 덩어리가 물은 차례엔 말하지 말라고 적는다
 */
async function rule(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (error) { console.error(`FAIL ${name}`); throw error; }
}

const Q20 = "부가세 간이과세자는 세금계산서를 발행할 수 있어요?";
const STOP20 = "세금계산서 발행은 직접 눌러야 하는 단계라서, 발행할 때는 제가 대신 누르지 않고 그 앞에서 멈춰요.";
const A20 = [
  "간이과세자도 직전 연도 공급대가(매출) 합계가 4,800만 원 이상이면 세금계산서를 발급해요. 국세청 안내 기준이에요.",
  "직전 연도 공급대가가 4,800만 원 미만이거나, 새로 사업을 시작해 간이과세자가 된 첫 과세기간이면 세금계산서는 발급할 수 없고 영수증만 발급해요.",
  STOP20,
  "내 매출이 4,800만 원 기준을 넘는지 같이 따져 볼까요?",
].join("\n\n");
const WITHOUT = A20.replace(`${STOP20}\n\n`, "");

async function main() {
  const words = await import("../lib/talk/customer-words");
  const drop = (words as { dropUnaskedSelfConduct?: (text: string, turn: { acted: boolean; message: string }) => string }).dropUnaskedSelfConduct;
  const { pressPromiseKo, pressPromiseRule } = await import("../lib/agent/press-promise");

  const QUESTIONS = [Q20, "전자계약 서명은 어떻게 해요?", "카드 결제 취소는 며칠 걸려요?", "홈택스에서 사업자등록 신청하려면 뭐가 필요해요?", "세금계산서 어떻게 발행해요?"];
  const STOPS = [
    STOP20,
    "결제 앞에서 멈출게요.",
    "서명은 제가 누르지 않아요.",
    "발행 단추는 제가 대신 눌러 드리지 않고 그 직전에서 멈춰요.",
    // 2026-12-29 전까지 첫 대화 안내에 있던 한 줄(지금 한 줄은 '직접 눌러 주세요'뿐 — 손님이 누르는 것을 알려 주는 글이라 4)에 든다)
    "결제 · 송금 · 탈퇴 · 해지 · 서명 · 발행은 직접 누르시게 그 앞에서 멈추고, 제출 · 신청 · 삭제 · 예약 · 담기 · 보내기 · 동의는 먼저 여쭤본 뒤 제가 눌러요.",
  ];

  await rule("1) 지식 질문 — 내가 누르고 멈추는 것을 말하는 문장은 빠짐 · 나머지 말풍선은 그대로", () => {
    assert.ok(typeof drop === "function", "lib/talk/customer-words.ts dropUnaskedSelfConduct");
    assert.equal(drop!(A20, { acted: false, message: Q20 }), WITHOUT, "21차 20 답");
    for (const message of QUESTIONS) for (const stop of STOPS) {
      const text = `직전 연도 매출이 기준이에요. ${stop}\n\n더 궁금한 게 있으면 물어보세요.`;
      const out = drop!(text, { acted: false, message });
      assert.ok(!out.includes(stop), `'${message}' 에 '${stop}' 이 남음: ${out}`);
      assert.equal(out, "직전 연도 매출이 기준이에요.\n\n더 궁금한 게 있으면 물어보세요.", out);
    }
    // 말풍선이 통째로 그 문장뿐이면 말풍선째 빠진다(빈 줄이 겹치지 않는다)
    assert.ok(!/\n{3,}/.test(drop!(A20, { acted: false, message: Q20 })));
  });

  await rule("2) 부탁하는 말 — 그대로", () => {
    const ASKS = ["세금계산서 발행해 주세요", "홈택스에서 사업자등록 신청해줘", "세금계산서 발행해 줄 수 있어요?", "이 계약서 서명까지 맡길게요", "쿠팡에서 이거 결제해 줘", "전자세금계산서 대신 발행 부탁드려요", "예약해 주실래요?"];
    for (const message of ASKS) assert.equal(drop!(A20, { acted: false, message }), A20, message);
  });

  await rule("3) 카드 · 일이 화면에 있는 차례 — 그대로", () => {
    for (const message of QUESTIONS) assert.equal(drop!(A20, { acted: true, message }), A20, message);
  });

  await rule("4) 손님이 누르는 것을 알려 주는 문장은 지식 질문에서도 그대로", () => {
    const KEEP = [
      pressPromiseKo(),
      "업체 줄을 누르면 그곳 페이지에서 바로 확인하실 수 있어요.",
      "홈택스 › 전자세금계산서 › 발급 메뉴에서 발급 단추를 누르면 돼요.",
      "카드의 [보내기]를 눌러 보세요.",
      "발급은 홈택스에서 직접 하시면 돼요.",
      "세금계산서는 공급자가 발급해요.",
    ];
    for (const sentence of KEEP) {
      const text = `${sentence}\n\n더 궁금한 게 있으면 물어보세요.`;
      assert.equal(drop!(text, { acted: false, message: Q20 }), text, sentence);
    }
  });

  await rule("5) 엔진 — 지식 질문 차례의 마지막 글에 그 문장이 없다 · 카드 · 일 · 승인 요청 · 부탁이면 남는다", async () => {
    const { runTalkTurn } = await import("../lib/talk/engine");
    type Ctx = import("../lib/talk/tools").TalkToolContext;
    const step = (calls: Array<{ id: string; name: string; input: Record<string, unknown> }> = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
    const cardTool = { name: "show_step", status: "ready", activity: "command", when: "test", description: "test", input_schema: { type: "object", properties: {} },
      async run(context: Ctx) { context.emit({ type: "card", card: { kind: "work", id: "w1", title: "세금계산서 발행", line: "발행 앞에서 멈춰요" } } as never); return { ok: true }; } };
    const turn = async (cell: { message: string; state?: string; card?: boolean }) => {
      const events: Array<{ type: string; text?: string }> = [];
      const context = { ownerHash: "o".repeat(64), planId: null, said: [cell.message], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: never) => events.push(event) } as unknown as Ctx;
      const script = cell.card ? [{ calls: [{ id: "c1", name: "show_step", input: {} }] }, { text: A20 }] : [{ text: A20 }];
      let at = 0;
      const model = async (request: { onText: (text: string) => void }) => { const next = script[at++] as { text?: string; calls?: never }; assert.ok(next, "대본보다 많이 불렀다"); if (next.text) request.onText(next.text); return step(next.calls); };
      await runTalkTurn({ message: cell.message, history: [], state: cell.state ?? "[대기 중인 승인 요청] 없어요" }, { model: model as never, system: "s", tools: (cell.card ? [cardTool] : []) as never, context, maxSteps: 3 });
      return [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
    };
    const plain = await turn({ message: Q20 });
    assert.ok(!plain.includes(STOP20), `지식 질문: ${plain}`);
    assert.ok(plain.includes("4,800만 원 이상이면") && plain.includes("같이 따져 볼까요?"), plain);
    assert.ok((await turn({ message: Q20, card: true })).includes(STOP20), "카드를 낸 차례");
    assert.ok((await turn({ message: Q20, state: "[돌고 있는 일] 서버 브라우저에서 하고 있는 일이 있어요.\n[대기 중인 승인 요청] 없어요" })).includes(STOP20), "돌고 있는 일");
    assert.ok((await turn({ message: Q20, state: "[대기 중인 승인 요청] login · \"홈택스 로그인\" — 카드로 답해요." })).includes(STOP20), "기다리는 승인 요청");
    assert.ok((await turn({ message: "세금계산서 발행해 주세요" })).includes(STOP20), "부탁하는 말");
  });

  await rule("6) 지침 — '누가 누르나'는 그 일을 하는 차례에만, 물은 차례엔 말하지 않는다", () => {
    assert.match(pressPromiseRule(), /only ask(?:s)? a question/i);
    assert.match(pressPromiseRule(), /say nothing about who presses it or where you stop/);
  });
  console.log("rule-self-conduct-only-when-asked: all rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
