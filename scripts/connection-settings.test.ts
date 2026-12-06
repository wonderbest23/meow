import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 연결별 권한 · 공유 · 설정 여는 카드 규칙 — 실제 AI 0 · 운영 DB 0(메모리 저장소).
 * 근거: 저장소 밖 명세 03 의 113 · 118 · 119 · 253 · 283 · 284줄(참고 앱 앱 코드 사실 save_connection_permission(provider, connection_id, kind, mode) · save_connection_sharing(source, audience)).
 *   a) R27 한 표        연결 × 행동 × 모드(알아서 · 묻기 · 끄기) · 표에 없으면 묻기 · 늘 묻는 행동(결제 · 송금 · 최종 제출 · 삭제)은 '알아서'를 못 고른다(저장도 거절)
 *   b) 엔진이 본다      guard.checkAction 이 걸음 직전에 그 표를 본다 — 끄기 → 막음 · 묻기 → 승인 카드(단계가 '최대한 알아서'여도) · 알아서 → 묻지 않음(단계가 '다 물어보기'여도). 연결 밖 사이트는 표와 상관없다
 *                      표가 없으면(스위치 꺼짐) 예전 그대로. 결제 버튼은 표가 '알아서'여도 묻는다 · 꺼 두면 묻지도 않고 막는다
 *   c) 작업 서버로       서버가 표를 읽어 POST /runs 에 싣는다(스위치 · 운영자일 때만) — 작업 서버는 표를 다시 거른다(모르는 칸 · 고를 수 없는 '알아서' 버림)
 *   d) R26 공유 기본값   '말하지 않음' — 공개 범위에 따라여도 '처음 만난 사이'(1단계)에겐 안 된다
 *   e) R6 AI 는 못 바꿈  대화 도구 어디에도 save_* · vault_* 같은 바꾸는 이름이 없다 · open_settings 는 운영자 + 스위치에서만 · 카드 주소는 표에서만 나온다(저장된 다른 주소 버림)
 *   f) 길 · 문           스위치가 꺼졌거나 운영자가 아니면 404 · 로그인 없으면 401 · 저장은 같은 몸통 {kind, mode} · {audience}
 *   g) SQL · 동의표 · 탈퇴 · 운영 상태
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MIGRATION = "supabase/migrations/20261207170000_connection_prefs_login_sessions.sql";
const ON = { AGENT_CONNECTION_SETTINGS_ENABLED: "1" };

