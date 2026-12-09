import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 가격 · 업체 비교 부탁은 서버 브라우저(start_work)로 가지 않는다 — 코드가 가른다(AI 가 start_work 를 불러도 시작하지 않는다).
 * 2026-12-09 손님 대화 점검 2차 13: 가격 찾기가 서버 브라우저 일로 새어 검색 결과 링크를 누르려다 승인을 기다리며 멈췄고, 그 뒤 대화가 막혔다(14 옛 말 · 15 무응답).
 * 칸(실제 AI 0 · 작업 서버 0 — 가짜 AI 대본 · 가짜 작업 서버로 엔진을 실제로 돌린다):
 *   부탁 = 서비스 표의 업체 서비스 가격(세무사 · 사무실 · 간판 · 법무사 · 변리사) · 여러 곳 견주기(비교 · 싼 곳 · 근처) · 한 사이트 한 상품 값 · 가격 아닌 사이트 일
 *   × 계정 = 서버 브라우저 씀 · 못 씀 × 검색 = 이 차례에 됨 · 안 됨 × 시작 주소 = 없음 · 공개 검색 페이지 · 손님이 말한 사이트
 *   ① 가격 부탁은 어떤 칸에서도 일이 시작되지 않고 줄에도 서지 않는다 — 결과는 find_priced_providers 로 가라는 말(검색이 되면) · 못 찾았다고 한 줄(안 되면)
 *   ② 한 사이트 · 한 상품의 값(교보문고에서 책 가격)과 가격 아닌 사이트 일은 그대로 시작된다
 *   ③ 손님이 주소를 직접 말한 사이트에서 하는 가격 일은 그 사이트를 여는 일이라 시작된다(공개 검색 페이지는 손님이 말한 사이트가 아니다)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[]) => ({ ok: true as const, text: "", calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call })) });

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
  const { isPriceAsk } = await import("../lib/providers/services");

  const turn = async (message: string, over: { remote?: boolean; search?: boolean; busy?: boolean; startUrl?: string } = {}) => {
    const events: TalkEvent[] = [], results: unknown[] = [];
    const w = world(Boolean(over.busy));
    let calls = 0;
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, loadBusiness: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: over.remote !== false, now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: [], ...(over.remote !== false ? { work: w.work } : {}), ...(over.search ? { searched: searchPool() } : {}) } as unknown as TalkToolContext;
    const model = async (input: { messages?: Array<{ content?: unknown }> }) => {
      calls += 1;
      if (calls === 1) return step([{ name: "start_work", input: { goal: message, plan: "찾아볼게요.", title: "가격 찾기", emoji: "🔎", ...(over.startUrl ? { start_url: over.startUrl } : {}) } }]);
      const last = input.messages?.at(-1)?.content;
      results.push(last);
      return step([]);
    };
    await runTalkTurn({ message, history: [], state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 3 });
    const queued = events.filter((event) => event.type === "queued");
    const cards = events.flatMap((event) => (event.type === "card" && event.card.kind === "work" ? [event.card] : []));
    return { starts: w.starts, queued, cards, result: JSON.stringify(results) };
  };

  const PRICE = ["대구 수성구 세무사 기장료 비교해 줘", "성수동 비상주 사무실 가격 알아봐 줘", "수원 간판 견적 어디가 싼지 찾아 줘", "법인 설립 법무사 수수료 알려 줘", "상표 출원 변리사 비용 찾아봐", "근처 공유오피스 월 이용료 비교 좀"];
  const NOT_PRICE = ["교보문고에서 책 가격 알려 줘", "홈택스에서 사업자등록 신청 화면 열어 줘", "네이버 예약에서 내일 7시 자리 있는지 봐 줘"];

  await rule("⓪ 가르는 말 — 업체 서비스 가격 · 여러 곳 견주기는 가격 부탁, 한 사이트 한 상품 값 · 가격 아닌 일은 아니다", () => {
    for (const said of PRICE) assert.equal(isPriceAsk(said), true, said);
    for (const said of NOT_PRICE) assert.equal(isPriceAsk(said), false, said);
  });

  await rule("① 가격 부탁은 어떤 칸에서도 시작 · 줄 · 카드가 없다(계정 2 × 검색 2 × 앞 일 2 × 시작 주소 2)", async () => {
    for (const said of PRICE) for (const remote of [true, false]) for (const search of [true, false]) for (const busy of [false, true]) for (const startUrl of [undefined, "https://search.naver.com/search.naver?query=x"]) {
      const t = await turn(said, { remote, search, busy, ...(startUrl ? { startUrl } : {}) });
      const cell = JSON.stringify({ said, remote, search, busy, startUrl });
      assert.deepEqual(t.starts, [], `시작하지 않는다 ${cell}`);
      assert.equal(t.queued.length, 0, `줄에 서지 않는다 ${cell}`);
      assert.equal(t.cards.length, 0, `일 카드가 없다 ${cell}`);
      assert.match(t.result, /not_browser/, `가격 길로 돌려보낸다 ${cell}`);
      assert.match(t.result, search ? /find_priced_providers/ : /could not look prices up/, `검색 ${search ? "됨 → find_priced_providers" : "안 됨 → 못 찾았다는 한 줄"} ${cell}`);
      assert.doesNotMatch(t.result, /준비하고 있어요/, `'준비 중'이라고 하지 않는다 ${cell}`);
    }
  });

  await rule("② 한 사이트 한 상품 값 · 가격 아닌 사이트 일은 그대로 시작된다", async () => {
    for (const said of NOT_PRICE) { const t = await turn(said, { search: true }); assert.deepEqual(t.starts, [said], said); }
  });

  await rule("③ 손님이 주소를 직접 말한 사이트의 가격 일은 그 사이트를 여는 일 — 시작된다", async () => {
    const said = "https://www.zaksimspace.co.kr 에서 대구 비상주 사무실 가격 비교해 줘";
    const t = await turn(said, { search: true, startUrl: "https://www.zaksimspace.co.kr/locations" });
    assert.equal(t.starts.length, 1);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-never-browser: all rules passed");
}
void main();
