import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 대화 상대 프로필 3칸(한 일 · 예약한 작업 · 함께한 기록) 규칙 — 실제 AI 0 · 운영 DB 0.
 * 근거: 참고 앱 실측(저장소 밖 명세 10 의 12-2 · 2026-12-06 화면 실측 058 ~ 090). 값은 lib/measured/registry.json 의 profile/* 줄에서 읽는다.
 *   a) 모두에게 열기     로그인한 모든 계정(2026-12-06 사장님 "그냥 다 열어") — 기억 · 예약 스위치 + 손님에게 여는 스위치(wrangler.jsonc 에 켜 둠).
 *                        여는 스위치가 꺼지면 지금처럼 운영자만. 들어가는 길은 ☰ 메뉴 한 줄(머리줄 가운데 링크 없음 — 2026-12-05 사장님)
 *   b) 예약 줄 글        '매일 오전 7:24 · 9시간 뒤 실행' 꼴 · 멈춘 예약은 하는 때만
 *   c) 묶음              켜진 반복 → 켜진 한 번 → 멈춘 예약(실측: 멈추면 아래 묶음으로 옮겨 간다) · 추천 3개
 *   d) ⋮ 메뉴 세 줄      고치기 · 멈추기 ↔ 다시 켜기 · 지우기. 멈추기는 확인 없이 바로(상세에 머문다), 지우기는 확인 창(취소 · 지우기) 뒤에만 · 내 예약만 지운다
 *   e) 고치기는 대화로   손님 말풍선 없이 AI 가 먼저 두 말풍선(지금 설정 → 무엇을 바꿀지 묻기) · 주소에서 지운다
 *   f) 만들기            입력창에 '새 예약을 만들고 싶다'는 문장만 넣는다(보내지 않음)
 *   g) 바꿔 넣기         고치기 초안(replaces) = 같은 이름 · 확정할 때 옛 예약을 지운다
 *   h) 실행 기록         상세 아래 회차 목록(날짜 · 얼마 전) → 회차 하나 = 걸음 기록 + 걸린 시간 한 줄
 *   i) 달력              날짜마다 개수 · 개수 있는 날만 누른다 · 누르면 그날 기억만(전체 날짜 + 개수) · 닫으면 전체
 *   j) 기억 고치기 화면  머리 취소 · 지우기 · 저장 · 지우기는 확인 창 뒤에만 · 내 기억만 지운다
 *   k) 실측 값           CSS 가 실측 표(profile/*) 값 그대로
 *   l) 한 일             날짜 묶음(오늘 · 어제 · 날짜) — 기억 칸과 같은 묶음 줄
 *   m) AI 를 부르지 않는다 · 화면 글은 번역 표(lib/i18n) · 합성 미리보기 전용 실행 길
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const num = (id: string) => mv(id) as number;
/** 동작 길(/api/talk/actions)의 성공 답 — HTTP 상태 번호(참고 앱 값 아님) */
const HTTP_OK = 200;
const list = (id: string) => mv(id) as string[];

