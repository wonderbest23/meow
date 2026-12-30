import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error 형 없는 스크립트
import { counted, drawnBy, ENV, fileLook, fileLooks, fits, lookFiles, pages, read, ROOT, routeOf, seen, settings, table, tracked, twins, seal } from "./eye/look.mjs";
// @ts-expect-error 형 없는 스크립트
import { ROWS, settingLines, VARS } from "./eye/switches.mjs";
// @ts-expect-error 형 없는 스크립트
import { changedTexts, difference, sheets, sumOf, unread } from "./eye/texts.mjs";
// @ts-expect-error 형 없는 스크립트
import { record, settle } from "./eye/done.mjs";

/*
 * 사장님 눈(lib/look/eye.json) — 2026-12-29 사장님 "세세한수정이아니라 ai가 세세하게 컨트롤할수잇게 자동으로 구축 뼈대 잘만들어놔 이런작업 계속할수없으니까".
 * 기계 규칙(tidy · words · consent)은 숫자와 낱말을 재지만 '이 줄이 왜 있나'는 모른다. 그것은 AI 점검자가 캡처를 보고 판정한다.
 *   가 화면에 닿는 파일이 바뀌면 점검을 지나야 한다   점검을 지난 값(eye-seen.json)과 지금 파일의 값이 같다
 *   나 손님 화면은 하나도 빠지지 않는다          모든 page 가 screens · shut · skip 가운데 하나에 있고, 안 보는 것은 까닭이 있다
 *   다 기준은 시험이나 눈 어느 쪽이 보는지 적혀 있다   적힌 시험이 정말 있다
 *   라 판정을 건너뛸 수 없다                     판정이 없거나, 그림을 안 열었거나, 막음이 있거나, 다른 찍기의 판정이면 지나지 못한다
 *   마 무엇을 고쳐도 센다                        주석만 고치면 같은 값, 글 · 값 · 조건 · 스타일 · 자료를 고치면 다른 값
 *   사 센 것은 모두 점검자에게 간다              파일의 값과 점검자가 읽는 앞뒤 비교를 같은 글(counted)로 만든다 — 값이 다르면 비교가 비지 않는다
 *   바 어느 파일에 있어도 센다                    저장소의 파일은 모두 세고, 빼는 것만 까닭과 함께 적는다(eye.json 의 apart)
 * 찍은 화면이 정말 달라졌는지 알아채는지는 찍을 때마다 capture 가 스스로 확인한다(proveLook) — 달라진 화면이 없고 새로 읽을 글도 없으면 점검자 없이 끝난다.
 */
const T = table(), failures: string[] = [];
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, 2600) : String(error)}`); } }

rule("가 화면에 닿는 파일이 바뀌면 점검을 지나야 한다", () => {
  const now = fileLooks() as Record<string, string>, all = seen(), had = all.files as Record<string, string>;
  assert.equal(all.all, seal(all), "두 PR 의 점검 기록이 저절로 합쳐졌다 — 함께 놓인 모습은 아무도 안 봤다. lib/look/eye-seen.json 을 main 것으로 되돌리고 다시 찍는다");
  assert.equal(Object.keys(now).length > 1500, true, `화면 파일 ${Object.keys(now).length}개`);
  const off = [...Object.keys(now).filter(path => now[path] !== had[path]), ...Object.keys(had).filter(path => !(path in now))];
  assert.equal(off.length, 0, `점검을 지나지 않은 파일 ${off.length}개 — ${off.slice(0, 12).join(" · ")}\n     ① bash scripts/preview/build.sh && bash scripts/eye/preview.sh ② node scripts/eye/capture.mjs http://127.0.0.1:60207 <폴더>\n     ③ 달라진 화면이나 바뀐 글이 있으면 만든 쪽과 다른 모델의 새 screen-eye 점검자에게 폴더를 넘긴다(없으면 바로 ⑤) ④ 막음을 고치고 다시 ② ⑤ node scripts/eye/done.mjs <폴더>`);
});

