import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { OWNER_DECISIONS, REFERENCE_RULES, RULE_AREAS, RULE_VERDICTS, countByVerdict, splitEnforced, type OwnerDecision, type ReferenceRule } from "../lib/rules/reference-rules";

/*
 * 참고 앱 운영 규칙 목록(lib/rules/reference-rules.json) 규칙 — 2026-12-05 사장님: "참고 앱에서 가져온 규칙도 우리한테 적용해야 해. 뼈대 자체를 우리도 구축해야 해."
 *   1) 줄마다 id · source(문서 · 절) · area · rule · verdict — id 는 하나뿐
 *   2) enforcedBy("파일:기호")의 파일에 그 기호의 선언이 실제로 있다(주석 · 문자열 속 선언 · 들여 쓴 호출 · 객체 열쇠는 선언이 아니다)
 *   3) guardedBy 는 진짜 행동 시험이다
 *      - 시험 이름이 rule("…") · test("…") · it("…") 선언 이름과 글자 하나까지 같다(주석 · 문자열 · 단언 문구 · 앞부분만은 안 됨)
 *      - 그 선언이 죽은 갈래(if (false) · if (0) · false && …) 안에 있지 않다
 *      - 선언 도우미(rule · test · it)는 node:test 에서 가져왔거나, 그 파일에 하나뿐인 함수로 두 번째 인자(시험 몸통)를 실제로 부른다
 *      - 그 파일이 신뢰성 시험 목록에 있어 매 PR 돈다
 *      - enforcedBy 기호를 그 파일에서 불러와(import) 그 시험 몸통(또는 그 몸통이 부르는 이 파일 도우미 한 단계) 안에서 쓴다:
 *        함수 · 클래스 기호는 진짜 부르기 이름( / 이름.( / new 이름( 여야 한다(void · typeof · 객체 열쇠 · 이름만 적기는 안 됨),
 *        상수는 이름을 코드로 읽으면 된다(객체 열쇠 · void · typeof 는 안 됨). 시험 파일 안에 같은 이름의 지역 선언(가림)이 있으면 안 된다
 *      ✅ 줄은 이런 시험이 하나 이상 있어야 한다
 *   4) ⚠ · ❌ 는 기준표(scripts/rules-inventory-baseline.json)와 정확히 같다(고쳐서 줄면 기준표도 낮춘다)
 *   5) 🚫 줄에는 whyNot — 있는 결정 번호(D…) · '대신' 하는 일 · 20자 이상. 🚫 가 아닌 줄의 whyNot 도 결정 번호를 든다
 *   6) 결정은 아래 OWNER_DECISIONS_EXPECTED 와 글자 하나까지 같다 — "사장님 원문" 은 사장님이 한 말 그대로, 아니면 "운영 규칙(사장님 원문 아님)" + 출처. 결정마다 따르는 줄
 *   7) 공개 저장소 — 참고 앱 이름 · 주소 없음
 *   8) main 과 비교(origin/main 의 표) — main 의 줄은 지울 수 없다(✅ 포함). 새 ⚠ 줄은 행동 시험이나 결정 번호, 새 ❌ 줄은 결정 번호.
 *      나빠진 줄(✅ → ⚠ · ❌, ⚠ → ❌, 무엇이든 → 🚫)은 결정 번호를 든 whyNot. ❌ · 🚫 → ⚠ 는 통과하는 행동 시험.
 *      CI 에서는 main 의 표를 못 읽으면 실패한다. main 에 표 · 기준표가 둘 다 없을 때(처음 들이는 PR)만 비교 없이 통과하고 그렇다고 적는다
 *      근거로 드는 결정은 그 줄을 다뤄야(covers) 한다. 같은 id 의 rule 문장을 바꾸면 textChangedBecause 에 까닭
 *   9) ✅ 줄의 enforcedBy 기호는 시험 밖 제품 코드(lib · app · components · mobile · 작업 서버, *.test.* 빼고)에서도 쓰인다 — 시험만 부르는 코드는 ✅ 가 아니다
 *  10) ✅ 줄이 드는 시험 파일을 실제로 돌려 그 시험의 통과 줄(ok · PASS · ✓ 이름)을 본다 — 부르지 않는 함수 · 조건 · return 뒤 · 삼킨 오류 속 시험을 막는다.
 *      신뢰성 시험 안에서는 그 실행의 기록(RELIABILITY_LOG_DIR · 이 검사가 맨 끝에 돈다)을, 따로 돌리면 여기서 돌린다
 *   0) 자기 시험 — 일부러 망가뜨린 표 · 시험 파일을 넣으면 위 검사가 실패해야 한다
 */
type Baseline = { "⚠": string[]; "❌": string[] };
type MainState =
  | { kind: "ok"; ref: string; rules: ReferenceRule[] }
  | { kind: "absent"; ref: string }
  | { kind: "unreachable"; ref: string; why: string };
type Input = {
  rules: ReferenceRule[];
  decisions: OwnerDecision[];
  baseline: Baseline;
  /** main 의 표 — null 이면 비교하지 않는다(처음 · 내 컴퓨터에서 main 을 못 읽음) */
  mainRules: ReferenceRule[] | null;
  tableText: string;
  suites: Set<string>;
  read(file: string): string;
  exists(file: string): boolean;
  /** 그 기호를 시험 밖 제품 코드(선언 말고)가 쓰는가 */
  usedInProduct(file: string, symbol: string): boolean;
  /** 그 시험 파일을 실제로 돌린 출력의 통과 줄 → 그 시험이 부른 단언 수(scripts/assert-counter.cjs 의 ##asserts 줄) — 돌리지 못했으면 null */
  passed(file: string): Map<string, number> | null;
};

const Q_SUBMIT = "제출은 AI가 직접 눌러, 결제만 손님이";
const Q_IDENTITY = "본인확인은 추천대로, main 보호 켜";
const OWN = "사장님 원문" as const, OPS = "운영 규칙(사장님 원문 아님)" as const;
/** 결정 — "사장님 원문" 의 text 는 사장님 말 그대로(2026-12-05), meaning 은 우리 풀이. 운영 규칙은 사장님 말이 아니다 */
const OWNER_DECISIONS_EXPECTED: OwnerDecision[] = [
  { id: "D1", date: "2026-12-05", kind: OWN, text: Q_SUBMIT, meaning: "결제(구매 · 송금 포함)의 마지막 행동은 손님이 한다", covers: ["owner-customer-pays-and-verifies", "approval-payment-card-storage", "approval-payment-means-device-lock", "approval-flow-final-submit-human"] },
  { id: "D2", date: "2026-12-05", kind: OPS, source: "HANDOFF.md 13-5 막힌 사이트 → 다음 길 · 13-6 숨기지 않음", text: "자동화 막힘(봇 차단 · 캡차)은 우회하지 않는다.", covers: ["owner-no-block-bypass", "retry-blocking-sites-open", "handover-captcha-auto-solve"] },
  { id: "D3", date: "2026-12-05", kind: OPS, source: "HANDOFF.md 13-2 간편인증 대행", text: "간편인증 요청은 참고 앱 방식 그대로 — 서버가 인증 요청을 보내고, 손님은 인증 앱에서 승인한다.", covers: ["owner-simple-auth-server-requests"] },
  { id: "D4", date: "2026-12-05", kind: OWN, text: Q_SUBMIT, meaning: "승인 카드에서 승인한, 값이 그대로인 제출은 AI가 직접 누른다", covers: ["owner-approved-submit-agent-presses", "approval-flow-final-submit-human"] },
  { id: "D5", date: "2026-12-05", kind: OWN, text: Q_IDENTITY, meaning: "추천 = 간편인증에서 엔진은 [인증 요청]·[인증 완료]만 누르고, 동의 체크칸은 동의 카드로 손님에게 묻는다", covers: ["owner-identity-consent-card", "identity-consent-checkbox"] },
  { id: "D6", date: "2026-12-05", kind: OPS, source: "HANDOFF.md 13-1 금고가 사는 곳 · lib/agent/vault-login/items.ts 머리말", text: "비밀(로그인 상태 · API 키)은 작업 서버 공개키로 잠근 암호문으로만 둔다.", covers: ["owner-secrets-ciphertext-only", "connections-api-key-plain"] },
];
/** 사장님이 한 말 그대로 — kind "사장님 원문" 의 text 는 이 가운데 하나여야 한다 */
const OWNER_QUOTES = [Q_SUBMIT, Q_IDENTITY];

const ROOT = new URL("..", import.meta.url).pathname;
const PRODUCT = /^(?:lib|app|components|scripts\/agent-runner)\//;
const noExt = (file: string) => file.replace(/\.(?:m?[jt]sx?|json)$/, "").replace(/\/index$/, "");
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ID = "[\\w$]";

/**
 * 같은 길이로 가린다 — 주석은 빈칸, 문자열 · 템플릿 · 정규식은 따옴표(/)만 남기고 속을 빈칸으로. 줄바꿈과 자리는 그대로라
 * 가린 글에서 찾은 자리로 원문을 읽을 수 있다(글자 속 이름 · 주석 속 선언은 코드가 아니다)
 */
