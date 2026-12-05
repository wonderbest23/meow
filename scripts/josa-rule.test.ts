import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hasFinalConsonant, withEul, withRo } from "../lib/josa";

/*
 * 손님이 읽는 글에 '을(를) · (이)가 · 은(는) · (으)로' 같은 둘 다 적은 조사가 없다 — 받침을 보고 하나만(lib/josa.ts withEul · withRo · withIeyo).
 * 실행 에이전트 · 자율 채팅 · 그 카드가 만드는 글(lib/agent · lib/talk · components/agent-* · components/talk-* · app/plan/talk)의 글자 줄을 모두 본다(주석은 뺀다).
 * 2026-12-05 5차 대조 — 엔진 기록 '…을(를) 눌렀어요' · 카드 '…을(를) 눌러 볼까요?'. 새 글을 쓸 때 이 시험이 막는다.
 */
const ROOTS = ["lib/agent", "lib/talk", "app/plan/talk"];
const PREFIX = ["components/agent-", "components/talk-"];
const BOTH = /\((을|를|이|가|은|는|와|과|으)\)/;

const files: string[] = [];
const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(ts|tsx|mjs)$/.test(name)) files.push(path); } };
for (const root of ROOTS) walk(root);
for (const name of readdirSync("components")) if (PREFIX.some((prefix) => `components/${name}`.startsWith(prefix)) && /\.(ts|tsx)$/.test(name)) files.push(join("components", name));

const bad: string[] = [];
for (const file of files) {
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, "");
    if (/^\s*(\*|\/\*)/.test(line)) return;
    if (BOTH.test(code)) bad.push(`${file}:${i + 1} ${line.trim().slice(0, 120)}`);
  });
}
assert.equal(bad.length, 0, `손님이 읽는 글에 둘 다 적은 조사가 있어요 — lib/josa.ts 를 쓰세요:\n${bad.join("\n")}`);
// 받침 고르기가 맞다 — 따옴표 · 영어 이름표도
assert.equal(withEul("'문의 보내기'"), "'문의 보내기'를");
assert.equal(withEul("'제출' 버튼"), "'제출' 버튼을");
assert.equal(withEul("'Send'"), "'Send'를");
assert.equal(withRo("'제출'"), "'제출'로");
assert.equal(withRo("'취소'"), "'취소'로");
assert.equal(withRo("'확인'"), "'확인'으로");
assert.ok(hasFinalConsonant("결제") === false && hasFinalConsonant("신청") === true);
console.log(`josa-rule: ${files.length}개 파일에 둘 다 적은 조사 없음`);
