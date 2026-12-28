import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 앱 설정 동작 규칙(실제 AI 0 · 운영 DB 0 — 메모리 저장 · 가짜 신고 · 가짜 대화 기록).
 * 근거: 명세 05 의 7장 L(동작 이름 · 값) · 23 문서 C-11(언어 5개 · 신고 · 추가 대화 칸 구조).
 *   a) 동작 이름 · 값 이름   참고 앱 그대로 15가지 · 필수 값이 없으면 처리 전에 멈춘다
 *   b) 언어                 앱 코드 5개(en · ko · ja · tr · zh-Hant)만 · 다른 값은 거절
 *   c) 탭 순서               '대화'는 맨 앞 고정 · 5칸이 늘 다 있다 · 깨진 저장은 기본으로
 *   d) 대화방 · 추가 대화     알림 · 고정(5개까지) · 이름 · 보관 · 나가기 · 지우기(서버 대화 기록이 있으면 실제로 지운다) · 남의 것과 섞이지 않음
 *   e) 신고                  1:1 문의로 보낸다 · 그림은 data:image 만 3장까지 · 못 보내면 '보냈다'고 하지 않는다
 *   f) 복사 · 공유            민감한 글(인증번호 · 카드 · 계좌)은 1분 뒤 비우기 · 말풍선 복사도 같은 함수를 쓴다(TalkPress)
 *   화) 화면                닫았다 — 정한 언어 · 탭 순서를 읽는 곳이 없었다(2026-12-29 화면 점검). 주소는 내 설정으로 가고 서버 길은 그대로
 *   공) 대화의 복사 · 그림 카드  화면을 닫아도 돈다(TalkPress 의 복사 · share_screenshot → share-card → 공유창)
 *   g) 문 · 스위치 · 표       기본 꺼짐 · 운영자 문 · 공유 카드도 같은 문 · 동의표 · 운영 상태 · 탈퇴
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const A = await import("../lib/app-prefs/actions");
  const { looksSensitive } = await import("../lib/app-prefs/share-client");
  const { appPrefsEnabled } = await import("../lib/app-prefs/config");
  const { memoryDocs, runAction } = await import("../lib/system-actions/core");
  const store = memoryDocs(A.freshAppPrefs, A.normalizeAppPrefs);
  const sent: string[] = [];
  const cleared: string[] = [];
  let reportOk = true;
  let n = 0;
  const ctx = (owner: string) => ({ owner, now: new Date("2026-12-05T00:00:00Z"), store, random: () => `r${++n}`, report: { send: async (input: { body: string }) => { if (reportOk) sent.push(input.body); return reportOk; } }, history: { clear: async (key: string) => { cleared.push(`${owner}:${key}`); return 3; } } });
  const run = (owner: string, action: string, params: Record<string, unknown> = {}) => runAction(A.APP_PREFS_TABLE, { action, params }, ctx(owner));

  await rule("a) 참고 앱 동작 이름 · 값 그대로 · 필수 없으면 멈춤", async () => {
    assert.deepEqual(Object.keys(A.APP_PREFS_TABLE).sort(), [...A.APP_PREFS_ACTIONS].sort());
    assert.equal(A.APP_PREFS_ACTIONS.length, 15);
    assert.deepEqual(Object.keys(A.APP_PREFS_TABLE.share_screenshot.params), ["app", "message"]);
    assert.deepEqual(Object.keys(A.APP_PREFS_TABLE.copy_text.params), ["text", "sensitive"]);
    assert.deepEqual(Object.keys(A.APP_PREFS_TABLE.tab_layout_move.params), ["id", "after"]);
    for (const [name, def] of Object.entries(A.APP_PREFS_TABLE)) if (Object.values(def.params).some((p) => p.required)) assert.equal((await run("o-a", name)).status, 400, name);
  });
  await rule("b) 언어 5개(앱 코드)만", async () => {
    assert.deepEqual(A.LANGUAGES.map((l) => l.id), ["ko", "en", "ja", "tr", "zh-Hant"]);
    assert.equal((await run("o-a", "set_language", { language: "ja" })).status, 200);
    assert.equal((await store.read("o-a")).language, "ja");
    assert.equal((await run("o-a", "set_language", { language: "fr" })).status, 400);
  });
  await rule("c) 탭 순서 — 대화 고정 · 5칸 · 깨진 저장은 기본", async () => {
    assert.equal((await run("o-a", "tab_layout_move", { id: "talk", after: "my" })).result.ok, false);
    assert.equal((await run("o-a", "tab_layout_move", { id: "my", after: "talk" })).status, 200);
    assert.deepEqual((await store.read("o-a")).tabs, ["talk", "my", "explore", "people", "files"]);
    assert.deepEqual(A.normalizeAppPrefs({ tabs: ["my", "talk"] }).tabs, [...A.TABS]);
    assert.deepEqual(A.orderedTabs(["talk", "my", "explore", "people", "files"], A.TABS.map((id) => ({ id }))).map((t) => t.id), ["talk", "my", "explore", "people", "files"]);
  });
  await rule("d) 대화방 · 추가 대화", async () => {
    await run("o-a", "set_room_notifications", { room_id: "plan-1", muted: true });
    await run("o-a", "extra_conversation_rename", { id: "plan-1", title: "가게 준비" });
    for (let i = 0; i < 5; i++) assert.equal((await run("o-a", "set_room_pinned", { room_id: `p${i}`, pinned: true })).status, 200);
    assert.equal((await run("o-a", "set_room_pinned", { room_id: "p9", pinned: true })).result.ok, false, "고정 5개까지");
    await run("o-a", "extra_conversation_store", { id: "plan-1", stored: true });
    const doc = await store.read("o-a");
    assert.deepEqual(doc.rooms["plan-1"], { muted: true, title: "가게 준비", stored: true });
    assert.equal((await run("o-a", "extra_conversation_delete", { id: "plan-1" })).status, 200);
    assert.deepEqual(cleared, ["o-a:plan-1"], "그 계정 그 대화만 지운다");
    assert.equal((await run("o-a", "leave_room", { room_id: "p0" })).status, 200);
    assert.equal((await run("o-a", "leave_room", { room_id: "p0" })).result.ok, false);
    assert.deepEqual((await store.read("o-b")).rooms, {}, "남의 것과 섞이지 않음");
    assert.equal((await run("o-a", "set_room_pinned", { room_id: "../x", pinned: true })).status, 400, "방 번호 모양");
  });
  await rule("e) 신고 — 1:1 문의로 · 그림 · 실패 정직", async () => {
    const img = "data:image/jpeg;base64,AAAA";
    assert.equal((await run("o-a", "issue_report", { description: "답이 끊겨요", category: "chat", images: [img, "javascript:alert(1)"] })).status, 200);
    assert.match(sent.at(-1)!, /^\[문제 신고 · 대화\]\n답이 끊겨요\n\(그림 1장 첨부\)$/);
    assert.equal((await run("o-a", "issue_report", { description: "x", images: [img, img, img, img] })).status, 400, "4장은 거절");
    reportOk = false;
    assert.equal((await run("o-a", "issue_report", { description: "y" })).result.ok, false);
    reportOk = true;
    assert.equal((await store.read("o-a")).reports.length, 1);
  });
  await rule("f) 복사 · 공유 — 민감한 글 · 말풍선 복사 같은 함수", async () => {
    for (const text of ["인증번호 482913", "4111 1111 1111 1111", "110-123-456789"]) assert.ok(looksSensitive(text), text);
    assert.ok(!looksSensitive("내일 3시에 가게 열어요"));
    const copied = await run("o-a", "copy_text", { text: "123456", sensitive: true });
    assert.deepEqual((copied.result as unknown as { data: { copy: unknown } }).data.copy, { text: "123456", clearAfterMs: 60_000 });
    const shot = await run("o-a", "share_screenshot", { message: "안녕" });
    assert.match(JSON.stringify(shot.result), /share-card\?text=%EC%95%88%EB%85%95/);
    assert.match(read("app/plan/talk/TalkPress.tsx"), /await copyText\(target\.text\)/);
    assert.ok(!/navigator\.clipboard\.writeText\(target\.text\)/.test(read("app/plan/talk/TalkPress.tsx")));
  });
  await rule("화) 화면은 닫혔다 — 주소는 내 설정으로 · 제목이 잠깐도 보이지 않는다", () => {
    const page = read("app/plan/my/app-prefs/page.tsx");
    assert.match(page, /redirect\(settingsHome\(\(await talkPageGate\(\)\)\.ok, \(await headers\(\)\)\.get\("user-agent"\)\)\);/);
    for (const path of ["page.tsx", "loading.tsx"]) assert.doesNotMatch(read(`app/plan/my/app-prefs/${path}`), /title=|Panel|SubScreen|앱 설정/, `${path}: 닫은 화면을 그리지 않는다`);
    assert.match(read("app/plan/my/app-prefs/loading.tsx"), /export \{ default \} from "\.\.\/loading";/, "옮겨 갈 내 설정의 머리");
  });
  await rule("공) 화면을 닫아도 대화의 복사 · 그림 카드 공유는 돈다", async () => {
    const { copyText, shareCard, runClientEffect } = await import("../lib/app-prefs/share-client");
    const written: string[] = [], timers: number[] = [], shared: Array<{ files?: File[]; text?: string }> = [], asked: string[] = [];
    const old = { navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"), window: Object.getOwnPropertyDescriptor(globalThis, "window"), fetch: globalThis.fetch };
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (text: string) => { written.push(text); }, readText: async () => written.at(-1) }, canShare: () => true, share: async (data: { files?: File[]; text?: string }) => { shared.push(data); } } });
    Object.defineProperty(globalThis, "window", { configurable: true, value: { setTimeout: (_run: () => void, ms: number) => timers.push(ms) } });
    globalThis.fetch = (async (url: string) => { asked.push(url); return new Response(new Blob(["png"], { type: "image/png" })); }) as typeof fetch;
    try {
      assert.equal(await copyText("내일 3시에 가게 열어요"), true); assert.deepEqual([written, timers], [["내일 3시에 가게 열어요"], []]);
      assert.equal(await copyText("인증번호 482913"), true); assert.deepEqual(timers, [60_000], "민감한 글은 1분 뒤 비운다");
      assert.equal(await shareCard("/api/app-prefs/share-card?text=a", ""), "shared"); assert.equal(shared[0]!.files?.[0]?.type, "image/png");
      const made = await run("o-a", "share_screenshot", { message: "안녕" });
      await runClientEffect((made.result as unknown as { data: Record<string, unknown> }).data);
      assert.deepEqual(asked, ["/api/app-prefs/share-card?text=a", `/api/app-prefs/share-card?text=${encodeURIComponent("안녕")}`]); assert.equal(shared.length, asked.length, "서버 동작 → 그림 카드 → 공유창");
    } finally {
      for (const name of ["navigator", "window"] as const) { const before = old[name]; if (before) Object.defineProperty(globalThis, name, before); else Reflect.deleteProperty(globalThis, name); }
      globalThis.fetch = old.fetch;
    }
  });
  await rule("g) 문 · 스위치 · 표 · 탈퇴", () => {
    assert.equal(appPrefsEnabled({}), false); assert.equal(appPrefsEnabled({ APP_PREFS_ENABLED: "1" }), true);
    assert.match(read("app/api/app-prefs/route.ts"), /systemActionsHandlers\(/);
    assert.match(read("app/api/app-prefs/share-card/route.tsx"), /systemActionsGate\(\(\) => appPrefsEnabled\(\)\)/);
    assert.match(read("app/api/app-prefs/route.ts"), /enabled: \(\) => appPrefsEnabled\(\)/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/app-prefs"/);
    assert.match(read("lib/schema-readiness.ts"), /app_prefs_docs.*onlyWhen: \{ env: "APP_PREFS_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("app_prefs_docs", "owner_hash", ownerHash\)/);
    assert.match(read("supabase/migrations/20261204155140_app_prefs_docs.sql"), /revoke all .* from public, anon, authenticated/);
  });
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\napp-prefs rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
