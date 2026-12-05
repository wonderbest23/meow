import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { OWNER_DECISIONS, REFERENCE_RULES, RULE_AREAS, RULE_VERDICTS, countByVerdict, splitEnforced, type ReferenceRule } from "../lib/rules/reference-rules";

/*
 * 참고 앱 운영 규칙 목록(lib/rules/reference-rules.json) 규칙 — 2026-12-05 사장님: "참고 앱에서 가져온 규칙도 우리한테 적용해야 해. 뼈대 자체를 우리도 구축해야 해."
 *   1) 줄마다 id · source(문서 · 절) · area · rule · verdict — id 는 하나뿐
 *   2) enforcedBy("파일:기호")의 파일과 기호가 실제로 있다
 *   3) guardedBy 는 진짜 행동 시험이다 — 시험 이름이 rule("…") · test("…") · it("…") 선언 이름과 글자 하나까지 같고(주석 · 단언 문구 · 앞부분만은 안 됨),
 *      그 파일이 신뢰성 시험 목록에 있어 매 PR 돌고, enforcedBy 기호를 그 파일에서 불러와(import) 그 시험 안에서 코드로 부른다(글자 · 주석 · 문자열 속 이름은 안 됨).
 *      ✅ 줄은 이런 시험이 하나 이상 있어야 한다
 *   4) ⚠ · ❌ 는 기준표(scripts/rules-inventory-baseline.json)에 있는 줄만 — 고쳐서 줄면 기준표도 낮춘다. 기준표 줄은 표에서 지울 수 없다.
 *      main 의 기준표(git show origin/main:…, 없으면 이 PR 의 기준표)보다 새로 ⚠ · ❌ 가 된 줄, main 에서 ❌ 였다가 🚫 가 된 줄은
 *      행동 시험(3)을 갖추거나, 사장님 결정 번호(D1 …)를 든 whyNot(20자 이상)이 있어야 한다. main 의 ❌ 줄을 지우면 실패
 *   5) 🚫 줄에는 whyNot(못/안 따르는 이유와 '대신' 하는 일). 🚫 가 아닌 줄의 whyNot 은 사장님 결정 번호를 든다
 *   6) 사장님 결정은 아래 OWNER_DECISIONS_EXPECTED 와 글자 하나까지 같고, 결정마다 그것을 따르는 줄이 있다
 *   7) 공개 저장소 — 참고 앱 이름 · 주소 없음
 *   0) 자기 시험 — 일부러 망가뜨린 표(앞부분만 쓴 시험 이름 · 주석 이름 · 글자로만 기호를 읽는 시험 · 새 ⚠ · ❌ → 🚫 · 결정 고침)를 넣으면 위 검사가 실패해야 한다
 */
type Baseline = { "⚠": string[]; "❌": string[] };
type Decision = { id: string; date: string; text: string };
type Input = {
  rules: ReferenceRule[];
  decisions: Decision[];
  baseline: Baseline;
  /** main 의 기준표 — 없으면 이 PR 의 기준표 */
  mainBaseline: Baseline;
  tableText: string;
  suites: Set<string>;
  read(file: string): string;
  exists(file: string): boolean;
};

/** 사장님 결정(2026-12-05) — 표의 ownerDecisions 가 이것과 글자 하나까지 같아야 한다 */
const OWNER_DECISIONS_EXPECTED: Decision[] = [
  { id: "D1", date: "2026-12-05", text: "결제·구매·송금·본인확인은 손님" },
  { id: "D2", date: "2026-12-05", text: "자동화 막힘(봇 차단 · 캡차)은 우회하지 않는다." },
  { id: "D3", date: "2026-12-05", text: "간편인증 요청은 참고 앱 방식 그대로 — 서버가 인증 요청을 보내고, 손님은 인증 앱에서 승인한다." },
  { id: "D4", date: "2026-12-05", text: "승인 카드에서 승인한, 값이 그대로인 제출은 AI가 직접 누른다" },
  { id: "D5", date: "2026-12-05", text: "간편인증에서 엔진은 [인증 요청]·[인증 완료]만 누르고, 동의 체크칸은 동의 카드로 손님에게 묻는다" },
];

