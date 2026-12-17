import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

/*
 * 남은 화면 맞추기(사장님 2026-12-17) — 옛 틀(BusinessAppChrome · AppFrame)을 쓰는 화면을 새 화면(내 설정 하위 화면 · 2차 시안)과 같은 모양으로.
 * 값은 우리가 정한 값(lib/look/frame-v2.json), 참고 앱 실측이 아니다. 머리줄 자리(위 12 · 좌우 16 · 원 44 · 제목 19 굵게)는 하위 화면 틀(my.module.css)에서 읽는다.
 *   F1 틀 머리줄    흰 바탕 · 회색 띠 없음 · ← 원 단추(가는 테두리) + 가운데 굵은 제목 · 검은 글자 동그라미 대신 같은 모양의 사람 원 단추(프로필 메뉴는 그대로 연다)
 *   F2 단추 · 빈 상태  틀 안의 주 단추는 그림자 없는 납작한 파랑 · 빈 상태 아이콘은 파란 기운(공통 단추 · 공통 빈 화면 부품은 그대로 — 대화 화면 카드가 달라지지 않게)
 *   F3 실행판       줄 = 가는 테두리 · 둥근 16 · 64 이상, 묶음 이름 13 굵게, 분류 칩은 알약(고른 칩 = 파란 기운)
 *   F4 연결 타일    앱 · 서비스 연결(실행판)은 세 칸 타일(앱 칸 + 이름 + 상태) — 누르면 그 칸이 한 줄로 펴져 설명 · 연결 끊기. 연결 · 끊기 · 분류 · 금고 줄은 그대로
 *   F5 설정         화면 · 알림 설정 · 로그아웃 · 회원 탈퇴 · 약관은 흰 바탕, 회색 띠 대신 테두리 카드 + 묶음 이름
 *   F6 약관         문서 알약(고른 것 = 파란 기운) · 테두리 카드 · 안내 띠는 파란 기운
 *   F7 손님 문의    거름 칩은 알약(검정 채움 없음) · 흰 목록
 *   F8 결제         흰 바탕 · 테두리 카드(그림자 없음) · 아래 결제 줄 그림자 없음 — 결제 로직은 건드리지 않는다
 *   F9 색           고정 색(#hex · rgb) 없이 토큰만 · 어두운 화면의 파란 글 = --ui-blue · 초점 테두리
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
const DARK = ':global(html[data-app-theme="dark"])';
const RAW_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\bwhite\b(?!-)/i;
/** 표시 주석 뒤부터 파일 끝까지(주석 뺌) */
function marked(css: string, path: string): string { const from = css.indexOf(L.mark); assert.ok(from >= 0, `${path}: '${L.mark}' 표시`); return bare(css.slice(css.indexOf("*/", from) + 2)); }
const FLAT = ":global([data-variant=primary][data-size])";
/** 휴대폰 폭 @media 머리 — 폭은 값 표 */
const PHONE = `max-width:${L.sub.phone}`;

