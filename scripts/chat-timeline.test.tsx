import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { designResultPlace, orderTimeline, timelineTime, TIMELINE_START, type TimelineEntry } from "../app/plan/chat/intake-ui/timeline";
import { COMPOSER_PLACEHOLDERS, composerPlaceholder, composerState } from "../app/plan/chat/intake-ui/composer-placeholder";
import type { IntakeSnapshot } from "../lib/plan-builder/intake-types";
import type { CoachState } from "../lib/plan-builder/coach";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";
import { createIntake, intakeSnapshot } from "../lib/plan-builder/intake-core";

function fixture(): IntakeSnapshot {
  const at = "2026-11-30T08:00:00.000Z";
  const coach: CoachState = { version: "fixture", revision: 2, documentRevision: 1, stage: "startup", depth: "quick", fields: [], messages: [], ready: false, suggestions: [], business: { name: "내 사업 구상", description: "", role: "", industry: "", region: "", stage: "사업 기획" } };
  const plan: ServerPlan = { id: "plan_timeline", title: "내 사업 구상", planType: "일반 사업계획서", createdAt: at, updatedAt: at, sections: {}, answers: {} };
  return intakeSnapshot(plan, coach, createIntake(coach, "startup", at));
}

/*
 * 대화 칸 한 목록(timeline.ts) — 저장된 말과 화면 전용 말이 어떤 순서로 도착해도 화면 순서가 '손님 화면에 생긴 순서'와 같고,
 * 이미 보인 말들의 앞뒤가 나중에 바뀌지 않는다(2026-11-30 '메이플': 나중에 저장된 답이 먼저 나온 AI 한마디 위로 끼어들었다).
 */

// 1) 무작위 도착 순서 — 저장된 말은 묶음으로 늦게 오고, 화면 전용 말은 그 사이사이에 생긴다
function random(seed: number) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32; };
}

type Shown = { key: string; stored: boolean };
for (let seed = 1; seed <= 400; seed++) {
  const rand = random(seed);
  const serverClock = 1_700_000_000_000;
  // 기기 시계가 서버보다 최대 ±5분 다르다 — 순서가 시계에 기대면 이 시험이 깨진다
  const skew = Math.round((rand() - 0.5) * 600_000);
  const stored: Array<TimelineEntry<string>> = [];
  const local: Array<TimelineEntry<string>> = [];
  const appeared: Shown[] = [];
  let previous: string[] = [];
  let now = 0;
  const steps = 6 + Math.floor(rand() * 14);
  for (let step = 0; step < steps; step++) {
    now += 1000 + Math.floor(rand() * 4000);
    if (rand() < 0.5) {
      // 저장된 말 1~3개가 한 번에 도착(서버 순서대로)
      const count = 1 + Math.floor(rand() * 3);
      for (let i = 0; i < count; i++) {
        const key = `s${stored.length}`;
        stored.push({ key, place: { kind: "stored", at: serverClock + now + i }, value: key });
        appeared.push({ key, stored: true });
      }
    } else {
      // 화면 전용 말 — 생길 때 아는 마지막 저장된 말 뒤(after), 시각은 기기 시계
      const key = `l${local.length}`;
      local.push({ key, place: { kind: "local", after: stored.at(-1)?.key ?? TIMELINE_START, at: serverClock + now + skew }, value: key });
      appeared.push({ key, stored: false });
    }
    // 끝 고정(지금 질문 카드)은 늘 맨 끝
    const ordered = orderTimeline([...stored, ...local, { key: "current", place: { kind: "end", rank: 1 }, value: "current" }]);
    const keys = ordered.map(entry => entry.key);
    assert.equal(keys.at(-1), "current", `seed ${seed}: 지금 차례는 늘 맨 끝`);
    const withoutCurrent = keys.slice(0, -1);
    assert.deepEqual(withoutCurrent, appeared.map(item => item.key), `seed ${seed} step ${step}: 화면 순서 = 생긴 순서(기기 시계 ${skew}ms 어긋남)`);
    // 이미 보인 말들의 앞뒤는 바뀌지 않는다(새 말은 끼어들 뿐 위로 올라가지 않는다)
    const kept = withoutCurrent.filter(key => previous.includes(key));
    assert.deepEqual(kept, previous, `seed ${seed} step ${step}: 이미 보인 순서 유지`);
    previous = withoutCurrent;
  }
}

