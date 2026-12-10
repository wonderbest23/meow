import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 한 차례는 그 차례에 내지 않는 카드를 약속하지 않는다(2026-12-10 손님 대화 점검 13차 23).
 *   실제: 근로계약서 서명 흐름에서 이름 · 시급 · 시간 · 시작일을 받은 차례에 계약서는 만들었는데(make_document 는 만들면 차례를 닫는다)
 *         "이어서 서명 링크 카드를 띄울게요."라고만 하고 서명 카드는 나오지 않았다. 파일 줄은 '10KB · docx'.
 *   1) {문서 만듦} × {서명 길 있음(자체 서명 링크 + 이름 앎) · 이름 모름 · 빈 칸 남음 · 서명 꺼짐 · 업체 서명} — 같은 차례에 서명 카드, 아니면 표의 한 문장(signNeeds) 하나
 *   2) 서명 흐름이 아니면(서명 말 없음 · 다른 문서) 예전 그대로 — 카드 · 한 문장 없음, 차례를 닫는다
 *   3) 차례 끝 지킴(signPromiseKept) — 서명 카드 없이 남은 약속 문장은 지우고 한 문장 · 카드가 있거나 조건 붙은 다음 차례 약속('알려 주시면 …')은 그대로 · 13차 23 실제 글
 *   4) 엔진 — 약속만 하고 카드가 없는 차례의 마지막 글에 약속 문장이 없다(가짜 AI)
 *   5) 파일 줄 종류는 쉬운 말(표 latin.plain) — docx · pptx · xlsx · pdf 모두 영문이 남지 않는다 · 카드 화면은 docMetaLine/docKindWord 만 쓴다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
async function rule(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (error) { console.error(`FAIL ${name}`); throw error; }
}

