import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPLORE_TASKS, exploreStartHref } from "../lib/explore/tasks";
import { REFERENCE_TASKS, WELCOME_SUGGESTIONS, referenceStartHref, welcomeStartHref } from "../lib/explore/reference-board";
import { takeExploreStart, takeTalkOpen, type ExploreStartWindow, type TalkStart } from "../lib/talk/explore-start";
import { own } from "../lib/look/own-look.mjs";
import { TALK_FROM_LINE, TALK_FROM_TITLE_MAX } from "../lib/talk/from";
import { cleanTalkMessages } from "../lib/talk/storage";
import { mergeTalk } from "../lib/talk/history-sync";

/*
 * 둘러보기 [시작] → 자율 채팅에 손님 말로 한 번만, 묻지 않고 바로 보낸다(실제 AI 0 — 화면 소스와 가짜 창으로 본다).
 * 2026-12-06 참고 앱 행동 표 [둘러보기 [시작]]: 참고 앱은 입력창 초안이 아니라 바로 보내고, 내 말풍선 위에 어디서 고른 일인지 + 일감 제목을 단다(우리는 한 줄 꼬리표 — 아래 5).
 *   1) 지금 되는 일(ready) 전부 · 다른 판(ref:)의 일 · 처음 제안 칩: [시작] 주소로 채팅을 열면 그 일의 문장이 정확히 한 번 '보낼 말'로 나온다(초안 아님) — 일감 제목과 함께.
 *      새로 고침 · 뒤로 가기 · 앞으로 가기로 다시 와도 또 나오지 않는다
 *   2) 준비 중인 일(soon): [시작] 주소가 없고, 주소를 직접 쳐도 보내지 않는다(주소에서 task 는 지운다)
 *   3) 모르는 번호 · 빈 번호: 무시한다. task 가 없는 주소는 건드리지 않는다. 다른 값(planId · new)은 남긴다
 *   4) 화면(Talk.tsx): 처음 열 때 다른 주소 바꾸기보다 먼저 꺼내고, 지난 대화를 확인한 뒤(ready) 한 번만 보낸다 — 사례 · 사람 · 보관함 · 연결 초안은 그대로 입력창
 *   5) 내 말풍선 위 꼬리표 한 줄 — 보낸 말에 붙은 출처(from)를 그린다: 출처 말 · 일의 이름('찾아보기 · 소호오피스 비교'). 출처 말은 화면에서 그곳을 부르는 이름 그대로.
 *      이 기기 저장본이 출처를 지키고(손님 말만 · 모양이 맞을 때만), 서버 기록과 합쳐도 남는다(서버 기록에는 칸이 없다)
 *      기대 바꿈 2026-12-22 — 사장님 "이런것도 간격이 이게맞아..?" · 두 줄 → 한 줄(바나나3 시안 가). 줄 맞춤 · 간격은 scripts/rule-press-feel.test.ts 10 · 화면 scripts/ui-rules.d/press-feel-spacing.mjs ⑥
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/** 브라우저 기록을 흉내 낸 창 — 항목 목록 · 지금 위치. replaceState 는 지금 항목을 바꾼다 */
function browser(start: string) {
  const entries = [start];
  let at = 0;
  const win: ExploreStartWindow & { go(path: string): void; back(): void; forward(): void; reload(): void; url(): string } = {
    location: { pathname: "", search: "", hash: "" },
    history: { replaceState(_data, _unused, url) { entries[at] = new URL(url, "https://oneulstart.com").pathname + new URL(url, "https://oneulstart.com").search + new URL(url, "https://oneulstart.com").hash; sync(); } },
    go(path) { entries.splice(at + 1); entries.push(path); at = entries.length - 1; sync(); },
    back() { at = Math.max(0, at - 1); sync(); },
    forward() { at = Math.min(entries.length - 1, at + 1); sync(); },
    reload() { sync(); },
    url: () => entries[at],
  };
  function sync() { const url = new URL(entries[at], "https://oneulstart.com"); win.location = { pathname: url.pathname, search: url.search, hash: url.hash }; }
  sync();
  return win;
}
/** 채팅 화면이 열릴 때마다 한 번 도는 일 — 꺼낸 보낼 말을 모은다(화면은 지난 대화를 확인한 뒤 바로 보낸다) */
function openTalk(win: ReturnType<typeof browser>, sent: TalkStart[]) { const start = takeExploreStart(win); if (start) sent.push(start); }
const said = (text: string, title: string): TalkStart => ({ text, from: { kind: "suggestion", title } });

const ready = EXPLORE_TASKS.filter((task) => task.status === "ready"), soon = EXPLORE_TASKS.filter((task) => task.status === "soon");

