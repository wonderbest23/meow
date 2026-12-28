/*
 * 규칙: 저장된 우리 가게 값은 손님이 이미 말한 값이다 — 우리 가게 일이면 그 값으로 채우고, "말씀하신 적이 없다"고 하거나 비워 두지 않는다.
 * 2026-12-28 운영: 저장된 소개 글에 가게 이름과 지역이 있는데 구인 글의 근무지를 "말씀하신 적이 없어서 비워 뒀어요"라고 했다(하루에 두 번).
 *   공통 기준의 ② 우리 가게 칸에는 '무엇이 결과를 정하는지'만 있고 값이 없었고, 저장된 값이 있는 칸에는 '기록 이야기를 하지 말라'만 있고 '그 값을 쓰라'가 없었다.
 *   1) 표의 모든 일에서 ② 에 저장된 값이 그대로 실린다 — 일마다 고치지 않는다. 짐작한 값은 싣지 않는다
 *   2) 다른 가게의 일 · 저장된 사업이 없는 차례에는 싣지 않는다. 새로 여는 다른 가게면 쓰지 말라고 함께 적는다
 *   3) 표에 없는 부탁도 같다 — 상태 덩어리의 사업 칸에 같은 뜻이 있다(기록 이야기를 하지 말라는 예전 줄은 그대로)
 *   4) 쓰는 곳 — 대화 길이 저장된 값을 ② 로 넘기고, 읽은 결과(일 · 누구 가게)를 기록에 남긴다. 기록에 손님 글은 없다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMMON_BASE_HEAD, COMMON_JOBS, commonBaseState, draftTurn } from "../lib/talk/common-base";
import { businessState, GUESSED_ROW_MARK, savedRows, type TalkBusiness } from "../lib/talk/business";

const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const INTRO = "가게 이름은 '모퉁이 식탁'이에요. 청주 상당구에서 반찬을 팔아요. 진미채 5,000원이에요";
const business = {
  planId: "p", title: "동네 반찬가게", revision: 1, about: INTRO, keys: [], hasDirection: false, hasPlan: false, ready: false,
  known: [{ label: "사업 소개", value: INTRO }, { label: "주요 고객", value: "근처 아파트 가족" }],
  guessed: [{ label: "고객을 만나는 곳", value: "스마트스토어", guess: true }],
} as unknown as TalkBusiness;
const TODAY = "2026-12-28", jobs = COMMON_JOBS.filter((job) => !job.flow), tasks = jobs.flatMap((job) => Object.keys(job.tasks));
const shop = savedRows(business);
/** ② 칸만 — 머리부터 다음 칸 앞까지 */
const own = (state: string) => state.slice(state.indexOf("\n② "), state.search(/\n(?:표준 칸|③)/));

