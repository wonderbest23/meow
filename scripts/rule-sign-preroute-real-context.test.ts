import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 서명 부탁 앞길(도구의 before)은 /api/talk 이 실제로 만드는 맥락 · 도구 표에서 돈다 — 스위치 값이 무엇이든 AI 0번 · 표의 글 그대로.
 * 2026-12-10 손님 대화 점검 7차 23: "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요"에 앞길이 돌지 않고 AI 가 말풍선 다섯 개로 답했다.
 *   까닭: 운영에는 서명 표 열쇠(INTEGRATIONS_TICKET_SECRET · AUTH_PROJECT_SECRET)가 없어 talkIntegrations 가 undefined →
 *   request_signature 의 available 이 false → 엔진이 readyTools(available 로 거른 표)에서만 before 를 찾아 앞길을 건너뛰었다.
 *   그런데 지침의 도구 목록(talkToolBrief)은 상태(status)만 보고 request_signature 를 '부를 수 있는 도구'로 실어 AI 는 서명을 해 줄 듯 답했다.
 *   손으로 만든 맥락(integrations 를 직접 넣음)의 시험은 이 틈을 보지 못했다.
 * 칸(실제 AI 0): 맥락의 integrations 는 route 와 같은 talkIntegrations(identity), 도구 표는 route 와 같은 talkToolsWith(talkBuiltinTools · applyTalkTools) → planOptionalTools
 *   1) 스위치 조합(모두 꺼짐 · 서명 링크만 켜고 열쇠 없음(운영 7차 상태) · 서명 링크 + 열쇠) × 결과물 있음/없음/근로계약서가 이미 있음 × 근로계약서 서명 부탁 — AI 0번, 글은 정확히 표의 글
 *   2) 서명을 못 하는 상태의 지침 — request_signature 는 '준비 중' 목록에 있고 '부를 수 있는' 목록에는 없다
 *   3) route 가 이 길을 그대로 쓴다(talkIntegrations → context.integrations · 지침 도구 목록은 promptTools)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const step = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