// 2) after 가 없는 예전 기록(새로 고침으로 되살린 카드 등)은 시각으로 — 그 시각보다 늦게 저장된 첫 말 앞
{
  const at = (minute: number) => Date.parse(`2026-11-30T09:${String(minute).padStart(2, "0")}:00.000Z`);
  const entries: Array<TimelineEntry<string>> = [
    { key: "s1", place: { kind: "stored", at: at(1) }, value: "s1" },
    { key: "s2", place: { kind: "stored", at: at(5) }, value: "s2" },
    { key: "s3", place: { kind: "stored", at: at(9) }, value: "s3" },
    { key: "log", place: { kind: "local", at: at(3) }, value: "log" },
    { key: "late", place: { kind: "local", at: at(20) }, value: "late" },
    { key: "unknown", place: { kind: "local", at: timelineTime(null) }, value: "unknown" },
    { key: "gone", place: { kind: "local", after: "deleted-message", at: at(6) }, value: "gone" },
  ];
  assert.deepEqual(orderTimeline(entries).map(entry => entry.key), ["s1", "log", "s2", "gone", "s3", "late", "unknown"], "시각 규칙 · 모르면 저장된 말 끝 · 사라진 after 는 시각으로");
}

// 3) 같은 자리의 화면 전용 말 — rank 다음 시각 다음 넣은 순서. end 는 rank 순서로 history 밖
{
  const entries: Array<TimelineEntry<string>> = [
    { key: "s1", place: { kind: "stored", at: 1 }, value: "s1" },
    { key: "b", place: { kind: "local", after: "s1", at: 30 }, value: "b" },
    { key: "a", place: { kind: "local", after: "s1", at: 10 }, value: "a" },
    { key: "first", place: { kind: "local", after: "s1", rank: -1 }, value: "first" },
    { key: "end2", place: { kind: "end", rank: 2 }, value: "end2" },
    { key: "end1", place: { kind: "end", rank: 1 }, value: "end1" },
  ];
  const ordered = orderTimeline(entries);
  assert.deepEqual(ordered.map(entry => entry.key), ["s1", "first", "a", "b", "end1", "end2"]);
  assert.deepEqual(ordered.map(entry => entry.region), ["history", "history", "history", "history", "end", "end"]);
}

