import { execFileSync } from "node:child_process";
import {
  BASELINE_FILE, CONTRA_FILE, LEDGER_FILE, ROOT,
  checkContradictions, checkExcluded, checkPointers, checkRatchet, checkShape,
  countMissing, loadBaseline, loadContradictions, loadLedger, loadTargets, parseLedger, tally,
  type Baseline, type LedgerRow, type Targets,
} from "./coverage/ledger.mjs";

/*
 * 참고 앱 분석 문서 반영 대장 — 2026-12-05 세 감사에서 원문 약 9,057항목 중 31% 만 덮였고 나머지가 기록 없이 빠졌다.
 * 다시 조용히 빠지지 않게 PR 마다 본다(대장: docs/coverage/ledger.tsv · 어긋남: docs/coverage/contradictions.json · 기준선: docs/coverage/baseline.json).
 *   0) 대장 모양: 머리 줄 · 칸 수 · id 하나씩 · 판정 · 중요도 · 공개 저장소에 두면 안 되는 글(참고 앱 실제 이름 · 주소 · 메일 · 번호 · 긴 값) 없음
 *   a) 모든 가리킴(R: 규칙 표 · X: 🚫 규칙 · M: 실측 표 · H: HANDOFF 절)이 지금 대상에 실제로 있다
 *   b) 중요도별 MISSING 수는 기준선보다 늘 수 없다 · 기준선은 main 의 기준선보다 나쁠 수 없다(줄 수는 줄 수 없고, main 의 줄 id 는 지울 수 없다)
 *   c) EXCLUDED 줄은 까닭(reason)이 있다 — 상 줄을 까닭 없이 빼는 일을 막는다(지금은 모든 중요도에 같은 기준)
 *   d) 대상끼리 어긋난 곳 목록: 곳마다 양쪽(둘 이상)과 각자 하는 말 · 가리킨 곳이 실제로 있다 · 수는 줄기만 한다
 *   e) 감사 원판정과 다르게 COVERED · PARTIAL 로 올린 줄은 가리킴이 적어도 하나 있다(말로만 덮지 않는다)
 * 맨 앞의 자체 시험이 각 검사를 일부러 틀린 입력으로 돌려 실제로 떨어지는지 본다.
 */

const problems: string[] = [];
const ok = (name: string) => console.log(`ok   ${name}`);
const fail = (name: string, list: string[]) => { problems.push(name); console.log(`FAIL ${name}\n     ${list.slice(0, 25).join("\n     ")}${list.length > 25 ? `\n     … 외 ${list.length - 25}개` : ""}`); };
const check = (name: string, list: string[]) => (list.length ? fail(name, list) : ok(name));

/** e) 원판정보다 올린 줄은 가리킴이 있다 */
function checkUpgrades(rows: LedgerRow[]): string[] {
  return rows.filter((row) => row.status !== row.audit && ["COVERED", "PARTIAL"].includes(row.status) && !row.targets.length)
    .map((row) => `${row.id}: 감사 ${row.audit} → ${row.status} 로 올렸는데 가리킴(target)이 없다`);
}

/** b) 기준선끼리(지금 ↔ main) — 지금 기준선이 더 나쁘면 문제 */
function compareBaselines(now: Baseline & { rows?: number }, main: Baseline & { rows?: number }): string[] {
  const out = checkRatchet(now.missing, now.contradictions, main, "main 의 기준선");
  if (typeof main.rows === "number" && (now.rows ?? 0) < main.rows) out.push(`대장 줄 수 기준 ${now.rows} < main ${main.rows} — 원문 항목 줄은 지우지 않는다`);
  return out;
}

/** b) main 대장의 줄 id 는 지금도 있다 */
function droppedIds(mainRows: LedgerRow[], rows: LedgerRow[]): string[] {
  const now = new Set(rows.map((row) => row.id));
  return mainRows.filter((row) => !now.has(row.id)).map((row) => `${row.id}: main 대장에 있던 줄을 지웠다 — 원문 항목은 지우지 않고 판정을 바꾼다`);
}

