import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { krwPerUsd, priceFor } from "../../lib/llm/cost";
import { streamToolTurn } from "../../lib/llm/tool-turn";
import { setLlmUsageListener } from "../../lib/llm/usage";
import type { BusinessStore } from "../../lib/talk/business";
import type { TalkModel } from "../../lib/talk/engine";
import type { TalkEvent, TalkHistoryTurn } from "../../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../../lib/talk/tools";

/*
 * 시작 말투(지침 biz-voice — lib/talk/start-voice.ts) 실제 AI 점검 — 손님 말 12개(scripts/start-voice-real/cases.json). **돈이 든다. 사장님 허락을 받은 사람이 직접 돌린다.**
 * scripts/rule-start-voice.test.ts 는 지침 글만 잠근다. 실제 AI 가 그 말투대로 답하는지는 이 도구로 답을 받아 사람(또는 지침을 모르는 다른 모델)이 읽고 채점한다 — 이 도구는 채점하지 않는다.
 * /api/talk 과 같은 길(운영 기본 — 계획서 옵션 도구 · 같은 지침 · 같은 상태 줄 · 다음 말 도구)을 메모리 DB 로 돌린다(scripts/business-switch-real/run.ts 와 같은 조립).
 * 운영과 다른 점: 웹 검색 · 서버 브라우저 · 기억 · 손님 대화 기록이 없다(한 마디짜리 새 대화). 운영 DB · 다른 바깥 요청은 닿지 않는다(api.anthropic.com 뿐 — 코드가 막는다).
 * 걸음 상한과 '글만 쓰게 부르기'는 운영과 같다(talkMaxSteps · textOnly → toolChoice none — lib/talk/server.ts talkModelCall). 2026-12-23 전에는 상한 3 · 변환 없음이라 답 없는 차례의 마지막 다시 부르기에 닿지 못했다.
 * 상한(코드가 막는다): Claude 호출 MAX_CALLS(기본 40, 최대 48)번 · 총액 MAX_USD(기본 2.5, 최대 2.7)달러.
 * 열쇠는 환경값 ANTHROPIC_API_KEY 로만(출력 · 기록하지 않는다):
 *   node --env-file=<열쇠 파일> --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/start-voice-real/run.ts
 *   BASE=1 시작 말투 줄만 뺀 지침으로(= 그 줄이 없던 때의 답 — 앞뒤 견주기용) · DRY=1 가짜 AI(0원 — 이 도구 확인) · ONLY=d1,i3 일부만 · CONC=4 동시 수 · OUT=result-1 결과 파일 이름(scripts/start-voice-real/<OUT>.md) · JSON_OUT=<경로> 답 전문(채점용)
 */
type Case = { id: string; group: "doubt" | "idea" | "running" | "task"; saved?: string; say: string };
type Row = Case & { reply: string; cards: string[]; choices: string[]; next: string[]; tools: string; steps: number; error?: string };

const MAX_CALLS = Math.min(Number(process.env.MAX_CALLS) || 40, 48), MAX_USD = Math.min(Number(process.env.MAX_USD) || 2.5, 2.7);
const HERE = join(process.cwd(), "scripts/start-voice-real");

