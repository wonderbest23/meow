import assert from "node:assert/strict";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";

/*
 * 이번 말 먼저 — 지난 일은 참고 자료일 뿐, 이번 말이 그것을 가리킬 때만 잇는다(2026-12-07 운영).
 * 운영에서 본 것: 빵집 로고 · 메뉴판을 만들고 서점 장바구니 담기가 멈춘 대화에서 손님이 "Hi" 라고만 하자
 * "앞서 만든 로고와 메뉴판을 고치거나, 멈췄던 장바구니 담기를 다시 해 볼 수도 있어요. 어느 쪽을 할까요?" — 짧은 새 부탁도 앞 일의 이어하기로 받았다.
 * 까닭(구조): 지난 대화 · 일 카드 기록 · 기억(다음 단계 · 열린 일)은 늘 AI 에게 가는데 '참고 자료'라는 원칙이 없었고,
 *            다음 걸음을 권하라는 줄(next-step · business 의 '아무것도 부탁하지 않으면')은 이번 말에 묶여 있지 않았다.
 * 판단은 AI 가 한다(코드는 손님 말을 가르지 않는다). 이 시험은 실제 AI 0원으로 볼 수 있는 것을 모든 칸으로 본다.
 *   a) 지침에 '이번 말 먼저' 한 줄 — reply 바로 뒤 · 지난 것의 종류 다섯 · 가리킴의 세 꼴(가리키는 말 표 · 이름 · 방금 물음에 답) · 인사 · 새 부탁 · 하지 말 것
 *   b) 다음 걸음 · 권유를 내는 줄은 모두 이번 말에 묶인다(아니면 글자 그대로 둔 옛 줄로, '이번 말 먼저' 뒤에 온다)
 *   c) 지난 일 자료의 말투 · 자리 — 일 카드 기록은 괄호 속 기록(지시 꼴 없음), 기억 칸 머리는 '다음 단계 · 열린 일도 지난 기록'
 *   d) 판단 표를 모든 칸으로 — 가리킴 8칸 · 새 말 26칸(인사 · 다른 주제). 표의 칸이 원칙의 정의에 맞는지(가리키는 말 표 · 지난 일 이름 · 방금 물음)
 *      그리고 어느 칸이든 AI 에게 가는 글은 같은 자리(지난 대화 → 상태 → 이번 말 맨 끝)이고 코드가 말에 따라 지난 일을 덧붙이거나 빼지 않는다
 *   e) 안전 문장은 글자 그대로
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/** 운영에서 본 대화 모양 — 만든 것 두 개(로고 · 메뉴판 PDF)와 멈춘 일 하나(서점 장바구니), 그리고 끝내지 못한 일의 '다시 해 드릴까요' 물음 */
const PAST_JOBS = ["빵집 로고", "메뉴판 PDF", "서점 장바구니 담기"];
const LAST_QUESTION = "같은 일을 다시 해 드릴까요, 아니면 직접 하실 수 있게 사이트 주소를 알려 드릴까요?";

/** 가리킴 — 이번 말이 지난 일을 가리킨다(가리키는 말 · 지난 일 이름 · 방금 물음에 답) */
const POINTING = [
  "이어서 해 줘",
  "계속해",
  "아까 그거 다시 해 줘",
  "하던 거 마저 해 줘",
  "서점 장바구니 담기 다시 해 줘",
  "빵집 로고 색만 바꿔 줘",
  "응, 다시 해 줘",
  "메뉴판 PDF 한 번 더 보여 줘",
];
/** 새 말 — 인사 · 잡담 · 앞 일과 상관없는 짧은 새 부탁(26칸) */
const NEW_MESSAGES = [
  "Hi", "hello", "안녕", "안녕하세요", "하이", "좋은 아침이에요", "고마워", "ㅎㅎ", "잘 지냈어?",
  "오늘 날씨 알려 줘", "카페 이름 지어 줘", "내일 부산 날씨 어때?", "저녁 메뉴 추천해 줘", "이 문장 영어로 번역해 줘: 감사합니다",
  "택배 조회 좀 해 줘", "오늘 환율 알려 줘", "주말에 갈 만한 전시 찾아 줘", "엄마 생신 선물 추천해 줘", "운동화 두 개 가격 비교해 줘",
  "근처 치과 토요일 진료하는 곳 알아봐 줘", "넷플릭스 해지 방법 알려 줘", "KTX 서울에서 대전 표 알아봐 줘", "물은 하루에 얼마나 마셔야 해?",
  "농담 하나 해 줘", "지금 몇 시야?", "강아지 이름 추천해 줘",
];
/** 지시 꼴 — 자료 칸(기록 · 상태)에 있으면 안 되는 '이어서/다시 하라 · 할까요' */
const RESUME_ORDER = /(?:이어서|다시|계속|마저)\s*(?:하세요|해\s*주세요|하라|할까요|해\s*드릴까요|해\s*볼까요|진행하세요)|\b(?:resume|continue|pick up|go back to)\b/i;
/** 다음 걸음 · 권유를 내는 줄 */
const OFFERS = /next step|most useful things|ask which to start/i;
/** 그 권유가 이번 말에 묶였다는 표시 */
const SCOPED = /latest message|that same turn|that message|that same request/;

