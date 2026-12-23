import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/*
 * 손님이 댄 가게 이름이 사업 이름이다 — 2026-12-24 운영 앱 관찰(자율 대화 /api/talk · 보기 칩 [새 사업으로] 길).
 *   "새 사업으로 시작할게요. 가게 이름은 '꽃담'이에요. 분당 정자동에서 꽃집을 …" → 사업 이름 '새가게'
 *   '아이스24' → '아이스크림 할인점' · '하루 수학 공부방' → '아파트공부방' · '말끔 입주청소' → '입주청소' · '바삭한 치킨' → '배달 전문 치킨' …(아홉 건 모두)
 *   이 이름이 홈페이지 머리글 · 사업 목록 · "원래 사업(○○)으로 이어 갈까요?" 물음에 그대로 쓰여 손님이 지은 이름이 어디에도 안 나왔다.
 * 까닭: 사업을 만드는 길(startBusiness → action "start")은 이름을 읽지 않고 세부 업종 사전의 낱말로 이름을 지었다(nameFromKind).
 *   그 사전이 절차 말까지 읽어 '새 사업으로 … 가게'가 새(조류) 가게 줄에 걸렸고, 칩 길에는 그 차례에 AI 도구 호출이 없어 이름을 넣을 곳이 없었다.
 * 규칙(모든 사업 — 사업 낱말 없음 · 표현 틀은 표 한 곳 data/talk/stated-name.json · 읽는 코드 한 곳 lib/plan-builder/stated-name.ts):
 *   1) 사업을 시작하는 말에서 가게 · 업체 · 상호 이름을 분명히 댔으면 그 이름을 읽는다(이름표 + 따옴표 · 이름표 + 맺는 말 · ○○(이)라는 가게).
 *   2) 이름을 대지 않았으면 읽지 않는다.  3) 이름처럼 보이지만 아닌 말(아직 못 정했어요 · 고민 중 · 물음 · 사람 이름 · 방식)은 읽지 않는다.
 *   4) 읽은 이름은 사업을 만드는 모든 길(칩 [새 사업으로] · 첫 사업 문장 · save_facts)에서 사업 이름으로 확정된다(nameConfirmed) — 목록 · 물음에 그 이름.
 *   5) 확정된 이름은 뒤에 사실을 더 넣어도 바뀌지 않는다.
 *   6) 이름을 대지 않았으면 예전처럼 짓는다 — 다만 절차 말('새 사업으로 시작할게요')은 이름도 업종 짐작도 바꾸지 않는다(절차 말을 붙인 말 = 뺀 말).
 *   7) 가게 이름을 댄 구절은 업종 짐작을 바꾸지 않는다(이름을 붙인 말의 짐작 = 뺀 말의 짐작).
 *   8) 읽는 코드에는 우리말 낱말이 없다(표 한 곳) · 자율 대화가 사업을 만드는 곳은 startBusiness 하나.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const PROCEDURE = "새 사업으로 시작할게요.";
/** 운영에서 본 아홉 건 — 이름을 댄 구절(naming)과 사업 이야기(talk)를 따로 적어 6) 7)에서 뺀 말과 견준다 */
const SEEN: Array<{ name: string; naming: string; talk: string }> = [
  { name: "꽃담", naming: "가게 이름은 '꽃담'이에요.", talk: "분당 정자동에서 꽃집을 열려고 해요." },
  { name: "아이스24", naming: "가게 이름은 '아이스24'예요.", talk: "인천 아파트 단지 상가에 무인 아이스크림 할인점을 열려고 해요." },
  { name: "하루 수학 공부방", naming: "이름은 '하루 수학 공부방'이에요.", talk: "대전 둔산동 아파트에서 초등 수학 공부방을 하려고 해요." },
  { name: "말끔 입주청소", naming: "업체 이름은 '말끔 입주청소'예요.", talk: "부산 해운대 · 수영구에서 입주 청소를 하려고 해요." },
  { name: "바삭한 치킨", naming: "가게 이름은 '바삭한 치킨'이에요.", talk: "대구 수성구에서 배달 전문 치킨집을 하려고 해요." },
  { name: "달콤공방", naming: "가게 이름은 '달콤공방'이에요.", talk: "선물용 구움과자 공방을 열려고 해요." },
  { name: "숨 필라테스", naming: "이름은 '숨 필라테스'예요.", talk: "성수동에서 소그룹 필라테스를 하려고 해요." },
  { name: "콩이네 미용실", naming: "가게 이름은 '콩이네 미용실'이에요.", talk: "소형견 전문 애견미용실을 하려고 해요." },
  { name: "불티 떡볶이", naming: "가게 이름은 '불티 떡볶이'예요.", talk: "중학교 앞에서 분식집을 하려고 해요." },
];
const full = (item: { naming: string; talk: string }) => `${PROCEDURE} ${item.naming} ${item.talk}`;

