/*
 * 기기 저장소(localStorage · sessionStorage)를 읽고 쓰는 자리를 소스에서 모두 찾는다 — 규칙 시험 scripts/rule-device-keys.test.ts 가 쓴다.
 *   자리   = .getItem( · .setItem( · .removeItem( 호출(받는 쪽이 무엇이든 — 넘겨받은 저장소 · 감싼 저장소도 잡는다) + 저장소 .clear()
 *   열쇠   = 첫 인자를 TypeScript 구문 트리로 풀어 본다: 글자 · 앞머리가 글자인 템플릿 · 같은 파일/가져온 파일의 상수 · 한 줄짜리 열쇠 함수 · 표(객체 · 배열)의 칸
 *   못 푼 것 = 식으로 만든 열쇠(함수 인자 · 변수 · 앞머리 없는 템플릿). 조용히 넘기지 않고 그대로 돌려준다 — 시험이 표(lib/client/device-keys.json computed)에 이름이 있는지 본다
 * 문자열 안의 코드(부팅 스크립트 · 미니앱 샌드박스 글)는 자리로 세지 않는다 — 구문 트리에서 호출이 아니다.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";

export type StoreKind = "local" | "session" | "any";
/** exact: 열쇠 이름 그대로 · prefix: 이 앞머리로 시작하는 열쇠들 */
export type FoundKey = { match: "exact" | "prefix"; key: string };
export type StorageSite = { file: string; line: number; call: "getItem" | "setItem" | "removeItem" | "clear"; store: StoreKind; expr: string; keys: FoundKey[] | null };