const ROOT = new URL("..", import.meta.url).pathname;
const PRODUCT = /^(?:lib|app|components|scripts\/agent-runner)\//;
const noExt = (file: string) => file.replace(/\.(?:m?[jt]sx?|json)$/, "").replace(/\/index$/, "");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 파일 안에 그 이름의 선언이 있는가(함수 · 상수 · 클래스 · 타입 · 내보내기 목록 · 클래스 안 메서드/필드) */
function declares(source: string, symbol: string) {
  const s = escape(symbol);
  return new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}\\b`).test(source)
    || new RegExp(`export\\s*\\{[^}]*\\b${s}\\b[^}]*\\}`).test(source)
    || new RegExp(`^\\s+(?:(?:private|public|protected|readonly|static|async)\\s+)*${s}\\s*[(:=<]`, "m").test(source);
}

/** 코드만 남긴다 — 주석 · 문자열 · 템플릿 글 · 정규식 글자를 빈칸으로(글자 속 이름은 '부른 것'이 아니다) */
function codeOnly(src: string): string {
  let out = "", i = 0, prev = "";
  const regexBefore = /^$|[(,=:[!&|?{};+\-*%<>~^]/;
  while (i < src.length) {
    const ch = src[i], next = src[i + 1];
    if (ch === "/" && next === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (ch === "/" && next === "*") { const end = src.indexOf("*/", i + 2); i = end < 0 ? src.length : end + 2; out += " "; continue; }
    if (ch === "\"" || ch === "'" || ch === "`") {
      i++;
      while (i < src.length && src[i] !== ch) { if (src[i] === "\\") i++; i++; }
      i++; out += " \"\" "; prev = "x"; continue;
    }
    if (ch === "/" && regexBefore.test(prev)) {
      i++; let inClass = false;
      while (i < src.length && (src[i] !== "/" || inClass) && src[i] !== "\n") { if (src[i] === "\\") i++; else if (src[i] === "[") inClass = true; else if (src[i] === "]") inClass = false; i++; }
      i++; while (/[a-z]/i.test(src[i] ?? "")) i++;
      out += " /re/ "; prev = "x"; continue;
    }
    out += ch; if (!/\s/.test(ch)) prev = ch; i++;
  }
  return out;
}

/** 코드(codeOnly)에서 from 자리부터 도우미 몸통 하나 — { … } 짝 맞추기, 중괄호가 없으면 그 줄 끝까지 */
function bodyAt(code: string, from: number): string {
  let i = from;
  while (i < code.length && /\s/.test(code[i])) i++;
  if (code[i] !== "{") { const end = code.indexOf("\n", i); return code.slice(from, end < 0 ? code.length : end); }
  let depth = 0;
  for (let j = i; j < code.length; j++) {
    if (code[j] === "{") depth++;
    else if (code[j] === "}" && --depth === 0) return code.slice(from, j + 1);
  }
  return code.slice(from);
}

/** 시험 선언 — rule("…") · test("…") · it("…"), 이름과 자리 */
function declarations(src: string): { name: string; at: number }[] {
  const out: { name: string; at: number }[] = [];
  for (const m of src.matchAll(/(?<![\w.$])(?:rule|test|it)\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*,/g)) {
    if (m[1] === "`" && m[2].includes("${")) continue;
    out.push({ name: m[2].replace(/\\(.)/g, "$1"), at: m.index });
  }
  return out;
}

