import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 시험 — 기다림 문(TALK_WAIT_ENABLED)이 꺼져 있으면 지금 동작과 한 글자도 다르지 않다. 켜면 로그인한 모든 계정에 열린다(운영자 전용 문이 아니다).
 *   ① 5분 실행: 꺼져 있으면 { off: true } 하나 — 저장소 · 화면 읽기 · 계정 · 맡긴 일 · 대화 기록을 하나도 부르지 않는다. 예약 실행 결과 줄(result)에 칸이 늘지 않는다
 *   ② 대화: 꺼져 있으면 AI 에게 가는 도구 목록 · 지침 · 상태 덩어리가 그대로(같은 배열 · 같은 글). 기본 도구 표(TALK_TOOLS)에는 기다림 도구가 없다
 *   ③ 운영 연결이 위 두 함수를 거친다(원본 읽기) · 운영 설정에 문이 켜져 있지 않다 · 예약 실행 주기 그대로
 *   ④ 문 이름에 운영자 판별이 없다 · 새 DB 표는 새 표만(다른 표를 바꾸지 않는다) · DB 준비 점검은 문을 켰을 때만
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
// 주석 지우기 — 한 번에 왼쪽부터(줄 주석 안의 "/*" · 블록 주석 안의 "//" 가 서로를 먹지 않게)
const strip = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

