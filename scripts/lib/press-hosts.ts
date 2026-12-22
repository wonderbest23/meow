import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import ts from "typescript";

/*
 * 누르는 것에 닿는 CSS 규칙 가리기 — 규칙 시험 scripts/rule-press-feel.test.ts 11 이 쓴다
 * (2026-12-22 다른 모델 대조: 공통 단추의 제 transition 이 전역 누름의 transition 을 덮어, 누르면 뚝 줄었다).
 *
 * 전역 누름(app/globals.css)은 무게 0 인 :where(…) 규칙이라, 그 요소에 걸리는 어느 규칙이든 transition 을 적으면 전역의 'transition: scale …' 이 통째로 덮인다
 * (CSS 는 transition 목록에 덧붙이지 못한다) — scale 을 함께 적지 않으면 누를 때 뚝 줄어든다.
 * CSS 만 봐서는 클래스가 단추에 붙는지 알 수 없어, 쓰는 쪽(TS · TSX)을 타입스크립트 파서로 읽어 가린다. 모르면 '누르는 것'으로 본다(닫힌 쪽으로):
 *   누르는 것이 아님 = 꾸밈 요소(::before 등) · 선택자에 누르지 않는 태그가 적힘(div · span …) · 그 클래스가 쓰인 곳이 모두 '누르지 않는 태그의 className' 임이 보임
 *   그 밖은 모두 누르는 것 — 누르는 태그에 붙음 · 우리 부품(<AppButton> · <Link>)에 넘김 · 변수에 담아 씀 · 모듈을 통째로 넘김 · 계산된 이름 · 쓰는 곳을 못 찾음 · role 이 계산됨 · {...펼침}이 있는 태그
 * 못 보는 것(화면 규칙 scripts/ui-rules.d/press-feel-spacing.mjs ⑦ 이 진짜 요소의 계산된 transition 으로 잰다):
 *   태그만 적은 선택자(.줄 > div)가 {...펼침}으로 role 을 받은 요소를 고르는 경우 · style 속성으로 적은 transition
 */

export type CssRule = { selectors: string[]; body: string; media: string[]; line: number };

export const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (found) => found.replace(/[^\n]/g, " "));

/** 맨 바깥(괄호 밖)에서만 나눈다 */
export function splitTop(text: string, separator = ","): string[] {
  const parts: string[] = []; let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth--;
    else if (c === separator && depth === 0) { parts.push(text.slice(from, i).trim()); from = i + 1; }
  }
  parts.push(text.slice(from).trim());
  return parts.filter(Boolean);
}

/** CSS 글 → 규칙들(주석 없이). 묶는 @규칙(@media · @supports · @container · @layer · @scope)은 안쪽 규칙의 media 에 적어 주고, @keyframes · @font-face 는 건너뛴다 */
export function cssRules(css: string): CssRule[] {
  const text = bare(css), out: CssRule[] = [], stack: string[] = [];
  const close = (open: number) => { let depth = 0; for (let i = open; i < text.length; i++) { if (text[i] === "{") depth++; else if (text[i] === "}" && --depth === 0) return i; } return text.length; };
  let start = 0, line = 1, counted = 0;
  const lineAt = (at: number) => { for (; counted < at; counted++) if (text[counted] === "\n") line++; return line; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ";") { start = i + 1; continue; }
    if (c === "}") { stack.pop(); start = i + 1; continue; }
    if (c !== "{") continue;
    const raw = text.slice(start, i), head = raw.trim();
    if (/^@(?:media|supports|container|layer|scope)\b/.test(head)) { stack.push(head.replace(/\s+/g, " ")); start = i + 1; continue; }
    const end = close(i);
    if (!head.startsWith("@")) out.push({ selectors: splitTop(head.replace(/\s+/g, " ")), body: text.slice(i + 1, end), media: [...stack], line: lineAt(start + raw.length - raw.trimStart().length) });
    i = end; start = end + 1;
  }
  return out;
}