/** 이름을 댄 틀 — 표의 틀마다 여럿(따옴표 종류 · 이름표 종류 · 맺는 말 · 받침) */
const NAMED: Array<[string, string]> = [
  ["가게 이름은 \"꽃담\"이에요. 분당에서 꽃집을 해요.", "꽃담"],
  ["상호는 ‘꽃담’입니다. 꽃집이에요.", "꽃담"],
  ["상호명: 꽃담\n분당에서 꽃집을 하려고 해요", "꽃담"],
  ["업체명은 “말끔 입주청소”예요.", "말끔 입주청소"],
  ["브랜드 이름은 일단 '달콤공방'으로 정했어요. 구움과자를 팔아요.", "달콤공방"],
  ["회사 이름을 「하루」라고 지었어요.", "하루"],
  ["가게 이름은 꽃담이에요. 분당 정자동에서 꽃집을 열려고 해요.", "꽃담"],
  ["가게 이름은 아이스24예요. 무인 아이스크림 할인점이에요.", "아이스24"],
  ["업체 이름은 말끔 입주청소예요. 부산에서 입주 청소를 해요.", "말끔 입주청소"],
  ["이름은 하루 수학 공부방입니다. 초등 수학을 가르쳐요.", "하루 수학 공부방"],
  ["상호는 꽃담이고 분당에서 꽃집을 해요.", "꽃담"],
  ["매장 이름은 콩이네라고 지었어요.", "콩이네"],
  ["가게명은 토이예요. 장난감을 팔아요.", "토이"],
  ["분당에서 '꽃담'이라는 가게를 열려고 해요.", "꽃담"],
  ["'숨 필라테스'라는 이름으로 성수동에서 소그룹 수업을 하려고 해요.", "숨 필라테스"],
  ["숨 필라테스라는 가게를 열려고 해요.", "숨 필라테스"],
  ["꽃담이라는 상호로 꽃집을 열 거예요.", "꽃담"],
  ["분당에서 꽃집을 열려고 해요. 그리고 이름은 '꽃담'이에요.", "꽃담"],
  ["우리 가게 이름은 '불티 떡볶이'인데 중학교 앞에서 분식을 팔아요.", "불티 떡볶이"],
];
/** 이름을 대지 않은 말 */
const UNNAMED = [
  "분당 정자동에서 꽃집을 열려고 해요.",
  "새 사업으로 시작할게요. 대구 수성구에서 배달 전문 치킨집을 하려고 해요.",
  "동네에서 작은 카페를 차리고 싶어요. 손님은 주로 주민이에요.",
  "온라인으로 수제 비누를 팔고 싶어요",
  "새 사업으로",
];
/** 이름처럼 보이지만 아닌 말 — 못 정함 · 고민 · 물음 · 부탁 · 사람 이름 · 방식 · 남의 가게 · 번호 */
const LOOKALIKE = [
  "이름은 아직 못 정했어요. 분당에서 꽃집을 열려고 해요.",
  "가게 이름은 아직 미정이에요.",
  "가게 이름은 '꽃담'으로 할까 고민 중이에요.",
  "가게 이름은 '꽃담' 아니면 '꽃길'이에요.",
  "가게 이름은 '꽃담'이 어떨까요?",
  "가게 이름이 뭐가 좋을까요?",
  "가게 이름은 추천해 주세요. 꽃집이에요.",
  "가게 이름 좀 지어 주세요.",
  "상호는 나중에 정할게요.",
  "제 이름은 김민수예요. 꽃집을 열려고 해요.",
  "강아지 이름은 '콩이'예요. 애견미용실을 하려고 해요.",
  "가게 이름은 영어로 지었어요.",
  "가게 이름은 한글로 할게요.",
  "가게 이름은 없어요.",
  "가게 이름은 비밀이에요.",
  "'스타벅스'라는 가게 같은 카페를 하고 싶어요.",
  "분당에 꽃담이라는 가게가 있는데 그 옆에서 카페를 하려고요.",
  "저는 꽃담이라는 가게에서 일했어요. 이제 제 꽃집을 열려고요.",
  "가게 이름은 010-1234-5678이에요.",
  "가게 이름이 중요하다고 들었어요.",
];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory"; process.env.INTAKE_ESTIMATE = "1"; process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const reader = await import("../lib/plan-builder/stated-name").catch(() => null);
  const statedBusinessName = reader?.statedBusinessName ?? (() => null);

  await rule("1) 이름을 분명히 댄 말 — 운영에서 본 아홉 건과 틀마다 여러 말에서 그 이름을 읽는다", () => {
    assert.ok(reader, "읽는 코드(lib/plan-builder/stated-name.ts)가 있다");
    for (const item of SEEN) assert.equal(statedBusinessName(full(item)), item.name, full(item));
    for (const [said, name] of NAMED) assert.equal(statedBusinessName(said), name, said);
  });

  await rule("2) 이름을 대지 않은 말 — 읽지 않는다", () => {
    for (const said of UNNAMED) assert.equal(statedBusinessName(said), null, said);
    for (const item of SEEN) assert.equal(statedBusinessName(`${PROCEDURE} ${item.talk}`), null, item.talk);
  });

  await rule("3) 이름처럼 보이지만 아닌 말 — 읽지 않는다(못 정함 · 고민 · 물음 · 부탁 · 사람 이름 · 방식 · 남의 가게 · 번호)", () => {
    for (const said of LOOKALIKE) assert.equal(statedBusinessName(said), null, said);
  });

  const { startBusiness, saveFacts, loadBusiness } = await import("../lib/talk/business");
  const { settleSwitch, switchAsk } = await import("../lib/talk/business-switch");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { readCoach } = await import("../lib/plan-builder/coach");
  const { planDisplayName } = await import("../lib/plan-builder/business-name");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const store = {
    async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const start = async (owner: string, sentence: string) => {
    const started = await startBusiness(store as never, owner, sentence);
    assert.ok(started.ok, `사업을 만든다: ${sentence}`);
    return started.business;
  };
  const confirmed = async (owner: string, planId: string) => readCoach((await store.loadPlan(owner, planId))!.answers)?.business.nameConfirmed === true;

  await rule("4a) 보기 칩 [새 사업으로] 길 — 아홉 건 모두 사업 이름 = 손님이 댄 이름 · 확정 · 목록 이름 · 다음 물음의 이름", async () => {
    for (const [index, item] of SEEN.entries()) {
      const owner = `rule-stated-chip-${index}`, old = await start(owner, "중고 명품 가방을 팔아요");
      const ask = switchAsk({ title: old.title });
      const history = [{ role: "user", text: full(item) }, { role: "assistant", text: ask.question }];
      const settled = await settleSwitch({ history, message: ask.options[0]!, planId: old.planId }, (sentence) => startBusiness(store as never, owner, sentence) as never);
      assert.equal(settled?.choice, "new", item.name);
      assert.equal(settled!.title, item.name, `사업 이름: ${settled!.title}`);
      const plan = (await store.loadPlan(owner, settled!.planId))!;
      assert.equal(plan.title, item.name, "저장된 제목");
      assert.equal(planDisplayName(plan), item.name, "목록 이름");
      assert.equal(await confirmed(owner, plan.id), true, "확정 이름(직접 정한 이름과 같은 대접)");
      const next = switchAsk({ title: plan.title });
      assert.ok(next.question.includes(`원래 사업(${Array.from(item.name).length > 12 ? item.name.slice(0, 12).trim() : item.name}`), `다음 물음: ${next.question}`);
      assert.equal((await loadBusiness(store as never, owner, plan.id))!.business.about, full(item), "손님이 한 말은 그대로 남는다");
    }
  });

  await rule("4b) 첫 사업 문장 길(사업 없음 · startBusiness) · save_facts 길 — 같은 이름 · 확정", async () => {
    for (const [index, [said, name]] of [...SEEN.map((item) => [`${item.naming} ${item.talk}`, item.name] as [string, string]), ...NAMED].entries()) {
      const owner = `rule-stated-first-${index}`, business = await start(owner, said);
      assert.equal(business.title, name, said);
      assert.equal(await confirmed(owner, business.planId), true, `확정: ${said}`);
    }
    const tool = TALK_TOOLS.find((item) => item.name === "save_facts")!, said = full(SEEN[0]!), events: Array<{ type: string; title?: string }> = [];
    const context = { ownerHash: "rule-stated-tool", planId: null, said: [said], history: [], store, remoteAvailable: false, now: () => new Date("2026-12-24T03:00:00Z"), emit: (event: never) => { events.push(event); }, turn: { message: said, say: [], question: "", cards: 0 } } as never;
    await tool.run!(context, { business: said }, "c1");
    assert.equal(events.find((event) => event.type === "plan")?.title, SEEN[0]!.name, `save_facts 로 만든 사업의 이름: ${JSON.stringify(events)}`);
  });

  await rule("5) 확정된 이름은 뒤에 사실을 더 넣어도 그대로", async () => {
    const owner = "rule-stated-keep", business = await start(owner, full(SEEN[4]!));
    const saved = await saveFacts(store as never, owner, business.planId, [{ key: "customer", value: "동네 주민", quote: "동네 주민" }]);
    assert.ok(saved.ok);
    assert.equal((await store.loadPlan(owner, business.planId))!.title, SEEN[4]!.name);
    assert.equal(await confirmed(owner, business.planId), true);
  });

  const guessed = (business: { guessed: unknown }) => JSON.stringify(business.guessed);
  await rule("6) 이름을 대지 않았으면 예전처럼 짓는다 — 절차 말은 이름도 업종 짐작도 바꾸지 않는다(붙인 말 = 뺀 말) · 확정 아님", async () => {
    for (const [index, item] of SEEN.entries()) {
      const plain = await start(`rule-stated-plain-${index}`, item.talk), led = await start(`rule-stated-led-${index}`, `${PROCEDURE} ${item.talk}`);
      assert.equal(led.title, plain.title, `절차 말을 붙인 말의 이름: ${led.title} · 뺀 말의 이름: ${plain.title}`);
      assert.equal(guessed(led), guessed(plain), `절차 말이 짐작을 바꿨다: ${item.talk}`);
      assert.equal(await confirmed(`rule-stated-led-${index}`, led.planId), false, "지은 이름은 확정이 아니다");
      assert.ok(led.title.trim() && !PROCEDURE.includes(led.title), `이름이 절차 말에서 나왔다: ${led.title}`);
    }
    for (const [index, said] of LOOKALIKE.filter((line) => !line.includes("?")).entries()) {
      const business = await startBusiness(store as never, `rule-stated-look-${index}`, said);
      if (business.ok) assert.equal(await confirmed(`rule-stated-look-${index}`, business.business.planId), false, `확정하지 않는다: ${said}`);
    }
  });

  await rule("7) 가게 이름을 댄 구절은 업종 짐작을 바꾸지 않는다 — 이름을 붙인 말의 짐작 = 뺀 말의 짐작", async () => {
    for (const [index, item] of SEEN.entries()) {
      const plain = await start(`rule-stated-kind-plain-${index}`, item.talk), named = await start(`rule-stated-kind-named-${index}`, full(item));
      assert.equal(guessed(named), guessed(plain), `'${item.name}': ${guessed(named).slice(0, 160)} ≠ ${guessed(plain).slice(0, 160)}`);
    }
  });

  await rule("8) 읽는 코드에 우리말 낱말 없음(표 한 곳) · 자율 대화가 사업을 만드는 곳은 startBusiness 하나", () => {
    const code = read("lib/plan-builder/stated-name.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/가-힣/g, "");
    assert.equal(code.match(/[가-힣]+/g), null, `코드에 적힌 우리말: ${code.match(/[가-힣]+/g)?.slice(0, 5).join(" · ")}`);
    assert.ok(code.includes("data/talk/stated-name.json"), "표를 읽는다");
    const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
    const starters = [...walk("lib/talk"), ...walk("app/api/talk")].filter((path) => /action:\s*"start"/.test(read(path)));
    assert.deepEqual(starters, ["lib/talk/business.ts"], `사업을 만드는 곳: ${starters.join(", ")}`);
    assert.ok(/statedBusinessName\(/.test(read("lib/plan-builder/intake-service.ts")), "사업을 만드는 저장 길(start)이 이름을 읽는다");
  });

  console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
  process.exitCode = failures.length ? 1 : 0;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