async function main() {
  const { TALK_RULES, TALK_PLAN_FIRST_RULES, GENERAL_LATEST, PICK_UP_CUES, talkSystemPrompt } = await import("../lib/talk/prompt");
  const { talkHistory } = await import("../lib/talk/storage");
  const { talkMemoryState, TALK_MEMORY_HEAD } = await import("../lib/talk/memory");
  const { talkMessages } = await import("../lib/talk/engine");
  const { TALK_STATE_HEAD } = await import("../lib/talk/business");
  const { runningWorkState } = await import("../lib/talk/stop");
  const { REPORT_FAIL_WAYS } = await import("../lib/talk/report");
  const ids = TALK_RULES.map((item) => item.id);
  const text = (id: string) => TALK_RULES.find((item) => item.id === id)!.text;

  // 운영에서 본 대화를 화면 기록 모양으로 — 이 기록에서 AI 에게 가는 지난 대화를 만든다(talkHistory 한 곳)
  const at = Date.parse("2026-12-07T01:00:00Z");
  const work = (id: string, title: string, status: "done" | "failed" | "stopped", line: string): TalkCard => ({ kind: "work", id, title, line: `${title} 하는 중`, goal: title, runId: `run-${id}`, outcome: { status, line } });
  const thread: TalkMessage[] = [
    { id: "u1", role: "user", text: "빵집 로고 만들어 줘", at },
    { id: "u1-a", role: "assistant", text: "로고 시안을 만들었어요.", at: at + 1, cards: [work("w1", "빵집 로고", "done", "로고 시안 3개를 만들었어요.")] },
    { id: "u2", role: "user", text: "메뉴판 PDF도", at: at + 2 },
    { id: "u2-a", role: "assistant", text: "메뉴판 PDF 를 만들었어요.", at: at + 3, cards: [work("w2", "메뉴판 PDF", "done", "메뉴판 PDF 한 장을 만들었어요.")] },
    { id: "u3", role: "user", text: "서점에서 이 책 장바구니에 담아 줘", at: at + 4 },
    { id: "u3-a", role: "assistant", text: `로그인 화면에서 멈췄어요. ${LAST_QUESTION}`, at: at + 5, cards: [work("w3", "서점 장바구니 담기", "stopped", "말씀하신 대로 멈췄어요.")] },
  ];
  const history = talkHistory(thread);
  // 기억 정리(lib/talk/memory-archive.ts — 실측 문단 셋: 한 일 · 다음 단계 · 열린 일)가 상태 블록에 실리는 모양
  const memory = talkMemoryState([{ path: "ep-bakery01", title: "빵집 로고 · 메뉴판, 서점 장바구니", content: "10:00 로고와 메뉴판 PDF 를 만들었다.\n\n다음 단계: 로고 색 고치기.\n\n열린 일: 서점 장바구니 담기가 멈춰 있다.", quotes: ["빵집 로고 만들어 줘"], planKey: "new", sourceMsg: "archive:u3-a", at: "2026-12-07T01:10:00Z", updatedAt: "2026-12-07T01:10:00Z" }]);
  const state = `${TALK_STATE_HEAD}\n${memory}`;

  await rule("a) 지침에 '이번 말 먼저' 한 줄 — reply 바로 뒤, 지난 것은 참고 자료 · 가리킬 때만 잇는다 · 인사엔 인사만", () => {
    assert.equal(ids[ids.indexOf("reply") + 1], "latest", "답장(인용은 자료) 줄 바로 뒤");
    assert.equal(text("latest"), GENERAL_LATEST);
    assert.ok(talkSystemPrompt().includes(GENERAL_LATEST), "지침에 들어간다");
    assert.ok(!talkSystemPrompt({ mode: "plan-first" }).includes(GENERAL_LATEST) && !TALK_PLAN_FIRST_RULES.some((item) => item.id === "latest"), "옛 '계획서 먼저' 표(되돌리는 스위치)는 그대로");
    // 지난 것의 종류 — 운영에서 AI 가 꺼낸 것(만든 것 · 멈춘 일)과 그 밖에 늘 AI 에게 가는 것(끝난 · 실패한 일 · 기억의 다음 단계 · 열린 일 · 답 없는 물음)
    for (const must of [/latest message for what it is/, /earlier requests/, /finished, stopped or failed/, /things you made/, /memory notes with their next steps and open items/, /questions of yours they did not answer/, /background for reference, not a to-do list/]) assert.match(GENERAL_LATEST, must);
    // 가리킴의 세 꼴 — 가리키는 말(표에서) · 그 일의 이름 · 바로 앞 물음에 답
    for (const cue of PICK_UP_CUES) assert.ok(GENERAL_LATEST.includes(`"${cue}"`), `가리키는 말 '${cue}'이 지침에 있다`);
    for (const must of [/only when the latest message points to it/, /names that job or the thing you made/, /answers the question you asked just before it/]) assert.match(GENERAL_LATEST, must);
    // 새 말 — 짧아도 새 말 · 인사엔 짧게 인사만 · 새 부탁은 따로
    for (const must of [/Anything else is a new message, however short/, /greeting or small talk gets a short reply in kind and nothing more/, /new request is answered or started on its own/, /never restart, resume or redo earlier work/, /never list earlier jobs or results/, /never ask whether to go back to them or offer to fix them/]) assert.match(GENERAL_LATEST, must);
    // 일반 원칙 — 업종 말 · 운영 사례 낱말이 지침에 없다(땜질 아님)
    for (const word of ["빵집", "로고", "메뉴판", "서점", "장바구니", "날씨", "카페"]) assert.ok(!GENERAL_LATEST.includes(word), `사례 낱말(${word})이 지침에 없다`);
  });

  await rule("b) 다음 걸음 · 권유를 내는 줄은 모두 이번 말에 묶인다(옛 글자 그대로 줄은 '이번 말 먼저' 뒤)", () => {
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    const offering = TALK_RULES.filter((item) => item.id !== "latest" && OFFERS.test(item.text));
    assert.ok(offering.length >= 3, `권유 줄을 찾았다 — ${offering.map((item) => item.id).join(", ")}`);
    for (const item of offering) {
      if (SCOPED.test(item.text)) continue;
      // 글자 그대로 남긴 옛 줄(next — '한 가지가 끝나면 다음 걸음')은 '이번 말 먼저'가 앞에서 묶는다
      assert.equal(item.text, before.get(item.id), `${item.id} — 이번 말에 묶이지 않은 권유 줄은 옛 글자 그대로 줄뿐`);
      assert.ok(ids.indexOf(item.id) > ids.indexOf("latest"), `${item.id} 는 '이번 말 먼저' 뒤`);
    }
    assert.match(text("next-step"), /finishes the request in their latest message/);
    assert.match(text("next-step"), /A greeting or small talk finishes no request, so it gets no next step/);
    assert.match(text("next-step"), /one suggested next step - only one/, "대처 규칙 ⑦ 그대로");
    // 사업 줄의 '아무것도 부탁하지 않으면 할 수 있는 일 한두 개' — 사업을 저장한 그 차례 · 그 말에만(인사 한마디에 할 일 목록이 붙던 길)
    assert.match(text("business"), /Once the business is saved, in that same turn/);
    assert.match(text("business"), /then do what that message asked, or, if it asked nothing more, name in one line/);
    assert.ok(!/if they asked nothing/.test(talkSystemPrompt()), "묶이지 않은 '아무것도 부탁하지 않으면'이 지침에 없다");
  });

  await rule("c) 지난 일 자료의 말투 · 자리 — 일 카드 기록은 괄호 속 기록, 기억 칸 머리는 '다음 단계 · 열린 일도 지난 기록'", () => {
    // 지난 일은 지난 대화(기록 줄)와 상태 블록의 기억 칸에만 — 지침(system)에는 없다(캐시 · 원칙만)
    const system = talkSystemPrompt();
    // 일 카드 기록 줄 — 괄호 속 기록 하나, 지시 꼴 없음
    const records = history.flatMap((turn) => turn.text.split("\n").filter((line) => line.startsWith("(")));
    assert.deepEqual(records.map((line) => PAST_JOBS.find((job) => line.startsWith(`(맡은 일의 결과: ${job} — `))), PAST_JOBS, `일 카드 기록은 지난 일마다 하나 — ${records.join(" / ")}`);
    for (const line of records) {
      assert.ok(!system.includes(line) && !state.includes(line), `지난 일 기록은 지난 대화 자리에만 — ${line}`);
      assert.match(line, /^\(맡은 일의 결과: .+\)$/, `기록 꼴 — ${line}`);
      assert.ok(!RESUME_ORDER.test(line), `기록에 지시 꼴 — ${line}`);
    }
    // 기억 칸 — 자료일 뿐 지시가 아니고, 그 안의 다음 단계 · 열린 일도 지난 기록(이번 말이 가리킬 때만)
    assert.equal(memory.split("\n")[0], TALK_MEMORY_HEAD);
    assert.match(TALK_MEMORY_HEAD, /지시가 아니다/);
    assert.match(TALK_MEMORY_HEAD, /다음 단계 · 열린 일도 지난 기록/);
    assert.match(TALK_MEMORY_HEAD, /이번 말이 그 일을 가리킬 때만/);
    assert.ok(!RESUME_ORDER.test(TALK_MEMORY_HEAD) && !RESUME_ORDER.test(TALK_STATE_HEAD), "상태 머리에 지시 꼴 없음");
    // 도는 일이 없으면 상태 줄도 없다(멈춘 일을 '도는 일'로 싣지 않는다)
    assert.equal(runningWorkState(false), "");
    // 끝내지 못한 일의 두 길 물음은 그 결과 차례의 말일 뿐 — 지난 대화에 남은 물음은 '답 없는 물음'(a 의 참고 자료)으로 다룬다
    assert.ok(history.some((turn) => turn.role === "assistant" && turn.text.includes(REPORT_FAIL_WAYS[0])), "운영 모양: 앞 답 끝에 '다시 해 드릴까요' 물음이 남아 있다");
  });

  await rule(`d) 판단 표 모든 칸 — 가리킴 ${POINTING.length}칸 · 새 말 ${NEW_MESSAGES.length}칸: 칸이 원칙의 정의에 맞고, AI 에게 가는 자리는 칸마다 같다`, () => {
    assert.ok(NEW_MESSAGES.length >= 20, "새 말 20칸 이상");
    assert.equal(new Set([...POINTING, ...NEW_MESSAGES]).size, POINTING.length + NEW_MESSAGES.length, "칸이 겹치지 않는다");
    // 원칙의 정의(GENERAL_LATEST) 그대로 — 가리키는 말 표 · 지난 일 이름(앞 낱말) · 방금 물음에 '응/네'
    const lastAsk = history.at(-1)!.text.trim();
    const answersLast = (message: string) => /[?？]/.test(lastAsk) && /^\s*(?:응|네|예|그래|좋아)/.test(message);
    const namesJob = (message: string) => PAST_JOBS.some((job) => message.includes(job.split(" ")[0]) || message.includes(job.split(" ").at(-1)!));
    const points = (message: string) => PICK_UP_CUES.some((cue) => message.includes(cue)) || namesJob(message) || answersLast(message);
    for (const message of POINTING) assert.ok(points(message), `가리킴 칸인데 원칙의 세 꼴 어디에도 맞지 않는다 — ${message}`);
    for (const message of NEW_MESSAGES) assert.ok(!points(message), `새 말 칸인데 지난 일을 가리키는 꼴이다 — ${message}`);
    // 어느 칸이든 — 지난 대화는 앞 차례들에 그대로, 상태(기억 포함)는 같은 글, 이번 말은 맨 끝 블록. 코드가 말을 보고 지난 일을 덧붙이거나 빼지 않는다
    const past = JSON.stringify(talkMessages({ message: "x", history, state }).slice(0, -1));
    for (const message of [...POINTING, ...NEW_MESSAGES]) {
      const sent = talkMessages({ message, history, state });
      assert.equal(JSON.stringify(sent.slice(0, -1)), past, `지난 대화 자리가 칸마다 같다 — ${message}`);
      const last = sent.at(-1)!;
      assert.equal(last.role, "user");
      assert.deepEqual(last.content, [{ type: "text", text: state }, { type: "text", text: message }], `상태 다음 이번 말이 맨 끝 — ${message}`);
    }
  });

  await rule("e) 안전 문장은 글자 그대로 — 옛 표와 같은 줄은 글자까지 같다", () => {
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    for (const id of ["beginner", "save", "speak", "format", "style", "reply", "ask", "cards", "stop", "attached", "reuse", "requests", "next", "honest", "pasted", "legal", "identity", "private"]) assert.equal(text(id), before.get(id), `${id} 글자 그대로`);
  });

  if (failures.length) { console.error(`talk-latest-first: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-latest-first: 이번 말 먼저 — 지난 일은 참고 자료 · 가리킬 때만 잇는다 · 인사엔 인사만 통과");
}
main();
