import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 대화 실패 표 — 모든 실패는 한 곳의 표(lib/talk/fail-table.ts)를 지나 '손님에게 보이는 한 줄 + 다음 행동'이 된다(뼈대 3번 결과와 실패, 2026-12-06).
 * 참고 앱(앱 코드 사실 — 저장소 밖 지식 폴더 04 ①②⑧): 보내기 실패 코드마다 한 줄, 표에 없는 코드는 기본 한 줄, 다시 하면 되는 실패(5xx · 통신)는 저절로 다시,
 * AI 회사 거절은 '다른 요청을' 으로 따로. 이 시험은 사례가 아니라 일반 규칙을 본다(실제 AI 0):
 *   1) 대화 길(서버)이 내는 오류 코드는 빠짐없이 표에 있다 — 소스에서 코드를 긁어 본다(새 코드가 생기면 표에 넣어야 초록)
 *   2) AI 호출 실패 이름(LLMFailure 의 모든 이름)도 빠짐없이 표에 있다
 *   3) 표에 없는 코드 · 코드 없는 실패는 기본 줄로 — 상태 번호로 가른다(응답 없음 · 코드 없는 5xx = 저절로 다시, 429 = 붐빔, 그 밖 = 기본 줄 — 모르는 코드를 단 5xx 는 저절로 다시 보내지 않는다: 같은 실패를 5초마다 되풀이하지 않게). 서버 글은 그대로 보이지 않는다
 *   4) 서버 문장은 허락된 줄에서만, 손님 말 검사를 지날 때만(오류 코드 · 영어 오류 글은 버림)
 *   5) 모든 줄 = 손님 말 꼴(해요체 · 기술 낱말 없음) · 종류마다 다른 문장(같은 문장이면 다음 행동도 같다)
 *   6) 다음 행동 — continue 만 [이어서 해 줘] 칩, 거절(other)은 칩 없음, 끊긴 답도 같은 규칙
 *   7) 화면 · 엔진 · 대화 길이 표를 거친다(서버 글을 그대로 띠에 올리지 않는다)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { TALK_FAIL_TABLE, TALK_FAIL_KINDS, talkFailure, talkFailLine, talkFailChips, talkFailOfText, customerLine } = await import("../lib/talk/fail-table");
  const { ATTACH_REFUSED } = await import("../lib/talk/attach");
  const { dailyLimitLine } = await import("../lib/talk/limits");
  const known = new Set(TALK_FAIL_KINDS.flatMap((kind) => TALK_FAIL_TABLE[kind].codes));

  await rule("1) 대화 길이 내는 오류 코드는 빠짐없이 표에 있다(소스에서 긁어 봄)", () => {
    // 대화 한 차례(POST /api/talk)가 지나는 문 · 상한 · 기록 · 흐름 — 손님 말이 실패로 돌아올 수 있는 곳 전부
    // (옛 화면의 쓰기 거절 lib/talk/owner-refusal.ts 도 이 길에 있다 — 그 코드는 lib/talk/device-owner.ts 의 상수 하나)
    const sources = ["app/api/talk/route.ts", "lib/talk/service.ts", "lib/talk/gate.ts", "lib/talk/seq.ts", "lib/entry/gate.ts", "lib/agent/remote/server.ts", "lib/rate-limit.ts", "lib/consent/ai-routes.ts", "lib/talk/owner-refusal.ts", "lib/talk/device-owner.ts"];
    const found = new Set<string>();
    for (const path of sources) {
      const text = read(path);
      for (const match of text.matchAll(/code: "([A-Z][A-Z_]+)"/g)) found.add(match[1]);
      for (const match of text.matchAll(/refuse\(\d+, "([A-Z][A-Z_]+)"/g)) found.add(match[1]);
      for (const match of text.matchAll(/_CODE = "([A-Z][A-Z_]+)"/g)) found.add(match[1]);
      for (const match of text.matchAll(/code: "([A-Z][A-Z_]+)" \| "([A-Z][A-Z_]+)"/g)) { found.add(match[1]); found.add(match[2]); }
    }
    // 대화 길이 아닌 코드(같은 파일의 다른 길) — 까닭과 함께 이름으로만 뺀다
    const elsewhere = new Map<string, string>([]);
    assert.ok(found.size >= 12, `긁은 코드가 너무 적어요(${found.size}) — 긁는 규칙이 깨졌어요`);
    const missing = [...found].filter((code) => !known.has(code) && !elsewhere.has(code));
    assert.deepEqual(missing, [], `표에 없는 코드: ${missing.join(", ")}`);
  });

  await rule("2) AI 호출 실패 이름(LLMFailure)은 빠짐없이 표에 있다 · 흐름 속 'failed' 도", () => {
    const union = read("lib/llm/complete.ts").match(/export type LLMFailure = \{[^}]*code: ([^;}]+)/)?.[1] ?? "";
    const names = [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
    assert.ok(names.length >= 8, "LLMFailure 이름을 읽는다");
    for (const name of [...names, "failed"]) assert.ok(known.has(name), `${name}: 표에 없어요`);
    assert.equal(talkFailure({ code: "refusal" }).kind, "ai_refused", "거절은 따로(참고 앱: AI 회사 거절 ≠ 그냥 끊김)");
    assert.notEqual(talkFailLine("refusal"), talkFailLine("failed"));
  });

  await rule("3) 표에 없는 코드 · 코드 없는 실패는 기본 줄 — 상태 번호로 가르고, 서버 글은 그대로 보이지 않는다", () => {
    const leak = "TypeError: fetch failed at runner.ts:12 (ECONNRESET)";
    const cases: Array<[Parameters<typeof talkFailure>[0], string, string]> = [
      [{ status: 0 }, "server_down", "auto"],
      [{ status: 502, message: "<html>Bad gateway</html>" }, "server_down", "auto"],
      [{ status: 503, code: "SOMETHING_NEW", message: leak }, "unknown", "resend"],
      [{ status: 429 }, "busy", "resend"],
      [{ status: 408 }, "server_down", "auto"],
      [{ status: 400, message: leak }, "unknown", "resend"],
      [{ status: 418, code: 42, message: "이상한 일" }, "unknown", "resend"],
      [{ code: "brand_new_failure", message: leak }, "unknown", "resend"],
      [{}, "ai_failed", "continue"],
    ];
    for (const [input, kind, next] of cases) {
      const got = talkFailure(input);
      assert.equal(got.kind, kind, `${JSON.stringify(input)} → ${kind}`);
      assert.equal(got.next, next, `${JSON.stringify(input)} → ${next}`);
      assert.equal(got.line, TALK_FAIL_TABLE[kind as keyof typeof TALK_FAIL_TABLE].line, "표의 줄 그대로(서버 글이 아니다)");
      assert.ok(!got.line.includes("Error") && !got.line.includes("<"), "오류 글이 새지 않는다");
    }
  });

  await rule("4) 서버 문장은 허락된 줄(때 · 크기가 들어간 문장)에서만, 손님 말 검사를 지날 때만", () => {
    const limit = dailyLimitLine(3600, Date.parse("2026-12-05T03:00:00Z"));
    assert.equal(talkFailure({ status: 429, code: "TALK_DAILY_LIMIT", message: limit }).line, limit, "하루 한도는 '○시에 다시' 문장을 쓴다");
    assert.equal(talkFailure({ status: 429, code: "TALK_DAILY_LIMIT", message: "DAILY_LIMIT_EXCEEDED: quota" }).line, TALK_FAIL_TABLE.daily_limit.line, "오류 글이면 표의 줄");
    for (const text of Object.values(ATTACH_REFUSED)) assert.equal(talkFailure({ status: 400, code: "TALK_BAD_ATTACHMENT", message: text }).line, text, `첨부 문장 그대로: ${text}`);
    assert.equal(talkFailure({ status: 403, code: "TALK_NOT_OPEN", message: "운영자만 볼 수 있어요." }).line, TALK_FAIL_TABLE.closed.line, "허락 안 된 줄은 서버 글을 쓰지 않는다");
    for (const bad of ["Request failed with status 500", "TALK_DAILY_LIMIT", "{subject} 가 막았어요.", "undefined 오류가 났어요.", "", "   ", "오류 http 500 이에요."]) assert.equal(customerLine(bad), false, `손님 말이 아니다: ${bad}`);
    for (const good of [limit, ...Object.values(ATTACH_REFUSED)]) assert.equal(customerLine(good), true, `손님 말: ${good}`);
  });

  await rule("5) 모든 줄 = 손님 말 꼴 · 종류마다 다른 문장(같으면 다음 행동도 같다)", () => {
    const allowed = /\b(?:AI|jpg|png|webp|gif|pdf|txt|md|csv|docx|MB)\b/g;
    const byLine = new Map<string, string[]>();
    for (const kind of TALK_FAIL_KINDS) {
      const { line, next, codes } = TALK_FAIL_TABLE[kind];
      // 코드로 부르면 그 줄 · 그 다음 행동이 나온다(서버 글이 엉터리여도)
      for (const code of codes) assert.deepEqual(talkFailure({ code, message: "Internal Server Error" }), { kind, line, next }, `${code} → ${kind}`);
      assert.ok(customerLine(line), `${kind}: 손님 말 꼴이 아니에요 — ${line}`);
      assert.ok(!/[A-Za-z]/.test(line.replace(allowed, "")), `${kind}: 기술 낱말 · 영어 — ${line}`);
      assert.ok(line.split(/(?<=[.?!])\s+/).length <= 3, `${kind}: 세 문장까지 — ${line}`);
      assert.ok(line.split(/(?<=[.?!])\s+/).every((sentence) => /요[.?!]$/.test(sentence)), `${kind}: 문장마다 해요체 — ${line}`);
      // 무엇이 안 됐나 + 할 일 — 다음 행동이 손님 몫이면 할 일(~주세요 · ~요?)이 있다(동의 줄은 동의가 할 일)
      if (!["auto", "consent"].includes(next)) assert.match(line, /주세요\.$|[가-힣]요\?$/, `${kind}: 손님이 할 일로 끝나요 — ${line}`);
      byLine.set(line, [...(byLine.get(line) ?? []), kind]);
    }
    for (const [line, kinds] of byLine) {
      if (kinds.length < 2) continue;
      const nexts = new Set(kinds.map((kind) => TALK_FAIL_TABLE[kind as keyof typeof TALK_FAIL_TABLE].next));
      assert.equal(nexts.size, 1, `같은 문장 '${line}' 의 다음 행동이 달라요(${kinds.join(", ")})`);
    }
    assert.ok(byLine.size >= TALK_FAIL_KINDS.length - 1, "같은 문장을 쓰는 것은 연결 실패 둘뿐");
  });

  await rule("6) 다음 행동 — continue 만 [이어서 해 줘], 거절은 칩 없음, 끊긴 답 · 표에 없는 실패 글도 같은 규칙", () => {
    const again = "이어서 해 줘";
    for (const kind of TALK_FAIL_KINDS) {
      const { line, next } = TALK_FAIL_TABLE[kind];
      const chips = talkFailChips({ text: line, failed: true }, again);
      assert.deepEqual(chips, next === "continue" || talkFailOfText(line) === null ? [again] : TALK_FAIL_TABLE[talkFailOfText(line)!].next === "continue" ? [again] : null, `${kind}: 칩`);
    }
    assert.equal(talkFailChips({ text: `조금 쓰다가\n\n${talkFailLine("refusal")}`, cut: true }, again), null, "글이 나오다 거절로 끊겨도 칩 없음");
    assert.deepEqual(talkFailChips({ text: `조금 쓰다가\n\n${talkFailLine("timeout")}`, cut: true }, again), [again], "시간 초과로 끊기면 이어서");
    assert.deepEqual(talkFailChips({ text: "작업 서버가 준 결과 한 줄이에요.", failed: true }, again), [again], "표에 없는 실패 글은 예전처럼 이어서");
    assert.deepEqual(talkFailChips({ text: "좋아요", choices: ["가", "나"] }, again), ["가", "나"], "실패가 아니면 보기 칩");
    assert.equal(talkFailChips({ text: "좋아요" }, again), null);
  });

  await rule("7) 화면 · 엔진 · 대화 길이 표를 거친다(서버 글을 그대로 띠에 올리지 않는다)", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    const branch = talk.slice(talk.indexOf("if (!res.ok || !res.body) {"), talk.indexOf("} else {", talk.indexOf("if (!res.ok || !res.body) {")));
    assert.match(branch, /talkFailure\(\{ status: res\.status, code: body\?\.error\?\.code, message: body\?\.error\?\.message \}\)/, "거절 답은 표로 읽는다");
    assert.doesNotMatch(branch, /const why = body\?\.error\?\.message/, "서버 글을 그대로 쓰지 않는다");
    assert.match(branch, /else if \(failure\.next === "auto"\) offline\(failure\.kind\); else refused\(why, failure\.kind\);/, "다시 하면 되는 실패는 저절로 다시(말풍선 '전송 안 됨'), 그 밖은 표의 줄을 띠에");
    assert.match(branch, /if \(said\.report\) fail\(failure\.next === "auto" \? talkFailLine\("failed"\) : why\)/, "결과 차례(숨은 차례)는 답 말풍선에 '연결되면 보낼게요' 문장을 쓰지 않는다");
    assert.match(talk, /else if \(event\.type === "error"\) fail\(talkFailure\(\{ code: event\.code, message: event\.message \}\)\.line\)/, "흐름 속 오류도 표로");
    assert.match(talk, /talkFailChips\(last, CONTINUE\)/, "답 아래 칩은 표의 다음 행동으로");
    const engine = read("lib/talk/engine.ts");
    assert.match(engine, /emit\(\{ type: "error", code: answer\.failure \?\? "failed", message: talkFailLine\(answer\.failure \?\? "failed"\) \}\)/, "엔진은 실패 이름으로 표의 줄을 낸다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /emit\(\{ type: "error", code: "failed", message: talkFailLine\("failed"\) \}\)/, "대화 길의 남은 오류도 표의 줄");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패 표 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("talk-fail-table: 모든 코드 · AI 실패 이름이 표에 · 표에 없는 것은 기본 줄 · 서버 글은 검사 뒤에만 · 줄 꼴 · 다음 행동 · 화면 · 엔진이 표를 거친다 통과");
}
void main();
