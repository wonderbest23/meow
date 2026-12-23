import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkBusiness } from "../lib/talk/business";

/*
 * 서비스의 짐작 값은 손님이 한 일이 아니다 — 2026-12-22 실제 AI 확인(시작 말투 점검 · 바꾼 지침과 지금 운영 지침 둘 다 같은 흠).
 *   저장된 가죽 공방 손님 "이번 달까지만 하고 그만두려고요" → 답이 "스마트스토어: 진행 중인 주문과 정산 …"을 손님이 하는 일로 말했다(도구 0 · 걸음 1).
 *   스마트스토어는 손님이 말한 적이 없다 — 상태 글의 '[서비스가 먼저 정해 둔 것(짐작)]' 줄(고객을 만나는 곳)이었다.
 * 까닭: 짐작 줄이 손님이 말한 줄과 같은 모양('- 이름: 값')으로 나란히 있고, '짐작은 손님 말이 아니다'는 지침 글 먼 곳(lib/talk/prompt.ts)에만 있었다.
 * 규칙(모든 사업 — 상태 글 한 곳 lib/talk/business.ts businessState):
 *   1) 짐작 줄이 하나라도 있으면 그 머리 바로 아래 · 첫 짐작 줄 바로 위에 한 줄(GUESSED_NOTE) — 아래 값은 서비스의 짐작이고 손님이 말한 것이 아니다 ·
 *      손님이 가진 것 · 하는 것 · 쓰는 것으로 말하지 않는다 · 답에 필요하면 조건으로("…하신다면") 또는 짐작이라고 밝혀서.
 *   2) 짐작 줄이 없으면 그 한 줄도 없다 — 머리와 '(none)'은 예전 그대로(가리킬 값이 없는 줄을 붙이지 않는다).
 *   3) 그 한 줄은 짐작 칸에만 한 번 — 손님이 말한 칸(예전에 저장해 둔 것) 아래에는 없다. 사업이 없는 상태 글에도 없다.
 *   사업마다 다른 문장 없음(스마트스토어 같은 낱말을 적지 않는다) — 어느 사업의 어느 짐작 칸에도 같은 한 줄.
 *   7) 짐작 값이 AI 에게 가는 길은 어느 것이든 같은 표시 — 도구 결과(lib/talk/tools.ts guessed_by_service)도 줄마다 표시가 붙는다(2026-12-23 독립 대조: 표시 없는 둘째 길).
 *      짐작 줄의 글을 만드는 곳은 한 곳(lib/talk/business.ts guessedRowText) — 다른 파일이 짐작 줄을 제 모양으로 만들지 않는다.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const HEAD = "[서비스가 먼저 정해 둔 것(짐작)]", KNOWN_HEAD = "[예전에 저장해 둔 것 — 손님이 앞서 말했던 사업 정보]", KEYS_HEAD = "[save_facts 칸 이름]";
const base: TalkBusiness = {
  planId: "plan_1", title: "가죽 공방", revision: 1, about: "가죽 공방을 하고 있어요",
  known: [{ key: "business", label: "사업 소개", value: "가죽 공방을 하고 있어요" }],
  guessed: [{ key: "channel", label: "고객을 만나는 곳", value: "스마트스토어" }, { key: "price", label: "판매 가격", value: "45000원" }],
  keys: [{ key: "channel", label: "고객을 만나는 곳" }, { key: "price", label: "판매 가격" }],
  hasDirection: false, hasPlan: false, ready: false,
} as unknown as TalkBusiness;

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory"; process.env.INTAKE_ESTIMATE = "1"; process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const mod = await import("../lib/talk/business") as typeof import("../lib/talk/business") & { GUESSED_NOTE?: string };
  const { businessState, talkStateHead, startBusiness } = mod;
  const NOTE = mod.GUESSED_NOTE ?? "";
  const MARK = (mod as { GUESSED_ROW_MARK?: string }).GUESSED_ROW_MARK ?? "";
  const marked = (row: { label: string; value: string }) => `- ${row.label} (${MARK}): ${row.value}`;
  const linesOf = (business: TalkBusiness | null) => businessState(business).split("\n");
  const count = (text: string, part: string) => (part ? text.split(part).length - 1 : 0);

  await rule("1) 짐작 줄이 하나라도 있으면 — 그 한 줄이 머리 바로 아래 · 첫 짐작 줄 바로 위에 있다(짐작 줄이 하나든 여럿이든)", () => {
    assert.ok(NOTE.trim(), "한 줄(GUESSED_NOTE)이 있다"); assert.ok(!NOTE.includes("\n"), "한 줄이다");
    for (const guessed of [base.guessed, base.guessed.slice(0, 1)]) {
      const lines = linesOf({ ...base, guessed });
      const at = lines.indexOf(HEAD);
      assert.ok(at > 0, "짐작 머리가 있다");
      assert.equal(lines[at + 1], NOTE, `머리 바로 아래: ${lines[at + 1]}`);
      assert.equal(lines[at + 2], marked(guessed[0]), "그 아래 첫 짐작 줄");
      assert.deepEqual(lines.slice(at + 2, at + 2 + guessed.length), guessed.map(marked), "짐작 줄은 줄마다 표시 · 빠진 줄 없음");
      assert.equal(lines[at + 2 + guessed.length], KEYS_HEAD, "짐작 줄 다음은 예전 그대로 칸 이름표");
    }
  });

  await rule("2) 짐작 줄이 없으면 — 그 한 줄도 없다 · 머리와 '(none)'은 예전 그대로", () => {
    const text = businessState({ ...base, guessed: [] }), lines = text.split("\n");
    assert.equal(count(text, NOTE), 0, "가리킬 값이 없으면 붙이지 않는다");
    const at = lines.indexOf(HEAD);
    assert.equal(lines[at + 1], "(none)"); assert.equal(lines[at + 2], KEYS_HEAD);
  });

  await rule("3) 그 한 줄은 짐작 칸에만 한 번 — 손님이 말한 칸 아래 · 사업이 없는 상태 글 · 머리만 있는 상태 글에는 없다", () => {
    const text = businessState(base), lines = text.split("\n");
    assert.equal(count(text, NOTE), 1, "한 번만");
    assert.equal(lines[lines.indexOf(KNOWN_HEAD) + 1], `- ${base.known[0].label}: ${base.known[0].value}`, "손님이 말한 칸은 예전 그대로");
    assert.equal(count(businessState(null), NOTE), 0); assert.equal(count(talkStateHead(null, { planOn: false }), NOTE), 0); assert.equal(count(talkStateHead(null, { planOn: true }), NOTE), 0);
    assert.equal(count(talkStateHead(base, { planOn: false }), NOTE), 1, "사업이 있으면 붙는 상태 글에 그대로");
  });

  await rule("3-1) 짐작 줄은 줄마다 표시 — 값 바로 앞에 '짐작 · 손님이 말한 적 없음' · 손님이 말한 줄에는 없다 · 사업 낱말 없음(2026-12-23 실제 AI 재확인: 머리 아래 한 줄만으로는 '스마트스토어' · '꼼꼼히'가 손님 것으로 나왔다)", () => {
    assert.ok(MARK.includes("짐작"), "짐작이라고 적는다"); assert.ok(MARK.includes("손님이 말한 적 없음"), "손님 말이 아니라고 적는다");
    for (const word of ["스마트스토어", "공방", "반찬", "카페", "쇼핑몰"]) assert.ok(!MARK.includes(word), `사업 낱말 없음: ${word}`);
    const text = businessState(base), lines = text.split("\n");
    assert.equal(lines.filter((line) => line.startsWith("- ") && line.includes(`(${MARK})`)).length, base.guessed.length, "표시가 붙은 줄은 짐작 줄 수만큼");
    for (const row of base.guessed) assert.ok(lines.includes(marked(row)), row.label);
    for (const row of base.known) assert.ok(lines.includes(`- ${row.label}: ${row.value}`), "손님이 말한 줄은 표시 없이 예전 그대로");
    assert.equal(count(businessState({ ...base, guessed: [] }), MARK), 0, "짐작 줄이 없으면 표시도 없다");
    assert.ok(NOTE.includes(`(${MARK})`), "머리 아래 한 줄이 같은 표시를 그대로 가리킨다");
    assert.match(NOTE, /marked/i, "머리 아래 한 줄이 그 표시를 가리킨다");
  });

  await rule("4) 한 줄의 뜻 — 서비스의 짐작이고 손님이 말한 것이 아니다 · 손님이 가진 것 · 하는 것 · 쓰는 것으로 말하지 않는다 · 조건으로 또는 짐작이라고 밝혀서 · 사업 낱말 없음", () => {
    assert.match(NOTE, /guess/i, "짐작이라고 적는다");
    assert.match(NOTE, /founder (never|did not|didn't) sa(y|id)/i, "손님이 말한 것이 아니다");
    assert.match(NOTE, /\bhas\b/i); assert.match(NOTE, /\bdoes\b/i); assert.match(NOTE, /\buses\b/i);
    assert.match(NOTE, /never|do not|don't/i, "하지 말 것");
    assert.match(NOTE, /condition/i, "조건으로"); assert.ok(NOTE.includes("하신다면"), "조건 말의 보기");
    assert.ok(NOTE.includes("짐작"), "짐작이라고 밝히는 말의 보기");
    for (const word of ["스마트스토어", "공방", "반찬", "카페", "쇼핑몰"]) assert.ok(!NOTE.includes(word), `사업 낱말 없음: ${word}`);
    // 상태 글의 다른 지시 줄처럼 AI 에게 하는 말은 영어 문장 · 손님에게 쓸 말의 보기만 한국어
    assert.match(NOTE, /^[A-Z]/, "지시 줄은 영어 문장으로 시작");
  });

  await rule("5) 실제 사업으로 — 저장한 사업의 상태 글에서도 짐작 머리 바로 아래 한 줄 · 그 아래는 모두 짐작 줄", async () => {
    const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
    const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
    const store = {
      async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
      async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
    } as never;
    const original = console.log;
    console.log = (...args: unknown[]) => { if (typeof args[0] === "string" && args[0].startsWith("[")) return; original(...args); };
    let seen = 0;
    try {
      for (const [index, said] of ["집 근처에서 반찬가게를 준비하고 있어요", "가죽 공방을 하고 있어요", "동네에서 필라테스 스튜디오를 열려고 해요"].entries()) {
        const started = await startBusiness(store, `rule-guessed-${index}`, said);
        assert.ok(started.ok, `사업 저장: ${said}`);
        if (!started.ok) continue;
        const lines = businessState(started.business).split("\n"), at = lines.indexOf(HEAD);
        if (!started.business.guessed.length) { assert.equal(lines[at + 1], "(none)"); continue; }
        seen++;
        assert.equal(lines[at + 1], NOTE, `${said}: 머리 바로 아래`);
        assert.deepEqual(lines.slice(at + 2, at + 2 + started.business.guessed.length), started.business.guessed.map(marked), `${said}: 그 아래는 짐작 줄(줄마다 표시)`);
        assert.equal(count(lines.join("\n"), NOTE), 1);
      }
    } finally { console.log = original; }
    assert.ok(seen >= 1, "짐작 줄이 있는 실제 사업을 하나 이상 봤다");
  });

  await rule("7) 짐작 값이 AI 에게 가는 길은 어느 것이든 같은 표시 — 도구 결과의 짐작 줄도 줄마다 표시 · 손님이 말한 줄에는 없음 · 짐작 줄 글을 만드는 곳은 한 곳", async () => {
    const rowText = (mod as { guessedRowText?: (row: { label: string; value: string }) => string }).guessedRowText;
    assert.equal(typeof rowText, "function", "lib/talk/business.ts guessedRowText 가 있다");
    for (const row of base.guessed) assert.equal(rowText!(row), `${row.label} (${MARK}): ${row.value}`);
    assert.deepEqual(linesOf(base).filter((line) => line.includes(`(${MARK})`) && line.startsWith("- ")), base.guessed.map((row) => `- ${rowText!(row)}`), "상태 글도 같은 한 곳의 글");
    // 코드 — lib/talk 의 어느 파일도 짐작 줄을 제 모양으로 만들지 않는다(.guessed.map 은 guessedRowText 로만)
    const { readdirSync } = await import("node:fs");
    for (const name of readdirSync(new URL("../lib/talk/", import.meta.url)).filter((file) => file.endsWith(".ts"))) {
      for (const found of read(`lib/talk/${name}`).matchAll(/\.guessed\.map\(([^)]*)\)?/g)) assert.equal(found[1], "guessedRowText", `lib/talk/${name}: 짐작 줄을 제 모양으로 만든다 — ${found[0]}`);
    }
    assert.match(read("lib/talk/tools.ts"), /guessed_by_service: business\.guessed\.map\(guessedRowText\)/, "도구 결과의 짐작 줄");
    // 실제 도구 결과 — 자세히 말한 손님의 저장 도구 결과에 든 짐작 줄
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
    const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
    const store = {
      async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
      async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
    } as never;
    const message = "망원동에 꽃집을 열고 싶어요. 예산은 3천만 원이고 직장인 손님을 생각해요";
    const context = { ownerHash: "rule-guessed-tool", planId: null, said: [message], history: [], store, remoteAvailable: false, now: () => new Date("2026-12-23T03:00:00Z"), emit: () => {}, turn: { message, say: [], question: "", cards: 0 } } as never;
    const original = console.log;
    console.log = (...args: unknown[]) => { if (typeof args[0] === "string" && args[0].startsWith("[")) return; original(...args); };
    let out: { guessed_by_service?: string[]; said?: string[]; business?: { guessed_by_service?: string[]; said?: string[] } };
    try { out = await TALK_TOOLS.find((tool) => tool.name === "save_facts")!.run!(context, { business: message }, "t1") as typeof out; } finally { console.log = original; }
    const state = out.business ?? out, guessed = state.guessed_by_service ?? [];
    assert.ok(guessed.length >= 1, `도구 결과에 짐작 줄이 있다: ${JSON.stringify(out).slice(0, 300)}`);
    for (const row of guessed) assert.ok(row.includes(` (${MARK}): `), `표시 없는 짐작 줄: ${row}`);
    for (const row of state.said ?? []) assert.ok(!row.includes(MARK), `손님이 말한 줄에 표시: ${row}`);
  });

  await rule("6) 한 곳 — 상태 글은 businessState 하나 · 신뢰성 시험에 등록", () => {
    const source = read("lib/talk/business.ts");
    assert.equal(source.split("정해 둔 것(짐작)]").length - 1, 1, "짐작 머리를 쓰는 곳은 한 곳");
    assert.ok(read("scripts/reliability-tests.mts").includes(`"rule-guessed-rows-not-said"`), "신뢰성 시험에 등록");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall ok");
}

main().catch((error) => { console.error(error); process.exit(1); });