export const declOf = (body: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim() ?? "";

/** transition(또는 transition-property) 값이 scale 을 움직이는가 — 속성 이름을 안 적은 항목('.2s ease')은 전부(all) */
export function transitionMoves(value: string): { scale: boolean; none: boolean; items: string[] } {
  const plain = value.replace(/\s*!important\s*$/, "").trim(), items = splitTop(plain);
  if (plain === "none") return { scale: false, none: true, items };
  const named = (item: string) => item.split(/\s+/).find((word) => !/^[\d.+-]/.test(word) && !/^(?:var|calc|cubic-bezier|steps|linear)\(/.test(word) && !/^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|allow-discrete|normal)$/.test(word)) ?? "all";
  return { scale: items.some((item) => ["scale", "all"].includes(named(item))), none: false, items };
}

/** 선택자의 주인(맨 끝 덩어리) — 결합자(빈칸 · > · + · ~) 뒤 마지막 */
export function subjectOf(selector: string): string {
  let depth = 0, from = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === "(" || c === "[") depth++; else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && (c === " " || c === ">" || c === "+" || c === "~")) from = i + 1;
  }
  return selector.slice(from).trim();
}

type Facts = { pseudo: boolean; tag: string; classes: string[]; globals: string[]; role: string; groups: string[][] };
/** 주인 덩어리를 뜯는다 — 태그 · 클래스 · role · :is()/:where() 갈래 */
function facts(selector: string): Facts {
  const globals: string[] = [], groups: string[][] = [];
  // :global(…) 은 껍질만 벗기고 그 안 클래스를 전역 클래스로 적어 둔다(CSS 모듈)
  let rest = subjectOf(selector.replace(/:global\(([^()]*)\)/g, (_, inner: string) => { for (const hit of inner.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) globals.push(hit[1]!); return inner; }));
  for (;;) {
    const at = rest.search(/:(?:is|where|not|has|matches|-webkit-any)\(/);
    if (at < 0) break;
    const open = rest.indexOf("(", at); let depth = 0, end = open;
    for (; end < rest.length; end++) { if (rest[end] === "(") depth++; else if (rest[end] === ")" && --depth === 0) break; }
    const name = rest.slice(at + 1, open), inner = rest.slice(open + 1, end);
    if (name !== "not" && name !== "has") groups.push(splitTop(inner));
    rest = rest.slice(0, at) + rest.slice(end + 1);
  }
  const pseudo = /::[\w-]+|:(?:before|after|first-line|first-letter)(?![\w-])/.test(rest);
  const role = /\[role\s*=\s*["']?([\w-]+)["']?\s*\]/.exec(rest)?.[1] ?? "";
  const plain = rest.replace(/\[[^\]]*\]/g, "");
  return { pseudo, tag: /^([a-zA-Z][\w-]*)/.exec(plain)?.[1]?.toLowerCase() ?? "", classes: [...plain.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((hit) => hit[1]!), globals, role, groups };
}

/** 전역 누름 규칙이 고르는 것 — 태그 · role 값. 선택자에 읽는 법이 없는 꼴이 들어오면 멈춘다(여기도 함께 고친다) */
export function pressSet(globalsCss: string): { selector: string; tags: Set<string>; roles: Set<string> } {
  const selector = /@media \(hover: none\) and \(pointer: coarse\) \{\s*:where\(([^{]*?)\) \{/.exec(bare(globalsCss))?.[1] ?? "";
  const tags = new Set<string>(), roles = new Set<string>();
  for (const item of splitTop(selector)) {
    const role = /^\[role\s*=\s*"([\w-]+)"\]$/.exec(item)?.[1], tag = /^([a-z][a-z0-9]*)(?:\[[^\]]*\]|:has\([^)]*\))?$/.exec(item)?.[1];
    if (role) roles.add(role); else if (tag) tags.add(tag); else throw new Error(`전역 누름 선택자의 '${item}' 을 읽는 법이 없어요 — scripts/lib/press-hosts.ts pressSet 도 함께 고쳐요`);
  }
  return { selector, tags, roles };
}

/** className 이 붙은 태그 — role: "" 없음 · "?" 계산된 값 · 그 밖은 적힌 값. icon: 아이콘 묶음에서 온 부품(<svg> 를 그린다) */
export type Host = { tag: string; role: string; spread: boolean; icon: boolean };
type Parsed = {
  /** 불러온 이름 → CSS 경로 */
  cssIds: Map<string, string>;
  /** "CSS 경로#클래스" → 붙은 곳들(null = className 밖) */
  classUses: Map<string, (Host | null)[]>;
  /** CSS 경로 → 모듈을 통째로 쓴 자리 */
  whole: Map<string, string>;
  /** 글(문자열 · 템플릿 글 조각)과 그것이 놓인 곳 */
  strings: { text: string; host: Host | null }[];
  /** 누르는 role(또는 계산된 role)을 단 태그 */
  roleTags: Set<string>;
};

/** <svg> 를 그리는 아이콘 묶음 — 여기서 온 부품에 넘긴 className 은 svg 에 붙는다 */
const ICON_LIBS = new Set(["lucide-react"]);

function declaredNames(scope: ts.Node): Set<string> {
  const names = new Set<string>();
  const bind = (name: ts.BindingName) => { if (ts.isIdentifier(name)) names.add(name.text); else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bind(el.name); };
  const list = (decls: ts.VariableDeclarationList) => decls.declarations.forEach((decl) => bind(decl.name));
  if (ts.isFunctionLike(scope)) scope.parameters.forEach((param) => bind(param.name));
  if (ts.isCatchClause(scope) && scope.variableDeclaration) bind(scope.variableDeclaration.name);
  if ((ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope)) && scope.initializer && ts.isVariableDeclarationList(scope.initializer)) list(scope.initializer);
  const statements = ts.isBlock(scope) || ts.isModuleBlock(scope) || ts.isCaseClause(scope) || ts.isDefaultClause(scope) ? scope.statements : undefined;
  for (const statement of statements ?? []) {
    if (ts.isVariableStatement(statement)) list(statement.declarationList);
    else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) names.add(statement.name.text);
  }
  return names;
}

function parse(path: string, text: string, resolve: (from: string, spec: string) => string, roles: Set<string>): Parsed {
  const kind = /\.tsx$/.test(path) ? ts.ScriptKind.TSX : /\.jsx$/.test(path) ? ts.ScriptKind.JSX : /\.[cm]?js$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const out: Parsed = { cssIds: new Map(), classUses: new Map(), whole: new Map(), strings: [], roleTags: new Set() };
  const icons = new Set<string>(), scopes = new WeakMap<ts.Node, Set<string>>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.importClause) continue;
    const spec = statement.moduleSpecifier.text, clause = statement.importClause, bindings = clause.namedBindings;
    if (/\.css$/.test(spec)) {
      const css = resolve(path, spec);
      if (clause.name) out.cssIds.set(clause.name.text, css);
      if (bindings && ts.isNamespaceImport(bindings)) out.cssIds.set(bindings.name.text, css);
      if (bindings && ts.isNamedImports(bindings)) out.whole.set(css, `${path}: 클래스를 이름으로 골라 불러옴`);
    } else if (ICON_LIBS.has(spec) && bindings && ts.isNamedImports(bindings)) for (const el of bindings.elements) icons.add(el.name.text);
  }
  /** role 식이 낼 수 있는 값들 — 글 · 조건(a ? "x" : "y") · 없음(undefined · null)만으로 된 식이 아니면 null(모름) */
  const roleValues = (node: ts.Expression): string[] | null => {
    if (ts.isParenthesizedExpression(node)) return roleValues(node.expression);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined")) return [];
    if (ts.isConditionalExpression(node)) { const a = roleValues(node.whenTrue), b = roleValues(node.whenFalse); return a && b ? [...a, ...b] : null; }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return roleValues(node.right);
    return null;
  };
  const hostFacts = (el: ts.JsxOpeningLikeElement): Host => {
    const tag = el.tagName.getText(file); let role = "", spread = false;
    for (const attr of el.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) { spread = true; continue; }
      if (attr.name.getText(file) !== "role") continue;
      const init = attr.initializer, values = init && ts.isStringLiteral(init) ? [init.text] : init && ts.isJsxExpression(init) && init.expression ? roleValues(init.expression) : null;
      role = !values ? "?" : values.find((value) => roles.has(value)) ?? values[0] ?? "";
    }
    return { tag, role, spread, icon: icons.has(tag) };
  };
  /** 그 자리가 어느 태그의 className 안인가 — 가장 가까운 JSX 속성이 className 이 아니면(또는 속성 밖이면) null */
  const hostOf = (node: ts.Node): Host | null => {
    for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
      if (!ts.isJsxAttribute(at)) continue;
      return at.name.getText(file) === "className" ? hostFacts(at.parent.parent) : null;
    }
    return null;
  };
  /** 같은 이름의 지역 변수(안쪽 블록 · 함수 인자)가 가렸는가 */
  const shadowed = (node: ts.Identifier) => {
    for (let at: ts.Node | undefined = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
      let names = scopes.get(at);
      if (!names) scopes.set(at, names = declaredNames(at));
      if (names.has(node.text)) return true;
    }
    return false;
  };
  const use = (css: string, name: string, host: Host | null) => { const key = `${css}#${name}`; out.classUses.set(key, [...(out.classUses.get(key) ?? []), host]); };
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const host = hostFacts(node);
      if (/^[a-z]/.test(host.tag) && (host.role === "?" || roles.has(host.role))) out.roleTags.add(host.tag);
    }
    if (ts.isIdentifier(node) && out.cssIds.has(node.text)) {
      const css = out.cssIds.get(node.text)!, parent = node.parent;
      if (ts.isImportClause(parent) || ts.isNamespaceImport(parent)) { /* 불러오는 자리 */ }
      else if ((ts.isPropertyAccessExpression(parent) && parent.name === node) || (ts.isPropertyAssignment(parent) && parent.name === node) || (ts.isJsxAttribute(parent) && parent.name === node)) { /* 다른 것의 속성 이름 · 객체 열쇠 */ }
      else if (shadowed(node)) { /* 같은 이름의 지역 변수 */ }
      else if (ts.isPropertyAccessExpression(parent) && parent.expression === node) use(css, parent.name.text, hostOf(parent));
      else if (ts.isElementAccessExpression(parent) && parent.expression === node && ts.isStringLiteralLike(parent.argumentExpression)) use(css, parent.argumentExpression.text, hostOf(parent));
      else if (!out.whole.has(css)) out.whole.set(css, `${path}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}: '${node.text}' 를 통째로 넘기거나 계산된 이름으로 씀`);
    }
    const specifier = ts.isStringLiteral(node) && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent));
    if (!specifier && (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node))) out.strings.push({ text: node.text, host: hostOf(node) });
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

