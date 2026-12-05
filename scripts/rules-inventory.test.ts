import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
 *      - 같은 이름의 시험이 둘이 아니다. 선언 도우미는 node:test 가 아니다(node:test 는 통과 기록이 남지 않는다)
 *      - 단언 하나 이상이 기호의 결과를 본다: 단언 인자에 기호 부르기, 또는 그 결과를 받은 변수(몇 단계든 · 결과를 돌려주는 도우미 ·
 *        도우미 매개변수 · 기호에 함께 넘겨 기호가 바꾼 그릇)가 있다. assert.ok(true) · 상수끼리 · 함수를 담기만 한 변수는 세지 않는다
 *      ✅ 줄은 이런 시험이 하나 이상 있어야 한다
 *   4) ⚠ · ❌ 는 기준표(scripts/rules-inventory-baseline.json)와 정확히 같다(고쳐서 줄면 기준표도 낮춘다)
 *   5) 🚫 줄에는 whyNot — 있는 결정 번호(D…) · '대신' 하는 일 · 20자 이상. 🚫 가 아닌 줄의 whyNot 도 결정 번호를 든다
 *   6) 결정은 아래 OWNER_DECISIONS_EXPECTED 와 글자 하나까지 같다 — "사장님 원문" 은 사장님이 한 말 그대로, 아니면 "운영 규칙(사장님 원문 아님)" + 출처. 결정마다 따르는 줄
 *   7) 공개 저장소 — 참고 앱 이름 · 주소 없음
 *   8) main 과 비교(origin/main 의 표) — main 의 줄은 지울 수 없다(✅ 포함). 새 ⚠ 줄은 행동 시험이나 결정 번호, 새 ❌ 줄은 결정 번호.
 *      나빠진 줄(✅ → ⚠ · ❌, ⚠ → ❌, 무엇이든 → 🚫)은 결정 번호를 든 whyNot. ❌ · 🚫 → ⚠ 는 통과하는 행동 시험.
 *      CI 에서는 main 의 표를 못 읽으면 실패한다. main 에 표 · 기준표가 둘 다 없을 때(처음 들이는 PR)만 비교 없이 통과하고 그렇다고 적는다
 *      근거로 드는 결정은 그 줄을 다뤄야(covers) 한다. 같은 id 의 rule 문장을 바꾸면 textChangedBecause 에 까닭
 *   9) ✅ 줄의 enforcedBy 기호는 시험 밖 제품 코드(lib · app · components · mobile · 작업 서버, *.test.* 빼고)에서도 쓰인다 — 시험만 부르는 코드는 ✅ 가 아니다.
 *      쓰는 파일은 들어가는 곳(app 의 route · page · layout 등, middleware.ts, cloudflare-worker.ts, scripts/agent-runner/main.ts)에서 불러오기로 닿아야 하고,
 *      쓰기는 시험 쪽과 같은 진짜 부르기(이름( · new 이름( · <이름/>, 상수는 읽기)다. void · typeof · 타입 자리 · 죽은 갈래는 아니다
 *  10) ✅ 줄이 드는 시험 파일을 실제로 돌린 기록을 본다(scripts/assert-counter.cjs 가 ASSERT_COUNTER_OUT 파일에 쓴 것 + NODE_V8_COVERAGE)
 *      - 끝 코드 0 · 그 시험의 통과 줄(ok 이름)이 꼭 한 번
 *      - 그 시험 몸통이 도는 동안(호출 쌓임에 몸통 줄) 3) 의 '결과를 보는 단언' 줄에서 단언이 오류 없이 돌아왔다 — 삼킨 실패 · 죽은 갈래 · 시험 밖 단언은 세지 않는다
 *      - enforcedBy 함수의 V8 실행 수가 1 이상(소스맵으로 선언 자리의 함수를 찾는다 · esbuild 내보내기 읽개는 뺀다)
 *      신뢰성 시험 안에서는 그 실행이 남긴 기록(RELIABILITY_LOG_DIR · 이 검사가 맨 끝에 돈다)을, 따로 돌리면 여기서 ✅ 파일만 동시에 돌린다
 *  11) PR 검사 워크플로 — 주석 · 줄 잇기 · 따옴표 · 빈칸을 걷어 내고, git fetch · pull · remote update 명령은 하나, 그것이 +main: · +refs/heads/main: 으로 받는다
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
  /** 그 시험 파일을 실제로 돌린 기록(scripts/assert-counter.cjs 의 따로 쓴 파일 + V8 실행 수) — 돌리지 못했으면 null */
  ran(file: string): RunRecord | null;
  /** 저장소 기준 파일 → 실행 기록 속 절대 경로 */
  abs(file: string): string;
  /** 자기 시험: 바꿔 넣은 파일들 · 그 밖의 파일은 base 와 같다(같은 답을 다시 셈하지 않게) */
  overrides?: Set<string>;
  base?: Input;
};
/** 시험 파일 한 번 돌린 기록 */
type RunRecord = {
  /** 통과한 단언마다 호출 쌓임 "절대경로:줄"(부른 자리부터) */
  asserts: string[][];
  /** console.log 로 찍은 통과 줄 이름(차례대로) */
  passes: string[];
  exitCode: number | null;
  /** V8 실행 기록 — 절대 경로 → 그 파일의 함수 · 소스맵 */
  coverage: Map<string, CoverageScript>;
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
  // 거짓 글자가 식의 맨 앞일 때만(x > 0 && … 의 0 은 견주기의 오른쪽이라 죽은 갈래가 아니다)
  for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$.])${FALSY}\s*&&`, "g"))) {
    let j = m.index - 1;
    while (j >= 0 && /\s/.test(code[j])) j--;
    const before = code.slice(Math.max(0, j - 5), j + 1);
    if (j < 0 || /[(,;{}?:]$/.test(before) || /(?:^|[^=!<>])=$/.test(before) || /(?:\breturn|&&|\|\|)$/.test(before)) blank(m.index, statementEnd(code, m.index + m[0].length));
  }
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
    // node:test 의 test() · it() 는 통과 기록(scripts/assert-counter.cjs 의 통과 줄 · 단언 자리)을 남기지 않아 실제로 돌았는지 볼 수 없다
    if (m[2] === helper || (m[1] ?? "").split(",").some((p) => p.trim().split(/\s+as\s+/).pop() === helper)) return `${helper}() 를 node:test 에서 가져왔다 — node:test 는 통과 기록이 남지 않는다. 이 파일 가장 바깥에 몸통을 부르고 "ok 이름" 을 찍는 rule() 도우미를 하나 두고 그것으로 선언한다`;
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

/** 진짜 부르기 — 이름( · 이름?.( · 이름<T>( · new 이름( (뒤에 { 가 오면 메서드 선언이지 부르기가 아니다) */
function callsIn(text: string, pattern: string): boolean {
  return [...text.matchAll(new RegExp(`${pattern}\\s*(?:\\?\\.)?\\s*(?:<[^<>()]*>)?\\s*\\(`, "g"))].some((c) => {
    const close = closeAt(text, c.index + c[0].length - 1);
    // 선언 자리(줄 맨 앞 · { · , 뒤 · function 뒤)에서 ( … ) { 가 이어지면 메서드 · 함수 선언이다 — 삼항 ? f(x) : { … } 는 부르기
    const declSpot = /(?:^|[\n{,;]|\bfunction\s*\*?)\s*(?:(?:async|static|get|set|public|private|protected|override|readonly)\s+)*\*?\s*$/.test(text.slice(Math.max(0, c.index - 80), c.index));
    return !(declSpot && /^\s*(?::[^{;=]{1,80})?\{/.test(text.slice(close + 1, close + 90)));
  });
}
/** 이름 앞이 멤버 접근(a.이름)이 아니다 — 펼치기(...이름)는 이름을 쓴 것이다 */
const NM = "(?<![\\w$])(?<![^.]\\.)";
/** JSX 로 그리기 — <이름 …> · <이름/> (컴포넌트를 그리는 것도 부르기다) */
const rendersIn = (text: string, local: string) => new RegExp(`<\\s*${escape(local)}(?=[\\s/>])`).test(text);
/** 상수 읽기 — 객체 열쇠({ 이름: … }) · void · typeof 는 읽은 것이 아니다 */
const readsIn = (text: string, local: string) => new RegExp(`${NM}${escape(local)}(?![\\w$])`).test(
  text.replace(new RegExp(`([{,]\\s*)${escape(local)}(\\s*:)`, "g"), "$1 $2").replace(new RegExp(`\\b(?:void|typeof)\\s+${escape(local)}(?![\\w$])`, "g"), " "));
/** 묶는 꼴(이름 · { a, b: c } · [a, b])이 묶는 이름들 */
const boundNames = (pattern: string) => pattern.replace(/(?<![\w$])[\w$]+\s*:/g, " ").replace(/=[^,}\]]*/g, " ").match(/[A-Za-z_$][\w$]*/g) ?? [];
/** 매개변수 목록이 묶는 이름 — 타입 표기(: T) · 기본값(= v)은 뺀다 */
function paramNames(list: string): string[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let j = 0; j < list.length; j++) {
    const ch = list[j];
    if ("({[<".includes(ch)) depth++;
    else if (")}]".includes(ch) || (ch === ">" && list[j - 1] !== "=")) depth--;
    else if (ch === "," && depth === 0) { parts.push(list.slice(start, j)); start = j + 1; }
  }
  parts.push(list.slice(start));
  return parts.flatMap((part) => {
    const p = part.trim().replace(/^\.\.\./, "");
    if (p[0] === "{" || p[0] === "[") return boundNames(p.slice(0, closeAt(p, 0) + 1));
    const name = /^([A-Za-z_$][\w$]*)/.exec(p)?.[1];
    return name ? [name] : [];
  });
}
const lineOf = (text: string, at: number) => { let n = 1; for (let j = 0; j < at && j < text.length; j++) if (text[j] === "\n") n++; return n; };

/** 시험 파일의 단언 이름 — import assert from "node:assert(/strict)" 의 이름 · import { ok, equal } 의 이름 */
function assertNames(src: string): { objects: string[]; functions: string[] } {
  const code = mask(src), objects: string[] = [], functions: string[] = [];
  for (const m of src.matchAll(/import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s+as\s+([\w$]+)|\{([^}]*)\})?\s*from\s*["']node:assert(?:\/strict)?["']/g)) {
    if (code.slice(m.index, m.index + 6) !== "import") continue;
    if (m[1]) objects.push(m[1]);
    if (m[2]) objects.push(m[2]);
    for (const part of (m[3] ?? "").split(",")) {
      const [from, as] = part.trim().split(/\s+as\s+/);
      if (!from) continue;
      (from === "strict" || from === "default" ? objects : functions).push(as ?? from);
    }
  }
  return { objects, functions };
}

type GuardFacts = {
  problem: string | null;
  /** 그 시험 몸통의 줄 범위(원문 줄 번호) */
  bodyLines?: [number, number];
  /** 기호의 결과를 보는 단언이 걸친 줄 — 몸통 · 도우미 한 단계 */
  assertLines?: Set<number>;
  /** 그 시험이 쓰는 enforcedBy 기호 */
  uses?: { file: string; symbol: string; callable: boolean }[];
};
/** 한 시험(guard)을 따진다 — 문제 없으면 null */
const guardProblem = (input: Input, r: ReferenceRule, g: { file: string; test: string }) => guardFacts(input, r, g).problem;
/** 같은 파일 읽기 · 시험 목록이면 같은 답 — 자기 시험이 audit 을 수십 번 돈다(CI 60초 안에) */
const factsCache = new WeakMap<Input["read"], WeakMap<Set<string>, Map<string, GuardFacts>>>();
function guardFacts(input: Input, r: ReferenceRule, g: { file: string; test: string }): GuardFacts {
  if (input.base && input.overrides && ![g.file, ...r.enforcedBy.map((ref) => splitEnforced(ref).file)].some((f) => input.overrides!.has(f))) input = input.base;
  let bySuites = factsCache.get(input.read);
  if (!bySuites) factsCache.set(input.read, (bySuites = new WeakMap()));
  let byKey = bySuites.get(input.suites);
  if (!byKey) bySuites.set(input.suites, (byKey = new Map()));
  const key = JSON.stringify([r.id, r.enforcedBy, g.file, g.test]);
  let hit = byKey.get(key);
  if (!hit) byKey.set(key, (hit = guardFactsOnce(input, r, g)));
  return hit;
}
function guardFactsOnce(input: Input, r: ReferenceRule, g: { file: string; test: string }): GuardFacts {
  const fail = (problem: string): GuardFacts => ({ problem });
  const m = /^scripts\/([\w-]+)\.test\.tsx?$/.exec(g.file ?? "");
  if (!m) return fail(`'${g.file}' — 행동 시험은 scripts/<이름>.test.ts(x)`);
  if (!input.exists(g.file)) return fail(`시험 파일 없음 ${g.file}`);
  if (!input.suites.has(m[1])) return fail(`${g.file} 는 신뢰성 시험 목록에 없어 돌지 않는다`);
  const src = input.read(g.file), decls = declarations(src);
  const index = decls.findIndex((d) => d.name === g.test);
  if (index < 0) return fail(`${g.file} 에 rule/test/it("${g.test}") 선언이 없다(주석 · 문자열 · 단언 문구 · 앞부분만은 안 된다)`);
  const same = decls.filter((d) => d.name === g.test).length;
  if (same > 1) return fail(`${g.file} 에 "${g.test}" 이름의 시험이 ${same}개 — 통과 줄이 어느 시험 것인지 알 수 없다(이름을 하나로)`);
  const decl = decls[index];
  if (decl.dead) return fail(`${g.file} 의 "${g.test}" 는 죽은 갈래(if (false) · false && …) 안에 있어 돌지 않는다`);
  const runner = runnerProblem(src, decl.helper);
  if (runner) return fail(`${g.file}: ${runner}`);
  const { map: imports, namespaces } = importedSymbols(g.file, src);
  const fileCode = stripImports(blankDead(mask(src)), namespaces);
  // 그 시험의 몸통 — 선언 뒤 첫 { 부터 짝이 맞는 } 까지(다음 선언 · 파일 끝까지 늘어나지 않는다)
  const after = fileCode.slice(decl.at, decls[index + 1]?.at ?? src.length);
  const open = after.indexOf("{"), arrow = after.indexOf("=>");
  const bodyFrom = open >= 0 && (arrow < 0 || open < arrow + 4 || !/=>\s*[^{\s]/.test(after.slice(arrow, arrow + 6))) ? open : arrow + 2;
  const own = bodyAt(after, bodyFrom);
  // 규칙 id 가 그 시험 몸통(원문 — 주석 · 글자 포함)에 적혀 있어야 한다: 시험과 규칙 줄의 이음을 사람이 읽고 검토할 수 있게
  const rawBody = src.slice(decl.at + bodyFrom, decl.at + bodyFrom + own.length);
  if (!new RegExp(`(?<![\\w-])${escape(r.id)}(?![\\w-])`).test(rawBody)) return fail(`${g.file} 의 "${g.test}" 몸통에 규칙 id ${r.id} 가 없다 — 몸통 안에 // 규칙 표: ${r.id} 로 이어 둔다(상관없는 기호 · 시험으로 ✅ 를 만들지 못하게)`);
  // 시험 안에서 부른 이 파일의 도우미(함수 · 화살표 상수) 한 단계까지 — 도우미 몸통이 기호를 부르면 그 시험이 부른 것이다
  const ownStart = decl.at + bodyFrom;
  const helpers = [...fileCode.matchAll(/(?:function\s+([\w$]+)\s*\(|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)|[\w$]+)\s*(?::[^=]{1,80})?=>)/g)]
    .map((h) => {
      const start = h[1] ? fileCode.indexOf("{", h.index + h[0].length) : h.index + h[0].length;
      const paren = fileCode.indexOf("(", h.index + (h[1] ? 0 : h[0].indexOf("=") + 1));
      const params = paren >= 0 && paren < start ? paramNames(fileCode.slice(paren + 1, closeAt(fileCode, paren))) : [];
      return { name: h[1] ?? h[2], start, body: bodyAt(fileCode, start), params };
    })
    .filter((h) => new RegExp(`(?<![\\w$.])${escape(h.name)}\\s*\\(`).test(own) && !(h.start >= ownStart && h.start < ownStart + own.length));
  const segments = [{ text: own, start: ownStart }, ...helpers.map((h) => ({ text: h.body, start: h.start }))];
  const block = segments.map((s) => s.text).join("\n");
  const problems: string[] = [];
  /** 그 시험이 쓰는 기호마다 — 부르기(또는 읽기)를 찾는 함수 */
  const uses: { file: string; symbol: string; callable: boolean; used: (text: string) => boolean }[] = [];
  for (const ref of r.enforcedBy) {
    const { file, symbol } = splitEnforced(ref);
    const names = imports.get(noExt(file));
    if (!names) { problems.push(`${file} 를 불러오지 않는다`); continue; }
    const local = names.get(symbol), ns = names.get("*");
    const callable = input.exists(file) && isCallable(input.read(file), symbol);
    if (local) {
      if (shadows(fileCode, local)) { problems.push(`${symbol} 를 시험 파일 안 같은 이름 지역 선언이 가린다`); continue; }
      const pattern = `${NM}${escape(local)}`;
      const used = (text: string) => (callable ? callsIn(text, pattern) || rendersIn(text, local) : readsIn(text, local));
      if (used(block)) { uses.push({ file, symbol, callable, used }); continue; }
      problems.push(callable ? `${symbol}( 를 그 시험 안에서 부르지 않는다(void · typeof · 객체 열쇠 · 이름만 적기는 부른 것이 아니다)` : `${symbol} 를 그 시험 안에서 읽지 않는다`);
      continue;
    }
    if (ns) {
      if (shadows(fileCode, ns)) { problems.push(`${ns} 를 지역 선언이 가린다`); continue; }
      const pattern = `(?<![\\w$])${escape(ns)}[!?]?\\.${escape(symbol)}(?![\\w$])`;
      const used = (text: string) => (callable ? callsIn(text, pattern) : new RegExp(pattern).test(text.replace(new RegExp(`\\b(?:void|typeof)\\s+${pattern}`, "g"), " ")));
      if (used(block)) { uses.push({ file, symbol, callable, used }); continue; }
      problems.push(`${ns}.${symbol} 를 그 시험 안에서 ${callable ? "부르지" : "읽지"} 않는다`);
      continue;
    }
    problems.push(`${file} 에서 ${symbol} 를 불러오지 않는다`);
  }
  if (!uses.length) return fail(`${g.file} 의 "${g.test}" 가 enforcedBy 기호를 불러와 코드로 쓰지 않는다(${r.enforcedBy.join(", ") || "enforcedBy 없음"}) — ${problems.join(" · ") || "확인할 기호 없음"}`);

  // 단언이 기호의 결과를 보는가 — 단언 인자에 기호 부르기(읽기)가 있거나, 그 결과를 받은 변수(몇 단계든)가 있어야 한다.
  // assert.ok(true) · 상수끼리 견주기 · 기호와 상관없는 단언은 세지 않는다
  const tainted = new Set<string>(), returning = new Set<string>();
  // 결과 변수 · 결과 돌려주는 도우미를 한 정규식으로(늘 때만 다시 만든다)
  let taintRe: RegExp | null = null, taintSize = -1, returnRe: RegExp | null = null, returnSize = -1;
  const touches = (text: string) => {
    if (uses.some((u) => u.used(text))) return true;
    if (tainted.size) {
      if (taintSize !== tainted.size) { taintRe = new RegExp(`${NM}(?:${[...tainted].map(escape).join("|")})(?![\\w$])`); taintSize = tainted.size; }
      // 객체 열쇠({ 이름: … }) · void · typeof 는 읽은 것이 아니다
      if (taintRe!.test(text.replace(/([{,]\s*)[\w$]+(\s*:)/g, "$1 $2").replace(/\b(?:void|typeof)\s+[\w$]+/g, " "))) return true;
    }
    if (returning.size) {
      if (returnSize !== returning.size) { returnRe = new RegExp(`${NM}(?:${[...returning].map(escape).join("|")})`); returnSize = returning.size; }
      if (returnRe!.test(text) && [...returning].some((h) => callsIn(text, `${NM}${escape(h)}`))) return true;
    }
    return false;
  };
  /** 함수를 만드는 식(() => … · function …)은 결과가 아니다 — 담긴 함수를 단언해도 기호가 돈 것이 아니다 */
  const makesFunction = (init: string) => /^\s*(?:async\s*)?(?:\([^()]*(?:\([^()]*\)[^()]*)*\)\s*(?::[^=]{1,80})?=>|[\w$]+\s*=>|function\b)/.test(init);
  /** 이 시험 파일 안에서 묶은(선언 · 매개변수 · 꺼내기) 이름이고, 글자 하나(숫자 · 문자열 · true …)로만 정한 이름이 아니다 — 기호가 바꿀 수 있는 값 */
  const LITERAL = /^\s*(?:[-+]?\d[\w.]*|true|false|null|undefined|"\s*"|'\s*'|`[^`$]*`)\s*(?:as\s+const\s*)?$/;
  const holderCache = new Map<string, boolean>();
  const holder = (name: string) => {
    let hit = holderCache.get(name);
    if (hit === undefined) {
      hit = !/^(?:const|let|var|new|await|async|function|return|typeof|void|true|false|null|undefined|this|as|of|in)$/.test(name) && shadows(fileCode, name)
        && ![...fileCode.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${escape(name)}\\s*(?::[^=]{1,200})?=(?![=>])`, "g"))].some((d) => LITERAL.test(fileCode.slice(d.index + d[0].length, statementEnd(fileCode, d.index + d[0].length))));
      holderCache.set(name, hit);
    }
    return hit;
  };
  const idsIn = (text: string) => [...new Set(text.replace(/(?<![\w$])[\w$]+\s*:(?!:)/g, " ").match(/(?<![\w$.])(?<![^.]\.)[A-Za-z_$][\w$]*/g) ?? [])].filter(holder);
  for (let round = 0, grew = true; grew && round < 8; round++) {
    grew = false;
    const add = (names: string[]) => { for (const n of names) if (!tainted.has(n)) { tainted.add(n); grew = true; } };
    for (const s of segments) {
      for (const d of s.text.matchAll(/\b(?:const|let|var)\s+([\w$]+|\{[^}]*\}|\[[^\]]*\])\s*(?::[^=]{1,200})?=(?![=>])/g)) {
        const from = d.index + d[0].length, init = s.text.slice(from, statementEnd(s.text, from));
        if (!makesFunction(init) && touches(init)) add(boundNames(d[1]));
        // 기호가 바꾼 값을 꺼낸 선언 — 함께 꺼낸 이름 · 그 값을 만든 재료(손님 저장소 · 기록 배열 등)도 기호가 바꾼 값이다
        if (boundNames(d[1]).some((n) => tainted.has(n))) add([...boundNames(d[1]), ...idsIn(init)]);
      }
      // 기호(또는 그 결과)를 넘긴 부르기 — 함께 넘긴 값(바뀌는 그릇 · 기록 함수가 쓰는 배열)은 기호가 바꾼 값이다
      for (const c of s.text.matchAll(/[\w$)\]]\s*(?:\?\.)?\s*\(/g)) {
        const open = c.index + c[0].length - 1, close = closeAt(s.text, open);
        let from = c.index;
        while (from > 0 && /[\w$.]/.test(s.text[from - 1])) from--;
        if (touches(s.text.slice(from, close + 1))) add(idsIn(s.text.slice(open + 1, close)));
      }
      for (const d of s.text.matchAll(/(?<![\w$.])([\w$]+)\s*(?:\+|-|\?\?|\|\||&&)?=(?![=>])/g)) {
        const from = d.index + d[0].length, init = s.text.slice(from, statementEnd(s.text, from));
        if (!/^(?:const|let|var)$/.test(d[1]) && !makesFunction(init) && touches(init)) add([d[1]]);
      }
    }
    // 기호의 결과를 돌려주는 도우미(return … · => 식)를 부르면 그것도 결과다
    for (const h of helpers) {
      if (returning.has(h.name)) continue;
      const block = /^\s*\{/.test(h.body);
      const outs = block ? [...h.body.matchAll(/\breturn\b/g)].map((x) => h.body.slice(x.index + 6, statementEnd(h.body, x.index + 6))) : [h.body];
      if (outs.some((o) => !makesFunction(o) && touches(o))) { returning.add(h.name); grew = true; }
    }
    // 도우미에 결과를 넘기면 그 매개변수도 결과다
    for (const h of helpers) for (const c of own.matchAll(new RegExp(`(?<![\\w$.])${escape(h.name)}\\s*\\(`, "g"))) {
      const open = c.index + c[0].length - 1;
      if (touches(own.slice(open + 1, closeAt(own, open)))) add(h.params);
    }
  }
  const { objects, functions } = assertNames(src);
  const assertCall = new RegExp(`(?<![\\w$.])(?:(?:${objects.map(escape).join("|") || "assert"})(?:\\s*\\.\\s*[\\w$]+)?|${functions.map(escape).join("|") || "(?!)"})\\s*\\(`, "g");
  const assertLines = new Set<number>();
  for (const s of segments) for (const a of s.text.matchAll(assertCall)) {
    const open = a.index + a[0].length - 1, close = closeAt(s.text, open);
    if (!touches(s.text.slice(open + 1, close))) continue;
    for (let line = lineOf(src, s.start + a.index), last = lineOf(src, s.start + close); line <= last; line++) assertLines.add(line);
  }
  if (!assertLines.size) return fail(`${g.file} 의 "${g.test}" 에 기호(${uses.map((u) => u.symbol).join(", ")})의 결과를 보는 단언이 없다 — assert.ok(true) · 상수 견주기 · 상관없는 단언은 세지 않는다(단언 인자에 기호 부르기나 그 결과를 받은 변수가 있어야 한다)`);
  return { problem: null, bodyLines: [lineOf(src, ownStart), lineOf(src, ownStart + Math.max(0, own.length - 1))], assertLines, uses: uses.map(({ file, symbol, callable }) => ({ file, symbol, callable })) };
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
    const p = runProblem(input, r, g);
    if (p) put(S10, `${r.id} ${p}`);
  }

  const S11 = CHECKS[10];
  for (const p of workflowProblems(input.exists(PR_WORKFLOW) ? input.read(PR_WORKFLOW) : "")) put(S11, `${PR_WORKFLOW} ${p}`);
  return out;
}