const SOURCE_DIRS = ["app", "lib", "components"];
const CALLS = new Set(["getItem", "setItem", "removeItem"]);
/** 우리 화면에 글로 끼워 넣는 스크립트(바로 도는 함수)가 저장소를 만지는가 — 상자 안에서 따로 도는 미니앱 문서(<!doctype …)는 우리 저장소를 못 본다 */
const INLINE = /^`\(function[\s\S]*(?:local|session)Storage\.(?:getItem|setItem|removeItem)\(/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(path);
  }
  return out;
}

export function scanStorageSites(root: string): StorageSite[] {
  const trees = new Map<string, ts.SourceFile | null>();
  const tree = (path: string) => {
    if (!trees.has(path)) {
      let source: string | null = null;
      try { source = readFileSync(path, "utf8"); } catch { source = null; }
      trees.set(path, source === null ? null : ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    }
    return trees.get(path) ?? null;
  };
  /** 가져온 파일의 진짜 경로 — 상대 경로만(바깥 묶음은 열쇠를 만들지 않는다) */
  const importPath = (from: string, spec: string) => {
    if (!spec.startsWith(".")) return null;
    const base = resolve(dirname(from), spec);
    for (const tail of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) { try { if (statSync(base + tail).isFile()) return base + tail; } catch { /* 다음 꼴 */ } }
    return null;
  };
  type Found = { node: ts.Node; file: ts.SourceFile };
  /** 이름을 선언하는 자리인가(바로 이 범위 안에서) — 값이 있는 const/let · 함수 선언이면 그 값, 인자 · 풀어 받기 · for 변수면 "opaque"(풀 수 없음) */
  const declaredHere = (scope: ts.Node, name: string, file: ts.SourceFile): Found | "opaque" | null => {
    let hit: Found | "opaque" | null = null;
    const names = (binding: ts.BindingName): boolean => (ts.isIdentifier(binding) ? binding.text === name : binding.elements.some((element) => !ts.isOmittedExpression(element) && names(element.name)));
    const visit = (node: ts.Node) => {
      if (hit) return;
      if (node !== scope && (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node) || ts.isClassDeclaration(node) || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isConstructorDeclaration(node))) {
        if (ts.isFunctionDeclaration(node) && node.name?.text === name) hit = { node, file };
        if (ts.isClassDeclaration(node) && node.name?.text === name) hit = "opaque";
        return; // 안쪽 함수의 선언은 이 범위 것이 아니다
      }
      if (ts.isVariableDeclaration(node) && names(node.name)) { hit = ts.isIdentifier(node.name) && node.initializer && !(ts.isForOfStatement(node.parent.parent) || ts.isForInStatement(node.parent.parent)) ? { node: node.initializer, file } : "opaque"; return; }
      if (ts.isCatchClause(node) && node.variableDeclaration && names(node.variableDeclaration.name)) { hit = "opaque"; return; }
      ts.forEachChild(node, visit);
    };
    if (ts.isFunctionLike(scope)) { if (scope.parameters.some((parameter) => names(parameter.name))) return "opaque"; }
    visit(scope);
    return hit;
  };
  /** 맨 위 범위에서 가져온 이름 — 그 파일에서 다시 찾는다 */
  const imported = (file: ts.SourceFile, name: string, depth: number): Found | "opaque" | null => {
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.importClause) continue;
      const bindings = statement.importClause.namedBindings;
      if (statement.importClause.name?.text === name || (bindings && ts.isNamespaceImport(bindings) && bindings.name.text === name)) return "opaque";
      const hit = bindings && ts.isNamedImports(bindings) ? bindings.elements.find((element) => element.name.text === name) : undefined;
      if (!hit) continue;
      const path = importPath(file.fileName, statement.moduleSpecifier.text), other = path ? tree(path) : null;
      if (!other || depth > 4) return "opaque";
      return exported(other, (hit.propertyName ?? hit.name).text, depth + 1) ?? "opaque";
    }
    return null;
  };
  /** 다른 파일이 내보내는 이름 — 그 파일의 선언 · 다시 가져온 것 · 다시 내보낸 것(export { X } from · export * from) */
  const exported = (file: ts.SourceFile, name: string, depth: number): Found | "opaque" | null => {
    const here = declaredHere(file, name, file) ?? imported(file, name, depth);
    if (here || depth > 4) return here;
    for (const statement of file.statements) {
      if (!ts.isExportDeclaration(statement) || !statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const hit = statement.exportClause && ts.isNamedExports(statement.exportClause) ? statement.exportClause.elements.find((element) => element.name.text === name) : undefined;
      if (statement.exportClause && !hit) continue;
      const path = importPath(file.fileName, statement.moduleSpecifier.text), other = path ? tree(path) : null;
      const there = other ? exported(other, hit ? (hit.propertyName ?? hit.name).text : name, depth + 1) : null;
      if (there) return there;
    }
    return null;
  };
  /** 쓰인 자리에서 바깥으로 나가며 가장 가까운 선언을 찾는다(범위를 지킨다 — 같은 이름의 다른 변수에 속지 않는다) */
  const lookup = (use: ts.Node, name: string, file: ts.SourceFile): Found | null => {
    for (let scope: ts.Node | undefined = use.parent; scope; scope = scope.parent) {
      if (!(ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isFunctionLike(scope) || ts.isCaseClause(scope) || ts.isDefaultClause(scope) || ts.isForStatement(scope) || ts.isForOfStatement(scope) || ts.isForInStatement(scope) || ts.isCatchClause(scope) || ts.isModuleBlock(scope))) continue;
      const hit = declaredHere(scope, name, file);
      if (hit === "opaque") return null;
      if (hit) return hit;
    }
    const far = imported(file, name, 0);
    return far && far !== "opaque" ? far : null;
  };
  const strip = (node: ts.Node): ts.Node => (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node) ? strip(node.expression) : node);
  /** 식 하나를 열쇠로 — 못 풀면 null */
  const keysOf = (raw: ts.Node, file: ts.SourceFile, depth = 0): FoundKey[] | null => {
    const node = strip(raw);
    if (depth > 6) return null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text ? [{ match: "exact", key: node.text }] : []; // 빈 글자 = 열쇠 없음(쓰는 쪽이 건너뛴다)
    if (node.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(node) && node.text === "undefined")) return []; // 열쇠 없음(쓰는 쪽이 건너뛴다)
    if (ts.isTemplateExpression(node)) {
      if (node.head.text) return [{ match: "prefix", key: node.head.text }];
      // 앞머리가 다른 열쇠인 템플릿(`${KEY}:뒤`) — 그 열쇠가 풀리면 그것으로 시작하는 열쇠들
      const first = keysOf(node.templateSpans[0].expression, file, depth + 1);
      return first ? first.map((found) => ({ match: "prefix" as const, key: found.key })) : null;
    }
    if (ts.isConditionalExpression(node)) { const a = keysOf(node.whenTrue, file, depth + 1), b = keysOf(node.whenFalse, file, depth + 1); return a && b ? [...a, ...b] : null; }
    if (ts.isIdentifier(node)) { const target = lookup(node, node.text, file); return target && !ts.isFunctionDeclaration(target.node) ? keysOf(target.node, target.file, depth + 1) : null; }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const target = lookup(node, node.expression.text, file), table = target ? strip(target.node) : null;
      if (target && table && ts.isObjectLiteralExpression(table)) {
        const cell = table.properties.find((property) => ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === node.name.text);
        return cell && ts.isPropertyAssignment(cell) ? keysOf(cell.initializer, target.file, depth + 1) : null;
      }
      return null;
    }
    if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && ts.isNumericLiteral(node.argumentExpression)) {
      const target = lookup(node, node.expression.text, file), list = target ? strip(target.node) : null;
      const cell = target && list && ts.isArrayLiteralExpression(list) ? list.elements[Number(node.argumentExpression.text)] : null;
      return cell && target ? keysOf(cell, target.file, depth + 1) : null;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      // 열쇠 함수 — (…) => `앞머리${…}` 또는 return 한 줄
      const target = lookup(node, node.expression.text, file), made = target ? strip(target.node) : null;
      if (!target || !made) return null;
      if (ts.isArrowFunction(made)) return ts.isBlock(made.body) ? returned(made.body, target.file, depth) : keysOf(made.body, target.file, depth + 1);
      if (ts.isFunctionDeclaration(made) || ts.isFunctionExpression(made)) return made.body ? returned(made.body, target.file, depth) : null;
      return null;
    }
    return null;
  };
  const returned = (body: ts.Block, file: ts.SourceFile, depth: number): FoundKey[] | null => {
    const last = body.statements.length === 1 ? body.statements[0] : null;
    return last && ts.isReturnStatement(last) && last.expression ? keysOf(last.expression, file, depth + 1) : null;
  };

  /**
   * 화면에 글로 끼워 넣는 짧은 스크립트(`(function(){ … sessionStorage.getItem(KEY) … })()`) 안의 자리 — 글이라 문법 나무에는 안 보인다(2026-12-30).
   * 열쇠는 그 자리에 끼운 값(${JSON.stringify(열쇠)}) · 따옴표 글 · 같은 글 안의 변수(KEY=${JSON.stringify(열쇠)})에서 푼다. 못 풀면 null(시험이 빨강)
   */
  const inlineSites = (node: ts.TemplateExpression | ts.NoSubstitutionTemplateLiteral, file: ts.SourceFile, path: string): StorageSite[] => {
    const spans = ts.isTemplateExpression(node) ? node.templateSpans : [], hole = (at: number) => `\u0001${at}\u0001`;
    const text = (ts.isTemplateExpression(node) ? node.head.text : node.text) + spans.map((span, at) => hole(at) + span.literal.text).join("");
    const solve = (word: string): FoundKey[] | null => {
      const at = /^\u0001(\d+)\u0001$/.exec(word), quoted = /^(["'])(.*)\1$/.exec(word);
      if (quoted) return [{ match: "exact", key: quoted[2] }];
      if (at) { const put = strip(spans[Number(at[1])].expression); return ts.isCallExpression(put) && put.expression.getText(file) === "JSON.stringify" && put.arguments.length ? keysOf(put.arguments[0], file) : null; }
      const set = new RegExp(`(?:^|[\\s,;])${word.replace(/\$/g, "\\$")}\\s*=\\s*(\u0001\\d+\u0001|"[^"]*"|'[^']*')`).exec(text);
      return set ? solve(set[1]) : null;
    };
    return [...text.matchAll(/(local|session)Storage\.(getItem|setItem|removeItem)\(\s*(\u0001\d+\u0001|"[^"]*"|'[^']*'|[\w$]+)/g)].map((found) => ({
      file: path, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, call: found[2] as StorageSite["call"], store: found[1] as StoreKind, expr: found[3].replace(/\u0001/g, "~"), keys: solve(found[3]),
    }));
  };

  const sites: StorageSite[] = [];
  for (const dir of SOURCE_DIRS) for (const path of walk(join(root, dir)).sort()) {
    const file = tree(path);
    if (!file) continue;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const name = node.expression.name.text, receiver = node.expression.expression.getText(file);
        const store: StoreKind = /localStorage/.test(receiver) ? "local" : /sessionStorage/.test(receiver) ? "session" : "any";
        const at = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        if (CALLS.has(name) && node.arguments.length) sites.push({ file: relative(root, path), line: at, call: name as StorageSite["call"], store, expr: node.arguments[0].getText(file), keys: keysOf(node.arguments[0], file) });
        else if (name === "clear" && store !== "any" && !node.arguments.length) sites.push({ file: relative(root, path), line: at, call: "clear", store, expr: "", keys: null });
      }
      if ((ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) && INLINE.test(node.getText(file))) sites.push(...inlineSites(node, file, relative(root, path)));
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return sites;
}

/** 저장소를 메서드 말고 다른 길로 만지는 자리 — localStorage.이름 = … · localStorage["이름"]. 열쇠 표가 못 보는 길이라 그대로 돌려준다(시험이 0 인지 본다) */
export type StorageOddUse = { file: string; line: number; expr: string };
const MEMBERS = new Set(["getItem", "setItem", "removeItem", "key", "length", "clear"]);
const STORAGE = /^(?:(?:window|globalThis|self)\??\.)?(?:localStorage|sessionStorage)$/;
export function scanStorageOdd(root: string): StorageOddUse[] {
  const odd: StorageOddUse[] = [];
  for (const dir of SOURCE_DIRS) for (const path of walk(join(root, dir)).sort()) {
    const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      const member = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isElementAccessExpression(node) ? null : undefined;
      if (member !== undefined && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && STORAGE.test(node.expression.getText(file).replace(/\s+/g, "")) && !(member && MEMBERS.has(member)))
        odd.push({ file: relative(root, path), line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, expr: node.getText(file).slice(0, 80) });
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return odd;
}