rule("F0 값 표 — 우리가 정한 값이라고 적혀 있다", () => {
  assert.match(L._, /사장님 2026-12-17\(남은 화면 맞추기\)이 정한 우리 값이다\. 참고 앱을 잰 값이 아니다/);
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

rule("F2 단추 · 빈 상태 — 틀 안 주 단추는 납작한 파랑 · 빈 상태 아이콘은 파란 기운", () => {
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

rule("F3 실행판 — 테두리 줄(둥근 16 · 64 이상) · 묶음 이름 13 굵게 · 알약 칩", () => {
  const css = read("app/plan/agent/agent.module.css"), offices = read("app/plan/agent/offices/offices.module.css");
  const row = decl(css, ".row");
  assert.equal(row["min-height"], L.row.minHeight); assert.equal(row["border-radius"], L.row.radius); assert.equal(row.border, L.hair); assert.equal(row.background, L.page);
  assert.ok(parseFloat(row["min-height"]) >= L.tap);
  const label = decl(css, ".stage h2");
  assert.equal(label["font-size"], L.group.label); assert.equal(label["font-weight"], L.group.labelWeight); assert.equal(label.color, L.ink);
  const outline = decl(css, ".outline");
  assert.equal(outline.border, L.hair); assert.equal(outline["border-radius"], L.card.radius);
  assert.equal(decl(css, ".entry").background, "var(--frame-tint)", "앱 · 서비스 연결로 가는 줄 = 파란 기운");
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

rule("F4 연결 타일 — 세 칸 타일(앱 칸 + 이름 + 상태), 누르면 한 줄로 펴진다 · 연결 · 끊기 · 분류는 그대로", () => {
  const css = read("app/plan/agent/agent.module.css"), view = read("app/plan/agent/AgentConnections.tsx"), T = L.tiles;
  const apps = JSON.parse(read("lib/look/sub-v2-apps.json"));
  // 새 앱 연결 화면(/plan/my/apps)의 타일 값과 같다
  assert.equal(T.columns, apps.columns); assert.equal(T.gap, apps.vars["--v2-grid-gap"]); assert.equal(T.cellRadius, apps.vars["--v2-cell-radius"]); assert.equal(T.cellMin, apps.vars["--v2-cell-min"]); assert.equal(T.cellPad, apps.vars["--v2-cell-pad"]);
  const grid = decl(css, ".grid");
  assert.equal(grid["grid-template-columns"], T.columns); assert.equal(grid.gap, T.gap);
  const box = decl(css, ".cellBox");
  assert.equal(box.border, L.hair); assert.equal(box["border-radius"], T.cellRadius);
  const cell = decl(css, ".cell");
  assert.equal(cell["min-height"], T.cellMin); assert.equal(cell.padding, T.cellPad); assert.ok(parseFloat(cell["min-height"]) >= L.tap);
  assert.match(decl(css, ".cell:focus-visible").outline, /var\(--app-focus-ring\)/);
  const tile = decl(css, ".tile");
  assert.equal(tile.width, T.tile); assert.equal(tile.height, T.tile); assert.equal(tile["border-radius"], T.tileRadius); assert.equal(tile.background, "var(--frame-tint)"); assert.equal(tile.color, L.accent);
  assert.equal(decl(css, ".cellName")["font-size"], T.name);
  for (const selector of [".grid > li:has(> details[open])", ".grid > li:has(> .rowCard)", ".grid > li:has(> .note)"]) assert.equal(decl(css, selector)["grid-column"], T.open, `${selector}: 펼친 칸 · 진행 카드 · 오류는 한 줄 전체`);
  assert.equal(decl(css, ".cellBox[open] > .cell")["flex-direction"], "row", "펼치면 줄 모양");

  assert.match(view, /<ul className=\{styles\.grid\} data-agent-connections>/);
  assert.match(view, /<span className=\{styles\.tile\} aria-hidden="true">\{appInitial\(row\.name\)\}<\/span><b className=\{styles\.cellName\}>\{row\.name\}<\/b>/);
  assert.match(view, /<details className=\{styles\.cellBox\}>/); assert.match(view, /<summary className=\{styles\.cell\}>/);
  // 설명 · 까닭 · 연결한 날 — 펼친 칸 안에 그대로
  assert.match(view, /<p className=\{styles\.connectedLine\}>\{row\.summary\}<\/p>/); assert.match(view, /row\.status !== "soon" && row\.reason && <p className=\{styles\.note\}>\{row\.reason\}<\/p>/);
  assert.match(view, /\{connectedLine\(row\)\}\. \{CONNECTION_KEEP_DAYS\}일 동안 쓰지 않으면 저절로 끊겨요\./);
  // 연결 · 끊기 · 분류 · 금고 줄 · 대화로 돌아가기
  assert.match(view, /onClick=\{\(\) => void run\.start\(\{ connectionId: row\.id, name: row\.name \}\)\} data-connection-start="">연결<\/AppButton>/);
  assert.match(view, /loading=\{cutting === row\.id\} onClick=\{\(\) => void disconnect\(row\)\} data-connection-cut="">연결 끊기<\/AppButton>/);
  assert.match(view, /aria-pressed=\{category === chip\.id\} onClick=\{\(\) => setCategory\(chip\.id\)\} data-connection-chip=\{chip\.id\}/);
  assert.match(view, /<li key=\{row\.id\} data-connection=\{row\.id\} data-state=\{state\}>/);
  for (const state of ['"connected"', '"blocked"', '"ready"', '"each-time"', '"soon"']) assert.ok(view.includes(state), `상태 ${state}`);
  for (const word of [">연결됨<", ">연결 불가<", ">쓸 때마다 인증<", ">준비 중<"]) assert.ok(view.includes(word), word);
  assert.match(view, /\{active && <div className=\{styles\.rowCard\}>\{run\.card\}<\/div>\}/); assert.match(view, /<PhoneVaultLine transferId=\{transferId\} \/>\s*<VaultAccessLine \/>/);
  assert.match(view, /talkReturnOf\(params\)/); assert.ok(!/redirect\(/.test(view), "화면을 없애거나 다른 곳으로 보내지 않는다");
  assert.ok(!/styles\.rowStatic|styles\.rows\b/.test(view), "옛 카드 줄을 쓰지 않는다");
  assert.ok(!/<(?:button|input)\b/.test(view), "맨 버튼 없이 공통 단추");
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
  assert.equal(decl(css, ".page :global(input[role=switch]):checked").background, L.switchOn, "스위치 켜짐 = 파랑(검정 아님)");
  const on = decl(css, ".page :global([role=group]) > button[aria-pressed=true]");
  assert.equal(on.background, "var(--frame-tint)"); assert.equal(on.color, L.accent);
  const list = decl(css, ".secList.secList");
  assert.equal(list.border, L.hair); assert.equal(list["border-radius"], L.card.radius);
  assert.equal(decl(css, ".secList.secList > :global([data-me-plain]) > button")["min-height"], L.row.minHeight);
  assert.equal(decl(css, ".secList.secList > * + *")["border-top"], L.hair);
  // 진행 단계 안내 — 동의 칸 · 보내는 때 알약도 파란 기운
  const stage = read("app/plan/settings/preferences/StageAlerts.module.css");
  assert.equal(decl(stage, ".agree").background, "var(--frame-tint)"); assert.equal(decl(stage, ".moments li").background, "var(--frame-tint)");
  // 설정은 그대로(공용 줄 부품 · 같은 값)
  const prefs = read("app/plan/settings/preferences/Preferences.tsx");
  for (const keep of [/<SettingsSegment label="화면 테마"/, /<SettingsToggle checked=\{badge\} onChange=\{changeBadge\}/, /`\$\{homepageHref\(plan\.id\)\}#hk-leads`/, /<StageAlerts \/>/]) assert.match(prefs, keep);
});

rule("F6 약관 — 문서 알약(고른 것 = 파란 기운) · 테두리 카드 · 파란 기운 안내 띠", () => {
  const css = read("app/plan/info/PlanInfo.module.css"), page = read("app/plan/info/page.tsx");
  assert.match(page, new RegExp(`<SubScreen id="policy" title=\\{POLICY_SCREEN_TITLE\\} tone="${L.sub.tone}"><div className=\\{styles\\.page\\}>`));
  const tab = decl(css, ".tab");
  assert.equal(tab.border, L.hair); assert.equal(tab["border-radius"], L.chip.radius); assert.ok(!("box-shadow" in tab), "알약 안쪽 선(옛 모양) 없음");
  const on = decl(css, ".tabOn");
  assert.equal(on.background, "var(--frame-tint)"); assert.equal(on.color, L.accent); assert.equal(on["border-color"], "transparent");
  const card = decl(css, ".page :global([data-settings-card])");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.card.radius); assert.equal(card["box-shadow"], "none"); assert.equal(card.background, L.page);
  const label = decl(css, ".page.page section h2");
  assert.equal(label["font-size"], L.group.label); assert.equal(label["font-weight"], L.group.labelWeight);
  const note = decl(css, ".page .notice > *");
  assert.equal(note.background, "var(--frame-tint)"); assert.equal(note["box-shadow"], "none"); assert.equal(note.border, L.hair); assert.equal(note.color, L.ink);
  assert.match(page, /\{!readiness\.ready \? \(\s*<div className=\{styles\.notice\}><SettingsNote title=/, "안내 띠는 파란 기운 칸 안에(글은 그대로)");
  assert.equal(decl(css, ".sourceList a").border, L.hair);
  // 문서 · 탭 · 글은 그대로
  assert.deepEqual([...page.matchAll(/\{ id: "([a-z]+)", label: "/g)].map((hit) => hit[1]), ["business", "terms", "privacy", "ai", "refund"]);
  assert.match(page, /href=\{`\/plan\/info\?doc=\$\{doc\.id\}`\}/); assert.match(page, /<LegalText text=\{paragraph\} \/>/);
});

rule("F7 손님 문의 — 거름 칩은 알약(검정 채움 없음) · 흰 목록", () => {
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
  assert.equal(decl(css, ".answers").border, L.hair);
  // 틀 · 단추는 그대로 — 결제 단추는 공통 주 단추(틀 안에서 납작한 파랑), 주소 · 흐름은 건드리지 않는다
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
  // 틀 밖(대화 카드 · 확인 창)의 주 단추는 공통 값 그대로 — 납작한 파랑은 틀 안에서만 덮는다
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