// 5) 입력칸 회색 글 — 상태마다 한 줄(규칙 표 한 곳). 사실만: 계획서가 없으면 '완성'이라 하지 않는다(2026-12-01 사장님)
{
  const base = { hasPlan: true, question: false, waitingQuestion: false, designing: false, directionShown: false, writing: false, documents: false, missing: 0, planPane: true, editable: true };
  const pick = (over: Partial<typeof base>) => composerState({ ...base, ...over });
  assert.equal(pick({ hasPlan: false }), "first");
  assert.equal(pick({ question: true }), null, "질문 중에는 질문마다 맞는 예시");
  assert.equal(pick({ waitingQuestion: true, question: true }), "next-question");
  assert.equal(pick({ designing: true }), "designing");
  assert.equal(pick({ directionShown: true }), "designed");
  assert.equal(pick({ directionShown: true, writing: true }), "writing");
  assert.equal(pick({ directionShown: true, documents: true, missing: 9 }), "partial", "첫 항목만 받아 둔 예전 계획서도 이어서 쓰는 계획서다(결제 안내 없음 — 2026-12-27 무료)");
  assert.equal(pick({ directionShown: true, documents: true, missing: 3, editable: false }), "partial");
  assert.equal(pick({ directionShown: true, documents: true, editable: false }), "done");
  assert.equal(pick({ directionShown: true, documents: true, editable: false, planPane: false }), "other-pane");
  // 이 칸에 적을 것만 — 바로 위 단추를 되풀이하지 않고 감탄하지 않는다(2026-12-29 화면 점검)
  assert.equal(composerPlaceholder("designed", true), "고칠 내용 입력");
  assert.equal(composerPlaceholder("designed", false), "고칠 내용 입력");
  assert.equal(composerPlaceholder("done", true), "궁금한 점을 물어보세요");
  for (const [state, text] of Object.entries(COMPOSER_PLACEHOLDERS)) assert.ok(!/[!！]/.test(text.wide + (text.narrow ?? "")), `${state}: 입력칸 안내에 느낌표가 없다`);
  for (const [state, text] of Object.entries(COMPOSER_PLACEHOLDERS)) {
    assert.ok(!/완성/.test(text.wide + (text.narrow ?? "")), `${state}: 입력칸 안내에서 '완성'이라 하지 않는다`);
    // 입력칸 안내는 한 줄 — 360px 입력칸(글 폭 304px)에 24자 남짓. 넘으면 끝이 잘린다(2026-12-01 실측)
    assert.ok((text.narrow ?? text.wide).length <= 24, `${state}: 좁은 화면 글은 24자 안(${(text.narrow ?? text.wide).length}자)`);
  }
  // '이렇게 바꿀게요' 카드가 떠 있으면 다음 할 일은 바꾸기 · 그대로 두기 — 방향 정리 끝 · 계획서 뒤 모두(2026-12-01 사장님)
  assert.equal(pick({ directionShown: true, confirming: true } as Partial<typeof base>), "confirm-change");
  assert.equal(pick({ directionShown: true, documents: true, editable: true, confirming: true } as Partial<typeof base>), "confirm-change");
  assert.match(composerPlaceholder("confirm-change", true), /변경.*그대로 두기/);
  // 바꿀 값 없이 '방향 다시 정리'만 묻는 카드는 단추가 다시 정리하기 · 그대로 두기 — 안내 글도 같은 이름으로
  assert.equal(pick({ directionShown: true, confirming: true, rethinkOnly: true } as Partial<typeof base>), "confirm-rethink");
  assert.match(composerPlaceholder("confirm-rethink", true), /다시 정리하기.*그대로 두기/);
  // 보낸 말에 답을 쓰는 중에는 '계획서를 만들어 보세요'가 아니라 기다림 안내(2026-12-01 점검)
  assert.equal(pick({ directionShown: true, replying: true } as Partial<typeof base>), "replying");
  // 모든 조합(2^12)을 돌려 상태 규칙이 어긋나지 않는지 — 경우의 수를 사람이 고르지 않는다
  const keys = ["hasPlan", "question", "waitingQuestion", "designing", "directionShown", "writing", "documents", "paid", "unpaid", "planPane", "editable", "confirming", "replying"] as const;
  for (let mask = 0; mask < 1 << keys.length; mask++) {
    const input = { ...base, missing: 0, ...Object.fromEntries(keys.map((key, index) => [key, !!(mask & 1 << index)])) } as typeof base & { confirming: boolean };
    const state = composerState(input);
    const label = JSON.stringify(input);
    if (!input.hasPlan) { assert.equal(state, "first", label); continue; }
    if (input.writing) { assert.equal(state, "writing", label); continue; }
    if ((input as { replying?: boolean }).replying) { assert.equal(state, "replying", label); continue; }
    if (input.confirming) { assert.equal(state, "confirm-change", `${label}: 바꾸기 카드가 있으면 늘 그 안내`); continue; }
    assert.notEqual(state, "confirm-change", label);
    if (input.documents) assert.ok(state !== "designed" && state !== "designing" || input.designing && !input.waitingQuestion && !input.question, `${label}: 계획서가 있는데 '방향 정리' 안내`);
    if (state === "done") assert.ok(input.documents, `${label}: 계획서가 없는데 '완성'`);
    if (state) assert.ok(COMPOSER_PLACEHOLDERS[state], label);
  }
}

