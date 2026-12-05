import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { assertNoSecrets, secretsIn } from "./lib/no-secrets";

// 시험 도구: 민감값 검사는 시각 숫자에 우연히 낀 바늘로 떨어지지 않는다(묶음 #667 · #669 배포에서 두 번)
const NEEDLES = ["Secret-pass1", "123456", "010-0000-0000", "4111", "123"];

// 1) 시각은 통과 — 숫자 값 · 숫자 글 · ISO 시각
assert.deepEqual(secretsIn({ since: 1733334111234, at: 1796411130000 }, NEEDLES), [], "숫자 값(밀리초 시각)은 보지 않는다");
assert.deepEqual(secretsIn({ stamp: "1733334111234" }, NEEDLES), [], "숫자 글 안의 4111 은 앞뒤가 숫자라 걸리지 않는다");
assert.deepEqual(secretsIn({ updatedAt: "2026-12-05T01:02:03.123Z" }, NEEDLES), [], "ISO 시각의 .123 은 보지 않는다");
assert.deepEqual(secretsIn({ id: "run-1234567" }, ["123456"]), [], "더 긴 숫자 덩어리 안은 우연");

// 2) 진짜 값은 걸림
assert.deepEqual(secretsIn({ card: "4111 1111 1111 1111" }, NEEDLES), ["4111"], "띄어 쓴 카드 번호");
assert.deepEqual(secretsIn({ pairs: [{ name: "인증번호", value: "123456" }] }, NEEDLES), ["123456"], "배열 · 깊은 칸");
assert.deepEqual(secretsIn({ note: "비번은 Secret-pass1 이에요" }, NEEDLES), ["Secret-pass1"]);
assert.deepEqual(secretsIn({ phone: "010-0000-0000" }, NEEDLES), ["010-0000-0000"]);
assert.deepEqual(secretsIn({ cvc: "123" }, NEEDLES), ["123"], "숫자만인 글 전체");
assert.deepEqual(secretsIn({ "4111": true }, NEEDLES), ["4111"], "키 이름도 본다");
assert.deepEqual(secretsIn({ text: "900101-1234567" }, [/900101|010-1234/]), ["/900101|010-1234/"], "정규식 바늘");
assert.throws(() => assertNoSecrets({ v: "4111-1111" }, NEEDLES, "상태"), /4111/);
assert.doesNotThrow(() => assertNoSecrets({ at: 1796411141110 }, NEEDLES, "상태"));

// 3) 규칙: 시험에서 숫자 바늘을 JSON.stringify(…) 전체에 직접 걸지 않는다 — 이 도구를 쓴다
const DIGIT_NEEDLE_ON_JSON = /JSON\.stringify\([^)]*\)\)?\s*\.(?:includes|match)\(\s*(?:"\d[\d-]*"|\/[^/]*\d{3,}[^/]*\/)|\/[^/\n]*\d{3,}[^/\n]*\/\.test\(JSON\.stringify|SECRETS\.test\(JSON\.stringify/;
const offenders = readdirSync("scripts").filter((name) => name.endsWith(".test.ts") && name !== "no-secrets.test.ts")
  .filter((name) => readFileSync(`scripts/${name}`, "utf8").split("\n").some((line) => DIGIT_NEEDLE_ON_JSON.test(line) && !line.includes("// no-secrets: 숫자 값 자체를 보는 시험")));
assert.deepEqual(offenders, [], `숫자 바늘을 JSON 전체에 거는 시험 — scripts/lib/no-secrets.ts 의 secretsIn · assertNoSecrets 로: ${offenders.join(", ")}`);

console.log("no-secrets: 시각은 통과 · 진짜 값은 걸림 · 숫자 바늘을 JSON 전체에 거는 시험 없음 — 통과");
