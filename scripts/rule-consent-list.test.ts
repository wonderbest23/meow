import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { registrarOf } from "../lib/landing/domain-purchase";
import { createLegalDocument, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";

/*
 * 동의 받는 줄(lib/look/tidy.json consent) — 2026-12-28 사장님 "동의디자인은 이걸 참고해"(요즘IT 1174 약관 동의 설계).
 * 예전 줄은 (체크) 이름 (필수) …… › 였다. '필수'가 이름 끝에 같은 회색으로 붙어 못 보고 지나가고, 체크는 엄지에서 먼 왼쪽에 있었다.
 *   가 읽는 순서 — [필수/선택] 이름 › …… (체크). 표시는 이름과 다른 색, 체크는 오른쪽 끝 한 줄
 *   나 처음부터 체크해 두지 않는다 · 필수와 선택이 줄마다 적힌다
 *   다 '전체동의'는 셋부터 하나만 · 선택이 섞였으면 섞였다고 적는다
 *   라 빠졌을 때는 짧은 표시 한 번 + 빈 필수 칸만 빨갛게(문장 없음 · 선택은 그대로)
 *   마 동의는 공용 목록으로 받는다 — 손으로 그린 동의 칸은 표에 남은 것뿐, 늘지 않는다
 *   바 설명(환불 한도 · 수집 항목)은 체크에 이어 읽히고, 빠진 칸은 읽는 화면에도 빠졌다고 알린다 · 빠졌다는 표시는 체크 이름에 섞이지 않는다
 *   사 다른 곳에 정보를 주는 동의는 받는 곳을 그 줄에 적는다 — 이름만 있으면 누구에게 주는지 모르고 누른다
 * 그린 화면(자리 · 높이 · 색 · 단추 바로 위)은 scripts/ui-rules.d/tidy-screens.mjs 가 잰다.
 */
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = { default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const { ConsentList, CONSENT_ALL_FROM } = require("../components/consent-list") as typeof import("../components/consent-list");
const { ko } = require("../lib/i18n/messages/ko") as typeof import("../lib/i18n/messages/ko");
const { en } = require("../lib/i18n/messages/en") as typeof import("../lib/i18n/messages/en");
const { ja } = require("../lib/i18n/messages/ja") as typeof import("../lib/i18n/messages/ja");
const { zh } = require("../lib/i18n/messages/zh") as typeof import("../lib/i18n/messages/zh");
const { vi } = require("../lib/i18n/messages/vi") as typeof import("../lib/i18n/messages/vi");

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

rule("나-2 결제 · 회원가입 · 주소 정하기의 처음 값은 모두 꺼짐", () => {
  const agreements = read("app/plan/pay/PlanCheckout.tsx").match(/const NO_AGREEMENTS: Agreements = \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(agreements.includes("service: false") && !agreements.includes("true"), "결제: 처음부터 켜진 동의가 있다");
  assert.match(read("app/plan/pay/PlanCheckout.tsx"), /\[sharesRegistrant, setSharesRegistrant\] = useState\(false\)/, "결제: 명의자 정보");
  for (const name of ["terms", "privacy", "aiNotice", "aiTransfer"]) assert.match(read("components/account-auth-form.tsx"), new RegExp(`\\[${name}, set\\w+\\] = useState\\(false\\)`), `회원가입: ${name}`);
  assert.match(read("components/homepage-work-card.tsx"), /\[consents, setConsents\] = useState<Record<string, boolean>>\(\{\}\)/, "주소 정하기");
});

rule("다 '전체동의'는 셋부터 하나", () => {
  assert.equal(CONSENT_ALL_FROM, T.allFrom);
  for (let size = 1; size <= ITEMS.length; size++) assert.equal(count(draw(ITEMS.slice(0, size)), "data-consent-all"), size >= T.allFrom ? 1 : 0, `${size}줄`);
  const mixed = ko["consent.allWithOptional"];
  assert.equal(count(draw(ITEMS).replace(/<[^>]+>/g, "|"), mixed), 1, "선택이 섞였는데 보이는 글로 말하지 않는다");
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

rule("바 읽어 주는 이름과 설명", () => {
  const html = draw(ITEMS, { a: true }, true), [first, noted, , optional] = rows(html);
  const id = noted!.match(/aria-describedby="([^"]+)"/)?.[1];
  assert.ok(id && noted!.includes(`<small id="${id}">`), "설명이 체크에 이어지지 않는다");
  assert.doesNotMatch(first!, /aria-describedby/, "설명이 없는데 이었다");
  assert.deepEqual([first, noted, optional].map(row => row!.includes('aria-invalid="true"')), [false, true, false], "빠진 필수 칸만 빠졌다고 알린다");
  assert.match(html, new RegExp(`data-consent-all[^>]*><input[^>]*aria-label="${ko["consent.all"]} ${ko["consent.allWithOptional"]}"`), "전체동의의 이름에 '동의 필요'가 섞인다");
});

rule("사 다른 곳에 정보를 주는 동의는 받는 곳을 적는다", () => {
  // 2026-12-29 점검: 결제 화면은 '도메인 등록기관 Cloudflare …에 전해요'를 적는데 같은 동의를 받는 주소 신청 화면은 이름만 있었다
  const shares = /(?:정보|제3자).*제공|제공 동의/, bare: string[] = []; let seen = 0;
  for (const path of [...walk("app"), ...walk("components")].filter(one => !/^app\/dev\//.test(one))) {
    const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const see = (node: ts.Node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const cell = (name: string) => node.properties.find((one): one is ts.PropertyAssignment => ts.isPropertyAssignment(one) && one.name.getText() === name)?.initializer;
        const label = cell("label")?.getText() ?? "", text = ko[label.match(/\bt\("([^"]+)"\)/)?.[1] as keyof typeof ko] ?? label;
        if (cell("key") && cell("label") && shares.test(text)) { seen++; if (!cell("note") && !cell("detail")) bare.push(`${path}: ${text}`); }
      }
      ts.forEachChild(node, see);
    };
    see(source);
  }
  assert.ok(seen >= 2, `정보를 주는 동의를 못 찾았다(${seen})`); assert.deepEqual(bare, [], "받는 곳이 없는 동의");
  // 받는 곳은 끝자리로 갈리고, 다섯 나라 말과 개인정보처리방침이 같은 곳을 말한다
  assert.deepEqual(["a.com", "a.kr", "a.co.kr", null].map(registrarOf), ["com", "kr", "kr", "kr"]);
  const names = { com: /Cloudflare, Inc\./, kr: /가비아|Gabia|ガビア/ }, privacy = JSON.stringify(createLegalDocument("privacy", defaultPlatformLegalSettings));
  for (const [kind, name] of Object.entries(names)) {
    for (const [language, table] of Object.entries({ ko, en, ja, zh, vi })) assert.match(table[`domain.registrar.${kind}` as "domain.registrar.com"], name, `${language} ${kind}`);
    assert.match(privacy, name, `개인정보처리방침 ${kind}`);
  }
  assert.match(ko["domain.registrar.com"], /이름·이메일·연락처·주소.*미국/, "무엇을 · 어느 나라로");
});

rule("마 동의는 공용 목록으로 받는다", () => {
  const made = [...walk("app"), ...walk("components")].filter(path => !/^app\/(?:dev|admin)\//.test(path) && path !== "components/consent-list.tsx")
    .filter(path => (read(path).match(/<input\b[^\n]*type="checkbox"[^\n]*/g) ?? []).some(line => /checked=\{(?:agree|consent)|동의(?:합니다|해요|<)/i.test(line)));
  assert.deepEqual(made.sort(), Object.keys(T.handmade).sort(), "손으로 그린 동의 칸 — 새로 만들지 말고 components/consent-list 를 쓴다(고쳤으면 표에서 뺀다)");
});

if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
console.log("\n동의 받는 줄 규칙 모두 통과");
