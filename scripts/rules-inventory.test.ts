import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { OWNER_DECISIONS, REFERENCE_RULES, RULE_AREAS, RULE_VERDICTS, countByVerdict, splitEnforced } from "../lib/rules/reference-rules";

/*
 * 참고 앱 운영 규칙 목록(lib/rules/reference-rules.json) 규칙 — 2026-12-05 사장님: "참고 앱에서 가져온 규칙도 우리한테 적용해야 해. 뼈대 자체를 우리도 구축해야 해."
 *   1) 줄마다 id · source(문서 · 절) · area · rule · verdict — id 는 하나뿐
 *   2) enforcedBy("파일:기호")의 파일과 기호가 실제로 있다
 *   3) ✅ 줄은 행동 시험이 지킨다: guardedBy 파일이 신뢰성 시험 목록에 있어 매 PR 돌고, 시험 이름(단언 문구)이 그 파일에 그대로 있고,
 *      그 파일이 제품 코드(lib · app · components)를, 그것도 enforcedBy 파일 하나 이상을 직접 불러온다(글자만 읽는 시험은 안 됨)
 *   4) ⚠ · ❌ 수는 기준표(scripts/rules-inventory-baseline.json)보다 많을 수 없다. 고쳐서 줄면 기준표도 그 수로 낮춘다(올리지 않는다).
 *      기준표의 ⚠ · ❌ 줄은 지울 수 없다 — ✅ 나 🚫 로 바뀌어야만 빠진다
 *   5) 🚫 줄에는 whyNot(못/안 따르는 이유와 '대신' 하는 일)
 *   6) 사장님 결정 3가지(결제 · 본인 확인 · 인증은 손님이 · 자동화 막힘 우회 없음 · 간편인증은 서버가 요청하고 손님이 인증 앱에서 승인)가 표에 그대로 있다
 *   7) 공개 저장소 — 참고 앱 이름 · 주소 없음
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 14).join("\n     ") : String(error)}`); }
}
function check(ok: unknown, message: string) { if (!ok) throw new Error(message); }
const ROOT = new URL("..", import.meta.url).pathname;
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const tableText = read("lib/rules/reference-rules.json");
const baseline = JSON.parse(read("scripts/rules-inventory-baseline.json")) as { "⚠": string[]; "❌": string[] };

/** 신뢰성 시험 목록(scripts/reliability-tests.mts)에 들어 있는 시험 이름 — 여기 있어야 CI · PR 검사에서 돈다 */
const SUITES = (() => {
  const runner = read("scripts/reliability-tests.mts"), names = new Set<string>();
  for (const block of runner.matchAll(/(?:const suites = \[|suites\.push\()([^\])]*)/g)) for (const m of block[1].matchAll(/"([^"]+)"/g)) names.add(m[1]);
  return names;
})();

