import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: 손님이 스스로 끊은 차례는 보인 글이 없어도 하루 대화 횟수를 돌려주지 않는다. 돌려주는 것은 우리 쪽 실패(서버 · AI 오류)뿐.
 * 2026-12-07 점검: 첫 글자가 나오기 전에 손님이 대화를 끊으면(화면 닫기 · 멈추기) 그 차례를 하루 횟수에서 돌려줬다(lib/talk/limits.ts turnWasCut).
 *   AI 는 끊기 전까지 이미 돌았으므로, '보내고 바로 끊기'를 되풀이하면 하루 한도 없이 AI 비용을 쓸 수 있었다.
 * 칸: 끝난 까닭 4(failed · end · asked · steps) × 손님이 끊음 2 × 보인 것 3(없음 · 글 · 카드) = 24 칸
 *     + /api/talk 가 끊음 여부를 늘 넘기고, 돌려주기(refundTalkTurn)는 이 판정을 지난 곳에서만 부른다 + 끊음은 손님 연결이 끊긴 때(요청 abort · 흐름 cancel)에만 켜진다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
/** 줄 주석만 뺀다(코드 안 문자열에 '/*' 같은 글자가 있어 덩어리 주석 지우기는 쓰지 않는다) */
const code = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/^\s*\*.*$/gm, "");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mts)$/.test(name)) out.push(path);
  }
  return out;
}

async function main() {
  const { turnWasCut } = await import("../lib/talk/limits");

  await rule("1) 24 칸 — 돌려주는 것은 '우리 쪽 실패 · 손님이 끊지 않음' 칸뿐, 보인 것과 상관없다", () => {
    const reasons = ["failed", "end", "asked", "steps"] as const;
    const shownCells = ["없음", "글", "카드"] as const;
    let refunded = 0;
    for (const reason of reasons) for (const aborted of [true, false]) for (const shown of shownCells) {
      const got = turnWasCut({ reason }, { aborted });
      const want = reason === "failed" && !aborted;
      assert.equal(got, want, `까닭 ${reason} · 손님이 끊음 ${aborted} · 보인 것 ${shown}`);
      if (got) refunded += 1;
    }
    assert.equal(refunded, 3, "돌려주는 칸은 failed × 끊지 않음 × 보인 것 3 = 3 칸");
  });

  await rule("2) 첫 글자 전에 손님이 끊은 차례(예전 우회 길)는 센다", () => {
    assert.equal(turnWasCut({ reason: "failed" }, { aborted: true }), false);
  });

  await rule("3) 끊었는지 모르는 채로 판정하지 않는다 — 끊음 여부는 꼭 받는다(빠뜨리면 타입 검사가 막는다)", () => {
    const limits = code(read("lib/talk/limits.ts"));
    assert.match(limits, /export function turnWasCut\(result: \{ reason: string \}, how: \{ aborted: boolean \}\)/, "how 는 필수 칸");
    assert.ok(!/shown/.test(limits.slice(limits.indexOf("export function turnWasCut"))), "보인 글 · 카드 수로 판정하지 않는다");
  });

  await rule("4) /api/talk — 두 판정 모두 끊음 여부를 넘기고, 돌려주기는 판정을 지난 곳에서만", () => {
    const route = code(read("app/api/talk/route.ts"));
    const calls = [...route.matchAll(/turnWasCut\([^)]*\)/g)].map(match => match[0]);
    assert.equal(calls.length, 2, `판정 두 곳(정상 끝 · 예외) — ${calls.length}`);
    for (const call of calls) assert.match(call, /\{ aborted: abort\.signal\.aborted \}/, call);
    const refunds = [...route.matchAll(/refundTalkTurn\(/g)].length;
    const guarded = [...route.matchAll(/if \(turnWasCut\([^\n]*\)\) await refundTalkTurn\(/g)].length;
    assert.equal(refunds, guarded, "판정 없이 돌려주는 곳이 없다");
    assert.match(route, /request\.signal\.addEventListener\("abort", \(\) => \{ if \(!finishOnServer\) abort\.abort\(\); \}/, "손님 연결이 끊기면 끊음이 켜진다");
    assert.match(route, /cancel\(\) \{ if \(!finishOnServer\) abort\.abort\(\); \}/, "흐름을 손님이 닫아도 끊음이 켜진다");
  });

  await rule("5) 하루 횟수를 돌려주는 곳은 /api/talk 한 곳뿐", () => {
    const callers = [...walk("app"), ...walk("lib")].filter(path => /refundTalkTurn\(/.test(code(read(path))));
    assert.deepEqual(callers, ["app/api/talk/route.ts"], callers.join(", "));
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n손님이 끊은 차례는 센다 규칙 통과");
});