/** 실제로 돌린 기록으로 한 시험을 따진다 — 문제 없으면 null */
function runProblem(input: Input, r: ReferenceRule, g: { file: string; test: string }): string | null {
  const run = input.ran(g.file);
  if (!run) return `${g.file} 를 돌린 기록이 없다(ASSERT_COUNTER_OUT · NODE_V8_COVERAGE)`;
  if (run.exitCode !== 0) return `${g.file} 가 끝 코드 ${run.exitCode} 로 끝났다 — 실패한 시험이 있다`;
  const n = run.passes.filter((p) => p === g.test).length;
  if (!n) return `${g.file} 를 돌렸는데 "${g.test}" 통과 줄(ok 이름)이 없다 — 부르지 않는 함수 · 조건 · return 뒤 · 삼킨 오류 속 시험은 돌지 않는다`;
  if (n > 1) return `${g.file} 의 "${g.test}" 통과 줄이 ${n}번 — 같은 이름 시험이 여럿이다`;
  const facts = guardFacts(input, r, g);
  if (facts.problem || !facts.assertLines || !facts.bodyLines || !facts.uses) return null; // 정적 문제는 3) 이 알린다
  const abs = input.abs(g.file), [from, to] = facts.bodyLines;
  const linesIn = (frames: string[]) => frames.filter((f) => f.startsWith(`${abs}:`)).map((f) => Number(f.slice(abs.length + 1)));
  // 그 시험 몸통이 돌 때(쌓임에 몸통 줄이 있다) 기호의 결과를 보는 단언(부른 자리가 그 단언 줄)이 통과했다
  const proved = run.asserts.some((frames) => { const lines = linesIn(frames); return lines.length > 0 && facts.assertLines!.has(lines[0]) && lines.some((l) => l >= from && l <= to); });
  if (!proved) return `${g.file} 의 "${g.test}" 몸통(${from}~${to}줄)에서 기호의 결과를 보는 단언이 통과한 기록이 없다 — 삼킨 실패 · 죽은 갈래 · 시험 밖 단언은 세지 않는다`;
  const callable = facts.uses.filter((u) => u.callable);
  if (callable.length && !callable.some((u) => executions(run.coverage.get(input.abs(u.file)), input.read(u.file), u.symbol) >= 1)) {
    return `${g.file} 를 돌리는 동안 ${callable.map((u) => `${u.file}:${u.symbol}`).join(", ")} 의 V8 실행 수가 0 — 부르는 글만 있고 실제로 돌지 않았다`;
  }
  return null;
}