async function main() {
  const view = await import("../lib/talk/profile-view");
  const { talkProfileOn } = await import("../lib/talk/profile-server");
  const { scheduleFor, scheduleOpenToAll } = await import("../lib/schedule/config");
  const { talkMemoryFor, talkMemoryGate, MemoryTalkMemoryStore, TalkMemory } = await import("../lib/talk/memory");
  const { talkMemoryServer } = await import("../lib/talk/memory-server");
  const { takeTalkOpen } = await import("../lib/talk/explore-start");
  const { aiBubbles } = await import("../lib/talk/bubbles");
  const { memoryScheduleStore } = await import("../lib/schedule/store");
  const { draftSchedule, confirmScheduledAction, scheduledActions, scheduleEmoji } = await import("../lib/schedule/service");
  const { TALK_ASKS, talkAskHref } = await import("../lib/talk/asks");
  const { runTalkAction } = await import("../lib/schedule/actions");
  const { SCHEDULE_TOOLS } = await import("../lib/schedule/tool");
  const { t } = await import("../lib/i18n");
  const OWNER = "owner-profile-1", OTHER = "owner-profile-2";
  // 2026-12-04(금) 22:32 한국 시간 = 13:32Z (참고 앱 캡처 12-2-b 를 찍은 때)
  const AT_2232 = new Date("2026-12-04T13:32:00Z");
  const ON = { TALK_MEMORY_ENABLED: "1", TALK_SCHEDULE_ENABLED: "1" };
  const OPEN = { ...ON, TALK_MEMORY_OPEN_TO_ALL: "1", TALK_SCHEDULE_OPEN_TO_ALL: "1" };
  const actionDeps = (store: ReturnType<typeof memoryScheduleStore>, ownerHash: string) => ({ ownerHash, now: AT_2232, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => { throw new Error("no offers"); }, confirmInput: async () => ({ autonomy: "ask_irreversible" as const, route: null }) });

  await rule("a) 모두에게 열기 — 여는 스위치가 켜지면 로그인한 손님도 · 꺼지면 운영자만 · 들어가는 길은 ☰ 메뉴 한 줄", () => {
    assert.equal(talkProfileOn({ operator: false }, ON), null, "여는 스위치가 꺼지면 손님에게는 없다(지금과 같음)");
    assert.deepEqual(talkProfileOn({ operator: false }, OPEN), { memory: true, schedule: true }, "켜지면 손님도 세 칸 모두");
    assert.deepEqual(talkProfileOn({ operator: false }, { ...ON, TALK_SCHEDULE_OPEN_TO_ALL: "1" }), { memory: false, schedule: true }, "칸마다 따로 연다");
    assert.equal(talkProfileOn({ operator: false }, { TALK_MEMORY_OPEN_TO_ALL: "1", TALK_SCHEDULE_OPEN_TO_ALL: "1" }), null, "기능 스위치가 꺼져 있으면 여는 스위치만으로는 없다");
    assert.equal(talkProfileOn({ operator: false }, { ...ON, TALK_MEMORY_OPEN_TO_ALL: "true", TALK_SCHEDULE_OPEN_TO_ALL: " 1" }), null, "정확히 \"1\" 만 연다");
    assert.deepEqual(talkProfileOn({ operator: true }, ON), { memory: true, schedule: true }, "운영자는 기능 스위치만");
    assert.equal(talkProfileOn({ operator: true }, {}), null, "둘 다 꺼짐이면 없다");
    assert.equal(scheduleFor(false, ON), false); assert.equal(scheduleFor(false, OPEN), true); assert.equal(scheduleFor(true, {}), false); assert.equal(scheduleOpenToAll({}), false);
    assert.equal(talkMemoryFor(false, ON), false); assert.equal(talkMemoryFor(false, OPEN), true);
    assert.equal(talkMemoryServer({ operator: false }, ON), null, "기억 저장소 — 손님은 여는 스위치까지");
    assert.ok(talkMemoryServer({ operator: false }, OPEN), "켜지면 손님도 기억 저장소");
    const isOperator = (email: string | null) => email === "boss@example.com";
    const guest = { userId: "g", email: "guest@example.com", ownerHash: "h" };
    assert.ok(!talkMemoryGate(guest, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", ...ON }, isOperator }).ok, "기억 길 — 여는 스위치가 꺼지면 손님 404");
    assert.ok(talkMemoryGate(guest, { env: { TALK_ENABLED: "1", TALK_OPEN_TO_ALL: "1", ...OPEN }, isOperator }).ok, "켜지면 손님 통과");
    // 서버의 문 — 예약 길 · 대화 도구 · 5분 실행 · 알림 설정이 모두 같은 판단(scheduleFor)
    assert.match(code("lib/schedule/api.ts"), /const schedule = scheduleFor\(gate\.operator\), suggest = gate\.operator && suggestEnabled\(\), handoff = gate\.operator && handoffEnabled\(\);/, "예약만 열고 제안 · 넘겨받기는 운영자만 그대로");
    assert.match(code("lib/schedule/server.ts"), /if \(!scheduleFor\(operator\)\) return undefined;/, "대화 도구 준비물");
    assert.match(code("lib/schedule/runner.ts"), /if \(!identity\.operator && !scheduleOpenToAll\(deps\.env\)\) return \(await skip\("not_operator"/, "5분 실행 — 여는 스위치가 꺼지면 손님 예약은 건너뜀");
    assert.match(code("app/plan/my/alerts/page.tsx"), /scheduleFor\(gate\.operator\) \? await noticeSettingsServer\(\)/, "알림 설정의 예약한 일 줄");
    // 운영 설정에 켜 둔다 — 기능 스위치 둘 + 여는 스위치 둘
    const wrangler = read("wrangler.jsonc");
    for (const name of ["TALK_MEMORY_ENABLED", "TALK_MEMORY_OPEN_TO_ALL", "TALK_SCHEDULE_ENABLED", "TALK_SCHEDULE_OPEN_TO_ALL"]) assert.match(wrangler, new RegExp(`"${name}": "1"`), `wrangler.jsonc ${name}`);
    // 들어가는 길 — ☰ 메뉴 한 줄 · 머리줄 가운데 링크 없음 · 일하는 동안 알약
    assert.match(code("app/plan/talk/TalkNav.tsx"), /\{profile && <Link href=\{TALK_PROFILE_HREF\}[^>]*data-talk-profile-link=""/);
    assert.ok(!/data-talk-profile-link/.test(code("app/plan/talk/TalkFrame.tsx")), "머리줄 가운데에 늘 떠 있는 링크 없음");
    assert.match(code("app/plan/talk/page.tsx"), /TalkProfileProvider on=\{Boolean\(talkProfileOn\(\{ operator: gate\.operator \}\)\)\}/, "켜짐은 서버가 정한다");
    for (const page of ["app/plan/talk/profile/page.tsx", "app/plan/talk/profile/schedule/[id]/page.tsx", "app/plan/talk/profile/schedule/[id]/run/[runId]/page.tsx"]) {
      const source = code(page);
      assert.match(source, /talkPageGate\(\)/, `${page}: 자율 채팅 문`); assert.match(source, /talkProfileOn\(\{ operator: gate\.operator \}\)/, `${page}: 스위치`); assert.match(source, /notFound\(\)/, `${page}: 아니면 404`);
    }
    assert.match(code("app/plan/talk/profile/memory/[path]/page.tsx"), /talkMemoryServer\(\{ operator: gate\.operator \}\)/);
    assert.equal(view.profileTab(undefined), "done", "들어오면 첫 칸(한 일)"); assert.equal(view.profileTab("toString"), "done");
    assert.equal(view.profileHref("scheduled"), "/plan/talk/profile?tab=scheduled"); assert.equal(view.profileHref("done"), "/plan/talk/profile");
  });

  await rule("b) 예약 줄 — '매일 오전 7:24 · 9시간 뒤 실행' 꼴 · 30분 안은 분 · 하루 넘게는 일 · 멈춤은 하는 때만", () => {
    assert.equal(view.profileClock("07:24"), "오전 7:24"); assert.equal(view.profileClock("00:05"), "오전 12:05"); assert.equal(view.profileClock("21:30"), "오후 9:30");
    assert.equal(view.profileRuleLine({ freq: "daily", at: "07:24", tz: "Asia/Seoul" }), "매일 오전 7:24");
    assert.equal(view.profileRuleLine({ freq: "weekly", days: [1, 3], at: "09:00", tz: "Asia/Seoul" }), "매주 월 · 수 오전 9:00");
    assert.equal(view.profileOnceLine({ freq: "once", at: "15:00", tz: "Asia/Seoul" }, "2026-12-06T06:00:00Z"), "12월 6일 오후 3:00");
    const now = AT_2232.getTime(), next = "2026-12-04T22:24:00Z";
    assert.equal(view.profileUntil(next, now), "9시간 뒤 실행", "실측: 22:32 에 본 7:24 → 9시간");
    assert.equal(view.profileUntil(new Date(now + 20 * 60_000).toISOString(), now), "20분 뒤 실행");
    assert.equal(view.profileUntil(new Date(now + 30 * 3_600_000).toISOString(), now), "1일 뒤 실행");
    assert.equal(view.profileUntil(new Date(now - 60_000).toISOString(), now), null);
    assert.equal(view.profileScheduleLine({ when: "매일 오전 7:24", on: true, nextRunAt: next }, now), "매일 오전 7:24 · 9시간 뒤 실행");
    assert.equal(view.profileScheduleLine({ when: "매일 오전 7:24", on: false, nextRunAt: next }, now), "매일 오전 7:24", "멈춘 예약은 하는 때만(실측 079)");
  });

  await rule("c) 묶음 — 켜진 반복 → 켜진 한 번 → 멈춘 예약(멈추면 옮겨 간다) · 초안 없음 · 남의 것 없음 · 추천 3개", async () => {
    const store = memoryScheduleStore();
    const base = { ownerHash: OWNER, planId: null, autonomy: "ask_irreversible" as const, now: AT_2232 };
    const a = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "07:24" }, emoji: "☀️" });
    const b = await draftSchedule(store, { ...base, name: "주간 매출", task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" } });
    await draftSchedule(store, { ...base, name: "한 번 확인", task: "확인해 줘", rule: { freq: "once", at: "15:00" }, emoji: "두 글자" });
    await draftSchedule(store, { ...base, name: "초안만", task: "아직", rule: { freq: "daily", at: "08:00" } });
    await draftSchedule(store, { ...base, ownerHash: OTHER, name: "남의 것", task: "남", rule: { freq: "daily", at: "08:00" } });
    assert.ok(a.ok && b.ok);
    const input = { now: AT_2232, autonomy: "ask_irreversible" as const, route: null };
    for (const name of ["아침 브리핑", "주간 매출", "한 번 확인"]) assert.ok((await confirmScheduledAction(store, OWNER, { name }, input)).ok);
    const paused = await runTalkAction({ kind: "toggle_scheduled_action", payload: { id: b.ok ? b.entry.schedule.id : "", paused: true } }, actionDeps(store, OWNER));
    assert.equal(paused.status, HTTP_OK, "목록 스위치 = toggle_scheduled_action");
    const items = view.profileSchedules(await store.entries(OWNER));
    assert.deepEqual(items.map((item) => [item.name, item.on, item.emoji]), [["아침 브리핑", true, "☀️"], ["주간 매출", false, "⏰"], ["한 번 확인", true, "⏰"]], "초안 · 남의 것 없음 · 글자 이모지는 ⏰");
    const groups = view.profileScheduleGroups(items);
    assert.deepEqual(groups.map((group) => [group.id, group.rows.map((row) => row.name)]), [["repeat", ["아침 브리핑"]], ["once", ["한 번 확인"]], ["paused", ["주간 매출"]]], "멈춘 예약은 맨 아래 묶음(실측 079)");
    assert.deepEqual(list("profile/scheduled.groups"), ["active", "paused"], "실측 표: 켜진 묶음 → 멈춘 묶음");
    assert.deepEqual(view.PROFILE_GROUPS, ["repeat", "once", "paused"]);
    const source = code("app/plan/talk/profile/ProfileTabs.tsx");
    assert.match(source, /profileScheduleGroups\(items\)/, "화면은 묶음 함수 하나로");
    assert.match(source, /kind: "toggle_scheduled_action", payload: \{ id, paused \}/, "스위치 = 기존 동작 길");
    assert.match(source, /role="switch" aria-checked=\{item\.on\}/);
    for (const id of ["repeat", "once", "paused", "recommend"]) assert.ok(t("ko", `profile.group.${id}` as never).length > 0, `묶음 이름 ${id}`);
    assert.equal(view.PROFILE_RECOMMENDED.length, mv("profile/recommend.count"), "추천 3개(실측)");
    assert.match(source, /PROFILE_RECOMMENDED\.filter\(\(item\) => !taken\.has\(item\.name\)\)/, "이미 예약한 이름은 추천에서 뺀다");
    assert.equal(scheduleEmoji("📰"), "📰"); assert.equal(scheduleEmoji("📰📊"), null);
  });

  await rule("d) ⋮ 메뉴 세 줄 — 고치기 · 멈추기 ↔ 다시 켜기 · 지우기 · 멈추기는 확인 없이 · 지우기는 확인 창(취소 · 지우기) 뒤에만 · 내 예약만", async () => {
    const more = code("app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx");
    const rows = [...more.matchAll(/data-profile-schedule-menu-item=(?:"(\w+)"|\{paused \? "(\w+)" : "(\w+)"\})/g)].map((hit) => hit.slice(1).filter(Boolean).join("|"));
    assert.deepEqual(rows, ["edit", "resume|pause", "delete"], "세 줄(실측 077)");
    assert.equal(rows.length, list("profile/menu.rows").length);
    assert.match(more, /onClick=\{\(\) => void pause\(\)\}/, "멈추기는 바로(확인 창 없음 — 실측 076)");
    assert.equal(mv("profile/menu.pauseConfirms"), false);
    assert.match(more, /payload: \{ id, paused: !paused \}/, "둘째 줄은 멈춤 ↔ 다시 켜기");
    assert.match(more, /if \(res\?\.ok\) router\.refresh\(\)/, "멈춘 뒤 상세에 머물며 새로 읽는다(실측 076)");
    assert.match(more, /data-profile-schedule-menu-item="delete" onClick=\{\(\) => \{ setOpen\(false\); setAsking\(true\); \}\}/, "지우기 줄은 확인 창만 연다");
    assert.match(more, /<ProfileConfirm open=\{asking\}[^>]*onCancel=\{\(\) => setAsking\(false\)\} onConfirm=\{\(\) => void remove\(\)\}/, "지우는 요청은 확인 창의 [지우기] 에서만");
    assert.match(more, /kind: "delete_scheduled_action", payload: \{ id \}/, "기존 동작 길(/api/talk/actions)");
    assert.match(more, /router\.replace\(profileHref\("scheduled"\)\)/, "지운 뒤 예약 목록으로");
    assert.equal(view.scheduleDeleteText("💧 물 마시기 알림"), "‘💧 물 마시기 알림’ 예약을 지울까요?", "확인 글 — 이름을 따옴표로(실측 073 꼴 · 우리 말)");
    // 확인 창 부품 — 모달 <dialog>(뒤로 단추 · Esc 가 취소) · 바깥을 누르면 취소 · 단추 차례 취소 → 지우기
    const confirm = code("app/plan/talk/profile/ProfileConfirm.tsx");
    assert.match(confirm, /\.showModal\(\)/, "모달 창(뒤로 단추 표의 첫 칸)");
    assert.match(confirm, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); onCancel\(\); \}\}/, "Esc · 뒤로 = 취소");
    assert.match(confirm, /onClick=\{\(event\) => \{ if \(event\.target === event\.currentTarget\) onCancel\(\); \}\}/, "바깥(막)을 누르면 취소(실측 073 막 누름)");
    const order = [...confirm.matchAll(/data-profile-confirm-button="(\w+)"/g)].map((hit) => hit[1]);
    assert.deepEqual(order, list("profile/confirm.buttons"), "단추 차례 취소 → 지우기(실측 073)");
    // 내 예약만 지운다 — 남의 계정으로 지우면 404 · 그대로
    const store = memoryScheduleStore();
    const base = { ownerHash: OWNER, planId: null, autonomy: "ask_irreversible" as const, now: AT_2232 };
    const made = await draftSchedule(store, { ...base, name: "물 마시기", task: "물 마시라고 알려 줘", rule: { freq: "daily", at: "10:00" } });
    assert.ok(made.ok); await confirmScheduledAction(store, OWNER, { name: "물 마시기" }, { now: AT_2232, autonomy: "ask_irreversible", route: null });
    const id = made.ok ? made.entry.schedule.id : "";
    const stranger = await runTalkAction({ kind: "delete_scheduled_action", payload: { id } }, actionDeps(store, OTHER));
    assert.equal(stranger.status, 404, "남의 예약은 지우지 못한다");
    assert.equal((await store.entries(OWNER)).length, 1, "그대로 있다");
    const own = await runTalkAction({ kind: "delete_scheduled_action", payload: { id } }, actionDeps(store, OWNER));
    assert.equal(own.status, HTTP_OK); assert.equal((await store.entries(OWNER)).length, 0, "내 예약은 지워진다");
  });

  await rule("e) 고치기는 대화로 — 손님 말풍선 없이 AI 가 먼저 두 말풍선 · 둘째는 묻는 말 · 주소에서 지운다 · 남의 번호면 아무것도 없다", async () => {
    const more = code("app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx");
    assert.match(more, /router\.replace\(scheduleEditHref\(id\)\)/, "고치기 = 화면을 닫고 대화로(폼 없음)");
    const replaced: string[] = [];
    const win = { location: { pathname: "/plan/talk", search: "?schedule-edit=abc-123&planId=p1", hash: "" }, history: { replaceState: (_: unknown, __: string, url: string) => { replaced.push(url); } } };
    const opened = takeTalkOpen(win);
    assert.equal(opened.scheduleEdit, "abc-123"); assert.equal(opened.draft, null, "입력창 초안이 아니다(AI 가 먼저 말한다)");
    assert.deepEqual(replaced, ["/plan/talk?planId=p1"], "주소에서 지운다");
    assert.equal(takeTalkOpen({ ...win, location: { ...win.location, search: "?schedule-edit=<script>" } }).scheduleEdit, undefined, "모양이 틀린 번호는 버린다");
    const text = view.scheduleEditText({ name: "물 마시기", task: "물 마시라고 알려 줘", line: "30분마다" });
    const bubbles = aiBubbles(text);
    assert.equal(bubbles.length, mv("profile/edit.bubbles"), "말풍선 둘(실측 062)");
    assert.match(bubbles[0], /‘물 마시기’는 30분마다/, "① 지금 설정(서버 값)");
    assert.match(bubbles[1], /\?$/, "② AI 가 무엇을 바꿀지 묻는다(실측 062 — 묻는 말로 끝남)");
    assert.ok(!bubbles[1].includes("간격이나 시간대, 알림 문구"), "참고 앱 문장을 베끼지 않는다");
    const { scheduleEditMessage } = await import("../app/plan/talk/talk-profile");
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (url: string) => (String(url).includes("id=ok-1") ? new Response(JSON.stringify({ action: { name: "물 마시기", task: "물 마시라고 알려 줘", line: "30분마다" } }), { status: 200 }) : new Response("{}", { status: 404 }))) as typeof fetch;
      const message = await scheduleEditMessage("ok-1", { uid: () => "m1", now: () => 5 });
      assert.equal(message?.role, "assistant", "손님 말풍선 없이 AI 말"); assert.equal(message?.text, text);
      assert.equal(mv("profile/edit.userBubble"), false);
      assert.equal(await scheduleEditMessage("other-1", { uid: () => "m2", now: () => 6 }), null, "남의 · 없는 예약이면 아무것도 없다");
    } finally { globalThis.fetch = realFetch; }
    const { talkMessages, TALK_OPENED_BY_APP } = await import("../lib/talk/engine");
    const sent = talkMessages({ message: "1시간마다로 해 줘", history: [{ role: "assistant", text }], state: "" });
    assert.deepEqual(sent.slice(0, 2).map((turn) => [turn.role, typeof turn.content === "string" ? turn.content : ""]), [["user", TALK_OPENED_BY_APP], ["assistant", text]], "먼저 말이 AI 기록에 남는다");
    const talk = code("app/plan/talk/Talk.tsx");
    assert.match(talk, /useScheduleEditOpen\(ready, editSchedule, addEdit, uid\)/, "대화가 준비된 뒤 한 번");
    assert.match(talk, /pushServerTalk\(plan\.current, \{ messages: \[message\] \}\)/, "서버 기록에도 남는다");
  });

  await rule("f) 만들기 — 입력창에 새 예약 문장만 넣는다(보내지 않음)", () => {
    const draft = TALK_ASKS[view.PROFILE_CREATE_ASK];
    assert.match(draft, /예약/); assert.match(draft, /새로|새 /); assert.match(draft, /[.요]$/, "온전한 문장");
    assert.notEqual(draft, "새 예약 작업을 만들고 싶어.", "참고 앱 문장을 베끼지 않는다");
    const opened = takeTalkOpen({ location: { pathname: "/plan/talk", search: talkAskHref(view.PROFILE_CREATE_ASK).replace("/plan/talk", ""), hash: "" }, history: { replaceState: () => undefined } });
    assert.equal(opened.draft, draft, "입력창 초안");
    assert.equal(mv("profile/scheduled.createDraftSends"), false, "보내지 않는다(실측 080)");
    assert.match(code("app/plan/talk/profile/TalkProfile.tsx"), /href=\{profileRecommendHref\(PROFILE_CREATE_ASK\)\}[^>]*data-talk-profile-tool="create"/);
  });

  await rule("g) 바꿔 넣기 — 고치기 초안은 같은 이름 · 확정해야 옛 예약이 지워진다 · 없는 이름은 거절 · 도구 설명의 안전 문장은 그대로", async () => {
    const store = memoryScheduleStore();
    const base = { ownerHash: OWNER, planId: null, autonomy: "ask_irreversible" as const, now: AT_2232 };
    const input = { now: AT_2232, autonomy: "ask_irreversible" as const, route: null };
    const first = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "07:24" } });
    assert.ok(first.ok); await confirmScheduledAction(store, OWNER, { id: first.ok ? first.entry.schedule.id : "" }, input);
    const missing = await draftSchedule(store, { ...base, name: "저녁", task: "정리", rule: { freq: "daily", at: "20:00" }, replaces: "없는 예약" });
    assert.ok(!missing.ok, "없는 이름이면 거절");
    const edit = await draftSchedule(store, { ...base, name: "아침 브리핑", task: "오늘 할 일과 날씨 정리해 줘", rule: { freq: "daily", at: "08:00" }, replaces: "아침 브리핑" });
    assert.ok(edit.ok && edit.entry.playbook.name === "아침 브리핑", "고치기 초안은 같은 이름 그대로");
    assert.deepEqual((await scheduledActions(store, OWNER)).active.map((item) => item.line), ["매일 오전 7시 24분"], "확정 전에는 옛 예약 그대로");
    assert.ok(edit.ok && (await confirmScheduledAction(store, OWNER, { id: edit.entry.schedule.id }, input)).ok);
    assert.deepEqual((await scheduledActions(store, OWNER)).active.map((item) => [item.name, item.line]), [["아침 브리핑", "매일 오전 8시"]], "확정하면 새 것 하나");
    const tool = SCHEDULE_TOOLS[0];
    for (const sentence of ["You cannot confirm, pause or delete schedules: the founder confirms by tapping the card, and nothing runs before that.", "Never say it is already scheduled."]) assert.ok(tool.description.includes(sentence), `안전 문장 그대로: ${sentence}`);
  });

  await rule("h) 실행 기록 — 상세 아래 회차(날짜 · 얼마 전, 최신 위) → 회차 하나 = 걸음 기록 + 걸린 시간 한 줄 · 내 예약 것만", () => {
    const now = Date.parse("2026-12-06T01:22:00Z");
    const run = (id: string, startedAt: string, endedAt: string | null, log: Array<[string, string]>) => ({ id, ownerHash: OWNER, playbookId: "p", playbookVersion: 1, scheduleId: "s1", trigger: "schedule" as const, status: endedAt ? "done" as const : "running" as const, step: 1, log: log.map(([at, line], step) => ({ step, at, result: "ok" as const, line })), agentRunId: null, waitingUntil: null, costWon: 0, errorCode: null, acknowledgedAt: null, startedAt, endedAt });
    const runs = [run("r2", "2026-12-06T01:20:00Z", "2026-12-06T01:20:06Z", [["2026-12-06T01:20:00Z", "예약 시각이 되어 시작"], ["2026-12-06T01:20:06Z", "대화에 결과를 남김"]]), run("r1", "2026-12-05T23:00:00Z", "2026-12-05T23:01:05Z", [["2026-12-05T23:00:00Z", "예약 시각이 되어 시작"]])];
    const rows = view.profileRunRows(runs, now, "s1");
    assert.deepEqual(rows.map((row) => [row.id, row.date, row.ago]), [["r2", "2026년 12월 6일", "2분 전"], ["r1", "2026년 12월 6일", "2시간 전"]], "날짜(한국) · 얼마 전(실측 069)");
    assert.equal(rows[0].href, "/plan/talk/profile/schedule/s1/run/r2");
    const log = view.profileRunLog(runs[0]);
    assert.equal(log.title, "2026년 12월 6일", "제목 = 날짜(실측 070)");
    assert.deepEqual(log.lines.map((line) => line.kind), ["start", "step", "end"], "시작 → 걸음 → 걸린 시간(실측 070 세 줄 꼴)");
    assert.deepEqual(list("profile/run.lines"), ["started", "message", "elapsed"]);
    assert.equal(log.lines.at(-1)?.text, "6초 걸렸어요", "걸린 시간 한 줄");
    assert.equal(view.profileRunLog(runs[1]).lines.at(-1)?.text, "1분 5초 걸렸어요");
    assert.equal(view.profileRunLog(run("r3", "2026-12-06T01:20:00Z", null, [["2026-12-06T01:20:00Z", "예약 시각이 되어 시작"]])).lines.at(-1)?.text, "아직 하고 있어요", "끝나지 않은 회차");
    assert.equal(view.profileAgo("2026-12-06T01:21:50Z", now), "방금 전"); assert.equal(view.profileAgo("2026-12-03T01:22:00Z", now), "3일 전");
    const detail = code("app/plan/talk/profile/schedule/[id]/page.tsx");
    assert.match(detail, /scheduleStoreServer\(\)\.runs\(gate\.identity\.ownerHash, entry\.schedule\.id, PROFILE_RUNS_SHOWN\)/, "그 계정 · 그 예약의 회차만");
    assert.match(detail, /data-profile-run=\{row\.id\}/);
    const page = code("app/plan/talk/profile/schedule/[id]/run/[runId]/page.tsx");
    assert.match(page, /scheduleStoreServer\(\)\.runs\(gate\.identity\.ownerHash, id, PROFILE_RUNS_SHOWN\)/, "남의 예약 회차는 못 읽는다(계정 안에서만 찾는다)");
    assert.match(page, /if \(!run\) notFound\(\)/);
    assert.match(page, /profileRunLog\(run\)/);
  });

  await rule("i) 달력 — 날마다 개수 · 개수 있는 날만 누른다 · 누르면 그날 기억만(전체 날짜 + 개수) · 닫으면 전체", () => {
    const weeks = view.calendarWeeks("2026-12", { "2026-12-04": 19, "2026-12-05": 6, "2026-12-06": 3 }, "2026-12-06");
    assert.deepEqual(weeks[0].map((cell) => cell?.day ?? null), [null, null, 1, 2, 3, 4, 5], "12월 1일은 화요일 — 일요일 칸부터(실측 088)");
    const flat = weeks.flat().filter((cell): cell is NonNullable<typeof cell> => Boolean(cell));
    assert.equal(flat.length, new Date(Date.UTC(2026, 12, 0)).getUTCDate(), "12월은 날이 모두 들어 있다");
    assert.deepEqual(flat.filter((cell) => cell.count).map((cell) => [cell.day, cell.count]), [[4, 19], [5, 6], [6, 3]], "날짜 아래 개수");
    assert.deepEqual(flat.filter((cell) => cell.today).map((cell) => cell.day), [6], "오늘 표시");
    assert.equal(mv("profile/calendar.onlyCountedDays"), true);
    assert.deepEqual(view.calendarMonths("2026-12-06", 3), ["2026-12", "2026-11", "2026-10"], "이번 달부터 지난 달로");
    assert.deepEqual(view.calendarMonths("2027-01-15", 2), ["2027-01", "2026-12"], "해가 바뀌어도");
    assert.equal(view.memoryFullDate("2026-12-04"), "2026년 12월 4일", "고른 날 묶음 줄 = 전체 날짜(실측 089)");
    const profile = code("app/plan/talk/profile/TalkProfile.tsx");
    assert.match(profile, /cell\.count \? <button[^>]*onClick=\{\(\) => void pickDay\(cell\.date\)\}/, "개수 있는 날만 단추");
    assert.match(profile, /fetch\(`\/api\/talk\/memories\?date=\$\{day\}`/, "그날 기억은 서버에서 그날만 읽는다(앞 쪽에 없는 날도)");
    assert.match(profile, /fetch\(`\/api\/talk\/memories\?month=\$\{month\}`/, "달마다 개수(day_counts)");
    assert.match(profile, /aria-label=\{calendarOpen \|\| day \? tr\("profile\.calendar\.close"\) : tr\("profile\.calendar"\)\}/, "달력이 열렸거나 날을 골랐으면 같은 단추가 닫기");
    assert.match(profile, /const close = \(\) => \{ setCalendarOpen\(false\); setDay\(null\); setDayItems\(null\); \}/, "닫으면 전체");
    assert.ok(!/showPicker/.test(profile), "휴대폰 날짜 고르기 대신 화면 안 달력(실측 088)");
    const route = code("app/api/talk/memories/route.ts");
    assert.match(route, /memory\.list\(gate\.identity\.ownerHash, \{ cursor, day: date \}\)/, "그 계정 · 그날만");
    assert.match(route, /day_counts: days/);
  });

  await rule("j) 기억 고치기 화면 — 머리 취소 · 지우기 · 저장 · 지우기는 확인 창 뒤에만 · 내 기억만 지운다", async () => {
    const edit = code("app/plan/talk/profile/memory/[path]/MemoryEdit.tsx");
    const order = [...edit.matchAll(/data-memory-editor-(cancel|delete|save)=""/g)].map((hit) => hit[1]);
    assert.deepEqual(order, list("profile/memoryEdit.order"), "머리 차례(실측 085)");
    assert.match(edit, /data-memory-editor-delete="" onClick=\{\(\) => setAsking\(true\)\}/, "지우기는 확인 창만 연다");
    assert.match(edit, /<ProfileConfirm open=\{asking\}[^>]*onConfirm=\{\(\) => void remove\(\)\}/);
    assert.match(edit, /method: "DELETE"/); assert.match(edit, /router\.replace\(profileHref\("memory"\)\)/, "지운 뒤 기억 칸으로");
    assert.match(edit, /method: "PATCH"/, "저장 = 기존 고치기 길");
    assert.match(edit, /useBackLayer\(open, \(\) => setOpen\(false\)\)/, "고치기 화면도 뒤로 단추로 닫힌다");
    assert.equal(view.memoryDeleteText("강남역 약국"), "‘강남역 약국’ 기억을 지울까요?");
    const store = new MemoryTalkMemoryStore();
    const memory = new TalkMemory(store);
    await store.create(OWNER, { path: "path-aaaaaaaa", planKey: "p", sourceMsg: null, title: "제목", content: "본문", quotes: [], at: "2026-12-06T00:00:00Z" });
    assert.equal(await memory.remove(OTHER, "path-aaaaaaaa"), false, "남의 기억은 지우지 못한다");
    assert.ok(await memory.get(OWNER, "path-aaaaaaaa"));
    assert.equal(await memory.remove(OWNER, "path-aaaaaaaa"), true);
    const route = code("app/api/talk/memories/[path]/route.ts");
    assert.match(route, /export async function DELETE/); assert.match(route, /crossSiteBlocked\(request\)/);
  });

  await rule("k) 실측 값 — CSS 가 실측 표(profile/*) 그대로", () => {
    const css = read("app/plan/talk/profile/tabs.module.css").toLowerCase();
    const body = (selector: string) => { const at = css.indexOf(`\n${selector} {`); assert.ok(at >= 0, `${selector} 규칙이 없다`); return css.slice(at, css.indexOf("}", at)); };
    const has = (selector: string, ...parts: Array<string>) => { const text = body(selector); for (const part of parts) assert.ok(text.includes(part.toLowerCase()), `${selector} 에 '${part}' 가 없다`); };
    const px = (id: string) => `${num(id)}px`, hex = (id: string) => String(mv(id));
    has(".doneart", `width: ${px("profile/done.artWidth")}`, `height: ${px("profile/done.artHeight")}`);
    has(".donetitle", `font-size: ${px("profile/done.titleSize")}`, `color: ${hex("profile/done.titleColor")}`, `line-height: ${px("profile/done.titleLine")}`);
    has(".donebutton", `min-width: ${px("profile/done.buttonWidth")}`, `height: ${px("profile/done.button")}`, `background: ${hex("profile/done.buttonColor")}`);
    has(".label", `font-size: ${px("profile/scheduled.labelSize")}`, `color: ${hex("profile/scheduled.labelColor")}`);
    has(".cards", `gap: ${px("profile/scheduled.cardGap")}`);
    has(".group + .group > .label", `margin-top: ${px("profile/scheduled.groupGap")}`);
    has(".card", `min-height: ${px("profile/scheduled.cardHeight")}`, `border-radius: ${px("profile/scheduled.cardRadius")}`, `background: ${hex("profile/scheduled.card")}`);
    has(".switch", `width: ${px("profile/scheduled.switchWidth")}`, `height: ${px("profile/scheduled.switchHeight")}`, `background: ${hex("profile/scheduled.switchOff")}`);
    has('.switch[aria-checked="true"]', `background: ${hex("profile/scheduled.switchOn")}`);
    has(".title", `font-size: ${px("profile/detail.titleSize")}`);
    has(".more", `width: ${px("profile/detail.more")}`);
    has(".box", `border: 1px solid ${hex("profile/detail.cardBorder")}`, `border-radius: ${px("profile/detail.cardRadius")}`);
    has(".menu", `top: ${px("profile/menu.topFromTop")}`, `width: ${px("profile/menu.width")}`, `border-radius: ${px("profile/menu.radius")}`);
    has(".menu button", `height: ${px("profile/menu.row")}`, `color: ${hex("profile/menu.textColor")}`, `font-size: ${px("profile/menu.textSize")}`);
    has(".menu .danger", `color: ${hex("profile/menu.deleteColor")}`);
    // 확인 창(실측 073)
    has(".confirm", `width: min(${px("profile/confirm.width")}, calc(100% - ${2 * num("profile/scheduled.cardSide")}px))`, `border-radius: ${px("profile/confirm.radius")}`, `border: 1px solid ${hex("profile/confirm.border")}`, `background: ${hex("profile/confirm.background")}`, `padding: ${px("profile/confirm.padTop")} ${px("profile/confirm.padSide")} ${px("profile/confirm.padBottom")}`);
    has(".confirm::backdrop", `rgb(0 0 0 / ${mv("profile/confirm.scrim")})`);
    has(".confirmtext", `color: ${hex("profile/confirm.textColor")}`, `line-height: ${px("profile/confirm.textLine")}`);
    has(".confirmbuttons", `gap: ${px("profile/confirm.buttonGap")}`, `margin-top: ${px("profile/confirm.textToButtons")}`);
    has(".confirmbuttons button", `height: ${px("profile/confirm.buttonHeight")}`, `border-radius: ${num("profile/confirm.buttonHeight") / 2}px`);
    has('.confirmbuttons [data-profile-confirm-button="cancel"]', `border: 1px solid ${hex("profile/confirm.cancelBorder")}`, `background: ${hex("profile/confirm.cancelBackground")}`, `color: ${hex("profile/confirm.cancelText")}`);
    has('.confirmbuttons [data-profile-confirm-button="delete"]', `background: ${hex("profile/confirm.deleteBackground")}`);
    // 실행 기록(실측 069 · 070)
    has(".record", `margin: 0 ${num("profile/record.side") - 16}px`);
    has(".recordrow", `min-height: ${px("profile/record.rowHeight")}`, `border-radius: ${px("profile/record.rowRadius")}`, `background: ${hex("profile/record.rowBackground")}`, `border: 1px solid ${hex("profile/record.rowBorder")}`, `padding: 0 ${px("profile/record.rowPadSide")}`);
    has(".recordago", `color: ${hex("profile/record.agoColor")}`);
    has(".runline", `color: ${hex("profile/run.systemColor")}`);
    has('.runline[data-kind="step"]', `color: ${hex("profile/run.messageColor")}`);
    has(".runline + .runline", `margin-top: ${px("profile/run.lineGap")}`);
    // 달력(실측 088 · 089)
    has(".calendarweek", `grid-template-columns: repeat(7, minmax(0, ${px("profile/calendar.column")}))`, `color: ${hex("profile/calendar.weekColor")}`, `border-bottom: 1px solid ${hex("profile/calendar.weekLine")}`);
    has(".calendargrid", `grid-template-columns: repeat(7, minmax(0, ${px("profile/calendar.column")}))`, `grid-auto-rows: ${px("profile/calendar.row")}`);
    has(".calendarday", `width: ${px("profile/calendar.cell")}`, `color: ${hex("profile/calendar.dayColor")}`);
    has(".calendarday small", `color: ${hex("profile/calendar.countColor")}`);
    has('.calendarday[data-today] > span', `width: ${px("profile/calendar.today")}`, `background: ${hex("profile/calendar.todayBackground")}`, `color: ${hex("profile/calendar.todayColor")}`);
    has('.calendarday[data-today] small', `color: ${hex("profile/calendar.todayCountColor")}`);
    has(".toolclose", `width: ${px("profile/calendar.closeCircle")}`, `background: ${hex("profile/calendar.closeBackground")}`);
    // 기억 고치기 머리(실측 085)
    has(".editorhead button", `height: ${px("profile/memoryEdit.button")}`, `border: 1px solid ${hex("profile/memoryEdit.border")}`);
    has(".editorhead [data-memory-editor-save]", `background: ${hex("profile/memoryEdit.saveBackground")}`);
    has(".editortitle", `min-height: ${px("profile/memoryEdit.titleHeight")}`, `background: ${hex("profile/memoryEdit.titleBackground")}`);
  });

  await rule("l) 한 일 — 날짜 묶음(오늘 · 어제 · 날짜) · 카드 줄은 시각 + 한 일", () => {
    const now = Date.parse("2026-12-06T03:00:00Z");
    const items = view.profileDoneItems([
      { id: "a2", title: "‘물 마시기’를 했어요", line: "결과를 대화에 남겼어요", href: "/plan/talk", createdAt: "2026-12-06T01:20:00Z" },
      { id: "a1", title: "‘아침 브리핑’을 했어요", line: "결과를 대화에 남겼어요", href: "/plan/talk", createdAt: "2026-12-04T22:24:00Z" },
    ]);
    assert.equal(items[0].line, "오전 10:20 · 결과를 대화에 남겼어요", "줄 = 한국 시각 + 한 일");
    assert.deepEqual(view.profileDoneGroups(items, now).map((group) => [group.label, group.items.map((item) => item.id)]), [["오늘", ["a2"]], ["어제", ["a1"]]], "날짜 묶음(기억 칸과 같은 말)");
    const tabs = code("app/plan/talk/profile/ProfileTabs.tsx");
    assert.match(tabs, /profileDoneGroups\(items, now\)/);
    assert.match(code("app/plan/talk/profile/page.tsx"), /activityServer\(\)\.list\(owner, 30\)\.then\(profileDoneItems\)/, "한 일 = 예약 실행 기록");
  });

  await rule("m) AI 를 부르지 않는다 · 화면 글은 번역 표 · 합성 미리보기 전용 실행 길", () => {
    const files = ["lib/talk/profile-view.ts", "lib/talk/profile-server.ts", "app/plan/talk/talk-profile.tsx", "app/plan/talk/profile/ProfileTabs.tsx", "app/plan/talk/profile/TalkProfile.tsx", "app/plan/talk/profile/ProfileConfirm.tsx", "app/plan/talk/profile/page.tsx", "app/plan/talk/profile/schedule/[id]/page.tsx", "app/plan/talk/profile/schedule/[id]/run/[runId]/page.tsx", "app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx", "app/plan/talk/profile/memory/[path]/MemoryEdit.tsx"];
    for (const file of files) assert.ok(!/talkModelCall|runTalkTurn|\/api\/talk"|anthropic/i.test(code(file)), `${file}: AI 를 부른다`);
    const imports = read("lib/talk/profile-view.ts").match(/^import .*$/gm) ?? [];
    assert.deepEqual(imports.map((line) => line.replace(/^.*from /, "")).sort(), ['"../schedule/rule";', '"./asks";', '"./memory-view";'], "화면 글 모듈은 순수 모듈만");
    const HANGUL = /[가-힣]/;
    for (const file of ["app/plan/talk/profile/ProfileConfirm.tsx", "app/plan/talk/profile/ProfileTabs.tsx", "app/plan/talk/profile/schedule/[id]/ScheduleMore.tsx", "app/plan/talk/profile/schedule/[id]/run/[runId]/page.tsx"]) {
      const literals = [...code(file).matchAll(/"([^"\n]*)"|>([^<>{}\n]+)</g)].map((hit) => hit[1] ?? hit[2]).filter((text) => HANGUL.test(text));
      assert.deepEqual(literals, [], `${file}: 화면 글은 lib/i18n 표에서(t)`);
    }
    for (const key of ["profile.menu.edit", "profile.menu.pause", "profile.menu.resume", "profile.menu.delete", "profile.confirm.cancel", "profile.confirm.delete", "profile.detail.runs", "profile.calendar", "profile.calendar.close"]) assert.ok(t("en", key as never).length > 0 && !/[가-힣]/.test(t("en", key as never)), `${key}: 다른 언어 표에도`);
    const dev = code("app/api/dev/synthetic-schedule-run/route.ts");
    assert.match(dev, /if \(!syntheticPreviewEnabled\(\)\) return syntheticPreviewNotFound\(\);/, "합성 미리보기에서만(운영 404)");
    assert.match(dev, /const gate = await talkPageGate\(\);\s*if \(!gate\.ok\) return/, "로그인한 계정만");
    assert.match(dev, /store\.entries\(gate\.identity\.ownerHash\)/, "당기는 예약은 그 계정 것만");
    assert.doesNotMatch(dev, /Date\.now\(\) \+|AHEAD/, "시각을 앞으로 당기지 않는다 — 실행 기록 날짜가 실제 시각 그대로");
    assert.match(read("lib/schedule/server.ts"), /const email = syntheticPreviewUser\(userId\)\?\.email \?\? \(await accountTarget\(userId\)/, "예약 실행의 운영자 가리기 — 합성 미리보기만 합성 메일(운영에서는 syntheticPreviewUser 가 늘 undefined)");
    assert.match(read("scripts/preview/env.sh"), /export TALK_SCHEDULE_ENABLED="\$\{TALK_SCHEDULE_ENABLED:-1\}"/, "미리보기에서 예약 칸까지 켜서 화면 규칙이 본다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\ntalk-profile-tabs: all rules pass");
}

main().catch((error) => { console.error(error); process.exit(1); });
