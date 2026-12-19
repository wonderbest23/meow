import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/*
 * 마지막 화면 다듬기(2026-12-20 · 39화면 사용성 점검) — 고친 흠마다 일반 규칙 하나. 규칙을 먼저 걸고 고쳤다(고치기 전에는 떨어졌다).
 *   U1 문의 화면 — 글 칸 · [문의 접수]는 48 이상(작은 칸 data-size="compact" 금지) · 문의 종류는 옆으로 밀리는 칩 한 줄(누르는 자리 44 이상)
 *   U2 내 계정 이용 상태 띠 — 그 계정에 실제로 맞을 때만(결제 완료 사업계획서 주문이 있을 때 · 확인 실패는 경고). 운영자 · 데모의 '모두 열림'만으로는 띠가 없다
 *   U3 연결 권한 · 공유 — 연결한 서비스만 줄이 된다. 하나도 없으면 가운데 빈 화면 하나(제목 + 연결 화면으로 가는 단추)
 *   U4 알림 종류 — 줄마다 필요한 기능 스위치를 적고, 꺼진 기능의 줄은 그리지 않는다(거르는 곳 하나)
 *   U5 대화 기록이 어디 있나 — 서버 대화 기록이 켜져 있으면(운영 wrangler.jsonc) 어느 안내도 '기기에만 · 서버에 저장하지 않음'이라고 하지 않는다
 *   U6 문의 화면 자주 묻는 질문 — 보이는 질문은 지금 탭 이름만 쓰고(대화 · 찾아보기 · 사람 · 모음함 · 내 설정), 이동 단추 주소는 있는 화면이다
 */
