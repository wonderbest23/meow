import assert from "node:assert/strict";
import { CATALOG_SOON_REASON, CONNECTION_CATALOG, catalogConnections } from "../lib/agent/connection-catalog";
import { readFileSync } from "node:fs";
import { agentChatReply } from "../lib/agent/chat-ask";
import { AGENT_CONNECTIONS, blockedScreen, CONNECTION_CATEGORIES, connectionForSite, connectionGuide, connectionSaves, connectionSignedIn, connectionStartable, findConnection, keepDaysFor, publicConnection, withObject } from "../lib/agent/connections";
import { CONNECT_INTENT_IDS, detectConnectIntent } from "../lib/agent/intent";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { urlAllowed } from "../lib/agent/run/guard";
import { loginSaveAllowed, SITE_POLICIES } from "../lib/agent/run/site-policy";

/*
 * 앱 · 서비스 연결 목록의 규칙 — lib/agent/connections.ts 는 순수 데이터라 여기서 모양을 고정한다.
 * 1) 주소는 https, 로그인 주소 · 금고 자리(site)는 허용 범위(allow) 안, id 는 겹치지 않는다
 * 2) 로그인 상태를 받는지는 사이트별 표(site-policy.ts) 하나에서 나온다 — 정부 분류는 받지 않는다
 * 3) blocked · soon 은 시작할 수 없고 까닭이 있다. 시작할 수 있는 것(ready + 저장)은 로그인 화면을 실제로 본 것(verified)이고 판별 규칙이 있다
 * 4) 판별: 확인한 로그인 화면 주소 · 비밀번호 칸이 보이는 화면 · 허용 범위 밖은 '아직 로그인 전', 그 밖의 허용 범위 안은 '로그인됨'
 * 5) 작업 설명서(recipes)의 사이트와 연결이 이어진다(사업자등록 → 홈택스 …). 열린 일의 사이트에는 연결 항목이 있다
 * 6) 손님에게 가는 모양에 주소 · 판별 규칙 · 확인 기록이 없다. 문구는 쉬운 해요체, 내부 말 금지
 * 7) 채팅의 연결 부탁: 서비스 이름 + '연결 · 연동'일 때만. 일 부탁 · 손님 답 · 끊기는 연결 부탁이 아니다
 */
const ids = AGENT_CONNECTIONS.map((item) => item.id);
assert.equal(new Set(ids).size, ids.length, "id 가 겹친다");
for (const need of ["naver", "coupang-wing", "instagram", "kakao-business", "google", "gabia", "baemin-ceo", "daangn-business", "hometax", "gov24"]) assert.ok(findConnection(need), `처음 목록에 있어야 한다: ${need}`);
const categories = new Set(CONNECTION_CATEGORIES.map((item) => item.id));
const INTERNAL = /금고|쿠키|세션|headless|헤드리스|암호문|가명|토큰|API|크롬|Xvfb|봇/i;

