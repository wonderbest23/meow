import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPLORE_TASKS, exploreStartHref } from "../lib/explore/tasks";
import { takeExploreStart, type ExploreStartWindow } from "../lib/talk/explore-start";

/*
 * 둘러보기 [시작] → 자율 채팅에 손님 말로 한 번만 들어간다(실제 AI 0 — 화면 소스와 가짜 창으로 본다).
 *   1) 지금 되는 일(ready) 전부: [시작] 주소로 채팅을 열면 그 일의 문장이 정확히 한 번 나온다 — 새로 고침 · 뒤로 가기 · 앞으로 가기로 다시 와도 또 나오지 않는다
 *   2) 준비 중인 일(soon): [시작] 주소가 없고, 주소를 직접 쳐도 보내지 않는다(주소에서 task 는 지운다)
 *   3) 모르는 번호 · 빈 번호: 무시한다. task 가 없는 주소는 건드리지 않는다. 다른 값(planId · new)은 남긴다
 *   4) 화면(Talk.tsx): 처음 열 때 다른 주소 바꾸기보다 먼저 task 를 꺼내고, 지난 대화를 확인한 뒤(ready) 한 번만 보낸다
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
/** 채팅 화면이 열릴 때마다 한 번 도는 일 — 꺼낸 문장을 입력창 초안으로 넣는다(손님이 보낸다 — 여기서는 넣은 초안을 모은다) */
function openTalk(win: ReturnType<typeof browser>, sent: string[]) { const say = takeExploreStart(win); if (say) sent.push(say); }

const ready = EXPLORE_TASKS.filter((task) => task.status === "ready"), soon = EXPLORE_TASKS.filter((task) => task.status === "soon");

rule("1) ready 일 전부 — [시작]을 누르면 그 문장이 정확히 한 번 초안으로 들어가고, 새로 고침 · 뒤로 · 앞으로 가기로 다시 넣지 않는다", () => {
  assert.ok(ready.length >= 5, "지금 되는 일이 있다");
  for (const task of ready) {
    const href = exploreStartHref(task);
    assert.ok(href, `${task.id}: [시작] 주소가 있다`);
    const win = browser("/plan/explore"), sent: string[] = [];
    win.go(href!); openTalk(win, sent);
    assert.deepEqual(sent, [task.say], `${task.id}: 그 일의 문장 하나`);
    assert.ok(!new URL(win.url(), "https://x").searchParams.has("task"), `${task.id}: 주소에서 task 를 지웠다 (${win.url()})`);
    win.reload(); openTalk(win, sent);
    win.back(); win.forward(); openTalk(win, sent);
    assert.equal(sent.length, 1, `${task.id}: 두 번 보내지 않는다`);
  }
});

rule("1) 같은 화면이 두 번 그려져도(개발 모드의 두 번 실행) 한 번만", () => {
  const win = browser(exploreStartHref(ready[0])!);
  const first = takeExploreStart(win), second = takeExploreStart(win);
  assert.equal(first, ready[0].say);
  assert.equal(second, null);
});

rule("2) soon 일 — [시작] 주소가 없고, 주소를 직접 쳐도 보내지 않는다(task 는 지운다)", () => {
  assert.ok(soon.length >= 1);
  for (const task of soon) {
    assert.equal(exploreStartHref(task), null, `${task.id}: 준비 중이면 [시작] 주소 없음`);
    const win = browser(`/plan/talk?task=${encodeURIComponent(task.id)}`), sent: string[] = [];
    openTalk(win, sent);
    assert.deepEqual(sent, [], `${task.id}: 보내지 않는다`);
    assert.equal(win.url(), "/plan/talk", `${task.id}: 주소에서 task 를 지운다`);
  }
});

rule("3) 모르는 번호 · 빈 번호는 무시 · task 없는 주소는 그대로 · 다른 값은 남는다", () => {
  for (const raw of ["no-such-task", "", "%3Cscript%3E", "idea-shape%20", "../idea-shape"]) {
    const win = browser(`/plan/talk?task=${raw}`), sent: string[] = [];
    openTalk(win, sent);
    assert.deepEqual(sent, [], `"${raw}" 는 보내지 않는다`);
    assert.equal(win.url(), "/plan/talk");
  }
  const calls: string[] = [];
  const plain: ExploreStartWindow = { location: { pathname: "/plan/talk", search: "?planId=p1", hash: "" }, history: { replaceState: (_d, _u, url) => calls.push(url) } };
  assert.equal(takeExploreStart(plain), null);
  assert.deepEqual(calls, [], "task 가 없으면 주소를 건드리지 않는다");
  const kept = browser(`/plan/talk?planId=p1&task=${ready[0].id}&new=1#end`), sent: string[] = [];
  openTalk(kept, sent);
  assert.deepEqual(sent, [ready[0].say]);
  assert.equal(kept.url(), "/plan/talk?planId=p1&new=1#end", "planId · new · 해시는 남긴다");
});

rule("4) Talk.tsx — 처음 열 때 다른 주소 바꾸기보다 먼저 꺼내고, 입력창 초안으로만 넣는다(저절로 보내지 않는다 — 참고 앱 open_character_room_with_draft)", () => {
  const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
  assert.match(talk, /import \{ takeTalkOpen \} from "..\/..\/..\/lib\/talk\/explore-start"/, "같은 함수를 쓴다");
  assert.ok(!/exploreSentence|params\.get\("task"\)/.test(talk), "화면이 주소의 task 를 직접 읽지 않는다");
  const take = talk.indexOf("takeTalkOpen(window)"), fresh = talk.indexOf('const fresh = params.get("new")'), replace = talk.indexOf("window.history.replaceState");
  assert.ok(take > 0 && fresh > 0 && take < fresh && take < replace, "처음 여는 일의 맨 앞에서 꺼낸다(planId 로 주소를 바꾸기 전)");
  assert.match(talk, /if \(opened\.draft\) setDraft\(opened\.draft\);/, "입력창 초안");
  assert.ok(!/startSay|send\(opened/.test(talk), "보내지 않는다");
  assert.equal(talk.split("takeTalkOpen(window)").length, 2, "꺼내는 곳은 한 곳");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\ntalk-explore-start: all rules passed");
