import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";

/*
 * 남은 화면 맞추기(사장님 2026-12-17) — 옛 틀(BusinessAppChrome · AppFrame)을 쓰는 화면을 새 화면(내 설정 하위 화면 · 2차 시안)과 같은 모양으로.
 * 값은 우리가 정한 값(lib/look/frame-v2.json), 참고 앱 실측이 아니다. 머리줄 자리(위 12 · 좌우 16 · 원 44 · 제목 19 굵게)는 하위 화면 틀(my.module.css)에서 읽는다.
 *   색 · 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — F0 이 같은 값인지 본다.
 *   F1 틀 머리줄    흰 바탕 · 회색 띠 없음 · ← 원 단추(가는 테두리) + 가운데 굵은 제목 · 검은 글자 동그라미 대신 같은 모양의 사람 원 단추(프로필 메뉴는 그대로 연다)
 *   F2 단추 · 빈 상태  틀 안의 주 단추는 그림자 없는 납작한 검정 · 빈 상태 아이콘은 옅은 기운(공통 단추 · 공통 빈 화면 부품은 그대로 — 대화 화면 카드가 달라지지 않게)
 *   F3 실행판       줄 = 가는 테두리 · 둥근 16 · 64 이상, 묶음 이름 13 굵게, 분류 칩은 작은 모서리(고른 칩 = 옅은 기운)
 *   F4 연결 화면    앱 · 서비스 연결은 나 탭 화면 하나(세 칸 타일 · 연결 상세에서 연결 · 끊기). 실행판 줄은 그 화면으로 · 분류 · 금고 줄 · 돌아가기는 그대로(2026-12-18 두 화면 → 하나)
 *   F5 설정         화면 · 알림 설정 · 로그아웃 · 회원 탈퇴 · 약관은 흰 바탕, 회색 띠 대신 테두리 카드 + 묶음 이름
 *   F6 약관         문서 칩(고른 것 = 옅은 기운) · 테두리 카드 · 안내 띠는 옅은 기운
 *   F7 손님 문의    거름 칩은 작은 모서리(검정 채움 없음) · 흰 목록
 *   F8 결제         흰 바탕 · 테두리 카드(그림자 없음) · 아래 결제 줄 그림자 없음 — 결제 로직은 건드리지 않는다
 *   F9 색           고정 색(#hex · rgb) 없이 토큰만 · 강조색 글 = --ui-accent · 초점 테두리
 *   F10 그대로      대화 화면(app/plan/talk)은 이 틀 · 이 CSS 를 쓰지 않는다 · 공통 주 단추 값은 그대로
 * 실제 화면에서 재는 쪽은 scripts/ui-rules.d/screen-gaps.mjs(OLD — 옛 틀 머리줄 자리 · 제목).
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const MEDIA = /@media([^{]*)\{((?:[^{}]*\{[^}]*\})*)\s*\}/g;
function rules(css: string, selector: string): Record<string, string> | null {
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of css.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (!sel.split(",").map((item) => item.trim()).includes(selector)) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  return hit ? out : null;
}
/** @media 밖의 규칙 */
function decl(css: string, selector: string): Record<string, string> { const out = rules(bare(css).replace(MEDIA, ""), selector); if (!out) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`); return out; }
/** 머리에 needle 이 든 @media 안의 규칙 */
function mediaDecl(css: string, needle: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {}; let hit = false;
  for (const [, head, inner] of bare(css).matchAll(MEDIA)) { if (!head.includes(needle)) continue; const got = rules(inner, selector); if (got) { hit = true; Object.assign(out, got); } }
  if (!hit) throw new Error(`@media(${needle}) 안에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(read("lib/look/frame-v2.json"));
const E = JSON.parse(read("lib/look/editorial.json"));
const DARK = ':global(html[data-app-theme="dark"])';
const RAW_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\bwhite\b(?!-)/i;
/** 표시 주석 뒤부터 파일 끝까지(주석 뺌) */
function marked(css: string, path: string): string { const from = css.indexOf(L.mark); assert.ok(from >= 0, `${path}: '${L.mark}' 표시`); return bare(css.slice(css.indexOf("*/", from) + 2)); }
const FLAT = ":global([data-variant=primary][data-size])";
/** 휴대폰 폭 @media 머리 — 폭은 값 표 */
const PHONE = `max-width:${L.sub.phone}`;

rule("F0 값 표 — 우리가 정한 값이라고 적혀 있다", () => {
  assert.match(L._, /사장님 2026-12-17\(남은 화면 맞추기\)이 정한 우리 값이다\. 참고 앱을 잰 값이 아니다/);
  // 2026-12-25 새 모양과 같은 값 — 채움 · 채움 위 글 · 단추 모서리 · 칩 모서리 · 가는 선
  assert.equal(L.fillValue, E.button.fill); assert.equal(L.onFill, E.button.onFill); assert.equal(L.button.radius, E.button.radius); assert.equal(L.button.shadow, E.button.shadow); assert.equal(L.chip.radius, E.chip.radius); assert.equal(L.hair, E.row.line);
});

rule("F1 틀 머리줄 — 흰 바탕 · ← 원 단추 + 가운데 굵은 제목 · 사람 원 단추(프로필 메뉴는 그대로)", () => {
  const view = read("app/plan/BusinessAppChrome.tsx"), css = read("app/plan/AppChrome.module.css"), my = read("app/plan/my/my.module.css");
  // 새 모양은 보통 화면에만 — 첫 화면(home) · 작업실(topBar · hero · bare)은 그대로
  assert.match(view, /const framed = !home && !topBar && !hero && !bare;/);
  assert.match(view, new RegExp(`data-frame=\\{framed \\? "${L.frame}" : undefined\\}`));
  // 부제만 있는 화면(대신 준비해 드리는 일 · 소호오피스 찾기)도 가운데 제목 머리줄 — 단추 줄이 있는 화면만 예전 한 줄 머리
  assert.match(view, /const simpleNarrow = !actions;/);
  assert.match(view, /\{subtitle \? <div className=\{chrome\.headText\}>\{heading\}<span className=\{chrome\.headSub\}>\{subtitle\}<\/span><\/div> : heading\}/);
  // ← 는 하위 화면과 같은 화살표(크기는 값 표) · 꺾쇠 ‹ 는 남기지 않는다
  assert.ok(!/ChevronLeft/.test(view), "‹ 꺾쇠가 남았어요");
  assert.ok((view.match(new RegExp(`<ArrowLeft size=\\{${L.head.backIcon}\\} strokeWidth=\\{2\\} aria-hidden="true" />`, "g")) ?? []).length >= 4, "← 화살표(설정 · 가운데 머리 · 한 줄 머리)");
  // 검은 글자 동그라미 대신 사람 원 단추 — 누르면 여전히 프로필 메뉴(그 안에 '내 사업 메뉴')
  const profile = /const profileButton = (<button[\s\S]*?<\/button>);/.exec(view)?.[1] ?? "";
  assert.match(profile, /className=\{chrome\.headProfile\}/); assert.match(profile, /aria-haspopup="dialog" aria-expanded=\{profile\}/); assert.match(profile, /onClick=\{\(\) => setProfile\(true\)\}/);
  assert.match(profile, new RegExp(`<UserRound size=\\{${L.head.profileIcon}\\}`)); assert.ok(!/accountInitial/.test(profile), "머리줄에 이름 글자 동그라미를 그리지 않는다");
  assert.match(profile, /\{unanswered \? <em aria-hidden="true" \/> : null\}/, "답할 문의 빨간 점");
  assert.equal(view.match(/\{profileButton\}/g)?.length, 2, "가운데 머리 · 한 줄 머리 두 곳");
  assert.match(view, /<ProfileMenu open=\{profile\} onClose=\{\(\) => setProfile\(false\)\}[^>]*anchor="sheet" onOpenMenu=\{\(\) => setOpen\(true\)\} \/>/);
  assert.match(view, /\{home && <header className=\{chrome\.homeBar\}>[\s\S]*?\{avatarButton\}/, "첫 화면 머리는 그대로");

  // 원 단추 = 하위 화면 ← 단추와 같은 크기 · 같은 테두리
  const subBack = decl(my, ".subBack");
  for (const selector of [".circle", ".headProfile"]) {
    const box = decl(css, selector);
    assert.equal(box.width, subBack.width, selector); assert.equal(box.height, subBack.height, selector); assert.equal(box["border-radius"], "50%");
    assert.equal(box.border, L.head.ring, selector); assert.equal(box.background, L.page, selector); assert.equal(box["box-shadow"], L.head.lift, selector); assert.equal(box.color, L.head.icon, selector);
    assert.ok(parseFloat(box.width) >= L.tap, "누르는 자리");
    assert.equal(box.border, subBack.border); assert.equal(box.color, subBack.color);
  }
  assert.equal(mediaDecl(css, PHONE, ".settingsBar").background, L.page, "머리줄 회색 띠 없음");
  assert.equal(mediaDecl(css, PHONE, ".surface[data-settings]").background, L.page);
  assert.equal(decl(css, ".settingsTitle").color, L.ink);
  assert.equal(decl(css, ".headSub")["font-size"], L.head.subtitle);
  // 판 바탕 — 흰색(휴대폰의 회색 바탕 규칙보다 앞선다)
  assert.equal(decl(css, ".surface.surface[data-frame]")["background-color"], L.page);
  const vars = decl(css, ".surface[data-frame]");
  assert.equal(vars["--frame-accent"], L.accentValue); assert.equal(vars["--frame-fill"], L.fillValue); assert.equal(vars["--frame-fill-hover"], L.fillHover); assert.equal(vars["--frame-tint"], L.tint);
  assert.equal(decl(css, `${DARK} .surface[data-frame]`)["--frame-accent"], L.accentDark);

  // 한 줄 머리(넓은 화면 · 단추 줄이 있는 화면) — 같은 흰 바탕 · 같은 제목 · 같은 원 단추
  const chat = read("app/plan/chat/page.module.css"), sub = decl(my, ".sub"), subTitle = decl(my, ".subTitle");
  const head = decl(chat, ".header.header");
  assert.equal(head.background, L.page); assert.equal(head["border-bottom"], L.hair);
  const title = decl(chat, ".header .headerTitle strong");
  assert.equal(title["font-size"], L.head.title); assert.equal(title["font-weight"], L.head.titleWeight); assert.equal(title.color, L.ink);
  assert.equal(parseFloat(L.head.title) * 16, parseFloat(subTitle["font-size"]), "한 줄 머리 제목 = 하위 화면 제목 크기"); assert.equal(L.head.titleWeight, subTitle["font-weight"]);
  const back = decl(chat, ".header .back");
  assert.equal(back.border, L.head.ring); assert.equal(back.background, L.page); assert.equal(back.color, L.head.icon); assert.equal(back["box-shadow"], L.head.lift);
  const phone = mediaDecl(chat, PHONE, ".header.header"), [top, side] = sub.padding.split(" ");
  assert.equal(phone["border-bottom"], "0", "휴대폰은 머리줄 아래 선 없음"); assert.ok(phone.padding.startsWith(`calc(${top} + env(safe-area-inset-top)) ${side} `), `휴대폰 한 줄 머리 위 · 좌우 = 하위 화면(${top} · ${side})`);

  // 안쪽 스크롤 판(결제 · 계정 설정)도 흰 바탕
  const frame = read("app/plan/AppFrame.module.css");
  assert.equal(decl(frame, ".scroll").background, L.page); assert.equal(decl(frame, ".scroll[data-settings]").background, L.page);
});

rule("F2 단추 · 빈 상태 — 틀 안 주 단추는 납작한 검정 · 빈 상태 아이콘은 옅은 기운", () => {
  const css = read("app/plan/AppChrome.module.css");
  for (const [path, root] of [["app/plan/AppChrome.module.css", ".surface[data-frame]"], ["app/plan/settings/settings.module.css", ".page"], ["app/plan/info/PlanInfo.module.css", ".page"]] as const) {
    const sheet = read(path), flat = decl(sheet, `${root} ${FLAT}`);
    assert.equal(flat.background, L.fill, path); assert.equal(flat["box-shadow"], L.button.shadow, path); assert.equal(flat["border-radius"], L.button.radius, path);
    assert.equal(flat["font-weight"], L.button.weight, path); assert.equal(flat.color, L.onFill, path); assert.equal(flat["border-color"], "transparent", path);
    assert.equal(decl(sheet, `${root} ${FLAT}:hover:not(:disabled)`).background, "var(--frame-fill-hover)", path);
    const vars = decl(sheet, root);
    assert.equal(vars["--frame-fill"], L.fillValue, path); assert.equal(vars["--frame-accent"], L.accentValue, path); assert.equal(vars["--frame-tint"], L.tint, path);
    assert.equal(decl(sheet, `${DARK} ${root}`)["--frame-accent"], L.accentDark, path);
  }
  const icon = decl(css, ".surface[data-frame] :global([data-empty-part=icon][data-empty-part])");
  assert.equal(icon.background, "var(--frame-tint)"); assert.equal(icon.color, L.accent);
  assert.equal(decl(css, ".surface[data-frame] :global([data-empty-part=icon][data-empty-part])::after")["border-color"], L.accent);
  // 빈 상태 · 사업 없음은 여전히 공통 부품(문구 · 가는 곳 그대로)
  const empty = read("app/plan/BusinessEmptyState.tsx");
  assert.match(empty, /<AppButton variant="primary" href="\/plan\/chat\?new=1">시작하기<ChevronRight size=\{18\} aria-hidden="true" \/><\/AppButton>/);
  assert.match(read("app/plan/MissingBusiness.tsx"), /<AppButton variant="primary" className=\{styles\.primary\} href="\/plan\?view=all">내 사업으로</);
});

rule("F3 실행판 — 테두리 줄(둥근 16 · 64 이상) · 되는 일만 · 작은 모서리 칩", () => {
  const css = read("app/plan/agent/agent.module.css"), offices = read("app/plan/agent/offices/offices.module.css");
  const row = decl(css, ".row");
  assert.equal(row["min-height"], L.row.minHeight); assert.equal(row["border-radius"], L.row.radius); assert.equal(row.border, L.hair); assert.equal(row.background, L.page);
  assert.ok(parseFloat(row["min-height"]) >= L.tap);
  assert.ok(!/\.(?:stage|soon)\b/.test(css), "단계 묶음 · 준비 중 줄 모양이 남았다 — 되는 일 줄만(2026-12-29)");
  const outline = decl(css, ".outline");
  assert.equal(outline.border, L.hair); assert.equal(outline["border-radius"], L.card.radius);
  assert.equal(decl(css, ".entry").background, "var(--frame-tint)", "앱 · 서비스 연결로 가는 줄 = 옅은 기운");
  const bar = decl(css, ".bar");
  assert.equal(bar["border-top"], L.hair); assert.equal(bar.background, L.page);
  for (const [name, sheet] of [["agent", css], ["offices", offices]] as const) {
    const chip = decl(sheet, `.chips.chips > :global([data-variant][data-size])`);
    assert.equal(chip["border-radius"], L.chip.radius, name); assert.equal(chip["box-shadow"], "none", name); assert.equal(chip["border-color"], "var(--ui-hair)", name);
    for (const selector of [`.chips.chips > :global([data-variant][data-size][aria-pressed=true])`, `.chips.chips > :global([data-variant][data-size][aria-pressed=true]):hover:not(:disabled)`]) {
      const on = decl(sheet, selector);
      assert.equal(on.background, "var(--frame-tint)", name); assert.equal(on.color, L.accent, name);
    }
  }
  const card = decl(offices, ".card");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.card.radius);
  assert.equal(decl(offices, ".head")["min-height"], L.row.minHeight);
  // 기능은 그대로 — 실행판 줄 · 준비 화면 단추 · 소호오피스 단추
  const board = read("app/plan/agent/AgentBoard.tsx");
  assert.match(board, /<Link className=\{`\$\{styles\.row\} \$\{styles\.entry\}`\} href=\{agentConnectionsHref\(plan\.id\)\} data-agent-connections-entry>/);
  assert.match(board, /<Link className=\{styles\.row\} href=\{agentTaskHref\(recipe\.id, plan\.id\)\} data-agent-task=\{recipe\.id\}>/);
  assert.match(read("app/plan/agent/offices/AgentOffices.tsx"), /data-office-open=\{action\.kind\}/);
  assert.match(read("app/plan/agent/AgentTask.tsx"), /href=\{recipe\.site\.url\} target="_blank" rel="noopener noreferrer" data-agent-open=""/);
});

rule("F4 연결 화면은 하나 — 실행판 줄은 나 탭 › 앱 · 서비스 연결로, 그 화면이 세 칸 타일 · 연결 · 끊기 · 분류 · 금고 줄 · 돌아가기를 가진다", () => {
  // 옛 실행판 목록(app/plan/agent/AgentConnections.tsx)과 그 칸 CSS 는 없다 — 같은 일을 두 화면이 따로 그리지 않는다(scripts/rule-apps-one-screen.test.ts)
  assert.ok(!existsSync(new URL("../app/plan/agent/AgentConnections.tsx", import.meta.url)), "옛 연결 목록 부품이 없다");
  const css = bare(read("app/plan/agent/agent.module.css"));
  for (const gone of [".grid", ".cellBox", ".cellName", ".cellBody", ".rowCard", ".connectedLine"]) assert.ok(!css.includes(`${gone} `) && !css.includes(`${gone}{`), `실행판 CSS 에 옛 연결 칸 ${gone} 가 남았다`);
  // 실행판 줄 → 새 화면 + 사업 번호(← 가 그 사업의 실행판)
  assert.match(read("lib/agent/links.ts"), /agentConnectionsHref\(planId\?: string \| null\) \{ return planId \? `\$\{APPS_HREF\}\?planId=\$\{encodeURIComponent\(planId\)\}` : APPS_HREF; \}/);
  const screen = read("app/plan/my/apps/AppsScreen.tsx"), detail = read("app/plan/my/apps/[id]/AppDetail.tsx"), apps = JSON.parse(read("lib/look/sub-v2-apps.json"));
  // 세 칸 타일(앱 칸 + 이름) — 값은 새 화면 값 파일 한 곳(lib/look/sub-v2-apps.json · scripts/rule-sub-v2-apps.test.ts A4)
  assert.equal(decl(read("app/plan/my/apps/apps.module.css"), ".grid")["grid-template-columns"], apps.columns);
  assert.match(screen, /<div className=\{styles\.grid\} data-apps-grid="">\{group\.rows\.map\(\(item\) => <AppCell key=\{item\.key\} item=\{item\} \/>\)\}<\/div>/);
  // 상태 다섯(연결됨 · 연결 가능 · 쓸 때마다 인증 · 연결 불가 · 준비 중)은 서비스 표에서
  const states = read("lib/connect/apps.ts");
  for (const state of ['"connected"', '"blocked"', '"ready"', '"each-time"', '"soon"']) assert.ok(states.includes(state), `상태 ${state}`);
  // 설명 · 까닭 · 연결한 날 · 마지막으로 쓴 날 — 연결 상세에
  assert.match(detail, /<dd data-apps-detail-do="">\{appLine\(item, back\?\.asked\)\}<\/dd>/); assert.match(detail, /item\.reason \? <div><dt>\{STATE_LINE\[item\.state\]\}<\/dt><dd>\{item\.reason\}<\/dd><\/div>/);
  assert.match(detail, /\{CONNECTION_KEEP_DAYS\}일 동안 쓰지 않으면 자동으로 해제돼요/);
  // 연결 · 끊기(확인 창) · 분류 · 금고 줄 · 대화로 돌아가기
  assert.match(detail, /onClick=\{\(\) => void run\.start\(\{ connectionId: item\.key, name: item\.name \}\)\}[^>]*data-apps-connect="">/);
  assert.match(detail, /onClick=\{\(\) => setAsking\(true\)\} data-apps-cut=""/); assert.match(detail, /onClick=\{\(\) => void cut\(\)\}[^>]*data-apps-cut-yes="">/);
  assert.match(screen, /onClick=\{\(\) => \{ setQuery\(""\); setView\(pill\.id\); \}\} data-apps-pill=\{pill\.id\}/);
  assert.match(screen, /<PhoneVaultLine transferId=\{transferId\} \/>\s*<VaultAccessLine \/>/);
  assert.match(screen, /<Link href=\{back\.href\}[^>]*data-apps-back=""/); assert.match(detail, /useTalkReturn\(back\)/);
});

rule("F5 설정 — 흰 바탕 · 회색 띠 대신 테두리 카드 + 묶음 이름 · 로그아웃 · 탈퇴는 테두리 목록", () => {
  const tone = `tone="${L.sub.tone}"`;
  assert.match(read("app/plan/settings/preferences/page.tsx"), new RegExp(`<SubScreen id="preferences" title=\\{PREFERENCES_SCREEN_TITLE\\} ${tone}><Preferences /></SubScreen>`));
  const security = read("app/plan/settings/security/Security.tsx");
  assert.match(security, new RegExp(`<SubScreen id="security" title=\\{SECURITY_TITLE\\} ${tone}>`));
  assert.match(read("app/plan/settings/security/loading.tsx"), new RegExp(`<SubScreen id="security" title=\\{SECURITY_TITLE\\} ${tone} />`));
  assert.match(security, /<section className=\{`\$\{meStyles\.plainGroup\} \$\{styles\.secList\}`\} aria-label="계정 정리" data-security-rows="">\s*<LogoutRow look="plain" \/>\s*<DeleteAccountRow email=\{account\.email\} look="plain" \/>/);
  const css = read("app/plan/settings/settings.module.css"), phone = PHONE;
  const band = mediaDecl(css, phone, ".page :global([data-settings-card][data-mobile=band])");
  assert.equal(band.border, L.hair); assert.equal(band["border-radius"], L.card.radius); assert.equal(band["box-shadow"], "none"); assert.equal(band.margin, "0"); assert.equal(band.background, L.page);
  const label = mediaDecl(css, phone, ".page.page section h2");
  assert.equal(label["font-size"], L.group.label); assert.equal(label["font-weight"], L.group.labelWeight); assert.equal(label.color, L.ink);
  const row = mediaDecl(css, phone, ".page.page.page :global([data-settings-card][data-mobile=band]) > *");
  assert.equal(row["min-height"], L.row.minHeight); assert.ok(parseFloat(row["min-height"]) >= L.tap);
  assert.equal(mediaDecl(css, phone, ".page.page.page :global([data-settings-card][data-mobile=band]) > * + *")["border-top"], L.hair);
  assert.equal(decl(css, ".page :global(input[role=switch]):checked").background, L.switchOn, "스위치 켜짐 = 강조색(검정 아님)");
  const on = decl(css, ".page :global([role=group]) > button[aria-pressed=true]");
  assert.equal(on.background, "var(--frame-tint)"); assert.equal(on.color, L.accent);
  const list = decl(css, ".secList.secList");
  assert.equal(list.border, L.hair); assert.equal(list["border-radius"], L.card.radius);
  assert.equal(decl(css, ".secList.secList > :global([data-me-plain]) > button")["min-height"], L.row.minHeight);
  assert.equal(decl(css, ".secList.secList > * + *")["border-top"], L.hair);
  // 진행 단계 안내 — 카드 안에 또 상자(옅은 바탕 · 테두리)를 그리지 않는다. 동의는 공용 목록 한 줄, 보내는 때는 누를 수 있어 보이는 알약 대신 한 줄 글(2026-12-29 화면 점검)
  const stage = read("app/plan/settings/preferences/StageAlerts.module.css").replace(/\/\*[\s\S]*?\*\//g, ""), stageView = read("app/plan/settings/preferences/StageAlerts.tsx");
  assert.doesNotMatch(stage, /background|border|box-shadow/, "카드 안에 상자가 또 있다");
  assert.match(stageView, /<ConsentList items=\{\[STAGE_ALERT_CONSENT_ITEM\]\}/); assert.match(stageView, /title="알림 종류" description=\{STAGE_ALERT_MOMENTS\.join\(" · "\)\}/);
  // 구역 설명 · 이름을 되풀이하는 줄 설명이 없다
  for (const path of ["app/plan/settings/preferences/Preferences.tsx", "app/plan/settings/preferences/StageAlerts.tsx"]) assert.doesNotMatch(read(path), /<SettingsSection [^>]*description=/, `${path}: 구역 설명`);
  // 설정은 그대로(공용 줄 부품 · 같은 값)
  const prefs = read("app/plan/settings/preferences/Preferences.tsx");
  for (const keep of [/<SettingsSegment label="화면 테마"/, /<SettingsToggle checked=\{badge\} onChange=\{changeBadge\}/, /`\$\{homepageHref\(plan\.id\)\}#hk-leads`/, /<StageAlerts \/>/]) assert.match(prefs, keep);
});

rule("F6 약관 — 글자 탭 한 줄(고른 것 = 밑줄) · 테두리 카드 · 준비 상태를 손님에게 보이지 않는다", () => {
  const css = read("app/plan/info/PlanInfo.module.css"), page = read("app/plan/info/page.tsx");
  assert.match(page, new RegExp(`<SubScreen id="policy" title=\\{POLICY_SCREEN_TITLE\\} tone="${L.sub.tone}"><div className=\\{styles\\.page\\}>`));
  const tab = decl(css, ".tab");
  assert.ok(!("border" in tab) && !("background" in tab) && !("box-shadow" in tab), "상자 없는 글자 탭"); assert.ok(parseFloat(tab["min-height"]) >= L.tap);
  const on = decl(css, ".tabOn");
  assert.equal(on["box-shadow"], "inset 0 -2px 0 var(--ui-accent)"); assert.equal(on.color, L.ink); assert.equal(on["font-weight"], "700");
  const card = decl(css, ".page :global([data-settings-card])");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.card.radius); assert.equal(card["box-shadow"], "none"); assert.equal(card.background, L.page);
  const label = decl(css, ".page.page section h2");
  assert.equal(label["font-size"], L.group.label); assert.equal(label["font-weight"], L.group.labelWeight);
  assert.doesNotMatch(page, /readiness|정상 공개 중/, "준비 상태는 운영자 화면(/admin/legal)에만");
  assert.equal(decl(css, ".sourceList a").border, L.hair);
  // 문서 · 탭 · 글은 그대로
  assert.match(page, /LEGAL_TABS\.map\(/); assert.match(read("components/platform-legal-page.tsx"), /LEGAL_TABS\.map\(/, "안팎이 같은 탭 표");
  assert.deepEqual([...read("lib/platform-legal/tabs.ts").matchAll(/\{ id: "([a-z]+)", label: "/g)].map((hit) => hit[1]), ["business", "terms", "privacy", "ai", "refund"]);
  assert.match(page, /href=\{`\/plan\/info\?doc=\$\{doc\.id\}`\}/); assert.match(page, /<LegalText text=\{paragraph\} \/>/);
});

rule("F7 손님 문의 — 거름 칩은 작은 모서리(검정 채움 없음) · 흰 목록", () => {
  const css = read("app/plan/inquiries/page.module.css");
  const chip = decl(css, ".filters button");
  assert.equal(chip["border-radius"], L.chip.radius); assert.equal(chip.border, L.hair);
  const on = decl(css, '.filters button[aria-selected="true"]');
  assert.equal(on.background, "var(--frame-tint)"); assert.equal(on.color, L.accent); assert.equal(on["border-color"], "transparent");
  assert.ok(!/--app-inverse/.test(bare(css)), "검정 칩이 남았어요");
  assert.equal(decl(css, ".list").background, L.page); assert.equal(decl(css, ".listHead").background, L.page);
  assert.equal(decl(css, ".info").border, L.hair); assert.equal(decl(css, ".info")["border-radius"], L.card.radius);
  assert.match(read("app/plan/inquiries/page.tsx"), /<BusinessAppChrome title="손님 문의" active="inquiries" onBack=\{selected && phone \? \(\) => setSelectedId\(null\) : undefined\}>/);
});

rule("F8 결제 — 흰 바탕 · 테두리 카드(그림자 없음) · 아래 결제 줄 그림자 없음", () => {
  const css = read("app/plan/pay/PlanCheckout.module.css");
  assert.equal(decl(css, ".page").background, L.page);
  const card = decl(css, ".card");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.card.big); assert.equal(card["box-shadow"], "none"); assert.equal(card.background, L.page);
  const icon = decl(css, ".icon");
  assert.equal(icon.background, "var(--frame-tint)"); assert.equal(icon.color, L.accent);
  const bar = decl(css, ".payBar");
  assert.equal(bar["border-top"], L.hair); assert.equal(bar["box-shadow"], "none"); assert.equal(bar.background, L.page);
  // 틀 · 단추는 그대로 — 결제 단추는 공통 주 단추(틀 안에서 납작한 검정), 주소 · 흐름은 건드리지 않는다
  assert.match(read("app/plan/pay/page.tsx"), /<AppFrame title="결제" backHref=\{payBackHref\(one\(query\.product\), one\(query\.planId\)\)\}>/);
  assert.match(read("app/plan/pay/result/page.tsx"), /<AppFrame title="결제 결과" backHref=\{payResultBackHref\(one\(query\.product\), one\(query\.planId\)\)\}>/);
  const view = read("app/plan/pay/PlanCheckout.tsx");
  assert.match(view, /<div className=\{styles\.payBar\} data-pay-bar>/); assert.match(view, /className=\{styles\.payBarButton\}/);
});

rule("F9 색 — 토큰만 · 초점 테두리", () => {
  for (const path of ["app/plan/AppFrame.module.css", "app/plan/agent/agent.module.css", "app/plan/agent/offices/offices.module.css", "app/plan/settings/settings.module.css", "app/plan/settings/preferences/StageAlerts.module.css",
    "app/plan/info/PlanInfo.module.css", "app/plan/inquiries/page.module.css", "app/plan/pay/PlanCheckout.module.css"]) assert.ok(!RAW_COLOR.test(bare(read(path))), `${path}: 고정 색이 있어요`);
  for (const path of ["app/plan/AppChrome.module.css", "app/plan/chat/page.module.css"]) assert.ok(!RAW_COLOR.test(marked(read(path), path)), `${path}: 새 모양 덩어리에 고정 색이 있어요`);
  const chrome = bare(read("app/plan/AppChrome.module.css"));
  for (const selector of [".circle", ".headProfile", ".settingsBar"]) assert.ok(!RAW_COLOR.test(JSON.stringify(rules(chrome, selector))), `${selector}: 고정 색`);
  assert.match(decl(read("app/plan/AppChrome.module.css"), ".headProfile:focus-visible").outline, /var\(--app-focus-ring\)/);
  assert.match(decl(read("app/plan/AppChrome.module.css"), ".circle:focus-visible").outline, /var\(--app-focus-ring\)/);
  assert.match(decl(read("app/plan/agent/agent.module.css"), ".row:focus-visible").outline, /var\(--app-focus-ring\)/);
  assert.match(decl(read("app/plan/info/PlanInfo.module.css"), ".tab:focus-visible").outline, /var\(--app-focus-ring\)/);
});

rule("F10 그대로 — 대화 화면은 이 틀 · 이 CSS 를 쓰지 않는다 · 공통 주 단추 값은 그대로", () => {
  const files: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) { const path = `${dir}/${name}`; if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path); else if (/\.(tsx?|css)$/.test(name)) files.push(path); } };
  walk("app/plan/talk");
  assert.ok(files.length > 20, "대화 화면 파일을 못 찾았어요");
  for (const path of files) assert.ok(!/from "[./]+\/(?:BusinessAppChrome|AppFrame|AppChrome\.module\.css|AppFrame\.module\.css|BusinessEmptyState|MissingBusiness|chat\/page\.module\.css|agent\/agent\.module\.css)"|data-frame/.test(read(path)), `${path}: 옛 틀을 가져다 쓴다`);
  // 틀 밖(대화 카드 · 확인 창)의 주 단추는 공통 값 그대로 — 납작한 검정은 틀 안에서만 덮는다
  assert.match(bare(read("components/app-button.module.css")), /\.button\[data-variant=primary\] \{ background:var\(--app-cta\); background-origin:border-box; border-color:transparent; color:var\(--app-on-cta\); box-shadow:var\(--app-cta-shadow\); \}/);
  const empty = bare(read("app/plan/BusinessEmptyState.module.css"));
  assert.match(empty, /\.icon\[data-empty-part\]\[data-empty-part\] \{[^}]*background:var\(--app-soft\); color:var\(--app-primary\); \}/, "공통 빈 화면 부품 값은 그대로(작업실 칸 · 고객센터가 같이 쓴다)");
  // 화면 검사(옛 틀 머리줄 자리 · 제목)가 읽는 이름은 그대로
  const view = read("app/plan/BusinessAppChrome.tsx");
  assert.match(view, /\{simpleNarrow && <header className=\{`\$\{chrome\.settingsBar\} \$\{drawer\.narrowOnly\}`\}>/);
  assert.match(read("scripts/ui-rules.d/screen-gaps.mjs"), /header\[class\*="settingsBar"\]/);
});

if (failed) { console.log(`\nrule-frame-v2: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-frame-v2: ok");
