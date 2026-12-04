import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ERASE_ROW, isControl, isSoon, MENU_CONTROLS, MY_MENU_SECTIONS, PRIVACY_ROWS, SOON_LABEL, WORK_ALERT_SWITCHES, type MenuRow } from "../lib/prefs/settings-menu";

/*
 * 설정 메뉴의 일반 규칙 — '죽은 줄이 없다'. 내 설정(/plan/my)과 기존 계정 설정 메뉴(PC 왼쪽 메뉴 · 휴대폰 계정 설정 목록) 모두.
 *   (a) 주소 줄은 저장소에 있는 화면(app/<경로>/page.tsx)으로 가고, #칸이 있으면 그 칸(id="…")이 저장소에 있다
 *   (b) 준비 중 줄은 눌렀을 때 '준비 중'과 지금은 어디서 할 수 있는지를 보인다(SoonRow) — 눌러도 아무 일 없는 줄이 아니다
 *   (c) 내 설정 화면은 표(lib/prefs/settings-menu.ts)에서 줄을 그린다 — 화면에 손으로 적은 주소 · 빈 링크(#) · 빈 onClick 이 없다
 *   (d) 묶음 순서 · 줄 이름은 한 번씩만(같은 id 두 번 없음), 글은 짧게(375px 에서 두 줄 안)
 * 진짜로 눌러 보는 확인(375px 넘침 · 줄마다 열어 보기 · 준비 중 줄 눌러 보기)은 scripts/ui-rules.mjs 의 '내 설정' 장면.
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

// ── (a) · (d) 내 설정 메뉴 표 ──
const rows: Array<{ row: MenuRow; where: string }> = [
  ...MY_MENU_SECTIONS.flatMap((section) => section.rows.map((row) => ({ row, where: `내 설정 · ${section.title} · ${row.label}` }))),
  { row: ERASE_ROW, where: `내 설정 · 본인 정보 지우기 · ${ERASE_ROW.label}` },
  ...PRIVACY_ROWS.map((row) => ({ row, where: `내 설정 · 개인정보 · 보안 · ${row.label}` })),
];
{
  assert.deepEqual(MY_MENU_SECTIONS.map((section) => section.id), ["alerts", "account", "help"], "표의 묶음 순서 — 알림 → 계정 → 도움");
  const ids = rows.map(({ row }) => row.id);
  assert.equal(new Set(ids).size, ids.length, "줄 id 가 겹치지 않는다");
  for (const { row, where } of rows) {
    assert.ok(row.label.length <= 16 && row.line.length <= 30, `${where}: 짧게(이름 16자 · 설명 30자 안) — ${row.label} / ${row.line}`);
    if (isControl(row)) assert.ok((MENU_CONTROLS as readonly string[]).includes(row.control), `${where}: 바로 바꾸는 줄은 정해진 부품만 — ${row.control}`);
    else if (isSoon(row)) assert.ok(/^지금은 /.test(row.now) && row.now.length <= 60, `${where}: 준비 중 줄은 '지금은 …' 으로 지금 할 수 있는 길을 말한다 — ${row.now}`);
    else checkHref(row.href, where);
  }
  assert.ok(rows.some(({ row }) => isSoon(row)) && rows.some(({ row }) => !isSoon(row)), "주소 줄과 준비 중 줄이 둘 다 있다(시험이 두 길을 모두 본다)");
  // 지금 저장 길이 없는 설정은 주소 줄로 꾸미지 않는다(맡긴 정보만 지우기). 작업 알림은 저장 길이 생겨 준비 중 줄이 아니라 스위치다
  assert.ok(rows.some(({ row }) => row.id === "erase" && isSoon(row)), "erase: 지우는 길이 생기기 전까지 준비 중");
  assert.ok(!rows.some(({ row }) => row.id === "work-alerts"), "작업 알림은 준비 중 줄로 남아 있지 않다(스위치로 바뀌었다)");
  assert.deepEqual(WORK_ALERT_SWITCHES.map((item) => item.id), ["enabled", "progress", "hidden"], "작업 알림 스위치 셋 — 켜고 끄기 · 진행 중 알림 · 내용 숨김");
  for (const item of WORK_ALERT_SWITCHES) assert.ok(item.label.length <= 16 && item.line.length <= 30, `${item.id}: 짧게`);
}

// ── (a) 기존 계정 설정 메뉴(PC 왼쪽 메뉴 · 휴대폰 목록)의 주소도 같은 규칙 ──
for (const file of ["app/plan/SettingsMenu.tsx", "app/plan/settings/SettingsIndex.tsx"]) {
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
  assert.match(soon, /<StatusBadge[^>]*>\{SOON_LABEL\}<\/StatusBadge>/, "누르기 전에도 '준비 중' 표시가 보인다");
  assert.match(soon, /role="status"[^>]*>\{open \? `\$\{SOON_LABEL\}이에요\. \$\{now\}` : ""\}/, "누르면 '준비 중이에요. 지금은 …' 한 줄이 열린다");
  assert.ok(!/href=/.test(soon), "준비 중 줄은 다른 화면으로 가지 않는다");
}

// ── (c) 내 설정 화면은 표에서 그린다 ──
{
  const screen = read("app/plan/my/My.tsx");
  assert.match(screen, /MY_MENU_SECTIONS\.map/, "알림 · 계정 · 도움은 표에서 그린다");
  assert.match(screen, /<MenuRows rows=\{\[ERASE_ROW\]\} \/>/, "본인 정보 지우기 줄도 표에서");
  // AI 국외 이전 동의 철회 줄 — 개인정보 · 보안 묶음에서 표(PRIVACY_ROWS)로 그린다. 화면에 따로 손으로 넣지 않는다
  assert.ok(PRIVACY_ROWS.some((row) => row.id === "ai-consent" && isControl(row) && row.control === "ai-consent"), "개인정보 · 보안 표에 AI 동의 철회 줄이 있다");
  assert.match(screen, /<MenuRows rows=\{PRIVACY_ROWS\} \/>/, "개인정보 · 보안 묶음이 표의 줄을 그린다");
  assert.match(screen, /row\.control === "ai-consent" && <AiConsentRow \/>/, "AI 동의 줄은 동의 부품(AiConsentRow)으로");
  assert.equal((screen.match(/<AiConsentRow \/>/g) ?? []).length, 1, "AI 동의 줄은 표를 거쳐 한 번만 그린다");
  assert.match(screen, /isSoon\(row\) \? <SoonRow/, "준비 중 줄은 SoonRow 로");
  assert.match(screen, /section\.id === "alerts" && <WorkAlerts initial=\{workAlerts\} \/>/, "알림 묶음 맨 위에 작업 알림 스위치");
  const alerts = read("app/plan/my/WorkAlerts.tsx");
  assert.match(alerts, /WORK_ALERT_SWITCHES\.map/, "스위치는 표에서 그린다");
  assert.match(alerts, /fetch\("\/api\/prefs\/work-notices", \{ method: "PUT"/, "누르면 바로 저장한다");
  assert.match(alerts, /: before\)/, "저장이 안 되면 앞의 값으로 되돌린다");
  assert.match(alerts, /지금은 대신 하는 일이 꺼져 있어 바꿀 수 없어요/, "바꿀 수 없을 때도 왜인지 보인다(죽은 스위치가 아니다)");
  const hrefs = [...screen.matchAll(/href=\{([^}]+\)?)\}/g)].map((match) => match[1]);
  for (const href of hrefs) assert.ok(["row.href", "agentConnectionsHref()"].includes(href), `화면에 손으로 적은 주소가 없다(표 또는 기존 주소 함수만) — ${href}`);
  assert.ok(!/href="/.test(screen), "화면에 글자 그대로 적은 주소가 없다");
  assert.ok(!/href="#"|onClick=\{\(\) => \{\}\}|onClick=\{undefined\}/.test(screen), "빈 링크 · 빈 onClick 이 없다");
  // 연결한 서비스 — 이름마다 한 줄, 누르면 기존 '앱 · 서비스 연결' 화면(연결 추가 · 끊기는 거기서)
  assert.match(screen, /connections\?\.map\(\(item\) => <Link[^>]*href=\{agentConnectionsHref\(\)\}[^>]*data-my-connection=\{item\.id\}/, "연결한 서비스 이름마다 줄 하나 → 기존 연결 화면");
  assert.match(read("app/plan/my/page.tsx"), /filter\(\(item\) => item\.connected\)\.map\(\(item\) => \(\{ id: item\.id, name: item\.name \}\)\)/, "연결한 것만 · 이름만 넘긴다");
  const css = read("app/plan/my/my.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), "색은 토큰(--app-*)만 쓴다");
}

console.log(`settings-menu: ok (내 설정 줄 ${rows.length}개 · 준비 중 ${rows.filter(({ row }) => isSoon(row)).length}개 · 기존 계정 설정 메뉴 주소까지)`);
