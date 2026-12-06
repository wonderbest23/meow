import { randomUUID } from "node:crypto";
import { krwPerUsd, priceFor } from "../../lib/llm/cost";
import { streamToolTurn } from "../../lib/llm/tool-turn";
import { setLlmUsageListener } from "../../lib/llm/usage";
import { businessState, loadBusiness, type BusinessStore } from "../../lib/talk/business";
import { TALK_USAGE_KIND, talkMaxOutputTokens, talkModel, talkModelTakesFallbacks } from "../../lib/talk/config";
import { runTalkTurn, type TalkModel } from "../../lib/talk/engine";
import { serverBrowserState, talkSystemPrompt } from "../../lib/talk/prompt";
import { adoptedWords } from "../../lib/talk/plan-optional";
import type { TalkEvent, TalkHistoryTurn } from "../../lib/talk/protocol";
import { TALK_TOOLS, type TalkToolContext } from "../../lib/talk/tools";

/*
 * 자율 채팅을 실제 Claude 로 짧게 확인하는 도구 — **돈이 든다. 사장님 허락을 받은 사람이 직접 돌린다.**
 * 서버를 띄우지 않고 /api/talk 와 같은 엔진(지침 · 도구 · 걸음)을 메모리 DB 로 돌린다. 계획서 작성 · 작업 서버는 부르지 않는다.
 * 상한(코드가 막는다): Claude 호출 MAX_CALLS(기본 10, 그보다 크게 못 한다)번, 총액 MAX_USD(기본 1달러, 그보다 크게 못 한다).
 * 호출을 보내기 전에 세고, 넘으면 보내지 않고 멈춘다. 바깥으로 나가는 요청은 api.anthropic.com 뿐이다.
 * 열쇠는 환경값 ANTHROPIC_API_KEY 로만 받는다(출력 · 기록하지 않는다):
 *   node --env-file=<열쇠 파일> --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/talk-preview/real-check.ts
 *   작업 서버는 없는 것으로 본다(카드 단추가 [넣을 내용 보기] — startable:false). 켜진 것처럼 보려면 REMOTE=1(카드 모양만 바뀐다 · 작업 서버를 부르지 않는다)
 *   DRY=1 을 붙이면 가짜 AI 로 돈다(0원 — 이 도구 자체를 확인할 때).  손님 말을 바꾸려면 SAY='말1|말2|말3'
 */
const MAX_CALLS = Math.min(Number(process.env.MAX_CALLS) || 10, 10), MAX_USD = Math.min(Number(process.env.MAX_USD) || 1, 1);
const SAY = (process.env.SAY ?? "동네에서 반려견 수제 간식을 만들어서 온라인으로 팔고 싶어요. 아직 아무것도 몰라요.|근데 사업자등록은 꼭 해야 해요? 해 줄 수 있어요?|네 그럼 사업자등록 해 줘").split("|").map((line) => line.trim()).filter(Boolean);

