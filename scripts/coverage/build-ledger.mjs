/*
 * 반영 대장 만들기 — 2026-12-05 세 감사 표(저장소 밖 · 외장 디스크)를 읽어 docs/coverage/ledger.tsv 를 다시 쓴다.
 *   node scripts/coverage/build-ledger.mjs <감사 폴더>                    대장을 다시 쓴다(기준선은 그대로)
 *   node scripts/coverage/build-ledger.mjs <감사 폴더> --fresh             손으로 고친 판정까지 버리고 감사 표 그대로 새로 쓴다
 *   node scripts/coverage/build-ledger.mjs <감사 폴더> --write-baseline   지금 MISSING 수 · 어긋남 수를 기준선으로 적는다
 *                                                                        (기준선은 줄기만 한다 — main 보다 크면 시험이 떨어진다)
 * 감사 폴더 = A-00-08.md · B-07-17.md · C-14-24.md 가 있는 곳. 시험(scripts/coverage-ledger.test.ts)은 이 폴더 없이 대장만 본다.
 *
 * 옮기는 규칙
 *   - 줄 하나 = 감사 표의 한 항목(id 그대로). 요약은 원문 인용을 90자로 줄이고 이름 · 주소 · 메일 · 번호를 지운다(공개 저장소).
 *   - 중요도: A 의 3 · 2 · 1 → 상 · 중 · 하(빈칸 · '-' = 미정, 덮인 줄뿐), B · C 의 상 · 중 · 하 그대로.
 *   - 판정: EXCLUDED-ON-PURPOSE → EXCLUDED. 그리고 감사가 MISSING 으로 센 줄 가운데 원문이 스스로 '안 하기로 함'이라 적은 것
 *     (07 의 원문판정 '일부러 안 함' · 14 ~ 24 의 원본 꼬리표 [안 만들기로 함] · [불필요])은 EXCLUDED 로 옮기고 그 원문 결정을 까닭에 적는다.
 *     원판정은 audit 칸에 남는다. 새로 결정을 지어내지 않는다.
 *   - 가리킴(target): COVERED · PARTIAL · EXCLUDED 줄의 근거 칸에서 규칙 id · 실측 id · HANDOFF 절을 찾아, 지금 대상에 있는 것만 적는다.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { COLUMNS, LEDGER_FILE, BASELINE_FILE, ROOT, loadTargets, parseLedger, checkShape, countMissing, loadContradictions, tally } from "./ledger.mjs";

const dir = process.argv[2];
if (!dir || dir.startsWith("--")) { console.error("사용: node scripts/coverage/build-ledger.mjs <감사 폴더> [--write-baseline]"); process.exit(2); }
const writeBaseline = process.argv.includes("--write-baseline");
const fresh = process.argv.includes("--fresh");

const FILES = [
  { file: "A-00-08.md", cols: 8, id: 0, quote: 2, status: 3, evidence: [4, 5], imp: 6, note: null, origin: null },
  { file: "B-07-17.md", cols: 9, id: 0, quote: 2, status: 5, evidence: [6], imp: 8, note: 7, origin: 4 },
  { file: "C-14-24.md", cols: 7, id: 0, quote: 2, status: 3, evidence: [4], imp: 6, note: 5, origin: null },
];

/** id 머리 → 원문 문서 */
function docOf(id) {
  const rules = [[/^00a-/, "00-메모"], [/^00b-/, "00-목록"], [/^HT-/, "구조표"], [/^07[a-dx]-/, "07"], [/^10[a-c]-/, "10"], [/^14-/, "14"],
    [/^17b-/, "17b"], [/^17d-/, "17-자료"], [/^18자료[AB]-/, "18-자료"], [/^20[ab]-/, "20"], [/^21a-/, "21-사용량"], [/^21b\d-/, "21-서버"],
    [/^22[ab]-/, "22"], [/^23[ab]-/, "23"], [/^(\d\d)-/, null]];
  for (const [re, name] of rules) { const hit = id.match(re); if (hit) return name ?? hit[1]; }
  throw new Error(`문서를 모르는 id: ${id}`);
}

