import assert from "node:assert/strict";
import { NOTICE_TABLE, runStatusRow, type NoticeRow } from "../lib/notice/table";
import { readFileSync } from "node:fs";
import { TALK_MESSAGES } from "../lib/talk/protocol";
import { dailyLimitLine } from "../lib/talk/limits";
import { buildWorkNotice, fromRunState, NOTICE_KEYS, NOTICE_TONE } from "../lib/notify-work/content";
import { cleanEventRun } from "../lib/agent/remote/events";

/*
 * 오류 답 모양 · 못 보낸 말 지키기 · 실패 알림 본문 — 명세 01 ② E-30 · 31 · 32, 02 §2-2 `B/b12.java:456,492-493` · `B/ou6.java:64,66`, 04 ② 실패는 손님 말로 · 상태 4가지 색.
 *   문구    모든 오류 문구 = "무엇을 못 했나(~지 못했어요 · ~어요)" + "손님이 할 일(~해 주세요)" — 기술 낱말 · 오류 번호 · 영어 없음, 코드마다 다른 문장
 *   못 보냄 서버가 거절해도 보낸 말은 지우지 않는다 — 말풍선을 실패로 남기고(sendError) 까닭은 띠, 입력창 글은 그대로
 *   알림    실패 알림 세부 = 작업이 남긴 쉬운 말(RunState.ended — 기술 글이면 버림). 상태 4가지 색: needs_human 눈에 띄게 + [확인하기] · failed 경고 · done · running 기본
 */
const ERRORS = ["closed", "login", "dailyLimit", "planCap", "busy", "failed", "unsent"] as const;
const SHAPE = /^[^.]*(?:지 못했어요|[가-힣]어요|[가-힣]아요|[가-힣]여요)\.\s.*주세요\.$/;
const TECH = /[A-Za-z]|오류\s*\d|에러|코드\s*\d/;

const lines: Array<[string, string]> = [...ERRORS.map((key) => [key, TALK_MESSAGES[key]] as [string, string]), ["dailyLimitLine", dailyLimitLine(3600, Date.parse("2026-12-05T03:00:00Z"))]];
for (const [key, text] of lines) {
  assert.match(text, SHAPE, `${key}: 못 한 것 + 할 일(~해 주세요) 두 부분 — "${text}"`);
  assert.ok(!TECH.test(text), `${key}: 기술 낱말 · 영어 없음`);
}
assert.equal(new Set(ERRORS.map((key) => TALK_MESSAGES[key])).size, ERRORS.length, "코드마다 다른 문장(E-32)");
assert.match(TALK_MESSAGES.unsent, /보낸 말은 그대로 있어요/, "못 보낸 말이 남아 있다고 밝힌다(E-31 · ou6:64 '메시지는 … 그대로 있어요')");

// ── 거절돼도 보낸 말을 지우지 않는다 ──
const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
const refused = talk.match(/const refused = \(why: string, kind: TalkFailKind\) => \{[\s\S]*?\n {4}\};/)?.[0] ?? "";
assert.ok(refused, "거절 처리가 있다");
assert.ok(!/message\.id !== said\.id/.test(refused), "손님 말풍선을 거두지 않는다");
assert.ok(/sendMark\(why, kind\)/.test(refused), "말풍선을 실패(sendError = 까닭 → '전송 안 됨' · sendFail = 그 종류 — lib/talk/send-fail.ts)로 남긴다");
assert.ok(/setDraft\(\(current\) => \(current\.trim\(\) \? current : said\.text\)\)/.test(refused), "입력창이 비었을 때만 글을 돌려준다(쓰던 글을 덮지 않는다)");
assert.ok(/setBand\(why\)/.test(refused), "까닭은 띠에");

// ── 실패 알림 세부 = 쉬운 말 ──
const base = { id: "r1", steps: [], handoff: null, startedAt: 1, endedAt: 2 };
const failed = cleanEventRun({ ...base, status: "failed", ended: "홈택스가 점검 중이라 신고서를 열지 못했어요." }, "r1");
assert.equal(failed?.ended, "홈택스가 점검 중이라 신고서를 열지 못했어요.", "실패 · 멈춤의 끝 문장은 사건 길에서 지우지 않는다");
assert.equal(cleanEventRun({ ...base, status: "running", ended: "x" }, "r1")?.ended, null, "진행 중에는 싣지 않는다");
const notice = buildWorkNotice(fromRunState(failed!, "o"));
assert.equal(notice.detail, "홈택스가 점검 중이라 신고서를 열지 못했어요.", "실패 알림 세부 = 작업이 남긴 쉬운 말");
const tech = cleanEventRun({ ...base, status: "failed", ended: "TimeoutError: page.goto 30000ms" }, "r1");
assert.equal(buildWorkNotice(fromRunState(tech!, "o")).detail, null, "기술 글이면 버린다(표의 문구만)");
assert.equal(buildWorkNotice(fromRunState(failed!, "o"), { hidden: true }).detail, null, "내용 숨김이면 싣지 않는다");

// ── 상태 4가지 색 · 화면 카드 이름표와 한 벌 ──
for (const key of NOTICE_KEYS) assert.ok(NOTICE_TONE[key], `${key}: 색이 정해져 있다`);
assert.ok(NOTICE_KEYS.filter((key) => key.startsWith("need_")).every((key) => NOTICE_TONE[key].tone === "attention" && NOTICE_TONE[key].action === "확인하기"), "사람 차례 = 눈에 띄는 색 + [확인하기]");
assert.equal(NOTICE_TONE.failed.tone, "warning"); assert.equal(NOTICE_TONE.done.tone, "plain"); assert.equal(NOTICE_TONE.running.tone, "plain");
const card = readFileSync(new URL("../components/agent-run-card.tsx", import.meta.url), "utf8");
// 화면 카드 이름표 = 알림 자료 표(lib/notice/table.ts)의 같은 줄 badge — 카드는 runStatusBadge 로만 읽는다
assert.match(card, /runStatusBadge\(status\)/, "화면 카드 이름표는 알림 자료 표에서");
for (const status of ["running", "needs_human", "done", "failed", "stopped"]) {
  const row: NoticeRow = NOTICE_TABLE[runStatusRow(status)];
  assert.ok(row.badge && runStatusRow(status) === (status === "needs_human" ? "need_takeover" : status), `화면 카드 이름표에 ${status}`);
  assert.ok(NOTICE_KEYS.some((key) => key === status || (status === "needs_human" && key.startsWith("need_"))), `알림 key 표에 ${status}`);
}
const core = readFileSync(new URL("../scripts/agent-runner/remote/core.ts", import.meta.url), "utf8");
assert.ok(/ended: state\.status === "failed" \|\| state\.status === "stopped" \? state\.ended : null/.test(core), "작업 서버는 실패 · 멈춤일 때만 끝 문장을 보낸다(작업 서버 배포 필요)");
console.log("talk-error-shape: ok");