/** 같은 글을 여러 번 가리지 않게(자기 시험이 audit 을 수십 번 돈다 — CI 60초 안에) */
const memo = <T>(fn: (text: string) => T) => { const cache = new Map<string, T>(); return (text: string) => { let hit = cache.get(text); if (hit === undefined) { hit = fn(text); cache.set(text, hit); } return hit; }; };
const mask = memo(maskOnce);
function maskOnce(src: string): string {
  const out = src.split("");
  const blank = (from: number, to: number) => { for (let k = from; k < to && k < out.length; k++) if (out[k] !== "\n") out[k] = " "; };
  let i = 0, prev = "";
  const regexBefore = /^$|[(,=:[!&|?{};+\-*%<>~^]/;
  /** 코드를 읽는다 — inExpr 이면 템플릿 ${ … } 안이라 짝 없는 } 에서 멈춘다 */
  const code = (inExpr: boolean) => {
    let depth = 0;
    while (i < src.length) {
      const ch = src[i], next = src[i + 1];
      if (ch === "/" && next === "/") { const end = src.indexOf("\n", i); const stop = end < 0 ? src.length : end; blank(i, stop); i = stop; continue; }
      if (ch === "/" && next === "*") { const end = src.indexOf("*/", i + 2); const stop = end < 0 ? src.length : end + 2; blank(i, stop); i = stop; continue; }
      if (ch === "\"" || ch === "'") {
        const from = i + 1; i++;
        while (i < src.length && src[i] !== ch && src[i] !== "\n") { if (src[i] === "\\") i++; i++; }
        blank(from, i); i++; prev = "x"; continue;
      }
      if (ch === "`") {
        // 템플릿 — 글은 가리고 ${ … } 안의 코드는 코드로 둔다(그 안에서 쓴 이름은 쓴 것이다)
        let from = i + 1; i++;
        while (i < src.length && src[i] !== "`") {
          if (src[i] === "\\") { i += 2; continue; }
          if (src[i] === "$" && src[i + 1] === "{") { blank(from, i); i += 2; code(true); from = i + 1; i++; continue; }
          i++;
        }
        blank(from, i); i++; prev = "x"; continue;
      }
      if (ch === "/" && regexBefore.test(prev)) {
        const from = i + 1; i++; let inClass = false;
        while (i < src.length && (src[i] !== "/" || inClass) && src[i] !== "\n") { if (src[i] === "\\") i++; else if (src[i] === "[") inClass = true; else if (src[i] === "]") inClass = false; i++; }
        blank(from, i); i++; while (/[a-z]/i.test(src[i] ?? "")) i++;
        prev = "x"; continue;
      }
      if (inExpr && ch === "{") depth++;
      if (inExpr && ch === "}" && depth-- === 0) return; // i 는 닫는 } 자리
      if (!/\s/.test(ch)) prev = ch;
      i++;
    }
  };
  code(false);
  return out.join("");
}

/** code[open] 이 여는 괄호일 때 짝이 맞는 닫는 괄호 자리 */
function closeAt(code: string, open: number): number {
  const pairs: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
  const want = pairs[code[open]];
  let depth = 0;
  for (let j = open; j < code.length; j++) {
    if (code[j] === code[open]) depth++;
    else if (code[j] === want && --depth === 0) return j;
  }
  return code.length - 1;
}

/** 가린 코드에서 from 자리부터 몸통 하나 — { … } 짝 맞추기, 중괄호가 없으면 그 줄 끝까지 */
function bodyAt(code: string, from: number): string {
  let i = from;
  while (i < code.length && /\s/.test(code[i])) i++;
  if (code[i] !== "{") { const end = code.indexOf("\n", i); return code.slice(from, end < 0 ? code.length : end); }
  return code.slice(from, closeAt(code, i) + 1);
}

/** 문장 하나의 끝 — 괄호 깊이 0 에서 ; · 줄바꿈 · 닫는 괄호 */
function statementEnd(code: string, from: number): number {
  let depth = 0;
  for (let j = from; j < code.length; j++) {
    const ch = code[j];
    if ("({[".includes(ch)) depth++;
    else if (")}]".includes(ch)) { if (depth === 0) return j; depth--; }
    else if (depth === 0 && (ch === ";" || ch === "\n")) return j;
  }
  return code.length;
}

/** 죽은 갈래를 빈칸으로 — if (false) · if (0) · while (false) 의 몸통, false && … · 0 && … 의 오른쪽 */
const blankDead = memo(blankDeadOnce);
function blankDeadOnce(code: string): string {
  const out = code.split("");
  const blank = (from: number, to: number) => { for (let k = from; k < to && k < out.length; k++) if (out[k] !== "\n") out[k] = " "; };
  const FALSY = String.raw`(?:false|0|!\s*1|!\s*true|null|undefined|void\s+0|""|''|\x60\x60)`;
  for (const m of code.matchAll(new RegExp(String.raw`\b(?:if|while)\s*\(\s*${FALSY}\s*\)`, "g"))) {
    let i = m.index + m[0].length;
    while (i < code.length && /\s/.test(code[i])) i++;
    blank(m.index, code[i] === "{" ? closeAt(code, i) + 1 : statementEnd(code, i));
  }
  for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$.])${FALSY}\s*&&`, "g"))) blank(m.index, statementEnd(code, m.index + m[0].length));
  return out.join("");
}

/** 가린 코드에서 class 몸통 안, 깊이 1 자리인가 */
function inClassBody(code: string, at: number): boolean {
  for (const m of code.matchAll(/\bclass\s+[\w$]+[^{;]*\{/g)) {
    const open = m.index + m[0].length - 1, close = closeAt(code, open);
    if (at <= open || at >= close) continue;
    let depth = 0;
    for (let j = open; j < at; j++) { if (code[j] === "{") depth++; else if (code[j] === "}") depth--; }
    if (depth === 1) return true;
  }
  return false;
}

/** 파일 안에 그 이름의 선언이 있는가(함수 · 상수 · 클래스 · 타입 · 내보내기 목록 · 클래스 안 메서드/필드) — 주석 · 문자열은 보지 않는다 */
function declares(source: string, symbol: string) {
  const code = mask(source), s = escape(symbol);
  if (new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?!${ID})`).test(code)) return true;
  if (new RegExp(`export\\s*\\{[^}]*(?<!${ID})${s}(?!${ID})[^}]*\\}`).test(code)) return true;
  // 클래스 몸통 바로 안(깊이 1)의 메서드 · 필드만 — 들여 쓴 호출 · 객체 열쇠는 선언이 아니다
  for (const m of code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|readonly|static|async|get|set|override)\\s+)*\\*?${s}\\s*[(:=<!?]`, "gm"))) {
    if (inClassBody(code, m.index)) return true;
  }
  return false;
}

/** 기호가 함수(또는 클래스)인가 — 그러면 시험은 진짜로 불러야 한다 */
function isCallable(source: string, symbol: string) {
  const code = mask(source), s = escape(symbol);
  return new RegExp(`\\b(?:function\\*?\\s*|class\\s+)${s}(?!${ID})`).test(code)
    || new RegExp(`\\b(?:const|let|var)\\s+${s}\\s*(?::[^=]{1,200})?=\\s*(?:async\\s*)?(?:function\\b|\\([^()]*(?:\\([^()]*\\)[^()]*)*\\)\\s*(?::[^=]{1,120})?=>|${ID}+\\s*=>)`).test(code)
    || [...code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|static|async|override)\\s+)*\\*?${s}\\s*(?:<[^>]*>)?\\s*\\(`, "gm"))].some((m) => inClassBody(code, m.index));
}

