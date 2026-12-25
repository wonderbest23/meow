import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALERT_KIND_GROUPS, ALERT_KINDS } from "../lib/prefs/alert-kinds";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 내 설정 하위 화면 2차 시안(사장님 2026-12-16) — 계정 보호 · 알림. 값은 우리가 정한 값(lib/look/sub-v2-my.json), 참고 앱 실측이 아니다.
 * 색 · 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — 값 표가 그 표와 같은 값인지도 본다.
 *   S1 계정 보호  흰 바탕 · 맨 위 상태 카드(방패 원 + 2단계 인증의 실제 상태 한 줄 + 가는 막대 — 읽기 전에는 글 · 막대 없음) · 줄 셋은 테두리 줄 하나씩(앞 선 아이콘)
 *                 2단계 인증이 꺼져 있을 때만 검정 '켜기' 네모(같은 링크) · 로그인된 기기 'n개 ›' · 앱 잠금 '앱에서'(누르는 곳 아님)
 *   S2 알림       '알림 받기'는 큰 대표 카드 · 나머지 종류와 대신 하는 일 스위치는 묶음 이름 + 선으로 나눈 줄 목록(앞 선 아이콘 · 왼쪽 제목과 설명 · 오른쪽 스위치)
 *                 아래 링크는 꺾쇠 줄 · 알림 꺼짐 안내는 옅은 기운 줄
 *   S3 색         고정 색(#hex · rgb) 없이 --ui-* 토큰만 · 강조색 글 = --ui-accent(어두운 화면은 토큰이 밝아진다) · 채움 위 글 = --ui-on-fill · 초점 테두리
 *   S4 그대로     하위 화면 틀 · 다른 화면이 쓰는 알약(.pill) · 누르는 자리 44 · 저장 · 잠금 배선
 * 실제 화면에서 재는 쪽은 scripts/ui-rules.mjs(MEASURED_ALERTS) · scripts/ui-rules.d/alert-kinds.mjs · connection-settings.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function decl(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
/** 2차 시안 덩어리 — 표시 주석 뒤부터 파일 끝까지 */
function block(css: string, path: string): string { const from = css.indexOf("2차 시안(2026-12-16)"); assert.ok(from >= 0, `${path}: 2차 시안 표시`); return css.slice(from); }
const L = JSON.parse(text("lib/look/sub-v2-my.json"));
const E = JSON.parse(text("lib/look/editorial.json"));
const DARK = ':global(html[data-app-theme="dark"])';

rule("S0 값 표 — 우리가 정한 값이라고 적혀 있다", () => {
  assert.match(L._, /사장님 2026-12-16\(2차 시안\)/); assert.match(L._, /참고 앱을 잰 값이 아니다/);
  // 2026-12-25 새 모양과 같은 값 · 화면 규칙이 재는 색(seen)도 밝은 화면 토큰 값 그대로(표가 따로 늙지 않게)
  const rgb = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  assert.equal(L.fillValue, E.button.fill); assert.equal(L.onFill, E.button.onFill); assert.equal(L.protection.turnOn.radius, E.button.radius); assert.equal(L.hair, E.row.line);
  assert.deepEqual(L.seen.accent, rgb(E.tokens["--ui-accent"])); assert.deepEqual(L.seen.tint, rgb(E.tokens["--ui-tint"]));
});

rule("S1 계정 보호 — 상태 카드 · 테두리 줄 셋 · 꺼져 있을 때만 '켜기'", () => {
  const css = read("app/plan/my/settings-detail.module.css"), P = L.protection;
  assert.match(text("app/plan/my/protection/page.tsx"), new RegExp(`<SubScreen id="protection" title="계정 보호" tone="${P.tone}"><Protection /></SubScreen>`));
  assert.equal(decl(css, ".prot").gap, P.gap);
  const status = decl(css, ".protStatus");
  assert.equal(status["border-radius"], P.status.radius); assert.equal(status.border, P.status.border); assert.equal(status.background, P.status.background);
  const badge = decl(css, ".protBadge");
  assert.equal(badge.width, P.status.badge); assert.equal(badge.height, P.status.badge); assert.equal(badge["border-radius"], "50%"); assert.equal(badge.background, L.tint); assert.equal(badge.color, L.accent);
  const title = decl(css, ".protTitle");
  assert.equal(title["font-size"], P.status.title); assert.equal(title["font-weight"], P.status.titleWeight);
  assert.equal(decl(css, ".protBar").height, P.status.bar); assert.equal(decl(css, ".protBar i").background, P.status.barFill);
  assert.equal(decl(css, ".protBar i").width, "0"); assert.equal(decl(css, ".protBar[data-on] i").width, "100%");
  const row = decl(css, ".protRow");
  assert.equal(row["min-height"], P.row.minHeight); assert.equal(row["border-radius"], P.row.radius); assert.equal(row.border, P.row.border);
  assert.ok(parseFloat(row["min-height"]) >= L.tap, "누르는 자리");
  const icon = decl(css, ".protIcon");
  assert.equal(icon.width, P.row.icon); assert.equal(icon.color, L.accent);
  const on = decl(css, ".protOn");
  assert.equal(on.height, P.turnOn.height); assert.equal(on["border-radius"], P.turnOn.radius); assert.equal(on.background, L.fill); assert.equal(on.color, L.onFill, "켜기: 채움 위 글"); assert.equal(on["font-weight"], P.turnOn.weight);
  const onDark = decl(css, `${DARK} .prot .protOn`); assert.equal(onDark.background, L.fillValue, "켜기: 어두운 화면 채움"); assert.equal(onDark.color, L.onFill, "켜기: 어두운 화면 채움 위 글(대비)");

  const view = text("app/plan/my/Protection.tsx");
  // 상태를 끝내 읽지 못하면 빈 상태 카드를 남기지 않는다(방패만 있는 큰 빈 칸 — 2026-12-16 미리보기에서 본 흠)
  assert.match(view, /settled && factor === null \? null : <div className=\{styles\.protStatus\}/);
  // 상태 카드 — 실제 값(2단계 인증)만. 읽기 전(null)에는 글도 막대도 없다
  assert.match(view, /data-protection-status=\{factor === null \? "loading" : factor \? "on" : "off"\}/);
  assert.match(view, /factor === null \? "" : t\("ko", factor \? "protection\.status\.on" : "protection\.status\.off"\)/);
  assert.match(view, /factor === null \? null : <span className=\{styles\.protBar\} aria-hidden="true" data-on=\{factor \? "" : undefined\}><i \/><\/span>/);
  assert.ok(!/devices[^;\n]*protBar|protBar[^;\n]*devices|lock[^;\n]*protBar/i.test(view), "막대는 2단계 인증 하나만 센다(기기 수 · 앱 잠금은 세지 않는다)");
  // 줄 셋 — 같은 표시 · 같은 링크 · 같은 값 글
  assert.match(view, /<Link className=\{styles\.protRow\} href="\/plan\/my\/protection\/two-factor" data-protection-row="two-factor">/);
  assert.match(view, /<Link className=\{styles\.protRow\} href="\/plan\/my\/protection\/devices" data-protection-row="devices">/);
  assert.match(view, /<div className=\{styles\.protRow\} aria-disabled="true" data-protection-row="app-lock">/);
  assert.match(view, /factor === null \? "" : factor \? "인증 앱 사용 중" : "꺼짐"/); assert.match(view, /devices === null \? "" : `\$\{devices\}개`/); assert.match(view, />앱에서</);
  assert.equal(view.match(/className=\{styles\.protIcon\}/g)?.length, 3, "줄마다 앞 선 아이콘");
  // '켜기'는 꺼져 있을 때만 · 따로 누르는 곳이 아니라 같은 링크 안의 글
  assert.match(view, /factor === false \? <span className=\{styles\.protOn\} data-protection-turn-on="">\{t\("ko", "protection\.turnOn"\)\}<\/span> : <ChevronRight/);
  assert.equal(view.match(/href=/g)?.length, 2, "링크는 둘뿐(앱 잠금은 누르는 곳이 아니다)");
  assert.equal(ko["protection.turnOn"], "켜기");
  for (const key of ["protection.status.on", "protection.status.off", "protection.status.onLine", "protection.status.offLine"] as const) assert.ok(ko[key].includes("2단계 인증") || ko[key].length > 8, key);
  for (const fake of ["3개 중", "1대 로그인", "관리"]) assert.ok(!view.includes(fake), `시안 그림의 없는 글을 옮기지 않는다: ${fake}`);
});

rule("S2 알림 — 대표 카드 · 묶음 이름과 선으로 나눈 줄 · 꺾쇠 줄", () => {
  const css = read("app/plan/my/my.module.css"), A = L.alerts;
  const hero = decl(css, ".v2Hero");
  assert.equal(hero["min-height"], A.hero.minHeight); assert.equal(hero["border-radius"], A.hero.radius); assert.equal(hero.border, A.hero.border); assert.equal(hero.background, L.tint);
  const badge = decl(css, ".v2Badge");
  assert.equal(badge.width, A.hero.badge); assert.equal(badge["border-radius"], "50%"); assert.equal(badge.color, L.accent);
  const heroTitle = decl(css, ".v2HeroTitle");
  assert.equal(heroTitle["font-size"], A.hero.title); assert.equal(heroTitle["font-weight"], A.hero.titleWeight);
  assert.equal(decl(css, ".v2Group")["margin-top"], A.group.top);
  const label = decl(css, ".v2GroupLabel");
  assert.equal(label["font-size"], A.group.label); assert.equal(label["font-weight"], A.group.labelWeight);
  const row = decl(css, ".v2Row");
  assert.equal(row["min-height"], A.row.minHeight); assert.ok(parseFloat(row["min-height"]) >= L.tap); assert.equal(row.padding, A.row.padding); assert.ok(row.padding.endsWith(` ${L.seen.alerts.rowPadRight}px`), "화면 규칙이 재는 줄 안쪽 끝");
  assert.equal(parseFloat(A.row.minHeight), L.seen.alerts.row); assert.equal(parseFloat(A.hero.minHeight), L.seen.alerts.hero); assert.equal(parseFloat(A.group.top), L.seen.alerts.group); assert.ok(!("border-radius" in row) && !("background" in row), "줄은 알약이 아니다");
  assert.equal(decl(css, ".v2List > * + *")["border-top"], L.hair);
  const icon = decl(css, ".v2Icon");
  assert.equal(icon.width, A.row.icon); assert.equal(icon.color, L.accent);
  assert.equal(decl(css, ".v2Title")["font-size"], A.row.title);
  const line = decl(css, ".v2Line");
  assert.equal(line["font-size"], A.row.line); assert.ok(!("text-align" in line), "설명은 가운데가 아니라 제목 아래 왼쪽");
  const notice = decl(css, ".v2Notice");
  assert.equal(notice["border-radius"], A.notice.radius); assert.equal(notice.background, L.tint); assert.equal(notice["margin-bottom"], A.notice.bottom);

  // 묶음 — 표에서. 첫 줄(알림 받기)이 대표, 나머지는 모두 이름 있는 묶음에 든다
  assert.equal(ALERT_KINDS[0].id, "allow"); assert.equal(ALERT_KINDS[0].group, "main");
  for (const kind of ALERT_KINDS.slice(1)) assert.ok(ALERT_KIND_GROUPS.some((group) => group === kind.group), `${kind.id}: 묶음`);
  for (const group of ALERT_KIND_GROUPS) { assert.ok(ALERT_KINDS.some((kind) => kind.group === group), `${group}: 빈 묶음 없음`); assert.ok(ko[`alerts.group.${group}`].trim()); }
  assert.ok(ko["alerts.group.work"].trim() && ko["alerts.group.more"].trim());
  const kinds = text("app/plan/my/AlertKinds.tsx");
  assert.match(kinds, /kind\.group === "main" \? styles\.v2Hero : styles\.v2Row/);
  assert.match(kinds, /ALERT_KIND_GROUPS\.map/); assert.match(kinds, /t\("ko", `alerts\.group\.\$\{group\}`\)/);
  assert.match(kinds, /aria-describedby=\{`my-alert-kind-\$\{kind\.id\}`\}/); assert.match(kinds, /<span id=\{`my-alert-kind-\$\{kind\.id\}`\} className=\{styles\.v2Line\}>\{kind\.line\}<\/span>/);
  assert.match(kinds, /const ICONS: Record<AlertKindId, LucideIcon>/, "종류마다 아이콘(빠지면 타입이 막는다)");
  const work = text("app/plan/my/WorkAlerts.tsx");
  assert.match(work, /className=\{styles\.v2GroupLabel\}>\{t\("ko", "alerts\.group\.work"\)\}/); assert.match(work, /<label key=\{item\.id\} className=\{styles\.v2Row\} data-my-switch=\{item\.id\}>/);
  assert.match(work, /const ICONS: Record<WorkAlertSwitch, LucideIcon>/); assert.match(work, /<span id=\{`my-switch-\$\{item\.id\}`\} className=\{styles\.v2Line\}>\{item\.line\}<\/span>/);
  assert.match(work, /const locked = !values \|\| busy \|\| \(item\.id !== "enabled" && !values\.enabled\);/, "작업 알림을 끄면 아래는 잠근다");
  const schedule = text("app/plan/my/ScheduleAlertSwitch.tsx");
  assert.match(schedule, /<label className=\{styles\.v2Row\} data-my-switch="system_owned_actions">/); assert.match(schedule, /role="status">\{failed \? FAILED : LINE\}/);
  const page = text("app/plan/my/alerts/page.tsx");
  assert.match(page, /<Link key=\{link\.id\} className=\{styles\.v2Row\} href=\{link\.href\} aria-describedby=\{`my-alert-\$\{link\.id\}`\} data-my-alert-link=\{link\.id\}>/);
  assert.match(page, /className=\{styles\.v2GroupLabel\}>\{t\("ko", "alerts\.group\.more"\)\}/); assert.match(page, /<ChevronRight className=\{styles\.v2Chev\}/);
  const off = text("app/plan/my/AlertsOffNotice.tsx");
  assert.match(off, /className=\{styles\.v2Notice\} aria-describedby="my-alerts-off" onClick=\{\(\) => void openAppSettings\(OS_SETTINGS_TARGET\)\}/); assert.match(off, /data-alerts-off=""/);
  for (const [path, source] of [["AlertKinds", kinds], ["WorkAlerts", work], ["ScheduleAlertSwitch", schedule], ["alerts/page", page], ["AlertsOffNotice", off]] as const) {
    assert.ok(!/styles\.pill/.test(source), `${path}: 따로 떨어진 알약 줄을 쓰지 않는다`);
    for (const fake of ["중요한 알림만", "골라 받기"]) assert.ok(!source.includes(fake), `${path}: 시안 그림의 없는 글`);
  }
});

rule("S3 색 — 토큰만 · 강조색 하나 · 채움은 새 모양 채움 · 초점 테두리", () => {
  for (const [path, root, focus] of [["app/plan/my/settings-detail.module.css", ".prot", [".protRow:focus-visible"]], ["app/plan/my/my.module.css", ".v2", ["a.v2Row:focus-visible", ".v2Notice:focus-visible"]]] as const) {
    const css = read(path), part = block(css, path).replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b(?!-)/i.test(part), `${path}: 2차 시안 덩어리에 고정 색이 없다`);
    assert.equal(decl(css, root)["--sub-accent"], L.accentValue);
    assert.equal(decl(css, `${DARK} ${root}`)["--sub-accent"], L.accentDark);
    for (const selector of focus) assert.match(decl(css, selector).outline, /var\(--app-focus-ring\)/, selector);
  }
  assert.equal(decl(read("app/plan/my/settings-detail.module.css"), ".prot")["--sub-fill"], L.fillValue);
});

rule("S4 그대로 — 하위 화면 틀 · 다른 화면의 알약 · 스위치 누르는 자리", () => {
  const css = read("app/plan/my/my.module.css");
  // 틀 값 자체는 scripts/rule-screen-gaps.test.ts 가 잠근다 — 여기서는 2차 시안 덩어리가 틀 · 알약 · 스위치 규칙을 다시 쓰지 않는지만 본다
  const part = block(css, "app/plan/my/my.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selector] of part.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{/g)) assert.ok(/\.v2/.test(selector), `2차 시안 규칙은 .v2… 만 건드린다: ${selector}`);
  for (const selector of [".sub", ".subBody", ".subBack", ".pill", ".pillNote", ".switch", ".switch::before"]) assert.ok(Object.keys(decl(css, selector)).length, selector);
  const detail = read("app/plan/my/settings-detail.module.css"), detailPart = block(detail, "settings-detail").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selector] of detailPart.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{/g)) assert.ok(/\.prot/.test(selector), `2차 시안 규칙은 .prot… 만 건드린다: ${selector}`);
  // 앱 잠금 · 개인정보 안내도 2026-12-17(남은 화면 맞추기)에 같은 2차 시안으로 옮겼다 — 알약 줄 대신 이 덩어리의 .v2 부품을 쓴다(값 · 배선은 scripts/rule-sub-v2-rest-my.test.ts)
  for (const path of ["app/plan/my/lock/AppLockSwitch.tsx", "app/plan/my/privacy/page.tsx"]) { assert.ok(!/styles\.pill\b/.test(text(path)), `${path}: 알약 줄을 쓰지 않는다`); assert.match(text(path), /styles\.v2Row\b|styles\.v2Hero\b/, `${path}: 2차 시안 줄 · 대표 카드`); }
});

if (failed) { console.log(`\nrule-sub-v2-my: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-my: ok");