async function main() {
  Object.assign(process.env, { PERSISTENCE_MODE: "demo-memory", INTAKE_ESTIMATE: "1", NEXT_PUBLIC_BUSINESS_INTAKE_V2: "1", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", NEXT_PUBLIC_SUPABASE_URL: "", OPENAI_API_KEY: "" });
  const dry = process.env.DRY === "1", key = dry ? "synthetic-not-a-real-key" : process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY 환경값이 필요해요(--env-file 로 넘겨 주세요)");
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
    if (!res.ok) console.log(`  [호출 ${calls}] HTTP ${res.status} ${(await res.clone().text()).slice(0, 300)}`);
    return res;
  };
  const { talkModel, talkMaxOutputTokens, talkMaxSteps, talkModelTakesFallbacks, TALK_USAGE_KIND } = await import("../../lib/talk/config");
  const model = talkModel(), price = priceFor(model)?.price;
  // 값표에 없는 모델이면 금액이 0으로만 세어져 금액 상한이 죽는다 — 실제 AI 를 부를 때는 시작도 하지 않는다(가짜 AI 는 0원이라 그대로)
  if (!price && !dry) throw new Error(`모델 ${model} 의 값이 값표(lib/llm/cost)에 없어 금액 상한을 걸 수 없습니다 — 멈춥니다`);
  setLlmUsageListener((entry) => {
    const plain = entry.inputTokens - entry.cacheReadTokens - entry.cacheWriteTokens;
    usd += price ? (plain * price.input + entry.cacheReadTokens * price.cacheRead + entry.cacheWriteTokens * price.cacheWrite + entry.outputTokens * price.output) / 1e6 : 0;
  });
  const { startBusiness, loadBusiness, talkStateHead } = await import("../../lib/talk/business");
  const { businessLineState, savedAsideState } = await import("../../lib/talk/business-line");
  const { switchPendingState } = await import("../../lib/talk/business-switch");
  const { runTalkTurn } = await import("../../lib/talk/engine");
  const { serverBrowserState, talkSystemPrompt, todayState, TALK_RULES } = await import("../../lib/talk/prompt");
  const { adoptedWords, planOfferState, planOptionalRules, planOptionalTools } = await import("../../lib/talk/plan-optional");
  const { promptTools, TALK_TOOLS } = await import("../../lib/talk/tools");
  const { factsState } = await import("../../lib/facts/tax-basics");
  const { policyFundState, preOpeningState } = await import("../../lib/facts/policy-funds");
  const { saveIntakeCommand } = await import("../../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../../lib/plan-builder/plan-server-store");
  const voice = TALK_RULES.find((rule) => rule.id === "biz-voice");
  if (!voice) throw new Error("이 가지의 지침에 biz-voice 줄이 없어요 — 시작 말투가 든 가지에서 돌려 주세요");
  // BASE=1 — 시작 말투 줄 하나만 뺀 지침(다른 줄 · 순서는 그대로). 뺀 것이 그 한 줄뿐인지 길이로 확인한다
  const base = process.env.BASE === "1";
  const systemFor = (full: string) => {
    if (!base) return full;
    const line = `- ${voice.text}\n`, cut = full.replace(line, "");
    if (full.length - cut.length !== line.length || cut.includes(voice.text)) throw new Error("시작 말투 줄을 지침에서 정확히 빼지 못했어요");
    return cut;
  };
  const store: BusinessStore = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const call: TalkModel = (request) => streamToolTurn({ provider: "anthropic", apiKey: key, model }, { ...request, ...(request.textOnly ? { toolChoice: { type: "none" as const } } : {}), maxOutputTokens: talkMaxOutputTokens(), effort: "low", kind: TALK_USAGE_KIND, timeoutMs: 60_000, fallbacks: talkModelTakesFallbacks(model) });

  const only = new Set((process.env.ONLY ?? "").split(",").map((id) => id.trim()).filter(Boolean));
  const cases = (JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8")) as { cases: Case[] }).cases.filter((item) => !only.size || only.has(item.id));

  async function runCase(item: Case): Promise<Row> {
    const owner = `voice-real-${item.id}-${randomUUID()}`;
    let planId: string | null = null;
    if (item.saved) {
      const started = await startBusiness(store, owner, item.saved);
      if (!started.ok) throw new Error(`사업을 만들지 못함: ${item.id}`);
      planId = started.business.planId;
    }
    // 새 대화의 첫 마디 — 저장된 사업이 있으면 상태 줄에만 실린다
    const history: TalkHistoryTurn[] = [];
    const current = await loadBusiness(store, owner, planId);
    const events: TalkEvent[] = [];
    const used: string[] = [];
    const message = item.say;
    const context: TalkToolContext = { ownerHash: owner, planId, said: [message], adopted: adoptedWords(history, message), history, store, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event) };
    const offer = planOfferState(history, message, current?.business ?? null);
    const tools = planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) }).map((tool): TalkTool => (tool.run ? { ...tool, run: (ctx, input, id) => { used.push(tool.name); return tool.run!(ctx, input, id); } } : tool));
    const aside = savedAsideState(current?.business ?? null, context.said);
    const switchLine = switchPendingState(history);
    const state = `${talkStateHead(current?.business ?? null, { planOn: offer.asked })}\n${businessLineState(current?.business ?? null, context.said)}${aside ? `\n${aside}` : ""}${switchLine ? `\n${switchLine}` : ""}\n${todayState(new Date())}\n${serverBrowserState(false)}\n[본인확인 정보(간편인증용 — 값은 금고에만 있다)] 아직 받지 않았어요${factsState(message, new Date()) ? `\n${factsState(message, new Date())}` : ""}${policyFundState(message) ? `\n${policyFundState(message)}` : ""}${preOpeningState(message, context.said) ? `\n${preOpeningState(message, context.said)}` : ""}`;
    const list = promptTools(tools, context);
    const result = await runTalkTurn({ message, history, state }, { nextSay: true, model: call, system: systemFor(talkSystemPrompt({ tools: list, rules: planOptionalRules() })), tools, context, maxSteps: talkMaxSteps() });
    const reply = [...events].reverse().find((event) => event.type === "assistant") as { text?: string } | undefined;
    const cards = events.flatMap((event) => (event.type === "card" ? [`${event.card.kind}${"title" in event.card && event.card.title ? `: ${event.card.title}` : ""}`] : []));
    const choices = events.flatMap((event) => (event.type === "choices" ? event.options : []));
    const next = events.flatMap((event) => (event.type === "next" ? event.says : []));
    return { ...item, reply: reply?.text ?? "", cards, choices, next, tools: used.join(" → ") || "-", steps: result.steps, ...(result.reason === "failed" ? { error: "AI 호출 실패" } : {}) };
  }

  console.log(`모델 ${model} · 손님 말 ${cases.length}개 · 상한 호출 ${MAX_CALLS}번 · $${MAX_USD}${base ? " · 시작 말투 줄 뺀 지침" : ""}${dry ? " · 가짜 AI(0원)" : ""}`);
  const rows: Row[] = [];
  // 첫 칸은 혼자(지침 캐시를 쓴다), 나머지는 CONC 개씩
  const conc = Math.max(1, Math.min(Number(process.env.CONC) || 4, 6));
  const queue = [...cases];
  const first = queue.shift();
  if (first) rows.push(await runCase(first));
  await Promise.all(Array.from({ length: conc }, async () => { for (let item = queue.shift(); item; item = queue.shift()) rows.push(await runCase(item).catch((error): Row => ({ ...item!, reply: "", cards: [], choices: [], next: [], tools: "-", steps: 0, error: error instanceof Error ? error.message.slice(0, 120) : "실패" }))); }));
  const order = new Map(cases.map((item, index) => [item.id, index]));
  rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  for (const row of rows) console.log(`\n── ${row.id} [${row.group}]${row.saved ? ` (저장된 사업: ${row.saved})` : ""}\n손님: ${row.say}\n답: ${row.reply || "(없음)"}${row.cards.length ? `\n카드: ${row.cards.join(" / ")}` : ""}${row.choices.length ? `\n보기 칩: ${row.choices.join(" / ")}` : ""}${row.next.length ? `\n다음 말 칩: ${row.next.join(" / ")}` : ""}\n도구: ${row.tools}${row.error ? ` · ${row.error}` : ""}`);

  const krw = Math.round(usd * krwPerUsd());
  const spend = `Claude 호출 ${calls}번 · 약 $${usd.toFixed(3)}(약 ${krw}원)${stopped ? ` · 멈춤: ${stopped}` : ""}`;
  console.log(`\n${spend}`);
  if (process.env.JSON_OUT && !dry) writeFileSync(process.env.JSON_OUT, JSON.stringify({ model, spend, rows }, null, 2));
  const out = (process.env.OUT ?? "").replace(/[^a-z0-9-]/gi, "");
  if (out && !dry) {
    const cell = (text: string) => text.replace(/\|/g, "/").replace(/\n+/g, "<br>");
    const head = "| 칸 | 묶음 | 저장된 사업 | 손님 말 | 답 | 카드 · 칩 | 도구 |\n|---|---|---|---|---|---|---|";
    const line = (row: Row) => `| ${row.id} | ${row.group} | ${row.saved ?? "-"} | ${cell(row.say)} | ${cell(row.reply) || "(없음)"}${row.error ? ` **${row.error}**` : ""} | ${cell([...row.cards, ...row.choices.map((item) => `보기: ${item}`), ...row.next.map((item) => `다음 말: ${item}`)].join(" / ")) || "-"} | ${row.tools} |`;
    writeFileSync(join(HERE, `${out}.md`), `# 시작 말투 — 실제 AI 답 ${rows.length}개 (${new Date().toISOString().slice(0, 10)}, 모델 ${model}${base ? ", 시작 말투 줄 뺀 지침" : ""})\n\n- ${spend}\n- 운영과 다른 점: 웹 검색 · 서버 브라우저 · 기억 · 앞선 대화가 없는 새 대화의 첫 마디.\n- 이 표는 받은 답 그대로다. 채점은 이 파일에 없다(PR 설명에 적는다).\n\n${head}\n${rows.map(line).join("\n")}\n`);
    console.log(`결과 파일: scripts/start-voice-real/${out}.md`);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