rule("1) ready 일 전부 — [시작]을 누르면 그 문장이 정확히 한 번 보낼 말로(초안 아님 · 일감 제목과 함께), 새로 고침 · 뒤로 · 앞으로 가기로 다시 보내지 않는다", () => {
  assert.ok(ready.length >= 5, "지금 되는 일이 있다");
  for (const task of ready) {
    const href = exploreStartHref(task);
    assert.ok(href, `${task.id}: [시작] 주소가 있다`);
    const win = browser("/plan/explore"), sent: TalkStart[] = [];
    win.go(href!);
    const opened = takeTalkOpen(win);
    assert.equal(opened.draft, null, `${task.id}: 입력창 초안이 아니다`);
    assert.deepEqual(opened.start, said(task.say, task.title), `${task.id}: 그 일의 문장 · 제목 하나`);
    assert.ok(!new URL(win.url(), "https://x").searchParams.has("task"), `${task.id}: 주소에서 task 를 지웠다 (${win.url()})`);
    win.reload(); openTalk(win, sent);
    win.back(); win.forward(); openTalk(win, sent);
    assert.equal(sent.length, 0, `${task.id}: 두 번 보내지 않는다`);
  }
});

rule("1) 다른 판(ref:)의 일 · 처음 제안 칩도 같은 길 — 바로 보내고 제목은 그 표의 이름", () => {
  const refReady = REFERENCE_TASKS.filter((task) => referenceStartHref(task));
  assert.ok(refReady.length >= 1, "다른 판에 지금 되는 일이 있다");
  for (const task of refReady) { const sent: TalkStart[] = []; openTalk(browser(referenceStartHref(task)!), sent); assert.deepEqual(sent, [said(task.say, task.title)], task.id); }
  for (const item of WELCOME_SUGGESTIONS) { const sent: TalkStart[] = []; openTalk(browser(welcomeStartHref(item.id)), sent); assert.deepEqual(sent, [said(item.say, item.label)], item.id); }
});

rule("1) 같은 화면이 두 번 그려져도(개발 모드의 두 번 실행) 한 번만", () => {
  const win = browser(exploreStartHref(ready[0])!);
  const first = takeExploreStart(win), second = takeExploreStart(win);
  assert.deepEqual(first, said(ready[0].say, ready[0].title));
  assert.equal(second, null);
});

rule("2) soon 일 — [시작] 주소가 없고, 주소를 직접 쳐도 보내지 않는다(task 는 지운다)", () => {
  assert.ok(soon.length >= 1);
  for (const task of soon) {
    assert.equal(exploreStartHref(task), null, `${task.id}: 준비 중이면 [시작] 주소 없음`);
    const win = browser(`/plan/talk?task=${encodeURIComponent(task.id)}`), sent: TalkStart[] = [];
    openTalk(win, sent);
    assert.deepEqual(sent, [], `${task.id}: 보내지 않는다`);
    assert.equal(win.url(), "/plan/talk", `${task.id}: 주소에서 task 를 지운다`);
  }
});

rule("3) 모르는 번호 · 빈 번호는 무시 · task 없는 주소는 그대로 · 다른 값은 남는다", () => {
  for (const raw of ["no-such-task", "", "%3Cscript%3E", "idea-shape%20", "../idea-shape", "ref:no-such", "ref:welcome-x"]) {
    const win = browser(`/plan/talk?task=${raw}`), sent: TalkStart[] = [];
    openTalk(win, sent);
    assert.deepEqual(sent, [], `"${raw}" 는 보내지 않는다`);
    assert.equal(win.url(), "/plan/talk");
  }
  const calls: string[] = [];
  const plain: ExploreStartWindow = { location: { pathname: "/plan/talk", search: "?planId=p1", hash: "" }, history: { replaceState: (_d, _u, url) => calls.push(url) } };
  assert.equal(takeExploreStart(plain), null);
  assert.deepEqual(calls, [], "task 가 없으면 주소를 건드리지 않는다");
  const kept = browser(`/plan/talk?planId=p1&task=${ready[0].id}&new=1#end`), sent: TalkStart[] = [];
  openTalk(kept, sent);
  assert.deepEqual(sent, [said(ready[0].say, ready[0].title)]);
  assert.equal(kept.url(), "/plan/talk?planId=p1&new=1#end", "planId · new · 해시는 남긴다");
});

