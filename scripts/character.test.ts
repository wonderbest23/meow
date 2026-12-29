import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * AI 캐릭터 · 놀이 규칙(실제 AI 0 · 운영 DB 0 · 실제 돈 0).
 * 근거: 명세 05 의 7장 K(동작 28가지 이름 · 값) · 23 문서 C-11 '캐릭터 화면' · 가입 화면 정의 ND15(jaum 몸 · 자음 이름 · 기본 pieup).
 *   a) 동작 이름 · 값     참고 앱 그대로 28가지 · 필수 값이 없으면 멈춘다 · 자음 이름은 코드에서 본 10개를 모두 담는다
 *   b) 꾸미기             이름 12자 · 글자 몸 · 단색 몸 · 지금 모습은 못 지움 · 지난 모습 12개까지 · 색 조합 다시 뽑으면 다른 조합
 *   c) 놀이 점수          젤리는 돈이 아니다(결제 · 금액 칸 없음) · 하루 한 번 무료 · 출석 하루 한 번(한국 날짜) · 레벨 1~10 · 올리기 젤리 10 · 내리면 돌려받지 않음
 *   d) 다른 담당          3D 무대 자료는 웹에서 상태만(들어가기는 준비된 뒤) · 무대 음성 대화는 음성 대화 길로
 *   화) 화면             닫았다 — 정한 값을 읽는 곳이 없었다(2026-12-29 화면 점검). 주소는 내 설정으로 가고 서버 길은 그대로
 *   e) 문 · 스위치 · 표    기본 꺼짐 · 운영자 문 · 동의표 · 운영 상태 · 탈퇴
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const C = await import("../lib/character/actions");
  const { characterEnabled } = await import("../lib/character/config");
  const { memoryDocs, runAction } = await import("../lib/system-actions/core");
  const store = memoryDocs(C.freshCharacter, C.normalizeCharacter);
  let clock = new Date("2026-12-05T01:00:00Z");
  let seed = 0.1;
  const run = (action: string, params: Record<string, unknown> = {}, owner = "o-a") => runAction(C.CHARACTER_TABLE, { action, params }, { owner, now: clock, store, random: () => (seed = (seed * 9301 + 0.49297) % 1) });
  const doc = () => store.read("o-a");

  await rule("a) 동작 28가지 · 필수 값 · 자음", async () => {
    const reference = ["bgm_command", "character_say", "character_takeoff", "charge_energy", "charge_jelly", "claim_checkin_jelly", "enter_voice_call_from_stage", "summon_jelly", "world_tour_advance", "level_up_presentation", "acknowledge_jelly_notice", "delete_character_avatar", "draw_character_line", "draw_character_pose", "draw_critter", "level_down_character", "level_up_character", "redraw_color_combo", "save_character_colors", "save_character_name", "select_character_avatar", "set_color_combo", "set_character_body", "world_assets_download", "world_assets_cancel", "world_assets_enter", "rig_package_download", "set_home_chrome_hidden"];
    assert.deepEqual([...C.CHARACTER_ACTIONS].sort(), reference.sort());
    assert.deepEqual(Object.keys(C.CHARACTER_TABLE).sort(), reference.sort());
    assert.deepEqual(Object.keys(C.CHARACTER_TABLE.set_character_body.params), ["kind", "glyph", "material", "color", "solid_color"]);
    assert.deepEqual(Object.keys(C.CHARACTER_TABLE.save_character_colors.params), ["body_color", "line_id"]);
    for (const [name, def] of Object.entries(C.CHARACTER_TABLE)) if (Object.values(def.params).some((p) => p.required)) assert.equal((await run(name)).status, 400, name);
    for (const seen of ["bieup", "chieut", "hieut", "ieung", "jieut", "kieuk", "mieum", "pieup", "rieul", "tieut"]) assert.ok((C.JAUM as readonly string[]).includes(seen), seen);
    assert.equal(C.freshCharacter().body.glyph, "pieup", "코드 기본값");
    assert.equal(C.SWATCHES.length, 18); assert.equal(C.SWATCHES[0], "default");
  });
  await rule("b) 꾸미기", async () => {
    assert.equal((await run("save_character_name", { name: "열두글자를넘는아주긴이름입니다" })).status, 200);
    assert.equal((await doc()).name?.length, 12);
    assert.equal((await run("set_character_body", { kind: "jaum", glyph: "hieut" })).status, 200);
    assert.equal((await run("set_character_body", { kind: "solid", solid_color: "#123456" })).status, 200);
    assert.deepEqual((await doc()).body, { kind: "solid", glyph: "hieut", material: "matte", color: "default", solidColor: "#123456" });
    assert.equal((await run("set_character_body", { kind: "solid", solid_color: "red" })).status, 400);
    await run("select_character_avatar", { key: "moon" });
    assert.equal((await run("delete_character_avatar", { key: "moon" })).result.ok, false, "지금 모습은 못 지움");
    assert.equal((await run("delete_character_avatar", { key: "sprout" })).status, 200);
    const before = (await doc()).combo;
    await run("redraw_color_combo");
    assert.notEqual((await doc()).combo, before);
  });
  await rule("c) 놀이 점수 — 돈 아님 · 하루 한 번 · 레벨", async () => {
    const source = read("lib/character/actions.ts");
    assert.ok(!/price|amount|won|원\)|결제창|payment/i.test(source.split("export const CHARACTER_TABLE")[1]!), "결제 · 금액 칸 없음");
    assert.equal((await run("charge_jelly")).status, 200);
    assert.equal((await run("charge_jelly")).result.ok, false, "하루 한 번");
    assert.equal((await run("claim_checkin_jelly")).status, 200);
    assert.equal((await run("claim_checkin_jelly")).result.ok, false);
    assert.equal((await doc()).jelly, 4);
    assert.equal((await run("level_up_character")).result.ok, false, "젤리 10 필요");
    for (let day = 1; day <= 3; day++) { clock = new Date(clock.getTime() + 86_400_000); await run("charge_jelly"); await run("claim_checkin_jelly"); }
    assert.equal((await doc()).jelly, 16);
    assert.equal((await run("level_up_character")).status, 200);
    assert.deepEqual([(await doc()).level, (await doc()).jelly, (await doc()).presentation], [2, 6, true]);
    assert.equal((await run("level_down_character")).status, 200);
    assert.deepEqual([(await doc()).level, (await doc()).jelly], [1, 6], "내려도 돌려받지 않음");
    assert.equal((await run("level_down_character")).result.ok, false, "1 아래 없음");
    assert.equal((await run("charge_energy")).status, 200); assert.equal((await run("charge_energy")).result.ok, false);
  });
  await rule("d) 3D 무대 · 음성", async () => {
    assert.equal((await run("world_assets_enter")).result.ok, false);
    await run("world_assets_download"); assert.equal((await doc()).assets, "requested");
    assert.equal((await run("world_assets_cancel")).status, 200);
    const voice = await run("enter_voice_call_from_stage");
    assert.equal((voice.result as unknown as { data: { go: string } }).data.go, "/plan/talk?voice=1");
  });
  await rule("화) 화면은 닫혔다 — 주소는 내 설정으로 · 제목이 잠깐도 보이지 않는다", () => {
    const page = read("app/plan/my/character/page.tsx");
    assert.match(page, /redirect\(settingsHome\(\(await talkPageGate\(\)\)\.ok, \(await headers\(\)\)\.get\("user-agent"\)\)\);/);
    for (const path of ["page.tsx", "loading.tsx"]) assert.doesNotMatch(read(`app/plan/my/character/${path}`), /title=|Panel|SubScreen|AI 캐릭터/, `${path}: 닫은 화면을 그리지 않는다`);
    assert.match(read("app/plan/my/character/loading.tsx"), /export \{ default \} from "\.\.\/loading";/, "옮겨 갈 내 설정의 머리");
  });
  await rule("e) 문 · 스위치 · 표", () => {
    assert.equal(characterEnabled({}), false); assert.equal(characterEnabled({ CHARACTER_ENABLED: "1" }), true);
    assert.match(read("app/api/character/route.ts"), /systemActionsHandlers\(/);
    assert.match(read("app/api/character/route.ts"), /enabled: \(\) => characterEnabled\(\)/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/character"/);
    assert.match(read("lib/schema-readiness.ts"), /character_docs.*onlyWhen: \{ env: "CHARACTER_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("character_docs", "owner_hash", ownerHash\)/);
  });
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ncharacter rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