(async () => {
  const { sweepWaits } = await import("../lib/wait/sweep");
  const { withWaitTools, withWaitState, withWaitSweep } = await import("../lib/wait/wire");
  const { WAIT_TOOL_NAMES } = await import("../lib/wait/tool");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkSystemPrompt, talkToolBrief } = await import("../lib/talk/prompt");
  const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");

  // ① 5분 실행 — 꺼짐이면 아무것도 건드리지 않는다
  const touched: string[] = [];
  const trap = new Proxy({}, { get: (_target, key) => { touched.push(String(key)); throw new Error(`touched ${String(key)}`); } });
  for (const env of [{}, { TALK_WAIT_ENABLED: "" }, { TALK_WAIT_ENABLED: "0" }, { TALK_WAIT_ENABLED: "true" }]) {
    const result = await sweepWaits({
      env, now: () => { touched.push("now"); return new Date(); }, store: trap as never, limits: trap as never,
      probes: { page: async () => { touched.push("page"); return { state: "met" as const }; }, session: async () => { touched.push("session"); return { state: "met" as const }; }, mail: async () => { touched.push("mail"); return { state: "met" as const }; } },
      identityFor: async () => { touched.push("identity"); return null; },
      startWork: async () => { touched.push("start"); return { ok: false as const, why: "x" }; },
      record: async () => { touched.push("record"); return false; },
      push: async () => { touched.push("push"); },
    });
    assert.deepEqual(result, { off: true }, `${JSON.stringify(env)} 는 꺼짐`);
  }
  assert.deepEqual(touched, [], "꺼져 있으면 저장소 · 시계 · 화면 읽기 · 계정 · 시작 · 기록 · 알림을 하나도 부르지 않는다");

  // 예약 실행 결과 줄 — 꺼짐이면 같은 모양(칸이 늘지 않는다). 켜졌거나 실패하면 waits 칸
  const before = { ok: true, retention: { off: true } };
  const off = withWaitSweep(before, { off: true });
  assert.deepEqual(off, before);
  assert.equal(JSON.stringify(off), JSON.stringify(before), "결과 글이 한 글자도 다르지 않다");
  assert.ok(!("waits" in off));
  assert.deepEqual(withWaitSweep(before, { error: "TALK_WAITS_FAILED" }), { ...before, waits: { error: "TALK_WAITS_FAILED" } }, "실패는 보인다");
  assert.ok("waits" in withWaitSweep(before, { off: false, looked: 0 }));

  // ② 대화 — 같은 배열 · 같은 글
  const base = [...TALK_TOOLS];
  assert.equal(withWaitTools(base, null), base, "꺼짐이면 도구 목록은 같은 배열(새로 만들지 않는다 — 지침도 그대로 고른다)");
  const state = "[상태] 한 줄";
  assert.equal(withWaitState(state, null), state, "꺼짐이면 상태 덩어리 그대로");
  for (const name of WAIT_TOOL_NAMES) assert.ok(!TALK_TOOLS.some((tool) => tool.name === name), `기본 도구 표에 ${name} 이 없다`);
  for (const text of [talkSystemPrompt(), talkToolBrief()]) for (const name of WAIT_TOOL_NAMES) assert.ok(!text.includes(name), `기본 지침에 ${name} 이 없다`);
  const on = withWaitTools(base, [{ name: "wait_for" } as never]);
  assert.notEqual(on, base); assert.equal(on.length, base.length + 1, "켜지면 기다림 도구가 덧붙는다");
  assert.equal(withWaitState(state, "[기다리는 일] 없어요"), `${state}\n[기다리는 일] 없어요`);

  // ③ 운영 연결
  const route = strip(read("app/api/talk/route.ts"));
  assert.match(route, /const waits = talkWaitWiring\(identity, \{/, "대화 API 는 문을 지난 준비물만 받는다");
  assert.match(route, /\.\.\.\(waits \? \{ wait: waits\.deps \} : \{\}\)/, "꺼짐이면 context 에 wait 칸이 없다");
  assert.match(route, /const base = withWaitTools\(planTools, waits\?\.tools \?\? null\);/, "도구 목록은 withWaitTools 를 거친다(그 뒤 기억 도구 · 지침은 예전 그대로 base 를 읽는다)");
  assert.match(route, /withWaitState\(/, "상태 덩어리는 withWaitState 를 거친다");
  const service = strip(read("lib/plan-builder/section-service.ts"));
  assert.match(service, /const waits = await step\("talk_waits", \(\) => sweepTalkWaits\(\)\);/);
  assert.match(service, /const result = withWaitSweep\(\{ ok: true,[^}]*retention \}, waits\);/, "예약 실행 결과 줄은 withWaitSweep 을 거친다");
  const server = strip(read("lib/wait/server.ts"));
  assert.match(server, /export function talkWaitWiring\([^)]*\)[^{]*\{\s*if \(!waitEnabled\(\)\) return null;/, "준비물: 꺼짐이면 맨 먼저 null");
  assert.match(server, /export async function sweepTalkWaits\([^)]*\)[^{]*\{\s*if \(!waitEnabled\(\)\) return \{ off: true as const \};/, "5분 실행: 꺼짐이면 맨 먼저 돌아온다(저장소를 만들지도 않는다)");
  const wrangler = read("wrangler.jsonc");
  // 2026-12-08 사장님 "막고있던 모든기능을 다 열어" — 운영에서 켠다(표 talk_waits 운영 적용 확인 · 스위치 한 표 ops/feature-switches.ts). 꺼짐 동작은 위 그대로 본다
  assert.match(wrangler, /"TALK_WAIT_ENABLED": "1"/, "운영 설정에서 문을 켠다(로그인한 모든 계정)");
  assert.match(wrangler, /"crons": \["\*\/5 \* \* \* \*"\]/, "예약 실행 주기는 그대로(새 실행 주기를 더하지 않는다)");

  // ④ 문 이름 · 새 표만 · DB 준비 점검
  // 금고 · 메일 연결의 문은 기존 규칙을 빌려 쓰는 한 파일(lib/wait/borrowed-gates.ts — scripts/wait-wake-session.test.ts · wait-wake-mail.test.ts 가 본다)에만
  for (const file of ["server.ts", "config.ts", "wire.ts", "tool.ts", "service.ts", "sweep.ts", "screen.ts", "session-probe.ts", "mail-probe.ts"]) {
    const source = strip(read(`lib/wait/${file}`));
    assert.ok(!/isOperator|operator\b|agentAccess\([^)]*"operator"\)/.test(source), `lib/wait/${file}: 기다림 문은 운영자를 가르지 않는다(로그인한 모든 계정)`);
  }
  const migration = MIGRATION_CHECKS.find((check) => /_talk_waits\.sql$/.test(check.file));
  assert.ok(migration, "새 마이그레이션이 DB 준비 점검 목록에 있다");
  assert.deepEqual(migration!.tables, ["talk_waits", "talk_wait_notices"]);
  assert.deepEqual(migration!.onlyWhen?.env, "TALK_WAIT_ENABLED", "문을 켰을 때만 준비가 필요하다(꺼짐이면 운영 상태 그대로)");
  const sql = strip(read(`supabase/migrations/${migration!.file}`).replace(/--[^\n]*/g, ""));
  const touchedTables = [...sql.matchAll(/\b(?:create table(?: if not exists)?|alter table|create (?:unique )?index if not exists \w+ on|revoke all on|grant [a-z, ]+ on|drop table|truncate)\s+(?:public\.)?(\w+)/gi)].map((match) => match[1]);
  assert.ok(touchedTables.length >= 4);
  for (const table of touchedTables) assert.ok(["talk_waits", "talk_wait_notices"].includes(table), `마이그레이션은 새 표만 만진다 — ${table}`);
  assert.ok(!/\bdrop\b|\btruncate\b|\bdelete\s+from\b/i.test(sql), "지우는 문장 없음");

  console.log("wait-wake-off: 꺼짐 = 5분 실행 · 대화 도구 · 지침 · 상태 · 결과 줄 그대로, 문은 운영자를 가르지 않음, 새 표만");
})().catch((error) => { console.error(error); process.exit(1); });