async function main() {
  const settings = await import("../lib/agent/connection-settings");
  const { CONNECTION_KINDS, modeFor, modesFor, cleanPermission, cleanPermissionTable, connectionModeAt, mayShareFromConnection, audienceFor, AI_FORBIDDEN_SETTING_ACTIONS, settingsLinkCard, cleanSettingsLinkCard, SETTINGS_TARGETS } = settings;
  const { checkAction } = await import("../lib/agent/run/guard");
  const { memoryConnectionPrefsStore } = await import("../lib/agent/connection-settings-store");
  const api = await import("../lib/agent/connection-settings-api");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { cleanTalkCard } = await import("../lib/talk/storage");

  await rule("a) 표에 없으면 묻기 · 늘 묻는 행동은 '알아서' 없음 · 저장도 거절", () => {
    assert.equal(modeFor({}, "naver", "look"), "ask");
    assert.equal(modeFor({ naver: { look: "auto" } }, "naver", "look"), "auto");
    for (const kind of ["pay", "transfer", "submit_final", "delete"] as const) {
      assert.deepEqual(modesFor(kind), ["ask", "off"], kind);
      assert.equal(typeof cleanPermission("naver", { kind, mode: "auto" }), "string", `${kind} auto 는 거절`);
      assert.equal(modeFor({ naver: { [kind]: "auto" } } as never, "naver", kind), "ask", `${kind} 표에 auto 가 있어도 묻기`);
    }
    assert.deepEqual(modesFor("look"), ["auto", "ask", "off"]);
    assert.equal(typeof cleanPermission("없는연결", { kind: "look", mode: "ask" }), "string");
    assert.equal(typeof cleanPermission("naver", { kind: "fly", mode: "ask" }), "string");
    assert.equal(typeof cleanPermission("naver", { kind: "look", mode: "maybe" }), "string");
    const ok = cleanPermission("naver", { kind: "send", mode: "off" });
    assert.ok(typeof ok !== "string" && ok.mode === "off" && ok.kind === "send");
    assert.ok(CONNECTION_KINDS.every((item) => item.glyph && item.label), "줄마다 이름 · 아이콘");
  });

  const shop = "https://smartstore.naver.com/shop";
  const page = (elements: Array<{ label: string; kind: "button" | "link"; submit?: boolean }>) => ({ url: shop, title: "", text: "가게", elements: elements.map((el, index) => ({ ...el, rect: { x: 0, y: index * 50, w: 100, h: 40 } })), focused: null });
  const base = (obs: ReturnType<typeof page>) => ({ observation: obs, allow: ["naver.com"], allowedTexts: [], typing: "free" as const });
  const link = page([{ label: "자세히 보기", kind: "link" }]);
  const click = { kind: "click" as const, x: 10, y: 10 };

  await rule("b) 엔진이 걸음 직전에 표를 본다 — 끄기 막음 · 묻기 승인 카드 · 알아서 통과 · 연결 밖은 상관없음 · 표 없으면 예전", () => {
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: { naver: { look: "off" } } }).verdict, "block");
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: { naver: {} } }).verdict, "ask", "표에 없으면 묻기(단계가 최대한 알아서여도)");
    assert.equal(checkAction(click, { ...base(link), autonomy: "ask_all", connectionModes: { naver: { look: "auto" } } }).verdict, "allow", "알아서면 단계가 다 물어보기여도 통과");
    assert.equal(checkAction(click, { ...base(link), autonomy: "ask_irreversible" }).verdict, "allow", "표가 없으면 예전 그대로");
    const other = { ...link, url: "https://example.com/" };
    assert.equal(checkAction(click, { observation: other, allow: ["example.com"], allowedTexts: [], typing: "free", autonomy: "max_auto", connectionModes: { naver: { look: "off" } } }).verdict, "allow", "연결 밖 사이트는 표와 상관없다");
    // 다른 연결 사이트로 가는 걸음은 가는 곳의 칸을 본다
    assert.equal(checkAction({ kind: "navigate", url: "https://www.instagram.com/" }, { ...base(link), autonomy: "max_auto", connectionModes: { instagram: { look: "off" } } }).verdict, "block");
  });

  await rule("b) 되돌리기 어려운 버튼 — 결제는 표가 무엇이든 묻고 · 꺼 두면 막고 · 보내기는 '알아서'면 엔진이 누른다", () => {
    const pay = page([{ label: "결제하기", kind: "button", submit: true }]);
    assert.equal(checkAction(click, { ...base(pay), autonomy: "max_auto", connectionModes: { naver: { pay: "auto" } as never } }).verdict, "ask");
    assert.equal(checkAction(click, { ...base(pay), autonomy: "max_auto", connectionModes: { naver: { pay: "off" } } }).verdict, "block");
    const send = page([{ label: "보내기", kind: "button", submit: true }]);
    assert.equal(checkAction(click, { ...base(send), autonomy: "ask_all", connectionModes: { naver: { send: "auto" } } }).verdict, "allow");
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: { naver: {} } }).verdict, "ask");
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: { naver: { send: "off" } } }).verdict, "block");
  });

  await rule("c) 작업 서버로 — 스위치 · 운영자일 때만 싣고, 작업 서버는 표를 다시 거른다", async () => {
    const store = memoryConnectionPrefsStore();
    await store.savePermission("own", "naver", "look", "auto");
    const id = { userId: "u", email: "op@x", ownerHash: "own" };
    const deps = { env: ON, isOperator: (email: string | null) => email === "op@x", store };
    assert.deepEqual(await api.runnerPermissionTable(id, deps), { naver: { look: "auto" } });
    assert.equal(await api.runnerPermissionTable(id, { ...deps, env: {} }), null, "스위치 꺼짐 → 싣지 않음");
    assert.equal(await api.runnerPermissionTable({ ...id, email: "guest@x" }, { ...deps, env: { ...ON, OPEN_ALL_TO_SIGNED_IN: "0" } }), null, "운영자 아님 → 싣지 않음 — 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
    const broken = { ...store, read: async () => { throw new Error("down"); } };
    assert.deepEqual(await api.runnerPermissionTable(id, { ...deps, store: broken }), {}, "못 읽으면 빈 표(모두 묻기)");
    assert.deepEqual(cleanPermissionTable({ naver: { look: "auto", pay: "auto", fly: "ask" }, nowhere: { look: "off" }, instagram: "x" }), { naver: { look: "auto" } });
    const service = read("lib/agent/remote/service.ts"), core = read("scripts/agent-runner/remote/core.ts"), runner = read("lib/agent/run/runner.ts");
    assert.match(service, /runnerPermissions\(identity!, deps\)/);
    assert.match(core, /cleanPermissionTable\(raw\.permissions\)/);
    assert.match(runner, /connectionModes: this\.opts\.connectionModes \?\? null/);
  });

  await rule("d) 공유 기본값 '말하지 않음' · 공개 범위에 따라여도 처음 만난 사이엔 안 함", () => {
    assert.equal(audienceFor({}, "naver"), "none");
    assert.equal(mayShareFromConnection({}, "naver", 4), false);
    assert.equal(mayShareFromConnection({ naver: "by_level" }, "naver", 1), false);
    assert.equal(mayShareFromConnection({ naver: "by_level" }, "naver", 2), true);
    assert.equal(mayShareFromConnection({ naver: "by_level" }, "instagram", 4), false, "다른 연결은 기본값");
  });

  await rule("e) AI 는 못 바꾼다 — 바꾸는 이름은 도구에 없고 · 여는 카드는 운영자 + 스위치에서만 · 주소는 표에서만", async () => {
    const names = TALK_TOOLS.map((tool) => tool.name);
    for (const forbidden of AI_FORBIDDEN_SETTING_ACTIONS) assert.ok(!names.includes(forbidden), `${forbidden} 가 대화 도구에 있다`);
    assert.ok(!names.some((name) => /^(vault_|set_|save_(connection|friend|clone|notification))/.test(name)), "설정을 바꾸는 save_ · vault_ · set_ 도구가 없다(사업 정보 저장 save_facts 는 설정이 아니다)");
    const tool = TALK_TOOLS.find((item) => item.name === "open_settings")!;
    const ctx = (settingsCards?: boolean) => ({ ownerHash: "o", planId: null, said: [], store: {} as never, remoteAvailable: false, now: () => new Date(), emit: () => undefined, ...(settingsCards === undefined ? {} : { settingsCards }) });
    assert.ok(!readyTools(TALK_TOOLS, ctx()).some((item) => item.name === "open_settings"), "기본은 안 보임");
    assert.ok(readyTools(TALK_TOOLS, ctx(true)).some((item) => item.name === "open_settings"));
    const cards: unknown[] = [];
    const result = await tool.run!({ ...ctx(true), emit: (event: { type: string; card?: unknown }) => { if (event.type === "card") cards.push(event.card); } } as never, { target: "connection", connection: "naver" }, "call-1") as { status: string };
    assert.equal(result.status, "shown");
    assert.deepEqual(cards, [{ kind: "settings", id: "call-1", target: "connection", title: "네이버 연결 권한", line: SETTINGS_TARGETS.connection.line, href: "/plan/my/connection-settings/naver" }]);
    assert.equal((await tool.run!(ctx(true) as never, { target: "everything" }, "c2") as { status: string }).status, "refused");
    // 저장된 카드의 주소를 바꿔도 표의 주소로 되돌린다
    const tampered = cleanTalkCard({ ...settingsLinkCard("vault", "c3"), href: "https://evil.example/" });
    assert.deepEqual(tampered, settingsLinkCard("vault", "c3"));
    assert.equal(cleanSettingsLinkCard({ kind: "settings", id: "c4", target: "nope", title: "t", line: "l", href: "/" }), null);
    assert.match(read("app/api/talk/route.ts"), /settingsCards: sees && connectionSettingsEnabled\(\)/);
    assert.match(read("app/plan/talk/TalkCards.tsx"), /card\.kind === "settings"\) return <TalkSettingsCard/);
  });

  await rule("f) 길 · 문 — 스위치 꺼짐 · 운영자 아님 404, 로그인 없음 401, 같은 몸통으로 저장", async () => {
    const store = memoryConnectionPrefsStore();
    const id = { userId: "u", email: "op@x", ownerHash: "own" };
    const deps = { env: ON, isOperator: (email: string | null) => email === "op@x", store };
    assert.equal((await api.readConnectionSettings(id, "naver", { ...deps, env: {} })).status, 404);
    assert.equal((await api.readConnectionSettings({ ...id, email: "g@x" }, "naver", { ...deps, env: { ...ON, OPEN_ALL_TO_SIGNED_IN: "0" } })).status, 404, "모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
    assert.equal((await api.readConnectionSettings(null, "naver", deps)).status, 401);
    assert.equal((await api.readConnectionSettings(id, "nowhere", deps)).status, 404);
    const first = await api.readConnectionSettings(id, "naver", deps);
    assert.equal(first.status, 200);
    const view = first.body as import("../lib/agent/connection-settings-api").ConnectionSettingsView;
    assert.ok(view.permissions.every((row) => row.mode === "ask"), "처음엔 모두 묻기");
    assert.equal(view.sharing.audience, "none");
    assert.deepEqual(view.permissions.find((row) => row.kind === "pay")!.modes.map((mode) => mode.id), ["ask", "off"]);
    const saved = await api.saveConnectionPermission(id, "naver", { kind: "look", mode: "auto" }, deps);
    assert.equal((saved.body as typeof view).permissions.find((row) => row.kind === "look")!.mode, "auto");
    assert.equal((await api.saveConnectionPermission(id, "naver", { kind: "pay", mode: "auto" }, deps)).status, 400);
    const shared = await api.saveConnectionSharing(id, "naver", { audience: "by_level" }, deps);
    assert.equal((shared.body as typeof view).sharing.audience, "by_level");
    assert.equal((await api.saveConnectionSharing(id, "naver", { audience: "everyone" }, deps)).status, 400);
    assert.equal((await store.read("other")).sharing.naver, undefined, "남의 표는 그대로");
    const list = await api.readConnectionSettingsList(id, deps);
    assert.ok("items" in list.body && list.body.items.find((item) => item.id === "naver")!.changed === 1);
    for (const file of ["app/api/agent/connections/[id]/permissions/route.ts", "app/api/agent/sharing/connections/[source]/route.ts"]) assert.match(read(file), /crossSiteBlocked\(request\)/, `${file} 다른 사이트 요청 막음`);
  });

  await rule("g) SQL · 동의표 · 탈퇴 · 운영 상태 · 화면은 운영자 + 스위치", () => {
    const sql = read(MIGRATION);
    assert.match(sql, /create table if not exists public\.agent_connection_prefs/);
    assert.match(sql, /primary key \(owner_hash, connection_id, setting\)/);
    assert.match(sql, /enable row level security/);
    assert.match(sql, /revoke all on public\.agent_connection_prefs from public, anon, authenticated/);
    const routes = read("lib/consent/ai-routes.ts");
    for (const path of ["/api/agent/connections/[id]/permissions", "/api/agent/sharing/connections/[source]", "/api/agent/connection-settings"]) assert.ok(routes.includes(`path: "${path}"`), path);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("agent_connection_prefs", "owner_hash", ownerHash\)/);
    assert.match(read("lib/schema-readiness.ts"), /20261207170000_connection_prefs_login_sessions\.sql[^\n]*onlyWhen/);
    for (const file of ["app/plan/my/connection-settings/page.tsx", "app/plan/my/connection-settings/[id]/page.tsx"]) { assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file); assert.match(read(file), /notFound\(\)/); }
    assert.match(read("app/plan/my/page.tsx"), /gate\.sees && connectionSettingsEnabled\(\) \? \[/);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nconnection-settings: all rules pass");
}

main().catch((error) => { console.error(error); process.exit(1); });