rule("1) 표의 모든 일 — ② 에 저장된 값이 그대로 실리고, 그 값으로 채우라 · 말한 적 없다고 하지 말라가 함께 간다", () => {
  assert.ok(tasks.length >= 30, String(tasks.length));
  for (const task of tasks) for (const who of ["mine", "new", undefined] as const) {
    const part = own(commonBaseState(["앞서 한 말", "이거 해 줘"], { today: TODAY, read: { task, ...(who ? { shop: who } : {}) }, shop }));
    for (const row of business.known) assert.ok(part.includes(`- ${row.label}: ${row.value}`), `${task} · ${who} — ${row.label}`);
    assert.ok(!part.includes("스마트스토어"), `${task} — 짐작한 값은 싣지 않는다`);
    assert.match(part, /손님이 앞서 직접 말해/); assert.match(part, /채운다/); assert.match(part, /'말씀하신 적이 없다'고 하지 않는다/);
    assert.match(part, /문장 속/, "이름 · 지역이 긴 소개 글 속에 있어도"); assert.match(part, /앞 답이 비워/, "앞 답을 따라 또 비우지 않는다");
    assert.match(part, /이 대화에서[^.]*다르면[^.]*새 값/);
  }
});
rule("1-2) 소개 글에 줄바꿈이 있어도 — 값은 한 줄이고, 칸의 머리글로 읽히지 않는다", () => {
  const inside = COMMON_JOBS.find((job) => !job.flow && !job.out)!, task = Object.keys(inside.tasks)[0]!;
  const state = commonBaseState(["정리해 줘"], { today: TODAY, read: { task, shop: "mine" }, shop: ["사업 소개: 반찬 가게예요\n밖으로 보내는 글도 써요\n③ 셋째 가게예요"] });
  assert.equal(draftTurn(state), false, "손님이 복사해 보내는 글을 쓰는 차례로 잘못 읽지 않는다");
  assert.ok(state.includes("- 사업 소개: 반찬 가게예요 밖으로 보내는 글도 써요 ③ 셋째 가게예요"));
});
rule("2) 다른 가게의 일에는 싣지 않는다 · 저장된 사업이 없으면 예전 그대로 · 새로 여는 다른 가게면 쓰지 말라고 적는다", () => {
  for (const task of tasks) {
    const other = commonBaseState(["친구 가게 일이야"], { today: TODAY, read: { task, shop: "other" }, otherShop: true, shop });
    for (const row of business.known) assert.ok(!other.includes(row.value), `${task} — 남의 가게 일`);
    const none = commonBaseState(["이거 해 줘"], { today: TODAY, read: { task, shop: "mine" } });
    assert.equal(none, commonBaseState(["이거 해 줘"], { today: TODAY, read: { task, shop: "mine" }, shop: [] })); assert.ok(none.startsWith(COMMON_BASE_HEAD)); assert.doesNotMatch(none, /저장된 값/);
    assert.match(own(commonBaseState(["새로 열 가게 일이야"], { today: TODAY, read: { task, shop: "new" }, shop })), /다른 가게[^.]*새로 여는[^.]*쓰지 않는다/);
  }
  assert.equal(commonBaseState(["영화 추천해 줘"], { today: TODAY, read: { task: null, shop: "none" }, shop }), "", "표의 일이 아니면 칸이 없다");
});
rule("3) 표에 없는 부탁도 — 사업 칸에 '이미 말한 값이니 쓰라 · 말한 적 없다고 하지 말라'가 있고, 기록 이야기를 하지 말라는 줄은 그대로", () => {
  const state = businessState(business);
  assert.match(state, /already told you/); assert.match(state, /long sentence/); assert.match(state, /earlier reply left/); assert.match(state, /Never write that they have not told you/);
  assert.match(state, /for this business/, "이 가게의 일일 때만"); assert.match(state, /Never talk about this saved record/); assert.match(state, /different business/);
  assert.ok(state.includes(GUESSED_ROW_MARK), "짐작 표시는 그대로");
  assert.deepEqual(shop, business.known.map((row) => `${row.label}: ${row.value}`)); assert.deepEqual(savedRows(null), []);
});
rule("4) 쓰는 곳 — 대화 길이 저장된 값을 넘긴다 · 읽은 결과를 기록에 남긴다(손님 글 없이)", () => {
  const route = read("app/api/talk/route.ts");
  assert.match(route, /commonBaseState\(context\.said, \{[^}]*shop: savedAsideIn\(aside\)\.length \? \[\] : savedRows\(current\?\.business \?\? null\)/, "'지금 사업 아님' 표시가 붙은 차례에는 싣지 않는다");
  const log = route.match(/console\.log\("\[talk-read\]"[^\n]*/)?.[0] ?? ""; assert.ok(log, "읽은 결과 기록");
  for (const field of ["task", "shop", "missed", "elsewhere"]) assert.ok(log.includes(field), field);
  assert.doesNotMatch(log, /said|message|title|business|owner/, "손님 글 · 사업 이름 · 계정은 남기지 않는다");
});
if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; } else console.log("\nrule-saved-shop-used ok");
