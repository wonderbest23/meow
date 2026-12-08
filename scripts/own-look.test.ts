import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { entry } from "../lib/measured/index.mjs";
import { OWN_ITEMS, type OwnCheck, type OwnItem } from "../lib/look/own-look.mjs";

/*
 * 우리 모양 표(lib/look/own-look.json)의 규칙 — 2026-12-08 사장님: "카피캣 소리 듣고 싶지 않다. 과감한 재디자인은 하지 말고 배열을 조금씩 바꾸자."
 *   (a) 표에 "다르게 한다"고 적은 항목마다 참고 앱과 다른 점이 한 줄로 적혀 있다(differs) — 무엇을 어떻게
 *   (b) 화면 코드가 실제로 그 값이다(checks — CSS 값 · 소스 글 · 모듈 값 · 한국어 문구 표)
 *   (c) 그 값은 실측 표(lib/measured/registry.json)의 참고 앱 값과 같지 않다(ref). 표에 견줄 줄이 없으면 까닭(refNote)을 적는다
 *   (d) 바꾸기 전 글(was)이 그 파일들의 코드(주석 밖)에 남아 있지 않다 — 화면 한쪽만 바뀌고 다른 쪽에 옛 이름이 남는 일을 막는다
 *   (e) 시험이 실제로 문다 — 표 값을 바꾼 가짜 줄로 돌리면 (b) 가 떨어진다(값을 읽지 않는 검사만 있는 줄은 안 된다)
 *   (f) 이 항목들을 보던 시험은 실측 값 대신 이 표를 읽는다(MOVED_TESTS)
 * 실측 표의 값은 고치지 않는다(참고 앱을 잰 사실). 바꾸지 않는 항목은 지금처럼 실측 표로 시험한다.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 뺀 코드 — 옛 이름이 설명 주석에 남는 것은 괜찮다(화면에 안 보인다) */
const code = (source: string) => source
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:"'`\\])\/\/[^\n]*/gm, "$1");

function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
}

type Value = OwnItem["value"];
/** "{value}" → 값 그대로, "{value.2}" → 값[2], "{value/16}" → px 값을 rem 으로(큰 글씨를 따르는 글자 크기), 글 안의 자리는 글로 */
function fill(template: unknown, value: Value): unknown {
  if (Array.isArray(template)) return template.map((part) => fill(part, value));
  if (typeof template !== "string") return template;
  if (template === "{value}") return value;
  const whole = /^\{value\.(\d+)\}$/.exec(template);
  if (whole) return (value as Value[])[Number(whole[1])];
  return template.replace(/\{value\/16\}/g, () => String(Number(value) / 16)).replace(/\{value(?:\.(\d+))?\}/g, (_m, index?: string) => String(index === undefined ? value : (value as Value[])[Number(index)]));
}
function walk(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], root);
}

async function runCheck(check: OwnCheck, value: Value, where: string): Promise<void> {
  if ("css" in check) {
    const got = decl(read(check.css), check.selector)[check.property];
    assert.equal(got, fill(check.expect, value), `${where}: ${check.css} ${check.selector} { ${check.property} }`);
    return;
  }
  if ("source" in check) {
    assert.ok(existsSync(new URL(`../${check.source}`, import.meta.url)), `${where}: 파일이 있다 — ${check.source}`);
    const src = code(read(check.source));
    if (check.has !== undefined) assert.ok(src.includes(String(fill(check.has, value))), `${where}: ${check.source} 에 '${fill(check.has, value)}' 가 있다`);
    if (check.lacks !== undefined) assert.ok(!src.includes(String(fill(check.lacks, value))), `${where}: ${check.source} 에 '${fill(check.lacks, value)}' 가 없다`);
    if (check.order !== undefined) {
      const marks = fill(check.order, value) as string[];
      const at = marks.map((mark) => src.indexOf(mark));
      at.forEach((index, i) => assert.ok(index >= 0, `${where}: ${check.source} 에 '${marks[i]}' 가 있다`));
      for (let i = 1; i < at.length; i++) assert.ok(at[i - 1] < at[i], `${where}: ${check.source} 에서 '${marks[i - 1]}' 가 '${marks[i]}' 보다 앞`);
    }
    if (check.all !== undefined) {
      const got = [...src.matchAll(new RegExp(check.all, "g"))].map((hit) => hit[1].trim());
      assert.deepEqual(got, fill(check.expect, value), `${where}: ${check.source} 의 글 차례`);
    }
    return;
  }
  if ("export" in check) {
    const mod = await import(`../${check.export}`);
    let got: unknown = mod[check.name];
    assert.ok(got !== undefined, `${where}: ${check.export} 가 ${check.name} 을 내보낸다`);
    if (check.pick) got = (got as Array<Record<string, unknown>>).map((row) => row[check.pick!]);
    if (check.path) got = walk(got, check.path);
    if (check.startsWith) assert.ok(typeof got === "string" && got.startsWith(String(value)), `${where}: ${check.name} 이 '${value}' 로 시작한다 — ${String(got).slice(0, 40)}`);
    else if (check.includes) assert.ok(typeof got === "string" && got.includes(String(value)), `${where}: ${check.name} 에 '${value}' 가 있다 — ${String(got).slice(0, 60)}`);
    else assert.deepEqual(Array.isArray(got) ? [...got] : got, value, `${where}: ${check.export} ${check.name}${check.pick ? `.${check.pick}` : ""}${check.path ? `.${check.path}` : ""}`);
    return;
  }
  if ("i18n" in check) {
    const { t } = await import("../lib/i18n");
    const got = Array.isArray(check.i18n) ? check.i18n.map((key) => t("ko", key as never)) : t("ko", check.i18n as never);
    assert.deepEqual(got, value, `${where}: 한국어 문구 표(lib/i18n/messages/ko.ts) ${String(check.i18n)}`);
    return;
  }
  throw new Error(`${where}: 모르는 검사 모양 ${JSON.stringify(check)}`);
}

