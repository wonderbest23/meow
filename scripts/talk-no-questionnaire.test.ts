import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";

/*
 * 자율 채팅에는 접수 질문표가 없다(2026-12-04 사장님: "기존에 금액 선택하는 것도 없애버려, 자율채팅으로 가야 해 100%") — 실제 AI 0원.
 *   a) 상태 블록    AI 에게 주는 사업 상태에 옛 접수 질문(질문 문장 · 묻는 차례) · '보기:' 가 없다. 자율 채팅 소스는 옛 질문표 · 보기 표를 읽지 않는다
 *   b) 보기 도구    offer_choices 에 금액 · 숫자 범위 보기가 들어가면 내지 않는다(도구 쪽 검사). 어느 지점 · 어느 날짜 같은 갈림길은 낸다
 *   c) 가짜 AI 대화 사업 문장 한 번 → 금액 질문 · 보기 칩 없이 다음 단계(계획서 확인 카드)로 간다 — 업종이 달라도 같다. 금액을 말하면 그 말만 읽어 넣는다(read)
 *   d) 짐작 표시    말하지 않은 칸은 업종 기준값(짐작) 그대로 — 결과물(사업 상태 · 작업 카드)에 '짐작'으로 표시되고, 기준값이 없는 칸(예산)은 지어내지 않는다
 *   e) 지침 · 이어 하기  되묻기는 일을 못 할 때 한 줄만 · 보기는 갈림길에만 · 다시 들어왔을 때 '이어서 정할게요'(질문 차례)가 없다
 * 옛 화면(/plan/chat)의 질문 흐름은 이 시험이 보지 않는다(그대로 둔다).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const AMOUNT_ASK = /(얼마|예산|금액|몇\s*시간)[^.?!\n]*\?/;

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  // 가짜 AI — api.anthropic.com 으로 가는 요청만 가로챈다(시험 실행기는 그 밖의 바깥 요청을 막는다)
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { coreQuestions, detailQuestions, allStructureQuestions, operatingBudget, intakeSectorOptions } = await import("../lib/plan-builder/intake-questions");
  const { businessState, loadBusiness, startBusiness, GUESSED_ROW_MARK } = await import("../lib/talk/business");
  const { TALK_TOOLS, taskCard } = await import("../lib/talk/tools");
  const { TALK_PLAN_FIRST_RULES, TALK_RULES, talkSystemPrompt } = await import("../lib/talk/prompt");
  const { talkResume } = await import("../lib/talk/resume");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { AGENT_RECIPES } = await import("../lib/agent/recipes");
  const { koreaToday } = await import("../lib/agent/vault");
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";
  const tool = (name: string) => { const found = TALK_TOOLS.find((item) => item.name === name); assert.ok(found?.run, `도구 ${name}`); return found!; };

  /** 가짜 AI 로 손님 말 하나 — talk-engine 시험과 같은 길(엔진 · 도구 · 기존 저장 함수) */
  const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
  function conversation() {
    const ownerHash = `talk-noq-${randomUUID()}`, history: Array<{ role: "user" | "assistant"; text: string }> = [];
    let planId: string | null = null;
    return {
      ownerHash, get planId() { return planId; },
      async say(message: string) {
        const events: TalkEvent[] = [];
        const current = await loadBusiness(store, ownerHash, planId);
        const context = { ownerHash, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store, remoteAvailable: false, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
        const result = await runTalkTurn({ message, history: [...history], state: businessState(current?.business ?? null) }, { model: (request) => streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND }), system: talkSystemPrompt(), tools: TALK_TOOLS, context, maxSteps: 6 });
        planId = context.planId;
        const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
        history.push({ role: "user", text: message }, { role: "assistant", text });
        return { events, text, result, cards: events.flatMap((event) => (event.type === "card" ? [event.card] : [])), choices: events.flatMap((event) => (event.type === "choices" ? event.options : [])) };
      },
    };
  }

  await rule("a) 상태 블록 — 옛 접수 질문 문장 · 묻는 차례 · '보기:' 가 없다(칸 이름표만 있다)", async () => {
    const owner = `talk-noq-${randomUUID()}`;
    const started = await startBusiness(store, owner, FIRST);
    assert.ok(started.ok, "사업이 생긴다");
    const business = started.ok ? started.business : null;
    assert.ok(business && !("open" in business), "사업 상태에 '물어볼 것' 목록이 없다");
    const state = businessState(business);
    assert.ok(!/보기\s*:/.test(state), `'보기:' 가 없다 — ${state}`);
    assert.ok(!/물어볼|비어 있는 것|아직 비어/.test(state), "물어볼 순서 · 빈칸 목록 머리가 없다");
    const prompts = new Set([...coreQuestions("startup"), ...coreQuestions("operating"), ...intakeSectorOptions.flatMap((sector) => detailQuestions(sector.value)), ...allStructureQuestions(), operatingBudget].map((question) => question.prompt).filter((prompt) => prompt.length > 8));
    for (const prompt of prompts) assert.ok(!state.includes(prompt), `옛 질문 문장이 없다 — ${prompt}`);
    assert.ok(/\[save_facts 칸 이름\][^\n]*\n[^\n]*budget=/.test(state), "말하면 읽어 넣을 칸 이름표는 그대로(예산도 말하면 넣는다)");
    // get_business · save_facts 결과도 같은 모양 — AI 가 다른 길로 질문 목록을 받지 않는다
    const out = await tool("get_business").run!({ ownerHash: owner, planId: business!.planId, said: [], store, remoteAvailable: false, now: () => new Date(), emit: () => undefined }, {}, "g") as Record<string, unknown>;
    assert.ok(out.planId === business!.planId && !/still_open|question|choices/.test(JSON.stringify(out)), `get_business 결과에도 질문 · 보기가 없다 — ${JSON.stringify(out).slice(0, 200)}`);
    const sources = readdirSync(new URL("../lib/talk/", import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => [name, read(`lib/talk/${name}`)] as const);
    for (const [name, source] of sources) {
      assert.ok(!/plan-builder\/intake-questions|plan-builder\/intake-options/.test(source), `lib/talk/${name} 은 옛 질문표 · 보기 표를 읽지 않는다`);
      assert.ok(!/still_open|askChoices|물어볼 만한/.test(source), `lib/talk/${name} 에 질문 차례가 없다`);
    }
    assert.ok(!/\[아직 비어 있는 것/.test(read("scripts/synthetic-e2e/fake-anthropic.mjs")), "가짜 AI 도 빈칸 목록을 읽지 않는다");
  });

  await rule("b) offer_choices — 금액 · 숫자 범위 보기는 내지 않는다(도구 쪽 검사), 갈림길은 낸다", async () => {
    const offer = tool("offer_choices");
    const run = async (question: string, options: string[], unsure = false) => {
      const shown: TalkEvent[] = [];
      const out = await offer.run!({ ownerHash: "o", planId: null, said: [], store, remoteAvailable: false, now: () => new Date(), emit: (event) => shown.push(event), turn: { say: [], question: "", cards: 0 } }, { question, options, unsure }, "c") as Record<string, unknown>;
      return { out, shown };
    };
    const blocked: Array<[string, string[]]> = [
      ["준비에 쓸 수 있는 돈은 얼마인가요?", ["0원", "100만원~300만원", "300만원~1,000만원", "1,000만원~3,000만원"]],
      ["예산은요?", ["100만원 미만", "300만원쯤"]],
      ["어느 쪽이 가까워요?", ["3천만 원", "5천만 원"]],
      ["어느 쪽이 가까워요?", ["백만 원", "삼백만원"]],
      ["일주일에 몇 시간 쓸 수 있나요?", ["5시간", "10시간", "20시간", "30시간"]],
      ["하루에 얼마나 팔까요?", ["하루 30개", "하루 60개"]],
      ["손님은 몇 명쯤이에요?", ["10~20명", "30명 이상"]],
      ["며칠 여나요?", ["주 3일", "주 5일"]],
      ["마진은요?", ["10%", "20%"]],
      ["어느 쪽이에요?", ["1~3", "4~6"]],
      ["가게 크기는요?", ["10평", "20평"]],
      // 보기가 낱말이어도 금액을 묻는 질문이면 막는다
      ["준비에 쓸 수 있는 돈은 얼마인가요?", ["조금", "넉넉하게"]],
    ];
    for (const [question, options] of blocked) {
      const { out, shown } = await run(question, options, true);
      assert.equal(shown.length, 0, `막는다 — ${question} ${options.join(" / ")}`);
      assert.equal(out.shown, 0); assert.ok(out.refused && /guess|짐작/.test(String(out.note)), `까닭을 AI 에게 돌려준다 — ${JSON.stringify(out)}`);
      assert.equal(typeof offer.ends === "function" ? offer.ends(out) : offer.ends, false, "막힌 보기는 차례를 끝내지 않는다(AI 가 짐작으로 두고 일을 잇는다)");
    }
    const allowed: Array<[string, string[]]> = [
      ["어느 지점부터 할까요?", ["강남점", "홍대점"]],
      ["어느 날 열까요?", ["12월 5일", "12월 6일"]],
      ["어느 날로 할까요?", ["2026-12-05", "2026-12-06"]],
      ["몇 시에 갈까요?", ["오전 10시", "오후 3시 30분"]],
      ["어느 매장이에요?", ["2호점", "본점"]],
      ["무엇부터 할까요?", ["사업계획서 만들어 줘", "사업자등록 해 줘"]],
    ];
    for (const [question, options] of allowed) {
      const { out, shown } = await run(question, options);
      assert.equal(shown.length, 1, `갈림길은 낸다 — ${question} ${options.join(" / ")} ${JSON.stringify(out)}`);
      assert.equal(typeof offer.ends === "function" ? offer.ends(out) : offer.ends, true, "낸 보기는 차례를 끝낸다");
    }
    assert.ok(!/만원|0원|\d+시간/.test(offer.description) && /never/i.test(offer.description) && /amount|number/i.test(offer.description), "도구 설명의 예시 · 금지에 금액 보기가 없다");
  });

  await rule("c) 가짜 AI — 사업 문장 한 번이면 금액 질문 · 보기 칩 없이 다음 단계(계획서 확인 카드)로 간다(업종이 달라도)", async () => {
    for (const sentence of [FIRST, "온라인으로 수제 향초를 만들어 팔고 싶어요", "동네에서 초등학생 수학 과외를 시작하려고 해요"]) {
      const talk = conversation();
      const first = await talk.say(sentence);
      assert.ok(talk.planId, `사업이 생긴다 — ${sentence}`);
      assert.equal(first.choices.length, 0, `보기 칩이 없다 — ${sentence}: ${first.choices.join(" / ")}`);
      assert.ok(!AMOUNT_ASK.test(first.text), `금액 · 시간 질문이 없다 — ${first.text}`);
      assert.ok(first.result.toolCalls.includes("save_facts") && first.result.toolCalls.includes("make_plan"), `저장하고 바로 계획서로 — ${first.result.toolCalls.join(",")}`);
      assert.deepEqual(first.cards.map((card) => card.kind), ["confirm-plan"], "다음 단계 카드 하나(계획서 확인 — 누르기 전에는 아무것도 시작하지 않는다)");
      assert.ok(/짐작/.test(first.text), `말하지 않은 칸은 짐작으로 둔다고 말한다 — ${first.text}`);
      assert.ok(first.result.steps <= 2, `첫 말에 AI 두 걸음까지(${first.result.steps})`);
    }
    // 손님이 스스로 금액을 말하면 그 말만 읽어 넣는다(기존 read 길) — 그 뒤에도 질문 · 보기가 없다
    const talk = conversation();
    await talk.say(FIRST);
    const said = await talk.say("준비 예산은 3천만 원 정도예요");
    assert.deepEqual(said.result.toolCalls.slice(0, 1), ["save_facts"]);
    const coach = readCoach((await store.loadPlan(talk.ownerHash, talk.planId!))!.answers)!;
    assert.equal(coach.fields.find((field) => field.key === "budget")?.basis, "user", "말한 예산은 말한 값으로 들어간다");
    assert.equal(said.choices.length, 0); assert.ok(!AMOUNT_ASK.test(said.text), said.text);
    // 딴 물음에도 '다시 돌아와서' 질문이 붙지 않는다
    const aside = await talk.say("근데 사업자등록은 언제 해요?");
    assert.ok(!/다시 돌아와서/.test(aside.text) && aside.choices.length === 0, `물음에는 답만 — ${aside.text}`);
  });

  await rule("d) 짐작 표시 — 말하지 않은 칸은 결과물에 '짐작'으로, 기준값이 없는 칸(예산)은 지어내지 않는다", async () => {
    const talk = conversation();
    await talk.say(FIRST);
    const now = (await loadBusiness(store, talk.ownerHash, talk.planId))!;
    const { known, guessed } = now.business;
    assert.ok(guessed.length >= 3, `업종 기준값으로 채운 칸이 있다(${guessed.length})`);
    assert.ok(guessed.every((row) => row.guess === true), "서비스가 채운 칸은 모두 짐작 표시");
    assert.ok(known.every((row) => !row.guess), "손님이 말한 칸에는 짐작 표시가 없다");
    const coach = readCoach(now.plan.answers)!;
    assert.ok(coach.fields.some((field) => field.basis === "proposal") && coach.fields.every((field) => field.basis === "user" || field.basis === "proposal"), "저장도 기존 모양 그대로 — 말한 값(user) · 짐작(proposal)");
    assert.equal(coach.fields.find((field) => field.key === "budget"), undefined, "예산은 묻지도 지어내지도 않는다(말하면 그때 넣는다)");
    const state = businessState(now.business);
    assert.ok(/\(짐작\)/.test(state) && guessed.every((row) => state.includes(`- ${row.label} (${GUESSED_ROW_MARK}): ${row.value}`)), "AI 가 보는 상태에도 짐작 칸이 짐작 머리 아래 — 줄마다 짐작 표시(scripts/rule-guessed-rows-not-said.test.ts)");
    // 작업 카드(사업자등록) — 손님이 말하지 않은 상호 · 개업일은 짐작
    const recipe = AGENT_RECIPES.find((item) => item.id === "biz-registration")!;
    const card = taskCard(recipe, now.plan, koreaToday(new Date("2026-12-04T03:00:00Z")), false, "t");
    const row = (label: string) => card.rows.find((item) => item.label === label);
    assert.equal(row("상호")?.guess, true, "서비스가 지은 상호는 짐작");
    assert.equal(row("개업일")?.guess, true, "개업일은 짐작");
  });

  await rule("e) 지침 · 이어 하기 — 질문표 · 보기 목록을 가리키지 않고, 되묻기는 한 줄 · 보기는 갈림길에만", async () => {
    const all = [...TALK_RULES, ...TALK_PLAN_FIRST_RULES].map((item) => item.text).join("\n");
    assert.ok(!/open list|lists choices|in order from/i.test(all), "규칙이 상태 블록의 질문 목록 · 보기를 가리키지 않는다");
    // 2026-12-05 범용 비서: 기본 표는 business 줄(사업 이야기일 때만), 옛 '계획서 먼저' 표(TALK_PLAN_FORCED=1)는 loose 줄 그대로 — 둘 다 질문표가 없다
    const loose = TALK_PLAN_FIRST_RULES.find((item) => item.id === "loose")!.text, general = TALK_RULES.find((item) => item.id === "business")!.text, ask = TALK_RULES.find((item) => item.id === "ask")!.text;
    for (const text of [loose, general]) {
      assert.match(text, /no set-up questionnaire/i);
      assert.match(text, /budget/i, "예산 같은 값을 묻지 않는다고 밝힌다");
      assert.match(text, /one short line/i, "막힐 때만 한 줄로 묻는다");
    }
    assert.match(loose, /make_plan/, "옛 표: 사업이 저장되면 바로 계획서를 권한다");
    assert.ok(!/make_plan/.test(general), "범용 표: 사업이 저장돼도 계획서를 바로 권하지 않는다(계획서는 plan 줄 — 옵션)");
    assert.match(ask, /real alternatives/i); assert.match(ask, /never offer amounts of money or number ranges/i);
    const business = { planId: "p", title: "달빛", revision: 1, known: [], guessed: [], keys: [], hasDirection: false, hasPlan: false, ready: true };
    for (const hasPlan of [false, true]) assert.equal(talkResume({ ...business, hasPlan } as never), null, "다시 들어와도 질문 차례 · 정해진 다음 단계로 끌지 않는다(사업은 대화에 붙는 자료)");
  });

  if (failures.length) { console.error(`talk-no-questionnaire: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-no-questionnaire: 질문표 없음 · 금액 보기 막힘 · 첫 문장 → 다음 단계 · 짐작 표시 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