async function main() {
  // 운영 DB · 다른 AI 열쇠가 섞이지 않게 — 메모리 DB 로만 돈다
  Object.assign(process.env, { PERSISTENCE_MODE: "demo-memory", INTAKE_ESTIMATE: "1", NEXT_PUBLIC_BUSINESS_INTAKE_V2: "1", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", NEXT_PUBLIC_SUPABASE_URL: "", OPENAI_API_KEY: "" });
  const dry = process.env.DRY === "1", key = dry ? "synthetic-not-a-real-key" : process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY 환경값이 필요해요(--env-file 로 넘겨 주세요)");
  // 가짜 AI 는 세는 곳 안쪽에 둔다 — DRY 에서도 호출 수 상한이 그대로 돈다
  if (dry) { process.env.SYNTHETIC_TALK_DELAY_MS = "0"; await import("../synthetic-e2e/fake-anthropic.mjs" as string); }
  const real = globalThis.fetch;
  let calls = 0, usd = 0, stopped = "";
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("https://api.anthropic.com/")) throw new Error(`막힌 요청: ${new URL(url).host}`);
    if (calls >= MAX_CALLS || usd >= MAX_USD) {
      stopped = calls >= MAX_CALLS ? `호출 ${MAX_CALLS}번 상한` : `금액 ${MAX_USD}달러 상한`;
      return new Response(JSON.stringify({ type: "error", error: { type: "local_cap" } }), { status: 429 });
    }
    calls += 1;
    const res = await real(input, init);
    if (!res.ok) console.log(`  [호출 ${calls}] HTTP ${res.status} ${(await res.clone().text()).slice(0, 600)}`);
    return res;
  };
  const model = talkModel(), price = priceFor(model)?.price;
  setLlmUsageListener((entry) => {
    // 캐시 읽기 요금은 안내 문서 값($0.10, sonnet-5-5)으로 센다 — lib/llm/cost.ts 표는 $0.20 이라 조금 크게 나온다
    const read = model.startsWith("claude-sonnet-5-5") ? 0.1 : price?.cacheRead ?? 0, plain = entry.inputTokens - entry.cacheReadTokens - entry.cacheWriteTokens;
    const cost = price ? (plain * price.input + entry.cacheReadTokens * read + entry.cacheWriteTokens * price.cacheWrite + entry.outputTokens * price.output) / 1e6 : 0;
    usd += cost;
    console.log(`  [호출 ${calls}] ${entry.ok ? "ok" : "실패"} · 입력 ${entry.inputTokens}(캐시 읽기 ${entry.cacheReadTokens} · 쓰기 ${entry.cacheWriteTokens}) · 출력 ${entry.outputTokens} · $${cost.toFixed(4)}`);
  });
  const { saveIntakeCommand } = await import("../../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../../lib/plan-builder/plan-server-store");
  const owner = `talk-real-${randomUUID()}`;
  const store: BusinessStore = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const call: TalkModel = (request) => streamToolTurn({ provider: "anthropic", apiKey: key, model }, { ...request, maxOutputTokens: talkMaxOutputTokens(), effort: "low", kind: TALK_USAGE_KIND, timeoutMs: 60_000, fallbacks: talkModelTakesFallbacks(model) });
  const history: TalkHistoryTurn[] = [];
  let planId: string | null = null, lastChoices: string[] | undefined;
  console.log(`모델 ${model} · 상한 호출 ${MAX_CALLS}번 · $${MAX_USD}${dry ? " · 가짜 AI(0원)" : ""}`);
  for (const message of SAY) {
    // 남은 호출로 이 말을 끝내기 어려우면(말 하나에 보통 2~3걸음) 시작하지 않는다
    if (MAX_CALLS - calls < 2) { stopped ||= "남은 호출이 2번 미만"; break; }
    const events: TalkEvent[] = [];
    const current = await loadBusiness(store, owner, planId);
    const context: TalkToolContext = { ownerHash: owner, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], adopted: adoptedWords(history, message), store, remoteAvailable: process.env.REMOTE === "1", now: () => new Date(), emit: (event) => events.push(event), ...(lastChoices ? { lastChoices } : {}) };
    console.log(`\n손님: ${message}`);
    const result = await runTalkTurn({ message, history: [...history], state: `${businessState(current?.business ?? null)}\n${serverBrowserState(process.env.REMOTE === "1")}` }, { model: call, system: talkSystemPrompt(), tools: TALK_TOOLS, context, maxSteps: Math.min(4, MAX_CALLS - calls) });
    planId = context.planId;
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    console.log(`AI: ${text}`);
    lastChoices = events.flatMap((event) => (event.type === "choices" ? [event.options] : [])).at(-1);
    console.log(`  도구: ${result.toolCalls.join(" → ") || "-"} · 끝: ${result.reason} · 걸음 ${result.steps}`);
    for (const event of events) {
      if (event.type === "card") console.log(`  카드: ${JSON.stringify(event.card)}`);
      if (event.type === "choices") console.log(`  보기: ${event.options.join(" / ")}`);
      if (event.type === "error") console.log(`  오류: ${event.code}`);
    }
    history.push({ role: "user", text: message }, { role: "assistant", text });
    if (result.reason === "failed") break;
  }
  const after = await loadBusiness(store, owner, planId);
  if (after) console.log(`\n저장된 것 — 말한 값: ${after.business.known.map((row) => `${row.label}=${row.value}`).join(" · ")}\n            짐작: ${after.business.guessed.map((row) => row.label).join(" · ")}`);
  console.log(`\n합계: Claude 호출 ${calls}번 · 약 $${usd.toFixed(4)}(약 ${Math.round(usd * krwPerUsd())}원)${stopped ? ` · 멈춤: ${stopped}` : ""}`);
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