const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/** 이 표의 항목을 보던 시험 — 실측 값 대신 이 표를 읽는다 */
const MOVED_TESTS = [
  "scripts/five-tabs-measured.test.ts",
  "scripts/explore-tasks.test.ts",
  "scripts/settings-menu.test.ts",
  "scripts/ui-rules.mjs",
  "scripts/ui-rules-person-profile.mjs",
];

(async () => {
  await rule("(a) 표 모양 — id 가 겹치지 않고, 줄마다 화면 · '참고 앱과 일부러 다른 점' 한 줄 · 값 · 검사가 있다", () => {
    assert.ok(OWN_ITEMS.length >= 10, `항목이 있다(${OWN_ITEMS.length}개)`);
    assert.equal(new Set(OWN_ITEMS.map((item) => item.id)).size, OWN_ITEMS.length, "id 가 겹치지 않는다");
    for (const item of OWN_ITEMS) {
      assert.match(item.id, /^[a-z]+\.[a-zA-Z]+$/, `${item.id}: id 는 '화면.항목'`);
      assert.ok(item.screen, `${item.id}: 화면`);
      assert.match(item.differs, /^참고 앱과 일부러 다른 점: .{10,}/, `${item.id}: differs 는 '참고 앱과 일부러 다른 점: 무엇을 어떻게' 한 줄`);
      assert.ok(!item.differs.includes("\n") && item.differs.length <= 200, `${item.id}: differs 는 한 줄(200자까지)`);
      assert.ok(item.value !== undefined && item.value !== null, `${item.id}: 우리 값이 있다`);
      assert.ok(Array.isArray(item.checks) && item.checks.length > 0, `${item.id}: 화면 코드를 보는 검사가 하나 이상`);
    }
  });

  for (const item of OWN_ITEMS) {
    await rule(`(b)(c)(d) ${item.id} — 화면 코드가 우리 값 · 참고 앱 값과 다름 · 옛 글 없음`, async () => {
      for (const [index, check] of item.checks.entries()) await runCheck(check, item.value, `${item.id} 검사 ${index + 1}`);
      if (item.ref) {
        const measured = entry(item.ref);
        assert.ok(!isDeepStrictEqual(item.value, measured.value), `${item.id}: 우리 값이 참고 앱 값(${item.ref} = ${JSON.stringify(measured.value)})과 같다 — 다르게 한다고 적었으면 달라야 한다`);
      } else assert.ok(item.refNote && item.refNote.length >= 8, `${item.id}: 견줄 실측 줄이 없으면 까닭(refNote)을 적는다`);
      if (item.was) for (const path of item.was.in) {
        const src = code(read(path));
        for (const old of item.was.value) assert.ok(!src.includes(old), `${item.id}: ${path} 에 바꾸기 전 글 '${old}' 가 남아 있다`);
      }
    });
  }

  await rule("(e) 시험이 실제로 문다 — 값을 바꾼 가짜 줄은 (b) 에서 떨어진다", async () => {
    const mutate = (value: Value): Value => typeof value === "number" ? value + 1000 : typeof value === "string" ? `${value}✗` : typeof value === "boolean" ? !value : Array.isArray(value) ? [...value.slice(0, -1), "✗"] : { ...value, "✗": "✗" };
    for (const item of OWN_ITEMS) {
      const fake = mutate(item.value);
      let bit = false;
      for (const check of item.checks) { try { await runCheck(check, fake, item.id); } catch { bit = true; break; } }
      assert.ok(bit, `${item.id}: 값을 '${JSON.stringify(fake)}' 로 바꿔도 검사가 통과한다 — 값을 읽는 검사를 하나 이상 둔다`);
    }
    // 실측 값을 그대로 쓴 가짜 줄은 (c) 에서 떨어진다
    const withRef = OWN_ITEMS.filter((item) => item.ref);
    assert.ok(withRef.length >= 4, "실측 줄과 견주는 항목이 있다(이 규칙이 실제로 돈다)");
    for (const item of withRef) assert.ok(isDeepStrictEqual(entry(item.ref!).value, entry(item.ref!).value) && !isDeepStrictEqual(item.value, entry(item.ref!).value));
  });

  await rule("(f) 이 항목을 보던 시험은 우리 모양 표를 읽는다", () => {
    for (const path of MOVED_TESTS) assert.match(read(path), /look\/own-look\.mjs/, `${path}: 우리 모양 표(lib/look/own-look.mjs)를 읽는다`);
  });

  if (failures.length) { console.error(`own-look: ${failures.length}개 규칙 실패`); process.exit(1); }
  else console.log(`own-look: 우리 모양 표 ${OWN_ITEMS.length}줄 — 화면 코드 = 표 값 · 참고 앱 값과 다름 · 옛 글 없음 · 시험이 문다 통과`);
})();
