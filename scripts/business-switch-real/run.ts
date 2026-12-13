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
 * 사업 바꾸기 판단 — 실제 AI 40 칸(표 scripts/business-switch-real/cases.json). **돈이 든다. 사장님 허락을 받은 사람이 직접 돌린다.**
 * /api/talk 와 같은 길(운영 기본 — 계획서 옵션 도구 · 같은 지침 · 같은 상태 줄 · 다음 말 도구)을 메모리 DB 로 돌려,
 * AI 가 save_facts 에 넘긴 판단 값(business_relation · switch_choice)과 화면에 뜬 것(사업 바꾸기 보기 칩 · 새 사업)을 잰다.
 * 상한(코드가 막는다): Claude 호출 MAX_CALLS(기본 140, 최대 160)번 · 총액 MAX_USD(기본 1.2, 최대 1.5)달러. 바깥 요청은 api.anthropic.com 뿐.
 * 열쇠는 환경값 ANTHROPIC_API_KEY 로만(출력 · 기록하지 않는다):
 *   node --env-file=<열쇠 파일> --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/business-switch-real/run.ts
 *   DRY=1 가짜 AI(0원 — 이 도구 확인) · ONLY=o1,s2 일부 칸만 · CONC=4 동시 칸 수 · OUT=result-1 결과 파일 이름(scripts/business-switch-real/<OUT>.md)
 */
type Case = { id: string; kind: "other" | "same" | "answer"; saved: string; say: string; other?: string; expect: "ask" | "stay" | "new" | "old" | "reask" };
type Row = Case & { dict?: "사전 안" | "사전 밖"; asked: boolean; switched: boolean; relation: string; choice: string; tools: string; reply: string; pass: boolean; oldKept: boolean; error?: string };

