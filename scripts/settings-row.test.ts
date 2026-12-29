import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { settingsHome } from "../lib/prefs/settings-home";
import { supportFaqCategories } from "../lib/support-chat/faq";

/*
 * lovable 구조 3단계 — 프로필 · 계정 설정 · 고객센터(시안 docs/design/settings-mock · lovable-mock/MSettings · MPref).
 * 1) 설정 행 카드는 공용 부품(components/settings-row) 하나 — 내 계정 · 고객센터 · 환경설정 · 보안 · 약관이 같은 것을 쓴다
 * 2) 규격 값(제목 20/500 행간 25 자간 -0.2 · 설명 14 · 소제목 16/500 · 카드 r16 20×24 · 행 20 · 휴대폰 카드 16 · 흰 띠 24 · 17/15 · 토글 46×28 · 전환 32)
 * 3) 색은 --app-* 토큰만(hex·rgba 없음)
 * 4) PC 설정 메뉴(뒤로 가기 · 설정 검색 · 계정 / 알림·도움 묶음) · 휴대폰은 '내 설정' 하나 — 옛 주소(/plan/settings · /plan/settings/devices)는 내 설정으로, 못 여는 계정 · 웹은 내 계정으로 보낸다(2026-12-29 화면 점검)
 * 5) 없는 설정을 만들지 않는다 — 시안의 말투·기본 지역·카카오 알림·대화 제안·'AI가 먼저 묻지 않고 할 일'·화면 캡처 붙이기·로그인 수단 연결은 화면에 없다
 * 6) 휴대폰 아래 막대는 지금 5칸 막대 하나 — 예전 설정 틀(BusinessAppChrome)은 옛 2칸 막대를 그리지 않는다(2026-12-07 점검 C-27 — 규칙 시험 scripts/site-check-doors.test.ts)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

// 1) 공용 부품을 쓴다
const component = read("components/settings-row.tsx");
for (const name of ["SettingsHeader", "SettingsHelpLink", "SettingsSection", "SettingsCard", "SettingsRow", "SettingsAvatar", "SettingsToggle", "SettingsSegment", "SettingsNote", "SettingsDisclosure"]) {
  assert.match(component, new RegExp(`export function ${name}\\b`), `${name} 이 없다`);
}
assert.match(component, /<input type="checkbox" role="switch"/, "토글은 실제 체크박스(role=switch)");
assert.match(component, /<details className=\{styles\.disclosure\}/, "펼치는 행은 실제 <details>");
// /plan/me 는 2026-12-06 참고 앱 '내 계정' 실측 틀(하위 화면 SubScreen + 흰 카드 줄 MeRows)로 옮겼다 — 규칙은 scripts/ref-look-me-login-loading.test.ts. 탈퇴 · 로그아웃 줄(AccountActions)은 보안 화면이 이 부품으로 계속 쓴다
const users = [
  "app/plan/me/AccountActions.tsx", "app/account/support/SupportCenter.tsx", "app/plan/info/page.tsx",
  "app/plan/settings/preferences/Preferences.tsx",
];
// 보안(로그아웃 · 회원 탈퇴)은 2026-12-07 내 설정 하위 화면 틀로 옮겼다 — 줄은 여전히 이 부품을 쓰는 AccountActions(위 목록)를 그린다
assert.match(read("app/plan/settings/security/Security.tsx"), /<LogoutRow look="plain" \/>[\s\S]*<DeleteAccountRow email=\{account\.email\} look="plain" \/>/, "보안 화면이 공용 로그아웃 · 탈퇴 줄(AccountActions)을 쓰지 않는다");
for (const path of users) assert.match(read(path), /from "(?:\.\.\/)+components\/settings-row";/, `${path}: 설정 행 카드 공용 부품을 쓰지 않는다`);
for (const path of ["app/account/support/SupportCenter.tsx", "app/plan/settings/preferences/Preferences.tsx"]) {
  assert.match(read(path), /<SettingsRow\b/, `${path}: 행을 공용 SettingsRow 로 그리지 않는다`);
  assert.match(read(path), /<SettingsCard\b/, `${path}: 카드를 공용 SettingsCard 로 그리지 않는다`);
}

// 2) 규격 값
const css = uncomment(read("components/settings-row.module.css"));
const rule = (selector: string) => {
  const at = css.search(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`));
  assert.ok(at >= 0, `'${selector}' 규칙이 없다`);
  return css.slice(at, css.indexOf("}", at) + 1);
};
assert.match(rule(".title.title"), /font-size:1\.25rem; font-weight:500; line-height:1\.5625rem; letter-spacing:-\.2px !important;/, "제목 20/500 행간 25 자간 -0.2");
assert.match(rule(".lead"), /margin:4px 0 0; color:var\(--app-muted\); font-size:\.875rem;/, "설명 14 회색 4px 아래");
assert.match(rule(".h2.h2"), /font-size:1rem; font-weight:500;/, "소제목 16/500");
assert.match(rule(".section"), /margin-top:24px;/, "소제목 위 24");
assert.match(rule(".section + .section"), /margin-top:32px;/, "카드 뒤 32");
assert.match(rule(".card"), /margin:16px 0 0; padding:20px 24px;[^}]*border-radius:var\(--ui-r\);/, "카드까지 16 · 카드 안쪽 20×24 · 새 모양 모서리");
assert.match(rule(".row"), /padding:20px 0;/, "행 위아래 20");
assert.match(rule(".row + .row"), /border-top:1px solid var\(--app-line\);/, "행 사이 1px 구분선");
assert.match(rule(".t"), /font-size:\.875rem; font-weight:500;/, "행 제목 14/500");
assert.match(rule(".d"), /color:var\(--app-muted\); font-size:\.875rem;/, "행 설명 14 회색");
assert.match(rule(".switch"), /width:46px; height:28px;/, "토글 46×28(PC)");
assert.match(css, /\.switch \{ width:32px; height:20px; border-radius:10px; \}/, "휴대폰 토글 32×20 r10(lovable 실측)");
assert.match(rule(".seg button"), /height:32px;/, "전환 단추 32"); assert.ok(rule(".seg button").includes(`border-radius: ${E.chip.radius};`) && rule(".seg").includes(`border-radius: ${E.chip.radius};`), "전환 틀 · 단추 = 새 모양 작은 모서리");
assert.match(rule(".note"), /border-radius:var\(--ui-r\); background:var\(--app-warning-bg\);/, "안내 띠 노란 바탕 · 새 모양 모서리");
assert.match(css, /\.card\[data-mobile=card\] \{ margin-top:12px; padding:16px; \}/, "휴대폰 행 카드 안쪽 16(Mobile.dc)");
assert.match(css, /\.card\[data-mobile=card\] \.row \{ gap:12px; padding:16px 0; \}/, "휴대폰 행 16");
assert.match(css, /\.card\[data-mobile=band\] \.row \{ flex-direction:column; align-items:flex-start; gap:14px; padding:24px 0; \}/, "흰 띠 항목 위아래 24(MPref)");
assert.match(css, /\.card\[data-mobile=band\] \.t \{ font-size:1rem; font-weight:500;/, "흰 띠 항목 제목 16/500(lovable 실측)");
assert.match(css, /\.card\[data-mobile=band\] \.d \{ margin-top:4px; font-size:\.875rem;/, "흰 띠 항목 설명 14(lovable 실측)");
assert.match(css, /\.card\[data-mobile=band\] \{ margin:0 -16px; padding:0 28px;/, "흰 띠 본문 좌우 28(lovable 실측)");

// 3) 색은 토큰만
for (const path of ["components/settings-row.module.css", "app/plan/SettingsMenu.module.css", "app/plan/settings/settings.module.css", "app/plan/me/PlanMe.module.css", "app/account/support/support.module.css", "app/plan/info/PlanInfo.module.css"]) {
  assert.doesNotMatch(uncomment(read(path)), /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, `${path}: 색을 하드코딩했다 — --app-* 토큰만`);
}
const theme = read("components/workspace-theme.module.css");
for (const token of ["--app-fill", "--app-fill-hover", "--app-danger-line", "--app-nav-selected"]) assert.match(theme, new RegExp(`${token}: color-mix\\(`), `${token} 토큰이 없다`);

// 4) PC 설정 메뉴 · 휴대폰은 내 설정 하나
const menu = read("app/plan/SettingsMenu.tsx");
assert.match(menu, /<Link href="\/plan" className=\{styles\.back\}>[\s\S]*?뒤로 가기<\/Link>/, "맨 위 '뒤로 가기'");
assert.match(menu, /placeholder="설정 검색"/, "설정 검색");
const labels = [...menu.matchAll(/label: "([^"]+)", (?:icon|words)/g)].map(match => match[1]);
assert.deepEqual(labels, ["내 계정", "내 사업", "결제 내역", "알림 설정", "고객센터", "이용 안내", "약관·정책"], "설정 메뉴 항목·순서");
assert.match(menu, /\{ label: "계정", items:[\s\S]*\{ label: "알림·도움", items:/, "묶음 제목 '계정' · '알림·도움'");
const menuCss = uncomment(read("app/plan/SettingsMenu.module.css"));
assert.match(menuCss, /\.item \{[^}]*height:32px; padding:4px 6px; border-radius:var\(--ui-r\);[^}]*font-size:\.875rem;/, "메뉴 항목 32 · 14px");
assert.match(menuCss, /\.item > svg \{[^}]*width:20px; height:20px;/, "메뉴 아이콘 20");
assert.match(menuCss, /\.item\[aria-current=page\] \{ background:var\(--app-nav-selected\);/, "선택 바탕 = 글자색 8%");
const chrome = read("app/plan/BusinessAppChrome.tsx");
assert.match(chrome, /\{settings \? <SettingsMenu \/> : <RailMenu /, "설정 화면에서는 왼쪽 메뉴가 설정 메뉴로 바뀐다");
// 설정 첫 화면은 내 설정 하나 — 열 수 없으면 내 계정(결제 내역 · 환불 요청 · 로그아웃 · 회원 탈퇴가 다 있다). 어느 쪽이든 환불 · 탈퇴 길이 끊기지 않는다
const APP = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 OneulstartApp", WEB = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
assert.equal(settingsHome(true, WEB, {}), "/plan/my");
assert.equal(settingsHome(false, WEB, {}), "/plan/me", "내 설정을 못 여는 계정 · 로그인 전");
assert.equal(settingsHome(true, APP, { WEB_APP_ONLY: "1" }), "/plan/my", "앱 안은 그대로 내 설정");
assert.equal(settingsHome(true, WEB, { WEB_APP_ONLY: "1" }), "/plan/me", "웹은 앱으로만이면 막힌 내 설정 대신 늘 열린 내 계정");
// 닫은 두 화면(/plan/my/character · /plan/my/app-prefs) — 화면 · 메뉴 · 안내 글 어디에도 그 주소로 가는 길이 없다(주소 표 lib/prefs/off-screens.ts 만 안다)
const sources = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? sources(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
const linked = ["app", "components", "lib"].flatMap(sources).filter((path) => path !== "lib/prefs/off-screens.ts" && /["'`]\/plan\/my\/(?:character|app-prefs)\b/.test(uncomment(read(path))));
assert.deepEqual(linked, [], "닫은 화면으로 가는 링크가 있다");
const me = read("app/plan/me/page.tsx");
for (const need of ['id="me-payments"', 'aria-label="환불 사유"', "<LogoutRow", "<DeleteAccountRow"]) assert.ok(me.includes(need), `내 계정에 ${need} 자리가 있다(환불 · 탈퇴 길)`);
for (const need of ['id: "payments"', 'id: "security"']) assert.ok(read("lib/prefs/settings-menu.ts").includes(need), `내 설정에 ${need} 줄이 있다(환불 · 탈퇴 길)`);
assert.match(read("app/plan/ProfileMenu.tsx"), /row\(anchor === "sheet" \? "\/plan\/settings" : "\/plan\/me#me-info", <Settings aria-hidden="true" \/>, anchor === "sheet" \? MY_LABEL : "계정 설정"/, "휴대폰 프로필 시트의 '내 설정' → 설정 첫 화면");
assert.match(read("app/plan/PlanShell.tsx"), /pathname\.startsWith\("\/plan\/settings"\)/, "계정 설정 화면이 예전 문서 셸(머리말)을 덧그리지 않는다");

// 5) 없는 설정을 만들지 않는다(주석은 빼고 화면 글자만 본다)
const shown = [read("app/plan/settings/preferences/Preferences.tsx"), read("app/plan/settings/security/Security.tsx"), read("app/account/support/SupportCenter.tsx"), read("app/plan/me/page.tsx"), read("app/plan/me/AccountActions.tsx")].map(uncomment).join("\n");
for (const fake of ["말투", "기본 지역", "카카오 알림", "대화 제안", "먼저 묻지 않고", "화면 캡처", "애플 연결", "로그인 수단"]) assert.ok(!shown.includes(fake), `지금 없는 설정 '${fake}' 이 화면에 있다`);
const prefs = uncomment(read("app/plan/settings/preferences/Preferences.tsx"));
assert.match(prefs, /SUPPORT_BADGE_KEY/, "상담 단추 숫자는 상담 창 설정과 같은 값");
assert.match(prefs, /`\$\{homepageHref\(plan\.id\)\}#hk-leads`/, "문의 알림 번호는 그 사업 홈페이지 화면의 알림 번호 칸으로");

// 6) 휴대폰 아래 막대 — 예전 틀은 옛 2칸 막대(MobileTabBar)를 그리지 않는다(지금 막대는 대화 틀의 5칸 TalkTabBar 하나)
assert.doesNotMatch(uncomment(chrome), /<MobileTabBar\b|TABBAR_PATHS/, "예전 설정 틀이 옛 2칸 아래 막대를 그린다");
// 6-1) 내 설정 › 문의 · 문제 신고 / 로그아웃 · 회원 탈퇴 — 다른 내 설정 하위 화면과 같은 틀(SubScreen: ← 원 + 가운데 제목 한 번, 떠 있는 옛 아래 단추 없음, 화면 전체 스크롤)
//   2026-12-07 손님 375px 누르기: 옛 틀(AppFrame)이라 떠 있는 아래 단추 둘 · 제목 두 번 · ‹ 단추였고, 탈퇴 칸의 [탈퇴하기]/[취소]가 아래 띠에 가려 스크롤되지 않았다
//   바탕: 문의 · 문제 신고는 2차 시안(사장님 2026-12-16)에서 흰 바탕 — 값은 lib/look/sub-v2-help.json support.tone(규칙 시험 scripts/rule-sub-v2-help.test.ts).
//   로그아웃 · 회원 탈퇴도 흰 바탕(사장님 2026-12-17 남은 화면 맞추기) — 값은 lib/look/frame-v2.json sub.tone(규칙 시험 scripts/rule-frame-v2.test.ts)
const supportTone: string = JSON.parse(read("lib/look/sub-v2-help.json")).support.tone;
const securityTone: string = JSON.parse(read("lib/look/frame-v2.json")).sub.tone;
for (const [path, file, tone] of [["/account/support", "app/account/support/SupportCenter.tsx", supportTone], ["/plan/settings/security", "app/plan/settings/security/Security.tsx", securityTone]] as const) {
  const screen = uncomment(read(file));
  assert.match(screen, new RegExp(`<SubScreen id="[a-z-]+" title=\\{[A-Z_]+\\} tone="${tone}">`), `${path}: 내 설정 하위 화면 틀(SubScreen)을 쓰지 않는다`);
  assert.doesNotMatch(screen, /AppFrame|SettingsHeader|BusinessAppChrome/, `${path}: 옛 틀 · 두 번째 제목이 남았다`);
}
assert.doesNotMatch(uncomment(read("app/plan/settings/security/page.tsx")), /AppFrame/, "보안 화면 page 가 옛 틀을 덧씌운다");
const menuRows = read("lib/prefs/settings-menu.ts");
assert.match(menuRows, /\{ id: "support", label: "문의 · 문제 신고", icon: "help", href: "\/account\/support" \}/);
assert.match(read("app/account/support/SupportCenter.tsx"), /export const SUPPORT_TITLE = "문의 · 문제 신고";/, "고객센터 제목 = 내 설정 줄 이름");
assert.match(menuRows, /\{ id: "security", label: "로그아웃 · 회원 탈퇴", icon: "lock", href: "\/plan\/settings\/security" \}/);
assert.match(read("app/plan/settings/security/Security.tsx"), /export const SECURITY_TITLE = "로그아웃 · 회원 탈퇴";/, "보안 화면 제목 = 내 설정 줄 이름");
// 자주 묻는 질문의 링크는 지금 있는 대화 화면으로 — 옛 주소(/plan/chat?new=1)로 보내지 않는다
const faqLinks = supportFaqCategories.flatMap(category => category.items).flatMap(item => item.link ? [item.link.href] : []);
assert.ok(faqLinks.length > 0, "자주 묻는 질문 링크를 읽지 못했다");
for (const href of faqLinks) assert.ok(!href.startsWith("/plan/chat"), `자주 묻는 질문 링크가 옛 대화 주소예요: ${href}`);

console.log("settings row: ok");