/** 파일 안에 그 이름의 선언이 있는가(함수 · 상수 · 클래스 · 타입 · 내보내기 목록 · 클래스 안 메서드/필드) */
function declares(source: string, symbol: string) {
  const s = symbol.replace(/[$]/g, "\\$");
  return new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}\\b`).test(source)
    || new RegExp(`export\\s*\\{[^}]*\\b${s}\\b[^}]*\\}`).test(source)
    || new RegExp(`^\\s+(?:(?:private|public|protected|readonly|static|async)\\s+)*${s}\\s*[(:=<]`, "m").test(source);
}

/** 시험 파일이 직접 불러오는 저장소 안 파일들(확장자 없이 · 저장소 기준 경로) */
function importsOf(testFile: string) {
  const src = read(testFile), out = new Set<string>();
  for (const m of src.matchAll(/(?:import\s[^"']*?from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g)) {
    out.add(normalize(relative(ROOT, join(ROOT, dirname(testFile), m[1]))).replace(/\.(?:m?[jt]sx?|json)$/, "").replace(/\/index$/, ""));
  }
  return out;
}
const PRODUCT = /^(?:lib|app|components)\//;
const noExt = (file: string) => file.replace(/\.(?:m?[jt]sx?|json)$/, "").replace(/\/index$/, "");

rule("1) 줄마다 id · source(문서 · 절) · area · rule · verdict, id 는 하나뿐", () => {
  const seen = new Set<string>(), bad: string[] = [];
  for (const r of REFERENCE_RULES) {
    if (!/^[a-z]+-[a-z0-9-]+$/.test(r.id ?? "")) bad.push(`id '${r.id}' 은 영역-이름(소문자-줄표)`);
    if (seen.has(r.id)) bad.push(`id 겹침 ${r.id}`);
    seen.add(r.id);
    if (!r.source || !/^(?:\d{2}b?|owner)$/.test(r.source.doc ?? "") || !r.source.section) bad.push(`${r.id} source 는 {doc: 두 자리 문서 번호 | owner, section}`);
    if (!Object.hasOwn(RULE_AREAS, r.area)) bad.push(`${r.id} area '${r.area}'`);
    if (!RULE_VERDICTS.includes(r.verdict)) bad.push(`${r.id} verdict '${r.verdict}'`);
    if (typeof r.rule !== "string" || r.rule.length < 8) bad.push(`${r.id} rule 문장 없음`);
    if (!Array.isArray(r.enforcedBy) || !Array.isArray(r.guardedBy)) bad.push(`${r.id} enforcedBy · guardedBy 는 목록`);
  }
  check(!bad.length, bad.slice(0, 14).join("\n"));
  check(REFERENCE_RULES.length >= 70, `규칙이 ${REFERENCE_RULES.length}줄 — 감사 ⑥ 목록이 빠졌다`);
  for (const area of Object.keys(RULE_AREAS)) check(REFERENCE_RULES.some((r) => r.area === area), `${area} 영역 줄이 없다`);
});

rule("2) enforcedBy 의 파일과 기호가 실제로 있다", () => {
  const bad: string[] = [];
  for (const r of REFERENCE_RULES) for (const ref of r.enforcedBy) {
    const { file, symbol } = splitEnforced(ref);
    if (!symbol) { bad.push(`${r.id} '${ref}' 는 파일:기호`); continue; }
    if (!existsSync(join(ROOT, file))) { bad.push(`${r.id} 파일 없음 ${file}`); continue; }
    if (!declares(read(file), symbol)) bad.push(`${r.id} ${file} 에 '${symbol}' 선언 없음`);
  }
  check(!bad.length, bad.slice(0, 14).join("\n"));
  const empty = REFERENCE_RULES.filter((r) => (r.verdict === "✅" || r.verdict === "⚠") && !r.enforcedBy.length).map((r) => r.id);
  check(!empty.length, `✅ · ⚠ 인데 지키는 코드가 없다(❌ 로): ${empty.join(", ")}`);
});

rule("3) ✅ 줄은 매 PR 도는 행동 시험이 지킨다 — 시험 이름이 파일에 있고, 그 파일이 enforcedBy 코드를 직접 불러온다", () => {
  const bad: string[] = [];
  for (const r of REFERENCE_RULES) {
    if (r.verdict === "✅" && !r.guardedBy.length) bad.push(`${r.id} ✅ 인데 guardedBy 없음(시험을 더하거나 ⚠ 로)`);
    let importsEnforced = false;
    for (const g of r.guardedBy) {
      const m = /^scripts\/([\w-]+)\.test\.tsx?$/.exec(g.file ?? "");
      if (!m) { bad.push(`${r.id} '${g.file}' — 행동 시험은 scripts/<이름>.test.ts(x)`); continue; }
      if (!existsSync(join(ROOT, g.file))) { bad.push(`${r.id} 시험 파일 없음 ${g.file}`); continue; }
      if (!SUITES.has(m[1])) bad.push(`${r.id} ${g.file} 는 신뢰성 시험 목록에 없어 돌지 않는다`);
      if (typeof g.test !== "string" || g.test.length < 4 || !read(g.file).includes(g.test)) bad.push(`${r.id} ${g.file} 에 시험 이름 '${g.test}' 이 없다`);
      const imports = importsOf(g.file);
      if (![...imports].some((p) => PRODUCT.test(p))) bad.push(`${r.id} ${g.file} 는 제품 코드를 불러오지 않는다(글자만 읽는 시험)`);
      if (r.enforcedBy.some((ref) => imports.has(noExt(splitEnforced(ref).file)))) importsEnforced = true;
    }
    if (r.guardedBy.length && r.enforcedBy.length && !importsEnforced) bad.push(`${r.id} guardedBy 시험이 enforcedBy 파일을 하나도 불러오지 않는다`);
  }
  check(!bad.length, bad.slice(0, 14).join("\n"));
});

rule("4) ⚠ · ❌ 수는 기준표보다 많지 않다 · 줄면 기준표를 낮춘다 · 기준표 줄은 지울 수 없다", () => {
  const counts = countByVerdict();
  for (const v of ["⚠", "❌"] as const) {
    const now = REFERENCE_RULES.filter((r) => r.verdict === v).map((r) => r.id).sort(), base = [...baseline[v]].sort();
    const added = now.filter((id) => !base.includes(id));
    check(!added.length, `${v} 가 기준표보다 늘었다(${counts[v]} > ${base.length}): ${added.join(", ")} — 고쳐서 ✅ 로 만들거나, 기준표를 올리지 말 것`);
    const gone = base.filter((id) => !now.includes(id));
    const deleted = gone.filter((id) => !REFERENCE_RULES.some((r) => r.id === id));
    check(!deleted.length, `기준표의 ${v} 줄이 표에서 사라졌다(지우지 말고 고쳐서 ✅ · 🚫 로): ${deleted.join(", ")}`);
    check(!gone.length, `${v} 가 ${base.length} → ${now.length} 로 줄었다 — scripts/rules-inventory-baseline.json 에서 ${gone.join(", ")} 를 빼서 기준을 낮춘다`);
  }
});

rule("5) 🚫 줄에는 whyNot — 못/안 따르는 이유와 대신 하는 일", () => {
  const bad = REFERENCE_RULES.filter((r) => r.verdict === "🚫" && !(typeof r.whyNot === "string" && r.whyNot.length >= 20 && r.whyNot.includes("대신"))).map((r) => r.id);
  check(!bad.length, `whyNot 없음 · 짧음 · '대신' 없음: ${bad.join(", ")}`);
  const stray = REFERENCE_RULES.filter((r) => r.verdict !== "🚫" && r.whyNot).map((r) => r.id);
  check(!stray.length, `whyNot 은 🚫 줄에만: ${stray.join(", ")}`);
});

rule("6) 사장님 결정 3가지가 표에 그대로 있다", () => {
  const all = OWNER_DECISIONS.map((d) => d.text).join("\n");
  check(OWNER_DECISIONS.length >= 3 && OWNER_DECISIONS.every((d) => d.date === "2026-12-05"), "사장님 결정 3줄(2026-12-05)");
  for (const words of [["결제", "본인 확인", "인증", "손님"], ["자동화", "우회"], ["간편인증", "서버", "인증 앱", "승인"]]) check(words.every((w) => all.includes(w)), `사장님 결정에 '${words.join(" · ")}' 가 없다`);
  for (const d of OWNER_DECISIONS) check(REFERENCE_RULES.some((r) => r.source.doc === "owner" && r.source.section === d.id), `결정 ${d.id} 를 따르는 규칙 줄이 없다`);
});

rule("7) 공개 저장소 — 참고 앱 이름 · 주소 · 메일 없음", () => {
  // 이름 자체를 저장소에 적지 않으려고 해시로 본다(글자 수, sha256 — scripts/measured-registry.test.ts 와 같은 값)
  const NAMES: [number, string][] = [[2, "6772b134ff2b116c50dc1cdfb94b255dfa160731a1aad557cf26159e25dbc41d"], [6, "6d08a4e630e4aa0d5cd873e65aea0a23df42de61073ecb49ef17158fe6a9dcea"]];
  const lower = tableText.toLowerCase();
  for (const [len, hash] of NAMES) for (let i = 0; i + len <= lower.length; i++) {
    if (createHash("sha256").update(lower.slice(i, i + len)).digest("hex") === hash) throw new Error(`참고 앱 이름이 ${i} 자리에 있다`);
  }
  const leak = tableText.match(/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|kr|co)\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|[\w.+-]+@[a-z][\w-]*\.[a-z]{2,}/i);
  check(!leak, `공개하면 안 되는 글: ${leak?.[0]}`);
});

const c = countByVerdict();
console.log(`규칙 ${REFERENCE_RULES.length}줄 — ✅ ${c["✅"]} · ⚠ ${c["⚠"]} · ❌ ${c["❌"]} · 🚫 ${c["🚫"]}`);
if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
