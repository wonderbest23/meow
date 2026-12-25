/*
 * 서버 묶음(.open-next/server-functions/default/handler.mjs)에서 글자 하나까지 똑같은 부품을 한 벌만 남긴다.
 *
 * 왜: 묶는 도구(Turbopack)는 화면마다 조각을 따로 만들어, 여러 화면이 쓰는 부품(업종 규칙 표 · 대화 규칙 · 번역 표)이 화면 수만큼 되풀이 들어간다.
 * 2026-12-25 에 센 값: 부품 56MB 중 서로 다른 것은 28MB. 코드 809줄을 더한 배포가 484KB 를 늘려 클라우드플레어 한도(압축 전 63.9MiB)를 넘었고
 * "Your Worker exceeded the uncompressed size limit"으로 배포가 막혔다. 기능을 덜어 내는 대신 되풀이를 없앤다.
 *
 * 하는 일: 조각은 module.exports=[번호,(a,b,c)=>{…},번호,…] 모양이다. 두 번 넘게 나오는 똑같은 함수 글을 파일 끝의 function $part0(){return (a,b,c)=>{…}} 로 한 번만 적고,
 * 있던 자리에는 $part0() 를 둔다. 조각이 불릴 때 전과 똑같은 함수를 새로 만들어 넣는 것이라 동작이 같다.
 *
 * 안전: 조각 바깥 것(그 조각의 exports2 · module · this · arguments)에 기대는 함수는 옮기지 않는다.
 * 다 바꾼 뒤 다시 펼쳐서(expandParts) 처음 글과 한 글자라도 다르면 배포를 멈춘다.
 * 묶는 도구가 바뀌어 모양을 못 알아보면(부품 0개) 그것도 멈춘다 — 조용히 커지지 않게.
 */
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

export const HANDLER = ".open-next/server-functions/default/handler.mjs";
const CHUNK = /__commonJS\(\{"[^"]*"\((exports\d*),(module\d*)\)\{(?:"use strict";)?\2\.exports=\[/g;
const OUTSIDE = /^(?:exports|module)\d*$|^require$/;   // 조각을 감싼 함수가 주는 이름
const MIN = 200;   // 이보다 짧은 함수는 옮겨도 남는 것이 없다

/** 조각 하나에서 함수 자리들을 찾는다. 모양이 다르면 null. */
function functionsIn(source, open, limit) {
  const text = source.slice(open, limit), file = ts.createSourceFile("chunk.js", text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const list = file.statements[0]?.expression;
  if (!list || !ts.isArrayLiteralExpression(list) || text[list.end - 1] !== "]") return null;
  const out = [];
  for (const item of list.elements) {
    if (ts.isArrowFunction(item) || ts.isFunctionExpression(item)) out.push({ node: item, start: open + item.getStart(file), end: open + item.end });
    else if (!ts.isNumericLiteral(item) && !ts.isStringLiteral(item)) return null;
  }
  return out;
}

/** 조각 바깥 것에 기대는 함수인가 — 기대면 옮기지 않는다. */
function leansOutside(node) {
  let found = false;
  const visit = (at, own) => {
    if (found) return;
    if (at.kind === ts.SyntaxKind.ThisKeyword && !own) { found = true; return; }
    if (ts.isPropertyAccessExpression(at)) return visit(at.expression, own);
    if (ts.isPropertyAssignment(at)) { if (ts.isComputedPropertyName(at.name)) visit(at.name, own); return visit(at.initializer, own); }
    if (ts.isIdentifier(at) && (OUTSIDE.test(at.text) || (at.text === "arguments" && !own))) { found = true; return; }
    const inner = own || ts.isFunctionExpression(at) || ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at) || ts.isClassLike(at) || ts.isAccessor(at) || ts.isConstructorDeclaration(at);
    ts.forEachChild(at, (child) => visit(child, inner));
  };
  visit(node, false);
  return found;
}

export function shareParts(source) {
  if (/\$part\d/.test(source)) throw new Error("이미 $part 이름이 있어요");
  const chunks = [...source.matchAll(CHUNK)].map((m) => ({ open: m.index + m[0].length - 1 }));
  const places = new Map(); let odd = 0;
  chunks.forEach(({ open }, at) => {
    const found = functionsIn(source, open, chunks[at + 1]?.open ?? source.length);
    if (!found) { odd++; return; }
    for (const { node, start, end } of found) {
      if (end - start < MIN) continue;
      const text = source.slice(start, end), known = places.get(text);
      if (known) known.at.push(start); else places.set(text, { at: [start], skip: leansOutside(node) });
    }
  });
  const swaps = [], parts = [];
  for (const [text, { at, skip }] of places) if (!skip && at.length > 1) { const id = parts.push(text) - 1; for (const start of at) swaps.push({ start, end: start + text.length, id }); }
  swaps.sort((a, b) => a.start - b.start);
  const out = []; let from = 0;
  for (const { start, end, id } of swaps) { out.push(source.slice(from, start), `$part${id}()`); from = end; }
  out.push(source.slice(from), ...parts.map((text, id) => `function $part${id}(){return ${text}}\n`));
  return { text: out.join(""), parts, chunks: chunks.length, odd, moved: swaps.length };
}

/** 모은 부품을 다시 펼친 글 — 처음 글과 같아야 한다. */
export function expandParts(text, parts) {
  const tail = parts.reduce((sum, part, id) => sum + `function $part${id}(){return ${part}}\n`.length, 0);
  return text.slice(0, text.length - tail).replace(/\$part(\d+)\(\)/g, (_, id) => parts[Number(id)]);
}

function main() {
  const before = readFileSync(HANDLER, "utf8"), { text, parts, chunks, odd, moved } = shareParts(before);
  if (!parts.length) { console.error(`✘ 되풀이 부품을 하나도 못 찾았어요(조각 ${chunks}개). 묶음 모양이 바뀌었는지 확인하세요 — ${HANDLER}`); process.exit(1); }
  if (expandParts(text, parts) !== before) { console.error("✘ 다시 펼친 글이 처음과 달라요. 배포를 멈춥니다."); process.exit(1); }
  writeFileSync(HANDLER, text);
  const mb = (value) => (value.length / 1048576).toFixed(1);
  console.log(`· 되풀이 부품 ${parts.length}개를 한 벌로(자리 ${moved}곳 · 조각 ${chunks}개${odd ? ` · 못 알아본 조각 ${odd}개는 그대로` : ""}) · ${mb(before)}MB → ${mb(text)}MB`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
