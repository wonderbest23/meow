import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 연결별 권한 · 공유 · 설정 여는 카드 규칙 — 실제 AI 0 · 운영 DB 0(메모리 저장소).
 * 근거: 저장소 밖 명세 03 의 113 · 118 · 119 · 253 · 283 · 284줄(참고 앱 앱 코드 사실 save_connection_permission(provider, connection_id, kind, mode) · save_connection_sharing(source, audience)).
 *   a) R27 한 표        연결 × 묶음 둘(읽기 · 쓰기와 지우기) × 모드 셋(바로 하기 · 먼저 묻기 · 하지 않기) · 표에 없으면 묻기 · 늘 묻는 행동(결제 · 송금 · 최종 제출 · 삭제)은 '바로 하기'여도 묻는다
 *   h) 묶음 = 행동 종류를 나눈 것 — 되돌리기 어려운 상태 변경 표(guard.ts)가 정하는 행동 종류가 모두 한 묶음에 든다(읽기 = 찾아보기만)
 *   i) 예전 저장값 옮김 — 행동 하나마다 저장된 줄은 그대로 읽히고(엔진 표가 예전과 같다), 묶음을 저장하면 그 묶음의 예전 줄이 지워진다 · 겹치면 닫힌 쪽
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
  const { CONNECTION_KINDS, CONNECTION_GROUPS, CONNECTION_MODES, expandGroups, groupOf, savedModeFor, modesFor, cleanPermission, cleanPermissionTable, connectionModeAt, mayShareFromConnection, audienceFor, AI_FORBIDDEN_SETTING_ACTIONS, settingsLinkCard, cleanSettingsLinkCard, SETTINGS_TARGETS } = settings;
  const { checkAction } = await import("../lib/agent/run/guard");
  const { memoryConnectionPrefsStore } = await import("../lib/agent/connection-settings-store");
  const api = await import("../lib/agent/connection-settings-api");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { cleanTalkCard } = await import("../lib/talk/storage");

  await rule("a) 표에 없으면 묻기 · 늘 묻는 행동은 '바로 하기'여도 묻는다 · 묶음 둘 × 모드 셋만 저장", () => {
    assert.equal(savedModeFor({}, "naver", "look"), null, "빈칸은 null — 고른 단계대로(사장님 결정 2026-12-19)");
    assert.equal(savedModeFor({ naver: { look: "auto" } }, "naver", "look"), "auto");
    const writeAuto = expandGroups({ naver: { write: "auto" } });
    for (const kind of ["pay", "transfer", "submit_final", "delete"] as const) {
      assert.deepEqual(modesFor(kind), ["ask", "off"], kind);
      assert.equal(savedModeFor({ naver: { [kind]: "auto" } } as never, "naver", kind), "ask", `${kind} 표에 auto 가 있어도 묻기`);
      assert.equal(savedModeFor(writeAuto, "naver", kind), "ask", `쓰기 묶음이 바로 하기여도 ${kind} 는 묻기`);
      assert.equal(savedModeFor(expandGroups({ naver: { write: "off" } }), "naver", kind), "off", `쓰기 묶음을 꺼 두면 ${kind} 도 하지 않음`);
    }
    assert.equal(savedModeFor(writeAuto, "naver", "fill"), "auto"); assert.equal(savedModeFor(writeAuto, "naver", "look"), null, "쓰기 묶음은 읽기에 닿지 않는다(읽기는 빈칸 그대로)");
    assert.deepEqual(CONNECTION_GROUPS.map((group) => group.id), ["read", "write"], "묶음은 둘");
    assert.deepEqual(CONNECTION_MODES.map((mode) => mode.id), ["auto", "ask", "off"], "모드는 셋");
    assert.equal(typeof cleanPermission("없는연결", { kind: "read", mode: "ask" }), "string");
    for (const kind of ["fly", "look", "pay"]) assert.equal(typeof cleanPermission("naver", { kind, mode: "ask" }), "string", `묶음이 아닌 '${kind}' 는 저장하지 않는다`);
    assert.equal(typeof cleanPermission("naver", { kind: "read", mode: "maybe" }), "string");
    const ok = cleanPermission("naver", { kind: "write", mode: "off" });
    assert.ok(typeof ok !== "string" && ok.mode === "off" && ok.group === "write");
    assert.ok(CONNECTION_GROUPS.every((item) => item.glyph && item.label && item.line), "줄마다 이름 · 아이콘 · 한 줄");
  });

  await rule("h) 묶음 = 행동 종류를 나눈 것 — 되돌리기 어려운 상태 변경 표가 정하는 행동 종류가 모두 한 묶음에 든다(읽기 = 찾아보기만)", async () => {
    const { IRREVERSIBLE_TABLE, actionKindOf } = await import("../lib/agent/run/guard");
    for (const item of CONNECTION_KINDS) assert.equal(CONNECTION_GROUPS.filter((group) => group.kinds.includes(item.id)).length, 1, `${item.id} 는 묶음 하나에만`);
    assert.deepEqual(CONNECTION_GROUPS.find((group) => group.id === "read")!.kinds, ["look"]);
    const kinds = new Set(CONNECTION_KINDS.map((item) => item.id as string));
    for (const row of IRREVERSIBLE_TABLE) if (kinds.has(row.action)) assert.equal(groupOf(row.action as never), "write", `되돌리기 어려운 '${row.kind}'(${row.action}) 는 쓰기 · 지우기 묶음`);
    assert.equal(typeof actionKindOf, "function");
  });

  await rule("i) 예전 저장값 옮김 — 행동 하나마다 저장된 줄은 그대로 읽히고, 묶음을 저장하면 그 묶음의 예전 줄이 지워진다 · 겹치면 닫힌 쪽", async () => {
    const { prefsFromRows } = await import("../lib/agent/connection-settings-store");
    const oldRows = [{ connection_id: "naver", setting: "permission:look", value: "auto" }, { connection_id: "naver", setting: "permission:send", value: "off" }, { connection_id: "naver", setting: "permission:fill", value: "auto" }, { connection_id: "instagram", setting: "permission:pay", value: "off" }];
    const before = prefsFromRows(oldRows);
    assert.deepEqual(before.permissions, { naver: { look: "auto", send: "off", fill: "auto" }, instagram: { pay: "off" } }, "엔진 표가 예전 저장값과 똑같다");
    const view = api.connectionSettingsView("naver", before, "none")!;
    assert.deepEqual(view.permissions.map((row) => [row.kind, row.mode]), [["read", "auto"], ["write", "off"]], "화면의 묶음 값 — 예전 줄 가운데 닫힌 쪽");
    const store = memoryConnectionPrefsStore(new Map([["own", oldRows.map((row) => ({ ...row }))]]));
    await store.savePermission("own", "naver", "write", "ask");
    const after = await store.read("own");
    assert.deepEqual(after.legacy.naver, { look: "auto" }, "쓰기 묶음의 예전 줄(보내기 · 칸 채우기)은 지워지고 읽기 줄은 남는다");
    assert.equal(savedModeFor(after.permissions, "naver", "send"), "ask"); assert.equal(savedModeFor(after.permissions, "naver", "look"), "auto");
    assert.deepEqual(after.legacy.instagram, { pay: "off" }, "다른 연결의 예전 줄은 그대로");
    // 겹치면 닫힌 쪽 — 지우지 못한 예전 줄이 남아도 더 열리지 않는다
    assert.equal(savedModeFor(prefsFromRows([...oldRows, { connection_id: "naver", setting: "permission:write", value: "auto" }]).permissions, "naver", "send"), "off");
    assert.ok(!read(MIGRATION).includes("permission:read"), "운영 DB 표 · 제약은 그대로(묶음 이름도 기존 'permission:<글자>' 제약 안)");
    assert.match("permission:write", /^permission:[a-z_]{2,20}$/);
  });

  const shop = "https://smartstore.naver.com/shop";
  const page = (elements: Array<{ label: string; kind: "button" | "link"; submit?: boolean }>) => ({ url: shop, title: "", text: "가게", elements: elements.map((el, index) => ({ ...el, rect: { x: 0, y: index * 50, w: 100, h: 40 } })), focused: null });
  const base = (obs: ReturnType<typeof page>) => ({ observation: obs, allow: ["naver.com"], allowedTexts: [], typing: "free" as const });
  const link = page([{ label: "자세히 보기", kind: "link" }]);
  const click = { kind: "click" as const, x: 10, y: 10 };

  await rule("b) 엔진이 걸음 직전에 표를 본다 — 끄기 막음 · 묻기 승인 카드 · 알아서 통과 · 연결 밖은 상관없음 · 표 없으면 예전", () => {
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: { naver: { look: "off" } } }).verdict, "block");
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: { naver: {} } }).verdict, "allow", "표에 없으면 고른 단계대로(사장님 결정 2026-12-19 — 예전에는 묻기)");
    assert.equal(checkAction(click, { ...base(link), autonomy: "ask_all", connectionModes: { naver: {} } }).verdict, "ask", "표에 없으면 고른 단계대로 — 다 물어보기는 묻는다");
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: { naver: { look: "ask" } } }).verdict, "ask", "먼저 묻기로 정해 두면 단계가 최대한 알아서여도 묻는다");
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
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: { naver: {} } }).verdict, checkAction(click, { ...base(send), autonomy: "max_auto" }).verdict, "빈칸이면 표가 없는 것과 같다(사장님 결정 2026-12-19)");
    assert.equal(checkAction(click, { ...base(send), autonomy: "ask_irreversible", connectionModes: { naver: {} } }).verdict, "ask", "빈칸 · 기본 단계 — 보내기는 묻는다");
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: { naver: { send: "ask" } } }).verdict, "ask", "먼저 묻기로 정해 두면 묻는다");
    assert.equal(checkAction(click, { ...base(pay), autonomy: "max_auto", connectionModes: { naver: {} } }).verdict, "ask", "빈칸이어도 결제는 묻는다");
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: { naver: { send: "off" } } }).verdict, "block");
  });

  await rule("j) 엔진이 묶음 표를 본다 — 묶음으로 저장 → 작업 서버로 가는 표 → 걸음 직전 검사(읽기 · 쓰기 걸음은 되돌리기 어려운 상태 변경 표가 가른다)", async () => {
    const { actionKindOf } = await import("../lib/agent/run/guard");
    assert.equal(groupOf(actionKindOf(click, link) as never), "read", "되돌릴 수 있는 링크 누르기는 읽기 걸음");
    const store = memoryConnectionPrefsStore();
    const id = { userId: "u", email: "op@x", ownerHash: "own" };
    const deps = { env: ON, isOperator: (email: string | null) => email === "op@x", store };
    await store.savePermission("own", "naver", "read", "off");
    await store.savePermission("own", "naver", "write", "auto");
    const table = cleanPermissionTable(await api.runnerPermissionTable(id, deps));
    assert.equal(checkAction(click, { ...base(link), autonomy: "max_auto", connectionModes: table }).verdict, "block", "읽기 하지 않기 → 읽는 걸음 막음");
    const send = page([{ label: "보내기", kind: "button", submit: true }]), pay = page([{ label: "결제하기", kind: "button", submit: true }]);
    assert.equal(checkAction(click, { ...base(send), autonomy: "ask_all", connectionModes: table }).verdict, "allow", "쓰기 바로 하기 → 보내기는 묻지 않음");
    assert.equal(checkAction(click, { ...base(pay), autonomy: "max_auto", connectionModes: table }).verdict, "ask", "쓰기 바로 하기여도 결제는 묻는다");
    await store.savePermission("own", "naver", "write", "off");
    const closed = cleanPermissionTable(await api.runnerPermissionTable(id, deps));
    assert.equal(checkAction(click, { ...base(send), autonomy: "max_auto", connectionModes: closed }).verdict, "block", "쓰기 하지 않기 → 보내기 막음");
  });

  await rule("c) 작업 서버로 — 스위치 · 운영자일 때만 싣고, 작업 서버는 표를 다시 거른다", async () => {
    const store = memoryConnectionPrefsStore();
    await store.savePermission("own", "naver", "read", "auto");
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
    assert.ok(view.permissions.every((row) => row.mode === null && row.unset && row.modeLabel === "기본 설정"), "처음엔 모두 빈칸 — 기본 설정(고른 단계대로 · 사장님 결정 2026-12-19)");
    assert.deepEqual(view.permissions.map((row) => row.kind), ["read", "write"], "줄은 묶음 둘");
    assert.ok(view.permissions.every((row) => row.modes.map((mode) => mode.id).join() === "auto,ask,off"), "묶음마다 모드 셋");
    assert.match(view.note, /최종 제출 · 삭제는 '허용'이어도 늘 먼저 묻고, 결제 · 송금은 직접 누르시게 넘겨요/, "늘 묻는 줄 — 누가 누르나는 표 그대로(scripts/press-claims-match-table.test.ts)");
    assert.equal(view.sharing.audience, "none");
    const saved = await api.saveConnectionPermission(id, "naver", { kind: "read", mode: "auto" }, deps);
    assert.equal((saved.body as typeof view).permissions.find((row) => row.kind === "read")!.mode, "auto");
    assert.equal((await api.saveConnectionPermission(id, "naver", { kind: "pay", mode: "auto" }, deps)).status, 400);
    const shared = await api.saveConnectionSharing(id, "naver", { audience: "by_level" }, deps);
    assert.equal((shared.body as typeof view).sharing.audience, "by_level");
    assert.equal((await api.saveConnectionSharing(id, "naver", { audience: "everyone" }, deps)).status, 400);
    assert.equal((await store.read("other")).sharing.naver, undefined, "남의 표는 그대로");
    // 목록은 연결한 서비스만(2026-12-20 · scripts/rule-final-ui-pass.test.ts U3) — 네이버를 연결한 계정으로 같은 값을 본다
    const list = await api.readConnectionSettingsList(id, { ...deps, connectedIds: async () => new Set(["naver"]) });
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
