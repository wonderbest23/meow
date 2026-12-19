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
  assert.match(page, /<div className=\{styles\.types\} role="radiogroup" aria-labelledby="support-category-label" data-support-types="" data-scroll-x="">/, "칩 줄 = 옆으로 미는 줄 표시");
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

rule("U3 연결 권한 · 공유 — 연결한 서비스만, 없으면 가운데 빈 화면 하나", async () => {
  const { memoryConnectionPrefsStore } = await import("../lib/agent/connection-settings-store");
  const api = await import("../lib/agent/connection-settings-api");
  const identity = { userId: "u", email: "op@x", ownerHash: "own" };
  const base = { env: { AGENT_CONNECTION_SETTINGS_ENABLED: "1" }, isOperator: (email: string | null) => email === "op@x", store: memoryConnectionPrefsStore() };
  const none = await api.readConnectionSettingsList(identity, { ...base, connectedIds: async () => new Set<string>() });
  assert.ok("items" in none.body && none.body.items.length === 0, "연결한 것이 없으면 줄이 없다");
  const unknown = await api.readConnectionSettingsList(identity, base);
  assert.ok("items" in unknown.body && unknown.body.items.length === 0, "연결 상태를 모르면 줄을 지어내지 않는다");
  const one = await api.readConnectionSettingsList(identity, { ...base, connectedIds: async () => new Set(["naver"]) });
  assert.deepEqual("items" in one.body ? one.body.items.map((item) => item.id) : null, ["naver"], "연결한 서비스만");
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

void (async () => {
  for (const run of rules) await run();
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-final-ui-pass: 문의 크기 · 이용 띠 · 연결 설정 · 알림 줄 · 대화 기록 안내 · 자주 묻는 질문 — 통과");
})();