/** 시험 파일이 불러오는 기호 — { 파일(저장소 기준 · 확장자 없이): 그 파일에서 받은 이름 → 이 파일 안 이름 } (타입만 받은 것은 뺀다) */
function importedSymbols(testFile: string, src: string): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  const target = (spec: string) => noExt(normalize(join(dirname(testFile), spec)));
  const add = (spec: string, list: string) => {
    if (!spec.startsWith(".")) return;
    const names = out.get(target(spec)) ?? new Map<string, string>();
    for (const raw of list.split(",")) {
      const part = raw.trim();
      if (!part || part.startsWith("type ")) continue;
      const [from, as] = part.split(/\s+as\s+|\s*:\s*/).map((s) => s.trim());
      if (/^[\w$]+$/.test(from)) names.set(from, as && /^[\w$]+$/.test(as) ? as : from);
    }
    out.set(target(spec), names);
  };
  for (const m of src.matchAll(/import\s+(?!type\s)(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) add(m[2], m[1]);
  for (const m of src.matchAll(/import\s+\*\s+as\s+([\w$]+)\s+from\s*["']([^"']+)["']/g)) {
    if (!m[2].startsWith(".")) continue;
    out.set(target(m[2]), new Map([["*", m[1]]]));
  }
  for (const m of src.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*\(?\s*await\s+import\(\s*["']([^"']+)["']/g)) add(m[2], m[1]);
  for (const m of src.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*[^;\n]*?await\s+import\(\s*["']([^"']+)["']/g)) {
    if (!m[2].startsWith(".")) continue;
    const names = out.get(target(m[2])) ?? new Map<string, string>();
    names.set("*", m[1]); out.set(target(m[2]), names);
    // const { a, b } = 그이름; — 꺼내 쓴 이름도 그 파일 것
    for (const d of src.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${escape(m[1])}!?\\s*[;\\n]`, "g"))) add(m[2], d[1]);
  }
  return out;
}

/** 한 시험(guard)을 따진다 — 문제 없으면 null */
function guardProblem(input: Input, r: ReferenceRule, g: { file: string; test: string }): string | null {
  const m = /^scripts\/([\w-]+)\.test\.tsx?$/.exec(g.file ?? "");
  if (!m) return `'${g.file}' — 행동 시험은 scripts/<이름>.test.ts(x)`;
  if (!input.exists(g.file)) return `시험 파일 없음 ${g.file}`;
  if (!input.suites.has(m[1])) return `${g.file} 는 신뢰성 시험 목록에 없어 돌지 않는다`;
  const src = input.read(g.file), decls = declarations(src);
  const index = decls.findIndex((d) => d.name === g.test);
  if (index < 0) return `${g.file} 에 rule/test/it("${g.test}") 선언이 없다(주석 · 단언 문구 · 앞부분만은 안 된다)`;
  const imports = importedSymbols(g.file, src);
  const stripImports = (code: string) => code.replace(/(?:const|let|var)\s*\{[^}]*\}\s*=\s*\(?\s*await\s+import\([^)]*\)/g, " ").replace(/^\s*import\s[^;\n]*;?/gm, " ");
  // 그 시험의 몸통 — 선언 뒤 첫 { 부터 짝이 맞는 } 까지(다음 선언 · 파일 끝까지 늘어나지 않는다)
  const after = codeOnly(src.slice(decls[index].at, decls[index + 1]?.at ?? src.length));
  const open = after.indexOf("{"), arrow = after.indexOf("=>");
  const own = stripImports(open >= 0 && (arrow < 0 || open < arrow + 4 || !/=>\s*[^{\s]/.test(after.slice(arrow, arrow + 6))) ? bodyAt(after, open) : bodyAt(after, arrow + 2));
  // 시험 안에서 부른 이 파일의 도우미(함수 · 화살표 상수) 한 단계까지 — 도우미 몸통이 기호를 부르면 그 시험이 부른 것이다
  const fileCode = stripImports(codeOnly(src));
  const helpers = [...fileCode.matchAll(/(?:function\s+([\w$]+)\s*\(|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[\w$]+)\s*(?::[^=]{1,80})?=>)/g)]
    .map((m) => ({ name: m[1] ?? m[2], body: bodyAt(fileCode, m[1] ? fileCode.indexOf("{", m.index + m[0].length) : m.index + m[0].length) }))
    .filter((h) => new RegExp(`(?<![\\w$.])${escape(h.name)}\\s*\\(`).test(own));
  const block = [own, ...helpers.map((h) => h.body)].join("\n");
  const calls = r.enforcedBy.some((ref) => {
    const { file, symbol } = splitEnforced(ref);
    const names = imports.get(noExt(file));
    if (!names) return false;
    const local = names.get(symbol), ns = names.get("*");
    return Boolean((local && new RegExp(`(?<![\\w$.])${escape(local)}(?![\\w$])`).test(block)) || (ns && new RegExp(`(?<![\\w$])${escape(ns)}[!?]?\\.${escape(symbol)}(?![\\w$])`).test(block)));
  });
  if (!calls) {
    const used = [...imports].flatMap(([file, names]) => [...names].filter(([from, local]) => from !== "*" && new RegExp(`(?<![\\w$.])${escape(local)}(?![\\w$])`).test(block)).map(([from]) => `${file}:${from}`));
    return `${g.file} 의 "${g.test}" 가 enforcedBy 기호를 불러와 코드로 부르지 않는다(${r.enforcedBy.join(", ") || "enforcedBy 없음"}) — 그 시험이 부르는 것: ${used.join(", ") || "없음"}`;
  }
  return null;
}

const CITES_DECISION = /\bD\d+\b/;
const justified = (input: Input, r: ReferenceRule) =>
  (r.guardedBy.length > 0 && r.guardedBy.every((g) => !guardProblem(input, r, g)))
  || (typeof r.whyNot === "string" && r.whyNot.length >= 20 && CITES_DECISION.test(r.whyNot));

/** 검사 모두 — { 검사 이름: 문제 목록 } */
function audit(input: Input): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const put = (name: string, problem: string) => (out[name] ??= []).push(problem);
  const { rules } = input;

  const S1 = "1) 줄마다 id · source(문서 · 절) · area · rule · verdict, id 는 하나뿐";
  const seen = new Set<string>();
  for (const r of rules) {
    if (!/^[a-z]+-[a-z0-9-]+$/.test(r.id ?? "")) put(S1, `id '${r.id}' 은 영역-이름(소문자-줄표)`);
    if (seen.has(r.id)) put(S1, `id 겹침 ${r.id}`);
    seen.add(r.id);
    if (!r.source || !/^(?:\d{2}b?|owner)$/.test(r.source.doc ?? "") || !r.source.section) put(S1, `${r.id} source 는 {doc: 두 자리 문서 번호 | owner, section}`);
    if (!Object.hasOwn(RULE_AREAS, r.area)) put(S1, `${r.id} area '${r.area}'`);
    if (!RULE_VERDICTS.includes(r.verdict)) put(S1, `${r.id} verdict '${r.verdict}'`);
    if (typeof r.rule !== "string" || r.rule.length < 8) put(S1, `${r.id} rule 문장 없음`);
    if (!Array.isArray(r.enforcedBy) || !Array.isArray(r.guardedBy)) put(S1, `${r.id} enforcedBy · guardedBy 는 목록`);
  }
  if (rules.length < 70) put(S1, `규칙이 ${rules.length}줄 — 감사 ⑥ 목록이 빠졌다`);
  for (const area of Object.keys(RULE_AREAS)) if (!rules.some((r) => r.area === area)) put(S1, `${area} 영역 줄이 없다`);

  const S2 = "2) enforcedBy 의 파일과 기호가 실제로 있다";
  for (const r of rules) for (const ref of r.enforcedBy) {
    const { file, symbol } = splitEnforced(ref);
    if (!symbol) put(S2, `${r.id} '${ref}' 는 파일:기호`);
    else if (!PRODUCT.test(file)) put(S2, `${r.id} ${file} 는 제품 코드(lib · app · components · 작업 서버)가 아니다`);
    else if (!input.exists(file)) put(S2, `${r.id} 파일 없음 ${file}`);
    else if (!declares(input.read(file), symbol)) put(S2, `${r.id} ${file} 에 '${symbol}' 선언 없음`);
  }
  for (const r of rules) if ((r.verdict === "✅" || r.verdict === "⚠") && !r.enforcedBy.length) put(S2, `${r.id} ✅ · ⚠ 인데 지키는 코드가 없다(❌ 로)`);

  const S3 = "3) guardedBy 는 rule/test/it 선언 이름 그대로 · 매 PR 돌고 · enforcedBy 기호를 불러와 그 시험 안에서 부른다 — ✅ 는 하나 이상";
  for (const r of rules) {
    if (r.verdict === "✅" && !r.guardedBy.length) put(S3, `${r.id} ✅ 인데 guardedBy 없음(시험을 더하거나 ⚠ 로)`);
    for (const g of r.guardedBy) { const p = guardProblem(input, r, g); if (p) put(S3, `${r.id} ${p}`); }
  }

  const S4 = "4) ⚠ · ❌ 는 기준표에 있는 줄만 · 줄면 기준표를 낮춘다 · main 보다 새로 ⚠ · ❌ · 🚫 가 된 줄은 시험이나 결정 번호";
  for (const v of ["⚠", "❌"] as const) {
    const now = rules.filter((r) => r.verdict === v).map((r) => r.id), base = input.baseline[v] ?? [];
    const added = now.filter((id) => !base.includes(id));
    if (added.length) put(S4, `${v} 가 기준표에 없다: ${added.join(", ")} — 고쳐서 ✅ 로 만들거나, 기준표에 올리려면 시험 · 결정 번호가 있어야 한다(아래)`);
    const gone = base.filter((id) => !now.includes(id));
    const deleted = gone.filter((id) => !rules.some((r) => r.id === id));
    if (deleted.length) put(S4, `기준표의 ${v} 줄이 표에서 사라졌다(지우지 말고 고쳐서 ✅ · 🚫 로): ${deleted.join(", ")}`);
    const fixed = gone.filter((id) => !deleted.includes(id));
    if (fixed.length) put(S4, `${v} 가 ${base.length} → ${now.length} 로 줄었다 — scripts/rules-inventory-baseline.json 에서 ${fixed.join(", ")} 를 빼서 기준을 낮춘다`);
    const main = input.mainBaseline[v] ?? [];
    if (base.length > main.length || base.some((id) => !main.includes(id))) {
      for (const id of base.filter((id) => !main.includes(id))) {
        const r = rules.find((x) => x.id === id);
        if (r && !justified(input, r)) put(S4, `${id} 가 main 보다 새로 ${v} — 행동 시험이나 결정 번호(D…)를 든 whyNot 이 필요하다`);
      }
    }
  }
  for (const id of input.mainBaseline["❌"] ?? []) {
    const r = rules.find((x) => x.id === id);
    if (!r) put(S4, `main 의 ❌ 줄 ${id} 가 표에서 사라졌다`);
    else if (r.verdict === "🚫" && !justified(input, r)) put(S4, `${id} 가 ❌ → 🚫 — 결정 번호(D…)를 든 whyNot 이나 행동 시험이 필요하다`);
  }

  const S5 = "5) 🚫 줄에는 whyNot — 못/안 따르는 이유와 대신 하는 일";
  for (const r of rules) {
    if (r.verdict === "🚫" && !(typeof r.whyNot === "string" && r.whyNot.length >= 20 && r.whyNot.includes("대신"))) put(S5, `${r.id} whyNot 없음 · 짧음 · '대신' 없음`);
    if (r.verdict !== "🚫" && r.whyNot && !CITES_DECISION.test(r.whyNot)) put(S5, `${r.id} 🚫 가 아닌 줄의 whyNot 은 사장님 결정 번호(D…)를 든다`);
  }

  const S6 = "6) 사장님 결정이 글자 하나까지 그대로 · 결정마다 따르는 줄";
  const want = JSON.stringify(OWNER_DECISIONS_EXPECTED), got = JSON.stringify(input.decisions.map(({ id, date, text }) => ({ id, date, text })));
  if (want !== got) put(S6, `ownerDecisions 가 사장님 결정 원문과 다르다(sha256 ${createHash("sha256").update(got).digest("hex").slice(0, 12)} ≠ ${createHash("sha256").update(want).digest("hex").slice(0, 12)})`);
  for (const d of input.decisions) if (!rules.some((r) => r.source.doc === "owner" && r.source.section === d.id)) put(S6, `결정 ${d.id} 를 따르는 규칙 줄이 없다`);

  const S7 = "7) 공개 저장소 — 참고 앱 이름 · 주소 · 메일 없음";
  // 이름 자체를 저장소에 적지 않으려고 해시로 본다(글자 수, sha256 — scripts/measured-registry.test.ts 와 같은 값)
  const NAMES: [number, string][] = [[2, "6772b134ff2b116c50dc1cdfb94b255dfa160731a1aad557cf26159e25dbc41d"], [6, "6d08a4e630e4aa0d5cd873e65aea0a23df42de61073ecb49ef17158fe6a9dcea"]];
  const lower = input.tableText.toLowerCase();
  for (const [len, hash] of NAMES) for (let i = 0; i + len <= lower.length; i++) {
    if (createHash("sha256").update(lower.slice(i, i + len)).digest("hex") === hash) { put(S7, `참고 앱 이름이 ${i} 자리에 있다`); break; }
  }
  const leak = input.tableText.match(/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|kr|co)\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|[\w.+-]+@[a-z][\w-]*\.[a-z]{2,}/i);
  if (leak) put(S7, `공개하면 안 되는 글: ${leak[0]}`);
  return out;
}

/* ── 진짜 표 ── */
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const baseline = JSON.parse(read("scripts/rules-inventory-baseline.json")) as Baseline;
const mainBaseline = (() => {
  try { return JSON.parse(execFileSync("git", ["show", "origin/main:scripts/rules-inventory-baseline.json"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })) as Baseline; }
  catch { return baseline; }
})();
const suites = (() => {
  const runner = read("scripts/reliability-tests.mts"), names = new Set<string>();
  for (const block of runner.matchAll(/(?:const suites = \[|suites\.push\()([^\])]*)/g)) for (const m of block[1].matchAll(/"([^"]+)"/g)) names.add(m[1]);
  return names;
})();
const REAL: Input = { rules: REFERENCE_RULES, decisions: OWNER_DECISIONS, baseline, mainBaseline, tableText: read("lib/rules/reference-rules.json"), suites, read, exists: (file) => existsSync(join(ROOT, file)) };

const failures: string[] = [];
function report(name: string, problems: string[] | undefined) {
  if (!problems?.length) { console.log(`ok   ${name}`); return; }
  failures.push(name);
  console.log(`FAIL ${name}\n     ${problems.slice(0, 60).join("\n     ")}${problems.length > 60 ? `\n     … ${problems.length - 60}개 더` : ""}`);
}

/* ── 0) 자기 시험: 망가뜨린 표는 실패해야 한다 ── */
{
  const problems: string[] = [];
  const clone = (): ReferenceRule[] => JSON.parse(JSON.stringify(REFERENCE_RULES));
  const withFiles = (files: Record<string, string>, over: Partial<Input> = {}): Input => ({
    ...REAL, suites: new Set([...REAL.suites, ...Object.keys(files).map((f) => f.replace(/^scripts\/|\.test\.tsx?$/g, ""))]),
    read: (f) => files[f] ?? REAL.read(f), exists: (f) => f in files || REAL.exists(f), ...over,
  });
  const expectFail = (label: string, input: Input, check: string, id: string) => {
    const hit = Object.entries(audit(input)).some(([name, list]) => name.startsWith(check) && list.some((p) => p.includes(id)));
    if (!hit) problems.push(`망가뜨린 표가 통과했다 — ${label}`);
  };
  const FAKE = "scripts/rules-inventory-fake.test.ts";
  const fakeRow = (test: string): ReferenceRule => ({ id: "approval-fake-guard", source: { doc: "02", section: "자기 시험" }, area: "approval", rule: "자기 시험용 가짜 줄", verdict: "✅", enforcedBy: ["lib/agent/run/guard.ts:pressTier"], guardedBy: [{ file: FAKE, test }] });
  const fakeFile = (body: string) => ({ [FAKE]: `import assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\nimport { pressTier } from "../lib/agent/run/guard";\n${body}\n` });

  // A3 시험 이름은 선언 이름 그대로 — 앞부분만 · 주석 · 단언 문구는 안 된다
  const file = fakeFile(`rule("가) 진짜 이름 — 끝까지", () => {\n  // ── 주석 이름 ──\n  assert.equal(pressTier(null, "submit", "x"), "hand", "단언 문구");\n});`);
  {
    const ok = withFiles(file, { rules: [...clone(), fakeRow("가) 진짜 이름 — 끝까지")] });
    if (Object.values(audit(ok)).some((list) => list.some((p) => p.includes("approval-fake-guard")))) problems.push("이름 · 부르기를 다 갖춘 시험이 실패했다(자기 시험의 기준이 틀림)");
  }
  expectFail("앞부분만 쓴 이름", withFiles(file, { rules: [...clone(), fakeRow("가) 진짜 이름")] }), "3)", "approval-fake-guard");
  expectFail("주석을 이름으로", withFiles(file, { rules: [...clone(), fakeRow("── 주석 이름 ──")] }), "3)", "approval-fake-guard");
  expectFail("단언 문구를 이름으로", withFiles(file, { rules: [...clone(), fakeRow("단언 문구")] }), "3)", "approval-fake-guard");
  // A7 · A8 · C3 글자로만 기호를 읽는 시험 · 불러오기만 하고 부르지 않는 시험 · 다른 기호만 부르는 시험
  expectFail("소스 글자만 읽음", withFiles(fakeFile(`rule("나) 글자", () => { assert.ok(readFileSync("lib/agent/run/guard.ts", "utf8").includes("pressTier")); });`), { rules: [...clone(), fakeRow("나) 글자")] }), "3)", "approval-fake-guard");
  expectFail("불러오기만 함", withFiles(fakeFile(`rule("다) 안 부름", () => { assert.ok(true); /* pressTier(null) */ });`), { rules: [...clone(), fakeRow("다) 안 부름")] }), "3)", "approval-fake-guard");
  expectFail("타입만 불러옴", withFiles({ [FAKE]: `import type { pressTier } from "../lib/agent/run/guard";\nrule("라) 타입", () => { const x: typeof pressTier | null = null; void x; });\n` }, { rules: [...clone(), fakeRow("라) 타입")] }), "3)", "approval-fake-guard");
  // B3 새 ⚠ (main 기준표에 없음) — 시험도 결정 번호도 없다
  {
    const target = REFERENCE_RULES.find((r) => r.verdict === "⚠" && !r.guardedBy.length && !r.whyNot);
    if (!target) problems.push("자기 시험용 ⚠ 줄(시험 · whyNot 없음)이 없다");
    else expectFail("main 보다 새 ⚠", { ...REAL, mainBaseline: { "⚠": baseline["⚠"].filter((id) => id !== target.id), "❌": baseline["❌"] } }, "4)", target.id);
  }
  // B6 · B7 ❌ → 🚫 (결정 번호 없음) · ❌ 줄 지우기
  {
    const target = REFERENCE_RULES.find((r) => r.verdict === "❌");
    if (!target) problems.push("자기 시험용 ❌ 줄이 없다");
    else {
      const turned = clone().map((r) => (r.id === target.id ? { ...r, verdict: "🚫" as const, whyNot: "그냥 하지 않기로 했다. 대신 아무것도 안 한다." } : r));
      expectFail("❌ → 🚫 결정 번호 없음", { ...REAL, rules: turned, baseline: { "⚠": baseline["⚠"], "❌": baseline["❌"].filter((id) => id !== target.id) } }, "4)", target.id);
      expectFail("❌ 줄 지우기", { ...REAL, rules: clone().filter((r) => r.id !== target.id), baseline: { "⚠": baseline["⚠"], "❌": baseline["❌"].filter((id) => id !== target.id) } }, "4)", target.id);
    }
  }
  // D1 결정 글을 고치면 실패
  expectFail("결정 글 고침", { ...REAL, decisions: OWNER_DECISIONS.map((d) => (d.id === "D1" ? { ...d, text: "결제·구매·송금·본인확인·최종 제출은 손님" } : d)) }, "6)", "다르다");
  report("0) 자기 시험 — 망가뜨린 표(앞부분 이름 · 주석 이름 · 글자로만 읽기 · 새 ⚠ · ❌ → 🚫 · 결정 고침)는 실패한다", problems);
}

/* ── 1) ~ 7) 진짜 표 ── */
const found = audit(REAL);
for (const name of [
  "1) 줄마다 id · source(문서 · 절) · area · rule · verdict, id 는 하나뿐",
  "2) enforcedBy 의 파일과 기호가 실제로 있다",
  "3) guardedBy 는 rule/test/it 선언 이름 그대로 · 매 PR 돌고 · enforcedBy 기호를 불러와 그 시험 안에서 부른다 — ✅ 는 하나 이상",
  "4) ⚠ · ❌ 는 기준표에 있는 줄만 · 줄면 기준표를 낮춘다 · main 보다 새로 ⚠ · ❌ · 🚫 가 된 줄은 시험이나 결정 번호",
  "5) 🚫 줄에는 whyNot — 못/안 따르는 이유와 대신 하는 일",
  "6) 사장님 결정이 글자 하나까지 그대로 · 결정마다 따르는 줄",
  "7) 공개 저장소 — 참고 앱 이름 · 주소 · 메일 없음",
]) report(name, found[name]);
for (const name of Object.keys(found)) if (!name.match(/^[1-7]\)/)) report(name, found[name]);

const c = countByVerdict();
console.log(`규칙 ${REFERENCE_RULES.length}줄 — ✅ ${c["✅"]} · ⚠ ${c["⚠"]} · ❌ ${c["❌"]} · 🚫 ${c["🚫"]}`);
if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