const SAID = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";
const OWNER = "rule-sign-real-owner";
const SWITCHES = ["SIGN_LINK_ENABLED", "INTEGRATIONS_TICKET_SECRET", "AUTH_PROJECT_SECRET", "INTEGRATIONS_CONNECT_ENABLED", "INTEGRATIONS_SEND_ENABLED", "SYNTHETIC_AUTH", "PERSISTENCE_MODE", "APP_ENV", "TALK_BUILTIN_TOOLS_ENABLED", "APPLY_REQUEST_ENABLED"];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { talkIntegrations } = await import("../lib/integrations/server");
  const { talkBuiltinTools, talkToolsWith } = await import("../lib/talk/builtin/server");
  const { applyTalkTools } = await import("../lib/apply/server");
  const { planOptionalTools } = await import("../lib/talk/plan-optional");
  const { talkToolBrief } = await import("../lib/talk/prompt");
  const tools = await import("../lib/talk/tools");
  const asks = await import("../lib/integrations/document-asks") as Record<string, unknown> & typeof import("../lib/integrations/document-asks");
  const kind = asks.DOCUMENT_ASK_KINDS[0]!;

  async function turn(env: Record<string, string>, artifacts: boolean, doc?: string) {
    const saved = Object.fromEntries(SWITCHES.map((name) => [name, process.env[name]]));
    for (const name of SWITCHES) delete process.env[name];
    Object.assign(process.env, env);
    try {
      const integrations = await talkIntegrations({ ownerHash: OWNER }).catch(() => undefined);
      const builtin = talkBuiltinTools({ operator: false }).concat(applyTalkTools() ?? []);
      const list = planOptionalTools(talkToolsWith(builtin), { asked: false, hadBusiness: false } as never);
      const events: TalkEvent[] = [];
      let calls = 0;
      const store = { list: async () => (doc ? [{ id: "a1", kind: "document", title: doc, version: 1, updatedAt: "2026-12-10T00:00:00Z" }] : []) };
      const context = { ownerHash: OWNER, planId: null, said: [SAID], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), ...(integrations ? { integrations } : {}), ...(artifacts ? { artifacts: { store } } : {}) } as unknown as TalkToolContext;
      const model: TalkModel = async (request) => { calls += 1; request.onText("알바생과 쓰는 근로계약서를 전자서명으로 받을 수 있게 도와드릴게요."); return step(); };
      await runTalkTurn({ message: SAID, history: [], state: "[상태]" }, { model, system: "s", tools: list, context, maxSteps: 3 });
      const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
      return { final, calls, integrations, list, context };
    } finally {
      for (const name of SWITCHES) { if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name]; }
    }
  }

  await rule("1) 스위치 조합마다 — AI 0번 · 표의 글 그대로", async () => {
    assert.equal(typeof asks.documentUnavailableText, "function", "서명을 못 하는 상태의 표 글 documentUnavailableText — lib/integrations/document-asks.ts");
    const unavailable = asks.documentUnavailableText as (kind: unknown, mode: "make" | "has" | "plain") => string;
    const preview = { SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "local" };
    const cells: Array<{ name: string; env: Record<string, string>; artifacts: boolean; want: string; doc?: string }> = [
      { name: "모두 꺼짐 · 결과물 없음", env: {}, artifacts: false, want: unavailable(kind, "plain") },
      { name: "모두 꺼짐 · 결과물 있음", env: {}, artifacts: true, want: unavailable(kind, "make") },
      { name: "서명 링크만 켜고 열쇠 없음(운영 7차 상태) · 결과물 있음", env: { SIGN_LINK_ENABLED: "1", ...preview }, artifacts: true, want: unavailable(kind, "make") },
      { name: "서명 링크만 켜고 열쇠 없음 · 모음함 맨 위가 근로계약서", env: { SIGN_LINK_ENABLED: "1", ...preview }, artifacts: true, want: unavailable(kind, "has"), doc: "근로계약서 (홍길동)" },
      { name: "서명 링크 + 열쇠", env: { SIGN_LINK_ENABLED: "1", AUTH_PROJECT_SECRET: "rule-only-secret", ...preview }, artifacts: true, want: asks.documentAskText(kind, "link") },
    ];
    for (const cell of cells) {
      const out = await turn(cell.env, cell.artifacts, cell.doc);
      assert.equal(out.calls, 0, `${cell.name}: AI 를 ${out.calls}번 불렀다 — 글: ${out.final.slice(0, 60)}`);
      assert.equal(out.final, cell.want, `${cell.name}: ${out.final.slice(0, 80)}`);
    }
  });

  await rule("2) 서명을 못 하는 상태의 지침 — request_signature 는 '준비 중' 목록에만", async () => {
    assert.equal(typeof (tools as Record<string, unknown>).promptTools, "function", "지침에 실을 도구 목록 promptTools(도구 표, 맥락) — lib/talk/tools.ts");
    const out = await turn({ SIGN_LINK_ENABLED: "1" }, true);
    const brief = talkToolBrief((tools as unknown as { promptTools: (list: unknown, context: unknown) => never }).promptTools(out.list, out.context));
    const [ready, soon] = brief.split("[준비 중인 도구");
    assert.ok(!/- request_signature \|/.test(ready!), "부를 수 없는 request_signature 가 '부를 수 있는' 목록에 있다");
    assert.ok(/- request_signature \|/.test(soon!), "request_signature 가 '준비 중' 목록에 없다");
    const on = await turn({ SIGN_LINK_ENABLED: "1", AUTH_PROJECT_SECRET: "rule-only-secret", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "local" }, true);
    const onBrief = talkToolBrief((tools as unknown as { promptTools: (list: unknown, context: unknown) => never }).promptTools(on.list, on.context));
    assert.ok(/- request_signature \|/.test(onBrief.split("[준비 중인 도구")[0]!), "열쇠가 있으면 부를 수 있는 목록에");
  });

  await rule("3) route 가 같은 길을 쓴다", () => {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /const integrations = await talkIntegrations\(identity\)/);
    assert.match(route, /\.\.\.\(integrations \? \{ integrations \} : \{\}\)/);
    assert.match(route, /promptTools\(talkTools, context\)/, "지침의 도구 목록은 promptTools(talkTools, context)");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-preroute-real-context: all rules passed");
}
void main();
