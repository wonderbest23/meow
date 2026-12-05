#!/usr/bin/env node
/*
 * 화면에 한국어를 직접 적은 수 — 줄어들기만 하는 규칙(2026-12-05 사장님 승인: 언어 5개의 첫 단계).
 *   세는 곳    app/ · components/ 의 .ts · .tsx · .js · .jsx · .mjs(시험 파일 · .d.ts 빼고)
 *   세는 것    한글이 든 글자 덩어리 하나 = 1 — 문자열('…' · "…"), 템플릿(`…${x}…` 는 한 덩어리), JSX 글(<p>…</p>). 주석은 세지 않는다.
 *   기준선     scripts/i18n/korean-literals-baseline.json 의 total. 지금 수가 기준선보다 많으면 떨어진다.
 *              기준선 자체도 main 의 기준선보다 높일 수 없다(origin/main 을 읽을 수 있을 때).
 *   새 문구    lib/i18n/messages/ko.ts 에 열쇠로 넣고 t() 로 읽는다(lib/i18n). 다른 네 언어 표에도 같은 열쇠를 넣는다(타입 검사가 본다).
 * 쓰는 법
 *   node scripts/i18n/korean-literals.mjs                    검사(늘었으면 종료 코드 1)
 *   node scripts/i18n/korean-literals.mjs --list             파일별 수(많은 순)
 *   node scripts/i18n/korean-literals.mjs --update-baseline  줄었을 때 기준선을 지금 수로 내린다(올리지는 않는다)
 *   --root <폴더> · --baseline <파일>                         다른 폴더로 세기(규칙 시험의 자기 시험용)
 * 규칙 시험: scripts/i18n-foundation.test.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const UI_DIRS = ["app", "components"];
export const BASELINE_FILE = "scripts/i18n/korean-literals-baseline.json";
const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;
const SOURCE = /\.(?:tsx?|jsx?|mjs)$/;
const SKIP_FILE = /\.test\.|\.d\.ts$/;
const SKIP_DIR = /^(?:node_modules|\.next|\.open-next|build|dist)$/;

/** 파일 하나의 한국어 글 덩어리 수 */
export function countKoreanLiterals(source, fileName = "file.tsx") {
  const kind = /\.tsx$|\.jsx$/.test(fileName) ? ts.ScriptKind.TSX : /\.ts$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, kind);
  let count = 0;
  const visit = (node) => {
    switch (node.kind) {
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      case ts.SyntaxKind.JsxText:
        if (HANGUL.test(node.text)) count++;
        return;
      case ts.SyntaxKind.TemplateExpression:
        if (HANGUL.test(node.head.text) || node.templateSpans.some((span) => HANGUL.test(span.literal.text))) count++;
        node.templateSpans.forEach((span) => visit(span.expression));
        return;
      default:
        ts.forEachChild(node, visit);
    }
  };
  visit(file);
  return count;
}

/** 폴더 안의 화면 파일마다 수 — { total, files: { 경로: 수 } }(0 인 파일은 빼고) */
export function countRepo(root) {
  const files = {};
  let total = 0;
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIR.test(entry.name)) walk(path); continue; }
      if (!SOURCE.test(entry.name) || SKIP_FILE.test(entry.name)) continue;
      const count = countKoreanLiterals(readFileSync(path, "utf8"), entry.name);
      if (count) { files[relative(root, path).split("\\").join("/")] = count; total += count; }
    }
  };
  for (const dir of UI_DIRS) walk(join(root, dir));
  return { total, files };
}

/** 판정 — 늘었으면 · 기준선을 main 보다 올렸으면 떨어진다. 줄었으면 통과 + 기준선 내리기 안내 */
export function ratchetVerdict({ count, baseline, mainBaseline = null }) {
  const problems = [];
  if (count > baseline) problems.push(`화면 파일(app/ · components/)에 한국어를 직접 적은 곳이 ${count - baseline}개 늘었어요(기준선 ${baseline} → 지금 ${count}). 새 문구는 lib/i18n/messages/ko.ts 에 열쇠로 넣고 t() 로 읽어 주세요(다른 네 언어 표에도 같은 열쇠).`);
  if (mainBaseline !== null && baseline > mainBaseline) problems.push(`기준선을 main(${mainBaseline})보다 높였어요(${baseline}). 기준선은 내리기만 해요.`);
  const notice = count < baseline ? `한국어 직접 적기가 ${baseline - count}개 줄었어요 — node scripts/i18n/korean-literals.mjs --update-baseline 으로 기준선을 ${count} 로 내려 주세요.` : "";
  return { ok: problems.length === 0, problems, notice };
}

/** origin/main 의 기준선(없거나 못 읽으면 null) */
export function mainBaselineAt(root, ref = "origin/main") {
  try { return Number(JSON.parse(execFileSync("git", ["show", `${ref}:${BASELINE_FILE}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).total); }
  catch { return null; }
}

function main(argv) {
  const arg = (name) => { const at = argv.indexOf(name); return at >= 0 ? argv[at + 1] : null; };
  const root = resolve(arg("--root") ?? join(dirname(fileURLToPath(import.meta.url)), "..", ".."));
  const baselinePath = resolve(arg("--baseline") ?? join(root, BASELINE_FILE));
  const { total, files } = countRepo(root);
  if (argv.includes("--list")) {
    for (const [path, count] of Object.entries(files).sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(5)}  ${path}`);
    console.log(`${String(total).padStart(5)}  합계`);
    return 0;
  }
  const saved = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;
  if (argv.includes("--update-baseline") || argv.includes("--init")) {
    if (saved && total > saved.total && !argv.includes("--init")) { console.error(`기준선은 올리지 않아요(기준선 ${saved.total} · 지금 ${total}).`); return 1; }
    writeFileSync(baselinePath, `${JSON.stringify({ total, rule: "app/ · components/ 의 한국어 글 덩어리 수 — 늘면 PR 검사가 떨어진다. 새 문구는 lib/i18n/messages/ko.ts", how: "node scripts/i18n/korean-literals.mjs --list · --update-baseline" }, null, 2)}\n`);
    console.log(`기준선 ${saved?.total ?? "없음"} → ${total}`);
    return 0;
  }
  if (!saved) { console.error(`기준선 파일이 없어요: ${baselinePath}`); return 1; }
  const verdict = ratchetVerdict({ count: total, baseline: saved.total, mainBaseline: arg("--root") ? null : mainBaselineAt(root) });
  for (const problem of verdict.problems) console.error(`FAIL ${problem}`);
  if (verdict.notice) console.log(verdict.notice);
  if (verdict.ok) console.log(`ok   한국어 직접 적기 ${total}개(기준선 ${saved.total})`);
  return verdict.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
