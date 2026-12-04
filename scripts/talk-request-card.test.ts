/*
 * 승인 요청 카드 넓히기 규칙(참고 앱 앱 코드 — 저장소 밖 명세 02 §4-2 ~ §4-4 · 작업표 21 S7)
 *   1) 스위치(AGENT_REQUEST_CARD_ENABLED)가 꺼져 있으면 손님 화면으로 가는 카드는 지금 그대로 — 넓힌 칸 없음 · 표에 없는 kind 는 버림
 *   2) 켜면 추천 · 여러 개 · 아이콘/이모지 · 서비스 · 아이디 · 비밀번호 표시 · extra.title 을 넘기고, 표에 없는 kind 는 '질문 + 닫기'(other)
 *   3) 제목 규칙 = extra.title → otp "○○ 인증 코드" · login "○○ 로그인"(service, 없으면 site) · browser "○○의 브라우저" · connections "연결된 앱 및 서비스" · 나머지 질문
 *   4) 답 — dismissed(= dismiss) · done, inCall · item 칸, 여러 개 답은 multiple 카드의 보기 안에서만
 *   5) 답 기록 — 누르면 적고, 오래된 것 지우고, 보이는 상태는 기록 > 서버 > pending. 이 기기에는 남기지 않는다(이 탭 메모리 — 카드 규칙)
 *   6) answerMessage 는 답한 뒤에만, 대화에 한 번만
 *   7) 작업 서버 — 스위치가 켜져야 서비스 이름 · 답한 뒤 말을 싣는다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerFits, cleanAnswer, cleanRequest, RequestBook } from "../lib/agent/run/requests";
import { OVERLAY_KEEP_MS, overlayAnswer, overlayEntry, overlayForget, overlayPrune, requestTitle, shownStatus, takeAnswerMessages } from "../lib/agent/run/request-card";
import type { RunState } from "../lib/agent/run/types";

async function main() {
  const raw = {
    id: "req-3", kind: "choice", status: "pending", reason: "confirm", message: "어느 매장으로 할까요?", since: 5, screen: false,
    options: [{ id: "o1", label: "강남점", emoji: "🏬", icon: "store" }, { id: "o2", label: "홍대점", icon: "https://x.example/a.png" }, { id: "o3", label: "잠실점" }],
    recommended: 1, multiple: true, service: "배달앱", username: "boss01", password: true, extra: { title: "매장 고르기" }, answerMessage: "고른 매장으로 할게요",
  };

  // 1) 꺼짐 — 지금 그대로
  const off = cleanRequest(raw)!;
  for (const key of ["recommended", "multiple", "service", "username", "password", "title", "answerMessage", "rich"]) assert.equal((off as Record<string, unknown>)[key], undefined, `꺼져 있으면 ${key} 를 넘기지 않는다`);
  assert.deepEqual(off.options, [{ id: "o1", label: "강남점" }, { id: "o2", label: "홍대점" }, { id: "o3", label: "잠실점" }], "꺼져 있으면 보기는 번호 · 글만");
  assert.equal(cleanRequest({ ...raw, kind: "payment_card" }), null, "꺼져 있으면 표에 없는 kind 는 버린다(지금 그대로)");

  // 2) 켜짐 — 넓힌 칸
  const on = cleanRequest(raw, true)!;
  assert.equal(on.rich, true);
  assert.equal(on.recommended, 1); assert.equal(on.multiple, true); assert.equal(on.service, "배달앱"); assert.equal(on.username, "boss01"); assert.equal(on.password, true); assert.equal(on.title, "매장 고르기");
  assert.deepEqual(on.options![0], { id: "o1", label: "강남점", icon: "store", emoji: "🏬" });
  assert.equal(on.options![1].icon, undefined, "아이콘은 이름 글만 — 그림 주소는 받지 않는다");
  assert.equal(on.answerMessage, undefined, "답한 뒤 말은 답함(answered) 상태에서만");
  assert.equal(cleanRequest({ ...raw, recommended: 7 }, true)!.recommended, undefined, "추천 순번이 보기 밖이면 버린다");
  assert.equal(cleanRequest({ ...raw, password: "hunter2" }, true)!.password, undefined, "password 는 표시(bool)만 — 값은 받지 않는다");
  const other = cleanRequest({ ...raw, kind: "connections", extra: {} }, true)!;
  assert.equal(other.kind, "other", "표에 없는 kind 는 버리지 않고 other");
  assert.equal(other.options, undefined, "other 는 보기 없이 질문 + 닫기");
  assert.equal(other.rawKind, "connections");
  assert.equal(cleanRequest({ ...raw, kind: "<script>" }, true), null, "kind 모양이 틀리면 버린다");

  // 3) 제목 규칙
  assert.equal(requestTitle({ kind: "otp", message: "q", title: "직접 정한 제목", service: "토스" }), "직접 정한 제목", "extra.title 이 먼저");
  assert.equal(requestTitle({ kind: "otp", message: "q", service: "토스" }), "토스 인증 코드");
  assert.equal(requestTitle({ kind: "login", message: "q", service: "배민" }), "배민 로그인");
  assert.equal(requestTitle({ kind: "login", message: "q", site: "www.coupang.com/login" }), "coupang.com 로그인", "service 가 없으면 site");
  assert.equal(requestTitle({ kind: "browser", message: "q", service: "홈택스" }), "홈택스의 브라우저");
  assert.equal(requestTitle({ kind: "other", message: "q", rawKind: "connections" }), "연결된 앱 및 서비스");
  assert.equal(requestTitle({ kind: "choice", message: "어느 매장으로 할까요?" }), "어느 매장으로 할까요?", "나머지는 질문");
  assert.equal(requestTitle({ kind: "login", message: "로그인해 주세요" }), "로그인해 주세요", "이름이 없으면 질문");

  // 4) 답
  assert.deepEqual(cleanAnswer({ action: "dismissed" }), { action: "dismiss" }, "참고 앱 값 dismissed 를 받는다");
  assert.deepEqual(cleanAnswer({ action: "done", inCall: true }), { action: "done", inCall: true });
  assert.deepEqual(cleanAnswer({ action: "choose", optionId: "o1", item: { dataset: "stores", name: "강남점" } }), { action: "choose", optionId: "o1", item: { dataset: "stores", name: "강남점" } });
  assert.equal(cleanAnswer({ action: "choose", item: { dataset: "cards", name: "1234 5678 9012 3456" } }), null, "항목 이름이 카드 번호처럼 생기면 답 전체를 버린다");
  assert.equal(answerFits(on, { action: "choose", optionIds: ["o1", "o3"] }), true, "multiple 카드는 여러 개");
  assert.equal(answerFits(on, { action: "choose", optionIds: ["o1", "o9"] }), false, "보기에 없는 번호는 안 된다");
  assert.equal(answerFits(off, { action: "choose", optionIds: ["o1", "o3"] }), false, "multiple 이 아닌 카드는 여러 개 답을 받지 않는다");
  assert.equal(answerFits(other, { action: "dismiss" }), true); assert.equal(answerFits(other, { action: "done" }), false, "other 는 닫기만");

  // 5) 기기 답 기록
  let overlay = overlayAnswer({}, "run-1", "req-3", { action: "choose", optionId: "o2" }, 1000);
  assert.equal(overlayEntry(overlay, "run-1", "req-3")!.state, "answered");
  assert.equal(overlayAnswer({}, "run-1", "req-4", { action: "dismiss" }, 1000)["run-1:req-4"].state, "dismissed");
  assert.equal(shownStatus(overlayEntry(overlay, "run-1", "req-3"), "pending"), "answered", "기기 기록 > 서버 상태");
  assert.equal(shownStatus(undefined, "answered"), "answered", "기록이 없으면 서버 상태");
  assert.equal(shownStatus(undefined, undefined), "pending", "둘 다 없으면 pending");
  assert.equal(shownStatus(overlayEntry(overlay, "run-1", "req-3"), "superseded"), "superseded", "서버가 밀어낸 카드는 서버 것");
  assert.deepEqual(overlayForget(overlay, "run-1", "req-3"), {}, "서버가 받지 못하면 되돌린다");
  assert.deepEqual(overlayPrune(overlay, 1000 + OVERLAY_KEEP_MS + 1), {}, "오래된 기록은 시각으로 지운다");
  assert.ok(overlayPrune(overlay, 1000 + OVERLAY_KEEP_MS)["run-1:req-3"]);

  // 6) answerMessage — 답한 뒤에만 · 한 번만
  const answered = cleanRequest({ ...raw, status: "answered" }, true)!;
  assert.equal(answered.answerMessage, "고른 매장으로 할게요");
  const first = takeAnswerMessages(overlay, "run-1", [answered, { id: "req-9", status: "pending", answerMessage: "x" }], 2000);
  assert.deepEqual(first.messages, [{ request: "req-3", text: "고른 매장으로 할게요" }], "답한 카드의 말 하나만");
  overlay = first.overlay;
  assert.equal(takeAnswerMessages(overlay, "run-1", [answered], 3000).messages.length, 0, "두 번째에는 붙이지 않는다(새로 고쳐도)");
  assert.equal(overlayEntry(overlay, "run-1", "req-3")!.optionId, "o2", "붙였다고 적어도 답 기록은 그대로");

  // 7) 장부 · 작업 서버
  const book = new RequestBook(() => 10);
  const opened = book.open({ kind: "choice", reason: "confirm", message: "고르기", options: ["가", "나"], multiple: true, recommended: 0, service: "배민", answerMessage: "골랐어요" });
  assert.equal(opened.multiple, true); assert.equal(opened.recommended, 0);
  assert.ok(book.answer(opened.id, { action: "choose", optionIds: ["o1", "o2"] }), "장부도 여러 개 답을 받는다");
  const runner = readFileSync("lib/agent/run/runner.ts", "utf8");
  assert.ok(/this\.book\.open\(requestCardEnabled\(\) \? \{ \.\.\.\(service \?[^;]{0,80}answerMessage/.test(runner), "작업 서버는 스위치가 켜져야 서비스 이름 · 답한 뒤 말을 싣는다");

  // 오늘창업 서버 — 스위치가 서버 쪽에서 막는다
  const { readAgentRun } = await import("../lib/agent/remote/service");
  const { ownerAlias } = await import("../lib/agent/remote/token");
  const KEY = "k".repeat(40), identity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
  const owner = await ownerAlias(KEY, identity.userId);
  const reply = async () => new Response(JSON.stringify({ id: "run-1", owner, recipeId: "", status: "needs_human", request: raw, requests: [raw, { ...raw, id: "req-4", kind: "suggestions" }], steps: [], handoff: null, result: null, ended: null, startedAt: 1, endedAt: null }), { status: 200, headers: { "content-type": "application/json" } });
  const deps = (on: boolean) => ({ env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, ...(on ? { AGENT_REQUEST_CARD_ENABLED: "1" } : {}) }, fetch: reply as unknown as typeof fetch, isOperator: (email: string) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => true });
  const shut = (await readAgentRun(identity, "run-1", deps(false) as never)).body as { run: RunState };
  assert.equal(shut.run.request!.rich, undefined); assert.equal(shut.run.requests!.length, 1, "꺼져 있으면 표에 없는 kind 는 손님 화면으로 가지 않는다");
  const open = (await readAgentRun(identity, "run-1", deps(true) as never)).body as { run: RunState };
  assert.equal(open.run.request!.recommended, 1); assert.equal(open.run.requests!.length, 2); assert.equal(open.run.requests![1].kind, "other");

  // 화면 — 넓힌 모양은 request.rich 일 때만, 기기 기록은 넓힌 카드에만
  const card = readFileSync("components/agent-request-card.tsx", "utf8");
  assert.ok(/const remember = Boolean\(request\.rich && runId && request\.id\)/.test(card), "답 기록은 넓힌 카드에만");
  assert.doesNotMatch(readFileSync("lib/agent/run/request-card.ts", "utf8"), /window\.|\.setItem\(|\.getItem\(|indexedDB|document\.cookie/, "답 기록은 이 탭 메모리 — 기기 저장소를 쓰지 않는다");
  assert.ok(/request\.rich \? requestTitle\(request\) : ""/.test(card), "제목 줄은 넓힌 카드에만");
  assert.ok(/request\.kind === "choice" && request\.rich && request\.multiple/.test(card) && /request\.kind === "choice" && request\.rich \?/.test(card), "추천 · 여러 개는 넓힌 카드에만");
  console.log("talk-request-card: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