for (const item of AGENT_CONNECTIONS) {
  const at = `${item.id}:`;
  // 1) 주소
  const login = new URL(item.loginUrl);
  assert.equal(login.protocol, "https:", `${at} 로그인 주소는 https`);
  assert.ok(!login.username && !login.password, `${at} 주소에 계정 정보가 없다`);
  assert.ok(urlAllowed(item.loginUrl, item.allow), `${at} 로그인 주소가 허용 범위 안`);
  assert.ok(urlAllowed(`https://${item.site}/`, item.allow), `${at} 금고 자리가 허용 범위 안`);
  assert.ok(item.allow.length >= 1 && item.allow.every((host) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)), `${at} 허용 범위는 주소 끝(호스트)만`);
  assert.equal(connectionForSite(item.loginUrl)?.id, item.id, `${at} 로그인 주소로 찾으면 이 항목이 나온다(다른 항목과 자리가 겹치지 않는다)`);
  assert.ok(categories.has(item.category), `${at} 분류`);

  // 2) 저장 허용은 표 하나에서
  assert.equal(connectionSaves(item), loginSaveAllowed(item.loginUrl));
  assert.equal(loginSaveAllowed(item.site), loginSaveAllowed(item.loginUrl), `${at} 로그인 주소와 금고 자리의 정책이 같다`);
  if (item.category === "gov") { assert.equal(connectionSaves(item), false, `${at} 정부 분류는 로그인 상태를 저장하지 않는다`); assert.equal(connectionStartable(item), false); assert.equal(item.keepDays, 0); }

  // 3) 상태
  if (item.status !== "ready") { assert.equal(connectionStartable(item), false, `${at} ${item.status} 는 시작할 수 없다`); assert.ok(item.reason && item.reason.length >= 8, `${at} 까닭 한 줄`); }
  if (item.status === "blocked") assert.ok([item.probe.headless, item.probe.headed].includes("blocked"), `${at} 막힌 것을 본 기록`);
  if (item.status === "ready" && !connectionSaves(item)) assert.match(item.reason ?? "", /저장하지 않아요/, `${at} 연결은 되지만 저장하지 않는다고 알린다`);
  if (connectionStartable(item)) {
    assert.equal(item.verified, true, `${at} 로그인 화면을 실제로 본 것만 연다`);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(item.probe.at) && [item.probe.headless, item.probe.headed, item.probe.container].includes("ok"), `${at} 열어 본 기록`);
    assert.ok(item.loginPage.length >= 1, `${at} 로그인 판별 규칙`);
    assert.ok(item.keepDays >= 1 && item.keepDays <= 90, `${at} 보관 기간`);
    // 4) 판별
    assert.ok(item.probe.landed, `${at} 로그인 화면이 뜬 주소`);
    assert.equal(connectionSignedIn(item, { url: item.probe.landed!, hasPassword: false }), false, `${at} 확인한 로그인 화면은 '아직 로그인 전'`);
    assert.equal(connectionSignedIn(item, { url: `https://${item.site}/`, hasPassword: true }), false, `${at} 비밀번호 칸이 보이면 '아직 로그인 전'`);
    assert.equal(connectionSignedIn(item, { url: "https://evil.example/", hasPassword: false }), false, `${at} 허용 범위 밖`);
    assert.equal(connectionSignedIn(item, { url: "about:blank", hasPassword: false }), false);
    assert.equal(connectionSignedIn(item, { url: `https://${item.site}/`, hasPassword: false }), true, `${at} 로그인 화면을 벗어난 허용 범위 안`);
  } else assert.ok(!item.verified || item.status !== "soon" || item.reason, at);
  if (!item.verified) assert.notEqual(item.status, "ready", `${at} 확인 못 한 것은 준비 중으로 둔다`);
  const guide = connectionGuide(item);
  assert.ok(guide.length >= 2 && /\[다 했어요\]/.test(guide.at(-1)!), `${at} 안내는 2단계 이상, [다 했어요]로 끝난다`);

  // 6) 문구
  for (const text of [item.name, item.summary, item.reason ?? "", ...guide]) assert.doesNotMatch(text, INTERNAL, `${at} 내부 말: ${text}`);
  assert.match(item.summary, /요\.$/, `${at} 설명은 해요체 한 줄`);
  assert.ok(item.summary.length <= 48, `${at} 설명이 길다(${item.summary.length}자)`);
  const shown = publicConnection(item);
  assert.deepEqual(Object.keys(shown).sort(), ["category", "id", "name", "reason", "saves", "status", "summary"], `${at} 손님에게 가는 칸`);
  assert.doesNotMatch(JSON.stringify(shown), /https?:\/\//, `${at} 손님에게 주소를 주지 않는다`);
}
assert.ok(AGENT_CONNECTIONS.some((item) => connectionStartable(item)), "지금 연결할 수 있는 서비스가 하나 이상");
assert.equal(findConnection("gov24")!.status, "blocked");
assert.equal(findConnection("hometax")!.status, "ready"); assert.equal(connectionStartable(findConnection("hometax")), false, "홈택스는 쓸 때마다 인증 — 연결(저장)을 시작하지 않는다");
assert.equal(connectionStartable(undefined), false);
// 저장 허용을 항목마다 따로 적지 않는다 — 두 군데가 어긋날 수 없게
const source = readFileSync(new URL("../lib/agent/connections.ts", import.meta.url), "utf8");
assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\//g, ""), /\b(save|saveLogin)\s*:\s*(true|false)/, "저장 허용은 site-policy.ts 한 곳에만 적는다");
assert.match(readFileSync(new URL("../lib/agent/run/runner.ts", import.meta.url), "utf8"), /loginSaveAllowed\(connect\.site\)/, "연결하기 작업도 같은 표로 저장을 막는다");
for (const policy of SITE_POLICIES) if (!policy.policy.saveLogin) assert.equal(keepDaysFor(`sub.${policy.suffix}`) === 0 || !connectionForSite(`sub.${policy.suffix}`), true);
assert.equal(keepDaysFor("naver.com"), 30); assert.equal(keepDaysFor("unknown.example"), 30);

