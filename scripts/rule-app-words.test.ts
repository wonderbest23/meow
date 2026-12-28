import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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
 *   마 짧은 이름은 잰 말로만 짓는다    버튼 · 항목 이름의 낱말이 잰 표(lib/measured/ko-labels.json — 한국 앱 · 서비스 두 곳 이상)나 훑어본 표(words.json ours)에 있다
 *   사 기능 · 화면 · 설정의 이름은 문장이 아니다   화면 제목과 표(named.tables)의 이름 — 얼마나 맡기실래요 → 자동 처리 범위
 *   바 잰 표가 살아 있다              서비스 수 · 이름표 수 · 풀어 쓴 이름의 수가 표와 맞고, 훑어본 표에 잰 말이 겹치지 않는다
 * 새 말을 쓰고 싶으면 실제 서비스 두 곳 이상의 화면에서 그 말을 확인하고 words.json ours.added 에 근거와 함께 적는다. 못 찾으면 그 말을 쓰지 않는다.
 */
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const T = JSON.parse(read("lib/look/words.json")), MEASURED = JSON.parse(read("lib/measured/ko-labels.json"));
const failures: string[] = [];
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
const LABEL = T.labels as { max: number; from: string[]; tags: string[]; calls: string[]; props: string[] };
/** 이름 자리 — 버튼 · 표의 머리 · 제목 · 칸 이름, 그리고 label · title 같은 이름표 값(말 표 ko.ts 는 모두) */
function isLabel(node: ts.Node, everything: boolean): boolean {
  let up = node.parent;
  while (up && (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up) || ts.isBinaryExpression(up))) up = up.parent;
  if (!up) return false;
  if (ts.isPropertyAssignment(up)) return everything || LABEL.props.includes(up.name.getText().replace(/["']/g, ""));
  if (ts.isCallExpression(up)) return LABEL.calls.includes(up.expression.getText()) && up.arguments[0] === node; // 제목을 받아 그리는 함수
  if (ts.isJsxAttribute(up)) return LABEL.props.includes(up.name.getText());
  return ts.isJsxElement(up) && [up, up.parent].some(one => ts.isJsxElement(one) && LABEL.tags.includes(one.openingElement.tagName.getText()));
}
/** 자료 파일에서 설명 · 근거를 적는 칸(화면에 나가지 않는다) */
const NOTE = new RegExp(T.data.notes as string);
function dataTexts(path: string): Text[] {
  const out: Text[] = [];
  const see = (value: unknown) => {
    if (typeof value === "string") { if (/[가-힣]/.test(value)) out.push({ path, line: 1, text: value.replace(/\s+/g, " ").trim(), label: false }); }
    else if (Array.isArray(value)) value.forEach(see);
    else if (value && typeof value === "object") for (const [key, inner] of Object.entries(value)) if (!NOTE.test(key)) see(inner);
  };
  see(JSON.parse(read(path)));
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
  for (const one of all) if (one.label && LABEL.from.some(from => one.path.startsWith(from)) && said.test(one.text)) off.push({ ...one, why: "말하듯 지은 이름을 명사로" });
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

const measured = new Set(Object.values(MEASURED.words as Record<string, string>).join(" ").split(" "));
const O = T.ours as { names: Record<string, string>; words: Record<string, string>; added: Record<string, string> };
const ownWords = [...Object.keys(O.names), ...Object.values(O.words).join(" ").split(" "), ...Object.keys(O.added)].filter(Boolean);
const vocabulary = new Set([...measured, ...ownWords]);
const memo = new Map<string, boolean>();
/** 아는 말 — 그대로 있거나, 조사 · '하기' 를 떼면 있거나, 아는 말 둘을 붙인 말 */
function known(word: string): boolean {
  const seen = memo.get(word);
  if (seen !== undefined) return seen;
  memo.set(word, false);
  const cut = [/(?:으로|에서|에게|까지|부터|처럼|보다|이나|하고|별로|을|를|이|가|은|는|의|에|로|와|과|도|만|나|들|별|님)$/, /(?:하기|하는|하세요|해요|했어요|하고|하지|할|한|됨|된|되는|돼요|됐어요|중|함|받기|요)$/].map(tail => word.replace(tail, ""));
  const ok = word.length === 1 || vocabulary.has(word) || (cut[0] !== word && cut[0]!.length > 0 && known(cut[0]!)) || (cut[1] !== word && cut[1]!.length > 1 && known(cut[1]!))
    || (word.length > 3 && [...word].some((_, i) => i > 1 && i < word.length - 1 && vocabulary.has(word.slice(0, i)) && known(word.slice(i))));
  memo.set(word, ok);
  return ok;
}
const labels = all.filter(({ path, text, label }) => label && text.replace(/\{\}/g, "").length <= LABEL.max && LABEL.from.some(from => path.startsWith(from)) && !/(?:요|다|죠|까)[.?!]?$/.test(text));

rule("마 짧은 이름은 잰 말로만 짓는다", () => {
  assert.equal(labels.length > 1500, true, `이름 ${labels.length}개`);
  const off = labels.flatMap(one => (one.text.match(/[가-힣]+/g) ?? []).filter(word => !known(word)).map(word => ({ ...one, why: `‘${word}’ — 한국 앱 · 서비스에서 못 본 말. 잰 표에 있는 말로 바꾸거나, 두 곳 이상에서 확인하고 words.json ours.added 에 근거를 적는다` })));
  assert.equal(off.length, 0, `${off.length}곳\n     ${show(off)}`);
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

rule("바 잰 표가 살아 있다", () => {
  const services = MEASURED.services as Array<{ name: string; from: string[]; labels: number }>;
  assert.equal(services.reduce((sum, one) => sum + one.labels, 0), MEASURED.labels, "이름표 합");
  assert.equal(services.length >= 30 && services.every(one => one.from.length > 0), true, `서비스 ${services.length}곳`);
  assert.equal((MEASURED.coined as string[]).length < services.length / 10, true, "풀어 쓴 이름은 실제 서비스에 거의 없다 — 규칙 가의 근거");
  for (const { word } of T.never as Array<{ word: string }>) assert.equal([...measured].some(one => new RegExp(word).test(one)), false, `막은 말 ${word} 이 잰 표에 있다`);
  const twice = ownWords.filter((word, index) => measured.has(word) || ownWords.indexOf(word) !== index);
  assert.equal(twice.length, 0, `이미 잰 말이거나 두 번 적힌 말 — ${twice.join(" ")}`);
  for (const [word, why] of [...Object.entries(O.names), ...Object.entries(O.added)]) assert.equal(why.length >= 8, true, `${word}: 근거 한 줄`);
});

if (failures.length) { console.error(`rule-app-words: ${failures.length}개 실패 — ${failures.join(" · ")}`); process.exit(1); }
console.log("rule-app-words: ok");