async function rendered() {
  // CSS 모듈은 이름을 그대로 돌려준다(business-intake-ui 시험과 같은 방식)
  const require = createRequire(import.meta.url);
  const { readFileSync } = await import("node:fs");
  const classes = (file: string) => Object.fromEntries([...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map(match => [match[1], match[1]]));
  const cssClasses = { ...classes("../app/plan/chat/intake.module.css"), ...classes("../app/plan/chat/intake-ui/resource-panel.module.css"), ...classes("../components/workspace-theme.module.css") };
  require.extensions[".css"] = module => { module.exports = cssClasses; };
// 4) 실제 대화 칸(ConversationHistory)으로 — '메이플' 첫 말 → AI 한마디 → 잡아 본 사업 → 다음 말, 도착 순서를 바꿔도 같은 화면
{
  const { ConversationHistory, FIRST_USER, FIRST_REPLY } = await import("../app/plan/chat/intake-ui/IntakePanels");
  const base = fixture();
  const at = "2026-11-30T08:36:00.000Z";
  const messages = [
    { id: "u1", role: "user" as const, text: "메이플", at },
    { id: "u1:shaped", role: "assistant" as const, text: "적어 주신 말로 이런 사업을 잡아 봤어요: 메이플스토리 초보자 1:1 온라인 육성 코칭. 다르면 눌러서 고칠 수 있어요.", at: "2026-11-30T08:36:04.000Z" },
    { id: "a2", role: "assistant" as const, text: "주로 누가 이용하나요?", at: "2026-11-30T08:36:05.000Z" },
  ];
  const snapshot = (count: number): IntakeSnapshot => ({ ...base, intake: { ...base.intake, answers: { ...base.intake.answers, business: { status: "answered", value: "메이플", messageId: "u1" } as never } }, coach: { ...base.coach, messages: messages.slice(0, count) } });
  const items = (withComment: boolean): Array<TimelineEntry<ReactNode>> => [
    ...(withComment ? [{ key: "live", place: { kind: "local" as const, after: FIRST_USER }, value: <p data-live>AI 한마디</p> }] : []),
    { key: "understood", place: { kind: "local", after: FIRST_REPLY }, value: <p data-understood>알아들은 줄</p> },
    { key: "current", place: { kind: "end", rank: 18 }, value: <div data-current>지금 질문</div> },
  ];
  const order = (html: string) => ["메이플</p>", "data-live", "이렇게 잡아 봤어요", "data-understood", "주로 누가 이용하나요", "data-current"].map(mark => html.indexOf(mark));
  // 한마디가 먼저 흐르고 저장된 말이 하나씩 도착하는 모든 단계에서 순서가 같은 방향
  for (let count = 1; count <= messages.length; count++) {
    for (const withComment of [true, false]) {
      const positions = order(renderToStaticMarkup(<ConversationHistory snapshot={snapshot(count)} onEdit={() => {}} items={items(withComment)} />)).filter(position => position >= 0);
      assert.deepEqual(positions, [...positions].sort((a, b) => a - b), `저장된 말 ${count}개 · 한마디 ${withComment ? "있음" : "없음"}: 첫 말 → 한마디 → 잡아 본 사업 → 알아들은 줄 → 질문 → 지금 차례`);
    }
  }
  const full = renderToStaticMarkup(<ConversationHistory snapshot={snapshot(3)} onEdit={() => {}} items={items(true)} />);
  assert.ok(full.indexOf("data-current") > full.indexOf("</div>", full.indexOf("지금까지의 대화")), "지금 차례는 대화 기록 밖 맨 끝");

  // 계획서 뒤 화면 전용 줄(대화로 고치기) 다음에 새 답이 저장돼도 그 아래로 — 위로 끼어들지 않는다
  const edit: TimelineEntry<ReactNode> = { key: "edit", place: { kind: "local", after: "a2", at: Date.now() }, value: <section data-edit>대화로 고치기</section> };
  const later = { ...snapshot(3), coach: { ...base.coach, messages: [...messages, { id: "u3", role: "user" as const, text: "가격도 궁금해요", at: "2026-11-30T08:40:00.000Z" }, { id: "a3", role: "assistant" as const, text: "가격은 한 시간 3만원이에요.", at: "2026-11-30T08:40:02.000Z" }] } };
  const html = renderToStaticMarkup(<ConversationHistory snapshot={later} onEdit={() => {}} items={[edit]} />);
  assert.ok(html.indexOf("주로 누가 이용하나요") < html.indexOf("data-edit") && html.indexOf("data-edit") < html.indexOf("가격도 궁금해요") && html.indexOf("가격도 궁금해요") < html.indexOf("한 시간 3만원"), "고치기 카드 뒤에 온 대화는 카드 아래");
}

// 6) 사업 방향 결과 뒤 대화(2026-12-01 사장님: "채팅 다시 치면 기존 내용들 다 사라지고… 그대로 채팅이 이어져야") —
//    결과 카드는 정리를 마친 자리에 남고, 그 뒤 묻는 말 · 답 · '바꾸기' 확인은 카드 아래로. 묻는 말에는 '전체 내용 보기' 접기 없이 답이 다 보인다
{
  const { ConversationHistory } = await import("../app/plan/chat/intake-ui/IntakePanels");
  const base = fixture();
  const messages = [
    { id: "q1", role: "user" as const, text: "아파트 단지 앞 수제 도시락 가게", at: "2026-12-01T01:00:00.000Z" },
    { id: "q2", role: "user" as const, text: "일주일에 몇 시간 쓸 수 있나요?: 10시간", at: "2026-12-01T01:01:00.000Z" },
    { id: "u3", role: "user" as const, text: "이게 최선이야?", at: "2026-12-01T01:05:00.000Z" },
    { id: "u3job:reply", role: "assistant" as const, text: "지금 카드는 주 10시간 조건 안에서 가장 작게 시작하는 길이에요. ".repeat(8).trim(), at: "2026-12-01T01:05:09.000Z" },
  ];
  const answers = { business: { status: "answered", value: "도시락", messageId: "q1" }, hoursPerWeek: { status: "answered", value: 10, messageId: "q2" } };
  const snapshot = (madeAt?: string): IntakeSnapshot => ({ ...base, intake: { ...base.intake, answers: answers as never }, coach: { ...base.coach, messages, ...(madeAt ? { design: { madeAt } as never } : {}) } });
  for (const madeAt of ["2026-12-01T01:02:00.000Z", undefined]) {
    const shown = snapshot(madeAt);
    const place = designResultPlace(shown);
    assert.equal(place.kind, "local", `결과 카드는 대화 끝이 아니라 정리한 자리(${madeAt ? "정리 시각" : "예전 기록: 마지막 답 뒤"})`);
    const html = renderToStaticMarkup(<ConversationHistory snapshot={shown} onEdit={() => {}} items={[
      { key: "current", place, value: <section data-result>사업 방향 결과 · 사업계획서 만들기</section> },
      { key: "edit-confirm", place: { kind: "end", rank: 19 }, value: <div data-confirm>이렇게 바꿀게요</div> },
    ]} />);
    const [answer, result, asked, reply, confirm] = ["10시간", "data-result", "이게 최선이야?", "가장 작게 시작하는 길", "data-confirm"].map(mark => html.indexOf(mark));
    assert.ok(answer < result && result < asked && asked < reply && reply < confirm, `마지막 답 → 결과 카드 → 묻는 말 → 답 → 바꾸기 확인 (${madeAt ?? "legacy"})`);
    assert.ok(!html.includes("전체 내용 보기") && html.split("가장 작게 시작하는 길").length - 1 === 8, "AI 답은 접지 않고 다 보인다");
  }
  // 답과 함께 적은 말('<답 번호>:context')은 그 답의 일부 — 예전 기록에서 카드가 그 앞에 끼지 않는다
  const withContext = { ...snapshot(), coach: { ...base.coach, messages: [messages[0], messages[1], { id: "q2:context", role: "user" as const, text: "한 10시간쯤", at: messages[1].at }, ...messages.slice(2)] } };
  assert.deepEqual(designResultPlace(withContext), { kind: "local", after: "q2:context", rank: 0 });
  // 답한 질문이 하나도 없으면(이상한 기록) 예전처럼 끝
  assert.equal(designResultPlace({ ...snapshot(), intake: { ...base.intake, answers: {} } }).kind, "end");
}

}

void rendered().then(() => console.log("chat timeline ok")).catch(error => { console.error(error); process.exitCode = 1; });
