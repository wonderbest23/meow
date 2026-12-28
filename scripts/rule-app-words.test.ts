import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import ts from "typescript";

/*
 * 화면에 쓰는 말(lib/look/words.json) — 2026-12-28 사장님 "시작.들어있는것 이런 단어가 넌 맞다고생각하니? 난 한국어플중에 저런 형태로 설명되어있는걸 본적이없어" · "저부분만 고치지말고 전체적으로".
 * 손님 화면(app 의 page · layout)에서 불러 쓰는 모든 파일의 한국어를 문법 나무로 읽는다. 주석과 정규식은 글이 아니다.
 *   가 이름에 풀어 쓴 말이 없다        꾸미는 말 + 것/곳/날/점/데/때 (들어 있는 것 → 제공 항목)
 *     (말하듯 지은 제목도 — 이런 사업이에요 → 사업 소개)
 *   나 앱에서 안 쓰는 낱말이 없다      표의 never
 *   다 상품 표의 줄 이름은 표의 말만    결제 화면
 *   라 빼 둔 글은 정말 화면 글이 아니다  까닭 한 줄이 있고, 화면(tsx)은 뺄 수 없다. 쓸모없어진 줄도 남기지 않는다
 *   마 이름은 잰 명사로만 짓거나 대장에 있다   화면의 모든 이름이 잰 표(lib/measured/ko-labels.json — 한국 앱 · 서비스 두 곳 이상)의 명사만으로 되어 있거나, 통째로 이름 대장(lib/look/names.json)에 있다
 *     대장에는 지금 화면에 있는 이름만 둔다 — 화면에서 바꾼 옛 이름은 대장에서도 지워져 다시 쓰면 막힌다(2026-12-29 점검: 옛 이름을 되돌려 넣으면 135줄 가운데 80줄이 지나갔다)
 *   사 기능 · 화면 · 설정의 이름은 문장이 아니다   화면 제목과 표(named.tables)의 이름 — 얼마나 맡기실래요 → 자동 처리 범위
 *   아 글이 부르는 화면 이름은 화면에 있다   "‘문의 · 문제 알리기’에 적어 주세요" — 이름을 바꾸고 안내 글을 안 고치면 막힌다
 *   바 잰 표가 살아 있다              서비스 수 · 이름표 수 · 풀어 쓴 이름의 수가 표와 맞고, 풀이말 표의 말이 잰 표에 있다
 * 막히면 먼저 잰 표의 명사로 다시 짓는다. 그래도 그 이름이어야 하면 실제 서비스 두 곳 이상의 화면에서 확인하고 names.json added 에 이름과 근거를 적는다.
 * 화면에서 이름을 지웠으면 `node --import tsx scripts/rule-app-words.test.ts --prune` 이 대장의 빈 줄을 지운다(더하지는 못한다).
 */
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const T = JSON.parse(read("lib/look/words.json")), MEASURED = JSON.parse(read("lib/measured/ko-labels.json"));
const failures: string[] = [];
/** 처음 훑어본 이름의 수 — 줄이기만 한다 */
const FIRST = 2792;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.slice(0, Number(process.env.WORDS_MAX ?? 3000)) : String(error)}`); } }

/** 손님에게 글이 가는 문 — 화면과 길(app/api — 오류 글 · 문자 · 메일). 개발용 화면과 운영자 화면은 뺀다(제작 처리함은 본다) */
const pages = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? (entry.name === "dev" || (dir === "app/admin" && entry.name !== "makes") || `${dir}/${entry.name}` === "app/api/admin" ? [] : pages(`${dir}/${entry.name}`)) : /^(?:page|layout|error|not-found|loading)\.tsx$|^route\.ts$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
const file = (path: string) => [path, `${path}.tsx`, `${path}.ts`, `${path}/index.tsx`, `${path}/index.ts`].find(one => existsSync(join(root, one)) && statSync(join(root, one)).isFile()) ?? null;
/** 화면에서 불러 쓰는 파일 — 다른 나라 말 표는 한국어가 아니다 */
function reached(): string[] {
  const got = new Set<string>(), queue = [...pages("app"), ...(T.also.files as string[])], data = new Set<string>();
  while (queue.length) {
    const path = queue.pop()!;
    if (got.has(path) || !/\.tsx?$/.test(path)) continue;
    got.add(path);
    for (const [, from] of read(path).matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["']([^"']+)["']/g)) {
      const next = from!.startsWith("@/") ? file(from!.slice(2)) : from!.startsWith(".") ? file(normalize(join(dirname(path), from!))) : null;
      if (next) queue.push(next);
      if (/\.json$/.test(from!)) data.add(from!.startsWith("@/") ? from!.slice(2) : normalize(join(dirname(path), from!)));
    }
  }
  // 자료 파일(JSON)에 든 화면 글도 본다 — 규칙표와 잰 표는 뺀다
  return [...got, ...data].filter(path => !/i18n\/messages\/(?:en|ja|zh|vi)\.ts$|^lib\/(?:look|measured|rules)\//.test(path)).sort();
}
type Text = { path: string; line: number; text: string; label: boolean };
const LABEL = T.labels as { short: number; tags: string[]; calls: string[]; props: string[]; content: Record<string, string> };
/** 이름표 값인가 — title · label, "people_level.title" 처럼 점 뒤에 붙은 것도 */
const isProp = (key: string) => LABEL.props.includes(key.replace(/["']/g, "").split(".").at(-1)!);
/** 문장 — 요 · 다 · 죠 · 까로 끝난다('확인 필요 · 요금 개요'는 이름이다) */
const sentence = (text: string) => /(?:요|다|죠|까)[.?!…]*$/.test(text) && !/(?:필요|중요|주요|개요|수요|소요)[.?!…]*$/.test(text);
/** 이름 자리 — 버튼 · 표의 머리 · 제목 · 칸 이름, 그리고 label · title 같은 이름표 값(말 표 ko.ts 는 모두) */
function isLabel(node: ts.Node, everything: boolean): boolean {
  let up = node.parent;
  while (up && (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up) || ts.isBinaryExpression(up))) up = up.parent;
  if (!up) return false;
  if (ts.isPropertyAssignment(up)) return everything || isProp(up.name.getText());
  if (ts.isCallExpression(up)) return LABEL.calls.includes(up.expression.getText()) && up.arguments[0] === node; // 제목을 받아 그리는 함수
  if (ts.isJsxAttribute(up)) return LABEL.props.includes(up.name.getText());
  return ts.isJsxElement(up) && [up, up.parent].some(one => ts.isJsxElement(one) && LABEL.tags.includes(one.openingElement.tagName.getText()));
}
/** 자료 파일에서 설명 · 근거를 적는 칸(화면에 나가지 않는다) */
const NOTE = new RegExp(T.data.notes as string);
function dataTexts(path: string): Text[] {
  const out: Text[] = [];
  const see = (value: unknown, at: string) => {
    if (typeof value === "string") { if (/[가-힣]/.test(value)) out.push({ path, line: 1, text: value.replace(/\s+/g, " ").trim(), label: isProp(at) }); }
    else if (Array.isArray(value)) value.forEach(inner => see(inner, at));
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) if (!NOTE.test(key)) see(inner, key);
  };
  see(JSON.parse(read(path)), "");
  return out;
}
function texts(path: string): Text[] {
  if (path.endsWith(".json")) return dataTexts(path);
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), out: Text[] = [];
  const see = (node: ts.Node) => {
    const text = ts.isJsxText(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map(span => `{}${span.literal.text}`).join("") : "";
    if (/[가-힣]/.test(text)) out.push({ path, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.replace(/\s+/g, " ").trim(), label: isLabel(node, path.endsWith("messages/ko.ts")) });
    ts.forEachChild(node, see);
  };
  see(source);
  return out;
}
/** 화면에 안 나오는 글 — 파일 하나를 통째로(값이 글) 또는 그 파일의 몇 줄만(값이 { why, only }) */
type Hidden = string | { why: string; only: string[] };
const files = reached(), hidden = T.notShown as Record<string, Hidden>;
const whyOf = (one: Hidden) => (typeof one === "string" ? one : one.why);
const every = files.flatMap(texts);
const all = every.filter(({ path, text }) => { const off = hidden[path]; return !off || (typeof off !== "string" && !off.only.some(part => text.includes(part))); });
/** 이름이 아니라 내용(법령 · 업종 · 예시 사업)인 파일 */
const content = (path: string) => Object.keys(LABEL.content).some(from => path.startsWith(from));
const bare = (text: string) => text.replace(/\{\}/g, "");
/** 화면의 이름 — 이름 자리의 글과, 화면(tsx)에 그냥 놓인 짧은 글(span · dd · [이름, 값] 줄). 문장은 규칙 가 · 나 · 사가 본다 */
const labels = all.filter(({ path, text, label }) => !content(path) && !sentence(text) && /[가-힣]/.test(text) && !/\(\?|\[가-힣|\\s/.test(text) && (label || (path.endsWith(".tsx") && bare(text).length <= LABEL.short)));
const show = (list: Array<Text & { why: string }>) => list.map(one => `${one.path}:${one.line} ‘${one.text.slice(0, 60)}’ — ${one.why}`).join("\n     ");

const jong = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return code >= 0 && code < 11172 ? code % 28 : -1; };
/** 꾸미는 말 — 받침이 ㄴ · ㄹ 이거나 는 · 은 · 던 으로 끝난다 */
const modifies = (word: string) => [4, 8].includes(jong(word)) || /[는은던]$/.test(word);
const C = T.coined, keep = C.keep as string[];
function coined(name: string): boolean {
  const words = name.replace(/\s*[:：]$/, "").split(/\s+/), tail = words.at(-1)!, before = words.at(-2);
  if (!before || !modifies(before) || keep.some(one => name === one || name.endsWith(` ${one}`))) return false;
  return ((C.tails as string[]).includes(tail) && words.length <= C.words) || (tail === C.when.tail && words.length <= C.when.words);
}
/** 한 줄에 이름이 여럿이면(가격 · 파는 곳 · 홍보) 하나씩 본다 */
const names = (text: string) => text.split(/\s·\s|[()|]|\s[—-]\s|,\s/).map(part => part.replace(/\{\}.*$/, "").trim()).filter(Boolean);

rule("읽을 글이 있다", () => { assert.equal(files.length > 300 && all.length > 5000, true, `파일 ${files.length} · 글 ${all.length}`); });

rule("가 이름에 풀어 쓴 말이 없다", () => {
  const off = all.filter(one => one.text.length <= 60).flatMap(one => names(one.text).filter(coined).map(name => ({ ...one, why: `‘${name}’을 명사로` })));
  // 제목 · 항목 이름은 가리키는 말이나 말하는 사람으로 시작하지 않는다(버튼 '이대로 …' · '이 글 …'은 괜찮다)
  const said = new RegExp(`^(?:${(C.said.starts as string[]).join("|")}) `);
  for (const one of all) if (one.label && !content(one.path) && said.test(one.text)) off.push({ ...one, why: "말하듯 지은 이름을 명사로" });
  // 글 속의 이름표 — "모으는 것: 이름 · 휴대폰"처럼 쌍점 앞에 풀어 쓴 말
  const inline = new RegExp(`(?:^|[^가-힣])([가-힣]*(?:는|은|을|던|한|할|된|될|갈|올|볼|줄|낼) (?:${(C.inline.tails as string[]).join("|")})):`, "g");
  for (const one of all) for (const [, name] of one.text.matchAll(inline)) if (!keep.includes(name!) && !off.some(had => had.path === one.path && had.line === one.line)) off.push({ ...one, why: `글 속 이름표 ‘${name}:’을 명사로` });
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
});

rule("나 앱에서 안 쓰는 낱말이 없다", () => {
  const never = (T.never as Array<{ word: string; say: string }>).map(({ word, say }) => ({ word: new RegExp(word), say }));
  const off = all.flatMap(one => never.flatMap(({ word, say }) => { const hit = word.exec(one.text); return hit ? [{ ...one, text: one.text.slice(Math.max(0, hit.index - 20)), why: `‘${hit[0].trim()}’ 대신 ${say}` }] : []; }));
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
});

rule("다 상품 표의 줄 이름은 표의 말만", () => {
  const source = ts.createSourceFile("PlanCheckout.tsx", read("app/plan/pay/PlanCheckout.tsx"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), rows: string[] = [];
  const see = (node: ts.Node) => {
    if (ts.isArrayLiteralExpression(node)) { const [head, value, ...more] = node.elements; if (head && value && !more.length && ts.isStringLiteral(head) && /[가-힣]/.test(head.text)) rows.push(head.text); }
    ts.forEachChild(node, see);
  };
  see(source);
  assert.equal(rows.length >= 8, true, `읽은 줄 ${rows.length}개`);
  const off = rows.filter(name => !(T.product.rows as string[]).includes(name));
  assert.equal(off.length, 0, `lib/look/words.json product.rows 에 없는 줄 이름 — ${off.join(" · ")}`);
});

rule("라 빼 둔 글은 정말 화면 글이 아니다", () => {
  for (const [path, off] of Object.entries(hidden)) {
    assert.equal(files.includes(path), true, `${path}: 손님에게 가는 파일이 아니다 — 줄을 지운다`);
    assert.equal(whyOf(off).length >= 8, true, `${path}: 까닭이 없다`);
    assert.equal(path.endsWith(".tsx") && typeof off === "string", false, `${path}: 화면은 통째로 뺄 수 없다`);
    if (typeof off !== "string") for (const part of off.only) assert.equal(every.some(one => one.path === path && one.text.includes(part)), true, `${path}: ‘${part}’ 글이 이제 없다 — 줄을 지운다`);
  }
});

const SERVICES = new Set((MEASURED.services as Array<{ name: string }>).map(one => one.name));
const measured = new Set(Object.values(MEASURED.words as Record<string, string>).join(" ").split(" "));
const forms = new Set((T.forms.words as string).split(" ")), own = T.ours.names as Record<string, string>;
const glue = new Set((T.glue.words as string).split(" ")), tails = new RegExp(`(?:${(T.glue.tails as string).split(" ").join("|")})$`);
const noun = (word: string) => (measured.has(word) && !forms.has(word)) || word in own;
/** 잰 명사 하나거나, 잰 명사에 '하기 · 됨'을 붙인 말, 잰 명사 둘(두 글자부터)을 붙인 말, '내 · 새 · 중' 같은 이음말 */
const fine = (word: string) => noun(word) || glue.has(word) || (tails.test(word) && word.replace(tails, "").length > 1 && noun(word.replace(tails, ""))) || [...word].some((_, i) => i > 1 && word.length - i > 1 && noun(word.slice(0, i)) && noun(word.slice(i)));
const unit = new RegExp(`(?:\\d|\\{\\})\\s?(?:${(T.units.words as string).split(" ").sort((a, b) => b.length - a.length).join("|")})(?![가-힣])`, "g");
const odd = (text: string) => (text.replace(unit, " ").match(/[가-힣]+/g) ?? []).filter(word => !fine(word));
/** 이름 대장 — first 는 2026-12-29 에 하나씩 훑어본 이름(늘릴 수 없다), added 는 그 뒤 더한 이름과 근거 */
type Book = { _: string; max: number; first: string[]; added: Record<string, string> };
const BOOK = "lib/look/names.json", book = JSON.parse(read(BOOK)) as Book;

rule("마 이름은 잰 명사로만 짓거나 대장에 있다", () => {
  assert.equal(labels.length > 5000, true, `이름 ${labels.length}개`);
  const need = new Map(labels.filter(one => odd(one.text).length > 0).map(one => [one.text, one]));
  if (process.argv.includes("--prune")) {
    book.first = book.first.filter(name => need.has(name)); book.max = book.first.length;
    book.added = Object.fromEntries(Object.entries(book.added).filter(([name]) => need.has(name)));
    writeFileSync(join(root, BOOK), `${JSON.stringify(book, null, 1)}\n`);
  }
  const listed = new Set([...book.first, ...Object.keys(book.added)]);
  const off = [...need.values()].filter(one => !listed.has(one.text)).map(one => ({ ...one, why: `‘${odd(one.text).join(" · ")}’ — 잰 명사가 아니다. 잰 표의 말로 다시 짓거나, 두 곳 이상에서 이 이름을 확인하고 ${BOOK} added 에 근거를 적는다` }));
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
  const gone = [...listed].filter(name => !need.has(name));
  assert.equal(gone.length, 0, `화면에 이제 없는 이름 ${gone.length}개가 대장에 있다(옛 이름이 돌아오는 길) — --prune 으로 지운다: ${gone.slice(0, 20).join(" / ")}`);
  assert.equal(book.first.length <= book.max && book.max <= FIRST, true, `처음 훑어본 이름은 늘리지 않는다(${book.first.length} / ${FIRST}) — 새 이름은 added 에 근거와 함께`);
  for (const [name, why] of Object.entries(book.added)) assert.equal(new Set(why.split(" · ").filter(from => SERVICES.has(from))).size >= 2, true, `${name}: 잰 서비스(ko-labels.json services) 두 곳의 이름을 적는다`);
});

/** 이름표 — 화면 제목(metadata title)과 표에 적은 파일의 이름 값 */
function namesOf(): Text[] {
  const out: Text[] = [], N = T.named as { tables: Record<string, string[]> };
  for (const path of new Set([...files.filter(one => /^app\/.*\/?(?:page|layout)\.tsx$/.test(one)), ...Object.keys(N.tables)])) {
    const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), keys = N.tables[path];
    const see = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer) && /[가-힣]/.test(node.initializer.text)) {
        const key = node.name.getText().replace(/["']/g, ""), text = node.initializer.text;
        if (!/\.(?:now|line)$/.test(key) && (keys ? keys.some(one => (one.endsWith("*") ? key.startsWith(one.slice(0, -1)) : key === one)) : key === "title" && / [|·] 오늘창업$/.test(text))) out.push({ path, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: text.replace(/ [|·] 오늘창업$/, ""), label: true });
      }
      ts.forEachChild(node, see);
    };
    see(source);
  }
  return out;
}
rule("사 기능 · 화면 · 설정의 이름은 문장이 아니다", () => {
  const got = namesOf(), N = T.named as { tables: Record<string, string[]>; keep: Record<string, string> };
  for (const [name, why] of Object.entries(N.keep)) assert.equal(got.some(one => one.text === name) && why.length >= 8, true, `keep ‘${name}’: 이제 없는 이름이거나 까닭이 없다 — 줄을 지운다`);
  for (const path of Object.keys(N.tables)) assert.equal(got.some(one => one.path === path), true, `${path}: 읽은 이름이 없다 — 표의 줄을 고친다`);
  assert.equal(got.length > 180, true, `이름 ${got.length}개`);
  const off = got.filter(one => !(one.text in N.keep)).flatMap(one => {
    const last = one.text.match(/[가-힣]+/g)!.at(-1)!;
    if (/(?:요|다|죠|까)[.?!]?$/.test(one.text)) return [{ ...one, why: "문장으로 지은 이름을 명사로" }];
    return /기$/.test(last) && !measured.has(last) ? [{ ...one, why: `‘${last}’ — 이름으로 쓰는 앱을 못 봤다. 명사로(관리 · 작성 · 준비 · 등록 …)` }] : [];
  });
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
});

rule("아 글이 부르는 화면 이름은 화면에 있다", () => {
  const outside = T.quoted.outside as Record<string, string>, shown = all.filter(one => !sentence(one.text)).map(one => one.text).join("\n"), called = new Set<string>();
  const off = all.filter(one => sentence(one.text)).flatMap(one => [...one.text.matchAll(/‘([^’{}]{2,24})’/g)].flatMap(([, name]) => /[가-힣]/.test(name!) ? name!.split(/\s*[›→]\s*/) : []).filter(name => {
    const lost = !shown.includes(name) && !sentence(name) && !name.startsWith("~"); if (lost) called.add(name);
    return lost && !(name in outside);
  }).map(name => ({ ...one, why: `화면에 ‘${name}’이 없다 — 지금 이름으로` })));
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
  for (const [name, why] of Object.entries(outside)) assert.equal(called.has(name) && why.length >= 8, true, `quoted ‘${name}’: 이제 안 부르는 이름이거나 까닭이 없다 — 줄을 지운다`);
});

rule("바 잰 표가 살아 있다", () => {
  const services = MEASURED.services as Array<{ name: string; from: string[]; labels: number }>;
  assert.equal(services.reduce((sum, one) => sum + one.labels, 0), MEASURED.labels, "이름표 합");
  assert.equal(services.length >= 30 && services.every(one => one.from.length > 0), true, `서비스 ${services.length}곳`);
  assert.equal((MEASURED.coined as string[]).length < services.length / 10, true, "풀어 쓴 이름은 실제 서비스에 거의 없다 — 규칙 가의 근거");
  for (const { word } of T.never as Array<{ word: string }>) assert.equal([...measured].some(one => new RegExp(word).test(one)), false, `막은 말 ${word} 이 잰 표에 있다`);
  const twice = Object.keys(own).filter(word => measured.has(word));
  assert.equal(twice.length, 0, `이미 잰 말 — ${twice.join(" ")}`);
  for (const [word, why] of Object.entries(own)) assert.equal(why.length >= 8, true, `${word}: 근거 한 줄`);
  const loose = [...forms].filter(word => !measured.has(word));
  assert.equal(loose.length, 0, `잰 표에 없는 풀이말 — ${loose.join(" ")}`);
  for (const [from, why] of Object.entries(LABEL.content)) assert.equal(files.some(path => path.startsWith(from)) && why.length >= 5, true, `content ${from}: 화면이 안 쓰는 파일이거나 까닭이 없다`);
  assert.equal(Object.keys(LABEL.content).some(from => files.some(path => path.startsWith(from) && path.endsWith(".tsx"))), false, "화면(tsx)은 내용이라고 뺄 수 없다");
});

if (failures.length) { console.error(`rule-app-words: ${failures.length}개 실패 — ${failures.join(" · ")}`); process.exit(1); }
console.log("rule-app-words: ok");
