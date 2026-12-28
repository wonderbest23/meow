import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { EXPLORE_TASKS } from "../lib/explore/tasks";
import { EXPLORE_TASK_DETAILS } from "../lib/explore/task-details";
import { readTaskSample, sampleAnswer, taskSampleUrl, TASKS_WITH_SAMPLE, TASKS_WITHOUT_SAMPLE } from "../lib/explore/task-sample";
import { OFFICES } from "../lib/agent/offices";

/*
 * 규칙: 지금 되는 일감은 모두, 우리 대화에 실제로 맡겨 받은 결과를 예시로 보여 준다(2026-12-27 사장님 "예시가없는건 ? 니가만들어야하지않니? 실제 유저처럼해서 샘플 전부다").
 *   1) 지금 되는 일감마다 예시가 있다 — 없는 것은 까닭을 적은 표(TASKS_WITHOUT_SAMPLE)뿐이고 셋을 넘지 않는다. 준비 중인 일에는 없다
 *   2) 예시는 그 일감의 단추가 보내는 문장으로 시작하고, 결과가 비어 있지 않다. 가짜 AI 의 글이 아니다
 *   3) 예시에 실제 사람 · 가게 · 업체가 없다(전화번호 · 메일 · 사업자번호 · 우리 표의 사무실 이름 · 기관이 아닌 링크)
 *   4) 시트에는 결과가 먼저, 그림 밑에 글이 없고, 누르면 같은 시트에서 전체가 열린다. 맡기기 단추는 늘 보인다
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, 1200) : String(error)}`); }
}
const raws = TASKS_WITH_SAMPLE.map((task) => ({ task, path: `public${taskSampleUrl(task)}` })).map((item) => ({ ...item, raw: existsSync(join(ROOT, item.path)) ? read(item.path) : null }));

rule("1) 지금 되는 일감은 모두 예시가 있다", () => {
  const ready = EXPLORE_TASKS.filter((task) => task.status === "ready");
  assert.ok(ready.length >= 50);
  assert.ok(Object.keys(TASKS_WITHOUT_SAMPLE).length <= 3, "예시 없는 일감이 늘었다 — 예시를 만든다");
  for (const [id, why] of Object.entries(TASKS_WITHOUT_SAMPLE)) { assert.ok(ready.some((task) => task.id === id), `${id}: 지금 되는 일감이 아니다`); assert.ok(/로그인/.test(why), `${id}: 까닭`); }
  for (const task of ready) if (!EXPLORE_TASK_DETAILS[task.id].sample && !TASKS_WITHOUT_SAMPLE[task.id]) assert.ok(taskSampleUrl(task), task.id);
  for (const task of EXPLORE_TASKS) if (task.status !== "ready") assert.equal(taskSampleUrl(task), null, `${task.id}: 준비 중인 일에 예시`);
  const missing = raws.filter((item) => item.raw === null).map((item) => item.task.id);
  assert.deepEqual(missing, [], `예시 파일이 없는 일감 ${missing.length}개`);
  const extra = readdirSync(join(ROOT, "public/samples/tasks")).filter((name) => !raws.some((item) => item.path.endsWith(`/${name}`)));
  assert.deepEqual(extra, [], "일감이 없는 예시 파일");
});

rule("2) 예시는 그 일감에 맡긴 말로 시작하고 결과가 있다", () => {
  for (const { task, path, raw } of raws) {
    if (raw === null) continue;
    const sample = readTaskSample(JSON.parse(raw));
    assert.ok(sample, `${task.id}: 화면이 읽지 못한다`);
    assert.equal(sample.id, task.id); assert.match(sample.made, /^\d{4}-\d{2}-\d{2}$/); assert.match(sample.model, /^claude-/);
    assert.equal(sample.turns[0].text, task.say, `${task.id}: 단추가 보내는 문장이 아니다`);
    assert.equal(sample.turns.at(-1)!.who, "ai", `${task.id}: 답으로 끝나지 않는다`);
    assert.ok(sample.doc ? sample.doc.sections.some((section) => section.blocks.length) : sampleAnswer(sample).length >= 80, `${task.id}: 결과가 비었다`);
    assert.doesNotMatch(raw, /미리보기 가짜|synthetic/i, `${task.id}: 가짜 AI 의 글`);
    // 예시에 없는 것을 가리키는 글 — 가려서 뜻이 없어진 전화번호, 싣지 않은 신청 카드의 말(2026-12-27 독립 대조)
    assert.doesNotMatch(raw, /○○○-?○{3,4}|보내기 전에는 아무 데도/, `${task.id}: 예시에 없는 것을 가리킨다`);
    assert.ok(statSync(join(ROOT, path)).size <= 32_000, `${task.id}: 너무 크다`);
  }
});

rule("3) 예시에 실제 사람 · 가게 · 업체가 없다", () => {
  const PRIVATE: Array<[string, RegExp]> = [["전화번호", /\b0\d{1,2}[-. )]?\d{3,4}[-. ]?\d{4}\b|\b1[5-8]\d{2}-\d{4}\b/], ["메일", /[\w.+-]+@[\w-]+\.[\w.]+/], ["사업자번호", /\b\d{3}-\d{2}-\d{5}\b/]];
  const names = [...new Set(OFFICES.map((office) => office.name))].filter((name) => name.replace(/\s/g, "").length >= 3);
  assert.ok(names.length >= 20, `업체 이름을 읽지 못했다(${names.length})`);
  for (const { task, raw } of raws) {
    if (raw === null) continue;
    for (const [what, shape] of PRIVATE) assert.doesNotMatch(raw, shape, `${task.id}: ${what}`);
    for (const name of names) assert.ok(!raw.includes(name), `${task.id}: 실제 업체 이름 '${name}'`);
    for (const [, host] of raw.matchAll(/https?:\/\/([^\s/"\\)]+)/g)) assert.match(host, /\.(?:go|or)\.kr$/, `${task.id}: 기관이 아닌 링크 ${host}`);
  }
  assert.match("010-1234-5678", PRIVATE[0][1]); assert.match("02 123 4567".replaceAll(" ", "-"), PRIVATE[0][1]); assert.doesNotMatch("15,000원 · 2026-12-27", PRIVATE[0][1]);
});

rule("4) 시트 — 결과 먼저 · 밑에 글 없음 · 누르면 전체 · 맡기기 단추는 늘", () => {
  const sheet = read("app/plan/explore/ExploreSheet.tsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const made = sheet.slice(sheet.indexOf('data-explore-sheet-made=""'), sheet.indexOf(": detail ? <>"));
  assert.match(made, /<b>\{EXPLORE_SHEET_TEXT\.sample\} <i>\{EXPLORE_SHEET_TEXT\.sampleTag\}<\/i><\/b>/, "예시라는 말은 제목 옆에");
  const after = made.slice(made.indexOf("styles.sheetPaper")).replace(/aria-label=\{[^\n]*?\}\s*onClick/, "onClick");
  assert.doesNotMatch(after.replace(/<[^>]*>|\{[^}]*\}/g, ""), /[가-힣]/, "결과 아래에 글이 있다");
  assert.doesNotMatch(after, /EXPLORE_SHEET_TEXT|<p\b|<small\b/, "결과 아래에 글이 있다");
  assert.ok(sheet.indexOf('data-explore-sheet-made=""') < sheet.indexOf("<details "), "접는 글보다 먼저");
  assert.match(sheet, /\{whole && made \? <div[^\n]*<TaskSampleTalk sample=\{made\} \/>/, "전체는 같은 시트 안에서");
  assert.match(sheet, /if \(whole\) show\(false\); else onClose\(\)/, "뒤로는 시트로");
  assert.ok(sheet.indexOf("styles.sheetFoot") > sheet.indexOf("</details>") && !/whole[^\n]*styles\.sheetFoot/.test(sheet), "맡기기 단추는 전체 보기에서도 보인다");
});

/* 2026-12-28 운영과 같은 빌드에서만 예시 표 여덟 개의 오른쪽이 잘렸다 — 첫 화면의 표 모양(.sheetPaper)과 문서 보기의 모양(.doc)이 세기가 같아, 나중에 실린 파일이 이겼다. 개발 화면과 운영 빌드는 싣는 차례가 다르다 */
rule("5) 종이 안의 표 모양은 CSS 파일이 실리는 차례와 상관없이 문서 보기의 모양을 이긴다", () => {
  const plain = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g, "$1");
  /** 고르는 글의 세기 — [class · 속성 , 태그]. :is · :not 은 안의 것으로 센다 */
  const weigh = (selector: string) => { const flat = selector.replace(/:(?:is|not|where)\(([^()]*)\)/g, (_, inner: string) => inner.split(",")[0].trim().replace(/^(?=[a-z])/, " ")); return [(flat.match(/\.[\w-]+|\[[^\]]*\]/g) ?? []).length, (flat.replace(/\.[\w-]+|\[[^\]]*\]/g, " ").match(/(?:^|[\s>+~])[a-z][a-z0-9]*/g) ?? []).length]; };
  const LONG: Record<string, string[]> = { padding: ["padding-block", "padding-inline"] };
  const rows = (path: string, root: string) => [...plain(path).matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) => selectors.split(/,(?![^(]*\))/).map((one) => one.trim()).filter((one) => new RegExp(`^\\.${root}\\b`).test(one)).flatMap((selector) => {
    const last = selector.split(/\s+(?![^(]*\))/).at(-1)!, tags = ["table", "th", "td"].filter((tag) => new RegExp(`(?:^|[(,\\s])${tag}\\b`).test(last.replace(/^table:not\(\[data-fit\]\)|^table\[data-fit\]/, "table")));
    const fits = /:not\(\[data-fit\]\)/.test(selector) ? [false] : /\[data-fit\]/.test(selector) ? [true] : [true, false];
    return body.split(";").map((line) => line.split(":").map((part) => part.trim())).filter(([name, value]) => name && value).flatMap(([name, value]) => (LONG[name] ?? [name]).flatMap((prop) => tags.flatMap((tag) => fits.map((fit) => ({ selector, prop, value, tag, fit, weight: weigh(selector) })))));
  }));
  const paper = rows("app/plan/explore/explore.module.css", "sheetPaper"), doc = rows("components/talk-doc-viewer.module.css", "doc");
  const stronger = (a: number[], b: number[]) => a[0] !== b[0] ? a[0] > b[0] : a[1] > b[1];
  let seen = 0; const lost = new Set<string>();
  for (const tag of ["table", "th", "td"]) for (const fit of [true, false]) for (const prop of new Set(paper.map((row) => row.prop))) {
    const of = (list: typeof paper) => list.filter((row) => row.tag === tag && row.fit === fit && row.prop === prop).reduce<(typeof paper)[number] | null>((best, row) => (!best || !stronger(best.weight, row.weight) ? row : best), null);
    const mine = of(paper), theirs = of(doc);
    if (!mine || !theirs) continue;
    seen += 1;
    if (mine.value !== theirs.value && !stronger(mine.weight, theirs.weight)) lost.add(`${mine.selector} { ${prop}: ${mine.value} } ← ${theirs.selector} { ${theirs.value} }`);
  }
  assert.ok(seen >= 12, `견준 모양이 ${seen}개뿐이다`);
  assert.deepEqual([...lost], [], "싣는 차례에 따라 지는 모양");
});

if (failed) { console.error(`rule-task-samples: ${failed}개 실패`); process.exit(1); }
console.log("rule-task-samples ok");
