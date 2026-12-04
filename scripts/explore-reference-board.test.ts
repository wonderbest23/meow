import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 참고 앱 둘러보기 판 규칙(실제 AI 0).
 * 근거: 23 문서 C-11 — 칩 9종 explore-chip-* · 일감 아이콘 22종 explore-icon-* (이름 코드 그대로) · 첫 화면 제안 4종 welcome-suggestion-*.
 *   a) 이름 그대로      칩 9 · 일감 22 · 제안 4 — 앱 코드 이름과 하나도 다르지 않다 · 일감마다 칩 하나(추천 제외)
 *   b) 되는 일 기준     우리 일감 표와 같다(도구가 모두 열려야 [시작]) · 추천 칩 = 지금 되는 일 · 안 되는 일 주소는 null
 *   c) 주소 안전        [시작] 주소에는 ref:<이름> 만 — 문장은 표에서 찾는다 · 모르는 번호 · 안 되는 일은 문장 null · 기존 일감 번호는 그대로
 *   d) 문구             참고 앱 이름(경쟁사)을 쓰지 않는다 · 설명은 두 줄 이내 길이 · 보낼 문장은 손님 말투(…줘)
 *   e) 스위치 · 문       기본 꺼짐 · 운영자 + 스위치일 때만 page.tsx 가 판을 고른다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const B = await import("../lib/explore/reference-board");
  const { exploreSentence, EXPLORE_TOOLS, EXPLORE_TASKS } = await import("../lib/explore/tasks");
  const { exploreReferenceBoard } = await import("../lib/explore/reference-config");
  await rule("a) 칩 9 · 일감 22 · 제안 4 — 앱 코드 이름 그대로", () => {
    assert.deepEqual(B.REFERENCE_CHIPS.map((c) => c.id), ["recommended", "work", "money", "home", "health", "people", "shopping", "travel", "fun"]);
    assert.deepEqual(B.REFERENCE_TASKS.map((t) => t.id).sort(), ["work-form", "work-inbox_replies", "work-renewal", "headset-agent", "money-refund_chase", "money-subscriptions", "home-call_for_me", "home-car", "home-morning_call", "home-service", "health-appointment", "health-fitness_trial", "health-refill", "people-meetup", "people-pet", "shopping-return", "shopping-sell", "travel-flight_watch", "flight-ticket", "fun-table", "fun-weekend", "salon-call"].sort());
    assert.deepEqual(B.WELCOME_SUGGESTIONS.map((s) => s.id), ["connect", "deals", "email", "food"]);
    for (const task of B.REFERENCE_TASKS) { const prefix = task.id.split("-")[0]; if (B.REFERENCE_CHIPS.some((c) => c.id === prefix)) assert.equal(task.chip, prefix, task.id); }
  });
  await rule("b) 되는 일 기준 = 도구가 모두 열림", () => {
    for (const task of B.REFERENCE_TASKS) assert.equal(B.referenceStartHref(task) !== null, task.tools.every((tool) => EXPLORE_TOOLS[tool].open), task.id);
    assert.ok(B.referenceTasksIn("recommended").every(B.referenceReady));
    assert.ok(B.referenceTasksIn("recommended").length > 0);
    for (const chip of B.REFERENCE_CHIPS.slice(1)) assert.ok(B.referenceTasksIn(chip.id).every((task) => task.chip === chip.id));
  });
  await rule("c) 주소에는 번호만 · 문장은 표에서", () => {
    const ready = B.REFERENCE_TASKS.find(B.referenceReady)!;
    assert.equal(B.referenceStartHref(ready), `/plan/talk?task=ref%3A${ready.id}`);
    assert.equal(exploreSentence(`ref:${ready.id}`), ready.say);
    assert.equal(exploreSentence("ref:없는일"), null);
    const soon = B.REFERENCE_TASKS.find((t) => !B.referenceReady(t));
    if (soon) assert.equal(exploreSentence(`ref:${soon.id}`), null, "안 되는 일은 주소를 쳐도 시작 안 됨");
    assert.equal(exploreSentence("ref:welcome-email"), "받은 메일 정리해 줘");
    const ours = EXPLORE_TASKS.find((t) => t.status === "ready")!;
    assert.equal(exploreSentence(ours.id), ours.say, "기존 일감 그대로");
  });
  await rule("f) 내장 도구 타일 10 — 앱 코드 이름과 빠짐 0 · 파스텔 바탕 + 검은 기호", async () => {
    const { BUILTIN_TILES, BUILTIN_TILE, isPastel } = await import("../lib/explore/builtin-tiles");
    const { REFERENCE_BUILTINS } = await import("../lib/talk/builtin/catalog");
    assert.deepEqual(BUILTIN_TILES.map((t) => t.ref).sort(), REFERENCE_BUILTINS.map((t) => t.ref).sort());
    for (const tile of BUILTIN_TILES) { assert.ok(isPastel(tile.bg), `${tile.ref} 바탕 ${tile.bg}`); assert.equal([...tile.glyph].length, 1, tile.ref); }
    assert.equal(BUILTIN_TILE.ink, "#111111");
    assert.match(read("app/plan/explore/builtin-tiles.module.css"), /width: 56px; height: 56px; border-radius: 16px;/);
    assert.match(read("app/plan/explore/ReferenceExplore.tsx"), /data-builtin-tile=\{tile\.ref\}/);
  });
  await rule("d) 문구 — 경쟁사 이름 없음 · 길이 · 말투", () => {
    const source = read("lib/explore/reference-board.ts") + read("app/plan/explore/ReferenceExplore.tsx");
    assert.ok(!/pickle|피클/i.test(source));
    for (const task of B.REFERENCE_TASKS) { assert.ok(task.line.length <= 34, `${task.id} 설명 길이 ${task.line.length}`); assert.match(task.say, /줘$/, task.id); assert.ok(task.title.length <= 14, task.id); }
  });
  await rule("e) 기본 꺼짐 · 운영자 + 스위치", () => {
    assert.equal(exploreReferenceBoard({}), false); assert.equal(exploreReferenceBoard({ EXPLORE_REFERENCE_BOARD: "1" }), true);
    assert.match(read("app/plan/explore/page.tsx"), /if \(gate\.operator && exploreReferenceBoard\(\)\) return <ReferenceExplore \/>;/);
  });
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nexplore-reference-board rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
