import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 동의 받는 줄(lib/look/tidy.json consent) — 2026-12-28 사장님 "동의디자인은 이걸 참고해"(요즘IT 1174 약관 동의 설계).
 * 예전 줄은 (체크) 이름 (필수) …… › 였다. '필수'가 이름 끝에 같은 회색으로 붙어 못 보고 지나가고, 체크는 엄지에서 먼 왼쪽에 있었다.
 *   가 읽는 순서 — [필수/선택] 이름 › …… (체크). 표시는 이름과 다른 색, 체크는 오른쪽 끝 한 줄
 *   나 처음부터 체크해 두지 않는다 · 필수와 선택이 줄마다 적힌다
 *   다 '전체동의'는 셋부터 하나만 · 선택이 섞였으면 섞였다고 적는다
 *   라 빠졌을 때는 짧은 표시 한 번 + 빈 필수 칸만 빨갛게(문장 없음 · 선택은 그대로)
 *   마 동의는 공용 목록으로 받는다 — 손으로 그린 동의 칸은 표에 남은 것뿐, 늘지 않는다
 * 그린 화면(자리 · 높이 · 색 · 단추 바로 위)은 scripts/ui-rules.d/tidy-screens.mjs 가 잰다.
 */
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = { default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const { ConsentList, CONSENT_ALL_FROM } = require("../components/consent-list") as typeof import("../components/consent-list");
const { ko } = require("../lib/i18n/messages/ko") as typeof import("../lib/i18n/messages/ko");

const at = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(at(path), "utf8");
const walk = (dir: string): string[] => existsSync(at(dir)) ? readdirSync(at(dir)).flatMap(name => { const path = `${dir}/${name}`; return statSync(at(path)).isDirectory() ? walk(path) : path.endsWith(".tsx") ? [path] : []; }) : [];
const T = JSON.parse(read("lib/look/tidy.json")).consent as { order: string[]; allFrom: number; handmade: Record<string, string> };
const failures: string[] = [];
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, 900) : String(error)}`); } }

type Item = import("../components/consent-list").ConsentItem;
const ITEMS: Item[] = [
  { key: "a", label: "이용약관 동의", href: "/terms" },
  { key: "b", label: "취소·환불 기준 동의", href: "/refund", note: "공개 전에는 전액 환불해요." },
  { key: "c", label: "결제 즉시 제공 시작 확인" },
  { key: "d", label: "소식 받기", required: false },
];
const draw = (items: Item[], values: Record<string, boolean> = {}, missing = false) => renderToStaticMarkup(createElement(ConsentList, { items, values, missing, onChange: () => {} }));
const rows = (html: string) => html.match(/<label[^>]*data-consent-row[\s\S]*?<\/label>/g) ?? [];
const count = (html: string, part: string) => html.split(part).length - 1;
const css = read("components/consent-list.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const style = (selector: string) => css.match(new RegExp(`(?:^|\\})\\s*${selector.replace(/[.[\]]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";
const MARKS = [ko["consent.required"], ko["consent.optional"]];

rule("가 읽는 순서 — 표시 · 이름 · 체크", () => {
  assert.deepEqual(T.order, ["mark", "name", "check"]);
  const column = (selector: string) => Number(style(selector).match(/grid-area: 1 \/ (\d)/)?.[1]);
  const place = { mark: column(".mark"), name: column(".text"), check: column(".check") };
  assert.deepEqual(Object.entries(place).sort((one, other) => one[1] - other[1]).map(([name]) => name), T.order, "화면에 놓이는 자리가 표와 다르다");
  for (const [index, row] of rows(draw(ITEMS)).entries()) {
    const label = ITEMS[index]!.label, words = row.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
    assert.match(words, new RegExp(`^\\|(?:${MARKS.join("|")})\\|`), `${label}: 표시가 맨 앞이 아니다`);
    assert.doesNotMatch(row, /\((?:필수|선택)\)/, `${label}: 표시가 이름 끝에 또 붙었다`);
    assert.equal(/<a [^>]*href=/.test(row), Boolean(ITEMS[index]!.href), `${label}: 글 보기(›)`);
  }
  assert.doesNotMatch(`${style(".mark")}${style(".mark[data-optional]")}`, /color: var\(--consent-(?:body|text)\)/, "표시가 이름과 같은 색이다");
  assert.notEqual(style(".mark").match(/color: [^;]+/)?.[0], style(".mark[data-optional]").match(/color: [^;]+/)?.[0], "필수와 선택이 같은 색이다");
});

rule("나 처음부터 체크하지 않는다 · 줄마다 필수/선택", () => {
  const html = draw(ITEMS);
  assert.equal(count(html, "checked"), 0);
  assert.deepEqual(rows(html).map(row => MARKS.find(mark => row.includes(`>${mark}<`))), [MARKS[0], MARKS[0], MARKS[0], MARKS[1]]);
  assert.deepEqual(rows(html).map(row => row.match(/aria-label="([^"]*)"/)?.[1]), ITEMS.map((item, index) => `${index < ITEMS.length - 1 ? MARKS[0] : MARKS[1]} ${item.label}`), "읽어 주는 이름에도 필수/선택이 먼저");
});

rule("다 '전체동의'는 셋부터 하나", () => {
  assert.equal(CONSENT_ALL_FROM, T.allFrom);
  for (let size = 1; size <= ITEMS.length; size++) assert.equal(count(draw(ITEMS.slice(0, size)), "data-consent-all"), size >= T.allFrom ? 1 : 0, `${size}줄`);
  const mixed = ko["consent.allWithOptional"];
  assert.equal(count(draw(ITEMS), mixed), 1, "선택이 섞였는데 말하지 않는다");
  assert.equal(count(draw(ITEMS.slice(0, T.allFrom)), mixed), 0, "선택이 없는데 섞였다고 한다");
});

rule("라 빠졌을 때 — 짧은 표시 한 번 · 빈 필수 칸만", () => {
  const flag = ko["consent.missing"], lacking = (html: string) => rows(html).map(row => row.includes("data-lacking"));
  assert.ok(flag.split(" ").length <= 2 && !/[해세어아]요$|다$/.test(flag), "문장이 아니라 낱말이다");
  const none = draw(ITEMS, {}, true);
  assert.equal(count(none, flag), 1); assert.deepEqual(lacking(none), [true, true, true, false]);
  assert.deepEqual(lacking(draw(ITEMS, { a: true, c: true }, true)), [false, true, false, false]);
  for (const [values, missing] of [[{}, false], [{ a: true, b: true, c: true }, true]] as const) { const html = draw(ITEMS, values, missing); assert.equal(count(html, flag), 0); assert.ok(!lacking(html).includes(true)); }
  assert.equal(count(draw(ITEMS.slice(0, 1), {}, true), flag), 1, "한 줄짜리도 표시한다");
  assert.match(read("app/plan/pay/PlanCheckout.tsx"), /<ConsentList missing=\{nudge\}/, "결제 화면이 빠진 동의를 알린다");
});

rule("마 동의는 공용 목록으로 받는다", () => {
  const made = [...walk("app"), ...walk("components")].filter(path => !/^app\/(?:dev|admin)\//.test(path) && path !== "components/consent-list.tsx")
    .filter(path => (read(path).match(/<input\b[^\n]*type="checkbox"[^\n]*/g) ?? []).some(line => /checked=\{(?:agree|consent)|동의(?:합니다|해요|<)/i.test(line)));
  assert.deepEqual(made.sort(), Object.keys(T.handmade).sort(), "손으로 그린 동의 칸 — 새로 만들지 말고 components/consent-list 를 쓴다(고쳤으면 표에서 뺀다)");
});

if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
console.log("\n동의 받는 줄 규칙 모두 통과");
