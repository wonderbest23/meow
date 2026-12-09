import assert from "node:assert/strict";

/*
 * 규칙: 손님 글의 어느 줄도 여는 괄호로 끝나지 않고, 닫히지 않은 괄호의 뒷부분으로 시작하지 않는다 — 손님 글이 되는 한 곳(customerText)이 잇는다.
 * 2026-12-10 손님 대화 점검 7차 17 · 23: 저장된 글에 '(' 바로 뒤 줄바꿈이 있었다.
 *   "대표님 나이대가 어떻게 되세요? (\n만 39세 이하 · 40세 이상)" · "2. 근무 조건: 시급, 근무 요일과 시간 (\n모르면 비워 두고 '확인 필요'로 남길게요)"
 *   코드의 말풍선 자르기 · 출처 괄호 고치기(⑥) · 목록 모양은 줄바꿈을 넣지 않는다 — AI 가 쓴 글 그대로였다. 화면 · 기록이 쓰는 확정 답 한 곳에서 고친다.
 * 칸: 1) 두 실제 글  2) 만든 칸 — 여는 괄호 종류 × 줄바꿈 수(1 · 2) × 괄호 앞 빈칸 유무 × 줄 뒤에 다른 줄  3) 멀쩡한 글은 그대로(짝 맞는 괄호 · 줄 시작 목록 · 닫힌 괄호 뒤 줄바꿈)
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const OPEN = "([（「『【";
const CLOSE: Record<string, string> = { "(": ")", "[": "]", "（": "）", "「": "」", "『": "』", "【": "】" };
/** 어느 줄이 여는 괄호로 끝나거나, 앞 줄에서 열린 괄호가 닫히지 않은 채 다음 줄로 넘어갔나 */
function dangling(text: string): string | null {
  for (const line of text.split("\n")) {
    const trimmed = line.trimEnd();
    if (trimmed && OPEN.includes(trimmed.at(-1)!)) return `여는 괄호로 끝나는 줄: ${JSON.stringify(line)}`;
    let depth = 0;
    for (const char of line) { if (OPEN.includes(char)) depth++; else if (Object.values(CLOSE).includes(char)) depth--; }
    if (depth > 0) return `닫히지 않은 괄호가 다음 줄로: ${JSON.stringify(line)}`;
    if (depth < 0) return `닫히지 않은 괄호의 뒷부분으로 시작: ${JSON.stringify(line)}`;
  }
  return null;
}

async function main() {
  const { customerText } = await import("../lib/talk/customer-words");

  rule("1) 실제 두 글 — 괄호 안이 한 줄로", () => {
    assert.equal(customerText("대표님 나이대가 어떻게 되세요? (\n만 39세 이하 · 40세 이상)"), "대표님 나이대가 어떻게 되세요? (만 39세 이하 · 40세 이상)");
    const list = "근로계약서에 꼭 넣을 내용만 알려 주세요.\n\n1. 알바생 이름: 서명받을 분의 이름\n2. 근무 조건: 시급, 근무 요일과 시간 (\n모르면 비워 두고 '확인 필요'로 남길게요)";
    assert.equal(customerText(list), "근로계약서에 꼭 넣을 내용만 알려 주세요.\n\n1. 알바생 이름: 서명받을 분의 이름\n2. 근무 조건: 시급, 근무 요일과 시간 (모르면 비워 두고 '확인 필요'로 남길게요)");
  });

  rule("2) 만든 칸 — 여는 괄호 × 줄바꿈 수 × 앞 빈칸 × 뒤에 다른 줄", () => {
    for (const open of OPEN) for (const breaks of ["\n", "\n\n", " \n ", "\n  "]) for (const space of ["", " "]) for (const tail of ["", "\n다음 줄이에요.", "\n\n다음 문단이에요."]) {
      const close = CLOSE[open]!;
      const text = `어느 쪽이 좋으세요?${space}${open}${breaks}가 · 나${close}${tail}`;
      const out = customerText(text);
      assert.equal(dangling(out), null, `${JSON.stringify(text)} → ${JSON.stringify(out)}`);
      assert.ok(out.includes(`${open}가 · 나${close}`), `괄호 안 글이 이어지지 않음: ${JSON.stringify(out)}`);
      if (tail) assert.ok(out.endsWith(tail.trim()), `뒤 줄이 사라짐: ${JSON.stringify(out)}`);
    }
    // 괄호 안 글이 줄 중간에서 끊긴 것(열린 괄호 뒤에 글이 조금 있고 다음 줄에서 닫힘)
    for (const open of OPEN) {
      const close = CLOSE[open]!;
      const out = customerText(`근무 조건을 알려 주세요 ${open}예: 주 3일\n오후 2시~6시${close}\n고마워요.`);
      assert.equal(dangling(out), null, JSON.stringify(out));
      assert.ok(out.includes(`${open}예: 주 3일 오후 2시~6시${close}`), JSON.stringify(out));
    }
  });

  rule("3) 멀쩡한 글은 그대로", () => {
    for (const text of ["한도는 7천만 원, 5년(거치 2년)이에요.\n2. 다음 줄", "1. 첫째\n2. 둘째 (보기)\n3. 셋째", "가격은 (부가세 별도)\n다음 줄이에요.", "괄호 없는 글이에요.\n\n둘째 문단."]) assert.equal(customerText(text), text);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-no-dangling-bracket: all rules passed");
}
void main();
