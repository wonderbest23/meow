import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 대화 상대 프로필 3칸(한 일 · 예약한 작업 · 기억) 규칙 — 실제 AI 0 · 운영 DB 0. 근거: 저장소 밖 명세 10 의 12-2(캡처 12-2-a ~ 12-2-f) · 04 의 4절 · 14 의 10-L085.
 *   a) 들어가는 길    머리줄 가운데(로고 · 이름) → 프로필. 운영자 + (기억 또는 예약 스위치)일 때만(둘 다 꺼짐 = 기본 = 링크 없음 · 404). 들어오면 첫 칸(한 일)
 *   b) 예약 줄 글     '매일 오전 7:24 · 9시간 뒤 실행' 꼴(실측) — 'a h:mm' · 남은 때는 반올림 시간 · 30분 안은 분 · 24시간 넘게는 일(대입) · 멈춤이면 하는 때만
 *   c) 묶음           초안은 없다 · '반복' · '한 번'(대입) 묶음 · 이모지(AI 가 고른 것 · 없으면 ⏰) · 만든 차례 · '추천' 3개(이미 있는 이름은 뺀다)
 *   d) 고치기         ⋮ 메뉴는 두 줄(고치기 · 멈추기/다시 켜기 — 지우기 없음) · 고치기 = 대화로(?schedule-edit=) → AI 가 먼저 말풍선 둘 · 손님 말풍선 없음 · 주소에서 지운다 · 남의 번호면 아무것도 없다
 *   e) 바꿔 넣기      고치기 초안(replaces) = 같은 이름 그대로 · 확정할 때 옛 예약을 지운다 · 없는 이름이면 거절 · 확정 전에는 둘 다(옛 것은 그대로 돈다)
 *   f) 실측 값        CSS = lib/talk/profile-measured.json · AI 를 부르지 않는다
 *   g) 빈칸 없음      + · 추천 + · 공유 · 로고 ✎ · 달력 · 기억 ✎ · 한 일 목록이 다 있고 각각 기존 길로 간다(입력창 초안 ?ask= · 내 설정 · PATCH · 활동 기록) — 2026-12-05 사장님 '비워 두지 않는다' 
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

