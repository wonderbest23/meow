import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { orderTimeline, timelineTime, TIMELINE_START, type TimelineEntry } from "../app/plan/chat/intake-ui/timeline";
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

}

void rendered().then(() => console.log("chat timeline ok")).catch(error => { console.error(error); process.exitCode = 1; });
