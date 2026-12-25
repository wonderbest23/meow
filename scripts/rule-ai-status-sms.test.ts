import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { failureAlertWindows } from "../lib/ops/failure-alerts";
import { aiStatusInput, claudeStops, creditExpiry, EXPIRY_NOTICE_DAYS, sendAiStatusSms, type AiStatus } from "../lib/ops/ai-status-sms";
import { completeText, streamText, type LLMConfig } from "../lib/llm/complete";
import { streamToolTurn } from "../lib/llm/tool-turn";
import { researchOfficialMarketEvidence } from "../lib/market/openai-research";
import { operatorRelayConfig, sendRelayV4 } from "../lib/notify/customer-sms";

/*
 * Claude 가 멈추거나 크레딧이 끝나 갈 때 사장님께 문자가 온다 — 2026-12-25 사장님: "유효기간만료되면 … 문자오게해라".
 *   ① 크레딧이 떨어진 실패 · 열쇠 오류가 5분 창에 있으면 그 까닭으로 한 통(다른 AI 의 실패 · 다른 까닭 · 창 밖은 아니다)
 *   ② 만료일 7일 전 · 1일 전 · 당일, 한국 시간 9시대에만
 *   ③ 하루에 까닭마다 · 만료일마다 날마다 하나의 eventId — 5분마다 다시 불러도 중계가 한 통만
 *   ④ 번호 · 비밀값은 저장소에도, 요청 본문에도, 로그에도 없다
 *   ⑤ Claude 를 부르는 모든 길이 실패 까닭을 남긴다(까닭이 비면 ①이 못 알아챈다) — 크레딧 부족은 HTTP 400 으로 오므로 길마다 진짜 모양의 답을 넣어
 *     '답 → 기록 한 줄 → 문자' 까지 끝에서 끝으로 본다(2026-12-25 대조: 손님 채팅만 400 을 '잘못된 요청'으로 적어 문자가 안 갔다)
 */
const at = (iso: string) => Date.parse(iso), read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const row = (code: string | null, created: string, provider = "anthropic") => ({ provider, failure_code: code, created_at: created });

