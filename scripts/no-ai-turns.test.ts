import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 — AI 를 부르지 않고 끝나는 차례는 한 표(lib/talk/no-ai-turns.ts NO_AI_TURNS)에 있다(2026-12-06 운영 실제 AI 3건 시험 B:
 *   첫 대화 '어디까지 알아서 할까요'에서 [되돌리기 어려운 것만 묻기]를 누르자 그 이름이 손님 말로 AI 에게 가서 AI 를 한 번 부르고, AI 가 인사를 또 했다).
 *   설정 고르기는 서버가 저장만 하고 정해진 한 줄로 답한다 — AI 0번 · 하루 말 수 0.
 *   1) 표 모양 — 종류는 하나씩, 판단 함수가 그 자리(파일)에 있다. 대화 API 자리의 판단은 모두 AI(모델 · 엔진)를 부르기 전에 온다(#709 의 '먼저 판단'을 표의 모든 줄로)
 *   2) 설정 고르기의 한 줄 — 고른 단계의 설명(내 설정과 같은 표 lib/prefs/autonomy.ts)에서 만든다 · 물음 없음 · 모르는 값이면 없음
 *   3) 저장하는 서버(PUT /api/prefs/autonomy)가 그 한 줄을 돌려준다
 *   4) 대화 화면 — 고르면 손님 말풍선 + 서버의 한 줄을 그 답으로 남기고 끝(줄 세우기 · 보내기 · AI 차례 없음), 기록은 서버 기록으로 올린다
 *   5) 대화 화면에서 설정을 저장하는 단추(PUT /api/prefs/*)는 모두 표의 '설정' 줄에 있다 — 새 설정 단추를 더하면 표에 없을 때 떨어진다
 * 실제 AI 0 · 운영 DB 0.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const exists = (path: string) => existsSync(new URL(`../${path}`, import.meta.url));
/** 함수 몸통 — 이름 뒤 첫 '{' 부터 짝이 맞는 '}' 까지 */
function body(source: string, start: string): string {
  const at = source.indexOf(start);
  if (at < 0) return "";
  const open = source.indexOf("{", at + start.length);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  return "";
}

type Row = { kind: string; what: string; decide: string; where: string; reply: "line" | "none"; client?: string };

async function main() {
  const mod = await import("../lib/talk/no-ai-turns").catch(() => null) as null | { NO_AI_TURNS?: ReadonlyArray<Row>; settingReply?: (level: unknown) => string | null };
  const table = mod?.NO_AI_TURNS ?? [];
  const { AUTONOMY_LEVELS } = await import("../lib/prefs/autonomy");

  await rule("1) 표 모양 — 종류 하나씩 · 판단 함수가 그 자리에 · 대화 API 의 판단은 모두 AI 를 부르기 전", () => {
    assert.ok(table.length >= 4, "설정 고르기 · 도는 일 같은 말 · 연결 '나중에' · 거둔 일의 결과 — 네 줄 이상");
    assert.equal(new Set(table.map((row) => row.kind)).size, table.length, "종류는 하나씩");
    for (const kind of ["setting", "repeat-running", "connect-later", "superseded-report"]) assert.ok(table.some((row) => row.kind === kind), `${kind} 줄`);
    for (const row of table) {
      assert.ok(row.what.trim() && /^[a-zA-Z]+$/.test(row.decide), `${row.kind}: 무엇 · 판단 함수 이름`);
      assert.ok(exists(row.where), `${row.kind}: 자리 ${row.where}`);
      const where = read(row.where);
      assert.ok(where.includes(`${row.decide}(`), `${row.kind}: ${row.where} 가 ${row.decide} 를 부른다`);
      if (row.where !== "app/api/talk/route.ts") continue;
      const post = where.slice(where.indexOf("export async function POST"), where.indexOf("export async function GET"));
      const decided = post.indexOf(`${row.decide}(`), model = post.indexOf("talkModelCall("), engine = post.indexOf("await runTalkTurn(");
      assert.ok(decided > 0 && decided < model && decided < engine, `${row.kind}: AI 를 부르기 전에 판단한다`);
    }
  });

  await rule("2) 설정 고르기의 한 줄 — 고른 단계의 설명에서 · 물음 없음 · 모르는 값이면 없음", () => {
    assert.equal(typeof mod?.settingReply, "function", "settingReply");
    for (const level of AUTONOMY_LEVELS) {
      const line = mod!.settingReply!(level.id);
      assert.ok(line && line.includes(level.line), `${level.id}: 설명이 든 한 줄 (${line})`);
      assert.ok(!line!.includes("\n") && !/[?？]/.test(line!), `${level.id}: 한 줄 · 물음 없음`);
    }
    for (const bad of [null, undefined, "", "max", 3, {}]) assert.equal(mod!.settingReply!(bad), null, `모르는 값 ${String(bad)}`);
    const row = table.find((item) => item.kind === "setting");
    assert.ok(row && row.reply === "line" && row.decide === "settingReply" && row.where === "app/api/prefs/autonomy/route.ts", "설정 줄 — 저장하는 서버가 한 줄로");
  });

  await rule("3) 저장하는 서버가 그 한 줄을 돌려준다", () => {
    const route = read("app/api/prefs/autonomy/route.ts");
    const put = body(route, "export async function PUT");
    assert.match(put, /saveAutonomy\(/, "저장은 기존 함수 그대로");
    assert.match(put, /settingReply\(/, "저장했으면 한 줄을 싣는다");
    assert.ok(!/talkModelCall|runTalkTurn|anthropic|\/api\/talk/.test(route), "AI 를 부르지 않는다");
  });

  await rule("4) 대화 화면 — 고르면 손님 말풍선 + 서버의 한 줄로 끝 · 줄 세우기 · 보내기 · AI 차례 없음", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    const picked = body(talk, "const picked = useCallback(");
    assert.ok(picked, "picked");
    assert.ok(!/queue\.current|pump\(|send\(|setWaiting/.test(picked), "고른 단계는 AI 에게 보내는 줄에 넣지 않는다");
    assert.match(picked, /id: INTRO_PICK_ID, role: "user"/, "고른 이름은 손님 말풍선으로");
    assert.match(picked, /id: talkAnswerId\(INTRO_PICK_ID\), role: "assistant"/, "서버의 한 줄이 그 답(답 번호)");
    assert.match(picked, /pushServerTalk\(/, "서버 기록으로 올린다(다른 기기에서도 고른 것으로)");
    const first = read("app/plan/talk/TalkFirst.tsx");
    assert.match(first, /\.line\b/, "저장 답의 한 줄을 읽는다");
    assert.match(first, /onPicked\(/, "고른 이름과 한 줄을 대화 화면에 넘긴다");
  });

  await rule("5) 대화 화면의 설정 저장 단추는 모두 표의 '설정' 줄에", () => {
    const dir = "app/plan/talk";
    const saving = readdirSync(new URL(`../${dir}`, import.meta.url)).filter((name) => /\.tsx?$/.test(name))
      .filter((name) => /fetch\(\s*["'`]\/api\/prefs\/[^"'`]*["'`]\s*,\s*\{\s*method:\s*"(PUT|POST)"/.test(read(`${dir}/${name}`)))
      .map((name) => `${dir}/${name}`);
    assert.ok(saving.length >= 1, "첫 대화 선택지가 설정을 저장한다");
    const listed = new Set(table.filter((row) => row.kind === "setting" || row.client).map((row) => row.client).filter(Boolean));
    for (const file of saving) assert.ok(listed.has(file), `${file}: 설정을 저장하는 단추는 표에(AI 없이 끝나는 줄)`);
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\nno-ai-turns: 설정 고르기 · 도는 일 같은 말 · 연결 '나중에' · 거둔 일의 결과는 AI 없이 끝난다(한 표)");
}
void main();
