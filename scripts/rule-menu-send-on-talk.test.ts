import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TALK_ASKS } from "../lib/talk/asks";
import { MENU_SEND_KEYS, queueTalkSend, SEND_KEYS, takeTalkSend, TALK_SEND_EVENT, type TalkSendKey } from "../lib/talk/send-once";
import { talkHref, talkLinkAction, talkLinkGo, TALK_PATH } from "../lib/talk/talk-links";

/*
 * 규칙: 메뉴 항목은 지금 대화 탭에 있어도 같은 일을 한다(2026-12-07 사이트 점검 A-46).
 *   ☰ 서랍 '새 미니앱 만들기'가 대화 탭 밖에서는 첫마디를 보냈는데, 이미 대화 탭이면 아무 말도 안 보내졌다 —
 *   대화 화면이 '처음 그려질 때만' 적어 둔 말을 꺼냈고, 같은 주소로 가는 링크는 화면을 다시 그리지 않았다.
 * 구조: 메뉴에서 대화의 일을 시작하는 길은 하나(goTalkAction) —
 *   ① 적기(queueTalkSend) + 알림(TALK_SEND_EVENT) ② 대화 화면은 열 때와 알림마다 꺼낸다(useTalkSendOnce)
 *   ③ 지금 그 대화면 주소를 바꾸지 않고(stay) 알림으로, 아니면 그 대화로 간다(go)
 *   ④ 옛 화면 주소 링크(☰ 서랍 '사업계획서' · '홈페이지')도 같은 길(lib/talk/talk-links.ts 표 → TalkFrame onClickCapture)
 * 칸 전부: (어디서 누르나: 대화 탭 같은 사업 · 대화 탭 사업 없음 · 대화 탭 다른 사업 · 다른 탭) × (보낼 말: 미니앱 · 계획서 · 홈페이지 · 없음)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const memory = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); } }; };

// ① 적기 + 알림 — 실제로 돌려 본다
const heard: string[] = [];
(globalThis as unknown as { window: unknown }).window = { dispatchEvent: (event: Event) => { heard.push(event.type); return true; } };
const keys: TalkSendKey[] = [...SEND_KEYS, ...MENU_SEND_KEYS];
assert.deepEqual([...MENU_SEND_KEYS], ["plan", "homepage"], "메뉴로 시작하는 일 = 계획서 · 홈페이지");
for (const key of keys) {
  const store = memory(), at = 1_000_000;
  heard.length = 0;
  assert.equal(queueTalkSend(store, key, at), true);
  assert.deepEqual(heard, [TALK_SEND_EVENT], `${key}: 적으면 이미 열린 대화 화면에 알린다(대화 탭에서 누른 메뉴)`);
  assert.equal(takeTalkSend(store, at + 10), TALK_ASKS[key], `${key}: 꺼내면 그 일의 첫마디`);
  assert.equal(takeTalkSend(store, at + 20), null, `${key}: 한 번만`);
  heard.length = 0;
  queueTalkSend(store, key, at, false);
  assert.deepEqual(heard, [], `${key}: 다른 대화로 옮겨 가며 적을 때는 알리지 않는다(지금 대화가 먼저 가져가지 않게)`);
}

// ③ 머물기 · 가기 — 칸 전부
const plan = { send: "plan" as const, planId: "p1" }, none = { send: "miniapp" as const, planId: null };
assert.deepEqual(talkLinkGo("/plan/talk?planId=p1", plan), { stay: true }, "대화 탭 같은 사업 → 지금 화면에서 보낸다");
assert.deepEqual(talkLinkGo("/plan/talk", none), { stay: true }, "대화 탭 + 사업 없는 메뉴 → 지금 화면에서 보낸다");
assert.deepEqual(talkLinkGo("/plan/talk/", none), { stay: true }, "끝 / 도 같은 대화");
assert.deepEqual(talkLinkGo("/plan/talk?planId=p2", plan), { stay: false, href: "/plan/talk?planId=p1" }, "대화 탭 다른 사업 → 그 사업의 대화로");
assert.deepEqual(talkLinkGo("/plan/files", none), { stay: false, href: TALK_PATH }, "다른 탭 → 대화로");
assert.deepEqual(talkLinkGo("/plan/my", plan), { stay: false, href: talkHref("p1") });

// ④ 옛 주소 표
assert.deepEqual(talkLinkAction("/plan/document?planId=p1"), { send: "plan", planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/homepage?planId=p1"), { send: "homepage", planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/chat?planId=p1"), { send: null, planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/studio?planId=p1&tab=plan"), { send: "plan", planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/studio?planId=p1&tab=homepage"), { send: "homepage", planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/studio?planId=p1&tab=finance"), { send: null, planId: "p1" });
assert.deepEqual(talkLinkAction("/plan/document?planId=../../x"), { send: "plan", planId: null }, "이상한 사업 번호는 버린다");
assert.equal(talkLinkAction("/plan/files"), null, "옛 주소가 아니면 그대로 따라간다");
assert.equal(talkLinkAction("https://example.com/plan/document"), null, "다른 사이트는 건드리지 않는다");

// ②④ 화면이 이 길 하나를 쓴다
const extras = read("app/plan/talk/use-talk-extras.ts");
assert.match(extras, /window\.addEventListener\(TALK_SEND_EVENT, take\)/, "대화 화면은 알림마다 꺼낸다");
assert.match(extras, /window\.removeEventListener\(TALK_SEND_EVENT, take\)/);
assert.match(extras, /if \(go\.stay\) \{ event\?\.preventDefault\(\); if \(action\.send\) queueTalkSend\(session\(\), action\.send\); return; \}/, "머물 때는 이동을 막고 알림으로");
assert.match(read("app/plan/talk/DrawerMiniapps.tsx"), /onClick=\{\(event\) => goTalkAction\(\{ send: "miniapp", planId: null \}, event\)\}/, "서랍 '새 미니앱 만들기'도 같은 길");
const frame = read("app/plan/talk/TalkFrame.tsx");
assert.match(frame, /onClickCapture=\{onLink\}/, "틀 안의 옛 주소 링크를 붙잡는다");
assert.match(frame, /const action = talkLinkAction\(anchor\.getAttribute\("href"\) \?\? "", window\.location\.origin\);/);
assert.match(frame, /goTalkAction\(action, event, \(href\) => router\.push\(href\)\)/);

// 대화 틀 안에서 적는 곳은 goTalkAction 하나(링크 onClick 이 따로 적으면 대화 탭에서 또 아무 일도 안 할 수 있다)
const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : []);
for (const file of walk("app/plan/talk")) {
  if (file.endsWith("use-talk-extras.ts")) continue;
  assert.doesNotMatch(read(file), /queueTalkSend\(/, `${file}: 메뉴에서 대화의 일을 시작할 때는 goTalkAction 을 쓴다`);
}

console.log("rule menu send on talk: passed");