export type Sources = {
  /** 전역 클래스 낱말이 놓인 곳들 */
  wordHosts(name: string): (Host | null)[];
  /** 모듈 클래스가 붙은 곳들과, 모듈을 통째로 쓴 자리("" = 없음) */
  moduleHosts(cssPath: string, name: string): { hosts: (Host | null)[]; whole: string; imported: boolean };
  /** 다른 CSS 가 composes 로 끌어 쓰는 클래스("파일#이름") */
  composed: Set<string>;
  /** 누르는 role(또는 계산된 role)을 단 태그 */
  roleTags: Set<string>;
};

/** 소스(TS · TSX)와 CSS 글을 받아 '어느 클래스가 어디에 붙는가'를 물을 수 있게 한다 */
export function makeSources(code: { path: string; text: string }[], css: { path: string; text: string }[], roles: Set<string>): Sources {
  const resolve = (from: string, spec: string) => spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : "";
  const cache = new Map<string, Parsed>();
  const parsed = (file: { path: string; text: string }) => { let found = cache.get(file.path); if (!found) cache.set(file.path, found = parse(file.path, file.text, resolve, roles)); return found; };
  const composed = new Set<string>(), roleTags = new Set<string>(), importers = new Map<string, Parsed[]>();
  for (const file of css) for (const rule of cssRules(file.text)) {
    const found = declOf(rule.body, "composes");
    if (!found) continue;
    const from = /\sfrom\s+["']([^"']+)["']/.exec(found), target = from ? resolve(file.path, from[1]!) : file.path;
    for (const name of found.replace(/\sfrom\s.*$/, "").trim().split(/\s+/)) composed.add(`${target}#${name}`);
  }
  for (const file of code) {
    if (/\brole\s*=/.test(file.text)) for (const tag of parsed(file).roleTags) roleTags.add(tag);
    if (!/\.css["']/.test(file.text)) continue;
    const found = parsed(file);
    for (const path of new Set([...found.cssIds.values(), ...found.whole.keys()])) importers.set(path, [...(importers.get(path) ?? []), found]);
  }
  const words = new Map<string, (Host | null)[]>();
  return {
    composed, roleTags,
    wordHosts(name) {
      let found = words.get(name);
      if (found) return found;
      const word = new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
      found = code.filter((file) => file.text.includes(name)).flatMap((file) => parsed(file).strings.filter((entry) => word.test(entry.text)).map((entry) => entry.host));
      words.set(name, found);
      return found;
    },
    moduleHosts(cssPath, name) {
      const users = importers.get(cssPath) ?? [];
      return { imported: users.length > 0, hosts: users.flatMap((user) => user.classUses.get(`${cssPath}#${name}`) ?? []), whole: users.map((user) => user.whole.get(cssPath)).find(Boolean) ?? "" };
    },
  };
}

function walk(root: string, dir: string, ext: RegExp): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => entry.name === "node_modules" || entry.name.startsWith(".") ? [] : entry.isDirectory() ? walk(root, `${dir}/${entry.name}`, ext) : ext.test(entry.name) ? [`${dir}/${entry.name}`] : []);
}
export const cssFiles = (root: string, dirs: string[]) => dirs.flatMap((dir) => walk(root, dir, /\.css$/));