// ── 자체 시험: 일부러 틀린 입력에 검사가 떨어지는가 ──────────────────────────────
{
  const self: string[] = [];
  const fakeTargets: Targets = loadTargets({
    rules: JSON.stringify({ rules: [{ id: "keep-rule", verdict: "✅" }, { id: "skip-rule", verdict: "🚫" }] }),
    registry: JSON.stringify({ entries: [{ id: "talk/frame.fade" }, { id: "talk/frame.button" }] }),
    handoff: "# 제목\n## 13. 에이전트\n### 13-1. 연결\n## 14. 채팅\n",
  });
  const head = "id\tdoc\timp\tstatus\taudit\ttarget\tsummary\treason";
  const row = (cells: string[]) => cells.join("\t");
  const good = parseLedger([head,
    row(["t-1", "01", "상", "COVERED", "COVERED", "R:keep-rule M:talk/frame.fade M:talk/frame* H:13-1 X:skip-rule", "상태 한 줄", ""]),
    row(["t-2", "01", "중", "MISSING", "MISSING", "", "점 셋 말풍선", ""]),
    row(["t-3", "01", "상", "EXCLUDED", "MISSING", "", "놀이 요소", "원문 07 판정 '일부러 안 함'"]),
  ].join("\n"));
  const expectFail = (name: string, list: string[], needle: RegExp) => { if (!list.some((line) => needle.test(line))) self.push(`${name}: 떨어져야 하는데 통과(${list.join(" / ") || "문제 0"})`); };
  const expectPass = (name: string, list: string[]) => { if (list.length) self.push(`${name}: 통과해야 하는데 떨어짐 — ${list.join(" / ")}`); };

  expectPass("멀쩡한 대장 모양", [...good.problems, ...checkShape(good.rows)]);
  expectPass("멀쩡한 가리킴", checkPointers(good.rows, fakeTargets));
  expectPass("멀쩡한 EXCLUDED", checkExcluded(good.rows));
  // a) 없는 규칙 · 실측 · HANDOFF 절 · 🚫 아닌 줄을 X 로
  const badPointers = parseLedger([head, row(["t-9", "01", "상", "COVERED", "COVERED", "R:gone-rule M:talk/none M:zzz/* H:99 X:keep-rule Q:what", "요약", ""])].join("\n"));
  const pointerProblems = checkPointers(badPointers.rows, fakeTargets);
  expectFail("a) 없는 규칙 id", pointerProblems, /gone-rule/);
  expectFail("a) 없는 실측 id", pointerProblems, /talk\/none/);
  expectFail("a) 없는 실측 머리", pointerProblems, /zzz\//);
  expectFail("a) 없는 HANDOFF 절", pointerProblems, /99 절/);
  expectFail("a) 🚫 아닌 줄을 X 로", pointerProblems, /🚫/);
  expectFail("a) 모양이 틀린 가리킴", pointerProblems, /모양/);
  // b) MISSING 이 늘면 · 어긋남이 늘면 · 기준선이 없으면 · 기준선이 main 보다 나쁘면 · 줄을 지우면
  const base: Baseline = { missing: { 상: 0, 중: 1, 하: 0, 미정: 0 }, contradictions: 1 };
  expectPass("b) 기준선 그대로", checkRatchet(countMissing(good.rows), 1, base));
  const moreMissing = parseLedger([head, row(["t-1", "01", "상", "MISSING", "MISSING", "", "요약", ""]), row(["t-2", "01", "중", "MISSING", "MISSING", "", "요약", ""])].join("\n"));
  expectFail("b) 상 MISSING 이 늘었다", checkRatchet(countMissing(moreMissing.rows), 1, base), /상 MISSING 1 > 기준선 0/);
  expectFail("b) 어긋남이 늘었다", checkRatchet(countMissing(good.rows), 2, base), /어긋남 2 > 기준선 1/);
  expectFail("b) 기준선에 수가 없다", checkRatchet(countMissing(good.rows), 1, { missing: { 상: 0 } } as unknown as Baseline), /중 MISSING 수가 없다/);
  expectFail("b) 기준선을 main 보다 올렸다", compareBaselines({ ...base, missing: { ...base.missing, 중: 5 }, rows: 3 }, { ...base, rows: 3 }), /중 MISSING 5 > main 의 기준선 1/);
  expectFail("b) 대장 줄 수를 줄였다", compareBaselines({ ...base, rows: 2 }, { ...base, rows: 3 }), /줄 수/);
  expectFail("b) main 의 줄을 지웠다", droppedIds(good.rows, good.rows.slice(1)), /t-1/);
  // c) EXCLUDED 인데 까닭 없음 · 까닭은 EXCLUDED 에만
  const noReason = parseLedger([head, row(["t-5", "01", "상", "EXCLUDED", "MISSING", "", "카드 저장", ""]), row(["t-6", "01", "중", "MISSING", "MISSING", "", "요약", "까닭이 있으면 안 되는 줄"])].join("\n"));
  const excluded = checkExcluded(noReason.rows);
  expectFail("c) 상 EXCLUDED 까닭 없음", excluded, /t-5: 상 줄을 EXCLUDED/);
  expectFail("c) EXCLUDED 아닌 줄의 까닭", excluded, /t-6: 까닭/);
  // d) 어긋남: 한쪽만 · 하는 말 없음 · 없는 곳을 가리킴 · 둘 다 원문뿐 · id 겹침
  const contra = checkContradictions([
    { id: "K1", topic: "한쪽만", sides: [{ where: ["R:keep-rule"], says: "있다" }] },
    { id: "K2", topic: "말 없음", sides: [{ where: ["R:keep-rule"], says: "" }, { where: ["원문 01"], says: "없다" }] },
    { id: "K3", topic: "사라진 쪽", sides: [{ where: ["M:talk/gone"], says: "158" }, { where: ["M:talk/frame.fade"], says: "150" }] },
    { id: "K4", topic: "원문끼리", sides: [{ where: ["원문 01"], says: "가" }, { where: ["원문 02"], says: "나" }] },
    { id: "K4", topic: "겹친 id", sides: [{ where: ["H:14"], says: "가" }, { where: ["H:13-1"], says: "나" }] },
    { id: "K5", topic: "모르는 곳", sides: [{ where: ["어딘가"], says: "가" }, { where: ["H:14"], says: "나" }] },
  ], fakeTargets);
  expectFail("d) 한쪽만 적은 어긋남", contra, /K1: 양쪽/);
  expectFail("d) 하는 말 없음", contra, /K2 쪽 1: 하는 말/);
  expectFail("d) 사라진 곳을 가리킴", contra, /K3 쪽 1 M:talk\/gone/);
  expectFail("d) 양쪽 다 저장소 밖", contra, /K4: 적어도 한쪽/);
  expectFail("d) id 겹침", contra, /K4: id 가 두 번/);
  expectFail("d) 모르는 어디", contra, /K5 쪽 1 어딘가/);
  expectPass("d) 멀쩡한 어긋남", checkContradictions([{ id: "K9", topic: "값 셋", sides: [{ where: ["M:talk/frame.fade"], says: "1" }, { where: ["원문 10"], says: "2" }] }], fakeTargets));
  // 0) 모양: 이름 · 주소 · 판정 · 중요도 · 겹친 id
  const leak = parseLedger([head,
    row(["t-7", "01", "상", "DONE", "MISSING", "", `${["피", "클"].join("")} 앱 첫 화면`, ""]),
    row(["t-7", "01", "보통", "MISSING", "MISSING", "", "서버 https://example.com 에 붙는다", ""]),
    row(["t-8", "01", "미정", "MISSING", "MISSING", "", "메일 owner@example.org 로", ""]),
  ].join("\n"));
  const shape = checkShape(leak.rows);
  expectFail("0) 경쟁 제품 이름", shape, /경쟁 제품 이름/);
  expectFail("0) 웹 주소", shape, /웹 주소/);
  expectFail("0) 메일 주소", shape, /메일 주소/);
  expectFail("0) 판정 모양", shape, /판정 DONE/);
  expectFail("0) 중요도 모양", shape, /중요도 보통/);
  expectFail("0) 미정은 덮인 줄만", shape, /미정/);
  expectFail("0) 겹친 id", shape, /두 번/);
  expectFail("0) 칸 수", parseLedger(`${head}\nt-1\t01\t상`).problems, /칸 수/);
  // e) 원판정보다 올렸는데 가리킴 없음
  const upgraded = parseLedger([head, row(["t-4", "01", "상", "COVERED", "MISSING", "", "말로만 덮음", ""])].join("\n"));
  expectFail("e) 가리킴 없이 COVERED 로 올림", checkUpgrades(upgraded.rows), /t-4/);

  check("자체 시험 — 각 검사가 일부러 틀린 입력에 떨어진다", self);
}

// ── 실제 대장 ─────────────────────────────────────────────────────────────
const ledger = loadLedger();
const rows = ledger.rows;
const targets = loadTargets();
const baseline = loadBaseline() as Baseline & { rows?: number };
const contradictions = loadContradictions().items;
const missing = countMissing(rows);

check(`0) 대장 모양(${LEDGER_FILE}, ${rows.length}줄)`, [...ledger.problems, ...checkShape(rows), ...(rows.length < 1000 ? [`대장 줄이 ${rows.length}개뿐 — 읽기가 깨졌다`] : [])]);
check("a) 가리킴(R · X · M · H)이 모두 지금 대상에 있다", checkPointers(rows, targets));
check(`b) 중요도별 MISSING 이 기준선(${BASELINE_FILE})보다 늘지 않았다 · 줄 수가 줄지 않았다`, [
  ...checkRatchet(missing, contradictions.length, baseline),
  ...(typeof baseline.rows === "number" && rows.length < baseline.rows ? [`대장 ${rows.length}줄 < 기준 ${baseline.rows}줄 — 원문 항목 줄은 지우지 않는다`] : []),
]);
check("c) EXCLUDED 줄은 모두 까닭이 있다(상 포함)", checkExcluded(rows));
const ledgerIds = new Set(rows.map((row) => row.id));
check(`d) 어긋남 목록(${CONTRA_FILE}, ${contradictions.length}곳) — 양쪽 · 하는 말 · 가리킨 곳이 있다`, [
  ...checkContradictions(contradictions, targets),
  ...contradictions.flatMap((item) => (item.rows ?? []).filter((id) => !ledgerIds.has(id)).map((id) => `${item.id}: 대장에 없는 줄 ${id}`)),
]);
check("e) 감사 원판정보다 올린 줄은 가리킴이 있다", checkUpgrades(rows));

// b) main 과 비교 — 기준선을 올리거나 줄을 지워 숫자를 낮추는 일을 막는다
{
  const CI = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
  const ref = (!CI && process.env.COVERAGE_LEDGER_MAIN_REF) || "origin/main";
  const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  let state: "ok" | "absent" | "unreachable" = "ok", mainBaseline: (Baseline & { rows?: number }) | null = null, mainRows: LedgerRow[] = [];
  try { git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]); } catch { state = "unreachable"; }
  if (state === "ok") {
    try { mainBaseline = JSON.parse(git(["show", `${ref}:${BASELINE_FILE}`])); mainRows = parseLedger(git(["show", `${ref}:${LEDGER_FILE}`])).rows; }
    catch { state = "absent"; }
  }
  if (state === "unreachable") {
    if (CI) fail("b) main 비교", [`CI 에서 ${ref} 를 읽지 못했다 — 워크플로에서 origin/main 을 받아 와야 한다`]);
    else console.log(`경고: ${ref} 를 읽지 못해 main 비교를 건너뛴다(git fetch origin main 뒤 다시). CI 에서는 실패한다`);
  } else if (state === "absent" || !mainBaseline) console.log(`알림: main 에 대장 · 기준선이 아직 없다(처음 들이는 PR) — main 비교 없이 통과`);
  else check(`b) 기준선 · 줄이 main 보다 나빠지지 않았다(${ref})`, [...compareBaselines(baseline, mainBaseline), ...droppedIds(mainRows, rows)]);
}

// 보고 — 판정 × 중요도
const table = tally(rows);
console.log(`\n반영 대장 ${rows.length}줄 · 어긋남 ${contradictions.length}곳`);
for (const imp of ["상", "중", "하", "미정"]) if (table[imp]) console.log(`  ${imp}: ${Object.entries(table[imp]).map(([status, n]) => `${status} ${n}`).join(" · ")}`);
console.log(`  MISSING 기준선: ${Object.entries(baseline.missing).map(([imp, n]) => `${imp} ${n}`).join(" · ")}`);

if (problems.length) { console.log(`\n${problems.length}개 검사 실패`); process.exitCode = 1; }
else console.log("\ncoverage-ledger: ok");