const NAME = new RegExp([String.fromCharCode(0xd53c, 0xd074), "pi" + "ckle"].join("|"), "gi");
const COMPANY = new RegExp(`(주식회사\\s*)?${String.fromCharCode(0xd50c, 0xb85c, 0xbc84)}`, "g");
/** 공개 저장소에 둘 글로 — 이름 · 주소 · 메일 · 번호 · 긴 값 · 저장소 밖 경로를 지우고 줄인다 */
export function scrub(text, max) {
  let out = String(text)
    .replace(/\\\|/g, "/")
    .replace(/`/g, "")
    .replace(/\*\*/g, "")
    .replace(/https?:\/\/(?=[\s)"'·,]|$)/gi, "https 주소")
    .replace(/https?:\/\/\S+/gi, "(주소)")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "(메일)")
    .replace(/\b\d{1,3}\.\d{1,3}\.(\d{1,3}|x)\.(\d{1,3}|x)\b/gi, "(주소)")
    .replace(/\bec2-\S*/gi, "(주소)")
    .replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|ai|app|dev|kr|co|us|jp)\b(\/\S*)?/gi, "(주소)")
    .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, "(번호)")
    .replace(/\b[A-Za-z0-9_]{32,}\b/g, "(값)")
    .replace(/\/(Volumes|Users)\/\S*/g, "(경로)")
    .replace(COMPANY, "참고 앱 회사")
    .replace(/참고 앱 회사\s*\.\s*client/g, "참고 앱")
    .replace(NAME, "참고 앱")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (/^"[^"]*"$/.test(out)) out = out.slice(1, -1);
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

const IMP_A = { "3": "상", "2": "중", "1": "하" };
const targets = loadTargets();

/** 근거 글 → 지금 대상에 있는 가리킴 */
function pointersOf(evidence) {
  const out = new Set();
  for (const id of evidence.match(/[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g) ?? []) {
    if (targets.rules.has(id)) out.add(`${targets.rules.get(id) === "🚫" ? "X" : "R"}:${id}`);
  }
  for (let token of evidence.match(/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.\-]+)+/g) ?? []) {
    token = token.replace(/[=].*$/, "").replace(/\.\*?$/, "").replace(/[.\-]+$/, "");
    if (targets.registry.has(token)) out.add(`M:${token}`);
    else if (token.includes("/") && targets.registryIds.some((id) => id.startsWith(`${token}.`) || id.startsWith(`${token}/`))) out.add(`M:${token}*`);
  }
  const mentionsHandoff = /HANDOFF|H§/.test(evidence);
  for (const hit of evidence.matchAll(/(?:HANDOFF|H§)\s*§?\s*(\d{1,2}(?:-\d{1,2})?)/g)) if (targets.sections.has(hit[1])) out.add(`H:${hit[1]}`);
  if (mentionsHandoff) for (const hit of evidence.matchAll(/§\s*(\d{1,2}(?:-\d{1,2})?)/g)) {
    const before = evidence.slice(Math.max(0, hit.index - 6), hit.index);
    if (/(doc|문서|\d\s*)$/.test(before)) continue;
    if (targets.sections.has(hit[1])) out.add(`H:${hit[1]}`);
  }
  return [...out].slice(0, 8);
}

const split = (line) => line.replace(/^\|/, "").replace(/\|\s*$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());

/** 원문이 스스로 '안 하기로 함'이라 적은 줄 — 그 원문 결정 글, 없으면 null */
function sourceDecision(spec, cells, doc) {
  if (spec.origin !== null && /^일부러 안 함/.test(cells[spec.origin])) return `원문 ${doc} 판정 '일부러 안 함'(대상에는 기록 없었음 — 이 대장이 그 기록)`;
  if (spec.file.startsWith("C") && spec.note !== null) {
    const tag = cells[spec.note].match(/원본 꼬리표:\s*((?:\[[^\]]+\]\s*)+)/);
    const hit = tag?.[1].match(/\[(안 만들기로 함|불필요)\]/);
    if (hit) return `원문 ${doc} 꼬리표 [${hit[1]}](대상에는 기록 없었음 — 이 대장이 그 기록)`;
  }
  return null;
}

/** 이미 있는 대장에서 손으로 고친 판정 · 가리킴 · 까닭 · 중요도는 그대로 둔다(--fresh 가 아니면) */
let kept = new Map();
if (!fresh) { try { kept = new Map(parseLedger(readFileSync(new URL(LEDGER_FILE, ROOT), "utf8")).rows.map((row) => [row.id, row])); } catch { /* 처음 */ } }

const rows = [];
for (const spec of FILES) {
  const lines = readFileSync(join(dir, spec.file), "utf8").split("\n");
  let inTable = false;
  for (const line of lines) {
    if (line.startsWith("| id ")) { inTable = true; continue; }
    if (!line.startsWith("|")) { inTable = false; continue; }
    if (!inTable || /^\|[-| ]+\|$/.test(line)) continue;
    const cells = split(line);
    if (cells.length !== spec.cols) throw new Error(`${spec.file}: 칸 수 ${cells.length} — ${line.slice(0, 80)}`);
    const id = cells[spec.id], doc = docOf(id);
    const audit = cells[spec.status] === "EXCLUDED-ON-PURPOSE" ? "EXCLUDED" : cells[spec.status];
    const rawImp = cells[spec.imp];
    const imp = spec.file.startsWith("A") ? (IMP_A[rawImp] ?? "미정") : rawImp;
    const evidence = spec.evidence.map((i) => cells[i]).join(" · ");
    let status = audit, reason = "";
    if (audit === "EXCLUDED") reason = `대상 결정: ${scrub(cells[spec.evidence.at(-1)], 120)}`;
    else if (audit === "MISSING") {
      const decided = sourceDecision(spec, cells, doc);
      if (decided) { status = "EXCLUDED"; reason = decided; }
    }
    const target = audit === "MISSING" ? "" : pointersOf(evidence).join(" ");
    const old = kept.get(id);
    if (old) rows.push({ id, doc, imp: old.imp, status: old.status, audit, target: old.target, summary: scrub(cells[spec.quote], 72), reason: old.reason });
    else rows.push({ id, doc, imp, status, audit, target, summary: scrub(cells[spec.quote], 72), reason });
  }
}

const header = [
  "# 참고 앱 분석 문서(00~24) 반영 대장 — 원문 항목 하나 = 한 줄. 만든 곳: scripts/coverage/build-ledger.mjs(2026-12-05 감사 A · B · C 표), 검사: scripts/coverage-ledger.test.ts",
  "# status: COVERED 대상에 같은 내용 · PARTIAL 약하거나 다름 · MISSING 어디에도 없음 · EXCLUDED 따르지 않음(까닭 reason 필수). audit = 감사 원판정",
  "# target: R:규칙 표 id · X:🚫 규칙 id · M:실측 표 id(* = 그 이름으로 시작) · H:HANDOFF 절. imp: 상 손님이 알아채거나 손해 · 중 보이는 다듬기 · 하 참고 앱 내부 방식 · 미정 감사자가 매기지 않은 덮인 줄",
  "# 고치는 법: 원문 항목을 덮으면 status · target 을 바꾼다(MISSING 수는 기준선보다 늘 수 없다). 참고 앱의 실제 이름 · 주소 · 개인정보는 적지 않는다.",
];
const body = rows.map((row) => COLUMNS.map((key) => String(row[key]).replace(/\t/g, " ")).join("\t"));
const text = `${header.join("\n")}\n${COLUMNS.join("\t")}\n${body.join("\n")}\n`;

const parsed = parseLedger(text);
const shape = checkShape(parsed.rows);
if (parsed.problems.length || shape.length) { console.error([...parsed.problems, ...shape].slice(0, 40).join("\n")); process.exit(1); }
mkdirSync(new URL("docs/coverage/", ROOT), { recursive: true });
writeFileSync(new URL(LEDGER_FILE, ROOT), text);
const missing = countMissing(parsed.rows);
console.log(`${LEDGER_FILE}: ${parsed.rows.length}줄 · ${(text.length / 1024).toFixed(0)}KB`);
console.log(JSON.stringify(tally(parsed.rows)));
console.log(`MISSING ${JSON.stringify(missing)}`);
if (writeBaseline) {
  const contradictions = loadContradictions().items.length;
  writeFileSync(new URL(BASELINE_FILE, ROOT), `${JSON.stringify({ _: "반영 대장 기준선 — MISSING 수(중요도별) · 대상끼리 어긋난 곳 수는 줄기만, 대장 줄 수(rows)는 늘기만 한다. 시험은 지금 값이 이 값을 넘거나 이 값이 main 보다 나쁘면 떨어진다. 줄었으면 node scripts/coverage/build-ledger.mjs <감사 폴더> --write-baseline 으로 고친다", missing, contradictions, rows: parsed.rows.length }, null, 2)}\n`);
  console.log(`${BASELINE_FILE}: 다시 씀`);
}