/** 저장소에서 읽는다 — code: 클래스를 쓰는 소스 폴더 · css: CSS 폴더 */
export function readSources(root: string, opts: { code: string[]; css: string[]; roles: Set<string> }): Sources {
  const read = (path: string) => ({ path, text: readFileSync(join(root, path), "utf8") });
  return makeSources(opts.code.flatMap((dir) => walk(root, dir, /\.(?:tsx?|mts|mjs|jsx?)$/)).filter((path) => !/\.(?:test|d)\.[a-z]+$/.test(path)).map(read), cssFiles(root, opts.css).map(read), opts.roles);
}

/** 그 태그가 전역 누름에 걸릴 수 있는가 — 아니면 "", 걸릴 수 있으면 까닭 */
function hostReason(host: Host | null, press: { tags: Set<string>; roles: Set<string> }): string {
  if (!host) return "className 밖에서 씀(변수 · 다른 속성 · 글)";
  if (host.role === "?") return `role 이 계산되는 <${host.tag}>`;
  if (host.role && press.roles.has(host.role)) return `role="${host.role}" 인 <${host.tag}>`;
  if (host.icon) return "";
  if (host.spread) return `{...펼침}이 있는 <${host.tag}>`;
  if (!/^[a-z][a-z0-9]*$/.test(host.tag)) return `<${host.tag}> 에 넘김`;
  return press.tags.has(host.tag) ? `<${host.tag}> 에 붙음` : "";
}

