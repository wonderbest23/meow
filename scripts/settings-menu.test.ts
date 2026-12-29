import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { own } from "../lib/look/own-look.mjs";
import { ACCOUNT_CARD, ALERT_LINKS, CONTROL_SCREENS, ERASE_ROW, isAction, isControl, isSoon, MENU_ACTIONS, MENU_CONTROLS, MENU_ICONS, MY_LAYOUT, MY_MENU_GROUPS, MY_SUB_SCREENS, SOON_LABEL, WORK_ALERT_SWITCHES, type MenuRow } from "../lib/prefs/settings-menu";

/*
 * 설정 메뉴의 일반 규칙 — '죽은 줄이 없다' + '순서 · 묶음 · 줄 모양은 참고 앱 실측대로'(저장소 밖 명세 10 의 2-7 · 9장 R-LAYOUT-4).
 *   (a) 주소 줄 · 안내 카드 · 계정 카드 · 하위 화면은 저장소에 있는 화면(app/<경로>/page.tsx)으로 가고, #칸이 있으면 그 칸(id="…")이 저장소에 있다
 *   (b) 준비 중 줄은 되게 될 때까지 화면에 그리지 않는다(2026-12-29 화면 점검) — 표에서 주소 줄 · 바로 하는 일 줄이 되면 저절로 보인다. 준비 중 줄 부품(SoonRow)을 쓰는 자리가 생기면 눌렀을 때 지금 할 수 있는 길을 보인다
 *   (c) 내 설정 화면은 표(lib/prefs/settings-menu.ts)에서 그린다 — 화면에 손으로 적은 주소 · 빈 링크(#) · 빈 onClick 이 없다
 *   (d) 순서 · 묶음(실측): 사용량 카드 → 연결 카드 → [개인정보 · 보안] 안내 카드 + 줄 → [앱 설정] 줄 → [도움받기] 줄.
 *       계정 카드 자리(맨 위) · 묶음 이름은 우리 모양(lib/look/own-look.json my.layout · my.groupTitles — scripts/own-look.test.ts).
 *       줄 모양은 아이콘 + 이름 + › 뿐(설명 줄 없음). 참고 앱에만 있는 줄(결제 수단 · 공개 범위 · 차단 · 위젯 · 언어 · 의견 · 버전)은 만들지 않고,
 *       우리에게만 있는 줄(AI 국외 이전 동의 · 맡긴 정보 지우기 · 로그아웃 · 탈퇴 · 작업 알림 스위치)은 남긴다
 * 진짜로 눌러 보는 확인(375 · 412px 넘침 · 줄마다 열어 보기 · 실측 치수)은 scripts/ui-rules.mjs 의 '내 설정' 장면.
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = join(dir, name);
    if (statSync(join(ROOT, path)).isDirectory()) walk(path, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(path);
  }
  return out;
}
const SOURCES = [...walk("app"), ...walk("components")].map((path) => read(path));

/** 주소 → 화면 파일이 있는가 · #칸이 저장소 어딘가에 id 로 있는가 */
function checkHref(href: string, where: string) {
  assert.ok(href.startsWith("/") && !href.startsWith("//"), `${where}: 사이트 안 주소다 — ${href}`);
  const [beforeHash, hash] = href.split("#");
  const path = beforeHash.split("?")[0].replace(/\/+$/, "");
  assert.ok(existsSync(join(ROOT, "app", path, "page.tsx")), `${where}: ${href} 의 화면(app${path}/page.tsx)이 있다`);
  if (hash) assert.ok(SOURCES.some((source) => source.includes(`id="${hash}"`)), `${where}: ${href} 의 칸(id="${hash}")이 저장소에 있다`);
}

