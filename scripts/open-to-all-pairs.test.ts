import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: '모두에게 열기' 값(…_OPEN_TO_ALL)이 켜진 기능은 기능을 켜는 주 값(…_ENABLED)도 켜져 있어야 한다.
 * 2026-12-06: 운영 설정에 TALK_WEB_SEARCH_OPEN_TO_ALL · AGENT_SCHEDULE_OPEN_TO_ALL 은 "1" 인데 주 값(TALK_WEB_SEARCH_ENABLED · TALK_SCHEDULE_ENABLED)이
 * 어디에도 없어 웹 검색 · 예약이 운영에서 실제로는 꺼져 있었다. 기능 이름을 하나씩 적지 않고 wrangler.jsonc vars 의 *_OPEN_TO_ALL 짝을 찾아 검사한다.
 *
 * 짝 찾기(코드 lib/ · app/ 에 실제로 쓰이는 환경값 이름에서):
 *   1) 같은 머리 — X_OPEN_TO_ALL → X_ENABLED
 *   2) 없으면 머리 첫 마디를 뗀 꼬리로 — AGENT_SCHEDULE_OPEN_TO_ALL → …_SCHEDULE_ENABLED(TALK_SCHEDULE_ENABLED)
 *   코드에 짝이 없으면 주 값이 따로 없는 문(예: 작업 서버 주소 비밀값으로 켜지는 것)이라 검사할 것이 없다 — 그 경우 이름을 찍어 둔다.
 *
 * a) vars 에서 "1" 인 *_OPEN_TO_ALL 은 모두 코드가 읽는 이름이다(아무도 안 읽는 값이 켜져 있다고 믿지 않게)
 * b) 짝인 주 값은 vars 에 "1" 로 있거나, 비밀값으로 켜 둔 것(아래 표 — 이름 하나마다 까닭 한 줄)이다
 * c) 비밀값 표는 정직하다 — 표의 이름은 vars 에 없고(같은 이름이면 배포가 이름 겹침으로 실패) 실제로 어떤 *_OPEN_TO_ALL 의 짝이다
 */

/** 비밀값(wrangler secret)으로 켜 둔 주 값 — CI 는 비밀값을 읽지 못하므로 이름마다 까닭을 적는다 */
const SECRET_HELD: Record<string, string> = {
  TALK_ENABLED: "대화의 주 값 — 처음부터 비밀값으로 켜 둠(wrangler secret list 로 확인 2026-12-06). vars 에 같은 이름을 두면 배포가 실패한다",
};

const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").join("\n     ") : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** wrangler.jsonc vars — 줄 주석만 지우고 읽는다(값 안의 '//' 는 없다) */
const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;

/** lib/ · app/ 코드가 쓰는 환경값 이름(…_ENABLED · …_OPEN_TO_ALL) */
function codeEnvNames(): Set<string> {
  const names = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== "node_modules") walk(path); continue; }
      if (!/\.(ts|tsx|mts|mjs|js)$/.test(entry.name)) continue;
      for (const match of read(path).matchAll(/\b[A-Z][A-Z0-9_]*_(?:ENABLED|OPEN_TO_ALL)\b/g)) names.add(match[0]);
    }
  };
  for (const dir of ["lib", "app"]) walk(dir);
  return names;
}

/** X_OPEN_TO_ALL 의 주 값 후보 — 같은 머리, 없으면 첫 마디를 뗀 꼬리로 끝나는 이름 */
export function mainSwitchFor(open: string, names: ReadonlySet<string>): string[] {
  const head = open.replace(/_OPEN_TO_ALL$/, "");
  if (names.has(`${head}_ENABLED`)) return [`${head}_ENABLED`];
  const tail = head.includes("_") ? head.slice(head.indexOf("_") + 1) : null;
  if (!tail) return [];
  return [...names].filter((name) => name === `${tail}_ENABLED` || name.endsWith(`_${tail}_ENABLED`)).sort();
}

async function main() {
  const names = codeEnvNames();
  const opens = Object.keys(vars).filter((key) => /_OPEN_TO_ALL$/.test(key) && vars[key] === "1").sort();

  await rule("0) 짝 찾기 자체 — 같은 머리 먼저, 없으면 꼬리로", () => {
    const fake = new Set(["A_B_ENABLED", "X_SCHEDULE_ENABLED", "C_ENABLED"]);
    assert.deepEqual(mainSwitchFor("A_B_OPEN_TO_ALL", fake), ["A_B_ENABLED"]);
    assert.deepEqual(mainSwitchFor("Y_SCHEDULE_OPEN_TO_ALL", fake), ["X_SCHEDULE_ENABLED"]);
    assert.deepEqual(mainSwitchFor("C_OPEN_TO_ALL", fake), ["C_ENABLED"]);
    assert.deepEqual(mainSwitchFor("D_OPEN_TO_ALL", fake), [], "한 마디이고 짝이 없으면 빈 목록");
    assert.ok(opens.length > 0, "운영 설정에 켜진 *_OPEN_TO_ALL 이 하나도 없으면 이 검사가 아무것도 보지 않는다 — 읽기가 틀렸다");
  });

  await rule("a) 켜진 *_OPEN_TO_ALL 은 모두 코드가 읽는 이름", () => {
    const unread = opens.filter((key) => !names.has(key));
    assert.deepEqual(unread, [], `코드가 읽지 않는 값: ${unread.join(", ")}`);
  });

  await rule("b) *_OPEN_TO_ALL 이 켜진 기능은 주 값(…_ENABLED)도 켜짐 — vars 의 \"1\" 또는 비밀값 표", () => {
    const broken: string[] = [];
    for (const open of opens) {
      const mains = mainSwitchFor(open, names);
      if (!mains.length) { console.log(`     · ${open}: 코드에 따로 둔 주 값이 없음(검사할 것 없음)`); continue; }
      for (const main of mains) {
        const on = vars[main] === "1" || main in SECRET_HELD;
        if (!on) broken.push(`${open} = "1" 인데 ${main} = ${JSON.stringify(vars[main] ?? null)}`);
        else console.log(`     · ${open} → ${main}: ${main in SECRET_HELD ? "비밀값" : "vars \"1\""}`);
      }
    }
    assert.deepEqual(broken, [], "모두에게 열었지만 기능 자체가 꺼진 짝");
  });

  await rule("c) 비밀값 표는 정직하다 — vars 에 같은 이름이 없고, 실제로 어떤 *_OPEN_TO_ALL 의 짝", () => {
    const pairs = new Set(opens.flatMap((open) => mainSwitchFor(open, names)));
    for (const name of Object.keys(SECRET_HELD)) {
      assert.ok(!(name in vars), `${name}: 비밀값인데 vars 에도 있다(배포 이름 겹침)`);
      assert.ok(pairs.has(name), `${name}: 어떤 *_OPEN_TO_ALL 의 짝도 아니다 — 표에서 뺀다`);
    }
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n모두 통과");
}

void main();
