import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 아는 것을 묻는 말(세금 · 신고 날짜 · 허가 · 뜻 · 정보 찾기 — 손님 대신 어느 사이트에서 할 일이 없는 말)은 서버 브라우저 일(start_work)을 시작하지 않는다 — 코드가 가른다.
 * 2026-12-09 손님 대화 점검 3차 17 · 20: 웹 검색 한도를 다 쓴 차례에 "부가세 간이과세자는 세금계산서를 발행할 수 있어요?" · "울산 정책자금 찾아 주세요"가 서버 브라우저 일로 가서
 *   google.com 을 열지 묻는 승인 카드 · '서버 브라우저 접속을 막아서' 말풍선 · 화면 조작 단계 줄이 나오고 답까지 2~3분 걸렸다. 지침도 '검색이 없으면 start_work'라고 시켰다.
 * 칸(실제 AI 0 · 작업 서버 0 — 가짜 AI 대본 · 가짜 작업 서버로 엔진을 실제로 돌린다):
 *   ⓪ 가르는 말 — 묻는 말 · 정보 찾기는 아는 것 묻기, 사이트에서 할 일(신청 · 예약 · 로그인 · 주문 · 그 사이트에서 찾기 · 주소)은 아니다
 *   ① 아는 것 묻기는 계정 2 × 검색 2 × 앞 일 2 × 시작 주소 2 어느 칸에서도 시작 · 줄 · 일 카드가 없다 — 검색이 되면 web_search 로, 안 되면 아는 만큼 답하고 한 줄 + 공식 확인처
 *   ①-2 가격 페이지 바구니만 있고 웹 검색은 못 하는 차례(#840 뒤 context.searched 가 늘 있다)도 '아는 만큼 + 한 줄'
 *   ② 사이트에서 할 일 · 창업 지식 낱말이 없는 읽기 부탁(책 가격 · 치과 …)은 그대로 시작된다
 *   ③ 지침의 사실 질문 규칙은 '검색이 없으면 start_work'라고 시키지 않는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[]) => ({ ok: true as const, text: "", calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call })) });

const KNOWLEDGE = [
  "부가세 간이과세자는 세금계산서를 발행할 수 있어요?",
  "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요",
  "종합소득세 신고는 언제 해요?",
  "통신판매업 신고는 어떻게 하나요?",
  "사업자등록 신청 어떻게 해요?",
  "음식점 영업신고에 필요한 서류가 뭐예요?",
  "개인사업자랑 법인 차이 알려 주세요",
  "청년 창업 지원금 알아봐 줘",
];
const SITE_WORK = [
  "홈택스에서 사업자등록 신청해 줘",
  "네이버 예약에서 내일 7시 자리 있는지 봐 줘",
  "교보문고에서 책 가격 알려 줘",
  "쿠팡에서 노트북 찾아 줘",
  "https://www.example.co.kr 에서 영업시간 확인해 줘",
  "정부24에서 주민등록등본 떼 줘",
  "인스타그램에 이 사진 올려 줘",
  // 창업 지식 낱말이 없는 읽기 부탁 — 예전처럼 AI 가 고른다(좁게 가른다)
  "책 가격 알아봐 줘",
  "근처 치과 토요일 진료하는 곳 알아봐 줘",
  "사업자등록 해줄수있어?",
];

function world(busy: boolean) {
  const starts: string[] = [];
  const work = {
    start: async (spec: { goal: string }) => { starts.push(spec.goal); return { ok: true as const, runId: `run-${starts.length}` }; },
    pending: async () => null, answer: async () => true,
    active: async () => (busy ? { runId: "run-old", state: "running" as const, waiting: true } : null),
    reap: async () => false,
  };
  return { work, starts };
}