// ── (d) 순서 · 묶음 · 줄 모양 ──
const rows: Array<{ row: MenuRow; where: string }> = MY_MENU_GROUPS.flatMap((group) => group.rows.map((row) => ({ row, where: `내 설정 · ${group.title} · ${row.label}` })));
{
  assert.deepEqual([...MY_LAYOUT], own("my.layout"), "화면 순서 — 우리 모양 표(계정 카드 맨 위) · 나머지는 실측(사용량 → 연결 → 개인정보 · 보안 → 앱 설정 → 도움받기)");
  assert.deepEqual(MY_MENU_GROUPS.map((group) => group.id), MY_LAYOUT.filter((id) => MY_MENU_GROUPS.some((group) => group.id === id)), "묶음 표의 순서가 화면 순서와 같다");
  assert.deepEqual(MY_MENU_GROUPS.map((group) => group.title), own("my.groupTitles"), "묶음 이름 — 우리 모양 표");
  assert.deepEqual(MY_MENU_GROUPS.map((group) => group.rows.map((row) => row.id)), [
    ["payments", "autonomy", "app-lock", "ai-consent", "security", "erase-talk", "erase-offers", "erase"],
    ["alerts", "theme", "widget", "channel"],
    ["support", "policy"],
  ], "묶음마다 줄 순서 — 참고 앱 순서(결제 수단 → 권한 → 계정 보호 · 알림 → 화면 · 도움말 → 약관)에 우리에게만 있는 줄을 가장 가까운 자리에");
  // 결제 내역(우리에게만 있는 줄)은 참고 앱 '결제 수단' 자리 — 개인정보 · 보안 묶음 맨 위, 기존 내 계정 화면의 결제 내역 칸으로 간다(2026-12-04 지시: 결제 내역처럼 우리에게만 있는 줄은 알맞은 묶음에)
  assert.ok(rows.some(({ row }) => row.id === "payments" && !isSoon(row) && !isControl(row) && !isAction(row) && row.href === "/plan/me#me-payments" && row.label === "결제 내역"), "결제 내역 줄 → 내 계정 화면의 결제 내역 칸");
  assert.equal(ACCOUNT_CARD.line, "내 계정", "계정 카드 회색 줄은 '내 계정'(실측) — 결제 내역은 줄이 따로 있다");
  // 개인정보 · 보안 묶음만 맨 위에 안내 카드(실측) — 누르면 안내 하위 화면
  assert.deepEqual(MY_MENU_GROUPS.map((group) => Boolean(group.note)), [true, false, false], "안내 카드는 개인정보 · 보안 묶음에만");
  assert.equal(MY_MENU_GROUPS[0].note?.href, MY_SUB_SCREENS.privacy.href, "안내 카드 → 개인정보 · 보안 안내 화면");
  // '얼마나 맡기실래요'(own-look talk.autonomyTitle)는 참고 앱 '권한' 자리 — 하위 화면(3칸 슬라이더)으로 간다. 알림도 하위 화면
  assert.ok(rows.some(({ row }) => row.id === "autonomy" && !isSoon(row) && !isControl(row) && !isAction(row) && row.href === MY_SUB_SCREENS.autonomy.href), "단계 줄 → 단계 하위 화면");
  assert.ok(rows.some(({ row }) => row.id === "alerts" && !isSoon(row) && !isControl(row) && !isAction(row) && row.href === MY_SUB_SCREENS.alerts.href), "알림 줄 → 알림 하위 화면");
  // 참고 앱에만 있는 줄은 만들지 않는다
  const labels = rows.map(({ row }) => row.label).join(" ");
  assert.ok(!/결제 수단|공개 범위|차단|언어|의견|버전/.test(labels), "참고 앱에만 있는 줄이 없다");
  const ids = [...rows.map(({ row }) => row.id), ACCOUNT_CARD.id, ...MY_MENU_GROUPS.flatMap((group) => (group.note ? [group.note.id] : []))];
  assert.equal(new Set(ids).size, ids.length, "줄 id 가 겹치지 않는다");
  for (const { row, where } of rows) {
    assert.ok(!("line" in row), `${where}: 줄 모양은 아이콘 + 이름 + › — 설명 줄이 없다(실측)`);
    assert.ok(row.label.length <= 16, `${where}: 이름은 짧게(16자 안 — 375px 에서 한 줄) — ${row.label}`);
    assert.ok((MENU_ICONS as readonly string[]).includes(row.icon), `${where}: 아이콘은 정해진 표에서 — ${row.icon}`);
    if (isControl(row)) { assert.ok((MENU_CONTROLS as readonly string[]).includes(row.control), `${where}: 바꾸는 설정 줄은 정해진 부품만 — ${row.control}`); checkHref(CONTROL_SCREENS[row.control], `${where} · 하위 화면`); }
    else if (isAction(row)) assert.ok((MENU_ACTIONS as readonly string[]).includes(row.action), `${where}: 바로 하는 일 줄은 정해진 부품만 — ${row.action}`);
    else if (isSoon(row)) assert.ok(/^지금은 /.test(row.now) && row.now.length <= 60, `${where}: 준비 중 줄은 '지금은 …' 으로 지금 할 수 있는 길을 말한다 — ${row.now}`);
    else checkHref(row.href, where);
  }
  assert.ok(rows.some(({ row }) => isSoon(row)) && rows.some(({ row }) => !isSoon(row)), "주소 줄과 준비 중 줄이 둘 다 있다(시험이 두 길을 모두 본다)");
  // 지금 저장 길이 없는 설정은 주소 줄로 꾸미지 않는다(맡긴 정보만 지우기)
  assert.ok(rows.some(({ row }) => row.id === "erase" && isSoon(row) && row === ERASE_ROW), "erase: 지우는 길이 생기기 전까지 준비 중");
  assert.ok(rows.some(({ row }) => row.id === "ai-consent" && isControl(row) && row.control === "ai-consent"), "개인정보 · 보안 표에 AI 동의 철회 줄이 있다(우리에게만 있는 줄)");
  // 안내 카드 · 계정 카드 · 하위 화면 · 알림 링크도 죽은 주소가 없다
  for (const group of MY_MENU_GROUPS) if (group.note) { checkHref(group.note.href, `내 설정 · ${group.title} · 안내 카드`); assert.ok(group.note.title.length <= 20 && !("line" in group.note), `${group.note.id}: 짧은 이름만 — 설명 줄이 없다`); }
  checkHref(ACCOUNT_CARD.href, "내 설정 · 계정 카드");
  for (const [id, screen] of Object.entries(MY_SUB_SCREENS)) { checkHref(screen.href, `내 설정 · 하위 화면 ${id}`); assert.ok(screen.href.startsWith("/plan/my/"), `${id}: 내 설정 아래 주소`); }
  for (const link of ALERT_LINKS) { checkHref(link.href, `알림 · ${link.label}`); assert.ok(link.label.length <= 16 && !("line" in link), `${link.id}: 짧은 이름만`); }
  // 작업 알림 스위치 — 우리에게만 있는 것(참고 앱엔 작업 알림 끄기가 없다). 바꾸지 않고 알림 하위 화면에 그대로 둔다
  assert.deepEqual(WORK_ALERT_SWITCHES.map((item) => item.id), ["enabled", "progress", "hidden"], "작업 알림 스위치 셋 — 켜고 끄기 · 진행 중 알림 · 내용 숨김");
  for (const item of WORK_ALERT_SWITCHES) assert.ok(item.label.length <= 16 && !("line" in item), `${item.id}: 짧은 이름만`);
}