// 막는 화면
assert.equal(blockedScreen({ title: "Access Denied", text: "You don't have permission to access" }), true);
assert.equal(blockedScreen({ title: "정부24", text: "현재 접속하신 단말에서는 접속이 불가능합니다" }), true);
assert.equal(blockedScreen({ title: "NAVER 로그인", text: "아이디 또는 전화번호 비밀번호 로그인" }), false);
assert.equal(withObject("네이버"), "네이버를"); assert.equal(withObject("인스타그램"), "인스타그램을"); assert.equal(withObject("배민 사장님"), "배민 사장님을");

// 5) 작업 설명서와 이어진다
const LINK: Record<string, string> = { "biz-registration": "hometax", "tax-invoice": "hometax", "tax-filing": "hometax", "mail-order": "gov24", "smartstore-join": "naver" };
/** 사이트는 있지만 아직 연결 항목이 없는 일 — 새 일을 더하면 여기 또는 위 표에 적어야 한다 */
const NO_CONNECTION = new Set(["brand-search", "license-tax", "corp-setup", "insurance", "gov-support"]);
for (const recipe of AGENT_RECIPES) {
  if (!recipe.site) continue;
  const found = connectionForSite(recipe.site.url);
  if (LINK[recipe.id]) assert.equal(found?.id, LINK[recipe.id], `${recipe.id} → ${LINK[recipe.id]}`);
  else { assert.ok(NO_CONNECTION.has(recipe.id), `${recipe.id}: 사이트가 있는 일은 연결 항목과 잇거나 '아직 없음'에 적는다`); assert.equal(found, undefined, `${recipe.id}: 뜻밖의 연결 ${found?.id}`); }
  if (recipe.status === "ready") assert.ok(found, `${recipe.id}: 열린 일의 사이트에는 연결 항목이 있다`);
  if (found) assert.equal(loginSaveAllowed(recipe.site.url), connectionSaves(found), `${recipe.id}: 일의 사이트와 연결 항목의 저장 정책이 같다`);
}

