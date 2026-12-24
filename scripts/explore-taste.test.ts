/*
 * 찾아보기 맞춤 순서 — 배우고 · 잊고 · 섞는다(lib/explore/taste.ts · 2026-12-25 사장님 "개개인알고리즘으로 학습도되면서 보기편하게").
 *   배운 것이 없으면 원래 순서 그대로 · 고른 분야가 먼저 · 누른 분야가 올라온다 · 14일마다 반 · 다섯 번째 줄마다 안 본 분야
 *   이 기기에만 둔다(서버로 보내는 코드 없음) · 저장된 글은 믿지 않는다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TASTE_EXPLORE_EVERY, TASTE_HALF_LIFE_DAYS, emptyTaste, fieldTag, learnTaste, orderByTaste, parseTaste, readTaste, stageTag, tasteIsEmpty, tasteOf, topField } from "../lib/explore/taste";

const NOW = new Date("2026-12-25T03:00:00.000Z"), later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
type Item = { id: string; field: string };
const ITEMS: Item[] = ["food", "online", "edu", "pet", "beauty", "it", "food", "pet", "it", "craft", "food", "pet"].map((field, i) => ({ id: `${field}-${i}`, field }));
const tags = (item: Item) => [fieldTag(item.field)];
const order = (taste = emptyTaste(), profile = {}, now = NOW) => orderByTaste(ITEMS, tags, taste, profile, now).map((item) => item.field);

assert.deepEqual(order(), ITEMS.map((item) => item.field), "배운 것이 없으면 원래 순서 그대로");
assert.equal(tasteIsEmpty(emptyTaste(), {}, NOW), true);
assert.deepEqual(order(emptyTaste(), { industry: "food_beverage" }).slice(0, 3), ["food", "food", "food"], "고른 분야가 먼저");
let taste = emptyTaste();
for (let i = 0; i < 3; i++) taste = learnTaste(taste, [fieldTag("pet")], "open", NOW);
assert.deepEqual(order(taste).slice(0, 3), ["pet", "pet", "pet"], "세 번 열어 본 분야가 올라온다");
assert.equal(topField(taste, NOW), "pet"); assert.equal(topField(learnTaste(emptyTaste(), [fieldTag("it")], "open", NOW), NOW), null, "한 번 본 것으로 까닭을 말하지 않는다");
assert.equal(tasteOf(taste, fieldTag("pet"), later(TASTE_HALF_LIFE_DAYS)), 1.5, "14일마다 반");
assert.deepEqual(order(taste, {}, later(120)), ITEMS.map((item) => item.field), "넉 달 전에 본 것은 순서를 바꾸지 않는다");
const mixed = order(taste);
assert.ok(!mixed.slice(0, TASTE_EXPLORE_EVERY - 1).includes(mixed[TASTE_EXPLORE_EVERY - 1]), `다섯 번째 줄은 앞에 안 나온 분야(${mixed.slice(0, 5).join(" ")})`);
for (const profile of [{}, { industry: "software" as const, stage: "y1" as const }]) assert.deepEqual([...orderByTaste(ITEMS, tags, taste, profile, NOW)].map((item) => item.id).sort(), ITEMS.map((item) => item.id).sort(), "빠지거나 겹치는 줄이 없다");
assert.deepEqual(order(taste), order(taste), "같은 입력이면 같은 순서");
assert.ok(orderByTaste([{ s: "open" as const }, { s: "prep" as const }], (item) => [stageTag(item.s)], emptyTaste(), { stage: "pre" }, NOW)[0].s === "prep", "준비 중인 사람에게는 준비할 때 볼 것이 먼저");
// 믿지 않는 저장본
for (const bad of [null, "", "x", "[]", "null", '{"t":3}', '{"t":{"f:pet":["a",1]},"r":[1]}', '{"t":{"<b>":[3,1]}}', '{"t":{"f:pet":[-1,1]}}']) assert.deepEqual(parseTaste(bad), emptyTaste(), `모양이 틀린 저장본은 빈 것으로 — ${bad}`);
assert.deepEqual(parseTaste(JSON.stringify(readTaste(taste, "when"))), readTaste(taste, "when"), "저장했다 읽어도 그대로");
let many = emptyTaste(); for (let i = 0; i < 90; i++) many = learnTaste(many, [`k:t${i}`], "open", NOW);
assert.ok(Object.keys(many.t).length <= 40, "끝없이 쌓이지 않는다");
// 이 기기에만
const source = readFileSync("lib/explore/taste.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.ok(!/fetch\(|sendBeacon|XMLHttpRequest|Math\.random|cookie/.test(source), "서버로 보내지 않고 무작위도 없다");
console.log("explore-taste: 배우고 · 잊고 · 섞는다 — 통과");