/**
 * 그 클래스가 '누르지 않는 태그의 className' 에만 쓰이는가 — 그렇다고 보이면 "", 아니면 누르는 것으로 보는 까닭 한 줄.
 * global: 전역 CSS 의 클래스(모든 소스의 글에서 그 낱말을 찾는다) · 아니면 CSS 모듈의 클래스(불러온 파일에서 '이름.클래스' 를 찾는다)
 */
export function pressReason(sources: Sources, press: { tags: Set<string>; roles: Set<string> }, cssPath: string, name: string, global: boolean): string {
  let hosts: (Host | null)[];
  if (global) hosts = sources.wordHosts(name);
  else {
    if (sources.composed.has(`${cssPath}#${name}`)) return "다른 클래스가 composes 로 끌어 씀";
    const found = sources.moduleHosts(cssPath, name);
    if (!found.imported) return "이 CSS 를 불러오는 파일을 못 찾음";
    if (found.whole) return found.whole;
    hosts = found.hosts;
  }
  if (!hosts.length) return "쓰는 곳을 못 찾음";
  for (const host of hosts) { const why = hostReason(host, press); if (why) return why; }
  return "";
}

/**
 * 이 선택자(쉼표로 나눈 한 갈래)가 고르는 요소가 전역 누름에 걸릴 수 있는가 — 아니라고 보이면 "", 걸릴 수 있으면 그 까닭.
 * cssPath 가 CSS 모듈(*.module.css)이면 클래스는 모듈 클래스(:global(…) 안은 전역), 아니면 전역 클래스
 */
export function mayBePressed(sources: Sources, press: { tags: Set<string>; roles: Set<string> }, cssPath: string, selector: string): string {
  const module = cssPath.endsWith(".module.css");
  const judge = (part: string): string => {
    const f = facts(part);
    if (f.pseudo) return "";
    if (f.role && press.roles.has(f.role)) return `[role="${f.role}"]`;
    if (f.tag && press.tags.has(f.tag)) return `<${f.tag}>`;
    if (f.tag && !sources.roleTags.has(f.tag)) return "";
    let why = f.tag ? `누르는 role 을 달아 쓰기도 하는 <${f.tag}>` : "";
    for (const name of f.classes) { const reason = pressReason(sources, press, cssPath, name, !module || f.globals.includes(name)); if (!reason) return ""; why ||= `.${name} — ${reason}`; }
    for (const group of f.groups) { const reasons = group.map((alt) => judge(alt)); if (reasons.every((reason) => !reason)) return ""; why ||= reasons.find(Boolean)!; }
    return why || "클래스도 태그도 없는 선택자(무엇을 고를지 모름)";
  };
  return judge(selector);
}