async function main() {
  const view = await import("../lib/talk/profile-view");
  const { talkProfileOn } = await import("../lib/talk/profile-server");
  const { takeTalkOpen } = await import("../lib/talk/explore-start");
  const { aiBubbles } = await import("../lib/talk/bubbles");
  const { memoryScheduleStore } = await import("../lib/schedule/store");
  const { draftSchedule, confirmScheduledAction, scheduledActions, scheduleEmoji } = await import("../lib/schedule/service");
  const { TALK_ASKS } = await import("../lib/talk/asks");
  const { runTalkAction } = await import("../lib/schedule/actions");
  const { SCHEDULE_TOOLS } = await import("../lib/schedule/tool");
  const M = JSON.parse(read("lib/talk/profile-measured.json"));
  const OWNER = "owner-profile-1";
  // 2026-12-04(금) 22:32 한국 시간 = 13:32Z (참고 앱 캡처 12-2-b 를 찍은 때)
  const AT_2232 = new Date("2026-12-04T13:32:00Z");

  await rule("a) 들어가는 길 — 운영자 + (기억 또는 예약 스위치)일 때만 · 머리줄 가운데가 링크 · 첫 칸은 한 일", () => {
    assert.equal(talkProfileOn({ operator: false }, { TALK_MEMORY_ENABLED: "1", TALK_SCHEDULE_ENABLED: "1" }), null, "손님에게는 없다");
    assert.equal(talkProfileOn({ operator: true }, {}), null, "둘 다 꺼짐(기본)이면 없다");
    assert.deepEqual(talkProfileOn({ operator: true }, { TALK_MEMORY_ENABLED: "1" }), { memory: true, schedule: false });
    assert.deepEqual(talkProfileOn({ operator: true }, { TALK_SCHEDULE_ENABLED: "1" }), { memory: false, schedule: true });
    assert.equal(talkProfileOn({ operator: true }, { TALK_MEMORY_ENABLED: "true" }), null, "\"1\" 만 켠다");
    assert.match(code("app/plan/talk/TalkFrame.tsx"), /profile \? <Link href=\{TALK_PROFILE_HREF\}/, "가운데 로고 · 이름 → 프로필(실측 12-2 들어가는 길)");
    assert.match(code("app/plan/talk/page.tsx"), /TalkProfileProvider on=\{Boolean\(talkProfileOn\(\{ operator: gate\.operator \}\)\)\}/, "켜짐은 서버가 정한다");
    for (const page of ["app/plan/talk/profile/page.tsx", "app/plan/talk/profile/schedule/[id]/page.tsx"]) {
      const source = code(page);
      assert.match(source, /talkPageGate\(\)/, `${page}: 자율 채팅 문`); assert.match(source, /talkProfileOn\(\{ operator: gate\.operator \}\)/, `${page}: 운영자 + 스위치`); assert.match(source, /notFound\(\)/, `${page}: 아니면 404`);
    }
    assert.match(code("app/plan/talk/profile/schedule/[id]/page.tsx"), /!on\?\.schedule/, "예약 상세는 예약 스위치까지");
    assert.equal(M.entry.firstTab, "done"); assert.equal(view.profileTab(undefined), "done", "들어오면 첫 칸(한 일) — 캡처 12-2-a");
    assert.equal(view.profileTab("memory"), "memory"); assert.equal(view.profileTab("toString"), "done"); assert.equal(view.profileTab(["memory"]), "done");
    assert.equal(view.profileHref("scheduled"), "/plan/talk/profile?tab=scheduled"); assert.equal(view.profileHref("done"), "/plan/talk/profile");
    assert.match(code("app/plan/talk/profile/memory/[path]/page.tsx"), /href=\{profileHref\("memory"\)\}/, "기억 상세 ← = 기억 칸");
    assert.match(code("app/plan/talk/profile/schedule/[id]/page.tsx"), /href=\{profileHref\("scheduled"\)\}/, "예약 상세 ← = 예약 칸");
  });

  await rule("b) 예약 줄 — '매일 오전 7:24 · 9시간 뒤 실행' 꼴 · 반올림 시간 · 30분 안은 분 · 하루 넘게는 일 · 멈춤은 하는 때만", () => {
    assert.equal(view.profileClock("07:24"), "오전 7:24"); assert.equal(view.profileClock("00:05"), "오전 12:05"); assert.equal(view.profileClock("12:00"), "오후 12:00"); assert.equal(view.profileClock("21:30"), "오후 9:30");
    assert.equal(view.profileRuleLine({ freq: "daily", at: "07:24", tz: "Asia/Seoul" }), "매일 오전 7:24");
    assert.equal(view.profileRuleLine({ freq: "weekly", days: [1, 3], at: "09:00", tz: "Asia/Seoul" }), "매주 월 · 수 오전 9:00");
    assert.equal(view.profileRuleLine({ freq: "monthly", monthday: 20, at: "15:00", tz: "Asia/Seoul" }), "매달 20일 오후 3:00");
    assert.equal(view.profileRuleLine({ freq: "once", at: "15:00", tz: "Asia/Seoul" }), null, "한 번만은 profileOnceLine");
    assert.equal(view.profileOnceLine({ freq: "once", at: "15:00", tz: "Asia/Seoul" }, "2026-12-06T06:00:00Z"), "12월 6일 오후 3:00", "한국 시각 날짜");
    assert.equal(view.profileOnceLine({ freq: "once", at: "15:00", tz: "Asia/Seoul" }, null), "한 번 · 오후 3:00", "이미 지난 한 번");
    const now = AT_2232.getTime(), next = "2026-12-04T22:24:00Z"; // 다음 날 7:24 한국 = 8시간 52분 뒤
    assert.equal(view.profileUntil(next, now), "9시간 뒤 실행", "실측: 22:32 에 본 7:24 → 9시간");
    assert.equal(view.profileUntil(new Date(now + 40 * 60_000).toISOString(), now), "1시간 뒤 실행", "40분 → 반올림 1");
    assert.equal(view.profileUntil(new Date(now + 20 * 60_000).toISOString(), now), "20분 뒤 실행", "30분 안은 분(대입)");
    assert.equal(view.profileUntil(new Date(now + 20_000).toISOString(), now), "1분 뒤 실행", "0분이라 쓰지 않는다");
    assert.equal(view.profileUntil(new Date(now + 23.4 * 3_600_000).toISOString(), now), "23시간 뒤 실행");
    assert.equal(view.profileUntil(new Date(now + 30 * 3_600_000).toISOString(), now), "1일 뒤 실행", "24시간 넘게는 일(대입)");
    assert.equal(view.profileUntil(new Date(now + 60 * 3_600_000).toISOString(), now), "3일 뒤 실행");
    assert.equal(view.profileUntil(new Date(now - 60_000).toISOString(), now), null, "지난 시각은 쓰지 않는다");
    assert.equal(view.profileUntil(null, now), null);
    assert.equal(view.profileScheduleLine({ when: "매일 오전 7:24", on: true, nextRunAt: next }, now), "매일 오전 7:24 · 9시간 뒤 실행");
    assert.equal(view.profileScheduleLine({ when: "매일 오전 7:24", on: false, nextRunAt: null }, now), "매일 오전 7:24", "멈춘 예약은 하는 때만");
  });

  await rule("c) 목록 — 초안은 없다 · '반복'(켜짐 · 멈춤) · '한 번' 묶음 · 이모지 · 만든 차례 · 남의 예약 없음 · 추천 3개", async () => {
    const store = memoryScheduleStore();
    const base = { ownerHash: OWNER, planId: null, autonomy: "ask_irreversible" as const, now: AT_2232 };
    const a = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "07:24" }, emoji: "☀️" });
    const b = await draftSchedule(store, { ...base, name: "주간 매출", task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" } });
    await draftSchedule(store, { ...base, name: "한 번 확인", task: "확인해 줘", rule: { freq: "once", at: "15:00" }, emoji: "두 글자" });
    await draftSchedule(store, { ...base, name: "초안만", task: "아직", rule: { freq: "daily", at: "08:00" } });
    await draftSchedule(store, { ...base, ownerHash: "someone-else", name: "남의 것", task: "남", rule: { freq: "daily", at: "08:00" } });
    assert.ok(a.ok && b.ok);
    const input = { now: AT_2232, autonomy: "ask_irreversible" as const, route: null };
    for (const name of ["아침 브리핑", "주간 매출", "한 번 확인"]) assert.ok((await confirmScheduledAction(store, OWNER, { name }, input)).ok);
    const paused = await runTalkAction({ kind: "toggle_scheduled_action", payload: { id: b.ok ? b.entry.schedule.id : "", paused: true } }, { ownerHash: OWNER, now: AT_2232, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => { throw new Error("no offers"); }, confirmInput: async () => ({ autonomy: "ask_irreversible", route: null }) });
    assert.equal(paused.status, 200, "목록 스위치 = toggle_scheduled_action(번호 · paused)");
    const list = view.profileSchedules(await store.entries(OWNER));
    assert.deepEqual(list.map((item) => [item.name, item.on, item.group, item.emoji]), [["아침 브리핑", true, "repeat", "☀️"], ["주간 매출", false, "repeat", "⏰"], ["한 번 확인", true, "once", "⏰"]], "초안 없음 · 반복 · 한 번 · 글자 이모지는 버리고 ⏰");
    assert.deepEqual(list.slice(0, 2).map((item) => item.when), ["매일 오전 7:24", "매주 월 오전 9:00"]);
    assert.match(list[2].when, /^12월 \d{1,2}일 오후 3:00$/, "한 번 = 다음 실행 날짜");
    assert.equal(view.profileScheduleLine(list[0], AT_2232.getTime()), "매일 오전 7:24 · 9시간 뒤 실행");
    const source = code("app/plan/talk/profile/ProfileTabs.tsx");
    assert.match(source, /kind: "toggle_scheduled_action", payload: \{ id, paused \}/, "스위치는 기존 동작 길(/api/talk/actions) 그대로");
    assert.match(source, /role="switch" aria-checked=\{item\.on\}/);
    assert.match(source, /\["repeat", "반복"\], \["once", "한 번"\]/, "묶음 반복 · 한 번");
    assert.match(source, /data-profile-schedule-group="recommend">추천</, "추천 묶음");
    assert.equal(view.PROFILE_RECOMMENDED.length, 3, "추천 3개(실측)");
    for (const item of view.PROFILE_RECOMMENDED) assert.ok(TALK_ASKS[item.ask].length > 5 && /매(일|주|달)/.test(TALK_ASKS[item.ask]), `${item.name}: + = 예약 문장 초안`);
    assert.match(source, /PROFILE_RECOMMENDED\.filter\(\(item\) => !taken\.has\(item\.name\)\)/, "이미 예약한 이름은 추천에서 뺀다");
    assert.equal(scheduleEmoji("📰"), "📰"); assert.equal(scheduleEmoji("x"), null); assert.equal(scheduleEmoji("📰📊"), null, "이모지 하나만");
  });

  await rule("d) 고치기 — 메뉴 두 줄(지우기 없음) · 대화로 · AI 먼저 말풍선 둘 · 손님 말풍선 없음 · 주소에서 지움 · 모양이 틀린 번호는 무시", async () => {
    const more = code("app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx");
    assert.deepEqual([...more.matchAll(/data-profile-schedule-menu-item=(?:"(\w+)"|\{paused \? "(\w+)" : "(\w+)"\})/g)].map((hit) => hit.slice(1).filter(Boolean).join("|")), ["edit", "resume|pause"], "⋮ 메뉴 = 고치기 · 멈추기(멈춘 예약이면 다시 켜기 — 대입)(캡처 12-2-d)");
    assert.match(more, /payload: \{ id, paused: !paused \}/, "둘째 줄은 멈춤 ↔ 다시 켜기");
    assert.ok(!/delete_scheduled_action|지우기|삭제/.test(more), "지우기 줄 없음(실측)");
    assert.match(more, /router\.replace\(scheduleEditHref\(id\)\)/, "고치기 = 화면을 닫고 대화로(폼 없음)");
    const replaced: string[] = [];
    const win = { location: { pathname: "/plan/talk", search: "?schedule-edit=abc-123&planId=p1", hash: "" }, history: { replaceState: (_: unknown, __: string, url: string) => { replaced.push(url); } } };
    const opened = takeTalkOpen(win);
    assert.equal(opened.scheduleEdit, "abc-123"); assert.equal(opened.draft, null, "입력창 초안이 아니다(AI 가 먼저 말한다)");
    assert.deepEqual(replaced, ["/plan/talk?planId=p1"], "주소에서 지운다(새로 고침 · 뒤로 가기로 두 번 넣지 않게)");
    const bad = takeTalkOpen({ ...win, location: { ...win.location, search: "?schedule-edit=<script>" } });
    assert.equal(bad.scheduleEdit, undefined, "모양이 틀린 번호는 버린다");
    const text = view.scheduleEditText({ name: "아침 브리핑", task: "오늘 할 일 정리해 줘", line: "매일 오전 7시 24분" });
    const bubbles = aiBubbles(text);
    assert.equal(bubbles.length, M.edit.bubbles, "말풍선 둘(캡처 12-2-f)");
    assert.match(bubbles[0], /‘아침 브리핑’은 매일 오전 7시 24분에 ‘오늘 할 일 정리해 줘’/, "① 지금 설정(이름 · 하는 때 · 할 일 — 서버 값)");
    assert.match(bubbles[1], /시간/); assert.match(bubbles[1], /말로/, "② 말로 바꿔 달라");
    // 화면 쪽 — 서버 값으로만 · AI 말(assistant)만 · 못 읽으면 아무것도 넣지 않는다
    const { scheduleEditMessage } = await import("../app/plan/talk/talk-profile");
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (url: string) => (String(url).includes("id=ok-1") ? new Response(JSON.stringify({ action: { name: "아침 브리핑", task: "오늘 할 일 정리해 줘", line: "매일 오전 7시 24분" } }), { status: 200 }) : new Response(JSON.stringify({ error: { code: "SCHEDULE_NOT_FOUND" } }), { status: 404 }))) as typeof fetch;
      const message = await scheduleEditMessage("ok-1", { uid: () => "m1", now: () => 5 });
      assert.equal(message?.role, "assistant", "손님 말풍선 없이 AI 말"); assert.equal(message?.text, text);
      assert.equal(await scheduleEditMessage("other-1", { uid: () => "m2", now: () => 6 }), null, "남의 · 없는 예약이면 아무것도 없다");
    } finally { globalThis.fetch = realFetch; }
    // AI 먼저 말이 대화의 첫 말이어도 AI 에게 간다(앞의 AI 말을 버리면 '매일 오전 8시로 해 줘'가 어느 예약인지 모른다 — 미리보기에서 새 예약이 생겼다)
    const { talkMessages, TALK_OPENED_BY_APP } = await import("../lib/talk/engine");
    const sent = talkMessages({ message: "매일 오전 8시에 해 줘", history: [{ role: "assistant", text }], state: "" });
    assert.deepEqual(sent.slice(0, 2).map((turn) => [turn.role, typeof turn.content === "string" ? turn.content : ""]), [["user", TALK_OPENED_BY_APP], ["assistant", text]], "먼저 말이 AI 기록에 남는다");
    const talk = code("app/plan/talk/Talk.tsx");
    assert.match(talk, /if \(opened\.scheduleEdit\) setEditSchedule\(opened\.scheduleEdit\)/);
    assert.match(talk, /useScheduleEditOpen\(ready, editSchedule, addEdit, uid\)/, "대화가 준비된 뒤 한 번");
    assert.match(talk, /pushServerTalk\(plan\.current, \{ messages: \[message\] \}\)/, "서버 기록에도 남는다");
  });

  await rule("e) 바꿔 넣기 — 고치기 초안은 같은 이름 · 확정해야 옛 예약이 지워진다 · 없는 이름은 거절 · 도구 설명의 안전 문장은 그대로", async () => {
    const store = memoryScheduleStore();
    const base = { ownerHash: OWNER, planId: null, autonomy: "ask_irreversible" as const, now: AT_2232 };
    const input = { now: AT_2232, autonomy: "ask_irreversible" as const, route: null };
    const first = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "07:24" } });
    assert.ok(first.ok); await confirmScheduledAction(store, OWNER, { id: first.ok ? first.entry.schedule.id : "" }, input);
    const plain = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "다른 일", rule: { freq: "daily", at: "09:00" } });
    assert.ok(plain.ok && plain.entry.playbook.name === "아침 브리핑 2", "replaces 없이 같은 이름이면 지금처럼 ' 2'");
    const missing = await draftSchedule(store, { ...base, name: "저녁", task: "정리", rule: { freq: "daily", at: "20:00" }, replaces: "없는 예약" });
    assert.ok(!missing.ok && /no confirmed schedule/.test(missing.why), "없는 이름이면 거절");
    const edit = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일과 날씨 정리해 줘", rule: { freq: "daily", at: "08:00" }, replaces: "아침 브리핑" });
    assert.ok(edit.ok && edit.entry.playbook.name === "아침 브리핑", "고치기 초안은 같은 이름 그대로");
    let list = await scheduledActions(store, OWNER);
    assert.deepEqual(list.active.map((item) => item.line), ["매일 오전 7시 24분"], "확정 전에는 옛 예약 그대로(초안은 목록에 없다)");
    assert.ok(edit.ok && (await confirmScheduledAction(store, OWNER, { id: edit.entry.schedule.id }, input)).ok);
    list = await scheduledActions(store, OWNER);
    assert.deepEqual(list.active.map((item) => [item.name, item.line, item.task]), [["아침 브리핑", "매일 오전 8시", "오늘 할 일과 날씨 정리해 줘"]], "확정하면 옛 예약은 지워지고 새 것 하나");
    const again = await confirmScheduledAction(store, OWNER, { id: edit.ok ? edit.entry.schedule.id : "" }, input);
    assert.ok(again.ok, "두 번 눌러도 한 번"); assert.equal((await scheduledActions(store, OWNER)).active.length, 1);
    const tool = SCHEDULE_TOOLS[0];
    const props = (tool.input_schema as { properties: Record<string, unknown>; required: string[] });
    assert.ok("replaces" in props.properties && !props.required.includes("replaces"), "replaces 는 고칠 때만(필수 아님)");
    for (const sentence of ["You cannot confirm, pause or delete schedules: the founder confirms by tapping the card, and nothing runs before that.", "Never say it is already scheduled."]) assert.ok(tool.description.includes(sentence), `안전 문장 그대로: ${sentence}`);
    assert.match(code("lib/schedule/store-supabase.ts"), /typeof body\.replaces === "string" \? \{ replaces: body\.replaces \}/, "DB 에서 읽을 때도 replaces 를 잃지 않는다");
  });

  await rule("f) 실측 값 = lib/talk/profile-measured.json(대입 값 포함) · AI 를 부르지 않는다", () => {
    const css = read("app/plan/talk/profile/tabs.module.css").toLowerCase();
    const body = (selector: string) => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, `${selector} 규칙이 없다`); return css.slice(at, css.indexOf("}", at)); };
    const has = (selector: string, ...parts: string[]) => { const text = body(selector); for (const part of parts) assert.ok(text.includes(part.toLowerCase()), `${selector} 에 '${part}' 가 없다`); };
    const D = M.done, S = M.scheduled, T = M.detail, U = M.menu;
    has(".doneart", `width: ${D.artWidth}px`, `height: ${D.artHeight}px`);
    has(".donetitle", `font-size: ${D.titleSize}px`, `color: ${D.titleColor}`, `line-height: ${D.titleLine}px`, `margin: ${D.artToTitle}px 0 0`);
    has(".donetext", `font-size: ${D.textSize}px`, `color: ${D.textColor}`, `line-height: ${D.textLine}px`, `margin: ${D.titleToText}px 0 0`);
    has(".donebutton", `min-width: ${D.buttonWidth}px`, `height: ${D.button}px`, `margin-top: ${D.textToButton}px`, `background: ${D.buttonColor}`, `font-size: ${D.buttonText}px`);
    assert.equal(218 + 97, D.artTopFromTop, "그림 위끝 = 묶음 제목 끝(218) + 97");
    has(".label", `font-size: ${S.labelSize}px`, `color: ${S.labelColor}`, "margin: 9px 0 0", "line-height: 20px");
    assert.equal(218 + 9 + 10, S.labelCenterFromTop, "라벨 가운데 237"); assert.equal(218 + 9 + 20 + 9, S.cardTopFromTop, "첫 카드 위끝 256");
    has(".cards", "gap: 12px", "margin: 9px 0 0", "minmax(0, 1fr)");
    has(".card", `min-height: ${S.cardHeight}px`, `padding: 14px 84px 16px ${S.cardPadLeft}px`, `border-radius: ${S.cardRadius}px`, `background: ${S.card}`);
    has(".name", `font-size: ${S.nameSize}px`, "font-weight: 700", "line-height: 23px", "white-space: nowrap");
    has(".line", `font-size: ${S.lineSize}px`, `color: ${S.lineColor}`, "line-height: 20px", "margin-top: 3px");
    assert.equal(14 + 23 / 2, S.nameCenterInCard, "이름 가운데 25.5"); assert.equal(14 + 23 + 3 + 10, S.lineCenterInCard, "둘째 줄 가운데 50"); assert.equal(14 + 23 + 3 + 20 + 16, S.cardHeight, "카드 76");
    has(".switch", `width: ${S.switchWidth}px`, `height: ${S.switchHeight}px`, `top: ${S.switchTop}px`, `right: ${S.switchRight}px`, `padding: ${S.knobInset}px`, `background: ${S.switchOff}`);
    has('.switch[aria-checked="true"]', `background: ${S.switchOn}`);
    has(".switch > span", `width: ${S.knob}px`, `height: ${S.knob}px`, `background: ${S.knobColor}`);
    assert.equal(S.knobInset + S.knob + (S.switchWidth - S.knob - S.knobInset * 2) + S.knobInset, S.switchWidth);
    has(".title", `font-size: ${T.titleSize}px`, "font-weight: 700");
    has(".more", `width: ${T.more}px`, `height: ${T.more}px`, "right: 0");
    has(".box", "margin: 20px 8px 0", `padding: ${T.cardPadTop}px ${T.cardPadLeft}px ${T.cardPadBottom}px`, `border: 1px solid ${T.cardBorder}`, `border-radius: ${T.cardRadius}px`);
    assert.equal(44 + 20, T.cardTopFromTop, "상세 카드 위끝 64 = 머리 44 + 20"); assert.equal(16 + 8, T.cardSide, "좌우 24 = 바깥 16 + 8");
    has(".boxlabel", `font-size: ${T.labelSize}px`, "font-weight: 700", `line-height: ${T.labelLine}px`);
    has(".boxvalue", `font-size: ${T.valueSize}px`, `color: ${T.valueColor}`, `line-height: ${T.valueLine}px`, `margin: ${T.labelToValue}px 0 0`);
    has(".boxvalue + .boxlabel", `margin-top: ${T.valueToLabel}px`);
    has(".menu", `top: ${U.topFromTop}px`, `right: ${U.right - 16}px`, `width: ${U.width}px`, `padding: ${U.padY}px 0`, `border-radius: ${U.radius}px`, `background: ${U.background}`);
    has(".menu button", `height: ${U.row}px`, `padding: 0 0 0 ${U.padLeft}px`, `color: ${U.textColor}`, `font-size: ${U.textSize}px`);
    // AI 를 부르지 않는다 — 화면은 저장소 · 기존 동작 길만
    for (const file of ["lib/talk/profile-view.ts", "lib/talk/profile-server.ts", "app/plan/talk/talk-profile.tsx", "app/plan/talk/profile/ProfileTabs.tsx", "app/plan/talk/profile/TalkProfile.tsx", "app/plan/talk/profile/page.tsx", "app/plan/talk/profile/schedule/[id]/page.tsx", "app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx", "app/plan/talk/profile/memory/[path]/MemoryEdit.tsx"]) {
      assert.ok(!/talkModelCall|runTalkTurn|\/api\/talk"|anthropic/i.test(code(file)), `${file}: AI 를 부른다`);
    }
    const imports = read("lib/talk/profile-view.ts").match(/^import .*$/gm) ?? [];
    assert.deepEqual(imports.map((line) => line.replace(/^.*from /, "")), ['"../schedule/rule";', '"./asks";'], "화면 글 모듈은 순수 모듈만 가져온다(브라우저 묶음에 서버 코드가 들어가지 않게)");
    const R = M.recommend;
    has(".rec", `min-height: ${R.cardHeight}px`); has(".rectext", `color: ${R.textColor}`, `font-size: ${R.textSize}px`, "-webkit-line-clamp: 2"); has(".recplus", `color: ${R.plusColor}`);
    assert.equal(15.5 + 23 + 3 + 19.5 + 20, R.cardHeight, "추천 81"); assert.equal(15.5 + 23 + 3 + 19.5 * 2 + 20, 100.5, "두 줄 ≈ 100");
    has(".tool", `width: ${M.header.tool}px`, `height: ${M.header.tool}px`, `color: ${M.header.createColor}`);
    has(".pen", `width: ${M.header.pen}px`, `height: ${M.header.pen}px`); has(".share[class]", `right: ${M.header.shareRight}px`);
  });

  await rule("g) 빈칸 없음 — + · 추천 + · 공유 · 로고 ✎ · 달력 · 기억 ✎ · 한 일 목록 · 기억 빈 화면이 다 있고 기존 길로 간다", () => {
    const profile = code("app/plan/talk/profile/TalkProfile.tsx");
    assert.match(profile, /href=\{profileRecommendHref\(PROFILE_CREATE_ASK\)\}[^>]*data-talk-profile-tool="create"/, "예약 칸 + = 입력창 초안");
    assert.equal(TALK_ASKS[view.PROFILE_CREATE_ASK], "매일 오전 9시에 ", "+ 초안은 예약 문장 앞부분(손님이 마저 말한다)");
    assert.match(profile, /navigator\.share\(\{ title: TALK_PARTNER, url \}\)/, "공유 = 휴대폰 공유 시트"); assert.match(profile, /navigator\.clipboard\.writeText\(url\)/, "없으면 복사");
    assert.match(profile, /href="\/plan\/my"[^>]*data-talk-profile-edit=""/, "로고 ✎ = 내 설정");
    assert.match(profile, /input\.showPicker\(\)/, "달력 = 휴대폰 날짜 고르기"); assert.match(profile, /items\.filter\(\(row\) => kstDay\(row\.at\) === day\)/, "고른 날의 기억만");
    assert.match(profile, /<ProfileDone copy=\{MEMORY_EMPTY\} \/>/, "기억이 없으면 빈 화면(한 일 빈 화면 모양 대입)");
    assert.match(code("app/plan/talk/profile/memory/[path]/MemoryEdit.tsx"), /method: "PATCH"/, "기억 ✎ = 기존 고치기 길(PATCH)");
    const items = view.profileDoneItems([{ id: "act-1", title: "‘아침 브리핑’을 했어요", line: "결과를 대화에 남겼어요", href: "/plan/talk", createdAt: "2026-12-04T22:00:00Z" }]);
    assert.deepEqual(items, [{ id: "act-1", title: "‘아침 브리핑’을 했어요", line: "12월 5일 오전 7:00 · 결과를 대화에 남겼어요", href: "/plan/talk" }], "한 일 = 활동 기록(한국 시각)");
    assert.match(code("app/plan/talk/profile/page.tsx"), /activityServer\(\)\.list\(owner, 30\)\.then\(profileDoneItems\)/, "한 일 자료 = 예약 실행 기록");
    assert.match(code("app/plan/talk/profile/ProfileTabs.tsx"), /if \(items\.length\) return <ul className=\{styles\.cards\} data-profile-done-list="">/, "한 일이 있으면 목록");
    assert.ok(!/실측 대기/.test(read("lib/talk/profile-measured.json")), "값 표에 실측 대기가 없다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\ntalk-profile-tabs: all rules pass");
}

main().catch((error) => { console.error(error); process.exit(1); });