let failed = 0;
const rules: Array<() => Promise<void>> = [];
function rule(name: string, body: () => void | Promise<void>) {
  rules.push(async () => { try { await body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } });
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
function decl(css: string, selector: string): Record<string, string> {
  const plain = bare(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of plain.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const TAP = 44;

rule("U1 문의 화면 — 글 칸 · 접수 단추 48 이상 · 문의 종류는 칩 한 줄(누르는 자리 44 이상)", () => {
  const page = code("app/account/support/SupportCenter.tsx"), css = read("app/account/support/support.module.css");
  const look = JSON.parse(read("lib/look/sub-v2-help.json")).support;
  assert.ok(!/data-size="compact"/.test(page), "글 칸에 작은 칸(compact 32)을 쓰지 않는다");
  assert.match(page, /<TextField id="support-subject" data-size="large"/, "제목 칸 = 큰 칸(48)");
  assert.match(page, /<AppButton variant="primary" size="large" className=\{styles\.primary\} type="submit"/, "[문의 접수] = 큰 단추(48)");
  assert.match(read("components/app-field.module.css"), /\[data-size=large\] \{ height:48px;/, "큰 칸은 48");
  assert.match(read("components/app-button.module.css"), /\[data-size=large\] \{ height:48px; min-height:48px;/, "큰 단추는 48");
  const types = decl(css, ".types");
  assert.equal(types.display, "flex"); assert.equal(types["flex-wrap"], "nowrap", "한 줄"); assert.equal(types["overflow-x"], "auto", "옆으로 밀린다");
  assert.ok(!/@media[^{]*\{[^@]*\.types\s*\{/.test(bare(css)), "휴대폰에서 다시 여러 줄(격자)로 바꾸지 않는다");
  const tile = decl(css, ".typeTile");
  assert.equal(tile["min-height"], look.tile); assert.ok(parseFloat(look.tile) >= TAP, `칩 높이 ${look.tile} ≥ ${TAP}`); assert.equal(tile.flex, "none", "칩은 줄어들지 않는다(글이 잘리지 않게)");
  // 칩 줄은 옆으로 미는 줄 — 큰 글씨 화면 규칙(scripts/ui-rules.d/big-text-settings.mjs)이 아는 표시 [data-scroll-x] 를 단다(줄 밖 칩은 밀어서 본다)
  assert.match(page, /<div className=\{styles\.types\} role="radiogroup" aria-labelledby="support-category-label" data-support-types="" data-scroll-x="" ref=\{typesRef\}>/, "칩 줄 = 옆으로 미는 줄 표시");
});

rule("U2 내 계정 이용 상태 띠 — 그 계정에 맞을 때만", async () => {
  assert.ok(existsSync(new URL("../app/plan/me/usage-band.ts", import.meta.url)), "띠를 정하는 곳 하나(app/plan/me/usage-band.ts)");
  const { usageBand } = await import("../app/plan/me/usage-band");
  const { PLAN_PRODUCT_NAME } = await import("../lib/payments/plan-orders");
  const { BUNDLE_PRODUCT_NAME, DOMAIN_PRODUCT_NAME } = await import("../lib/payments/domain");
  const order = (orderName: string, status: string) => ({ orderId: "o", orderName, amount: 1, status, createdAt: "", paidAt: null, method: null });
  for (const usage of ["all", "some", "free"] as const) {
    assert.equal(usageBand(usage, []), null, `${usage}: 결제 완료 주문이 없으면 띠 없음(운영자 · 데모의 '모두 열림'이라도)`);
    assert.equal(usageBand(usage, null), null, `${usage}: 결제 내역을 아직 못 읽었으면 띠 없음`);
    assert.equal(usageBand(usage, [order(PLAN_PRODUCT_NAME, "canceled"), order(DOMAIN_PRODUCT_NAME, "done")]), null, `${usage}: 취소된 계획서 · 다른 상품만이면 띠 없음`);
  }
  assert.equal(usageBand("free", [order(PLAN_PRODUCT_NAME, "done")]), "some", "결제한 계획서가 있으면 '결제한 사업계획서 이용 중'");
  assert.equal(usageBand("some", [order(BUNDLE_PRODUCT_NAME, "done")]), "some");
  assert.equal(usageBand("all", [order(PLAN_PRODUCT_NAME, "done")]), "all", "모두 열림 + 실제 결제 주문 = '모든 사업계획서'");
  assert.equal(usageBand("unknown", null), "unknown", "확인 실패는 경고 띠 그대로");
  const page = code("app/plan/me/page.tsx");
  assert.match(page, /const band = usageBand\(account\.usage, payments\);/, "화면은 이 함수 하나로 정한다");
  assert.match(page, /\{band && <p className=\{styles\.usage\} data-usage=\{band\}/, "띠는 band 가 있을 때만(대신 넣는 글 없음)");
});

rule("U2b 내 계정 '전문 보기' — 누르는 자리 44 이상(글 · 동의 문구는 그대로)", () => {
  const doc = decl(read("components/ai-consent/ai-consent-row.module.css"), ".text > .doc");
  assert.equal(doc["min-height"], `${TAP}px`); assert.equal(doc.display, "inline-flex"); assert.equal(doc["align-items"], "center");
});

rule("U3 연결 권한 · 공유 — 연결한 서비스 · 기본값에서 바꾼 연결 · 로그인을 저장하지 않는 곳은 늘 보이고, 나머지 없으면 가운데 빈 화면 하나", async () => {
  // 까닭(2026-12-20 독립 대조 FAIL): '연결한 것만'으로 거르자 엔진에 실리는 저장된 권한(연결이 없어도 사이트 주소로 적용 — connection-settings.ts connectionModeAt)이
  //   화면에서 사라져 보지도 바꾸지도 못했고, 로그인을 저장하지 않는 곳(홈택스)은 영영 줄이 없었다. 금고를 못 읽으면 숨기지 않는다(안전한 쪽 = 전체)
  const { memoryConnectionPrefsStore } = await import("../lib/agent/connection-settings-store");
  const api = await import("../lib/agent/connection-settings-api");
  const { AGENT_CONNECTIONS } = await import("../lib/agent/connections");
  const { CONNECTION_GROUPS, CONNECTION_MODES, CONNECTION_AUDIENCES, CONNECTION_AUDIENCE_DEFAULT } = await import("../lib/agent/connection-settings");
  const { loginSaveAllowed } = await import("../lib/agent/run/site-policy");
  const identity = { userId: "u", email: "op@x", ownerHash: "own" };
  const base = () => ({ env: { AGENT_CONNECTION_SETTINGS_ENABLED: "1" }, isOperator: (email: string | null) => email === "op@x", store: memoryConnectionPrefsStore() });
  const ids = (result: { body: unknown }) => { assert.ok(result.body && typeof result.body === "object" && "items" in result.body); return (result.body as { items: Array<{ id: string }> }).items.map((item) => item.id); };
  const listed = AGENT_CONNECTIONS.filter((item) => item.status !== "blocked");
  const neverSaved = listed.filter((item) => item.keepDays === 0 || !loginSaveAllowed(item.site)).map((item) => item.id);
  assert.ok(neverSaved.includes("hometax"), "홈택스는 로그인을 저장하지 않는 곳");
  // 1) 아무것도 없으면 로그인을 저장하지 않는 곳만
  assert.deepEqual(ids(await api.readConnectionSettingsList(identity, { ...base(), connectedIds: async () => new Set<string>() })), neverSaved, "연결 · 바꾼 값이 없으면 로그인을 저장하지 않는 곳만");
  // 2) 연결한 곳
  assert.deepEqual(ids(await api.readConnectionSettingsList(identity, { ...base(), connectedIds: async () => new Set(["naver"]) })).sort(), ["naver", ...neverSaved].sort(), "연결한 서비스는 보인다");
  // 3) 표의 모든 연결 × 바꾼 칸(묶음 × 모드 · 공유 기본값 아닌 것) — 연결이 없어도 늘 보인다
  for (const item of listed) {
    for (const group of CONNECTION_GROUPS) for (const mode of CONNECTION_MODES) {
      const deps = { ...base(), connectedIds: async () => new Set<string>() };
      await deps.store.savePermission("own", item.id, group.id, mode.id);
      assert.ok(ids(await api.readConnectionSettingsList(identity, deps)).includes(item.id), `${item.id} · ${group.id}=${mode.id} 저장 — 연결이 없어도 보인다`);
    }
    for (const audience of CONNECTION_AUDIENCES.filter((entry) => entry.id !== CONNECTION_AUDIENCE_DEFAULT)) {
      const deps = { ...base(), connectedIds: async () => new Set<string>() };
      await deps.store.saveSharing("own", item.id, audience.id);
      assert.ok(ids(await api.readConnectionSettingsList(identity, deps)).includes(item.id), `${item.id} · 공유 ${audience.id} 저장 — 연결이 없어도 보인다`);
    }
    const legacy = { ...base(), store: memoryConnectionPrefsStore(new Map([["own", [{ connection_id: item.id, setting: "permission:send", value: "auto" }]]])), connectedIds: async () => new Set<string>() };
    assert.ok(ids(await api.readConnectionSettingsList(identity, legacy)).includes(item.id), `${item.id} · 예전 줄 저장 — 연결이 없어도 보인다`);
  }
  // 4) 공유를 기본값으로 저장한 것은 바꾼 것이 아니다
  const same = { ...base(), connectedIds: async () => new Set<string>() };
  await same.store.saveSharing("own", "naver", CONNECTION_AUDIENCE_DEFAULT);
  assert.ok(!ids(await api.readConnectionSettingsList(identity, same)).includes("naver"), "기본값 그대로면 줄이 늘지 않는다");
  // 5) 연결 상태를 모르면(금고를 못 읽음 · 길이 없음) 숨기지 않고 전체
  const all = listed.map((item) => item.id);
  assert.deepEqual(ids(await api.readConnectionSettingsList(identity, { ...base(), connectedIds: async () => null })), all, "금고를 못 읽으면 전체");
  assert.deepEqual(ids(await api.readConnectionSettingsList(identity, { ...base(), connectedIds: async () => { throw new Error("x"); } })), all, "읽다 터져도 전체");
  assert.deepEqual(ids(await api.readConnectionSettingsList(identity, base())), all, "연결 상태 길이 없으면 전체");
  // 6) 금고 읽기 실패를 삼키지 않는다 — connectedConnectionIds 는 읽기 실패면 null
  const server = code("lib/connect/apps-server.ts");
  assert.match(server, /export async function connectedConnectionIds\(identity: AgentIdentity \| null\): Promise<ReadonlySet<string> \| null>/, "모름 = null");
  assert.match(code("lib/agent/connections-service.ts"), /export async function connectedIdsOf\(/, "연결 상태는 금고 읽기 실패를 구별하는 한 함수에서");
  const page = code("app/plan/my/connection-settings/page.tsx");
  assert.match(page, /connectedIds: \(\) => connectedConnectionIds\(gate\.identity\)/, "화면은 내 연결 상태(금고)를 넘긴다");
  assert.match(page, /<EmptyState as="section" className=\{styles\.emptyPlace\} icon=\{Plug\} heading="h2" title=\{CONNECTION_SETTINGS_EMPTY\} actions=\{<AppButton variant="primary" href="\/plan\/my\/apps">/, "빈 화면 = 제목 + 연결 화면 단추 하나");
  assert.match(code("app/api/agent/connection-settings/route.ts"), /connectedIds: \(\) => connectedConnectionIds\(identity\)/, "API 도 같은 거르기");
});

rule("U4 알림 종류 — 꺼진 기능의 줄은 그리지 않는다", async () => {
  const { ALERT_KINDS, shownAlertKinds } = await import("../lib/prefs/alert-kinds");
  const { PEOPLE_FRIENDS_ENV, PEOPLE_AGENT_CHAT_ENV } = await import("../lib/people/friends-config");
  const needs = Object.fromEntries(ALERT_KINDS.map((kind) => [kind.id, "needs" in kind ? kind.needs : null]));
  assert.deepEqual(needs, { allow: null, friendAsk: PEOPLE_FRIENDS_ENV, friendYes: PEOPLE_FRIENDS_ENV, aiTalk: PEOPLE_AGENT_CHAT_ENV, morning: null }, "줄마다 필요한 스위치");
  assert.deepEqual(shownAlertKinds(() => false).map((kind) => kind.id), ["allow", "morning"]);
  assert.deepEqual(shownAlertKinds((env) => env === PEOPLE_FRIENDS_ENV).map((kind) => kind.id), ["allow", "friendAsk", "friendYes", "morning"]);
  assert.deepEqual(shownAlertKinds(() => true).map((kind) => kind.id), ALERT_KINDS.map((kind) => kind.id));
  const view = code("app/plan/my/AlertKinds.tsx"), page = code("app/plan/my/alerts/page.tsx");
  assert.match(view, /const kinds = ALERT_KINDS\.filter\(\(kind\) => shown\.includes\(kind\.id\)\);/, "화면은 서버가 거른 줄만");
  assert.match(view, /ALERT_KIND_GROUPS\.map\(\(group\) => !kinds\.some\(\(kind\) => kind\.group === group\) \? null : <section/, "줄이 하나도 없는 묶음은 이름도 그리지 않는다");
  assert.match(page, /const shown = shownAlertKinds\(\(env\) => \(env === PEOPLE_FRIENDS_ENV \? friends : env === PEOPLE_AGENT_CHAT_ENV \? peopleAgentChatEnabled\(\) : false\)\)\.map\(\(kind\) => kind\.id\);/, "스위치는 서버가 읽는다(친구 = 사람 탭과 같은 판단)");
  assert.match(page, /const friends = await friendsPageOn\(\);/);
});

rule("U5 대화 기록 — 서버 기록이 켜져 있으면 '기기에만'이라고 하지 않는다", async () => {
  const serverOn = /"TALK_HISTORY_ENABLED": "1"/.test(read("wrangler.jsonc"));
  const { PRIVACY_FACTS } = await import("../lib/prefs/privacy");
  const { supportFaqCategories, supportPlatformFacts } = await import("../lib/support-chat/faq");
  const texts = [
    ...PRIVACY_FACTS.map((fact) => `개인정보 안내 ${fact.id}: ${fact.title} ${fact.line}`),
    ...supportFaqCategories.flatMap((category) => category.items.flatMap((item) => [`FAQ ${item.id}: ${item.answer}`, `FAQ ${item.id}(앱): ${item.appAnswer ?? ""}`])),
    ...supportPlatformFacts.map((fact) => `상담 근거: ${fact}`),
  ];
  const LOCAL_ONLY = /대화[^.。]*(서버에 저장하지 않|이 기기에(만)? 있|기기에만|다른 기기에서는 보이지 않)/;
  if (serverOn) for (const text of texts) assert.ok(!LOCAL_ONLY.test(text), `서버 대화 기록이 켜져 있는데 '기기에만'이라고 해요 — ${text.slice(0, 80)}`);
  // 지우는 기간은 서버(계정)에 둔 기록 기준이다 — 기기 사본을 그 기간에 지우는 코드는 없다(lib/talk/storage.ts). 기간을 말하는 문장은 '계정에 둔'을 함께 말한다(2026-12-20 독립 대조)
  const { RETENTION_DAYS } = await import("../lib/retention/rules");
  for (const text of texts) for (const sentence of text.split(/(?<=[.。])\s*/)) {
    if (new RegExp(`${RETENTION_DAYS.talkHistory}일이 지`).test(sentence)) assert.match(sentence, /계정에 둔/, `기간을 말하는 문장이 기기 사본까지 지운다고 읽혀요 — ${sentence.slice(0, 80)}`);
  }
  const chat = PRIVACY_FACTS.find((fact) => fact.basis.some((basis) => basis.file === "wrangler.jsonc"));
  assert.ok(chat, "대화 기록 줄의 근거에 운영 설정(wrangler.jsonc)이 있다 — 스위치가 바뀌면 안내도 바뀐다");
  assert.ok(chat.basis.some((basis) => basis.file === "wrangler.jsonc" && basis.has.test(read("wrangler.jsonc"))), "근거가 지금 운영 설정과 맞다");
});

rule("U6 문의 화면 자주 묻는 질문 — 지금 탭 이름 · 있는 화면 주소", async () => {
  const { supportFaqCategories } = await import("../lib/support-chat/faq");
  const { ko } = await import("../lib/i18n/messages/ko");
  const TABS = new Set<string>([ko["tabs.talk"], ko["tabs.explore"], ko["tabs.people"], ko["tabs.files"], ko["tabs.my"]]);
  const shown = supportFaqCategories.map((category) => category.items[0]).filter(Boolean);
  assert.equal(shown.length, supportFaqCategories.length);
  for (const item of shown) {
    for (const text of [item.question, item.answer, item.appAnswer ?? ""]) {
      for (const [, name] of text.matchAll(/‘([^’]+)’\s*탭/g)) assert.ok(TABS.has(name), `${item.id}: 없는 탭 이름 ‘${name}’`);
      assert.ok(!/☰/.test(text), `${item.id}: 휴대폰 화면에 없는 ☰ 메뉴를 안내해요`);
    }
  }
  for (const item of supportFaqCategories.flatMap((category) => category.items)) {
    if (!item.link) continue;
    const path = item.link.href.split(/[?#]/)[0];
    assert.ok(existsSync(new URL(`../app${path === "/" ? "" : path}/page.tsx`, import.meta.url)), `${item.id}: 이동 단추 주소 ${item.link.href} 화면이 없어요`);
  }
  assert.equal(shown[0].id, "start-how"); assert.match(shown[0].question, /오늘창업/, "첫 질문은 앱 쓰는 법(옛 '사업계획서는 어떻게 만드나요?'가 아니다)");
});

rule("U7 개인정보 안내 — 알림 메일을 보내는 앱에서 '이메일을 안 보낸다'고 읽히는 말을 쓰지 않는다", async () => {
  // 까닭(2026-12-20 독립 대조): '대신 일할 때 이메일은 안 보내요'는 '메일을 보내지 않는다'로 읽히는데 작업 알림 메일은 보낸다(lib/notify-work/channels.ts)
  assert.match(read("lib/notify-work/channels.ts"), /mail|메일/i, "작업 알림 메일 길이 있다(이 규칙의 전제)");
  const { PRIVACY_FACTS } = await import("../lib/prefs/privacy");
  for (const fact of PRIVACY_FACTS) for (const text of [fact.title, fact.line]) {
    assert.ok(!/(이메일|메일)[은는을를]?\s*(안 보내|보내지 않)/.test(text), `'메일을 안 보낸다'로 읽혀요 — ${fact.id}: ${text}`);
  }
  const alias = PRIVACY_FACTS.find((fact) => fact.id === "alias");
  assert.ok(alias && /이메일 주소[^.]*넘기지 않/.test(alias.title + alias.line), "작업 서버 줄은 '이메일 주소를 넘기지 않는다'는 뜻 그대로");
});

rule("U8 자주 묻는 질문 — 로그인이 필요한 것은 '대화' 탭뿐(사업 정리는 운영 설정이 로그인 전에도 연다)", async () => {
  // 까닭(2026-12-20 독립 대조): '대화와 사업 만들기는 로그인한 뒤에'는 틀렸다 — 사업 정리 대화는 INTAKE_GUEST_ALLOWED=1 · 계정 옮기기 켬(lib/plan-builder/intake-login.ts guestIntakeOpen)
  const wrangler = read("wrangler.jsonc");
  const guestOpen = /"INTAKE_GUEST_ALLOWED": "1"/.test(wrangler) && /"PLAN_ACCOUNT_LINKING_ENABLED": "true"/.test(wrangler);
  const { supportFaqCategories, supportPlatformFacts } = await import("../lib/support-chat/faq");
  const texts = [...supportFaqCategories.flatMap((category) => category.items.flatMap((item) => [item.answer, item.appAnswer ?? ""])), ...supportPlatformFacts];
  const sentences = texts.flatMap((text) => text.split(/(?<=[.。])\s*/)).filter((sentence) => /로그인한 뒤|로그인이 필요/.test(sentence));
  if (guestOpen) for (const sentence of sentences) {
    // 로그인이 정말 필요한 사업 쪽 일(사업계획서 작성 · 결제)만 '사업'과 함께 로그인 뒤라고 말할 수 있다
    assert.ok(!/사업|만들기/.test(sentence) || /작성|결제/.test(sentence), `로그인 전에도 열린 사업 정리를 로그인 뒤라고 해요 — ${sentence}`);
  }
  const talkOnly = texts.some((text) => /‘대화’ 탭은 로그인한 뒤에 쓸 수 있어요/.test(text));
  assert.ok(talkOnly, "'대화' 탭이 로그인 뒤라는 사실은 그 범위로 말한다(lib/talk/gate.ts)");
  assert.match(code("lib/talk/gate.ts"), /401/, "대화 문은 로그인 없으면 401(이 안내의 근거)");
});

rule("U9 문의 화면 — 처음 그릴 때 고른 문의 종류 칩이 칩 줄 안에 보인다", async () => {
  // 까닭(2026-12-20 독립 대조): 기본 '기타 문의'가 다섯째라 375px 첫 화면에 고른 칩이 보이지 않았다 — 처음 그릴 때 고른 칩까지 칩 줄을 민다
  const page = code("app/account/support/SupportCenter.tsx");
  assert.match(page, /data-scroll-x="" ref=\{typesRef\}>/, "칩 줄에 자리 잡이");
  assert.match(page, /useEffect\(\(\) => \{ const row = typesRef\.current, chip = row\?\.querySelector<HTMLElement>\("label:has\(:checked\)"\); if \(!row \|\| !chip\) return; const over = chip\.getBoundingClientRect\(\)\.right - row\.getBoundingClientRect\(\)\.right; if \(over > 0\) row\.scrollLeft \+= over; \}, \[view, draftReady\]\);/, "처음 그릴 때(화면이 바뀔 때) 고른 칩이 보이게 민다");
});

void (async () => {
  for (const run of rules) await run();
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-final-ui-pass: 문의 크기 · 이용 띠 · 연결 설정 · 알림 줄 · 대화 기록 안내 · 자주 묻는 질문 — 통과");
})();