// ── (a) 기존 계정 설정 메뉴(PC 왼쪽 메뉴)의 주소도 같은 규칙 ──
for (const file of ["app/plan/SettingsMenu.tsx"]) {
  const hrefs = [...read(file).matchAll(/href: "([^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.length >= 4, `${file}: 메뉴 주소를 읽었다(${hrefs.length}개)`);
  for (const href of hrefs) checkHref(href, file);
}

// ── (b) 준비 중 줄 — 늘 '준비 중' 표시 + 누르면 '준비 중이에요. 지금은 …' ──
{
  const soon = read("app/plan/my/SoonRow.tsx");
  assert.equal(SOON_LABEL, "준비 중");
  assert.match(soon, /<button type="button"[^>]*onClick=\{/, "누르는 단추다(눌러도 아무 일 없는 줄이 아니다)");
  assert.match(soon, /aria-expanded=\{open\}/, "열림 상태를 알린다");
  // 글은 화면 언어 표(lib/i18n)에서 넘겨받고, 안 넘기면 한국어 그대로(SOON_LABEL) — 한국어 표 값이 같은지는 scripts/i18n-foundation.test.ts
  assert.match(soon, /badge = SOON_LABEL, line = `\$\{SOON_LABEL\}이에요\. \$\{now\}`/, "기본 글은 '준비 중' · '준비 중이에요. 지금은 …'");
  assert.match(soon, /<StatusBadge[^>]*>\{badge\}<\/StatusBadge>/, "누르기 전에도 '준비 중' 표시가 보인다");
  assert.match(soon, /role="status"[^>]*>\{open \? line : ""\}/, "누르면 '준비 중이에요. 지금은 …' 한 줄이 열린다");
  assert.match(soon, /<MenuIcon name=\{icon\}/, "다른 줄과 같은 모양(아이콘 + 이름)");
  assert.ok(!/href=/.test(soon), "준비 중 줄은 다른 화면으로 가지 않는다");
}

// ── (c) 내 설정 화면은 표에서 그린다 ──
{
  const screen = read("app/plan/my/My.tsx");
  assert.match(screen, /MY_MENU_GROUPS\.map/, "묶음은 표에서 그린다");
  assert.match(screen, /group\.note && <Link/, "안내 카드도 표에서");
  assert.match(screen, /row\.control === "ai-consent" && <AiConsentValue className=\{styles\.rowValue\} \/>/, "AI 동의 줄은 다른 줄과 같은 줄 + 오른쪽 회색 값(AiConsentValue) — 실측 12-3-a");
  assert.equal((screen.match(/<AiConsentValue /g) ?? []).length, 1, "AI 동의 줄은 표를 거쳐 한 번만 그린다");
  assert.ok(!/<AiConsentRow/.test(screen), "내 설정 줄 안에 알약 단추 부품(AiConsentRow)이 없다 — 바꾸기는 하위 화면 스위치에서(실측 12-3-b)");
  assert.match(screen, /isSoon\(row\) \? null/, "준비 중 줄은 그리지 않는다");
  assert.ok(!/SoonRow|my\.soon/.test(screen), "화면에 '준비 중' 줄이 없다");
  // 같은 양을 한 번만 — 쓴 수/한도 + 막대. 퍼센트는 막대를 읽어 주는 글로만, 안내 줄은 다 썼을 때(언제 다시 차는지) · 쓴 양을 모를 때만
  assert.match(screen, /data-my-usage-count="">\{usage\.used\}\/\{usage\.limit\}</, "사용량 = 쓴 수/한도");
  assert.equal((screen.match(/my\.usage\.percent/g) ?? []).length, 1); assert.match(screen, /aria-valuetext=\{t\(locale, "my\.usage\.percent"/, "퍼센트는 읽어 주는 글로만");
  assert.match(screen, /\(usage\.percent === null \|\| usage\.exhausted\) && <p/, "안내 줄은 필요할 때만");
  // 연결한 것이 없으면 제목과 › 만('0개' · '없어요'를 말하지 않는다)
  assert.match(screen, /connections\?\.length \? <span className=\{styles\.connCount\}/); assert.ok(!/my\.connections\.none/.test(screen), "빈 연결 안내가 없다");
  // 화면 순서 = 표의 순서(MY_LAYOUT — 계정 맨 위 → 사용량 → 연결 → 묶음)
  const at = (needle: string) => { const index = screen.indexOf(needle); assert.ok(index > 0, `화면에 ${needle} 이 있다`); return index; };
  const MARK: Record<string, string> = { account: 'data-my-section="account"', usage: 'data-my-section="usage"', connections: 'data-my-section="links"', privacy: "MY_MENU_GROUPS.map", app: "MY_MENU_GROUPS.map", support: "MY_MENU_GROUPS.map" };
  const order = [...new Set(MY_LAYOUT.map((id) => MARK[id]))].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "화면 순서가 MY_LAYOUT 과 같다");
  const hrefs = [...screen.matchAll(/href=\{([^}]+\)?)\}/g)].map((match) => match[1]);
  for (const href of hrefs) assert.ok(["row.href", "agentConnectionsHref()", "APPS_HREF", "group.note.href", "ACCOUNT_CARD.href", "CONTROL_SCREENS[row.control]"].includes(href), `화면에 손으로 적은 주소가 없다(표 또는 기존 주소 함수만) — ${href}`);
  assert.ok(!/href="/.test(screen), "화면에 글자 그대로 적은 주소가 없다");
  assert.ok(!/href="#"|onClick=\{\(\) => \{\}\}|onClick=\{undefined\}/.test(screen), "빈 링크 · 빈 onClick 이 없다");
  // 연결 카드 — 연결한 서비스 이름 + 개수, 누르면 나 탭 › 앱 · 서비스 연결(연결 추가 · 끊기는 거기서 — scripts/connect-apps.test.ts)
  assert.match(screen, /href=\{APPS_HREF\}[^>]*data-my-connections/, "연결 카드 → 앱 · 서비스 연결 화면");
  assert.match(screen, /connections\.map\(\(item, index\) => <span key=\{item\.id\} data-my-connection=\{item\.id\}/, "연결한 서비스 이름을 보인다");
  assert.match(read("app/plan/my/page.tsx"), /filter\(\(item\) => item\.connected\)\.map\(\(item\) => \(\{ id: item\.id, name: item\.name \}\)\)/, "연결한 것만 · 이름만 넘긴다");
  // 하위 화면 — 표의 주소마다 화면이 있고, 같은 틀(← 원 단추 + 가운데 제목)을 쓴다
  for (const [id, sub] of Object.entries(MY_SUB_SCREENS)) {
    const page = read(`app${sub.href}/page.tsx`);
    assert.match(page, /talkPageGate\(\)/, `${id}: 자율 채팅과 같은 문`);
    assert.match(page, new RegExp(`<SubScreen id="${id}" title=\\{MY_SUB_SCREENS\\.${id}\\.title\\}`), `${id}: 하위 화면 틀 + 표의 제목`);
    assert.ok(existsSync(join(ROOT, `app${sub.href}/loading.tsx`)), `${id}: 로딩 모양이 있다`);
  }
  assert.match(read("app/plan/my/alerts/page.tsx"), /<WorkAlerts initial=\{workAlerts\}(?: \/>|>)/, "알림 화면에 작업 알림 스위치(같은 묶음의 다른 줄은 안쪽에 — 예약한 일 알림)");
  // 앱에서만 보이는 줄(app: true) — 기기 부품이 있는 새 앱에서만 그린다(웹 · 옛 앱에는 눌러도 할 수 없는 줄이 없다)
  const appRows = rows.filter(({ row }) => !isSoon(row) && !isControl(row) && !isAction(row) && row.app === true).map(({ row }) => row.id);
  assert.deepEqual(appRows, ["app-lock", "widget"], "앱에서만 보이는 줄은 앱 잠금 · 위젯");
  assert.match(screen, /row\.app \? <AppOnlyRow key=\{row\.id\}><RowLink row=\{row\} \/><\/AppOnlyRow>/, "앱 줄은 AppOnlyRow 로 감싼다");
  const appOnly = read("app/plan/my/AppOnlyRow.tsx");
  assert.match(appOnly, /setShow\(deviceAvailable\(\)\)/, "기기 부품이 있을 때만 보인다");
  assert.match(read("lib/native-device.ts"), /isPluginAvailable\?\.\(DEVICE_PLUGIN\) === true/, "옛 앱(부품 없음)을 isPluginAvailable 로 가린다 — registerPlugin 의 빈 껍데기로 판단하지 않는다");
  const lock = read("app/plan/my/AppLockSwitches.tsx");
  assert.match(lock, /APP_LOCK_SWITCHES/, "앱 잠금 스위치는 표에서");
  assert.match(lock, /result\.reason === NO_DEVICE_LOCK\) showToast\(APP_LOCK_TOAST\)/, "기기 잠금이 없으면 켜지지 않고 토스트(실측 12-3-c)");
  assert.match(lock, /fetch\("\/api\/prefs\/work-notices", \{ method: "PUT"[^\n]*hidden: next/, "알림에서 내용 가리기 = 작업 알림 내용 숨김과 같은 값");
  assert.match(lock, /id="my-app-lock-line"[^>]*>\{lock \? first\.line : "앱에서만 켤 수 있어요"\}</, "웹에서는 왜 못 켜는지 보인다(죽은 스위치가 아니다) — 설명과 따로 두지 않고 그 자리에 하나만");
  assert.ok(!/type="password"|inputMode="numeric"/.test(lock), "앱 자체 비밀번호가 없다 — 기기 잠금을 빌려 쓴다");
  assert.match(read("app/plan/my/alerts/page.tsx"), /ALERT_LINKS\.map/, "알림 화면의 둘째 묶음은 표에서");
  assert.match(read("app/plan/my/privacy/page.tsx"), /PRIVACY_FACTS\.map/, "개인정보 안내 화면은 안내 표에서");
  const alerts = read("app/plan/my/WorkAlerts.tsx");
  assert.match(alerts, /WORK_ALERT_SWITCHES\.map/, "스위치는 표에서 그린다");
  assert.match(alerts, /fetch\("\/api\/prefs\/work-notices", \{ method: "PUT"/, "누르면 바로 저장한다");
  assert.match(alerts, /: before\)/, "저장이 안 되면 앞의 값으로 되돌린다");
  assert.match(alerts, /지금은 대신 하는 일이 꺼져 있어 바꿀 수 없어요/, "바꿀 수 없을 때도 왜인지 보인다(죽은 스위치가 아니다)");
  for (const path of ["app/plan/my/my.module.css", "app/plan/explore/explore.module.css"]) {
    const css = read(path).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), `${path}: 색은 토큰(--ui-* 실측 색 · --app-*)만 쓴다`);
  }
}

console.log(`settings-menu: ok (내 설정 줄 ${rows.length}개 · 준비 중 ${rows.filter(({ row }) => isSoon(row)).length}개 · 묶음 ${MY_MENU_GROUPS.length} · 하위 화면 ${Object.keys(MY_SUB_SCREENS).length} · 기존 계정 설정 메뉴 주소까지)`);