/**
 * PR 검사 워크플로의 main 받기 — 주석 · 줄 잇기(\) · 따옴표 · 여러 빈칸을 걷어 낸 뒤 단계(- 로 시작)마다 본다.
 * git(-c 설정 · -C 경로 붙어도) fetch · pull · remote update 를 하는 단계는 정확히 하나, 그것이 +main: 이나 +refs/heads/main: 으로 main 을 받는다
 */
function workflowProblems(text: string): string[] {
  const clean = text.split("\n").map((line) => line.replace(/(^|\s)#.*$/, "$1")).join("\n")
    .replace(/\\\r?\n/g, " ").replace(/["']/g, "").replace(/[ \t]+/g, " ");
  // 여러 줄 run: | · > 은 들여 쓴 줄을 이어 붙인다 — 단계는 "- " 로 시작하는 줄에서 나눈다
  const steps = clean.split(/\n(?=\s*- )/);
  const GIT = /\bgit(?:\s+-[cC]\s+\S+)*\s+(?:fetch|pull|remote\s+update)\b/;
  const fetching = steps.filter((s) => GIT.test(s));
  const plusMain = fetching.filter((s) => /\s\+(?:refs\/heads\/)?main:\S/.test(s));
  const out: string[] = [];
  const commands = clean.match(new RegExp(GIT.source, "g"))?.length ?? 0;
  if (fetching.length !== 1 || commands !== 1) out.push(`에 git fetch · pull · remote update 가 ${fetching.length}단계 ${commands}번 — main 을 받는 명령 하나만 둔다(다른 PR 이 같은 단계를 더하면 하나로 합친다)`);
  if (plusMain.length !== 1) out.push(`에 + 로 main 을 받는(+main: · +refs/heads/main:) 단계가 ${plusMain.length}개 — 정확히 하나. + 없는 받기는 origin/main 이 이미 있으면 빨리 감기가 아니라 실패한다`);
  return out;
}

const PR_WORKFLOW = ".github/workflows/pr-checks.yml";
const CHECKS = [
  "1) 줄마다 id · source(문서 · 절) · area · rule · verdict, id 는 하나뿐",
  "2) enforcedBy 의 파일에 그 기호의 선언이 있다",
  "3) guardedBy 는 살아 있는 rule/test/it 선언 이름 그대로(하나뿐) · 몸통을 돌리는 도우미 · 매 PR 돌고 · enforcedBy 기호를 불러와 그 시험 안에서 부르고 그 결과를 단언한다 — ✅ 는 하나 이상",
  "4) ⚠ · ❌ 는 기준표와 정확히 같다",
  "5) 🚫 줄에는 결정 번호 · 대신 하는 일을 든 whyNot",
  "6) 결정이 글자 하나까지 그대로 · 사장님 원문은 사장님 말 그대로 · 결정마다 따르는 줄",
  "7) 공개 저장소 — 참고 앱 이름 · 주소 · 메일 없음",
  "8) main 과 비교 — 줄을 지우지 않고 · 나빠지면 결정 번호 · ⚠ 로 오르면 행동 시험 · 새 ⚠ · ❌ 는 근거 · 문장을 바꾸면 까닭",
  "9) ✅ 줄의 기호는 들어가는 곳에서 닿는 제품 코드가 진짜로 부른다(시험 밖)",
  "10) ✅ 줄이 드는 시험을 실제로 돌린 기록 — 통과 줄 한 번 · 몸통 안에서 결과를 보는 단언이 통과 · 기호의 V8 실행 수 1 이상",
  "11) PR 검사는 main 을 + 로 한 번만 받는다(받기 명령 하나 · +main: 또는 +refs/heads/main:)",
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
type ProductGraph = Map<string, { raw: string; code: string; live: string; edges: ImportEdge[] }>;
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
    // 부작용 불러오기(import "./x") — 들어가는 곳에서 닿는 길이다(이름은 없다)
    for (const m of raw.matchAll(/(?:^|[;\n])[ \t]*import\s*["']([^"']+)["']/g)) { const at = m.index + m[0].indexOf("import"); if (live(at, "import")) edge(m[1], {}); }
    // 쓰기를 찾는 글 — 죽은 갈래 · 불러오기 줄 · 다시 내보내기 줄은 뺀다(그 안의 이름은 쓴 것이 아니다)
    const liveText = stripImports(blankDead(code), edges.flatMap((e) => e.ns)).replace(/^[ \t]*export\s*(?:type\s*)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*["'][^"'\n]*["'];?/gm, (t) => t.replace(/[^\n]/g, " "));
    graph.set(file, { raw, code, live: liveText, edges });
  }
  return graph;
}

/** 들어가는 곳 — 앱 화면 · API(app 의 route · page · layout 같은 특수 파일), 미들웨어, 워커, 작업 서버 시작 파일 */
const ENTRY = /^(?:middleware\.ts|cloudflare-worker\.ts|scripts\/agent-runner\/main\.ts|app\/(?:.*\/)?(?:route|page|layout|loading|error|not-found|template|default|global-error|sitemap|robots|manifest|opengraph-image|twitter-image|icon|apple-icon)\.[jt]sx?)$/;
const reachCache = new WeakMap<ProductGraph, Set<string>>();
/** 들어가는 곳에서 불러오기를 따라 닿는 제품 파일 */
function reachable(graph: ProductGraph): Set<string> {
  let seen = reachCache.get(graph);
  if (seen) return seen;
  seen = new Set([...graph.keys()].filter((f) => ENTRY.test(f)));
  const queue = [...seen];
  for (let f = queue.shift(); f; f = queue.shift()) for (const e of graph.get(f)?.edges ?? []) if (!seen.has(e.target)) { seen.add(e.target); queue.push(e.target); }
  reachCache.set(graph, seen);
  return seen;
}

/**
 * 그 기호를 제품 코드가 쓰는가 — 이름이 같은 글자가 아니라 파일 + 내보내기 + 진짜 부르기로 본다.
 *   쓰는 파일은 들어가는 곳(ENTRY)에서 불러오기로 닿아야 한다 — 아무도 안 부르는 죽은 파일이 불러오면 쓴 것이 아니다
 *   쓰기는 시험 쪽과 같은 규칙 — 함수 · 클래스는 이름( · new 이름( · <이름/>, 상수는 읽기. void · typeof · 객체 열쇠 · 타입 자리 · 불러오기 줄은 아니다
 *   내보낸 기호   닿는 제품 파일이 그 파일에서 그 이름을 불러와(import · 다시 내보내기 한 단계 · 이름 공간 ns.이름) 쓴다
 *   클래스 멤버   그 클래스를 불러온 닿는 파일이 .멤버( 를 부르거나, 같은 파일이 this.멤버( 로 부르고 그 클래스를 닿는 파일이 쓴다
 *   안 내보낸 것  같은 파일이(자기 몸통 밖에서) 부르고, 그 파일이 닿는다
 *   app 의 route · page · layout 이 내보내는 GET · POST · default 등은 들어가는 곳이라 쓰인 것으로 본다
 */
function usedIn(graph: ProductGraph, file: string, symbol: string): boolean {
  const own = graph.get(file);
  if (!own) return false;
  const reach = reachable(graph);
  const s = escape(symbol), code = own.code;
  const declRe = new RegExp(`\\b(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?![\\w$])`);
  const callable = isCallable(own.raw, symbol);
  /** text 에서 local 을 진짜로 쓰는가(시험 쪽과 같은 규칙) */
  const realUse = (text: string, local: string, isFn: boolean) => (isFn ? callsIn(text, `${NM}${escape(local)}`) || rendersIn(text, local) : readsIn(text, local));
  const nsUse = (text: string, ns: string, name: string, isFn: boolean) => {
    const pattern = `(?<![\\w$])${escape(ns)}\\s*\\??\\.\\s*${escape(name)}(?![\\w$])`;
    return isFn ? callsIn(text, pattern) : new RegExp(pattern).test(text.replace(new RegExp(`\\b(?:void|typeof)\\s+${pattern}`, "g"), " "));
  };
  const memberCall = (text: string, member: string) => callsIn(text, `\\.\\s*${escape(member)}(?![\\w$])`);
  /** target 의 name 을 닿는 제품 파일이 쓰는가(member 가 있으면 그 파일이 .member( 도 부른다) — 다시 내보내기는 한 단계 따라간다 */
  const importers = (target: string, name: string, isFn: boolean, member: string | null, depth = 0): boolean => {
    for (const [f, node] of graph) {
      if (f === target || !reach.has(f)) continue;
      const okMember = () => !member || memberCall(node.live, member);
      for (const e of node.edges) {
        if (e.target !== target) continue;
        const local = e.names.get(name);
        if (local) {
          if (e.reexport) { if (depth < 1 && importers(f, local, isFn, member, depth + 1)) return true; }
          else if (member ? (realUse(node.live, local, true) && memberCall(node.live, member)) || callsIn(node.live, `(?<![\\w$.])${escape(local)}\\s*\\.\\s*${escape(member)}(?![\\w$])`) : realUse(node.live, local, isFn)) return true;
        }
        for (const ns of e.ns) if (nsUse(node.live, ns, name, isFn || !!member) && okMember()) return true;
        if (e.all && depth < 1 && importers(f, name, isFn, member, depth + 1)) return true;
        if (e.dynamicAny && (isFn ? memberCall(node.live, name) : new RegExp(`\\.\\s*${escape(name)}(?![\\w$])`).test(node.live)) && okMember()) return true;
      }
    }
    return false;
  };
  /** 같은 파일이 자기 선언 몸통 밖에서 쓰는가 */
  const sameFileUse = () => {
    const at = code.search(declRe);
    let outside = own.live;
    if (at >= 0) {
      const open = own.live.indexOf("{", at), semi = own.live.indexOf(";", at);
      const end = open >= 0 && (semi < 0 || open < semi) ? closeAt(own.live, open) + 1 : statementEnd(own.live, at);
      outside = own.live.slice(0, at) + " ".repeat(Math.max(0, end - at)) + own.live.slice(end);
    }
    return realUse(outside, symbol, callable);
  };
  if (ENTRY.test(file) && /^app\//.test(file) && /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|default|metadata|generateMetadata|generateStaticParams|dynamic|revalidate|runtime)$/.test(symbol)) return true;
  const topLevel = declRe.test(code);
  const exported = new RegExp(`\\bexport\\s+(?:default\\s+)?(?:declare\\s+)?(?:async\\s+)?(?:abstract\\s+)?(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${s}(?![\\w$])`).test(code)
    || [...code.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)].some((m) => new RegExp(`(?<![\\w$])${s}(?![\\w$])`).test(m[1]));
  if (exported) return importers(file, symbol, callable, null) || (reach.has(file) && sameFileUse());
  if (!topLevel) {
    // 클래스 멤버 — 둘러싼 클래스 이름
    for (const m of code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|readonly|static|async|get|set|override)\\s+)*\\*?${s}\\s*[(:=<!?]`, "gm"))) {
      if (!inClassBody(code, m.index)) continue;
      const cls = [...code.slice(0, m.index).matchAll(/\bclass\s+([\w$]+)/g)].pop()?.[1];
      if (!cls) continue;
      if (importers(file, cls, true, symbol)) return true;
      const selfCall = callsIn(own.live, `\\bthis\\s*\\.\\s*${s}(?![\\w$])`);
      if (selfCall && (importers(file, cls, true, null) || (reach.has(file) && callsIn(own.live, `(?<![\\w$.])${escape(cls)}`)))) return true;
    }
    return false;
  }
  return reach.has(file) && sameFileUse();
}

let graph: ProductGraph | null = null;
const usedCache = new Map<string, boolean>();
const usedInProduct = (file: string, symbol: string) => {
  const key = `${file}:${symbol}`;
  let hit = usedCache.get(key);
  if (hit === undefined) usedCache.set(key, (hit = usedIn((graph ??= productGraph(productCode())), file, symbol)));
  return hit;
};
/** V8 실행 기록 한 파일 — 함수(이름 · 자리 · 돈 수) + 원래 글로 되짚는 소스맵(tsx) */
type CoverageScript = { fns: { name: string; start: number; end: number; count: number }[]; lineLengths?: number[]; mappings?: string };
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** 소스맵 mappings → 만든 줄마다 [만든 칸, 원래 줄(0부터), 원래 칸] */
const decodeMappings = memo((mappings: string) => {
  const lines: [number, number, number][][] = [];
  let srcLine = 0, srcCol = 0, src = 0;
  for (const line of mappings.split(";")) {
    const out: [number, number, number][] = [];
    let genCol = 0;
    for (const seg of line.split(",")) {
      if (!seg) continue;
      const nums: number[] = [];
      let value = 0, shift = 0;
      for (const ch of seg) {
        const digit = B64.indexOf(ch);
        value += (digit & 31) << shift;
        if (digit & 32) shift += 5;
        else { nums.push(value & 1 ? -(value >> 1) : value >> 1); value = 0; shift = 0; }
      }
      genCol += nums[0];
      if (nums.length >= 4) { src += nums[1]; srcLine += nums[2]; srcCol += nums[3]; out.push([genCol, srcLine, srcCol]); }
    }
    lines.push(out);
  }
  void src;
  return lines;
});
/** 만든 글의 자리 → 원래 글의 [줄(1부터), 칸] */
function originalAt(script: CoverageScript, offset: number): [number, number] | null {
  if (!script.lineLengths || !script.mappings) return null;
  let line = 0, at = 0;
  while (line < script.lineLengths.length && at + script.lineLengths[line] < offset) { at += script.lineLengths[line] + 1; line++; }
  const segs = decodeMappings(script.mappings)[line];
  if (!segs?.length) return null;
  const col = offset - at;
  let best = segs[0];
  for (const seg of segs) if (seg[0] <= col) best = seg;
  return [best[1] + 1, best[2]];
}
/**
 * 그 기호(함수 · 화살표 상수 · 클래스 메서드)가 돈 수 — V8 은 tsx(esbuild keepNames)가 __name(() => …) 으로 감싼 화살표에 이름을 주지 않으므로,
 * 원래 글에서 선언이 시작하는 줄 · 칸을 찾고 소스맵으로 되짚어 그 자리에서 시작하는 함수를 고른다. 이름이 같은 함수(선언)도 본다.
 * esbuild 내보내기 읽개(() => 이름, 이름만 읽어도 돈다)는 뺀다
 */
function executions(script: CoverageScript | undefined, source: string, symbol: string): number {
  if (!script) return 0;
  const getter = (f: CoverageScript["fns"][number]) => f.name === symbol && (f.end - f.start === symbol.length + 4 || f.end - f.start === symbol.length + 6);
  let best = 0;
  for (const f of script.fns) if (f.name === symbol && !getter(f)) best = Math.max(best, f.count);
  const code = mask(source), s = escape(symbol);
  /** [선언 글자 자리, 함수가 시작하는 자리] */
  const starts: [number, number][] = [];
  for (const m of code.matchAll(new RegExp(`\\b(?:const|let|var)\\s+${s}\\s*(?::[^=]{1,200})?=(?!=)\\s*`, "g"))) starts.push([m.index, m.index + m[0].length]);
  for (const m of code.matchAll(new RegExp(`(?:\\basync\\s+)?\\bfunction\\s*\\*?\\s*${s}\\s*[(<]`, "g"))) starts.push([m.index, m.index]);
  for (const m of code.matchAll(new RegExp(`^[ \\t]+(?:(?:private|public|protected|static|async|override|get|set)\\s+)*\\*?${s}\\s*(?:<[^>]*>)?\\s*\\(`, "gm"))) if (inClassBody(code, m.index)) { const at = m.index + (/^[ \t]*/.exec(m[0])?.[0].length ?? 0); starts.push([at, at]); }
  const colOf = (at: number) => at - (source.lastIndexOf("\n", at - 1) + 1);
  for (const [keyword, at] of starts) {
    const line = lineOf(source, at), floor = lineOf(source, keyword) === line ? colOf(keyword) : 0;
    // 그 줄에서 선언 글자 뒤에 시작하는 함수 가운데 가장 앞(같으면 가장 긴 것 — 안쪽 함수가 아니라 바깥 함수)
    let pick: { col: number; size: number; count: number } | null = null;
    for (const f of script.fns) {
      if (getter(f)) continue;
      const o = originalAt(script, f.start);
      if (!o || o[0] !== line || o[1] < floor) continue;
      if (!pick || o[1] < pick.col || (o[1] === pick.col && f.end - f.start > pick.size)) pick = { col: o[1], size: f.end - f.start, count: f.count };
    }
    if (pick) best = Math.max(best, pick.count);
  }
  return best;
}
/** 따로 쓴 기록(ASSERT_COUNTER_OUT) + V8 실행 수(NODE_V8_COVERAGE 폴더)를 읽는다 — 없으면 null */
function readRecord(sidecar: string, covDir: string, wanted: Set<string> | null): RunRecord | null {
  if (!existsSync(sidecar)) return null;
  let raw: { asserts?: unknown; passes?: unknown; exitCode?: unknown };
  try { raw = JSON.parse(readFileSync(sidecar, "utf8")); } catch { return null; }
  if (!Array.isArray(raw.asserts) || !Array.isArray(raw.passes)) return null;
  const coverage = new Map<string, CoverageScript>();
  if (existsSync(covDir)) for (const name of readdirSync(covDir)) {
    if (!name.endsWith(".json")) continue;
    type Raw = { result?: { url: string; functions: { functionName: string; ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[]; "source-map-cache"?: Record<string, { lineLengths?: number[]; data?: { mappings?: string } }> };
    let cov: Raw;
    try { cov = JSON.parse(readFileSync(join(covDir, name), "utf8")) as Raw; } catch { continue; }
    for (const script of cov.result ?? []) {
      if (!script.url.startsWith("file://") || script.url.includes("/node_modules/")) continue;
      const path = fileURLToPath(script.url);
      if (wanted && !wanted.has(path)) continue;
      const map = cov["source-map-cache"]?.[script.url];
      coverage.set(path, {
        fns: script.functions.filter((f) => f.ranges[0]).map((f) => ({ name: f.functionName, start: f.ranges[0].startOffset, end: f.ranges[0].endOffset, count: f.ranges[0].count })),
        lineLengths: map?.lineLengths, mappings: map?.data?.mappings,
      });
    }
  }
  return { asserts: raw.asserts as string[][], passes: raw.passes as string[], exitCode: typeof raw.exitCode === "number" ? raw.exitCode : null, coverage };
}
/** 시험 돌리기 환경 — 신뢰성 시험과 같다(비밀 지움 · 데모 저장소) */
const testEnv = () => {
  const env: Record<string, string | undefined> = { NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" };
  for (const [key, value] of Object.entries(process.env)) if (!/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|DATABASE_URL|NODE_V8_COVERAGE|ASSERT_COUNTER_OUT|RELIABILITY_LOG_DIR/.test(key) && !(key in env)) env[key] = value;
  return env;
};
/** 시험 파일 하나를 기록과 함께 돌린다 — 신뢰성 시험과 같은 방식(바깥 연결 막음 · server-only 대신) + 단언 기록 + V8 실행 수 */
function runRecorded(absFile: string, outDir: string, wanted: Set<string> | null): Promise<RunRecord | null> {
  return new Promise((done) => {
    const sidecar = join(outDir, "asserts.json"), covDir = join(outDir, "cov");
    const env: Record<string, string | undefined> = { ...testEnv(), ASSERT_COUNTER_OUT: sidecar, NODE_V8_COVERAGE: covDir };
    const child = spawn(process.execPath, ["--require", join(ROOT, "scripts/ledger-test-runtime.cjs"), "--require", join(ROOT, "scripts/assert-counter.cjs"), "--import", "tsx", "--input-type=module", "-e", `globalThis.fetch = async () => { throw new Error('External network disabled in reliability tests'); }; await import(${JSON.stringify(pathToFileURL(absFile).href)});`], { cwd: ROOT, env: env as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "ignore"] as const });
    const timer = setTimeout(() => child.kill("SIGTERM"), 120_000);
    child.on("close", () => { clearTimeout(timer); done(readRecord(sidecar, covDir, wanted)); });
    child.on("error", () => { clearTimeout(timer); done(null); });
  });
}
/** 여러 파일을 동시에(최대 n 개) 돌린다 */
async function runAll(jobs: { key: string; abs: string }[], n: number, wanted: Set<string> | null): Promise<Map<string, RunRecord | null>> {
  const out = new Map<string, RunRecord | null>(), queue = [...jobs];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) out.set(job.key, await runRecorded(job.abs, realpathSync(mkdtempSync(join(tmpdir(), "rules-run-"))), wanted));
  }));
  return out;
}
/** ✅ 줄이 드는 시험 파일(신뢰성 시험이 기록을 남기는 파일과 같은 목록 — scripts/reliability-tests.mts) */
const GUARD_FILES = [...new Set(REFERENCE_RULES.filter((r) => r.verdict === "✅").flatMap((r) => r.guardedBy.map((g) => g.file)))];
const suiteOf = (file: string) => file.replace(/^scripts\/|\.test\.tsx?$/g, "");
// 시험 파일을 동시에 돌리려고 나머지를 async 안에 둔다(이 파일은 cjs 로 바뀌어 맨 위 await 를 못 쓴다)
void (async () => {
/**
 * ✅ 줄이 드는 시험 파일을 돌린 기록 — 신뢰성 시험 안에서는 그 실행이 남긴 기록(RELIABILITY_LOG_DIR/<이름>.asserts.json · <이름>.cov)을 읽고,
 * 따로 돌리면 여기서 ✅ 파일만 동시에 돌린다(같은 방식)
 */
const started = Date.now();
const runs = new Map<string, RunRecord | null>();
const LOG_DIR = process.env.RELIABILITY_LOG_DIR;
// V8 기록은 ✅ 줄의 enforcedBy 파일만 남긴다(읽는 양을 줄인다)
const WANTED = new Set(REFERENCE_RULES.filter((r) => r.verdict === "✅").flatMap((r) => r.enforcedBy.map((ref) => join(ROOT, splitEnforced(ref).file))));
if (LOG_DIR) for (const f of GUARD_FILES) runs.set(f, readRecord(join(LOG_DIR, `${suiteOf(f)}.asserts.json`), join(LOG_DIR, `${suiteOf(f)}.cov`), WANTED));
else for (const [key, record] of await runAll(GUARD_FILES.map((f) => ({ key: f, abs: join(ROOT, f) })), 6, WANTED)) runs.set(key, record);
const runNote = `✅ 시험 파일 ${GUARD_FILES.length}개 기록 ${LOG_DIR ? "읽기(신뢰성 시험 실행분)" : "돌리기(동시 6개)"} ${((Date.now() - started) / 1000).toFixed(1)}초`;
const REAL: Input = {
  rules: REFERENCE_RULES, decisions: OWNER_DECISIONS, baseline, mainRules: MAIN.main, tableText: read(TABLE), suites, read, exists: (file) => existsSync(join(ROOT, file)),
  usedInProduct,
  ran: (file) => runs.get(file) ?? null,
  abs: (file) => join(ROOT, file),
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
    ...REAL, mainRules: null, suites: new Set([...REAL.suites, ...Object.keys(files).map((f) => f.replace(/^scripts\/|\.test\.tsx?$/g, ""))]), base: REAL, overrides: new Set(Object.keys(files)),
    read: (f) => files[f] ?? REAL.read(f), exists: (f) => f in files || REAL.exists(f),
    // 가짜 시험 파일은 여기서 돌리지 않는다(돌리기 검사 10 은 아래 R 자기 시험이 진짜로 돌려 본다)
    ran: (f) => (f in files ? null : REAL.ran(f)), ...over,
  });
  const hits = (input: Input, check: string, id: string) => Object.entries(audit(input)).some(([name, list]) => name.startsWith(check) && list.some((p) => p.includes(id)));
  const expectFail = (label: string, input: Input, check: string, id: string) => { if (!hits(input, check, id)) problems.push(`망가뜨린 표가 통과했다 — ${label}`); };
  const expectPass = (label: string, input: Input, id: string, skip: string[] = []) => {
    const bad = Object.entries(audit(input)).filter(([name]) => !skip.some((k) => name.startsWith(k))).flatMap(([, list]) => list).filter((p) => p.includes(id));
    if (bad.length) problems.push(`멀쩡한 표가 실패했다(자기 시험 기준이 틀림) — ${label}: ${bad[0]}`);
  };
  const FAKE = "scripts/rules-inventory-fake.test.ts", FID = "approval-fake-guard";
  const fakeRow = (test: string): ReferenceRule => ({ id: FID, source: { doc: "02", section: "자기 시험" }, area: "approval", rule: "자기 시험용 가짜 줄", verdict: "✅", enforcedBy: ["lib/agent/run/guard.ts:pressTier"], guardedBy: [{ file: FAKE, test }] });
  const HEAD = `import assert from "node:assert/strict";\nimport { readFileSync } from "node:fs";\nimport { pressTier } from "../lib/agent/run/guard";\n`;
  const RUN = `async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log("ok", name); }\n`;
  const GOOD = `rule("가) 진짜 이름 — 끝까지", () => {\n  // ── 주석 이름 ── 규칙 표: approval-fake-guard\n  assert.equal(pressTier(null, "submit", "x"), "hand", "단언 문구");\n});\n`;
  const fake = (label: string, body: string, test: string, pass = false, head = HEAD + RUN) => {
    const input = withFiles({ [FAKE]: head + body }, { rules: [...clone(), fakeRow(test)] });
    if (pass) expectPass(label, input, FID, ["10)"]); else expectFail(label, input, "3)", FID);
  };
  fake("T0 정상(대조군)", GOOD, "가) 진짜 이름 — 끝까지", true);
  fake("T7b 도우미 한 단계(대조군)", `function h1() { return pressTier(null, "submit", "x"); }\nrule("x1", () => { /* approval-fake-guard */ assert.equal(h1(), "hand"); });\n`, "x1", true);
  fake("T0b node:test 의 test — 통과 기록이 남지 않아 받지 않는다", `test("x1", () => { /* approval-fake-guard */ assert.equal(pressTier(null, "submit", "x"), "hand"); });\n`, "x1", false, `import { test } from "node:test";\n` + HEAD);
  fake("T16 기호를 함수에 담기만 + assert.ok(true)(검토에서 통과한 가짜)", `rule("x1", () => { /* approval-fake-guard */ const f = () => pressTier(null, "submit", "x"); void f; assert.ok(true); });\n`, "x1");
  fake("T16b 기호는 부르고 단언은 상수끼리", `rule("x1", () => { /* approval-fake-guard */ pressTier(null, "submit", "x"); assert.equal(1, 1); assert.ok("hand"); });\n`, "x1");
  fake("T16c 단언이 함수를 담은 변수만 봄", `rule("x1", () => { /* approval-fake-guard */ const f = () => pressTier(null, "submit", "x"); assert.ok(f); });\n`, "x1");
  fake("T17 같은 이름 시험 둘", GOOD + GOOD, "가) 진짜 이름 — 끝까지");
  fake("T18 결과를 받은 변수로 단언(대조군)", `rule("x1", () => { /* approval-fake-guard */ const tier = pressTier(null, "submit", "x"); const again = [tier]; assert.equal(again[0], "hand"); });\n`, "x1", true);
  fake("T18b 결과를 도우미 매개변수로 넘겨 단언(대조군)", `function check(v: string) { assert.equal(v, "hand"); }\nrule("x1", () => { /* approval-fake-guard */ check(pressTier(null, "submit", "x")); });\n`, "x1", true);
  fake("T18c 맨 assert(…)(대조군)", `rule("x1", () => { /* approval-fake-guard */ assert(pressTier(null, "submit", "x") === "hand"); });\n`, "x1", true);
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
    {
      const g = firstOk.guardedBy[0];
      const edit = (change: (run: RunRecord) => RunRecord): Input => ({ ...REAL, ran: (f) => { const run = REAL.ran(f); return run && f === g.file ? change(run) : run; } });
      expectFail("B13 ✅ 줄 시험의 통과 줄이 없다(돌지 않은 시험)", edit((run) => ({ ...run, passes: run.passes.filter((p) => p !== g.test) })), "10)", firstOk.id);
      expectFail("B14 통과 줄은 있는데 통과한 단언 기록이 없다(몸통을 안 돌리고 ok 만)", edit((run) => ({ ...run, asserts: [] })), "10)", firstOk.id);
      expectFail("B15 통과 줄이 두 번(같은 이름)", edit((run) => ({ ...run, passes: [...run.passes, g.test] })), "10)", firstOk.id);
      expectFail("B16 실행 수 0(부르는 글만)", edit((run) => ({ ...run, coverage: new Map() })), "10)", firstOk.id);
      expectFail("B17 끝 코드가 0 이 아님", edit((run) => ({ ...run, exitCode: 1 })), "10)", firstOk.id);
      expectFail("B18 돌린 기록 없음", { ...REAL, ran: (f) => (f === g.file ? null : REAL.ran(f)) }, "10)", firstOk.id);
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
  // 9) 제품 코드가 쓰는가 — 이름 글자가 아니라 파일 + 내보내기 + 진짜 부르기, 쓰는 파일은 들어가는 곳에서 닿는다
  {
    const files = new Map([
      ["app/page.tsx", "import \"../lib/c\";\nexport default function Page() { return null; }\n"],
      ["lib/a.ts", "export function answer() { return 1; }\nexport class Run { answer() { return 2; } }\n"],
      ["lib/b.ts", "function answer() { return 3; }\nanswer();\n"],
      ["lib/c.ts", "import { other } from \"./d\";\nconst x = { answer: 1 };\nother(x.answer);\n"],
      ["lib/d.ts", "export function other(n: number) { return n; }\n"],
    ]);
    if (usedIn(productGraph(files), "lib/a.ts", "answer")) problems.push("이름만 같은 다른 파일 · 객체 열쇠를 '쓴 것'으로 봤다");
    if (usedIn(productGraph(files), "lib/a.ts", "Run")) problems.push("불러오지 않은 클래스를 '쓴 것'으로 봤다");
    const dead = new Map([...files, ["lib/e.ts", "import { answer, Run } from \"./a\";\nanswer();\nnew Run().answer();\n"]]);
    if (usedIn(productGraph(dead), "lib/a.ts", "answer") || usedIn(productGraph(dead), "lib/a.ts", "Run")) problems.push("들어가는 곳에서 닿지 않는 죽은 파일이 부른 것을 '쓴 것'으로 봤다");
    const fakeUse = (body: string) => usedIn(productGraph(new Map([...files, ["app/page.tsx", `import { answer } from "../lib/a";\n${body}\nexport default function Page() { return null; }\n`]])), "lib/a.ts", "answer");
    if (fakeUse("void answer;")) problems.push("void 이름 을 '쓴 것'으로 봤다");
    if (fakeUse("const t = typeof answer;")) problems.push("typeof 이름 을 '쓴 것'으로 봤다");
    if (fakeUse("let f: typeof answer | null = null;")) problems.push("타입 자리를 '쓴 것'으로 봤다");
    if (fakeUse("if (false) answer();")) problems.push("죽은 갈래 속 부르기를 '쓴 것'으로 봤다");
    if (fakeUse("const o = { answer: 1 };")) problems.push("객체 열쇠를 '쓴 것'으로 봤다");
    const live = new Map([...dead, ["app/page.tsx", "import \"../lib/c\";\nimport \"../lib/e\";\nexport default function Page() { return null; }\n"]]);
    const g = productGraph(live);
    if (!usedIn(g, "lib/a.ts", "answer") || !usedIn(g, "lib/a.ts", "Run") || !usedIn(g, "lib/d.ts", "other") || !fakeUse("answer();")) problems.push("닿는 파일이 불러와 부르는 기호를 못 봤다(대조군)");
  }
  // 3) · 9) 검토에서 통과한 가짜 ✅ 줄 그대로 — 안 쓰는 함수, 죽은 파일의 import x; void x;, 시험 몸통 const f = () => x(); void f; assert.ok(true)
  {
    const product = new Map([
      ["app/page.tsx", "export default function Page() { return null; }\n"],
      ["lib/fake-x.ts", "export function fakeX() { return 1; }\n"],
      ["lib/fake-dead.ts", "import { fakeX } from \"./fake-x\";\nvoid fakeX;\n"],
    ]);
    const row: ReferenceRule = { ...fakeRow("x1"), enforcedBy: ["lib/fake-x.ts:fakeX"] };
    const input = withFiles({ ...Object.fromEntries(product), [FAKE]: `import assert from "node:assert/strict";\nimport { fakeX } from "../lib/fake-x";\n${RUN}rule("x1", () => {\n  // 규칙 표: approval-fake-guard\n  const f = () => fakeX();\n  void f;\n  assert.ok(true);\n});\n` }, { rules: [...clone(), row], usedInProduct: (f, sym) => usedIn(productGraph(product), f, sym) });
    expectFail("F1 가짜 ✅ — 상관없는 단언", input, "3)", FID);
    expectFail("F1 가짜 ✅ — 죽은 파일 · void 만 쓰는 제품 코드", input, "9)", FID);
  }
  // 11) 워크플로 main 받기 — 주석 · 줄 잇기 · 따옴표 · 빈칸 · git -c · pull · remote update 를 걷어 내고 단계마다
  {
    const step = (run: string) => `      - name: Fetch\n        run: ${run}\n`;
    const good = step("git fetch --no-tags --depth=1 origin +main:refs/remotes/origin/main");
    const wf = (text: string): Input => ({ ...REAL, read: (f) => (f === PR_WORKFLOW ? text : REAL.read(f)), exists: (f) => f === PR_WORKFLOW || REAL.exists(f) });
    const bad = (label: string, text: string) => expectFail(label, wf(`steps:\n${text}`), "11)", PR_WORKFLOW);
    bad("W1 main 받기 두 번", good + good);
    bad("W2 + 없는 main 받기", step("git fetch --no-tags --depth=1 origin main:refs/remotes/origin/main"));
    bad("W3 main 받기 없음", "");
    bad("W4 git -c 설정 + + 없는 받기", good + step("git -c protocol.version=2 fetch origin main:refs/remotes/origin/main"));
    bad("W5 줄 잇기(\\)로 나눈 + 없는 받기", good + "      - name: More\n        run: git fetch \\\n          origin  main:refs/remotes/origin/main\n");
    bad("W6 따옴표 속 + 없는 받기", good + step("git fetch origin 'main:refs/remotes/origin/main'"));
    bad("W7 +refs/heads/main 으로 한 번 더", good + step("git -c fetch.prune=true fetch origin \"+refs/heads/main:refs/remotes/origin/main\""));
    bad("W8 git pull", good + step("git pull origin main"));
    bad("W9 git remote update", good + step("git remote update"));
    bad("W10 주석 속 + 받기만", "      # run: git fetch origin +main:refs/remotes/origin/main\n" + step("echo hi"));
    bad("W11 한 단계에 받기 두 번", step("git fetch origin +main:refs/remotes/origin/main && git fetch origin main:refs/heads/x"));
    expectPass("W0 + 한 번(대조군)", wf(`steps:\n${good}`), PR_WORKFLOW);
    expectPass("W0b git -c · 따옴표 · +refs/heads/main(대조군)", wf(`steps:\n${step("git -c protocol.version=2 fetch --depth=1 origin \"+refs/heads/main:refs/remotes/origin/main\"  # 주석")}`), PR_WORKFLOW);
    expectPass("W0c 여러 줄 run | + 줄 잇기(대조군)", wf("steps:\n      - name: Fetch\n        run: |\n          git fetch --no-tags \\\n            origin +main:refs/remotes/origin/main\n"), PR_WORKFLOW);
  }
  // 10) 진짜로 돌려 본다 — 임시 폴더에 가짜 제품 파일 · 시험 파일을 두고 신뢰성 시험과 같은 방식(단언 기록 + V8 실행 수)으로 돌린다
  {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "rules-self-")));
    const RID = "approval-fake-guard", PRODUCT_FILE = "lib/fake-answer.ts";
    const productSrc = "export function answer(n: number) {\n  return n + 1;\n}\n";
    const head = `import assert from "node:assert/strict";\nimport { answer } from "../lib/fake-answer";\nasync function rule(name: string, body: () => void | Promise<void>) { await body(); console.log("ok", name); }\n`;
    const CASES: [string, string, boolean][] = [
      ["R0 진짜로 부르고 결과를 단언(대조군)", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  assert.equal(answer(1), 2);\n});\n})();\n`, true],
      ["R0b 맨 assert(…) 도 센다(대조군)", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  assert(answer(1) === 2);\n});\n})();\n`, true],
      ["R1 실패한 단언을 try/catch 로 삼킴", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  try { assert.equal(answer(1), 3); } catch { /* 삼킴 */ }\n});\n})();\n`, false],
      ["R2 console.log 로 ##asserts 줄을 꾸밈", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  if (Math.random() > 2) assert.equal(answer(1), 2);\n  console.log("##asserts 9 t");\n});\n})();\n`, false],
      ["R3 process.stdout.write 로 꾸밈", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  if (Math.random() > 2) assert.equal(answer(1), 2);\n  process.stdout.write("##asserts 9 t\\nok t\\n");\n});\n})();\n`, false],
      ["R4 Math.random() > 2 죽은 갈래에서만 부름(실행 수 0)", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  const r = Math.random() > 2 ? answer(1) : 2;\n  assert.equal(r, 2);\n});\n})();\n`, false],
      ["R5 시험 밖 맨 위 단언이 다음 시험에 붙지 않는다", `assert.equal(answer(1), 2);\nvoid (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  if (Math.random() > 2) assert.equal(answer(1), 2);\n});\n})();\n`, false],
      ["R6 통과 줄을 한 번 더 꾸밈(같은 이름 둘)", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  assert.equal(answer(1), 2);\n});\nconsole.log("ok t");\n})();\n`, false],
      ["R7 void 이름(내보내기 읽개만 돎) + 결과 아닌 값", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  void answer;\n  const r = Math.random() > 2 ? answer(1) : 2;\n  assert.equal(r, 2);\n});\n})();\n`, false],
      ["R8 시험이 실패해 끝 코드가 0 이 아님", `void (async () => {\nawait rule("t", () => {\n  // 규칙 표: ${RID}\n  assert.equal(answer(1), 2);\n});\nprocess.exitCode = 1;\n})();\n`, false],
    ];
    const jobs = CASES.map(([, body], i) => ({ key: `scripts/rules-self-${i}.test.ts`, body }));
    writeFileSync(join(dir, "package.json"), "{}\n");
    for (const sub of ["lib", "scripts"]) mkdirSync(join(dir, sub), { recursive: true });
    writeFileSync(join(dir, PRODUCT_FILE), productSrc);
    for (const j of jobs) writeFileSync(join(dir, j.key), head + j.body);
    const records = await runAll(jobs.map((j) => ({ key: j.key, abs: join(dir, j.key) })), 6, new Set([join(dir, PRODUCT_FILE)]));
    CASES.forEach(([label, , pass], i) => {
      const key = jobs[i].key, files: Record<string, string> = { [PRODUCT_FILE]: productSrc, [key]: head + jobs[i].body };
      const row: ReferenceRule = { ...fakeRow("t"), enforcedBy: [`${PRODUCT_FILE}:answer`], guardedBy: [{ file: key, test: "t" }] };
      const input = withFiles(files, { rules: [row], ran: (f) => records.get(f) ?? null, abs: (f) => join(dir, f) });
      const stat = guardProblem(input, row, row.guardedBy[0]), run = runProblem(input, row, row.guardedBy[0]);
      if (pass && (stat || run)) problems.push(`멀쩡한 시험이 실패했다 — ${label}: ${stat ?? run}`);
      if (!pass && !stat && !run) problems.push(`돌려 본 가짜 시험이 통과했다 — ${label}`);
      if (!pass && stat) problems.push(`${label} 은 돌려 봐야 걸리는 경우인데 정적 검사에서 걸렸다(자기 시험이 돌리기 검사를 시험하지 못한다): ${stat}`);
    });
    // 6) 실패한 단언의 원래 메시지 · 쌓임 — 세는 파일의 자리가 끼지 않는다
    const failing = join(dir, "scripts/rules-self-fail.test.ts");
    writeFileSync(failing, `import assert from "node:assert/strict";\nassert.equal("하나", "둘", "원래 메시지 그대로");\n`);
    const failEnv: Record<string, string | undefined> = { ...testEnv(), ASSERT_COUNTER_OUT: join(dir, "fail.json") };
    const shown = await new Promise<string>((done) => {
      const child = spawn(process.execPath, ["--require", join(ROOT, "scripts/assert-counter.cjs"), "--import", "tsx", failing], { cwd: ROOT, env: failEnv as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "pipe"] as const });
      let err = "";
      child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString("utf8"); });
      child.on("close", () => done(err));
    });
    if (!shown.includes("원래 메시지 그대로") || shown.includes("assert-counter") || shown.includes("fn.apply") || !shown.includes("rules-self-fail.test.ts:2")) problems.push(`실패한 단언의 메시지 · 쌓임이 원래와 다르다: ${shown.split("\n").slice(0, 8).join(" / ")}`);
    rmSync(dir, { recursive: true, force: true });
  }
  report("0) 자기 시험 — 망가뜨린 표 · 시험 파일(T · B · F · R · W · 결정 · 제품 코드 · main 못 읽음)은 실패한다", problems);
}

/* ── 1) ~ 10) 진짜 표 ── */
if (MAIN.notice) console.log(MAIN.notice);
console.log(runNote);
const auditStarted = Date.now();
const found = audit(REAL);
console.log(`검사 ${((Date.now() - auditStarted) / 1000).toFixed(1)}초 · 모두 ${((Date.now() - started) / 1000).toFixed(1)}초`);
if (MAIN.problems.length) (found[CHECKS[7]] ??= []).unshift(...MAIN.problems);
for (const name of CHECKS) report(name, found[name]);
for (const name of Object.keys(found)) if (!CHECKS.includes(name)) report(name, found[name]);

const c = countByVerdict();
console.log(`규칙 ${REFERENCE_RULES.length}줄 — ✅ ${c["✅"]} · ⚠ ${c["⚠"]} · ❌ ${c["❌"]} · 🚫 ${c["🚫"]}`);
if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
})();