async function main() {
  // ①
  const { urgent } = failureAlertWindows(at("2026-12-25T03:12:00Z")); // 03:05 ~ 03:10
  assert.deepEqual(claudeStops([row("quota_exhausted", "2026-12-25T03:06:00Z"), row("quota_exhausted", "2026-12-25T03:07:00Z")], urgent), [{ kind: "credit", day: "2026-12-25" }]);
  assert.deepEqual(claudeStops([row("authentication", "2026-12-25T03:06:00Z")], urgent).map((item) => item.kind), ["key"]);
  for (const quiet of [row("timeout", "2026-12-25T03:06:00Z"), row(null, "2026-12-25T03:06:00Z"), row("quota_exhausted", "2026-12-25T03:06:00Z", "google"), row("quota_exhausted", "2026-12-25T03:04:59Z"), row("quota_exhausted", "2026-12-25T03:10:00Z")]) assert.deepEqual(claudeStops([quiet], urgent), []);
  assert.equal((claudeStops([row("quota_exhausted", "2026-12-25T15:31:00Z")], failureAlertWindows(at("2026-12-25T15:36:00Z")).urgent)[0] as { day: string }).day, "2026-12-26", "날은 한국 날짜");
  assert.deepEqual(claudeStops([row("quota_exhausted", "2026-12-25T14:58:00Z")], { from: at("2026-12-25T14:05:00Z"), to: at("2026-12-25T15:05:00Z") }), [{ kind: "credit", day: "2026-12-25" }], "자정을 넘겨 다시 봐도 어제 일은 어제 일 — 두 통이 안 된다");

  // ② 1년을 5분마다 돌려도 세 번만(하루에 12번 불리지만 eventId 는 셋)
  const on = "2027-01-19", seen = new Map<string, string>();
  for (let now = at("2026-12-20T00:00:00Z"); now < at("2027-02-10T00:00:00Z"); now += 5 * 60_000) {
    const notice = creditExpiry(on, now); if (!notice) continue;
    const { eventId, params } = await aiStatusInput(notice, "01000000000"); seen.set(eventId, `${new Date(now + 9 * 3600_000).toISOString().slice(0, 13)} ${JSON.stringify(params)}`);
  }
  assert.deepEqual([...seen.values()].map((line) => line.slice(0, 13)), ["2027-01-12T09", "2027-01-18T09", "2027-01-19T09"]); assert.equal(seen.size, EXPIRY_NOTICE_DAYS.length);
  assert.match([...seen.values()][0], /"days":7,"month":1,"day":19/);
  for (const bad of [undefined, "", "곧", "2027-02-30", "2027-1-9", "2027-13-01"]) assert.equal(creditExpiry(bad, at("2027-01-12T00:10:00Z")), null, String(bad));

  // ③ ④
  const env = { OWNER_SMS_ENABLED: "1", OWNER_SMS_PAYMENT_ENABLED: "1", OWNER_SMS_TRANSPORT: "relay", OWNER_SMS_RELAY_URL: "https://relay.test/_oneulstart/support-owner-sms", OWNER_SMS_RELAY_SECRET: "s".repeat(43), OWNER_SMS_MODE: "live", OWNER_SMS_TO: "01000000000" };
  const operator = operatorRelayConfig(env)!, bodies: string[] = [];
  const fetcher = (async (_url: unknown, init: RequestInit) => { const body = JSON.parse(String(init.body)); bodies.push(String(init.body)); return Response.json({ eventId: body.eventId, mode: "live", status: "accepted", code: "PROVIDER_ACCEPTED", eventType: body.eventType }); }) as unknown as typeof fetch;
  const stop: AiStatus = { kind: "credit", day: "2026-12-25" }, deps = { operator, send: (config: Parameters<typeof sendRelayV4>[0], input: Parameters<typeof sendRelayV4>[1]) => sendRelayV4(config, input, fetcher) };
  assert.deepEqual(await sendAiStatusSms([stop, stop, { kind: "key", day: "2026-12-25" }, { kind: "credit", day: "2026-12-26" }], deps), ["credit:accepted", "credit:accepted", "key:accepted", "credit:accepted"]);
  const ids = bodies.map((body) => JSON.parse(body).eventId); assert.equal(ids[0], ids[1], "같은 날 같은 까닭은 같은 일"); assert.equal(new Set(ids).size, 3);
  assert.equal(bodies[0], bodies[1], "본문도 같아야 중계가 앞선 결과를 돌려준다(다르면 충돌로 거절)");
  assert.deepEqual(Object.keys(JSON.parse(bodies[0])).sort(), ["eventId", "eventType", "mode", "params", "recipientCheck", "service", "version"]); for (const body of bodies) assert.ok(!body.includes("01000000000"), "번호는 본문에 없다");
  assert.deepEqual(await sendAiStatusSms([stop], { ...deps, operator: null }), ["credit:off"]); assert.deepEqual(await sendAiStatusSms([stop], { ...deps, send: async () => { throw new Error("끊김"); } }), ["credit:error"], "던지지 않는다");
  assert.deepEqual(await sendAiStatusSms([stop], { ...deps, send: async () => ({ status: "rejected", code: "RELAY_HTTP_400" }) }), ["credit:rejected:RELAY_HTTP_400"], "안 나간 까닭이 로그에 남는다");
  for (const path of ["lib/ops/ai-status-sms.ts", "lib/ops/failure-alerts.ts", "ops/owner-sms/relay.py", "wrangler.jsonc"]) assert.ok(!/(?<!\d)010[-\s]?\d{4}[-\s]?\d{4}(?!\d)/.test(read(path)), `${path}: 전화번호를 저장소에 적지 않는다(공개 저장소)`);
  // 만료일은 운영 설정에 있고, 날짜 모양이 맞다
  const day = read("wrangler.jsonc").match(/"AI_CREDIT_EXPIRES_ON": "([^"]*)"/)?.[1]; assert.ok(day && creditExpiry(day, at(`${day}T00:30:00Z`)), "만료 당일 아침에 문자가 간다");
  // 예약 실행이 실제로 부른다 — DB 가 없어도 만료 안내는 먼저
  const alerts = read("lib/ops/failure-alerts.ts"), run = alerts.slice(alerts.indexOf("export async function runFailureAlertsNow"));
  assert.ok(run.indexOf("creditExpiry(process.env.AI_CREDIT_EXPIRES_ON") > 0 && run.indexOf("creditExpiry(") < run.indexOf("getServerSupabase()"), "만료 안내는 DB 를 읽기 전에"); assert.match(run, /sendAiStatusSms\(claudeStops\([^\n]*from: end - HOUR, to: end/, "지난 1시간을 다시 본다 — 예약 실행이 한 번 빠져도 놓치지 않는다");
  assert.ok(run.indexOf("sendAiStatusSms(claudeStops(") < run.indexOf("if (!messages.length)"), "메일을 건너뛰는 때에도 문자는 간다(하루 한 통은 중계가 지킨다)");

  // 앱이 보내는 일의 종류는 모두 중계가 안다 — 한쪽에만 더하면 400 으로 버려진다
  const relay = read("ops/owner-sms/relay.py"), known = [...relay.matchAll(/^(?:OPERATOR_EVENTS|CUSTOMER_EVENTS_V4) = \(([^)]*)\)/gm)].flatMap((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]));
  const sent = [...read("lib/notify/customer-sms.ts").match(/export type RelayV4Event = ([^;]+);/)![1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(sent.includes("ai-status")); assert.deepEqual([...sent].sort(), [...known].sort(), "앱과 중계의 일 종류가 같다");

  // ⑤ Claude 를 부르는 파일은 모두 같은 가르기(httpFailure)를 쓰고, 실패를 남기는 줄마다 까닭이 있다
  const callers = execFileSync("git", ["grep", "-l", "api.anthropic.com/v1/messages", "--", "lib", "app"], { cwd: new URL("..", import.meta.url), encoding: "utf8" }).trim().split("\n").filter((path) => /fetch\(/.test(read(path)));
  assert.ok(callers.includes("lib/llm/complete.ts") && callers.includes("lib/llm/tool-turn.ts"), callers.join(" · "));
  for (const path of callers) {
    assert.match(read(path), /await httpFailure\(/, `${path}: 실패 답의 본문을 읽어 까닭을 가른다`);
    const calls = read(path).split("\n").filter((line) => /recordLlmUsage\(/.test(line) && !/^\s*(\*|\/\/|import)/.test(line));
    assert.ok(calls.length, path); for (const line of calls) assert.match(line, /failureCode/, `${path}: 실패 까닭 없이 남긴다 — ${line.trim().slice(0, 100)}`);
  }
  // 끝에서 끝으로 — 가짜 답을 넣고 llm_usage 에 적히는 줄을 받아 문자까지
  const config: LLMConfig = { provider: "anthropic", apiKey: "k", model: "claude-opus-5-6" } as LLMConfig;
  const ask = { system: "s", user: "u", maxOutputTokens: 10, kind: "rule", allowFallback: false };
  const paths: Array<[string, () => Promise<unknown>]> = [
    ["한 번에 받기(계획서)", () => completeText(config, ask)],
    ["흘려 받기(계획서 글)", () => streamText(config, ask, () => undefined)],
    ["손님 채팅", () => streamToolTurn(config, { system: "s", tools: [], messages: [{ role: "user", content: "안녕" }], maxOutputTokens: 10, kind: "rule" })],
    ["시장 조사", () => researchOfficialMarketEvidence({ businessName: "카페", industry: "카페", region: "서울" } as unknown as Parameters<typeof researchOfficialMarketEvidence>[0], config).catch(() => null)],
  ];
  assert.ok(paths.length > callers.length, "Claude 를 부르는 파일마다 길이 하나 이상 있다");
  const replies: Array<[string, number, { type: string; message: string }, string[]]> = [
    ["크레딧 부족", 400, { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits." }, ["credit"]],
    ["한 달 한도", 400, { type: "invalid_request_error", message: "You have reached your specified API usage limits. You will regain access on 2027-02-01 at 00:00 UTC." }, ["credit"]],
    ["결제 오류", 402, { type: "billing_error", message: "Your account has a billing issue." }, ["credit"]],
    ["열쇠 오류", 401, { type: "authentication_error", message: "invalid x-api-key" }, ["key"]],
    ["우리 요청이 틀림", 400, { type: "invalid_request_error", message: "messages: at least one message is required" }, []],
    ["붐빔", 429, { type: "rate_limit_error", message: "This request would exceed your organization's rate limit of 30,000 input tokens per minute." }, []],
    ["과부하", 529, { type: "overloaded_error", message: "Overloaded" }, []],
  ];
  const keep = { fetch: globalThis.fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, mode: process.env.PERSISTENCE_MODE, error: console.error, log: console.log };
  process.env.SUPABASE_URL = "https://db.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; process.env.PERSISTENCE_MODE = "supabase"; console.error = () => undefined; console.log = () => undefined;
  const seenRows: string[] = [];
  try {
    for (const [name, call] of paths) for (const [why, status, error, want] of replies) {
      const written: Array<{ provider: string; ok: boolean; failure_code: string | null }> = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.startsWith("https://api.anthropic.com/")) return Response.json({ type: "error", error }, { status });
        if (url.includes("/rest/v1/llm_usage")) { const body = JSON.parse(String(init?.body)); written.push(...(Array.isArray(body) ? body : [body])); return new Response(null, { status: 201 }); }
        throw new Error(`밖으로 나가면 안 된다: ${url}`);
      }) as typeof fetch;
      await call();
      const failed = written.filter((item) => !item.ok); if (!failed.length) throw new Error(`${name} · ${why}: 실패가 기록에 안 남는다`);
      const kinds = claudeStops(failed.map((item) => ({ provider: item.provider, failure_code: item.failure_code, created_at: "2026-12-25T03:06:00Z" })), urgent).map((item) => item.kind);
      seenRows.push(`${name} · ${why} → ${kinds.join() || "조용"}`); assert.deepEqual(kinds, want, `${name} · ${why}: ${JSON.stringify(failed.map((item) => item.failure_code))}`);
    }
  } finally {
    globalThis.fetch = keep.fetch; console.error = keep.error; console.log = keep.log;
    for (const [name, value] of [["SUPABASE_URL", keep.url], ["SUPABASE_SERVICE_ROLE_KEY", keep.key], ["PERSISTENCE_MODE", keep.mode]] as const) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  assert.equal(seenRows.length, paths.length * replies.length);
  // 우리 비용 장부를 못 적은 것은 크레딧 부족이 아니다
  assert.match(read("lib/llm/complete.ts"), /failureCode: unsettled \? "budget_unsettled"/); assert.deepEqual(claudeStops([row("budget_unsettled", "2026-12-25T03:06:00Z")], urgent), []);
  console.log("rule-ai-status-sms: 통과");
}
void main();