async function main() {
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { searchPool } = await import("../lib/providers/pool");
  const { isKnowledgeAsk } = await import("../lib/talk/ask-kind");
  const { GENERAL_HANDLING } = await import("../lib/talk/prompt");

  const turn = async (message: string, over: { remote?: boolean; search?: boolean; busy?: boolean; startUrl?: string; poolOnly?: boolean } = {}) => {
    const events: TalkEvent[] = [], results: unknown[] = [];
    const w = world(Boolean(over.busy));
    let calls = 0;
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, loadBusiness: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: over.remote !== false, now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: [], ...(over.remote !== false ? { work: w.work } : {}), ...(over.search ? { searched: searchPool(), searchable: true } : {}), ...(over.poolOnly ? { searched: searchPool(), searchable: false } : {}) } as unknown as TalkToolContext;
    const model = async (input: { messages?: Array<{ content?: unknown }> }) => {
      calls += 1;
      if (calls === 1) return step([{ name: "start_work", input: { goal: message, plan: "확인해 볼게요.", title: "알아보기", emoji: "🔎", ...(over.startUrl ? { start_url: over.startUrl } : {}) } }]);
      results.push(input.messages?.at(-1)?.content);
      return step([]);
    };
    await runTalkTurn({ message, history: [], state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 3 });
    return { starts: w.starts, queued: events.filter((event) => event.type === "queued"), cards: events.filter((event) => event.type === "card"), result: JSON.stringify(results) };
  };

  await rule("⓪ 가르는 말 — 묻는 말 · 정보 찾기는 아는 것 묻기, 사이트에서 할 일은 아니다", () => {
    for (const said of KNOWLEDGE) assert.equal(isKnowledgeAsk(said), true, said);
    for (const said of SITE_WORK) assert.equal(isKnowledgeAsk(said), false, said);
  });

  await rule("① 아는 것 묻기는 어떤 칸에서도 시작 · 줄 · 카드가 없다(계정 2 × 검색 2 × 앞 일 2 × 시작 주소 2)", async () => {
    for (const said of KNOWLEDGE) for (const remote of [true, false]) for (const search of [true, false]) for (const busy of [false, true]) for (const startUrl of [undefined, "https://google.com"]) {
      const t = await turn(said, { remote, search, busy, ...(startUrl ? { startUrl } : {}) });
      const cell = JSON.stringify({ said, remote, search, busy, startUrl });
      assert.deepEqual(t.starts, [], `시작하지 않는다 ${cell}`);
      assert.equal(t.queued.length, 0, `줄에 서지 않는다 ${cell}`);
      assert.equal(t.cards.length, 0, `카드가 없다 ${cell}`);
      assert.match(t.result, /not_browser/, `아는 것 묻기라고 돌려보낸다 ${cell}`);
      assert.match(t.result, search ? /web_search/ : /could not check a live source/, `검색 ${search ? "됨 → web_search" : "안 됨 → 아는 만큼 + 한 줄"} ${cell}`);
      if (!search) assert.match(t.result, /official place/, `공식 확인처를 댄다 ${cell}`);
      assert.doesNotMatch(t.result, /준비하고 있어요/, `'준비 중'이라고 하지 않는다 ${cell}`);
    }
  });

  await rule("①-2 가격 바구니만 있고 웹 검색은 못 하는 차례(#840 뒤) — 'web_search 로 찾아라'가 아니라 아는 만큼 + 한 줄", async () => {
    for (const said of KNOWLEDGE) {
      const t = await turn(said, { poolOnly: true });
      assert.deepEqual(t.starts, [], said);
      assert.match(t.result, /could not check a live source/, said);
      assert.doesNotMatch(t.result, /Look it up with web_search/, said);
    }
  });

  await rule("② 사이트에서 할 일은 그대로 시작된다", async () => {
    for (const said of SITE_WORK) { const t = await turn(said, { search: false }); assert.equal(t.starts.length, 1, said); }
  });

  await rule("③ 지침의 사실 질문 규칙은 '검색이 없으면 start_work'라고 시키지 않는다", () => {
    const text = GENERAL_HANDLING.find((item) => item.id === "facts-search")!.text;
    assert.doesNotMatch(text, /otherwise start_work/);
    assert.match(text, /could not check a live source/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-knowledge-not-browser: all rules passed");
}
void main();
