import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NOTICE_TONE, WORK_NOTICE_TEXT, buildWorkNotice, deviceBody, fromRunState, noticeKey, type WorkStatus } from "../lib/notify-work/content";
import { noticeViolations } from "../lib/notify-work/rules";
import { siteHostOf } from "../lib/agent/run/end-lines";
import { cleanEventRun } from "../lib/agent/remote/events";
import { workPushMessage } from "../lib/push/channel";

/*
 * 알림 남은 규칙(명세 04 — 2-2 tone · detail, 2-3 숨김 제목, 2-5 [확인하기], 규칙 5 · 6 · 17). 작업표 22 의 notice 묶음.
 */
const read = (path: string) => readFileSync(path, "utf8");
async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log(`  ok ${name}`); }

async function main() {

await rule("a) 숨김 제목 — 승인은 '승인이 필요해요', 입력 · 로그인 · 인증 번호는 '입력이 필요해요'(참고 앱 2-3)", () => {
  // 규칙 표: status-notice-hidden-titles
  assert.equal(WORK_NOTICE_TEXT.need_approval.hiddenTitle, "승인이 필요해요");
  for (const key of ["need_input", "need_login", "need_code"] as const) assert.equal(WORK_NOTICE_TEXT[key].hiddenTitle, "입력이 필요해요");
  const hidden = buildWorkNotice({ runId: "r1", owner: "o", stamp: 1, status: { kind: "needs_human", need: "approval", detail: "결제 12,000원" }, siteName: "shop.example.com" }, { hidden: true });
  assert.equal(hidden.title, "승인이 필요해요");
  assert.equal(deviceBody(hidden), WORK_NOTICE_TEXT.need_approval.hiddenLine, "숨김이면 사이트 · 세부 없음");
  assert.deepEqual(noticeViolations(hidden), []);
});

await rule("b) 색조 한 표 — 모든 작업 상태(RunStatus)가 표 안의 줄 · 색조로 간다. 사람 필요 attention + [확인하기] · 실패 warning · 그 밖 기본(main 의 {tone, action} 표)", () => {
  const union = read("lib/agent/run/types.ts").match(/export type RunStatus = ([^;]+);/)?.[1] ?? "";
  const statuses = [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(statuses.length >= 5);
  for (const status of statuses) {
    const run = { id: "r1", status, steps: [], handoff: status === "needs_human" ? { reason: "payment", message: "", since: 1 } : null, result: null, ended: null, startedAt: 1, endedAt: null };
    const key = noticeKey(fromRunState(run, "o").status);
    assert.ok(WORK_NOTICE_TEXT[key] && NOTICE_TONE[key], `${status} → ${key}`);
  }
  for (const [key, row] of Object.entries(NOTICE_TONE)) {
    assert.equal(row.tone, key.startsWith("need_") ? "attention" : key === "failed" ? "warning" : "plain");
    assert.equal(row.action, key.startsWith("need_") ? "확인하기" : undefined);
    assert.equal(buildWorkNotice({ runId: "r1", owner: "o", stamp: 1, status: key === "running" ? { kind: "running" } : key.startsWith("need_") ? { kind: "needs_human", need: key.slice(5) as "login" } : { kind: key as "done" } }).tone, row.tone, `${key}: 꾸러미 색조 = 표`);
  }
  const bad = { ...buildWorkNotice({ runId: "r1", owner: "o", stamp: 1, status: { kind: "done" } }), tone: "attention" as const };
  assert.ok(noticeViolations(bad).includes("tone_outside_table"));
});

await rule("c) [확인하기] 단추는 사람이 필요할 때만 — 꾸러미 attention", () => {
  const need = buildWorkNotice({ runId: "r1", owner: "o", stamp: 1, status: { kind: "needs_human", need: "login" } });
  const done = buildWorkNotice({ runId: "r1", owner: "o", stamp: 2, status: { kind: "done" } });
  assert.equal(workPushMessage(need, "acc", false, true).attention, true);
  assert.equal("attention" in workPushMessage(done, "acc", false, true), false);
});

await rule("d) 끝난 알림 본문 한 줄 — 실패 · 멈춤은 정해진 까닭, 끝은 사이트 이름(실측 5장), 없으면 표의 한 줄", () => {
  const failed = buildWorkNotice(fromRunState({ id: "r1", status: "failed", steps: [], handoff: null, result: null, ended: "시간이 너무 오래 걸려서 멈췄어요", startedAt: 1, endedAt: 2 }, "o"));
  assert.equal(deviceBody(failed), "시간이 너무 오래 걸려서 멈췄어요");
  const done = buildWorkNotice({ runId: "r1", owner: "o", stamp: 3, status: { kind: "done" }, siteName: "httpbin.org" });
  assert.equal(deviceBody(done), "httpbin.org");
  assert.equal(deviceBody(buildWorkNotice({ runId: "r1", owner: "o", stamp: 3, status: { kind: "done" } })), WORK_NOTICE_TEXT.done.line);
  assert.equal(deviceBody(done, true), WORK_NOTICE_TEXT.done.line, "기기가 '내용 숨김'이면 표의 한 줄");
});

await rule("e) 끝 문장은 main 모양 그대로 — 실패 · 멈춤일 때만 싣고(작업 서버 · 이벤트 받기 둘 다) 알림이 plainLine 으로 거른다. 사이트는 호스트만 덧붙인다", () => {
  const core = read("scripts/agent-runner/remote/core.ts");
  assert.match(core, /ended: state\.status === "failed" \|\| state\.status === "stopped" \? state\.ended : null, site: live\.site \?\? null/, "작업 서버: main 의 ended + 호스트만");
  assert.equal(cleanEventRun({ id: "r1", status: "failed", steps: [], ended: "브라우저를 열지 못했어요" }, "r1")?.ended, "브라우저를 열지 못했어요");
  assert.equal(cleanEventRun({ id: "r1", status: "done", steps: [], ended: "브라우저를 열지 못했어요" }, "r1")?.ended, null);
});

await rule("f) 사이트 이름은 호스트만", () => {
  assert.equal(siteHostOf("https://www.httpbin.org/forms/post?x=1#a"), "httpbin.org");
  assert.equal(siteHostOf("javascript:alert(1)"), null);
  assert.equal(siteHostOf("https://user:pw@shop.example.com/a"), "shop.example.com");
  assert.equal(siteHostOf("localhost"), null);
});

await rule("g) 진행 중 소식은 웹 푸시로 같은 자리를 조용히 · 밤의 '직접 하실 일'은 울리는 수단도 바로(규칙 17)", () => {
  const running = buildWorkNotice({ runId: "r1", owner: "o", stamp: 1, status: { kind: "running" } as WorkStatus });
  const message = workPushMessage(running, "acc", false, running.sound);
  assert.equal(message.silent, true);
  assert.equal(message.tag, running.slot);
  assert.match(read("lib/notify-work/channels.ts"), /web_push: \{ loud: false, canProgress: true/);
});
console.log("notice-rules: 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