type Decl = { name: string; at: number; helper: string; dead: boolean };
/** 시험 선언 — rule("…") · test("…") · it("…"), 이름 · 자리 · 도우미 · 죽은 갈래 안인가. 주석 · 문자열 속 글은 선언이 아니다 */
function declarations(src: string): Decl[] {
  const code = mask(src), live = blankDead(code), out: Decl[] = [];
  for (const m of code.matchAll(/(?<![\w.$])(rule|test|it)\s*\(\s*(["'`])/g)) {
    const q = m.index + m[0].length - 1, quote = src[q];
    let j = q + 1;
    while (j < src.length && src[j] !== quote) { if (src[j] === "\\") j++; j++; }
    if (!/^\s*,/.test(code.slice(j + 1, j + 40))) continue;
    const raw = src.slice(q + 1, j);
    if (quote === "`" && raw.includes("${")) continue;
    out.push({ name: raw.replace(/\\(.)/g, "$1"), at: m.index, helper: m[1], dead: live.slice(m.index, m.index + m[1].length) !== m[1] });
  }
  return out;
}

/** 선언 도우미가 진짜로 시험 몸통을 돌리는가 — 문제 없으면 null */
function runnerProblem(src: string, helper: string): string | null {
  const code = mask(src), live = blankDead(code), h = escape(helper);
  for (const m of src.matchAll(new RegExp(`import\\s+(?:\\{([^}]*)\\}|(${ID}+))\\s+from\\s*["']node:test["']`, "g"))) {
    if (code.slice(m.index, m.index + 6) !== "import") continue;
    if (m[2] === helper || (m[1] ?? "").split(",").some((p) => p.trim().split(/\s+as\s+/).pop() === helper)) return null;
  }
  const depthAt = (at: number) => { let d = 0; for (let j = 0; j < at; j++) { if (live[j] === "{") d++; else if (live[j] === "}") d--; } return d; };
  const all = [...live.matchAll(new RegExp(`(?:\\bfunction\\s*\\*?\\s*${h}\\s*\\(|\\b(?:const|let|var)\\s+${h}\\s*(?::[^=]{1,200})?=\\s*(?:async\\s*)?(?:function\\s*\\*?\\s*${ID}*\\s*)?\\()`, "g"))]
    .map((m) => ({ m, depth: depthAt(m.index) }));
  // 가장 바깥(얕은) 정의가 시험 선언이 쓰는 것 — 시험 몸통 안의 같은 이름 지역 함수는 그 안에서만 쓰인다
  const top = Math.min(...all.map((d) => d.depth));
  const defs = all.filter((d) => d.depth === top).map((d) => d.m);
  if (defs.length !== 1) return `${helper}() 정의가 ${defs.length}개 — node:test 에서 가져오거나 이 파일 가장 바깥에 하나만 둔다`;
  const open = defs[0].index + defs[0][0].length - 1, close = closeAt(live, open);
  const params: string[] = [];
  let depth = 0, start = open + 1;
  for (let j = open + 1; j <= close; j++) {
    const ch = live[j];
    if ("({[<".includes(ch)) depth++;
    else if ((")}]".includes(ch) || (ch === ">" && live[j - 1] !== "=")) && j !== close) depth--;
    if ((ch === "," && depth === 0) || j === close) { params.push(live.slice(start, j)); start = j + 1; }
  }
  const callback = /^\s*(?:\.\.\.)?([\w$]+)/.exec(params[1] ?? "")?.[1];
  if (!callback) return `${helper}() 에 시험 몸통 인자(두 번째)가 없다`;
  let i = close + 1;
  const brace = live.indexOf("{", i), arrow = live.indexOf("=>", i);
  i = arrow >= 0 && arrow < brace && !/^\s*\{/.test(live.slice(arrow + 2)) ? arrow + 2 : brace;
  const body = bodyAt(live, i);
  if (!new RegExp(`(?<![\\w$.])${escape(callback)}\\s*(?:\\.\\s*(?:call|apply)\\s*)?\\(`).test(body)) return `${helper}() 가 시험 몸통(${callback})을 부르지 않는다 — 선언한 시험이 돌지 않는다`;
  return null;
}

/** 시험 파일이 불러오는 기호 — { 파일(저장소 기준 · 확장자 없이): 그 파일에서 받은 이름 → 이 파일 안 이름 } (타입만 받은 것 · 주석 속 import 는 뺀다) */
function importedSymbols(testFile: string, src: string): { map: Map<string, Map<string, string>>; namespaces: string[] } {
  const code = mask(src), out = new Map<string, Map<string, string>>(), namespaces: string[] = [];
  const live = (at: number, word: string) => code.slice(at, at + word.length) === word;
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
  for (const m of src.matchAll(/import\s+(?!type\s)(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) if (live(m.index, "import")) add(m[2], m[1]);
  for (const m of src.matchAll(/import\s+\*\s+as\s+([\w$]+)\s+from\s*["']([^"']+)["']/g)) {
    if (!live(m.index, "import") || !m[2].startsWith(".")) continue;
    out.set(target(m[2]), new Map([["*", m[1]]])); namespaces.push(m[1]);
  }
  for (const m of src.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*\(?\s*await\s+import\(\s*["']([^"']+)["']/g)) if (live(m.index, m[0].slice(0, 3))) add(m[2], m[1]);
  for (const m of src.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*[^;\n]*?await\s+import\(\s*["']([^"']+)["']/g)) {
    if (!live(m.index, m[0].slice(0, 3)) || !m[2].startsWith(".")) continue;
    const names = out.get(target(m[2])) ?? new Map<string, string>();
    names.set("*", m[1]); out.set(target(m[2]), names); namespaces.push(m[1]);
    // const { a, b } = 그이름; — 꺼내 쓴 이름도 그 파일 것
    for (const d of src.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${escape(m[1])}!?\\s*[;\\n]`, "g"))) if (live(d.index, d[0].slice(0, 3))) add(m[2], d[1]);
  }
  return { map: out, namespaces };
}

/** 가린 코드에서 불러오기 문장을 빈칸으로(길이 · 자리는 그대로 — 그 안의 이름은 '쓴 것'도 '가림'도 아니다) */
function stripImports(code: string, namespaces: string[]): string {
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  let out = code.replace(/(?:const|let|var)\s*\{[^}]*\}\s*=\s*\(?\s*await\s+import\([^)]*\)/g, blank).replace(/(?:const|let|var)\s+[\w$]+\s*=\s*[^;\n]*?await\s+import\([^)]*\)/g, blank).replace(/^[ \t]*import\b[^"\']*["\'][^"\'\n]*["\'];?/gm, blank);
  for (const ns of namespaces) out = out.replace(new RegExp(`(?:const|let|var)\\s*\\{[^}]*\\}\\s*=\\s*${escape(ns)}!?\\s*(?=[;\\n])`, "g"), blank);
  return out;
}

/** 시험 파일 안에 그 이름의 지역 선언이 있는가(불러온 기호를 가린다) */
function shadows(code: string, local: string): boolean {
  const s = escape(local), word = new RegExp(`(?<![\\w$.])${s}(?![\\w$])`);
  if (new RegExp(`\\b(?:function\\*?|class|const|let|var)\\s+${s}(?![\\w$])`).test(code)) return true;
  if (new RegExp(`\\bcatch\\s*\\(\\s*${s}\\s*\\)`).test(code)) return true;
  for (const m of code.matchAll(/\b(?:const|let|var)\s*([{[])/g)) {
    const open = m.index + m[0].length - 1;
    // { 열쇠: 이름 } 의 열쇠는 묶는 이름이 아니다
    if (word.test(code.slice(open, closeAt(code, open) + 1).replace(/(?<![\w$])[\w$]+\s*:/g, " "))) return true;
  }
  /** 매개변수 목록(괄호 속)이 그 이름을 묶는가 — 타입 표기 · 기본값은 묶는 이름이 아니다 */
  const binds = (list: string) => {
    const parts: string[] = [];
    let depth = 0, start = 0;
    for (let j = 0; j < list.length; j++) {
      const ch = list[j];
      if ("({[<".includes(ch)) depth++;
      else if (")}]".includes(ch) || (ch === ">" && list[j - 1] !== "=")) depth--;
      else if (ch === "," && depth === 0) { parts.push(list.slice(start, j)); start = j + 1; }
    }
    parts.push(list.slice(start));
    return parts.some((part) => {
      const p = part.trim().replace(/^\.\.\./, "");
      if (p[0] === "{" || p[0] === "[") return word.test(p.slice(0, closeAt(p, 0) + 1).replace(/(?<![\w$])[\w$]+\s*:/g, " "));
      return /^([\w$]+)/.exec(p)?.[1] === local;
    });
  };
  for (const m of code.matchAll(/\bfunction\s*\*?\s*[\w$]*\s*\(/g)) { const open = m.index + m[0].length - 1; if (binds(code.slice(open + 1, closeAt(code, open)))) return true; }
  for (const m of code.matchAll(/=>/g)) {
    let j = m.index - 1;
    while (j >= 0 && /\s/.test(code[j])) j--;
    if (code[j] === ")") {
      // 짝 여는 괄호 찾기
      let depth = 0, k = j;
      for (; k >= 0; k--) { if (code[k] === ")") depth++; else if (code[k] === "(" && --depth === 0) break; }
      if (k >= 0 && binds(code.slice(k + 1, j))) return true;
    } else if (new RegExp(`(?<![\\w$.])${s}$`).test(code.slice(Math.max(0, j - local.length), j + 1))) return true;
  }
  return false;
}

/** 한 시험(guard)을 따진다 — 문제 없으면 null */
function guardProblem(input: Input, r: ReferenceRule, g: { file: string; test: string }): string | null {
  const m = /^scripts\/([\w-]+)\.test\.tsx?$/.exec(g.file ?? "");
  if (!m) return `'${g.file}' — 행동 시험은 scripts/<이름>.test.ts(x)`;
  if (!input.exists(g.file)) return `시험 파일 없음 ${g.file}`;
  if (!input.suites.has(m[1])) return `${g.file} 는 신뢰성 시험 목록에 없어 돌지 않는다`;
  const src = input.read(g.file), decls = declarations(src);
  const index = decls.findIndex((d) => d.name === g.test);
  if (index < 0) return `${g.file} 에 rule/test/it("${g.test}") 선언이 없다(주석 · 문자열 · 단언 문구 · 앞부분만은 안 된다)`;
  const decl = decls[index];
  if (decl.dead) return `${g.file} 의 "${g.test}" 는 죽은 갈래(if (false) · false && …) 안에 있어 돌지 않는다`;
  const runner = runnerProblem(src, decl.helper);
  if (runner) return `${g.file}: ${runner}`;
  const { map: imports, namespaces } = importedSymbols(g.file, src);
  const fileCode = stripImports(blankDead(mask(src)), namespaces);
  // 그 시험의 몸통 — 선언 뒤 첫 { 부터 짝이 맞는 } 까지(다음 선언 · 파일 끝까지 늘어나지 않는다)
  const after = fileCode.slice(decl.at, decls[index + 1]?.at ?? src.length);
  const open = after.indexOf("{"), arrow = after.indexOf("=>");
  const bodyFrom = open >= 0 && (arrow < 0 || open < arrow + 4 || !/=>\s*[^{\s]/.test(after.slice(arrow, arrow + 6))) ? open : arrow + 2;
  const own = bodyAt(after, bodyFrom);
  // 규칙 id 가 그 시험 몸통(원문 — 주석 · 글자 포함)에 적혀 있어야 한다: 시험과 규칙 줄의 이음을 사람이 읽고 검토할 수 있게
  const rawBody = src.slice(decl.at + bodyFrom, decl.at + bodyFrom + own.length);
  if (!new RegExp(`(?<![\\w-])${escape(r.id)}(?![\\w-])`).test(rawBody)) return `${g.file} 의 "${g.test}" 몸통에 규칙 id ${r.id} 가 없다 — 몸통 안에 // 규칙 표: ${r.id} 로 이어 둔다(상관없는 기호 · 시험으로 ✅ 를 만들지 못하게)`;
  // 시험 안에서 부른 이 파일의 도우미(함수 · 화살표 상수) 한 단계까지 — 도우미 몸통이 기호를 부르면 그 시험이 부른 것이다
  const helpers = [...fileCode.matchAll(/(?:function\s+([\w$]+)\s*\(|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[\w$]+)\s*(?::[^=]{1,80})?=>)/g)]
    .map((h) => ({ name: h[1] ?? h[2], body: bodyAt(fileCode, h[1] ? fileCode.indexOf("{", h.index + h[0].length) : h.index + h[0].length) }))
    .filter((h) => new RegExp(`(?<![\\w$.])${escape(h.name)}\\s*\\(`).test(own));
  const block = [own, ...helpers.map((h) => h.body)].join("\n");
  /** 진짜 부르기 — 이름( · 이름?.( · 이름<T>( (뒤에 { 가 오면 메서드 선언이지 부르기가 아니다) */
  const callsIn = (text: string, pattern: string) => [...text.matchAll(new RegExp(`${pattern}\\s*(?:\\?\\.)?\\s*(?:<[^<>()]*>)?\\s*\\(`, "g"))].some((c) => {
    const close = closeAt(text, c.index + c[0].length - 1);
    return !/^\s*(?::[^{;=]{1,80})?\{/.test(text.slice(close + 1, close + 90));
  });
  /** 상수 읽기 — 객체 열쇠({ 이름: … }) · void · typeof 는 읽은 것이 아니다 */
  const reads = (text: string, local: string) => new RegExp(`(?<![\\w$.])${escape(local)}(?![\\w$])`).test(
    text.replace(new RegExp(`([{,]\\s*)${escape(local)}(\\s*:)`, "g"), "$1 $2").replace(new RegExp(`\\b(?:void|typeof)\\s+${escape(local)}(?![\\w$])`, "g"), " "));
  const problems: string[] = [];
  const ok = r.enforcedBy.some((ref) => {
    const { file, symbol } = splitEnforced(ref);
    const names = imports.get(noExt(file));
    if (!names) { problems.push(`${file} 를 불러오지 않는다`); return false; }
    const local = names.get(symbol), ns = names.get("*");
    const callable = input.exists(file) && isCallable(input.read(file), symbol);
    if (local) {
      if (shadows(fileCode, local)) { problems.push(`${symbol} 를 시험 파일 안 같은 이름 지역 선언이 가린다`); return false; }
      const pattern = `(?<![\\w$.])${escape(local)}`;
      if (callable ? callsIn(block, pattern) : reads(block, local)) return true;
      problems.push(callable ? `${symbol}( 를 그 시험 안에서 부르지 않는다(void · typeof · 객체 열쇠 · 이름만 적기는 부른 것이 아니다)` : `${symbol} 를 그 시험 안에서 읽지 않는다`);
      return false;
    }
    if (ns) {
      if (shadows(fileCode, ns)) { problems.push(`${ns} 를 지역 선언이 가린다`); return false; }
      const pattern = `(?<![\\w$])${escape(ns)}[!?]?\\.${escape(symbol)}(?![\\w$])`;
      if (callable ? callsIn(block, pattern) : new RegExp(pattern).test(block)) return true;
      problems.push(`${ns}.${symbol} 를 그 시험 안에서 ${callable ? "부르지" : "읽지"} 않는다`);
      return false;
    }
    problems.push(`${file} 에서 ${symbol} 를 불러오지 않는다`);
    return false;
  });
  if (!ok) return `${g.file} 의 "${g.test}" 가 enforcedBy 기호를 불러와 코드로 쓰지 않는다(${r.enforcedBy.join(", ") || "enforcedBy 없음"}) — ${problems.join(" · ") || "확인할 기호 없음"}`;
  return null;
}

/** whyNot 이 그 줄을 다루는(covers) 결정 번호를 드는가 — 상관없는 결정을 근거로 들면 안 된다 */
const citesDecision = (input: Input, text: string | undefined, r: ReferenceRule) =>
  typeof text === "string" && text.length >= 20 && [...text.matchAll(/\bD\d+\b/g)].some((m) => input.decisions.some((d) => d.id === m[0] && (d.covers ?? []).includes(r.id)));
const testsPass = (input: Input, r: ReferenceRule) => r.guardedBy.length > 0 && r.guardedBy.every((g) => !guardProblem(input, r, g));

/** main 의 상태를 판단한다 — CI 에서 못 읽으면 문제, 처음(표 · 기준표 둘 다 없음)이면 알림 */
function mainVerdict(state: MainState, ci: boolean): { main: ReferenceRule[] | null; problems: string[]; notice: string } {
  if (state.kind === "ok") return { main: state.rules, problems: [], notice: `main(${state.ref}) 의 표 ${state.rules.length}줄과 비교한다` };
  if (state.kind === "absent") return { main: null, problems: [], notice: `처음 — main(${state.ref}) 에 규칙 표와 기준표가 둘 다 없어 이번 한 번은 main 과 비교하지 않는다(첫 도입 PR)` };
  if (ci) return { main: null, problems: [`CI 에서 main(${state.ref}) 의 표를 읽지 못했다(${state.why}) — 워크플로에서 origin/main 을 받아 와야 한다`], notice: "" };
  return { main: null, problems: [], notice: `경고: main(${state.ref}) 을 읽지 못해(${state.why}) main 비교를 건너뛴다 — git fetch origin main 뒤 다시 돌린다. CI 에서는 실패한다` };
}

/** 표 글에서 참고 앱 이름이 나온 자리(해시로 본다 — 이름을 저장소에 적지 않으려고) */
const nameHits = memo((text: string) => {
  const NAMES: [number, string][] = [[2, "6772b134ff2b116c50dc1cdfb94b255dfa160731a1aad557cf26159e25dbc41d"], [6, "6d08a4e630e4aa0d5cd873e65aea0a23df42de61073ecb49ef17158fe6a9dcea"]];
  const lower = text.toLowerCase(), out: number[] = [];
  for (const [len, hash] of NAMES) for (let i = 0; i + len <= lower.length; i++) {
    if (createHash("sha256").update(lower.slice(i, i + len)).digest("hex") === hash) { out.push(i); break; }
  }
  return out;
});

/** 검사 모두 — { 검사 이름: 문제 목록 } */
function audit(input: Input): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const put = (name: string, problem: string) => (out[name] ??= []).push(problem);
  const { rules } = input;

  const S1 = CHECKS[0];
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

  const S2 = CHECKS[1];
  for (const r of rules) for (const ref of r.enforcedBy) {
    const { file, symbol } = splitEnforced(ref);
    if (!symbol) put(S2, `${r.id} '${ref}' 는 파일:기호`);
    else if (!PRODUCT.test(file)) put(S2, `${r.id} ${file} 는 제품 코드(lib · app · components · 작업 서버)가 아니다`);
    else if (!input.exists(file)) put(S2, `${r.id} 파일 없음 ${file}`);
    else if (!declares(input.read(file), symbol)) put(S2, `${r.id} ${file} 에 '${symbol}' 선언 없음`);
  }
  for (const r of rules) if ((r.verdict === "✅" || r.verdict === "⚠") && !r.enforcedBy.length) put(S2, `${r.id} ✅ · ⚠ 인데 지키는 코드가 없다(❌ 로)`);

  const S3 = CHECKS[2];
  for (const r of rules) {
    if (r.verdict === "✅" && !r.guardedBy.length) put(S3, `${r.id} ✅ 인데 guardedBy 없음(시험을 더하거나 ⚠ 로)`);
    for (const g of r.guardedBy) { const p = guardProblem(input, r, g); if (p) put(S3, `${r.id} ${p}`); }
  }

  const S4 = CHECKS[3];
  for (const v of ["⚠", "❌"] as const) {
    const now = rules.filter((r) => r.verdict === v).map((r) => r.id), base = input.baseline[v] ?? [];
    const added = now.filter((id) => !base.includes(id)), gone = base.filter((id) => !now.includes(id));
    if (added.length) put(S4, `${v} 가 기준표에 없다: ${added.join(", ")} — scripts/rules-inventory-baseline.json 에 올리고, main 과 비교(8)를 통과해야 한다`);
    if (gone.length) put(S4, `기준표의 ${v} 가 표에서 ${v} 가 아니다: ${gone.join(", ")} — 고쳤으면 기준표에서 뺀다`);
  }

  const S5 = CHECKS[4];
  for (const r of rules) {
    if (r.verdict === "🚫" && !(citesDecision(input, r.whyNot, r) && r.whyNot!.includes("대신"))) put(S5, `${r.id} 🚫 의 whyNot 에 이 줄을 다루는(covers) 결정 번호(D…) · '대신' 하는 일 · 20자 이상이 필요하다`);
    if (r.verdict !== "🚫" && r.whyNot && !citesDecision(input, r.whyNot, r)) put(S5, `${r.id} 🚫 가 아닌 줄의 whyNot 은 이 줄을 다루는(covers) 결정 번호(D…)를 든다`);
  }

  const S6 = CHECKS[5];
  const pick = (d: OwnerDecision) => ({ id: d.id, date: d.date, kind: d.kind, text: d.text, meaning: d.meaning, source: d.source, covers: d.covers });
  const want = JSON.stringify(OWNER_DECISIONS_EXPECTED.map(pick)), got = JSON.stringify(input.decisions.map(pick));
  if (want !== got) put(S6, `ownerDecisions 가 결정 원문과 다르다(sha256 ${createHash("sha256").update(got).digest("hex").slice(0, 12)} ≠ ${createHash("sha256").update(want).digest("hex").slice(0, 12)})`);
  for (const d of input.decisions) {
    if (d.kind === OWN && !OWNER_QUOTES.includes(d.text)) put(S6, `${d.id} 는 "사장님 원문" 인데 사장님 말 그대로가 아니다 — 원문이 아니면 "${OPS}" + source`);
    if (d.kind === OPS && !d.source) put(S6, `${d.id} 운영 규칙은 출처(source)를 적는다`);
    if (d.kind !== OWN && d.kind !== OPS) put(S6, `${d.id} kind '${d.kind}'`);
    if (!rules.some((r) => r.source.doc === "owner" && r.source.section === d.id)) put(S6, `결정 ${d.id} 를 따르는 규칙 줄이 없다`);
    if (!Array.isArray(d.covers) || !d.covers.length) put(S6, `결정 ${d.id} 에 다루는 줄(covers)이 없다`);
    for (const id of d.covers ?? []) if (!rules.some((r) => r.id === id)) put(S6, `결정 ${d.id} covers 의 ${id} 가 표에 없다`);
    for (const r of rules) if (r.source.doc === "owner" && r.source.section === d.id && !(d.covers ?? []).includes(r.id)) put(S6, `결정 ${d.id} 를 따르는 줄 ${r.id} 가 covers 에 없다`);
  }

  const S7 = CHECKS[6];
  // 이름 자체를 저장소에 적지 않으려고 해시로 본다(글자 수, sha256 — scripts/measured-registry.test.ts 와 같은 값)
  const NAMES: [number, string][] = [[2, "6772b134ff2b116c50dc1cdfb94b255dfa160731a1aad557cf26159e25dbc41d"], [6, "6d08a4e630e4aa0d5cd873e65aea0a23df42de61073ecb49ef17158fe6a9dcea"]];
  for (const at of nameHits(input.tableText)) put(S7, `참고 앱 이름이 ${at} 자리에 있다`);
  const leak = input.tableText.match(/https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|org|net|io|kr|co)\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|[\w.+-]+@[a-z][\w-]*\.[a-z]{2,}/i);
  if (leak) put(S7, `공개하면 안 되는 글: ${leak[0]}`);

  const S8 = CHECKS[7];
  if (input.mainRules) {
    const RANK: Record<string, number> = { "✅": 0, "⚠": 1, "❌": 2 };
    for (const prev of input.mainRules) {
      const r = rules.find((x) => x.id === prev.id);
      if (!r) { put(S8, `main 의 ${prev.verdict} 줄 ${prev.id} 가 표에서 사라졌다 — 지우지 말고 판정을 바꾼다`); continue; }
      if (prev.rule !== r.rule && !(typeof r.textChangedBecause === "string" && r.textChangedBecause.length >= 10)) put(S8, `${r.id} 의 rule 문장이 main 과 다르다 — 까닭을 textChangedBecause 에 적는다(같은 id 로 몰래 바꾸지 않는다)`);
      if (r.verdict === prev.verdict) continue;
      const decided = citesDecision(input, r.whyNot, r);
      if (r.verdict === "🚫" && !decided) put(S8, `${r.id} 가 ${prev.verdict} → 🚫 — 결정 번호(D…)를 든 whyNot 이 필요하다`);
      else if (r.verdict !== "🚫" && prev.verdict !== "🚫" && RANK[r.verdict] > RANK[prev.verdict] && !decided) put(S8, `${r.id} 가 ${prev.verdict} → ${r.verdict} 로 나빠졌다 — 결정 번호(D…)를 든 whyNot 이 필요하다`);
      else if (r.verdict === "⚠" && (prev.verdict === "❌" || prev.verdict === "🚫") && !testsPass(input, r)) put(S8, `${r.id} 가 ${prev.verdict} → ⚠ — 만든 코드를 부르는 행동 시험(guardedBy)이 필요하다`);
    }
    for (const r of rules) {
      if (input.mainRules.some((x) => x.id === r.id)) continue;
      if (r.verdict === "⚠" && !testsPass(input, r) && !citesDecision(input, r.whyNot, r)) put(S8, `${r.id} 새 ⚠ 줄 — 행동 시험이나 결정 번호(D…)를 든 whyNot 이 필요하다`);
      if (r.verdict === "❌" && !citesDecision(input, r.whyNot, r)) put(S8, `${r.id} 새 ❌ 줄 — 결정 번호(D…)를 든 whyNot 이 필요하다`);
    }
  }

  const S9 = CHECKS[8];
  for (const r of rules) if (r.verdict === "✅") for (const ref of r.enforcedBy) {
    const { file, symbol } = splitEnforced(ref);
    if (symbol && input.exists(file) && !input.usedInProduct(file, symbol)) put(S9, `${r.id} ${ref} 를 제품 코드가 쓰지 않는다(시험만 부른다) — 제품 길에 잇거나 ⚠ 로`);
  }

  const S10 = CHECKS[9];
  for (const r of rules) if (r.verdict === "✅") for (const g of r.guardedBy) {
    const lines = input.passed(g.file);
    if (!lines) put(S10, `${r.id} ${g.file} 를 돌린 출력이 없다`);
    else if (!lines.has(g.test)) put(S10, `${r.id} ${g.file} 를 돌렸는데 "${g.test}" 통과 줄(ok 이름)이 없다 — 부르지 않는 함수 · 조건 · return 뒤 · 삼킨 오류 속 시험은 돌지 않는다`);
    else if (!(lines.get(g.test)! >= 1)) put(S10, `${r.id} ${g.file} 의 "${g.test}" 는 통과 줄만 있고 단언(node:assert)을 하나도 부르지 않았다 — 몸통을 돌리지 않고 ok 만 찍는 도우미는 안 된다`);
  }

  const S11 = CHECKS[10];
  const workflow = input.exists(PR_WORKFLOW) ? input.read(PR_WORKFLOW) : "";
  const plus = workflow.match(/git fetch[^\n]*\s\+main:refs\/remotes\/origin\/main/g)?.length ?? 0;
  const bare = workflow.match(/git fetch[^\n]*\sorigin\s+main:refs\/remotes\/origin\/main/g)?.length ?? 0;
  if (plus !== 1) put(S11, `${PR_WORKFLOW} 에 +main:refs/remotes/origin/main 받기가 ${plus}번 — 정확히 한 번(다른 PR 이 같은 단계를 더하면 하나로 합친다)`);
  if (bare) put(S11, `${PR_WORKFLOW} 에 + 없는 main 받기가 ${bare}번 — origin/main 이 이미 있으면 빨리 감기가 아니라 실패한다`);
  return out;
}

const PR_WORKFLOW = ".github/workflows/pr-checks.yml";
const CHECKS = [
  "1) 줄마다 id · source(문서 · 절) · area · rule · verdict, id 는 하나뿐",
  "2) enforcedBy 의 파일에 그 기호의 선언이 있다",
  "3) guardedBy 는 살아 있는 rule/test/it 선언 이름 그대로 · 몸통을 돌리는 도우미 · 매 PR 돌고 · enforcedBy 기호를 불러와 그 시험 안에서 부른다 — ✅ 는 하나 이상",
  "4) ⚠ · ❌ 는 기준표와 정확히 같다",
  "5) 🚫 줄에는 결정 번호 · 대신 하는 일을 든 whyNot",
  "6) 결정이 글자 하나까지 그대로 · 사장님 원문은 사장님 말 그대로 · 결정마다 따르는 줄",
  "7) 공개 저장소 — 참고 앱 이름 · 주소 · 메일 없음",
  "8) main 과 비교 — 줄을 지우지 않고 · 나빠지면 결정 번호 · ⚠ 로 오르면 행동 시험 · 새 ⚠ · ❌ 는 근거 · 문장을 바꾸면 까닭",
  "9) ✅ 줄의 기호는 시험 밖 제품 코드에서도 쓰인다",
  "10) ✅ 줄이 드는 시험을 실제로 돌려 통과 줄(ok 이름)과 그 시험이 부른 단언(1개 이상)을 본다",
  "11) PR 검사는 main 을 + 로 한 번만 받는다(+main:refs/remotes/origin/main 단계 하나)",
];

/* ── 진짜 표 ── */
const readCache = new Map<string, string>();
const read = (file: string) => { let text = readCache.get(file); if (text === undefined) { text = readFileSync(join(ROOT, file), "utf8"); readCache.set(file, text); } return text; };
const TABLE = "lib/rules/reference-rules.json", BASELINE = "scripts/rules-inventory-baseline.json";
const baseline = JSON.parse(read(BASELINE)) as Baseline;
const CI = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
/** main 을 읽는다 — 내 컴퓨터에서만 RULES_INVENTORY_MAIN_REF 로 비교할 곳을 바꿀 수 있다(조작 시험용, CI 에서는 무시) */
function readMain(): MainState {
  const ref = (!CI && process.env.RULES_INVENTORY_MAIN_REF) || "origin/main";
  const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try { git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]); } catch { return { kind: "unreachable", ref, why: `${ref} 가 없다` }; }
  const has = (file: string) => { try { git(["cat-file", "-e", `${ref}:${file}`]); return true; } catch { return false; } };
  const hasTable = has(TABLE), hasBaseline = has(BASELINE);
  if (!hasTable && !hasBaseline) return { kind: "absent", ref };
  if (!hasTable) return { kind: "unreachable", ref, why: "기준표만 있고 규칙 표가 없다" };
  try { return { kind: "ok", ref, rules: (JSON.parse(git(["show", `${ref}:${TABLE}`])) as { rules: ReferenceRule[] }).rules }; }
  catch (error) { return { kind: "unreachable", ref, why: `표를 읽지 못함: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}` }; }
}
const MAIN = mainVerdict(readMain(), CI);
const suites = (() => {
  const runner = read("scripts/reliability-tests.mts"), names = new Set<string>();
  for (const block of runner.matchAll(/(?:const suites = \[|suites\.push\()([^\])]*)/g)) for (const m of block[1].matchAll(/"([^"]+)"/g)) names.add(m[1]);
  return names;
})();
/** 제품 코드 — lib · app · components · mobile · 작업 서버(scripts/agent-runner 의 개발 도구 빼고) · 뿌리 진입 파일. 시험 파일은 뺀다 */
const productCode = (() => {
  let cache: Map<string, string> | null = null;
  const DEV_ONLY = /^scripts\/agent-runner\/(?:e2e|fake-|probe|connect-probe|card-shots)/;
  const walk = (dir: string, out: string[]) => {
    if (!existsSync(join(ROOT, dir))) return;
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!/^(?:node_modules|\.next|build|dist|ios|android|Pods)$/.test(entry.name)) walk(rel, out); }
      else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name) && !/\.test\./.test(entry.name) && !DEV_ONLY.test(rel)) out.push(rel);
    }
  };
  return () => {
    if (cache) return cache;
    const files: string[] = ["middleware.ts", "cloudflare-worker.ts"].filter((f) => existsSync(join(ROOT, f)));
    for (const dir of ["lib", "app", "components", "mobile", "scripts/agent-runner"]) walk(dir, files);
    cache = new Map(files.map((f) => [f, readFileSync(join(ROOT, f), "utf8")]));
    return cache;
  };
})();
type ImportEdge = { target: string; names: Map<string, string>; ns: string[]; all: boolean; reexport: boolean; dynamicAny: boolean };
/** 제품 코드 연결 — 파일마다 { 원문, 가린 코드, 불러오기 목록 } */
type ProductGraph = Map<string, { code: string; edges: ImportEdge[] }>;
/** 원문 파일 묶음으로 불러오기 그래프를 만든다(상대 경로만 — 이 저장소는 별칭을 쓰지 않는다) */
function productGraph(files: Map<string, string>): ProductGraph {
  const resolve = (from: string, spec: string) => {
    if (!spec.startsWith(".")) return null;
    const base = normalize(join(dirname(from), spec)).replace(/\.(?:m?js)$/, "");
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) if (files.has(c)) return c;
    return null;
  };
  const names = (list: string) => {
    const out = new Map<string, string>();
    for (const raw of list.split(",")) {
      const part = raw.trim();
      if (!part || part.startsWith("type ")) continue;
      const [from, as] = part.split(/\s+as\s+|\s*:\s*/).map((x) => x.trim());
      if (/^[\w$]+$/.test(from)) out.set(from, as && /^[\w$]+$/.test(as) ? as : from);
    }
    return out;
  };
  const graph: ProductGraph = new Map();
  for (const [file, raw] of files) {
    const code = mask(raw), edges: ImportEdge[] = [];
    const live = (at: number, word: string) => code.slice(at, at + word.length) === word;
    const edge = (spec: string, over: Partial<ImportEdge>) => { const target = resolve(file, spec); if (target) edges.push({ target, names: new Map(), ns: [], all: false, reexport: false, dynamicAny: false, ...over }); };
    for (const m of raw.matchAll(/import\s+(?!type\s)(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+([\w$]+))?\s*from\s*["']([^"']+)["']/g)) if (live(m.index, "import")) edge(m[4], { names: names(m[2] ?? ""), ns: m[3] ? [m[3]] : [] });
    for (const m of raw.matchAll(/export\s+(?!type\s)\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)) if (live(m.index, "export")) edge(m[2], { names: names(m[1]), reexport: true });
    for (const m of raw.matchAll(/export\s+\*\s+from\s*["']([^"']+)["']/g)) if (live(m.index, "export")) edge(m[1], { all: true, reexport: true });
    for (const m of raw.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*\(?\s*await\s+import\(\s*["']([^"']+)["']/g)) if (live(m.index, m[0].slice(0, 3))) edge(m[2], { names: names(m[1]) });
    for (const m of raw.matchAll(/(?:const|let|var)\s+([\w$]+)\s*=\s*\(?\s*await\s+import\(\s*["']([^"']+)["']/g)) if (live(m.index, m[0].slice(0, 3))) edge(m[2], { ns: [m[1]] });
    for (const m of raw.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) if (live(m.index, "import")) edge(m[1], { dynamicAny: true });
    graph.set(file, { code, edges });
  }
  return graph;
}

/**
 * 그 기호를 제품 코드가 쓰는가 — 이름이 같은 글자가 아니라 파일 + 내보내기로 본다.
 *   내보낸 기호   다른 제품 파일이 그 파일에서 그 이름을 불러와(import · 다시 내보내기 한 단계 · 이름 공간 ns.이름) 쓴다
 *   클래스 멤버   그 클래스를 불러온 제품 파일이 .멤버 를 쓰거나, 같은 파일이 this.멤버 로 쓰고 그 클래스를 누가 불러온다
 *   안 내보낸 것  같은 파일이 선언 말고도 쓰고, 그 파일을 다른 제품 파일이 불러온다
 *   app 의 route · page · layout 이 내보내는 GET · POST · default 등은 들어가는 곳이라 쓰인 것으로 본다
 */
function usedIn(graph: ProductGraph, file: string, symbol: string): boolean {
  const own = graph.get(file);
  if (!own) return false;
  const s = escape(symbol), code = own.code;
  const word = (name: string) => new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`, "g");
  const prop = (text: string, name: string) => new RegExp(`\\.\\s*${escape(name)}(?![\\w$])`).test(text);
  /** target 의 name 을 쓰는 제품 파일이 있는가(member 가 있으면 그 파일이 .member 도 쓴다) — 다시 내보내기는 한 단계 따라간다 */
  const importers = (target: string, name: string | null, member: string | null, depth = 0): boolean => {
    for (const [f, node] of graph) {
      if (f === target) continue;
      for (const e of node.edges) {
        if (e.target !== target) continue;
        const okMember = (text: string) => !member || prop(text, member);
        if (name === null) { if (!e.reexport || depth < 1 && importers(f, null, member, depth + 1)) return true; continue; }
        const local = e.names.get(name);
        if (local) {
          if (e.reexport) { if (depth < 1 && importers(f, local, member, depth + 1)) return true; }
          else if ((node.code.match(word(local))?.length ?? 0) >= 2 && okMember(node.code)) return true;
        }
        for (const ns of e.ns) if (new RegExp(`(?<![\\w$])${escape(ns)}\\s*\\??\\.\\s*${escape(name)}(?![\\w$])`).test(node.code) && okMember(node.code)) return true;
        if (e.all && depth < 1 && importers(f, name, member, depth + 1)) return true;
        if (e.dynamicAny && prop(node.code, name) && okMember(node.code)) return true;
      }
    }
    return false;
  };
  const sameFileUse = () => {
    const hits = code.match(word(symbol))?.length ?? 0;
    const decl = code.match(new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?![\\w$])`, "g"))?.length ?? 0;
    const listed = [...code.matchAll(/export\s*\{[^}]*\}/g)].filter((m) => word(symbol).test(m[0])).length;
    const member = [...code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|readonly|static|async|get|set|override)\\s+)*\\*?${s}\\s*[(:=<!?]`, "gm"))].filter((m) => inClassBody(code, m.index)).length;
    return hits - decl - listed - member > 0;
  };
  if (/^app\/.*\/(?:route|page|layout)\.tsx?$/.test(file) && /^(?:GET|POST|PUT|PATCH|DELETE|default|metadata|generateMetadata|dynamic)$/.test(symbol)) return true;
  const topLevel = new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?![\\w$])`).test(code);
  const exported = new RegExp(`\\bexport\\s+(?:default\\s+)?(?:declare\\s+)?(?:async\\s+)?(?:abstract\\s+)?(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?![\\w$])`).test(code)
    || [...code.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)].some((m) => word(symbol).test(m[1]));
  if (exported) return importers(file, symbol, null) || (sameFileUse() && importers(file, null, null));
  if (!topLevel) {
    // 클래스 멤버 — 둘러싼 클래스 이름
    for (const m of code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|readonly|static|async|get|set|override)\\s+)*\\*?${s}\\s*[(:=<!?]`, "gm"))) {
      if (!inClassBody(code, m.index)) continue;
      const cls = [...code.slice(0, m.index).matchAll(/\bclass\s+([\w$]+)/g)].pop()?.[1];
      if (cls && (importers(file, cls, symbol) || (new RegExp(`\\bthis\\s*\\.\\s*${s}(?![\\w$])`).test(code) && importers(file, cls, null)))) return true;
    }
    return false;
  }
  return sameFileUse() && importers(file, null, null);
}

let graph: ProductGraph | null = null;
const usedInProduct = (file: string, symbol: string) => usedIn((graph ??= productGraph(productCode())), file, symbol);
/** 시험 출력 → { 통과한 시험 이름: 그 시험이 부른 단언 수 } — scripts/assert-counter.cjs 가 통과 줄마다 덧붙인 "##asserts <수> <이름>" 줄을 읽는다 */
const passLines = (out: string) => new Map([...out.matchAll(/^##asserts (\d+) (.+?)\s*$/gm)].map((m) => [m[2], Number(m[1])] as [string, number]));
// 시험 파일을 동시에 돌리려고 나머지를 async 안에 둔다(이 파일은 cjs 로 바뀌어 맨 위 await 를 못 쓴다)
void (async () => {
/** ✅ 줄이 드는 시험 파일을 돌린 출력 — 신뢰성 시험 안에서는 그 실행이 남긴 기록(RELIABILITY_LOG_DIR)을 읽고, 따로 돌리면 여기서 돌린다(같은 방식: 비밀 지움 · 바깥 연결 막음) */
const runOutputs = new Map<string, string | null>();
{
  const files = [...new Set(REFERENCE_RULES.filter((r) => r.verdict === "✅").flatMap((r) => r.guardedBy.map((g) => g.file)))];
  const LOG_DIR = process.env.RELIABILITY_LOG_DIR;
  if (LOG_DIR) for (const f of files) {
    const log = join(LOG_DIR, `${f.replace(/^scripts\/|\.test\.tsx?$/g, "")}.log`);
    runOutputs.set(f, existsSync(log) ? readFileSync(log, "utf8") : null);
  }
  else {
    const env: Record<string, string | undefined> = { NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" };
    for (const [key, value] of Object.entries(process.env)) if (!/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|DATABASE_URL/.test(key) && !(key in env)) env[key] = value;
    const runOne = (f: string) => new Promise<void>((done) => {
      const url = new URL(`../${f}`, import.meta.url).href;
      const child = spawn(process.execPath, ["--require", join(ROOT, "scripts/ledger-test-runtime.cjs"), "--require", join(ROOT, "scripts/assert-counter.cjs"), "--import", "tsx", "--input-type=module", "-e", `globalThis.fetch = async () => { throw new Error('External network disabled in reliability tests'); }; await import(${JSON.stringify(url)});`], { cwd: ROOT, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] as const });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => { out += chunk.toString("utf8"); });
      child.stderr.resume();
      const timer = setTimeout(() => child.kill("SIGTERM"), 120_000);
      child.on("close", () => { clearTimeout(timer); runOutputs.set(f, out); done(); });
      child.on("error", () => { clearTimeout(timer); runOutputs.set(f, null); done(); });
    });
    const queue = [...files];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let f = queue.shift(); f; f = queue.shift()) await runOne(f); }));
  }
}
const REAL: Input = {
  rules: REFERENCE_RULES, decisions: OWNER_DECISIONS, baseline, mainRules: MAIN.main, tableText: read(TABLE), suites, read, exists: (file) => existsSync(join(ROOT, file)),
  usedInProduct,
  passed: (file) => { const out = runOutputs.get(file); return out == null ? null : passLines(out); },
};

const failures: string[] = [];
function report(name: string, problems: string[] | undefined) {
  if (!problems?.length) { console.log(`ok   ${name}`); return; }
  failures.push(name);
  console.log(`FAIL ${name}\n     ${problems.slice(0, 60).join("\n     ")}${problems.length > 60 ? `\n     … ${problems.length - 60}개 더` : ""}`);
}

/* ── 0) 자기 시험: 망가뜨린 표 · 시험 파일은 실패해야 한다 ── */
{
  const problems: string[] = [];
  const clone = (): ReferenceRule[] => JSON.parse(JSON.stringify(REFERENCE_RULES));
  const withFiles = (files: Record<string, string>, over: Partial<Input> = {}): Input => ({
    ...REAL, mainRules: null, suites: new Set([...REAL.suites, ...Object.keys(files).map((f) => f.replace(/^scripts\/|\.test\.tsx?$/g, ""))]),
    read: (f) => files[f] ?? REAL.read(f), exists: (f) => f in files || REAL.exists(f),
    // 가짜 시험 파일은 돌리지 않는다 — 살아 있는 선언이 통과했다고 친다(돌리기 검사는 따로 자기 시험)
    passed: (f) => (f in files ? new Map(declarations(files[f]).filter((d) => !d.dead).map((d) => [d.name, 1] as [string, number])) : REAL.passed(f)), ...over,
  });
  const hits = (input: Input, check: string, id: string) => Object.entries(audit(input)).some(([name, list]) => name.startsWith(check) && list.some((p) => p.includes(id)));
  const expectFail = (label: string, input: Input, check: string, id: string) => { if (!hits(input, check, id)) problems.push(`망가뜨린 표가 통과했다 — ${label}`); };
  const expectPass = (label: string, input: Input, id: string) => {
    const bad = Object.values(audit(input)).flat().filter((p) => p.includes(id));
    if (bad.length) problems.push(`멀쩡한 표가 실패했다(자기 시험 기준이 틀림) — ${label}: ${bad[0]}`);
  };
  const FAKE = "scripts/rules-inventory-fake.test.ts", FID = "approval-fake-guard";
  const fakeRow = (test: string): ReferenceRule => ({ id: FID, source: { doc: "02", section: "자기 시험" }, area: "approval", rule: "자기 시험용 가짜 줄", verdict: "✅", enforcedBy: ["lib/agent/run/guard.ts:pressTier"], guardedBy: [{ file: FAKE, test }] });
  const HEAD = `import assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\nimport { pressTier } from "../lib/agent/run/guard";\n`;
  const RUN = `async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log("ok", name); }\n`;
  const GOOD = `rule("가) 진짜 이름 — 끝까지", () => {\n  // ── 주석 이름 ── 규칙 표: approval-fake-guard\n  assert.equal(pressTier(null, "submit", "x"), "hand", "단언 문구");\n});\n`;
  const fake = (label: string, body: string, test: string, pass = false, head = HEAD + RUN) => {
    const input = withFiles({ [FAKE]: head + body }, { rules: [...clone(), fakeRow(test)] });
    if (pass) expectPass(label, input, FID); else expectFail(label, input, "3)", FID);
  };
  fake("T0 정상(대조군)", GOOD, "가) 진짜 이름 — 끝까지", true);
  fake("T7b 도우미 한 단계(대조군)", `function h1() { return pressTier(null, "submit", "x"); }\nrule("x1", () => { /* approval-fake-guard */ assert.equal(h1(), "hand"); });\n`, "x1", true);
  fake("T0b node:test 의 test(대조군)", `test("x1", () => { /* approval-fake-guard */ assert.equal(pressTier(null, "submit", "x"), "hand"); });\n`, "x1", true, `import { test } from "node:test";\n` + HEAD);
  fake("T1 앞부분만 쓴 이름", GOOD, "가) 진짜 이름");
  fake("T15 시험 몸통에 규칙 id 가 없음(상관없는 시험으로 ✅)", GOOD.replace(" 규칙 표: approval-fake-guard", ""), "가) 진짜 이름 — 끝까지");
  fake("T15b 규칙 id 가 몸통 밖(시험 이름 앞 주석)에만", "// approval-fake-guard\n" + GOOD.replace(" 규칙 표: approval-fake-guard", ""), "가) 진짜 이름 — 끝까지");
  fake("T2 주석을 이름으로", GOOD, "── 주석 이름 ──");
  fake("T2b 단언 문구를 이름으로", GOOD, "단언 문구");
  fake("T3 불러오기만", `rule("x1", () => { assert.ok(true); /* pressTier(null) */ });\n`, "x1");
  fake("T4 소스 글자만 읽기", `rule("x1", () => { assert.ok(readFileSync("lib/agent/run/guard.ts", "utf8").includes("pressTier")); });\n`, "x1");
  fake("T5 타입만 불러오기", `rule("x1", () => { const x: typeof pressTier | null = null; void x; });\n`, "x1", false, `import type { pressTier } from "../lib/agent/run/guard";\n` + RUN);
  fake("T5b import { type pressTier }", `rule("x1", () => { const x: typeof pressTier | null = null; void x; });\n`, "x1", false, `import { type pressTier } from "../lib/agent/run/guard";\n` + RUN);
  fake("T6 부르는 글이 문자열 · 템플릿 안", "rule(\"x1\", () => { const s = \"pressTier(null)\", t = `pressTier(1)`; assert.ok(s + t); });\n", "x1");
  fake("T8 void pressTier", `rule("x1", () => { void pressTier; assert.ok(true); });\n`, "x1");
  fake("T8b typeof pressTier", `rule("x1", () => { assert.equal(typeof pressTier, "function"); });\n`, "x1");
  fake("T10 rule 이 몸통을 돌리지 않음", GOOD, "가) 진짜 이름 — 끝까지", false, HEAD + `function rule(_n: string, _f: () => void) {}\n`);
  fake("T10b rule 정의가 없음", GOOD, "가) 진짜 이름 — 끝까지", false, HEAD);
  fake("T10c rule 이 죽은 갈래에서만 몸통을 부름", GOOD, "가) 진짜 이름 — 끝까지", false, HEAD + `function rule(_n: string, f: () => void) { if (false) f(); }\n`);
  fake("T11 선언 전체가 줄 주석 안", `// rule("x1", () => { assert.equal(pressTier(null, "submit", "x"), "hand"); });\nrule("real", () => { assert.ok(true); });\n`, "x1");
  fake("T11b 선언 전체가 블록 주석 안", `/* rule("x1", () => { assert.equal(pressTier(null, "submit", "x"), "nope"); }); */\nrule("real", () => { assert.ok(true); });\n`, "x1");
  fake("T11c 선언 전체가 문자열 안", `const s = 'rule("x1", () => { pressTier(null); })';\nrule("real", () => { assert.ok(s); });\n`, "x1");
  fake("T12 if (false) 안의 시험", `if (false) { rule("x1", () => { assert.equal(pressTier(null, "submit", "x"), "nope"); }); }\n`, "x1");
  fake("T12b false && 시험", `false && rule("x1", () => { assert.equal(pressTier(null, "submit", "x"), "nope"); });\n`, "x1");
  fake("T12c if (0) 안의 부르기", `rule("x1", () => { if (0) { pressTier(null, "submit", "x"); } assert.ok(true); });\n`, "x1");
  fake("T13 같은 이름 지역 함수로 가림", `rule("x1", () => { const pressTier = () => "hand"; assert.equal(pressTier(), "hand"); });\n`, "x1");
  fake("T13b 매개변수로 가림", `rule("x1", () => { const f = (pressTier: () => string) => pressTier(); assert.equal(f(() => "hand"), "hand"); });\n`, "x1");
  fake("T14 객체 열쇠 이름으로만", `rule("x1", () => { const o = { pressTier: 1 }; assert.ok(o); });\n`, "x1");
  fake("T14b 객체 메서드 선언", `rule("x1", () => { const o = { pressTier() { return 1; } }; assert.ok(o); });\n`, "x1");

  // 2) 선언 찾기 — 주석 · 문자열 속 선언 · 들여 쓴 호출 · 객체 열쇠는 선언이 아니다
  for (const [label, source, want] of [
    ["주석 속 선언", "// export function fakeSym() {}\n", false],
    ["문자열 속 선언", "const s = 'function fakeSym() {}';\n", false],
    ["들여 쓴 호출", "function a() {\n  fakeSym(1);\n}\n", false],
    ["객체 열쇠", "const o = {\n  fakeSym: 1,\n};\n", false],
    ["클래스 메서드(대조군)", "class A {\n  fakeSym(x: number) { return x; }\n}\n", true],
    ["함수(대조군)", "export function fakeSym() {}\n", true],
  ] as const) if (declares(source, "fakeSym") !== want) problems.push(`선언 찾기가 틀렸다 — ${label}`);

  // 4) · 5) · 8) 표 조작 — main 이 지금 표라고 보고 비교한다
  const asMain = { ...REAL, mainRules: clone() };
  const firstX = REFERENCE_RULES.find((r) => r.verdict === "❌"), firstW = REFERENCE_RULES.find((r) => r.verdict === "⚠" && !r.guardedBy.length && !r.whyNot), firstOk = REFERENCE_RULES.find((r) => r.verdict === "✅");
  if (!firstX || !firstW || !firstOk) problems.push("자기 시험용 ❌ · ⚠ · ✅ 줄이 없다");
  else {
    const mod = (id: string, change: Partial<ReferenceRule>) => clone().map((r) => (r.id === id ? { ...r, ...change } : r));
    const base = (w: string[], x: string[]): Baseline => ({ "⚠": w, "❌": x });
    const W = baseline["⚠"], X = baseline["❌"];
    const noD = "그냥 하지 않기로 했다. 대신 아무것도 하지 않는다.";
    expectFail("B1 ❌ → 🚫 결정 번호 없음(기준표도 고침)", { ...asMain, rules: mod(firstX.id, { verdict: "🚫", whyNot: noD }), baseline: base(W, X.filter((id) => id !== firstX.id)) }, "8)", firstX.id);
    expectFail("B1 ❌ → 🚫 는 main 없이도 실패(5)", { ...REAL, mainRules: null, rules: mod(firstX.id, { verdict: "🚫", whyNot: noD }), baseline: base(W, X.filter((id) => id !== firstX.id)) }, "5)", firstX.id);
    expectFail("B2 ❌ 줄 지우기(기준표도)", { ...asMain, rules: clone().filter((r) => r.id !== firstX.id), baseline: base(W, X.filter((id) => id !== firstX.id)) }, "8)", firstX.id);
    expectFail("B4 ✅ → ⚠ (기준표에 올림)", { ...asMain, rules: mod(firstOk.id, { verdict: "⚠", guardedBy: [] }), baseline: base([...W, firstOk.id], X) }, "8)", firstOk.id);
    const newRow = (verdict: "⚠" | "❌"): ReferenceRule => ({ id: "approval-zz-new", source: { doc: "02", section: "x" }, area: "approval", rule: "새로 지어낸 줄 문장", verdict, enforcedBy: verdict === "⚠" ? ["lib/agent/run/guard.ts:pressTier"] : [], guardedBy: [] });
    expectFail("B5 새 ⚠ 줄 + 기준표", { ...asMain, rules: [...clone(), newRow("⚠")], baseline: base([...W, "approval-zz-new"], X) }, "8)", "approval-zz-new");
    expectFail("B6 새 ❌ 줄 + 기준표", { ...asMain, rules: [...clone(), newRow("❌")], baseline: base(W, [...X, "approval-zz-new"]) }, "8)", "approval-zz-new");
    expectFail("B7 ❌ → ⚠ 아무 기호나 걸기", { ...asMain, rules: mod(firstX.id, { verdict: "⚠", enforcedBy: ["lib/agent/run/guard.ts:pressTier"] }), baseline: base([...W, firstX.id], X.filter((id) => id !== firstX.id)) }, "8)", firstX.id);
    expectFail("B8 ✅ 줄 지우기", { ...asMain, rules: clone().filter((r) => r.id !== firstOk.id) }, "8)", firstOk.id);
    expectFail("B9 ⚠ → 🚫 결정 번호 없음", { ...asMain, rules: mod(firstW.id, { verdict: "🚫", whyNot: noD }), baseline: base(W.filter((id) => id !== firstW.id), X) }, "8)", firstW.id);
    expectFail("B9 ⚠ → 🚫 는 main 없이도 실패(5)", { ...REAL, mainRules: null, rules: mod(firstW.id, { verdict: "🚫", whyNot: noD }), baseline: base(W.filter((id) => id !== firstW.id), X) }, "5)", firstW.id);
    expectFail("B10 ⚠ 를 기준표에 올리지 않음", { ...REAL, rules: mod(firstOk.id, { verdict: "⚠" }) }, "4)", firstOk.id);
    expectFail("B11 ❌ → 🚫 에 그 줄을 다루지 않는 결정(D2)을 듦", { ...asMain, rules: mod(firstX.id, { verdict: "🚫", whyNot: "운영 규칙 D2 때문에 따르지 않는다. 대신 다음 길로 간다." }), baseline: base(W, X.filter((id) => id !== firstX.id)) }, "5)", firstX.id);
    expectFail("B12 같은 id 로 rule 문장만 바꿈", { ...asMain, rules: mod(firstOk.id, { rule: firstOk.rule + " — 몰래 바꾼 뒷부분" }) }, "8)", firstOk.id);
    expectPass("B12b 문장을 바꾸고 까닭을 적음(대조군)", { ...asMain, rules: mod(firstOk.id, { rule: firstOk.rule + " — 바꾼 뒷부분", textChangedBecause: "명세 문서를 다시 읽고 뒷부분을 더했다" }) }, firstOk.id);
    expectFail("B13 ✅ 줄 시험의 통과 줄이 없다(돌지 않은 시험)", { ...REAL, passed: (f) => (firstOk.guardedBy.some((g) => g.file === f) ? new Map<string, number>() : REAL.passed(f)) }, "10)", firstOk.id);
    {
      const g = firstOk.guardedBy[0];
      expectFail("B14 통과 줄은 있는데 단언 0개(몸통을 안 돌리고 ok 만)", { ...REAL, passed: (f) => (f === g.file ? new Map([...(REAL.passed(f) ?? new Map<string, number>())].map(([name, n]) => [name, name === g.test ? 0 : n] as [string, number])) : REAL.passed(f)) }, "10)", firstOk.id);
    }
    expectPass("B0 main 과 같은 표(대조군)", asMain, firstX.id);
  }
  // 6) 결정 글을 고치면 실패 · 원문 아닌 글을 원문이라 하면 실패
  expectFail("결정 글 고침", { ...REAL, decisions: OWNER_DECISIONS.map((d) => (d.id === "D4" ? { ...d, text: d.text.replace("직접", "직졉") } : d)) }, "6)", "다르다");
  expectFail("운영 규칙을 사장님 원문이라 함", { ...REAL, decisions: OWNER_DECISIONS.map((d) => (d.id === "D2" ? { ...d, kind: OWN } : d)) }, "6)", "D2");
  // 8) main 을 못 읽으면 — CI 는 실패, 내 컴퓨터는 경고, 처음(둘 다 없음)은 알리고 통과
  const unreachable: MainState = { kind: "unreachable", ref: "origin/main", why: "시험" };
  if (!mainVerdict(unreachable, true).problems.length) problems.push("CI 에서 main 을 못 읽었는데 통과했다");
  if (mainVerdict(unreachable, false).problems.length || !/경고/.test(mainVerdict(unreachable, false).notice)) problems.push("내 컴퓨터에서 main 을 못 읽으면 경고만 해야 한다");
  const first = mainVerdict({ kind: "absent", ref: "origin/main" }, true);
  if (first.problems.length || first.main !== null || !/처음/.test(first.notice)) problems.push("처음(main 에 표 · 기준표 없음)은 알리고 통과해야 한다");
  // 9) 시험만 부르는 기호로 ✅ — 제품 코드에서 쓰이지 않는다
  {
    const row: ReferenceRule = { ...fakeRow("x1"), enforcedBy: ["lib/talk/seq-sync.ts:placeLive"] };
    const input = withFiles({ [FAKE]: `import { placeLive } from "../lib/talk/seq-sync";\n${RUN}rule("x1", () => { placeLive(9, { seq: 10, prevSeq: 9 }); });\n` }, { rules: [...clone(), row] });
    expectFail("S9 시험만 부르는 기호로 ✅", input, "9)", FID);
  }
  {
    const read = passLines("ok   가) 이름\n##asserts 3 가) 이름\nok   나) 이름\n##asserts 0 나) 이름\nFAIL 마)\n");
    if ([...read.entries()].join("|") !== "가) 이름,3|나) 이름,0" || passLines("ok   다) 표시 없음\n").size) problems.push("통과 줄 · 단언 수 읽기가 틀렸다");
  }
  // 9) 제품 코드가 쓰는가 — 이름 글자가 아니라 파일 + 내보내기
  {
    const files = new Map([
      ["lib/a.ts", "export function answer() { return 1; }\nexport class Run { answer() { return 2; } }\n"],
      ["lib/b.ts", "function answer() { return 3; }\nanswer();\n"],
      ["lib/c.ts", "import { other } from \"./d\";\nconst x = { answer: 1 };\nother(x.answer);\n"],
      ["lib/d.ts", "export function other(n: number) { return n; }\n"],
    ]);
    if (usedIn(productGraph(files), "lib/a.ts", "answer")) problems.push("이름만 같은 다른 파일 · 객체 열쇠를 '쓴 것'으로 봤다");
    if (usedIn(productGraph(files), "lib/a.ts", "Run")) problems.push("불러오지 않은 클래스를 '쓴 것'으로 봤다");
    files.set("lib/e.ts", "import { answer, Run } from \"./a\";\nanswer();\nnew Run().answer();\n");
    const g = productGraph(files);
    if (!usedIn(g, "lib/a.ts", "answer") || !usedIn(g, "lib/a.ts", "Run") || !usedIn(g, "lib/d.ts", "other")) problems.push("불러와 쓰는 기호를 못 봤다(대조군)");
  }
  // 11) 워크플로 main 받기는 + 한 번
  {
    const step = "      - name: Fetch main (baselines compare with main)\n        run: git fetch --no-tags --depth=1 origin +main:refs/remotes/origin/main\n";
    const wf = (text: string): Input => ({ ...REAL, read: (f) => (f === PR_WORKFLOW ? text : REAL.read(f)), exists: (f) => f === PR_WORKFLOW || REAL.exists(f) });
    expectFail("W1 main 받기 두 번", wf(`steps:\n${step}${step}`), "11)", PR_WORKFLOW);
    expectFail("W2 + 없는 main 받기", wf(`steps:\n${step.replace("+main", "main")}`), "11)", PR_WORKFLOW);
    expectFail("W3 main 받기 없음", wf("steps:\n"), "11)", PR_WORKFLOW);
    expectPass("W0 + 한 번(대조군)", wf(`steps:\n${step}`), PR_WORKFLOW);
  }
  report("0) 자기 시험 — 망가뜨린 표 · 시험 파일(T1~T14 · B1~B13 · 결정 · 제품 코드 · main 못 읽음)은 실패한다", problems);
}

/* ── 1) ~ 10) 진짜 표 ── */
if (MAIN.notice) console.log(MAIN.notice);
const found = audit(REAL);
if (MAIN.problems.length) (found[CHECKS[7]] ??= []).unshift(...MAIN.problems);
for (const name of CHECKS) report(name, found[name]);
for (const name of Object.keys(found)) if (!CHECKS.includes(name)) report(name, found[name]);

const c = countByVerdict();
console.log(`규칙 ${REFERENCE_RULES.length}줄 — ✅ ${c["✅"]} · ⚠ ${c["⚠"]} · ❌ ${c["❌"]} · 🚫 ${c["🚫"]}`);
if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
})();