rule("4) Talk.tsx — 처음 열 때 다른 주소 바꾸기보다 먼저 꺼내고, 지난 대화를 확인한 뒤(ready) 한 번만 바로 보낸다 · 다른 초안은 그대로 입력창", () => {
  const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
  assert.match(talk, /import \{ takeTalkOpen, type TalkStart \} from "..\/..\/..\/lib\/talk\/explore-start"/, "같은 함수를 쓴다");
  assert.ok(!/exploreSentence|params\.get\("task"\)/.test(talk), "화면이 주소의 task 를 직접 읽지 않는다");
  const take = talk.indexOf("takeTalkOpen(window)"), fresh = talk.indexOf('const fresh = params.get("new")'), replace = talk.indexOf("window.history.replaceState");
  assert.ok(take > 0 && fresh > 0 && take < fresh && take < replace, "처음 여는 일의 맨 앞에서 꺼낸다(planId 로 주소를 바꾸기 전)");
  assert.match(talk, /if \(opened\.draft\) setDraft\(opened\.draft\);/, "사례 · 사람 · 보관함 · 연결은 입력창 초안");
  assert.match(talk, /if \(opened\.start\) startOnce\.current = opened\.start;/, "둘러보기 [시작]은 보낼 말로 받아 둔다");
  assert.match(talk, /useEffect\(\(\) => \{\s*if \(!ready \|\| !startOnce\.current\) return;\s*const start = startOnce\.current;\s*startOnce\.current = null;\s*send\(start\.text, null, \[\], start\.from\);\s*\}, \[ready, send\]\);/, "지난 대화를 확인한 뒤(ready) 한 번만 보낸다(출처와 함께)");
  assert.equal(talk.split("takeTalkOpen(window)").length, 2, "꺼내는 곳은 한 곳");
  assert.equal(talk.split("startOnce.current = opened.start").length, 2, "받아 두는 곳도 한 곳");
});

rule("5) 내 말풍선 위 꼬리표 한 줄 — 출처를 그리고 · 기기 저장본이 지키고 · 서버 기록과 합쳐도 남는다", () => {
  const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
  // 기대 바꿈 2026-12-22 — 사장님 "이런것도 간격이 이게맞아..?" · 두 줄 → 한 줄(바나나3 시안 가): 출처 말 · 이름이 한 줄('찾아보기 · 소호오피스 비교').
  // 가운뎃점은 눈에만 보이는 꾸밈(CSS)이고 글에는 쉼표가 있다 — 낭독기는 '찾아보기, 소호오피스 비교'로 읽는다(붙여 읽지 않는다)
  assert.match(talk, /\{message\.from && <p className=\{styles\.from\} data-talk-from=""><span>\{TALK_FROM_LINE\[message\.from\.kind\]\}<\/span><i>, <\/i><b>\{message\.from\.title\}<\/b><\/p>\}/, "말풍선 위 한 줄(출처 말 · 낭독용 쉼표 · 일의 이름)");
  const mine = talk.indexOf('<div key={message.id} className={styles.mine} data-side="me"'), label = talk.indexOf("{message.from && <p className={styles.from}"), bubble = talk.indexOf('<p className={`${styles.me}${reactedAt(message, 0)}`} data-talk-message="user"');
  assert.ok(mine > 0 && mine < label && label < bubble, "내 말 묶음 안 · 말풍선보다 위");
  assert.match(talk, /\.\.\.\(from \? \{ from \} : \{\}\)/, "보내는 말에 출처를 붙인다");
  assert.ok(TALK_FROM_LINE.suggestion.length > 0 && !/제안/.test(TALK_FROM_LINE.suggestion), "출처 말은 우리 말(참고 앱 문구를 옮기지 않는다)");
  // 출처 말은 문장이 아니라 그곳의 이름 — 화면에서 그 탭을 부르는 이름 그대로(lib/look/own-look.json tabs.names). 한 줄에 일의 이름과 같이 들어간다
  assert.ok((own("tabs.names") as string[]).includes(TALK_FROM_LINE.suggestion), `찾아보기에서 고른 일의 출처 말('${TALK_FROM_LINE.suggestion}')이 탭 이름이 아니에요`);
  const base = { id: "m1", role: "user" as const, text: "가게 이름 지어 줘", at: 1 };
  const title = "가게 이름 짓기";
  assert.deepEqual(cleanTalkMessages([{ ...base, from: { kind: "suggestion", title } }])[0].from, { kind: "suggestion", title }, "저장본이 출처를 지킨다");
  for (const bad of [{ kind: "other", title }, { kind: "suggestion", title: "" }, { kind: "suggestion", title: 3 }, "suggestion", null]) assert.equal(cleanTalkMessages([{ ...base, from: bad }])[0].from, undefined, `모양이 틀리면 버린다: ${JSON.stringify(bad)}`);
  assert.equal(cleanTalkMessages([{ ...base, from: { kind: "suggestion", title: "가".repeat(200) } }])[0].from?.title.length, TALK_FROM_TITLE_MAX, "제목은 길이 상한까지");
  assert.equal(cleanTalkMessages([{ ...base, role: "assistant", from: { kind: "suggestion", title } }])[0].from, undefined, "AI 말에는 붙지 않는다");
  const device = cleanTalkMessages([{ ...base, from: { kind: "suggestion", title } }]);
  const { merged, upload } = mergeTalk([{ ...base }], device, null);
  assert.deepEqual(merged[0].from, { kind: "suggestion", title }, "서버 기록과 합쳐도 출처가 남는다");
  assert.equal(upload.length, 0, "출처 때문에 다시 올리지 않는다");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\ntalk-explore-start: 바로 보냄 · 한 번만 · 준비 중 · 모르는 번호 · 화면 순서 · 말풍선 위 꼬리표 한 줄 — 통과");
