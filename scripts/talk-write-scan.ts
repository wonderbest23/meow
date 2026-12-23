/*
 * 화면 쪽 코드가 서버로 보내는 자리를 소스에서 모두 찾는다 — 규칙 시험 scripts/rule-device-talk-owner.test.ts(규칙 6)가 쓴다.
 *   보내는 자리 = fetch( · ….fetch( · ….sendBeacon( · talkWrite( 호출. TypeScript 구문 트리로 본다 — 주석 · 문자열 속 글은 호출이 아니다
 *   주소       = 첫 인자가 글자 · 앞머리가 글자인 템플릿이면 그 글자(앞머리). 식이면 null — 조용히 넘기지 않고 expr 에 그대로 돌려준다
 *   방식       = 둘째 인자(객체)의 method 글자. 없으면 GET(sendBeacon 은 POST). 글자가 아니거나 둘째 인자가 객체가 아니면 "?" — 쓰기로 본다
 *   실은 것    = 둘째 인자 안에 history · messages 라는 이름이 코드로 나오는가(객체 열쇠 · 줄여 쓴 열쇠 · 변수)
 *   넘긴 주인  = 셋째 인자의 글(talkWrite 에 화면이 따로 넘긴 주인 — 없으면 null)
 *   적어 둔 주소 = 보내는 자리의 첫 인자가 아닌 곳에 적힌 대화 주소 글자(표 · 상수) — 그 표를 읽어 보내는 자리는 주소가 식이라 위에서 주소를 알 수 없다
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

export type SendSite = { file: string; line: number; via: "fetch" | "sendBeacon" | "talkWrite"; url: string | null; expr: string; method: string; carries: boolean; as: string | null };
export type UrlMention = { file: string; line: number; text: string };

const SENDERS = new Set(["fetch", "sendBeacon", "talkWrite"]);
/** 대화 길(/api/talk · 그 아래) */
export const isTalkUrl = (url: string) => /^\/api\/talk(?:[/?#]|$)/.test(url);
/** 대화 한 차례를 받는 길(/api/talk 그 자체) */
export const isTalkTurnUrl = (url: string) => /^\/api\/talk(?:[?#]|$)/.test(url);
/** 계정의 대화 기록 길(/api/talk/history) */
export const isTalkHistoryUrl = (url: string) => /^\/api\/talk\/history(?:[/?#]|$)/.test(url);
export const isWrite = (site: SendSite) => site.method !== "GET";

const literal = (node: ts.Node): string | null => (ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text : null);

export function scanSends(file: string, source: string): { sends: SendSite[]; mentions: UrlMention[] } {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const line = (node: ts.Node) => tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
  const sends: SendSite[] = [], mentions: UrlMention[] = [];
  const urlArgs = new Set<ts.Node>();
  const via = (callee: ts.Expression): SendSite["via"] | null => {
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : "";
    return SENDERS.has(name) ? name as SendSite["via"] : null;
  };
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const sender = via(node.expression), [first, second, third] = node.arguments;
      if (sender && first) {
        urlArgs.add(first);
        let method = sender === "sendBeacon" ? "POST" : "GET", carries = false;
        if (second) {
          if (sender !== "sendBeacon") {
            if (!ts.isObjectLiteralExpression(second)) method = "?";
            else for (const property of second.properties) {
              if (ts.isSpreadAssignment(property) || ts.isShorthandPropertyAssignment(property) && property.name.text === "method") method = "?";
              else if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) && property.name.text === "method") method = ts.isStringLiteralLike(property.initializer) ? property.initializer.text.toUpperCase() : "?";
            }
          }
          const names = (inner: ts.Node) => { if (ts.isIdentifier(inner) && (inner.text === "history" || inner.text === "messages")) carries = true; ts.forEachChild(inner, names); };
          names(second);
        }
        sends.push({ file, line: line(node), via: sender, url: literal(first), expr: first.getText(tree), method, carries, as: third ? third.getText(tree) : null });
      }
    }
    const text = literal(node);
    if (text !== null && isTalkUrl(text) && !urlArgs.has(node) && !ts.isImportDeclaration(node.parent)) mentions.push({ file, line: line(node), text });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { sends, mentions };
}

function walk(root: string, dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) walk(root, path, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts")) out.push(path);
  }
  return out;
}

/** 화면 쪽 코드 전부(app · lib · components — 서버 길 app/api 는 뺀다: 받는 쪽이다) */
export function scanScreenSends(root: string): { sends: SendSite[]; mentions: UrlMention[] } {
  const sends: SendSite[] = [], mentions: UrlMention[] = [];
  for (const file of ["app", "lib", "components"].flatMap((dir) => walk(root, dir)).filter((path) => !path.startsWith("app/api/"))) {
    const found = scanSends(file, readFileSync(join(root, file), "utf8"));
    sends.push(...found.sends); mentions.push(...found.mentions);
  }
  return { sends, mentions };
}
