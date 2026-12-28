import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readVaultActivity, vaultActivityDoor } from "../lib/agent/vault-log-api";
import { MemoryVaultLogStore } from "../lib/agent/vault-log-store";
import { cleanVaultLog, type VaultLogEntry } from "../lib/agent/vault-log";
import { ownerAlias } from "../lib/agent/remote/token";
import { ALERT_LINKS, APP_LOCK_SWITCHES, HIDE_CONTENT_LABEL, MY_MENU_GROUPS, MY_SUB_SCREENS, WORK_ALERT_SWITCHES } from "../lib/prefs/settings-menu";
import { supportFaqCategories, supportPlatformFacts } from "../lib/support-chat/faq";
import { closedMyScreen, MY_SCREEN_ROUTES, OFF_SCREENS, switchedOffScreen } from "../lib/prefs/off-screens";
import { legalTextParts } from "../lib/platform-legal/contact-links";
import { createLegalDocument, defaultPlatformLegalSettings, platformLegalSettingsSchema, type LegalDocumentType } from "../lib/platform-legal/domain";

/*
 * 사이트 점검 C(2026-12-07 내 설정 · 바닥글 · 법적 페이지)의 '이상함'이 어긴 일반 규칙 — 사례 하나가 아니라 규칙으로.
 *   1) 화면이 열린 계정에는 그 화면의 자료 길도 열려 있다(문이 한 함수) — 금고 사용 기록: 화면 · 내 설정 줄 · GET /api/agent/access-log 가 vaultActivityDoor 하나
 *   2) 꺼진 기능의 주소는 화면이 부르지 않는다 — 웹 푸시가 꺼져 있으면 /api/push/web-read 를 부르지 않는다 · 같은 설정은 이름 하나
 *   3) 내 설정에서 연 화면의 ← 는 내 설정으로, 아래 막대는 지금 5칸 막대 하나 — 줄이 여는 화면은 모두 하위 화면 틀(SubScreen), 옛 2칸 막대를 그리는 곳 없음
 *   4) 도움말 글은 지금 있는 화면 요소만 부른다 — '왼쪽 메뉴' 같은 PC 화면 · 없는 단추 이름이 없다(앱은 휴대폰 전용 · 아래 5칸 탭)
 *   5) 없는 화면은 응답 번호도 404 — 스위치로 notFound() 하는 /plan/my 하위 화면은 모두 앞단 표(lib/prefs/off-screens.ts)에 있다
 *   6) 375px · 글자 200% 에서 옆 넘침 · 겹침 없음(줄바꿈 허용) — 소스 쪽. 실제 화면은 scripts/ui-rules.d/big-text-settings.mjs
 *   7) 법적 고지의 전화 · 메일은 눌러진다(tel: · mailto:) — 첫 화면 바닥글과 같게
 *   8) 링크 이름 = 가는 곳 — 첫 화면 '도움말'이 사업자 정보로 가지 않는다
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
let started = 0;
let passed = 0;
async function rule(name: string, body: () => void | Promise<void>) { started += 1; await body(); passed += 1; console.log(`ok ${name}`); }

const KEY = "k".repeat(48);
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, AGENT_VAULT_LOG_ENABLED: "1" };

async function main() {
await rule("1) 금고 사용 기록 — 화면 · 줄 · 자료 길이 문 하나, 손님에게 열리면 본인 것만", async () => {
  for (const file of ["app/plan/my/activity/page.tsx", "app/plan/my/page.tsx"]) {
    const source = uncomment(read(file));
    assert.match(source, /vaultActivityDoor\(gate\.sees, agentVaultLogStore\(\) !== null\)/, `${file}: 자료 길과 같은 문(vaultActivityDoor)으로 열지 않는다`);
    assert.doesNotMatch(source, /vaultActivityEnabled\(/, `${file}: 화면만 따로 스위치를 본다 — 자료 길과 문이 갈린다`);
  }
  assert.match(uncomment(read("lib/agent/vault-log-api.ts")), /const open = \(sees: boolean\) => vaultActivityDoor\(/, "자료 길이 같은 문을 쓰지 않는다");
  // 작업 서버 설정이 없으면 화면도 닫힌다(예전엔 화면은 열리고 길은 404 — 손님은 늘 '아직 기록이 없어요')
  assert.equal(vaultActivityDoor(true, true, { AGENT_VAULT_LOG_ENABLED: "1" }), false, "작업 서버 설정이 없는데 화면 문이 열린다");
  assert.equal(vaultActivityDoor(true, false, ENV), false, "저장소가 없는데 화면 문이 열린다");
  assert.equal(vaultActivityDoor(false, true, ENV), false);
  assert.equal(vaultActivityDoor(true, true, ENV), true);
  // 모두에게 열기(기본 켜짐) — 운영자가 아닌 로그인 손님도 200, 기록은 본인 것만
  const store = new MemoryVaultLogStore();
  const now = new Date("2026-12-07T03:00:00Z");
  const mine = await ownerAlias(KEY, "user-guest"), other = await ownerAlias(KEY, "user-other");
  await store.append(cleanVaultLog({ owner: mine, event: "secret_released", host: "a.com", field: "password" }, now) as VaultLogEntry);
  await store.append(cleanVaultLog({ owner: other, event: "secret_released", host: "b.com", field: "password" }, now) as VaultLogEntry);
  const deps = { env: ENV, isOperator: () => false, store, now: () => now };
  const guest = { userId: "user-guest", email: "guest@example.com", ownerHash: "h" };
  const res = await readVaultActivity(guest, null, deps);
  assert.ok("days" in res.body && !("error" in res.body), "화면이 열린 손님 계정에 자료 길이 닫혀 있다");
  const body = JSON.stringify(res.body);
  assert.ok(body.includes("a.com") && !body.includes("b.com"), "남의 기록이 섞였다");
  assert.ok(!body.includes(mine), "가명이 손님에게 갔다");
  assert.equal((await readVaultActivity(guest, null, { ...deps, env: { AGENT_VAULT_LOG_ENABLED: "1" } })).status, 404, "작업 서버 설정이 없으면 길도 닫힌다(화면과 같이)");
});

await rule("2) 꺼진 기능의 주소는 화면이 부르지 않는다 · 같은 설정은 이름 하나", async () => {
  const client = uncomment(read("lib/push/web-client.ts"));
  const calls = client.match(/fetch\("\/api\/push\/web-read"/g) ?? [];
  assert.equal(calls.length, 1, "web-read 를 부르는 곳은 문 확인 뒤 한 곳(pushRead)");
  assert.match(client, /if \(!\(await webPushServerOpen\(\)\)\) return;\s*await fetch\("\/api\/push\/web-read"/, "web-read 앞에 서버가 켜 두었는지 확인이 없다");
  // 실제로 — 서버가 꺼 둠(enabled:false)이면 web-read 를 부르지 않는다
  const asked: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => { asked.push(String(url)); return new Response(JSON.stringify({ enabled: false, publicKey: null }), { status: 200 }); }) as typeof fetch;
  try {
    const { markRunSeen, clearAllShownNotices } = await import("../lib/push/web-client");
    await clearAllShownNotices();
    await markRunSeen("run-1");
  } finally { globalThis.fetch = realFetch; }
  assert.ok(!asked.some((url) => url.includes("/api/push/web-read")), `꺼진 웹 푸시인데 web-read 를 불렀다: ${asked.join(", ")}`);
  assert.ok(asked.filter((url) => url.includes("/api/push/devices")).length <= 1, "켜짐 확인은 한 번만");
  // 같은 값(work_notice_prefs.hidden)은 알림 화면 · 앱 잠금 화면에서 이름이 같다 — 참고 앱 실측 이름
  const alertHidden = WORK_ALERT_SWITCHES.find((item) => item.id === "hidden")!.label;
  const lockHidden = APP_LOCK_SWITCHES.find((item) => item.id === "hidden")!.label;
  assert.equal(alertHidden, lockHidden, "같은 설정의 이름이 화면마다 다르다");
  assert.equal(alertHidden, HIDE_CONTENT_LABEL);
  const measured = JSON.parse(read("lib/measured/registry.json")) as { entries?: Array<{ id: string; value: unknown }> } | Array<{ id: string; value: unknown }>;
  const rows = Array.isArray(measured) ? measured : measured.entries ?? Object.values(measured).find(Array.isArray) as Array<{ id: string; value: unknown }>;
  const order = rows.find((row) => row.id === "doc10/12-3/switchRows.order")!.value as string[];
  assert.ok(order.includes(HIDE_CONTENT_LABEL), "이름이 참고 앱 실측 이름이 아니다");
});

await rule("3) 내 설정 줄이 여는 화면 — ← 내 설정 · 하위 화면 틀 · 옛 2칸 막대 없음", () => {
  const hrefs = new Set<string>([
    ...MY_MENU_GROUPS.flatMap((group) => [...group.rows.flatMap((row) => ("href" in row && row.href ? [row.href] : [])), ...(group.note ? [group.note.href] : [])]),
    ...ALERT_LINKS.map((link) => link.href),
    ...Object.values(MY_SUB_SCREENS).map((screen) => screen.href),
  ]);
  assert.ok(hrefs.size >= 10, `내 설정 줄을 읽지 못했다(${hrefs.size})`);
  for (const href of hrefs) {
    const path = href.split(/[?#]/)[0];
    const dir = join("app", path);
    const page = read(join(dir, "page.tsx"));
    // 화면 파일 + 그 화면이 같은 폴더에서 가져오는 부품 + 그 폴더의 layout
    const local = [...page.matchAll(/from "\.\/([A-Za-z]+)"/g)].map((match) => join(dir, `${match[1]}.tsx`)).filter((file) => existsSync(join(ROOT, file)));
    const sources = [page, ...local.map(read)].map(uncomment).join("\n");
    assert.match(sources, /<SubScreen\b|MeLoading/, `${href}: 내 설정 하위 화면 틀(SubScreen)이 아니다 — ← 가 내 설정으로 가지 않는다`);
    assert.doesNotMatch(sources, /<SubScreen\b[^>]*\bback=/, `${href}: ← 가 내 설정이 아닌 곳으로 간다`);
    assert.doesNotMatch(sources, /<AppFrame\b|<BusinessAppChrome\b/, `${href}: 옛 틀(옛 아래 막대 · 다른 ←)`);
    const layout = join(ROOT, dir, "layout.tsx");
    if (existsSync(layout)) assert.doesNotMatch(uncomment(readFileSync(layout, "utf8")), /<AppFrame\b|<BusinessAppChrome\b/, `${href}: layout 이 옛 틀을 덧씌운다`);
  }
  // 옛 2칸 막대(홈 · 내 사업)는 어디서도 그리지 않는다 — 아래 막대는 대화 틀의 5칸 하나
  const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? (entry.name === "node_modules" ? [] : walk(join(dir, entry.name))) : /\.tsx$/.test(entry.name) ? [join(dir, entry.name)] : []);
  for (const file of [...walk("app"), ...walk("components")]) assert.doesNotMatch(uncomment(read(file)), /<MobileTabBar\b/, `${file}: 옛 2칸 아래 막대를 그린다`);
});

await rule("4) 도움말 글은 지금 있는 화면 요소만 — PC 화면 · 없는 단추 이름 없음", () => {
  const NOT_ON_PHONE = ["왼쪽 메뉴", "오른쪽 메뉴", "왼쪽 목차", "사이드바", "메뉴 아래쪽", "메뉴의 ‘내 계정’", "‘새 대화’", "상담 창", "/plan/chat"];
  const texts = [
    ...supportFaqCategories.flatMap((category) => category.items.flatMap((item) => [item.answer, item.appAnswer ?? "", item.link?.label ?? ""])),
    ...supportPlatformFacts,
  ];
  assert.ok(texts.length > 30, "자주 묻는 질문을 읽지 못했다");
  for (const text of texts) for (const word of NOT_ON_PHONE) assert.ok(!text.includes(word), `도움말에 지금 화면에 없는 '${word}': ${text.slice(0, 60)}…`);
  // 링크는 그 이름의 화면으로 — /plan 은 대화로 넘어가므로 '내 사업 · 사업 목록' 링크는 목록 주소(/plan?view=all)
  for (const item of supportFaqCategories.flatMap((category) => category.items)) {
    if (!item.link) continue;
    assert.ok(!(item.link.href === "/plan" && /사업/.test(item.link.label)), `${item.id}: '${item.link.label}' 이 대화로 넘어가는 /plan 으로 간다`);
  }
});

await rule("5) 스위치로 꺼 둔 /plan/my 하위 화면은 앞단 표에서 404", () => {
  const dirs = readdirSync(join(ROOT, "app/plan/my"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  const switched: string[] = [];
  for (const name of dirs) {
    const file = join(ROOT, "app/plan/my", name, "page.tsx");
    if (!existsSync(file)) continue;
    const source = uncomment(readFileSync(file, "utf8"));
    // 계정 문 · 로그인 말고 '스위치'로 닫는 화면 — Enabled() · appLockOn( · Door( 다음의 notFound()
    if (/(?:[a-z]+Enabled\(\)|appLockOn\(|vaultActivityDoor\()[^\n]*\)\s*notFound\(\)/.test(source) || /if \(![a-zA-Z.]+ \|\| ![a-z]+Enabled\(\)\) notFound\(\)/.test(source)) switched.push(`/plan/my/${name}`);
  }
  const table = OFF_SCREENS.map((screen) => screen.path);
  assert.deepEqual([...switched].sort(), [...table].sort(), "스위치로 닫는 화면과 앞단 표가 같다(빠진 화면도, 남은 줄도 없다)");
  for (const path of switched) assert.ok(table.includes(path), `${path}: 스위치로 닫는데 앞단 표(lib/prefs/off-screens.ts)에 없다 — 응답이 200 으로 나간다`);
  for (const path of table) {
    assert.equal(switchedOffScreen(path, {}), true, `${path}: 스위치가 꺼졌는데 앞단이 404 를 내지 않는다`);
    assert.equal(switchedOffScreen(`${path}/`, {}), true);
  }
  assert.equal(switchedOffScreen("/plan/my/protection/two-factor", {}), true, "아래 화면도");
  assert.equal(switchedOffScreen("/plan/my/lock", { APP_LOCK_ENABLED: "1" }), false, "켜진 화면을 닫는다");
  assert.equal(switchedOffScreen("/plan/my/social", { SOCIAL_ENABLED: "1" }), false);
  // 닫은 화면 둘은 404 가 아니다 — 스위치와 상관없이 page.tsx 까지 가서 내 설정으로 옮겨 간다(휴대폰 앱의 옛 링크)
  for (const moved of ["/plan/my/character", "/plan/my/app-prefs"]) for (const env of [{}, { CHARACTER_ENABLED: "1", APP_PREFS_ENABLED: "1" }]) assert.equal(closedMyScreen(moved, env), false, `${moved}: 앞단이 404 로 막는다`);
  assert.equal(switchedOffScreen("/plan/my/activity", ENV), false);
  for (const open of ["/plan/my", "/plan/my/alerts", "/plan/my/autonomy", "/plan/my/locked", "/plan/talk"]) assert.equal(switchedOffScreen(open, {}), false, `${open}: 열린 화면을 닫는다`);
  const middleware = uncomment(read("middleware.ts"));
  // 없는 주소도 404 — 있는 화면 목록 = app/plan/my 아래 page.tsx 목록
  const pages = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? pages(join(dir, entry.name)) : entry.name === "page.tsx" ? [`/${dir.replace(/^app\//, "")}`] : []);
  assert.deepEqual([...MY_SCREEN_ROUTES].sort(), pages("app/plan/my").sort(), "앞단의 내 설정 화면 목록이 app/plan/my 화면과 다르다");
  for (const missing of ["/plan/my/nope", "/plan/my/alerts/x", "/plan/my/apps/a/b"]) assert.equal(closedMyScreen(missing, {}), true, `${missing}: 없는 주소인데 404 가 아니다`);
  for (const real of ["/plan/my", "/plan/my/", "/plan/my/alerts", "/plan/my/apps/naver", "/plan/my/connection-settings/naver"]) assert.equal(closedMyScreen(real, {}), false, `${real}: 있는 화면을 닫는다`);
  assert.equal(closedMyScreen("/plan/my/lock", {}), true);
  assert.equal(closedMyScreen("/plan/talk", {}), false);
  assert.match(middleware, /if \(closedMyScreen\(pathname\)\) return withSecurityHeaders\(NextResponse\.rewrite\(new URL\("\/__closed", request\.url\), \{ status: 404 \}\)\);/, "앞단(middleware)이 표로 404 를 내지 않는다");
  // 표의 판단은 화면이 쓰는 스위치 함수 그대로
  const offSource = read("lib/prefs/off-screens.ts");
  for (const name of ["appLockOn", "socialEnabled", "vaultInfoEnabled", "accountSecurityEnabled", "accountProtectionEnabled", "vaultActivityEnabled"]) assert.ok(offSource.includes(`${name}(`), `앞단 표가 ${name} 을 쓰지 않는다`);
});

await rule("6) 큰 글씨(200%)에서 옆 넘침 · 겹침 없음 — 알약 묶음 · 약관 탭 · 단계 이름(소스 쪽)", () => {
  const block = (css: string, selector: string) => { const at = css.indexOf(`${selector} {`); assert.ok(at >= 0, `${selector} 규칙이 없다`); return css.slice(at, css.indexOf("}", at)); };
  const seg = block(uncomment(read("components/settings-row.module.css")), ".seg");
  assert.match(seg, /flex-wrap:wrap/, "알약 묶음이 줄을 바꾸지 않는다(큰 글씨에서 화면 밖으로)");
  assert.match(seg, /max-width:100%/, "알약 묶음이 줄 폭을 넘는다");
  const my = uncomment(read("app/plan/my/my.module.css"));
  const stops = block(my, ".stops"), stop = block(my, ".stops span");
  assert.doesNotMatch(stops + stop, /position:\s*absolute|white-space:\s*nowrap|translateX/, "단계 이름이 고정 자리 · 한 줄이라 큰 글씨에서 겹친다");
  assert.match(stops, /grid-auto-columns:\s*minmax\(0, 1fr\)/, "단계 이름이 같은 폭 칸에 놓이지 않는다");
  const info = uncomment(read("app/plan/info/PlanInfo.module.css"));
  assert.doesNotMatch(block(info, ".tab"), /white-space:\s*nowrap/, "약관 문서 알약이 줄을 바꾸지 않는다");
  const globals = read("app/globals.css");
  assert.match(globals, /\.platform-legal-layout > aside a \{ white-space: normal; overflow-wrap: anywhere;/, "법적 고지 탭이 큰 글씨에서 줄을 바꾸지 않는다");
  assert.match(globals, /\.platform-legal-document h1, [^{]*\{ overflow-wrap: anywhere; \}/, "법적 고지 제목이 큰 글씨에서 잘린다");
  assert.ok(existsSync(join(ROOT, "scripts/ui-rules.d/big-text-settings.mjs")), "실제 화면 규칙(375px · 200%)이 없다");
});

await rule("7) 법적 고지의 전화 · 메일은 눌러진다 — 문장은 그대로", () => {
  const settings = platformLegalSettingsSchema.parse({ ...defaultPlatformLegalSettings, operatorName: "시험 상호", representativeName: "시험 대표", businessRegistrationNumber: "186-17-01752", mailOrderStatus: "reported", mailOrderSalesNumber: "2026-서울마포-1905", supportPhone: "010-1234-5678", supportEmail: "help@example.com", policyEffectiveDate: "2026-12-07" });
  let phones = 0, mails = 0;
  for (const type of ["business", "terms", "privacy", "ai", "refund"] as LegalDocumentType[]) {
    for (const section of createLegalDocument(type, settings).sections) for (const text of [...(section.paragraphs ?? []), ...(section.items ?? [])]) {
      const parts = legalTextParts(text);
      assert.equal(parts.map((part) => part.text).join(""), text, "문장이 바뀌었다");
      for (const part of parts.filter((item) => item.href)) {
        assert.match(part.href!, /^(tel:[\d+]+|mailto:[^\s]+@[^\s]+)$/, `${part.text}: 링크 모양`);
        if (part.href!.startsWith("tel:")) phones += 1; else mails += 1;
        assert.ok(!/186-17-01752|2026-12-07|1905/.test(part.text), `${part.text}: 전화 · 메일이 아닌 번호를 링크로 만들었다`);
      }
      if (text.includes("010-1234-5678")) assert.ok(parts.some((part) => part.href === "tel:01012345678"), `전화번호가 그냥 글자다: ${text}`);
      if (text.includes("help@example.com")) assert.ok(parts.some((part) => part.href === "mailto:help@example.com"), `메일이 그냥 글자다: ${text}`);
    }
  }
  assert.ok(phones >= 1 && mails >= 1, `사업자 정보의 고객 문의가 링크가 아니다(전화 ${phones} · 메일 ${mails})`);
  for (const file of ["components/platform-legal-page.tsx", "app/plan/info/page.tsx"]) {
    const source = uncomment(read(file));
    assert.match(source, /<li key=\{item\}><LegalText text=\{item\} \/><\/li>/, `${file}: 조항 줄을 연락처 링크 없이 그린다`);
    assert.match(source, /<p key=\{paragraph\}><LegalText text=\{paragraph\} \/><\/p>/, `${file}: 조항 문단을 연락처 링크 없이 그린다`);
  }
});

await rule("8) 링크 이름 = 가는 곳 — '도움말'이 사업자 정보로 가지 않는다", () => {
  const intro = uncomment(read("components/intro-site/intro-site.tsx"));
  assert.doesNotMatch(intro, /도움말/, "첫 화면에 '도움말' 링크가 있는데 로그인 전 도움말 화면은 없다(사업자 정보로 간다)");
  assert.match(intro, /BUSINESS_INFO_LINK = \{ href: "\/business-info", label: "사업자 · 약관 정보" \}/);
  assert.match(intro, /href=\{BUSINESS_INFO_LINK\.href\}>\{BUSINESS_INFO_LINK\.label\}/, "자주 묻는 질문 머리 링크가 같은 이름 · 주소를 쓰지 않는다");
});

assert.equal(passed, started, "건너뛴 규칙이 있다");
console.log(`site check doors: ok (${passed} rules)`);
}
main().catch((error) => { console.error(error); process.exit(1); });