async function main() {
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const { fakeArtifactAuthor } = await import("../lib/artifacts/author");
  const { SIGN_NEEDS, signPromiseKept, blankFields, signerName, signFlowKind } = await import("../lib/integrations/sign-follow");
  const { docMetaLine, docKindWord } = await import("../lib/artifacts/doc-card");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  type Ctx = import("../lib/talk/tools").TalkToolContext;

  const OWNER = "o".repeat(64);
  const make = ARTIFACT_TOOLS.find((tool) => tool.name === "make_document")!;
  let n = 0;
  const filled = { async miniapp() { return null; }, async document(ask: { title: string }) {
    return { title: ask.title, sections: [{ title: "근로 조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["근로자", "김민수"], ["시급", "10,320원"], ["근무", "월~금 10시~16시"], ["시작일", "2026년 12월 15일"], ["사업장", "가나 카페"]] }] }] };
  } };
  const blank = { async miniapp() { return null; }, async document(ask: { title: string }) {
    return { title: ask.title, sections: [{ title: "근로 조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["근로자", "김민수"], ["시급", "10,320원"], ["상호", "확인 필요"], ["대표자 성명", "확인 필요"], ["사업장 주소", "확인 필요"]] }] }] };
  } };
  const said13 = ["근로계약서 만들어서 알바생한테 서명받고 싶어요", "김민수, 시급 10,320원, 월~금 10시부터 4시, 12월 15일부터예요"];
  // 16차 23: 근로계약서는 코드가 칸 표의 틀로 쓴다(작성자를 부르지 않는다) — 서명 카드는 법이 적으라고 한 칸을 모두 받은 차례에만(scripts/rule-sign-doc-ready.test.ts)
  const REST = "하는 일은 서빙이에요. 월급날은 매달 10일, 계좌이체로 줘요. 쉬는 시간 30분. 주휴일은 일요일. 끝나는 날은 정하지 않았어요. 가게 이름은 가나카페, 대표자는 박서연, 가게 주소는 서울 마포구 월드컵로 10이에요.";
  const full = ["근로계약서 만들어서 알바생한테 서명받고 싶어요", `알바생 이름은 김민수예요. 시급 10,320원, 월~금 10시부터 4시, 12월 15일부터예요. ${REST}`];
  const SHORT_NEEDS = "서명 링크를 만들려면 아래 7가지를 더 알려 주세요.\n\n1. 일할 분 이름과 하는 일\n2. 월급날(매달 며칠인지)\n3. 월급 주는 방법(예: 계좌이체)\n4. 쉬는 시간(없으면 '없음')\n5. 주휴일(예: 일요일)\n6. 계약이 끝나는 날(정하지 않았으면 '정하지 않음')\n7. 가게 이름 · 대표자 이름 · 가게 주소";
  const integrations = (own: boolean) => ({
    ...(own ? { ownSign: true } : {}), canText: false, texting: async () => null, templates: async () => [], signing: async () => null,
    document: async () => ({ artifactId: "doc-1", version: 1, title: "김민수 근로계약서" }),
    textTicket: async () => "x", signTicket: async () => "ticket-x",
  });
  const run = async (cell: { said?: string[]; author?: unknown; sign?: "own" | "vendor" | "off"; title?: string }) => {
    const events: Array<{ type: string; card?: { kind?: string; mode?: string } }> = [];
    const turn = { say: [] as string[], question: "", cards: 0, tail: [] as string[], owed: undefined as (() => string) | undefined };
    const ctx = { ownerHash: OWNER, planId: null, said: cell.said ?? said13, store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date(), emit: (event: never) => events.push(event), turn,
      artifacts: { store: new MemoryArtifactStore(() => new Date("2026-12-10T03:00:00Z"), () => `a${++n}`.padEnd(12, "0")), author: cell.author ?? filled, image: null },
      ...(cell.sign === "own" ? { integrations: integrations(true) } : cell.sign === "vendor" ? { integrations: integrations(false) } : {}) } as unknown as Ctx;
    const out = await make.run!(ctx, { title: cell.title ?? "김민수 근로계약서", format: "docx", request: "근로계약서" }, `c${n}`) as Record<string, unknown>;
    const ends = typeof make.ends === "function" ? make.ends(out) : Boolean(make.ends);
    const signCards = events.filter((event) => event.type === "card" && event.card?.kind === "outbound" && event.card.mode === "sign").length;
    const owed = turn.owed?.();
    return { out, ends, signCards, tail: owed ? [...turn.tail, owed] : turn.tail };
  };

  await rule("1) 문서 만듦 × 서명 길 — 같은 차례에 서명 카드, 아니면 표의 한 문장 하나", async () => {
    const own = await run({ sign: "own", said: full });
    assert.equal(own.out.status, "made"); assert.equal(own.signCards, 1, "자체 서명 링크 + 이름 앎 + 칸 모두 → 같은 차례 서명 카드"); assert.equal(own.tail.length, 0); assert.equal(own.ends, true);
    // 이름은 꼭 필요한 칸 — 이름만 빠지면 빈 칸 목록의 한 줄(16차 23: 예전 name 한 문장은 칸 목록에 들어갔다)
    const noName = await run({ sign: "own", said: ["근로계약서 만들어서 서명받고 싶어요", `시급 10,320원, 월~금 10시부터 4시, 12월 15일부터예요. ${REST}`], title: "근로계약서" });
    assert.equal(noName.signCards, 0); assert.deepEqual(noName.tail, ["서명 링크를 만들려면 아래 1가지를 더 알려 주세요.\n\n1. 일할 분 이름"], "이름 모름 → 그 칸만 묻는다"); assert.equal(noName.ends, true);
    // 13차 23 그대로(넷만 줌) — 작성자가 무엇을 쓰든(빈 칸 작성자 포함) 빠진 칸만 번호 목록으로
    for (const author of [blank, filled]) {
      const blanks = await run({ sign: "own", author });
      assert.equal(blanks.signCards, 0);
      assert.deepEqual(blanks.tail, [SHORT_NEEDS], "빈 칸 → 빠진 칸만 묻는 목록");
    }
    const off = await run({ sign: "off", said: full });
    assert.equal(off.signCards, 0); assert.deepEqual(off.tail, [SIGN_NEEDS.off], "꺼짐 → off 한 문장"); assert.equal(off.ends, true);
    const vendor = await run({ sign: "vendor", said: full });
    assert.equal(vendor.out.sign, "model"); assert.equal(vendor.ends, false, "업체 서명 → 차례를 닫지 않고 AI 가 request_signature"); assert.match(String(vendor.out.note), /request_signature/);
    for (const line of [SIGN_NEEDS.name, SIGN_NEEDS.off, SIGN_NEEDS.blanks]) assert.ok(!/검색|도구|시스템|오류|에러|[A-Za-z]/.test(line.replace(/\{\w+\}/g, "")), `표 문장에 속사정 · 영문 없음: ${line}`);
  });

  await rule("2) 서명 흐름이 아니면 예전 그대로", async () => {
    const plain = await run({ sign: "own", said: ["근로계약서 양식 하나 만들어 줘"] });
    assert.equal(plain.signCards, 0); assert.equal(plain.tail.length, 0); assert.equal(plain.ends, true); assert.equal(plain.out.sign, undefined);
    const other = await run({ sign: "own", title: "가게 소개서" });
    assert.equal(other.signCards, 0); assert.equal(other.tail.length, 0, "서명 흐름이어도 다른 종류 문서면 그대로");
    assert.equal(signFlowKind(["오늘 날씨", "메뉴판 만들어 줘"]), null);
    assert.deepEqual(blankFields({ title: "t", sections: [{ title: "s", blocks: [{ type: "table", columns: ["a", "b"], rows: [["상호", "확인 필요"], ["상호", "확인 필요"]] }] }] }), ["상호"]);
    assert.equal(signerName("근로계약서", ["이름은 박지은이에요"], signFlowKind(["근로계약서 서명"])!), "박지은");
  });

  await rule("3) 차례 끝 지킴 — 카드 없는 약속 문장은 지우고 한 문장 · 조건 붙은 약속 · 카드 있는 차례는 그대로", () => {
    const real = "근로계약서를 만들었어요. 사업장 정보는 '확인 필요'로 남겨 두었어요.\n\n이어서 서명 링크 카드를 띄울게요.";
    const kept = signPromiseKept(real, false, true);
    assert.ok(!kept.includes("띄울게요"), kept);
    assert.equal(kept, `근로계약서를 만들었어요. 사업장 정보는 '확인 필요'로 남겨 두었어요.\n\n${SIGN_NEEDS.name}`);
    assert.equal(signPromiseKept(real, false, false), `근로계약서를 만들었어요. 사업장 정보는 '확인 필요'로 남겨 두었어요.\n\n${SIGN_NEEDS.off}`);
    assert.equal(signPromiseKept(real, true, true), real, "카드를 낸 차례는 그대로");
    for (const promise of ["바로 서명 요청 카드를 띄워 드릴게요.", "이어서 서명 링크를 만들어 드릴게요.", "서명 카드를 보여 드릴게요."]) assert.ok(!signPromiseKept(`계약서를 만들었어요. ${promise}`, false, true).includes(promise), promise);
    const conditional = "이름을 알려 주시면 서명 링크를 만들어 드릴게요.";
    assert.equal(signPromiseKept(conditional, false, true), conditional, "다음 차례 약속은 그대로");
    const told = `계약서를 만들었어요. 이어서 서명 링크 카드를 띄울게요.\n\n${SIGN_NEEDS.name}`;
    assert.equal(signPromiseKept(told, false, true), `계약서를 만들었어요.\n\n${SIGN_NEEDS.name}`, "필요한 한 문장은 한 번만");
  });

  await rule("4) 엔진 — 약속만 하고 카드가 없는 차례 · 문서를 만든 차례 모두 마지막 글에 카드 없는 약속이 없다", async () => {
    const { talkStreamText } = await import("../lib/talk/stream-events");
    const step = (calls: Array<{ id: string; name: string; input: Record<string, unknown> }> = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
    const engineTurn = async (sign: "own" | "off", script: Array<{ text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> }>, lines: string[] = said13) => {
      const events: Array<{ type: string; text?: string; card?: { kind?: string; mode?: string } }> = [];
      const context = { ownerHash: OWNER, planId: null, said: lines, store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: never) => events.push(event),
        artifacts: { store: new MemoryArtifactStore(() => new Date("2026-12-10T03:00:00Z"), () => `b${++n}`.padEnd(12, "0")), author: filled, image: null },
        ...(sign === "own" ? { integrations: integrations(true) } : {}) } as unknown as Ctx;
      let at = 0;
      const model = async (request: { onText: (text: string) => void }) => { const next = script[at++]; assert.ok(next, "대본보다 많이 불렀다"); if (next.text) request.onText(next.text); return step(next.calls); };
      await runTalkTurn({ message: lines.at(-1)!, history: [], state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 4 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      const reader = talkStreamText();
      const streamed = events.filter((event) => event.type === "text" || event.type === "retract").reduce((text, event) => reader.apply(text, event as never), "");
      return { final, streamed, signCards: events.filter((event) => event.type === "card" && event.card?.kind === "outbound" && event.card.mode === "sign").length };
    };
    const promise = "근로계약서를 만들었어요. 이어서 서명 링크 카드를 띄울게요.";
    for (const sign of ["own", "off"] as const) {
      const only = await engineTurn(sign, [{ text: promise }]);
      assert.equal(only.signCards, 0);
      assert.ok(!only.final.includes("띄울게요"), `${sign}: ${only.final}`);
      assert.ok(only.final.includes(sign === "own" ? SIGN_NEEDS.name : SIGN_NEEDS.off), `${sign}: 한 문장 ${only.final}`);
    }
    // 13차 23 대본: 문서를 만들고 AI 가 약속 문장 → 자체 서명이면 같은 차례 카드, 꺼짐이면 off 한 문장 · 약속 문장은 남지 않는다
    const made = [{ text: "이어서 서명 링크 카드를 띄울게요.", calls: [{ id: "m1", name: "make_document", input: { title: "김민수 근로계약서", format: "docx", request: "근로계약서" } }] }, { text: "이어서 서명 링크 카드를 띄울게요." }];
    // 칸을 모두 받은 차례면 같은 차례 서명 카드 · 넷만 받은 13차 23 그대로면 빠진 칸 목록(16차 23) — 둘 다 약속 문장은 남지 않는다
    const own = await engineTurn("own", made, full);
    assert.equal(own.signCards, 1, "같은 차례 서명 카드");
    const short = await engineTurn("own", made);
    assert.equal(short.signCards, 0);
    assert.ok(short.final.endsWith(SHORT_NEEDS), short.final);
    for (const text of [short.final, short.streamed]) assert.ok(!text.includes("띄울게요"), text);
    const off = await engineTurn("off", made);
    assert.equal(off.signCards, 0);
    assert.ok(off.final.includes(SIGN_NEEDS.off), off.final);
    assert.ok(/만들었어요\./.test(off.final), `만든 문서 한 줄은 남는다: ${off.final}`);
    for (const text of [off.final, off.streamed]) assert.ok(!text.includes("띄울게요"), text);
  });

  await rule("5) 파일 줄 종류는 쉬운 말 — 영문이 남지 않는다 · 화면은 표 함수만", () => {
    assert.equal(docMetaLine({ name: "김민수 근로계약서.docx", format: "docx", size: 10 * 1024, pages: null }), "10KB · 워드 파일", "13차 23 '10KB · docx'");
    for (const format of ["docx", "pptx", "xlsx", "pdf"] as const) {
      const word = docKindWord(format);
      assert.ok(/^[가-힣 ]+$/.test(word), `${format} → ${word}`);
      assert.ok(!/[A-Za-z]/.test(docMetaLine({ name: `a.${format}`, format, size: 2048, pages: format === "pdf" ? 2 : null }).replace(/\d+(KB|MB)/, "")), format);
    }
    const table = JSON.parse(read("data/talk/customer-words.json")) as { latin: { plain: Array<{ term: string; word: string }> } };
    for (const term of ["docx", "pptx", "xlsx"]) assert.ok(table.latin.plain.some((item) => item.term === term), `표에 ${term}`);
    const card = read("app/plan/talk/DocCard.tsx");
    assert.ok(!/const line = [^\n]*: ext;/.test(card), "카드 정보 줄이 영문 확장자로 떨어지지 않는다");
    assert.match(card, /docKindWord\(format\)/);
  });
  console.log("rule-sign-promise-kept: all rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