rule("나 손님 화면은 하나도 빠지지 않는다", () => {
  const paths = new Set((T.screens as Array<{ path: string }>).map(one => one.path.split(/[?#]/)[0]!));
  const covers = (route: string) => paths.has(route) || route in T.shut || route in T.skip || [...paths].some(path => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(path) && route.includes("["));
  const routes = (pages() as string[]).map(routeOf) as string[], off = routes.filter(route => !covers(route));
  assert.equal(off.length, 0, `점검에서 빠진 화면 — ${off.join(" · ")} (eye.json 의 screens 에 넣는다)`);
  for (const [path, why] of [...Object.entries(T.shut), ...Object.entries(T.skip)] as Array<[string, string]>) { assert.equal(routes.includes(path), true, `${path}: 이제 없는 화면 — 줄을 지운다`); assert.equal(why.length >= 8, true, `${path}: 까닭이 없다`); assert.equal(paths.has(path), false, `${path}: screens 에도 있다`); }
  const names = (T.screens as Array<{ name: string }>).map(one => one.name);
  assert.equal(new Set(names).size, names.length, "같은 이름의 화면이 둘");
  const passed = seen().screens as Record<string, string>, never = names.filter(name => !passed[name]);
  assert.equal(never.length, 0, `한 번도 점검을 지나지 않은 화면 — ${never.join(" · ")}`);
  // 처음 온 손님이 보는 화면은 로그인하면 볼 수 없다 — 로그인한 채로만 찍어 첫 화면 · 로그인 화면을 한 번도 점검하지 못했다(2026-12-29)
  for (const path of ["/", "/account", "/plan/talk", "/plan/my"]) assert.equal((T.screens as Array<{ path: string; guest?: boolean }>).some(one => one.path === path && one.guest), true, `${path}: 로그인하지 않은 손님의 화면도 찍는다`);
  assert.ok((T.screens as Array<{ path: string; guest?: boolean; loading?: boolean }>).some(one => one.loading && one.guest && one.path === "/"), "첫 로딩도 점검한다 — 스쳐 가는 화면이라 한 번도 안 찍혀 사장님이 먼저 보셨다(2026-12-30)");
});

rule("다 기준은 시험이나 눈 어느 쪽이 보는지 적혀 있다", () => {
  const ids = new Set<string>();
  for (const one of T.principles as Array<{ id: string; rule: string; said: string; by: string[] }>) {
    assert.equal(ids.has(one.id), false, `${one.id}: 두 번`); ids.add(one.id);
    assert.equal(one.rule.length > 20 && one.said.length > 1 && one.by.length > 0, true, `${one.id}: 기준 · 말씀 · 보는 쪽이 비었다`);
    for (const by of one.by) assert.equal(by === "눈" || ["scripts/rule-", "scripts/"].some(at => existsSync(join(ROOT, `${at}${by}.test.ts`))) || existsSync(join(ROOT, `scripts/ui-rules.d/${by}.mjs`)), true, `${one.id}: ‘${by}’ 시험이 없다`);
  }
  for (const one of T.accepted as Array<{ screen: string; rule: string; where: string; why: string }>) {
    assert.equal(ids.has(one.rule) && [...(T.screens as Array<{ name: string }>).map(had => had.name), "바뀐 글"].includes(one.screen), true, `accepted ${one.screen} · ${one.rule}: 없는 화면이나 기준`);
    assert.equal(one.where.split(" … ").every(part => part.trim().length >= 4) && one.why.length >= 8, true, `accepted ${one.screen} · ${one.where}: 자리가 너무 짧아 다른 흠까지 덮거나 까닭이 비었다`);
  }
  const agent = read(".claude/agents/screen-eye.md") as string;
  assert.equal(agent.includes("lib/look/eye.json") && agent.includes("고치지 않고 찾기만 한다"), true, "점검자가 기준표를 읽고 고치지 않는다");
});

rule("라 판정을 건너뛸 수 없다", () => {
  const list = { shot: "s1", screens: [{ name: "가", look: "1", changed: true, pictures: ["가-1.png", "가-2.png"] }, { name: "나", look: "2", changed: false, pictures: ["나-1.png"] }], texts: [] as string[] };
  const verdict = (findings: unknown[], looked = ["가-1.png", "가-2.png"]) => [{ shot: "s1", screens: { 가: { looked, findings } } }];
  const stop = { rule: "one-job", where: "공개하기 둘", why: "까닭", fix: "하나로", weight: "막음" };
  assert.equal(settle(list, []).problems.length, 1, "판정이 없으면 막힌다");
  assert.equal(settle(list, verdict([], ["가-1.png"])).problems.length, 1, "그림을 다 안 열면 막힌다");
  assert.equal(settle(list, verdict([stop])).problems.length, 1, "막음이 있으면 막힌다");
  assert.equal(settle(list, verdict([{ ...stop, weight: undefined }])).problems.length, 1, "무게가 없으면 막음으로 본다");
  assert.equal(settle(list, verdict([{ ...stop, weight: "작음" }])).problems.length, 0);
  assert.equal(settle(list, verdict([stop]), [{ screen: "가", rule: "one-job", where: "공개하기", why: "까닭" }]).problems.length, 0, "까닭을 적은 것은 지난다");
  const both = (where: string) => settle(list, verdict([{ ...stop, where }]), [{ screen: "가", rule: "one-job", where: "앞 문장 … 뒤 문장", why: "까닭" }]).problems.length;
  assert.deepEqual([both("앞 문장과 뒤 문장의 차례"), both("앞 문장의 값")], [0, 1], "두 글의 차례를 정한 까닭은 둘을 모두 짚은 흠에만 통한다 — 한 문장의 다른 흠까지 덮지 않는다");
  assert.equal(settle(list, verdict([stop]), [{ screen: "나", rule: "one-job", where: "공개하기", why: "까닭" }]).problems.length, 1, "다른 화면의 까닭은 안 통한다");
  assert.equal(settle({ ...list, texts: ["texts-1.txt"] }, verdict([])).problems.length, 1, "화면에 안 나온 바뀐 글도 본다");
  // 글이 길어 나눠 읽을 때 — 한 사람만 끝내고 다 읽은 것이 되지 않는다
  const sheet = (name: string, findings: unknown[] = []) => ({ shot: "s1", screens: { [name]: { looked: [name], findings } } });
  const two = { ...list, texts: ["texts-1.txt", "texts-2.txt"], reads: { "a.tsx": { sum: "a1", in: ["texts-1.txt"] }, "b.tsx": { sum: "b1", in: ["texts-1.txt", "texts-2.txt"] } } };
  assert.deepEqual([settle(two, [...verdict([]), sheet("texts-1.txt")]).problems.length, settle(two, [...verdict([]), sheet("texts-1.txt"), sheet("texts-2.txt")]).problems.length], [1, 0], "나눈 글은 장마다 읽어야 지나간다");
  // 읽고 지난 글은 파일마다 적어 두어, 고친 뒤에는 달라진 글만 다시 읽는다. 두 장에 걸친 파일은 두 장이 모두 지나야 한다
  assert.deepEqual(settle(two, [...verdict([]), sheet("texts-1.txt"), sheet("texts-2.txt", [stop])]).read, [["a.tsx", "a1"]]);
  assert.deepEqual(settle(two, [...verdict([]), sheet("texts-1.txt", [stop]), sheet("texts-2.txt")]).read, []);
  assert.equal(settle(two, [...verdict([]), sheet("texts-1.txt", [stop]), sheet("texts-2.txt")], [{ screen: "바뀐 글", rule: "one-job", where: "공개하기", why: "까닭" }]).problems.length, 0, "글에 적은 까닭은 어느 장에나 통한다");
  // 글로 견줄 수 없는 파일(받는 PDF · 그림)이 적힌 장은 그 파일까지 열어야 지난다
  const file = { ...list, texts: ["texts-1.txt"], reads: { "public/a.pdf": { sum: "a1", in: ["texts-1.txt"], open: true } } }, opened = (looked: string[]) => settle(file, [...verdict([]), { shot: "s1", screens: { "texts-1.txt": { looked, findings: [] } } }]);
  assert.deepEqual([opened(["texts-1.txt"]), opened(["texts-1.txt", "public/a.pdf"])].map(one => [one.problems.length, one.read.length]), [[1, 0], [0, 1]]);
  // 파일의 값은 모두 지났고 화면을 모두 찍었을 때만 적는다 — 아니면 지난 화면과 읽은 글만 더한다
  const had = { screens: { 가: "0", 옛: "9" }, files: { "a.tsx": "옛값" }, read: { "c.tsx": "c1" } }, shotNow = { ...two, files: { "a.tsx": "찍은 때의 값" } }, names = new Set(["가", "나"]);
  const kept = (partial: boolean, problems: string[]) => record({ ...shotNow, partial }, had, { problems, passed: [["가", "1"]], read: [["a.tsx", "a1"]] }, names);
  assert.deepEqual(kept(false, []), { whole: true, screens: { 가: "1" }, files: { "a.tsx": "찍은 때의 값" } }, "적는 것은 지금 코드가 아니라 찍은 때의 값이다");
  for (const half of [kept(true, []), kept(false, ["나: 판정이 없음"])]) assert.deepEqual(half, { whole: false, screens: { 가: "1" }, files: { "a.tsx": "옛값" }, read: { "c.tsx": "c1", "a.tsx": "a1" } });
  for (const both of [[...verdict([stop]), ...verdict([])], [...verdict([]), ...verdict([stop])]]) assert.equal(settle(list, both).problems.length, 1, "같은 화면을 둘이 봤으면 흠을 합친다 — 다른 판정이 막음을 지우지 못한다");
  assert.equal(settle(list, [...verdict([], ["가-1.png"]), ...verdict([], ["가-2.png"])]).problems.length, 0, "나눠 본 그림도 합친다");
  assert.equal(settle({ ...list, screens: [...list.screens, { name: "다", error: "404" }] }, verdict([])).problems.length, 1, "못 찍은 화면은 막힌다");
  assert.deepEqual(settle(list, verdict([])).passed, [["가", "1"]]);
  assert.deepEqual(settle({ ...list, shot: "s2" }, verdict([])).passed, [], "다시 찍으면 옛 판정은 안 통한다");
  assert.equal(settle({ ...list, shot: "s2" }, verdict([])).problems.length > 0, true);
  assert.equal(settle({ ...list, opened: ["/plan/talk/call"] }, verdict([])).problems.length, 1, "꺼 둔 화면이 열리면 막힌다");
  const twin = { name: "다", look: "1", changed: false, same: "가", pictures: ["다-1.png"] };
  assert.deepEqual(settle({ ...list, screens: [...list.screens, twin] }, verdict([])).passed, [["가", "1"], ["다", "1"]], "같은 그림은 같이 지난다");
  assert.deepEqual(settle({ ...list, screens: [...list.screens, twin] }, verdict([stop])).passed, [], "그 그림이 막히면 같이 막힌다");
  // 눌러도 창이 안 열리면 바탕 화면과 똑같이 찍힌다 — 같은 그림이라고 지나면 창이 통째로 사라진 것을 아무도 모른다(2026-12-29 독립 대조)
  const shots = (opens: boolean[]) => (twins(opens.map((one, index) => ({ name: `${index}`, look: "1", changed: true, opens: one }))) as Array<{ same?: string; error?: string }>).map(one => one.error ? "못 찍음" : one.same ? "같음" : "봄");
  assert.deepEqual([shots([false, false]), shots([false, true]), shots([true, false])], [["봄", "같음"], ["봄", "못 찍음"], ["못 찍음", "봄"]], "누르거나 자리로 가서 찍는 화면이 다른 화면과 같으면 못 찍은 것이다");
  assert.match(read("scripts/eye/done.mjs") as string, /\.\.\.rest \} = record\(list, seen\(\), result,/, "적을 때 이 함수를 쓴다");
});

rule("마 무엇을 고쳐도 센다", () => {
  // 값이 다르면 점검자가 읽을 비교가 반드시 있고, 값이 같으면 비교도 비어 있다 — 바뀜마다 둘을 함께 본다
  const same = (path: string, a: string, b: string) => {
    const equal = fileLook(path, true, a) === fileLook(path, true, b);
    assert.equal((difference(counted(path, true, a), counted(path, true, b)) as string) === "", equal, `${path}: 센 것과 점검자가 읽는 것이 다르다 — ${b.slice(0, 80)}`);
    return equal;
  };
  const base = `const LIMIT = 99_000, cls = open ? styles.on : styles.off;\nexport function A() { if (!open) return null; return <main className={cls} style={box}>{open && <AppButton variant="primary" onClick={() => go(1)}>결제하기</AppButton>}<p>99,000</p><p>Pay now</p>{rows.slice(0, 3)}<img src="/a.png" /></main>; }`;
  for (const [what, from, to, seenAs] of [["단추 모양", `variant="primary"`, `variant="danger"`, false], ["보일 조건", "open &&", "!open &&", false], ["안 그리는 조건", "if (!open)", "if (open)", false], ["그림", "/a.png", "/b.png", false], ["글", "결제하기", "결제", false], ["막힌 단추", `variant="primary"`, `variant="primary" disabled`, false],
    ["숫자 글", "<p>99,000</p>", "<p>9,900</p>", false], ["영어 글", "Pay now", "Pay later", false], ["숫자 값", "99_000", "9_900", false], ["모양 이름", "styles.off", "styles.on", false], ["보이는 수", "slice(0, 3)", "slice(0, 30)", false], ["주석", "const LIMIT", "/* 새 주석 */ const LIMIT", true], ["줄 모양", "return null; return", "return null;\n\n  return", true]] as Array<[string, string, string, boolean]>) {
    assert.equal(base.includes(from), true, what);
    assert.equal(same("app/plan/a.tsx", base, base.replace(from, to)), seenAs, `${what}: ${seenAs ? "안 바뀌었는데 센다" : "바뀌었는데 못 알아챈다"}`);
  }
  for (const [a, b] of [[".a { margin-top: 8px; }", ".a { margin-top: 9px; }"], [".a { fill: black }", ".a { fill: red }"], [`.a::after { content: "필수" }`, `.a::after { content: "선택" }`]]) assert.equal(same("a.css", a!, b!), false, b);
  assert.equal(same("a.css", ".a { margin: 0 }", "/* 까닭 */ .a {\n  margin: 0 }"), true, "css 주석");
  assert.equal(same("data/a.json", `{"a":"필수"}`, `{"a":"선택"}`), false, "자료");
  assert.equal(same("a.css", `.a { background: url("a;b.png") }`, `.a { background: url("a;c.png") }`), false, "따옴표 안의 쌍반점");
  assert.equal(counted("a.css", true, `@import "x.css"; @media (max-width: 9px) { .a:hover, .b { color: red; margin: 0 } } .c { transition: none }`), [`@import "x.css"`, "@media (max-width: 9px) .a:hover, .b { color: red }", "@media (max-width: 9px) .a:hover, .b { margin: 0 }", ".c { transition: none }"].join("\n"), "css 는 어느 선택자의 것인지까지 선언 한 줄씩");
});

rule("사 센 것은 모두 점검자에게 간다", () => {
  const path = "app/a.tsx", files = { [path]: true, "app/b.tsx": true, "app/api/c/route.ts": false } as Record<string, boolean>;
  const before = `export function A({ failed, agree }: P) {\n  return <main>\n    <h1>결제</h1>\n    {failed && <p>결제 상태를 확인하지 못했어요</p>}\n    <p>{agree ? "켜짐" : "꺼짐"}</p>\n    <Button variant="ghost">취소</Button>\n    <Button variant="danger" disabled={!agree}>삭제</Button>\n    <b>끝</b>\n    <i>마지막</i>\n    <u>줄</u>\n  </main>;\n}`;
  type Texts = Array<{ path: string; head: string; text: string }>;
  const told = (old: Record<string, string>, now: Record<string, string>, more: object = {}) => (changedTexts({ touched: [...Object.keys(old), ...Object.keys(now)], was: (one: string) => old[one] ?? null, is: (one: string) => now[one] ?? null, whole: Object.fromEntries(Object.entries(files).filter(([one]) => one in now)), ...more }) as Texts).filter(one => !(one.path in settings));
  const marks = (after: string) => (told({ [path]: before }, { [path]: after })[0]?.text ?? "").split("\n").filter(line => /^[+-]/.test(line)).map(line => line[0] + line.slice(1).trim());
  assert.deepEqual(marks(before), [], "그대로면 넘길 것이 없다");
  // 닫힌 창 · 오류 상태의 글을 지운 것 — 새 줄이 없어서 아무도 보지 못했다
  assert.deepEqual(marks(before.replace("    {failed && <p>결제 상태를 확인하지 못했어요</p>}\n", "")), ["-{failed && <p>결제 상태를 확인하지 못했어요</p>}"]);
  // 단추 둘의 자리를 바꾸면서 다른 글 하나를 고친 것 — 차례가 바뀐 줄이 빠졌다
  const cancel = `    <Button variant="ghost">취소</Button>\n`, swapped = before.replace(cancel, "").replace("    <b>끝</b>\n", `${cancel}    <b>끝</b>\n`);
  for (const after of [swapped, swapped.replace("<h1>결제</h1>", "<h1>결제하기</h1>")]) assert.deepEqual(marks(after).filter(line => line.includes("Button")), [`-<Button variant="ghost">취소</Button>`, `+<Button variant="ghost">취소</Button>`]);
  assert.deepEqual(marks(before.replace(`? "켜짐" : "꺼짐"`, `? "꺼짐" : "켜짐"`).replace("<b>끝</b>", "<b>완료</b>")).length, 4, "갈래를 뒤집은 것");
  // 지운 글과 같은 낱말이 다른 파일에 새로 생겨도 지운 것은 지운 것이다
  const both = told({ [path]: before, "app/b.tsx": "export const b = 1;" }, { [path]: before.replace("취소", "닫기"), "app/b.tsx": `export const b = "취소";` });
  assert.deepEqual([both.length, both[0]!.text.includes(`-    <Button variant="ghost">취소</Button>`)], [2, true]);
  // 지운 파일 · 글이 모두 없어진 서버 코드도
  assert.deepEqual(told({ [path]: before }, {}).map(one => [one.head, one.text.includes("확인하지 못했어요")]), [[`${path} (지운 파일)`, true]]);
  const api = "app/api/c/route.ts";
  assert.deepEqual(told({ [api]: `const n = 1; say("환불은 7일 안에 돼요");` }, { [api]: "const n = 2;" }).map(one => one.text.split("\n").filter(line => /^[+-]/.test(line))), [["-n = 1", `-"환불은 7일 안에 돼요"`, "+n = 2"]]);
  assert.deepEqual(told({ [api]: `if (ready) say("환불");` }, { [api]: `if (!ready) say("환불");` }), [], "서버 코드는 적힌 값만 — 조건은 코드 대조가 본다");
  // 그림 파일은 비교할 수 없다 — 늘 연다. 찍은 화면에 있는 그림은 뺐더니 옆으로 넘겨야 보이는 그림이 아무도 안 본 채 지났다(2026-12-29 독립 대조)
  const raw = (value: string, more: object = {}) => told({}, { "public/a.pdf": "1" }, { whole: { "public/a.pdf": true }, looks: { "public/a.pdf": value }, ...more }) as Array<{ text: string; open?: boolean }>;
  assert.deepEqual(raw("v1").map(one => one.open), [true]);
  // 다시 구운 파일은 이미 읽은 글이 되지 않는다 — 글이 늘 같은 한 줄이라 고친 PDF 가 아무도 안 본 채 지났다(2026-12-29 독립 대조)
  assert.notEqual(raw("v1")[0]!.text, raw("v2")[0]!.text);
  assert.deepEqual((sheets([{ path: "a.pdf", head: "a.pdf", sum: "x", ...raw("v1")[0]! }]) as { reads: object }).reads, { "public/a.pdf": { sum: "x", in: ["texts-1.txt"], open: true } });
  // 긴 줄은 나눠 견준다 — 한 낱말 때문에 전문을 두 벌 읽히지 않고, 나눈 자리의 띄어쓰기도 안다
  const long = (word: string, gap = "") => `${"긴 글입니다. ".repeat(40)}\\n<b>${word}</b>${gap}<i>끝</i>\\n마지막`;
  assert.deepEqual((difference(long("2 3곳"), long("2~3곳")) as string).split("\n").filter(line => /^[+-]/.test(line)), ["-<b>2 3곳</b>⏎", "+<b>2~3곳</b>⏎"]);
  assert.notEqual(difference(long("가"), long("가", " ")), "");
  // 운영 설정 — 켜고 끄는 줄과 없앤 줄은 그대로, 환경 값은 번호만
  const env = settings[ENV] as (get: (path: string) => string) => string, was = env(() => "# 설명\nA_ON=1\nB_ON=2\nC_ON=비밀"), is = env(() => "A_ON=1 # 새 설명\nB_ON=9");
  assert.deepEqual([(difference(was, is) as string).split("\n").filter(line => /^[+-]/.test(line)).map(line => line.replace(/번호 \w+/, "번호")), was.includes("비밀")], [["-B_ON (값 번호)", "-C_ON (값 번호)", "+B_ON (값 번호)"], false]);
  // 장으로 나눠도 빠지는 줄이 없고, 장마다 어느 파일인지 적혀 있다
  const split = sheets([{ path: "가", head: "가", text: "1\n2", sum: "x" }, { path: "나", head: "나 (새 파일)", text: "333\n444\n555", sum: "y" }], 9) as { texts: Record<string, string>; reads: Record<string, { sum: string; in: string[] }> };
  assert.deepEqual(split, { texts: { "texts-1.txt": "# 가\n1\n2\n\n# 나 (새 파일)\n333", "texts-2.txt": "# 나 (새 파일) (이어서)\n444\n555" }, reads: { 가: { sum: "x", in: ["texts-1.txt"] }, 나: { sum: "y", in: ["texts-1.txt", "texts-2.txt"] } } });
  assert.match(read("scripts/eye/capture.mjs") as string, /const blocks = changedTexts\(\{[\s\S]*?left = again \? blocks : unread\(blocks, before, looks\);\nconst \{ texts, reads \} = sheets\(left\);/, "찍기가 이 함수로 만들고, 이미 지난 것 말고는 빼지 않는다");
  const two = [{ path: "a", sum: "1" }, { path: "b", sum: "2" }], paths = (had: object, looks: object) => (unread(two, had, looks) as Array<{ path: string }>).map(one => one.path);
  assert.deepEqual([paths({}, {}), paths({ files: { a: "x", b: "y" } }, { a: "x", b: "z" }), paths({ files: { a: "x" }, read: { b: "2" } }, { a: "w", b: "z" }), paths({ files: { a: "x", b: "y" } }, { a: "x" })], [["a", "b"], ["b"], ["a"], ["b"]], "지난 때와 값이 다르거나 지운 파일은 다시 읽는다");
  // 모양이 같은 줄이 되풀이되는 표 — 첫째를 고친 비교와 셋째를 고친 비교는 글자까지 같다. 읽은 번호까지 같으면 셋째는 아무도 안 본 채 지난다(2026-12-29 독립 대조)
  const goods = (at: number) => JSON.stringify([0, 1, 2].map(i => ({ a: 1, b: 2, c: 3, price: i === at ? 9900 : 99000, d: 4, e: 5, f: 6 })), null, 1), json = "data/goods.json";
  const sumAt = (at: number) => { const text = difference(goods(-1), goods(at)) as string; return [text, sumOf({ path: json, text }, { [json]: fileLook(json, true, goods(at)) })]; };
  assert.equal(sumAt(0)[0], sumAt(2)[0]); assert.notEqual(sumAt(0)[1], sumAt(2)[1], "고친 자리가 다르면 다시 읽는다");
});

rule("바 어느 파일에 있어도 센다", () => {
  // 날짜를 가리지 않는다 — 가리면 글 속의 기한이 바뀌어도 모르고, 안 가리면 날마다 달라진다. 그래서 늘 같은 날의 시계로 찍는다
  assert.match(T.day, /^20\d{2}-\d{2}-\d{2}$/, "eye.json 의 day — 화면을 찍는 날"); assert.equal(Date.parse(T.day) > 0, true);
  const all = lookFiles() as Record<string, boolean>, files = new Set(Object.keys(all).filter(path => all[path]));
  for (const path of ["app/plan/pay/PlanCheckout.tsx", "app/plan/pay/PlanCheckout.module.css", "app/globals.css", "lib/talk/intro.ts", "lib/prefs/settings-menu.ts", "lib/people/ideas.ts", "lib/platform-legal/domain.ts", "lib/payments/domain.ts", "lib/i18n/messages/ko.ts", "lib/i18n/messages/en.ts", "app/global-error.tsx",
    // 서버 화면이 두 걸음 건너 쓰는 글 · 자료 — 예전엔 표 밖이었다(2026-12-29 독립 대조)
    "lib/prefs/usage-period.ts", "lib/people/friends.ts", "lib/documents/card.ts", "data/talk/card-text.json",
    // 손님이 받는 파일을 그리는 서버 코드 · 손님에게 가는 메일
    "lib/delivery/document-renderer.ts", "lib/plan-builder/deck-render.ts", "supabase/templates/confirmation.html"]) assert.equal(files.has(path), true, `${path}: 손님 화면에 닿는데 점검 대상이 아니다`);
  assert.equal([...files].filter(path => path.startsWith("public/")).length > 300, true, "그림 파일");
  // 골라 적은 표에 없던 것이 네 번 지나갔다 — 이제 모두 세고, 빼는 것만 까닭과 함께 적는다. 처음 보는 폴더 · 파일도 센다
  const apart = T.apart as Record<string, string>, real = tracked() as string[], strange = ["새폴더/처음-보는.yaml", "처음-보는.toml", "public/samples/tasks/새-예시.json", "data/새-표.json", "components/fonts/새-글꼴.woff2"];
  const withNew = lookFiles([...real, ...strange]) as Record<string, boolean>;
  for (const path of strange) assert.equal(withNew[path], true, `${path}: 처음 보는 파일을 세지 않는다`);
  assert.match(read("scripts/eye/look.mjs") as string, /\?\.isFile\(\)\);/, "node_modules 가 링크인 작업 폴더에서도 센다 — 폴더로 가는 링크를 파일로 읽다가 죽었다");
  for (const [name, why] of Object.entries(apart)) { assert.equal(why.length >= 5 && real.some(path => fits(path, name)), true, `apart ‘${name}’: 까닭이 없거나 이제 없는 파일 — 줄을 지운다`); assert.equal(["app/plan/page.tsx", "components/a.tsx", "lib/a.ts", "data/a.json", "public/a.json"].some(path => fits(path, name)), false, `apart ‘${name}’: 손님 화면의 폴더를 통째로 뺀다`); }
  for (const path of ["public/samples/tasks/blog-post.json", "public/data/kind-rules.json", "public/data/brainwave/1-2226.json", "public/home/blackhole-720.mp4", "public/samples/sample_banchan_easy.pdf", "components/fonts/rubik-latin.woff2", "middleware.ts", "lib/prefs/off-screens.ts", "tsconfig.json"]) assert.equal(files.has(path), true, `${path}: 손님이 보는 것을 바꾸는데 점검 대상이 아니다`);
  // 화면이 불러 쓰지 않는 서버 코드는 적힌 값(글 · 주소 · 숫자)이 바뀔 때 센다
  const server = "app/api/plan/refund/route.ts", code = read(server) as string;
  assert.equal(all[server] === false && server in (fileLooks() as Record<string, string>), true, "서버가 보내는 글도 센다");
  assert.equal(fileLook(server, false, `${code}\n// 새 주석\ntype Spare = "a" | 1; void 0;`), fileLook(server, false, code.concat("\nvoid 0;")), "적힌 값이 그대로면 세지 않는다");
  assert.notEqual(fileLook(server, false, `${code}\nconst said = "새로 보내는 글";`), fileLook(server, false, code));
  const mail = "lib/payments/paid-notifications.ts", letter = read(mail) as string, link = 'PAYMENT_HISTORY_URL = "https://oneulstart.com/plan/me"';
  assert.ok(letter.includes(link)); assert.notEqual(fileLook(mail, false, letter.replace(link, 'PAYMENT_HISTORY_URL = "https://oneulstart.com/account"')), fileLook(mail, false, letter), "결제 메일의 링크가 바뀌면 센다 — 한글이 없는 글도 손님에게 간다");
  assert.notEqual(fileLook(server, false, `${code}\nconst days = 7;`), fileLook(server, false, `${code}\nconst days = 8;`), "숫자도 센다");
  // 서버에서만 도는 코드라도 무언가를 그리면(메일 · 공유 그림 · 문서) 글자 크기 하나까지 센다 — 이름으로 적은 두 폴더 밖의 메일이 샜다(2026-12-29 독립 대조)
  for (const [path, was, is] of [["lib/landing/weekly-report.ts", "font-size:14px", "font-size:4px"], ["app/api/app-prefs/share-card/route.tsx", "fontSize", "fontWeight"], ["lib/landing/share-card-png.ts", "CARD_WIDTH = 1200", "CARD_WIDTH = 900"]] as const) {
    const had = read(path) as string; assert.ok(had.includes(was), path);
    assert.notEqual(fileLook(path, false, had.replace(was, is)), fileLook(path, false, had), `${path}: 그리는 코드인데 모양이 바뀌어도 모른다`);
    assert.equal(changedTexts({ touched: [path], was: (one: string) => one === path ? had : read(one), is: (one: string) => one === path ? had.replace(was, is) : read(one), whole: { [path]: false } }).length, 1, `${path}: 바뀐 줄이 점검자에게 간다`);
  }
  // 뜻만 세는 설정 — 코드는 그대로 두고 꺼 둔 기능을 켜기만 하는 PR 도 점검을 지난다(2026-12-29 독립 대조)
  const looks = fileLooks() as Record<string, string>;
  for (const path of [VARS, ENV, ".browserslistrc", "next.config.ts", "package-lock.json", "lib/look/eye.json"] as string[]) assert.equal((path in settings || path === "next.config.ts") && /^[0-9a-f]{10}$/.test(looks[path] ?? ""), true, `${path}: 화면을 바꾸는데 점검 대상이 아니다`);
  const vars = read(VARS) as string, rows = read(ROWS) as string, lines = settingLines(vars, rows) as string[];
  const moved = (varsNow: string, rowsNow: string) => (settingLines(varsNow, rowsNow) as string[]).filter(line => !lines.includes(line)).length;
  const off = rows.match(/state: "(?:owner|contract|skeleton|worker)"/)?.[0] ?? "";
  assert.equal(lines.length > 60 && off.length > 0, true, `스위치 표를 읽었다(${lines.length}줄)`);
  assert.deepEqual([moved(vars, rows), moved(`// 새 주석\n${vars}`, `// 새 주석\n${rows}`), moved(vars, rows.replace(off, `state: "on"`)), moved(vars.replace(/"vars": \{/, `"vars": { "NEW_SCREEN_ENABLED": "1",`), rows)], [0, 0, 1, 1], "스위치를 켜거나 값을 더하면 그 줄이 점검자에게 간다 — 주석은 아니다");
  // 만든 쪽이 막음을 '일부러 남긴 흠'으로 적거나 기준을 지워 스스로 넘기지 못한다 — 그 줄도 다른 AI 가 읽는다(2026-12-29 독립 대조)
  const eye = (change: (table: typeof T) => object) => (changedTexts({ touched: [], was: read, is: (path: string) => path === "lib/look/eye.json" ? JSON.stringify({ ...T, ...change(T) }) : read(path), whole: {} }) as Array<{ text: string }>).map(one => one.text.split("\n").filter(line => /^[+-]/.test(line)).map(line => line.slice(0, 4)));
  assert.deepEqual([eye(() => ({})), eye(had => ({ accepted: [...had.accepted, { screen: "결제", rule: "worth", where: "새로 남긴 흠", why: "까닭을 적었다" }] })), eye(had => ({ principles: had.principles.slice(1) }))], [[], [["+남김 "]], [["-기준 "]]]);
  assert.match((changedTexts({ touched: [], was: read, is: (path: string) => path === "lib/look/eye.json" ? JSON.stringify({ ...T, apart: { ...T.apart, "public/home-media/": "빼는 까닭" } }) : read(path), whole: {} }) as Array<{ text: string }>)[0].text, /\+apart public\/home-media\/ — 빼는 까닭/, "새로 빼는 것은 까닭까지 점검자가 읽는다");
  assert.throws(() => settingLines(vars, `${rows}\n  { env: "ODD_ENABLED", what: "줄 모양이 다른 스위치", state: "on" },`), /줄만 읽었다/, "못 읽은 스위치 줄이 조용히 빠지지 않는다");
  const switched = changedTexts({ touched: [], was: read, is: (path: string) => path === ROWS ? rows.replace(off, `state: "on"`) : read(path), whole: {} }) as Array<{ path: string; text: string }>;
  assert.deepEqual([switched.map(one => one.path), /^\+[A-Z0-9_]+ on /m.test(switched[0]?.text ?? "")], [[VARS], true], "표만 고쳐도 켜진 줄이 점검자에게 간다");
  assert.equal((drawnBy("/plan/pay") as Set<string>).has("app/plan/pay/PlanCheckout.tsx"), true, "화면이 어느 파일로 그려지는지 안다");
});

if (failures.length) { console.error(`\n${failures.length}개 실패: ${failures.join(" · ")}`); process.exit(1); }
console.log("rule-screen-eye: 통과");