// 7) 채팅의 연결 부탁
assert.deepEqual([...CONNECT_INTENT_IDS].sort(), [...ids].sort(), "모든 연결 항목에 알아듣는 말이 있다");
const ASK: Array<[string, string]> = [["네이버 연결해 줘", "naver"], ["쿠팡 연결", "coupang-wing"], ["인스타 연동해 주세요", "instagram"], ["카카오 연결해줘", "kakao-business"], ["가비아 연결 부탁해요", "gabia"], ["배민 연결해 줘", "baemin-ceo"], ["스마트스토어 연결해 줘", "naver"], ["구글 연결해 줘", "google"], ["홈택스 연결해 줘", "hometax"], ["정부24 연결해 줘", "gov24"]];
for (const [said, id] of ASK) {
  assert.equal(detectConnectIntent(said)?.id, id, said);
  const reply = agentChatReply(said, "plan-1");
  assert.ok(reply, `${said}: 채팅이 가로챈다`);
  assert.equal(reply.action?.href, "/plan/my/apps?planId=plan-1", "연결 화면(나 탭 › 앱 · 서비스 연결 한 화면)에서 뒤로 가면 그 사업의 실행판");
  const item = findConnection(id)!;
  if (connectionStartable(item)) { assert.deepEqual(reply.connect, { connectionId: id, name: item.name }, said); assert.match(reply.text, /한 번만 직접 로그인/); }
  else { assert.equal(reply.connect, null, `${said}: 시작할 수 없는 서비스에는 [연결하기]가 없다`); assert.ok(reply.text.includes(item.reason!), said); }
  assert.doesNotMatch(reply.text, INTERNAL);
}
for (const said of ["네이버 연결 끊어 줘", "인스타에 올려 줘", "스마트스토어에 입점하고 싶어요", "네이버랑 연결된 고객이 많아요", "연결해 줘", "네이버 연결은 어떻게 해요?", "쿠팡에서 팔 거예요"]) {
  const reply = agentChatReply(said, "plan-1");
  assert.ok(!reply?.connect && !/연결 보기/.test(reply?.action?.label ?? ""), `연결 부탁이 아니다: ${said}`);
}
assert.equal(agentChatReply("사업자등록 해 줘", "plan-1")?.remote?.recipeId, "biz-registration", "일 부탁은 그대로");

// 참고 앱 목록의 나머지 = '준비 중' 줄(명세 03 사이트 목록 표 · lib/agent/connection-catalog.ts) — 시작할 수 없고, 이미 있는 서비스와 겹치지 않고, 카드사는 없다
{
  const soon = catalogConnections();
  const total = CONNECTION_CATALOG.reduce((sum, group) => sum + group.items.length, 0);
  assert.ok(total >= 186, `참고 앱 목록 — ${total}`);
  const cards = soon.filter((item) => /card$/.test(item.id));
  assert.equal(cards.length, 6, "카드사 6곳");
  assert.ok(cards.every((item) => item.status === "blocked" && !item.saves && /맡지 않아요/.test(item.reason ?? "")), "카드사는 연결 불가 줄(명세 03 ④-5)");
  assert.ok(soon.filter((item) => !/card$/.test(item.id)).every((item) => item.status === "soon" && item.reason === CATALOG_SOON_REASON), "나머지는 준비 중");
  assert.ok(soon.every((item) => !findConnection(item.id)), "있는 연결과 겹치지 않음");
  assert.equal(new Set(soon.map((item) => item.id)).size, soon.length, "같은 id 한 번");
  assert.ok(soon.filter((item) => item.category === "gov").every((item) => !item.saves), "공공기관은 로그인 상태를 저장하지 않는다");
  assert.ok(soon.some((item) => item.id === "yogiyo") && soon.some((item) => item.id === "airbnb"));
  for (const item of soon) assert.equal(connectionStartable(findConnection(item.id)), false, `${item.id} 은 시작할 수 없다`);
  assert.match(readFileSync("lib/agent/connections-service.ts", "utf8"), /items: \[\.\.\.items, \.\.\.soon\]/, "연결 목록 뒤에 붙는다");
}

console.log(`agent-connections ok — ${AGENT_CONNECTIONS.length}개(연결 가능 ${AGENT_CONNECTIONS.filter((item) => connectionStartable(item)).length} · 쓸 때마다 인증 ${AGENT_CONNECTIONS.filter((item) => item.status === "ready" && !connectionSaves(item)).length} · 준비 중 ${AGENT_CONNECTIONS.filter((item) => item.status === "soon").length} · 연결 불가 ${AGENT_CONNECTIONS.filter((item) => item.status === "blocked").length})`);