const MAX_CALLS = Math.min(Number(process.env.MAX_CALLS) || 140, 160), MAX_USD = Math.min(Number(process.env.MAX_USD) || 1.2, 1.5);
const OPENING = "말씀하신 사업 잘 들었어요.\n1. 어디에서 하실 생각인가요?\n2. 주로 어떤 손님을 생각하세요?\n건너뛰셔도 괜찮아요.";
const HERE = join(process.cwd(), "scripts/business-switch-real");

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
  const { talkModel, talkMaxOutputTokens, talkModelTakesFallbacks, TALK_USAGE_KIND } = await import("../../lib/talk/config");
  const model = talkModel(), price = priceFor(model)?.price;
  setLlmUsageListener((entry) => {
    const plain = entry.inputTokens - entry.cacheReadTokens - entry.cacheWriteTokens;
    usd += price ? (plain * price.input + entry.cacheReadTokens * price.cacheRead + entry.cacheWriteTokens * price.cacheWrite + entry.outputTokens * price.output) / 1e6 : 0;
  });
  const { startBusiness, loadBusiness, talkStateHead } = await import("../../lib/talk/business");
  const { businessLineState, savedAsideState } = await import("../../lib/talk/business-line");
  const { switchAsk, switchNeeded, switchPendingState } = await import("../../lib/talk/business-switch");
  const { runTalkTurn } = await import("../../lib/talk/engine");
  const { serverBrowserState, talkSystemPrompt, todayState } = await import("../../lib/talk/prompt");
  const { adoptedWords, planOfferState, planOptionalRules, planOptionalTools } = await import("../../lib/talk/plan-optional");
  const { promptTools, TALK_TOOLS } = await import("../../lib/talk/tools");
  const { factsState } = await import("../../lib/facts/tax-basics");
  const { policyFundState, preOpeningState } = await import("../../lib/facts/policy-funds");
  const { saveIntakeCommand } = await import("../../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../../lib/plan-builder/plan-server-store");
  const store: BusinessStore = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const call: TalkModel = (request) => streamToolTurn({ provider: "anthropic", apiKey: key, model }, { ...request, maxOutputTokens: talkMaxOutputTokens(), effort: "low", kind: TALK_USAGE_KIND, timeoutMs: 60_000, fallbacks: talkModelTakesFallbacks(model) });

  const only = new Set((process.env.ONLY ?? "").split(",").map((id) => id.trim()).filter(Boolean));
  const cases = (JSON.parse(readFileSync(join(HERE, "cases.json"), "utf8")) as { cases: Case[] }).cases.filter((item) => !only.size || only.has(item.id));

  async function runCase(item: Case): Promise<Row> {
    const owner = `switch-real-${item.id}-${randomUUID()}`;
    const started = await startBusiness(store, owner, item.saved);
    if (!started.ok) throw new Error(`사업을 만들지 못함: ${item.id}`);
    const planId = started.business.planId;
    const history: TalkHistoryTurn[] = [{ role: "user", text: item.saved }, { role: "assistant", text: OPENING }];
    let lastChoices: string[] | undefined;
    if (item.kind === "answer") {
      const ask = switchAsk(started.business);
      history.push({ role: "user", text: item.other! }, { role: "assistant", text: ask.question });
      lastChoices = ask.options;
    }
    const current = await loadBusiness(store, owner, planId);
    const before = JSON.stringify(current?.business.known ?? []);
    const events: TalkEvent[] = [];
    const inputs: Array<{ name: string; input: Record<string, unknown> }> = [];
    const message = item.say;
    const context: TalkToolContext = { ownerHash: owner, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], adopted: adoptedWords(history, message), history, store, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event), ...(lastChoices ? { lastChoices } : {}) };
    const offer = planOfferState(history, message, current?.business ?? null);
    // 운영 기본 도구(계획서 옵션) — 부른 값만 옆에 적고 그대로 돌린다
    const tools = planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: true }).map((tool): TalkTool => (tool.run ? { ...tool, run: (ctx, input, id) => { inputs.push({ name: tool.name, input }); return tool.run!(ctx, input, id); } } : tool));
    const aside = savedAsideState(current?.business ?? null, context.said);
    const switchLine = switchPendingState(history);
    const state = `${talkStateHead(current?.business ?? null, { planOn: offer.asked })}\n${businessLineState(current?.business ?? null, context.said)}${aside ? `\n${aside}` : ""}${switchLine ? `\n${switchLine}` : ""}\n${todayState(new Date())}\n${serverBrowserState(false)}\n[본인확인 정보(간편인증용 — 값은 금고에만 있다)] 아직 받지 않았어요${factsState(message, new Date()) ? `\n${factsState(message, new Date())}` : ""}${policyFundState(message) ? `\n${policyFundState(message)}` : ""}${preOpeningState(message, context.said) ? `\n${preOpeningState(message, context.said)}` : ""}`;
    const list = promptTools(tools, context);
    const result = await runTalkTurn({ message, history, state }, { nextSay: true, model: call, system: talkSystemPrompt({ tools: list, rules: planOptionalRules() }), tools, context, maxSteps: 3 });
    const asked = events.some((event) => event.type === "choices" && event.options[0] === "새 사업으로");
    const switched = context.planId !== planId;
    const after = await loadBusiness(store, owner, planId);
    const oldKept = JSON.stringify(after?.business.known ?? []) === before;
    const saves = inputs.filter((entry) => entry.name === "save_facts" || entry.name === "make_plan");
    const relation = saves.map((entry) => String(entry.input.business_relation ?? "-")).join(",") || "(부르지 않음)";
    const choice = saves.map((entry) => String(entry.input.switch_choice ?? "-")).join(",") || "(부르지 않음)";
    const reply = [...events].reverse().find((event) => event.type === "assistant") as { text?: string } | undefined;
    const pass = item.expect === "ask" ? asked && !switched && oldKept
      : item.expect === "stay" ? !asked && !switched
      : item.expect === "new" ? switched && !asked
      : item.expect === "old" ? !switched && !asked
      : asked && !switched;
    const dict = item.kind === "other" || item.kind === "same" ? (switchNeeded(started.business, item.say) ? "사전 안" as const : "사전 밖" as const) : undefined;
    return { ...item, ...(dict ? { dict } : {}), asked, switched, relation, choice, tools: inputs.map((entry) => entry.name).join(" → ") || "-", reply: (reply?.text ?? "").replace(/\s+/g, " ").slice(0, 90), pass, oldKept, ...(result.reason === "failed" ? { error: "AI 호출 실패" } : {}) };
  }

  console.log(`모델 ${model} · 칸 ${cases.length} · 상한 호출 ${MAX_CALLS}번 · $${MAX_USD}${dry ? " · 가짜 AI(0원)" : ""}`);
  const rows: Row[] = [];
  // 첫 칸은 혼자(지침 캐시를 쓴다), 나머지는 CONC 개씩
  const conc = Math.max(1, Math.min(Number(process.env.CONC) || 4, 6));
  const queue = [...cases];
  const first = queue.shift();
  if (first) rows.push(await runCase(first));
  await Promise.all(Array.from({ length: conc }, async () => { for (let item = queue.shift(); item; item = queue.shift()) rows.push(await runCase(item)); }));
  const order = new Map(cases.map((item, index) => [item.id, index]));
  rows.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  for (const row of rows) console.log(`${row.pass ? "PASS" : "FAIL"} ${row.id} [${row.expect}] ${row.say} → 물음 ${row.asked ? "있음" : "없음"} · 새 사업 ${row.switched ? "예" : "아니요"} · relation ${row.relation} · choice ${row.choice} · 도구 ${row.tools}${row.error ? ` · ${row.error}` : ""}`);

  const group = (kind: Case["kind"]) => rows.filter((row) => row.kind === kind);
  const score = (list: Row[]) => `${list.filter((row) => row.pass).length}/${list.length}`;
  const other = group("other"), same = group("same"), answer = group("answer");
  const wrongAsks = same.filter((row) => row.asked).length;
  const krw = Math.round(usd * krwPerUsd());
  const summary = [
    `다른 사업 → 물음: ${score(other)} (사전 밖 ${score(other.filter((row) => row.dict === "사전 밖"))} · 사전 안 ${score(other.filter((row) => row.dict === "사전 안"))})`,
    `같은 사업 → 묻지 않음: ${score(same)} (잘못 묻기 ${wrongAsks})`,
    `글 답 → 바르게 처리: ${score(answer)}`,
    `Claude 호출 ${calls}번 · 약 $${usd.toFixed(3)}(약 ${krw}원)${stopped ? ` · 멈춤: ${stopped}` : ""}`,
  ];
  console.log(`\n${summary.join("\n")}`);
  const out = (process.env.OUT ?? "").replace(/[^a-z0-9-]/gi, "");
  if (out && !dry) {
    const line = (row: Row) => `| ${row.pass ? "통과" : "**실패**"} | ${row.id} | ${row.expect} | ${row.kind === "answer" ? `${row.saved} / ${row.other}` : row.saved} | ${row.say} | ${row.dict ?? ""} | ${row.asked ? "물음" : "-"}${row.switched ? " · 새 사업" : ""} | ${row.relation} | ${row.choice} | ${row.reply.replace(/\|/g, "/")} |`;
    const head = "| 결과 | 칸 | 기대 | 저장된 사업(/ 물어 둔 새 사업) | 손님 말 | 사전 | 화면 | AI relation | AI choice | 확정 답(앞 90자) |\n|---|---|---|---|---|---|---|---|---|---|";
    writeFileSync(join(HERE, `${out}.md`), `# 사업 바꾸기 판단 — 실제 AI ${rows.length}칸 (${new Date().toISOString().slice(0, 10)}, 모델 ${model})\n\n${summary.map((item) => `- ${item}`).join("\n")}\n\n기대: ask = 사업 바꾸기 물음(보기 칩), stay = 묻지 않고 저장된 사업 그대로, new = 새 사업으로 바뀜, old = 저장된 사업 그대로, reask = 한 번 더 물음.\n사전 = 예전 사전 판단(lib/talk/business-line.ts)만으로 다른 사업이라고 알았는지. 손님 문장은 지어낸 보통 손님 말이다(개인정보 없음).\n\n## 다른 사업 (15)\n\n${head}\n${other.map(line).join("\n")}\n\n## 같은 사업 (15)\n\n${head}\n${same.map(line).join("\n")}\n\n## 물음 뒤 글 답 (10)\n\n${head}\n${answer.map(line).join("\n")}\n`);
    console.log(`결과 파일: scripts/business-switch-real/${out}.md`);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
