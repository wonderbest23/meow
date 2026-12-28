import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 내 설정 하위 화면 2차 시안 — 남은 화면 맞추기(사장님 2026-12-17). 값은 우리가 정한 값(lib/look/sub-v2-rest-my.json + 바탕 값 lib/look/sub-v2-my.json), 참고 앱 실측이 아니다.
 * 색 · 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — 값 표가 그 표와 같은 값인지도 본다.
 *   T1 흰 바탕     남은 화면 열여섯(들어가는 동안 화면 포함)이 모두 SubScreen tone="white" — 회색 바탕 + 둥근 흰 카드가 남지 않는다
 *   T2 스위치 화면  AI 국외 이전 동의 · 앱 잠금(개인정보 › 앱 잠금)은 대표 카드, 앱 잠금 스위치 둘은 선으로 나눈 줄(앞 선 아이콘 · 제목과 설명 · 오른쪽 스위치)
 *   T3 단계 · 위젯 · 개인정보 안내  테두리 대표 카드 · 옅은 기운 요약 · 검정 단추 · 선으로 나눈 안내 줄 · 꺾쇠 줄
 *   T4 연결 권한 · 기기 · 2단계 인증 · 금고 기록  테두리 줄 · 대표 카드 · 묶음 이름 + 선으로 나눈 줄 · 검정 단추
 *   T5 서버가 보낸 화면(운영자 화면 셋)  묶음 이름 + 선으로 나눈 줄 · 강조색 글 네모 단추(가는 테)
 *   T6 색           고정 색(#hex · rgb) 없이 토큰만 · 강조색 글 = --ui-accent · 채운 단추 = --ui-fill + --ui-on-fill(두 테마) · 초점 테두리 · 누르는 자리 44
 *   T7 그대로       배선(data-* · 저장 길 · 잠금 조건 · 줄 차례) · 다른 화면이 같이 쓰는 부품(막대 · 6칸 코드 · 로그인 쪽 단추)
 * 실제 화면에서 재는 쪽은 scripts/ui-rules.mjs(MEASURED_AUTONOMY) · scripts/ui-rules-measured-values-2.mjs · scripts/ui-rules-safe-area.mjs · scripts/ui-rules.d/connection-settings.mjs.
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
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
const MARK = "남은 화면 맞추기(2026-12-17)";
/** 이번에 덧붙인 덩어리 — 표시 주석 뒤부터 파일 끝까지(주석은 뺀다) */
function block(css: string, path: string): string { const from = css.indexOf(MARK); assert.ok(from >= 0, `${path}: '${MARK}' 표시`); const rest = css.slice(from); return rest.slice(rest.indexOf("*/") + 2).replace(/\/\*[\s\S]*?\*\//g, ""); }
const R = JSON.parse(text("lib/look/sub-v2-rest-my.json"));
const L = JSON.parse(text(R.base));
const E = JSON.parse(text("lib/look/editorial.json"));
const DARK = ':global(html[data-app-theme="dark"])';
const MY = "app/plan/my/my.module.css", DETAIL = "app/plan/my/settings-detail.module.css", PANEL = "app/plan/my/action-panel.module.css";
const px = (value: string) => parseFloat(value);
const uses = (source: string, sheet: string, names: string[], where: string) => { for (const name of names) assert.match(source, new RegExp(`${sheet}\\.${name}\\b`), `${where}: ${sheet}.${name}`); };
const drops = (source: string, sheet: string, names: string[], where: string) => { for (const name of names) assert.ok(!new RegExp(`${sheet}\\.${name}\\b`).test(source), `${where}: 옛 모양 ${sheet}.${name} 을 쓰지 않는다`); };

rule("T0 값 표 — 우리가 정한 값이라고 적혀 있고, 바탕 값은 알림 · 계정 보호 표를 읽는다", () => {
  assert.match(R._, /사장님 2026-12-17\(남은 화면 맞추기\)이 정한 우리 값이다\. 참고 앱을 잰 값이 아니다/);
  assert.equal(R.base, "lib/look/sub-v2-my.json"); assert.ok(L.tint && L.accent && L.hair && L.tap);
  // 2026-12-25 새 모양과 같은 값 — 채운 단추 셋(단추 · 보내기 · 2단계 인증)과 네모 모서리, 화면 규칙이 재는 회색 글(seen)
  for (const key of ["background", "darkBackground"]) assert.equal(R.button[key], E.button.fill, `button.${key}`);
  for (const key of ["color", "darkColor"]) assert.equal(R.button[key], E.button.onFill, `button.${key}`);
  assert.equal(R.panel.submit.background, E.button.fill); assert.equal(R.panel.submit.color, E.button.onFill);
  for (const radius of [R.button.radius, R.detail.more.radius, R.detail.cta.radius, R.panel.button.radius]) assert.equal(radius, E.button.radius, "단추 모서리");
  assert.deepEqual(R.seen.sub, [1, 3, 5].map((at) => parseInt(E.tokens["--ui-sub"].slice(at, at + 2), 16)));
});

rule("T1 흰 바탕 — 남은 화면 열여섯 모두(들어가는 동안 화면도) 회색 바탕이 아니다", () => {
  assert.equal(R.screens.length, new Set(R.screens.map((screen: { path: string }) => screen.path)).size);
  for (const { path, id } of R.screens as { path: string; id: string }[]) for (const file of ["page.tsx", "loading.tsx"]) {
    const source = text(`${path}/${file}`);
    assert.match(source, new RegExp(`<SubScreen id="${id}"[^>]* tone="${R.tone}"`), `${path}/${file}: tone`);
    assert.ok(!/tone="gray"/.test(source), `${path}/${file}: 회색 바탕이 남았어요`);
  }
  // 계정 보호의 들어가는 동안 화면도 진짜 화면(흰 바탕)과 같다
  assert.match(text("app/plan/my/protection/loading.tsx"), new RegExp(`tone="${L.protection.tone}"`));
  assert.equal(decl(text(MY), ".sub[data-tone=white]").background, "var(--ui-card)");
});

rule("T2 스위치 화면 — 대표 카드(AI 동의 · 앱 잠금) · 선으로 나눈 스위치 줄(앱 잠금 스위치 둘)", () => {
  const css = text(MY), hero = decl(css, ".v2Hero"), row = decl(css, ".v2Row");
  assert.equal(hero["border-radius"], R.card.radius); assert.equal(hero.border, R.card.border); assert.equal(hero.padding, R.card.padding);
  const note = decl(css, ".v2Note");
  assert.equal(note["font-size"], R.note.size); assert.equal(note.color, R.note.color); assert.ok(!("text-align" in note), "저장 안내는 가운데가 아니라 왼쪽");
  assert.equal(decl(css, ".v2Note[data-failed]").color, R.note.failed); assert.equal(decl(css, ".v2Note:empty").display, "none");

  const consent = text("components/ai-consent/AiConsentSetting.tsx");
  uses(consent, "styles", ["v2", "v2Hero", "v2Badge", "v2Text", "v2HeroTitle", "v2Line", "v2Note", "switch"], "AI 국외 이전 동의");
  drops(consent, "styles", ["pillItem", "pillNote", "switchCard", "switchRow", "switchTitle", "switchText"], "AI 국외 이전 동의");
  assert.match(consent, /<label className=\{styles\.v2Hero\} data-ai-consent-switch="">/);
  assert.match(consent, /<span className=\{styles\.v2Line\} id="ai-consent-switch-line">\{line\}<\/span>/);
  assert.match(consent, /className=\{styles\.switch\} checked=\{state\?\.agreed \?\? false\} disabled=\{state === null \|\| busy\} aria-describedby="ai-consent-switch-line"/);

  const lock = text("app/plan/my/lock/AppLockSwitch.tsx");
  uses(lock, "styles", ["v2", "v2Hero", "v2Badge", "v2HeroTitle", "v2Line", "switch"], "개인정보 › 앱 잠금");
  drops(lock, "styles", ["pills", "pillItem", "pill", "pillLabel", "pillNote"], "개인정보 › 앱 잠금");
  assert.match(lock, /<label className=\{styles\.v2Hero\} data-my-switch="app_lock">/);
  assert.match(lock, /<span id="my-switch-app_lock" className=\{styles\.v2Line\}>\{APP_LOCK_TEXT\.rowLine\}<\/span>/);

  const switches = text("app/plan/my/AppLockSwitches.tsx");
  uses(switches, "styles", ["v2", "v2List", "v2Row", "v2Icon", "v2Text", "v2Title", "v2Line", "v2Note", "switch", "toast"], "앱 잠금");
  drops(switches, "styles", ["lockCard", "lockRow", "lockText", "lockTitle", "lockLine", "alertNote"], "앱 잠금");
  assert.match(switches, /<label className=\{styles\.v2Row\} data-my-switch=\{first\.id\}>/); assert.match(switches, /<label className=\{styles\.v2Row\} data-my-switch=\{second\.id\}>/);
  assert.equal(switches.match(/className=\{styles\.v2Icon\}/g)?.length, 2, "줄마다 앞 선 아이콘");
  assert.ok(px(row["min-height"]) >= L.tap && px(hero["min-height"]) >= L.tap, "누르는 자리");
});

rule("T3 단계 · 위젯 · 개인정보 안내 — 테두리 대표 카드 · 옅은 기운 요약 · 검정 단추 · 선으로 나눈 줄", () => {
  const css = text(MY), V = R.level;
  const card = decl(css, ".v2Card");
  assert.equal(card["border-radius"], R.card.radius); assert.equal(card.border, R.card.border); assert.equal(card.background, R.card.background); assert.equal(card.padding, R.card.padding);
  assert.equal(decl(css, ".v2LevelCard").padding, V.cardPadding);
  const summary = decl(css, ".v2Summary");
  assert.equal(summary["border-radius"], V.summaryRadius); assert.equal(summary.background, L.tint); assert.equal(summary.padding, V.summaryPadding);
  const title = decl(css, ".v2Summary b"), line = decl(css, ".v2Summary p");
  assert.equal(title["font-size"], V.summaryTitle); assert.equal(title["font-weight"], V.summaryTitleWeight);
  assert.equal(line["font-size"], V.summaryLine); assert.equal(line["line-height"], V.summaryLineHeight); assert.equal(line.color, R.note.color); assert.equal(line.margin, `${V.summaryGap} 0 0`);
  const levelNote = decl(css, ".v2LevelNote");
  assert.equal(levelNote["font-size"], V.note); assert.equal(levelNote.color, R.note.color); assert.ok(levelNote.margin.startsWith(`${V.noteTop} `));
  assert.equal(px(V.cardPadding.split(" ")[0]), px(R.seen.level.cardPadTop)); assert.equal(V.summaryRadius, E.card.radius); assert.deepEqual([R.seen.level.summaryRadius, R.seen.level.cardRadius], [E.tokens["--ui-r"], E.tokens["--ui-r"]], "화면에서 재는 모서리 = 새 모양 토큰의 값"); assert.equal(px(V.summaryGap), R.seen.level.summaryGap); assert.equal(px(V.noteTop), R.seen.level.noteTop);
  // 카드 테두리 1 + 안쪽 15 + 막대 좌우 8 = 화면 규칙이 재는 24
  assert.equal(px(R.seen.level.cardBorder) + px(V.cardPadding.split(" ")[1]) + px(decl(css, ".slider")["margin-inline"]), R.seen.level.sliderSide);

  const slider = text("app/plan/my/AutonomySlider.tsx");
  uses(slider, "styles", ["v2", "v2Card", "v2LevelCard", "v2Summary", "v2LevelNote", "slider", "track", "fill", "dot", "thumb", "range", "stops", "saveNote"], "얼마나 맡기실래요");
  drops(slider, "styles", ["levelCard", "summary", "levelNote", "levelLink", "v2Link"], "얼마나 맡기실래요");
  // 바꾸는 길은 손잡이 하나 — AI 는 단계를 바꾸지 못하니 대화로 가는 링크를 두지 않는다. 아래 안내는 한 줄뿐
  assert.doesNotMatch(slider, /\/plan\/talk"|<Link/, "단계 화면에 대화로 바꾸는 링크가 없다"); assert.match(slider, /data-my-autonomy-note="">\{ALWAYS_ASK_LINE\}<\/p>/, "안내 = ALWAYS_ASK_LINE 한 줄"); assert.ok(!css.includes(".v2Link"), "쓰지 않는 링크 모양을 남기지 않는다");
  const autonomy = text("app/plan/my/autonomy/page.tsx");
  uses(autonomy, "styles", ["v2", "v2Group", "v2List", "v2Row", "v2Icon", "v2Title", "v2Chev"], "얼마나 맡기실래요 › 연결 줄");
  drops(autonomy, "styles", ["card", "levelConn", "row", "rowIcon", "rowLabel", "chev"], "얼마나 맡기실래요 › 연결 줄");
  assert.match(autonomy, /<Link className=\{styles\.v2Row\} href=\{APPS_HREF\} data-my-autonomy-connections="">/);

  const button = decl(css, ".v2Button"), B = R.button;
  assert.equal(button["min-height"], B.minHeight); assert.equal(button["border-radius"], B.radius); assert.equal(button["font-weight"], B.weight); assert.equal(button.background, B.background); assert.equal(button.color, B.color);
  assert.ok(px(button["min-height"]) >= L.tap);
  const darkButton = decl(css, `${DARK} .v2 .v2Button`);
  assert.equal(darkButton.background, B.darkBackground); assert.equal(darkButton.color, B.darkColor);
  const widget = text("app/plan/my/HomeWidgetAdd.tsx");
  uses(widget, "styles", ["v2", "v2Card", "v2Widget", "v2Button", "v2Steps", "v2Line", "widgetPreview"], "위젯");
  drops(widget, "styles", ["lockCard", "lockLine", "widgetButton", "widgetSteps"], "위젯");
  assert.match(widget, /<button type="button" className=\{styles\.v2Button\} data-widget-ask=""/);
  assert.match(widget, /<span className=\{styles\.widgetFace\}><img src="\/today-startup-mark-2026-128\.webp"/, "미리 보기 얼굴 = 실제 위젯처럼 로고(빈 원이 아니다)");
  assert.equal(decl(css, ".v2Widget :is(.widgetFace, .widgetChat, .widgetCall)").background, L.tint);

  const F = R.facts, dt = decl(css, ".v2Facts dt"), dd = decl(css, ".v2Facts dd");
  assert.equal(dt["font-size"], F.title); assert.equal(dt["font-weight"], F.titleWeight); assert.equal(dd["font-size"], F.line); assert.equal(dd.color, R.note.color);
  assert.equal(decl(css, ".v2Facts > div").padding, F.padding); assert.equal(decl(css, ".v2List > * + *")["border-top"], L.hair);
  const privacy = text("app/plan/my/privacy/page.tsx");
  assert.match(privacy, /<dl className=\{`\$\{styles\.v2\} \$\{styles\.v2List\} \$\{styles\.v2Facts\}`\} data-my-privacy="">/);
  assert.match(privacy, /<Link className=\{styles\.v2Row\} href="\/plan\/my\/lock" data-my-app-lock-link="">/);
  uses(privacy, "styles", ["v2Group", "v2Icon", "v2Title", "v2Chev"], "개인정보 안내 › 앱 잠금 줄");
  drops(privacy, "styles", ["facts", "pills", "pillItem", "pill", "pillLabel", "chev"], "개인정보 안내");
});

rule("T4 연결 권한 · 기기 · 2단계 인증 · 금고 기록 — 테두리 줄 · 대표 카드 · 묶음 이름 + 선으로 나눈 줄 · 검정 단추", () => {
  const css = text(DETAIL), D = R.detail;
  const group = decl(css, ".protGroup");
  assert.equal(group.margin, D.group.margin); assert.equal(group["font-size"], D.group.label); assert.equal(group["font-weight"], D.group.labelWeight);
  assert.equal(D.group.label, L.alerts.group.label); assert.ok(D.group.margin.startsWith(`${L.alerts.group.top} `), "묶음 사이는 알림 화면과 같다");
  const item = decl(css, ".protItem");
  assert.equal(item["min-height"], D.item.minHeight); assert.equal(item.padding, D.item.padding); assert.equal(D.item.minHeight, L.alerts.row.minHeight); assert.equal(D.item.padding, L.alerts.row.padding);
  assert.ok(px(item["min-height"]) >= L.tap); assert.equal(px(D.item.minHeight), R.seen.detail.row); assert.ok(!("border-radius" in item) && item.background === "transparent", "줄은 카드가 아니다");
  assert.equal(decl(css, ".protList > * + *")["border-top"], L.hair); assert.equal(decl(css, ".protList")["border-top"], L.hair);
  assert.equal(decl(css, ".protName")["font-size"], D.item.title); assert.equal(decl(css, ".protSub")["font-size"], D.item.line); assert.equal(decl(css, ".protSub").color, R.note.color);
  const value = decl(css, ".protValue");
  assert.equal(value["font-size"], D.item.value); assert.equal(value["font-weight"], D.item.valueWeight); assert.equal(value.color, L.accent);
  const tile = decl(css, ".protTile");
  assert.equal(tile.width, D.tile.size); assert.equal(tile.height, D.tile.size); assert.equal(tile["border-radius"], "50%"); assert.equal(tile.background, L.tint); assert.equal(tile.color, L.accent);
  const head = decl(css, ".protHead");
  assert.equal(head["min-height"], D.head.minHeight); assert.equal(head["border-radius"], D.head.radius); assert.equal(head.border, L.hair); assert.equal(head.background, L.tint);
  assert.equal(decl(css, ".protHeadBadge").width, D.head.badge); assert.equal(decl(css, ".protHeadBadge").color, L.accent);
  assert.equal(decl(css, ".protHeadTitle")["font-size"], D.head.title); assert.equal(decl(css, ".protHeadTitle")["font-weight"], D.head.titleWeight);
  const card = decl(css, ".protCard");
  assert.equal(card["border-radius"], R.card.radius); assert.equal(card.border, R.card.border); assert.equal(card.background, R.card.background); assert.equal(card.padding, R.card.padding);
  const count = decl(css, ".protCounts div");
  assert.equal(count["border-radius"], D.count.radius); assert.equal(count.background, L.tint);
  assert.equal(decl(css, ".protCounts dd")["font-size"], D.count.value); assert.equal(decl(css, ".protCounts dd")["font-weight"], D.count.valueWeight); assert.equal(decl(css, ".protCounts dt").color, R.note.color);
  const danger = decl(css, ".protDanger");
  assert.equal(danger["min-height"], D.danger.minHeight); assert.equal(danger["border-radius"], D.danger.radius); assert.equal(danger.border, L.hair); assert.equal(danger.color, D.danger.color); assert.ok(px(danger["min-height"]) >= L.tap);
  const cut = decl(css, ".protCut");
  assert.equal(cut["min-height"], D.cut.minHeight); assert.equal(cut["min-width"], D.cut.minWidth); assert.equal(cut.color, D.danger.color); assert.ok(px(cut["min-height"]) >= L.tap && px(cut["min-width"]) >= L.tap);
  const more = decl(css, ".protMore");
  assert.equal(more["min-height"], D.more.minHeight); assert.equal(more["border-radius"], D.more.radius); assert.equal(more.color, L.accent); assert.equal(more.border, L.hair); assert.ok(px(more["min-height"]) >= L.tap);
  assert.equal(decl(css, ".protStepTitle")["font-size"], D.step.title); assert.equal(decl(css, ".protStepTitle")["font-weight"], D.step.titleWeight);
  assert.equal(decl(css, ".protStepLine")["font-size"], D.step.line); assert.equal(decl(css, ".protStepLine").color, R.note.color);
  const qr = decl(css, ".protQr");
  assert.equal(qr["border-radius"], D.qr.radius); assert.equal(qr.border, L.hair); assert.equal(decl(css, ".protSecret").background, L.tint);
  const cta = decl(css, ".protCta");
  assert.equal(cta["min-height"], D.cta.minHeight); assert.equal(cta["border-radius"], D.cta.radius); assert.equal(cta["font-weight"], D.cta.weight); assert.equal(cta.background, D.cta.background); assert.equal(cta.color, R.button.color); assert.ok(px(cta["min-height"]) >= L.tap);
  const darkCta = decl(css, `${DARK} .protPage .protCta`);
  assert.equal(darkCta.background, R.button.darkBackground); assert.equal(darkCta.color, R.button.darkColor);
  assert.equal(decl(css, ".protStep .codeBox").background, L.tint); assert.equal(decl(css, ".protStep .codeBox").border, L.hair);
  assert.equal(decl(css, ".protError").color, R.note.failed); assert.equal(decl(css, ".protSaved[data-failed]").color, R.note.failed); assert.equal(decl(css, ".protSaved")["font-size"], R.note.size);

  const OLD = ["card", "rows", "row", "glyph", "value", "value15", "chev", "two", "tile", "head", "headTile", "headText", "note", "status", "danger", "more", "summary", "counts", "providers", "time", "groupLabel", "stepTitle", "stepLine", "qr", "secret", "error", "cta"];
  const list = text("app/plan/my/connection-settings/page.tsx");
  uses(list, "styles", ["prot", "protRow", "protTile", "protText", "protName", "protSub", "protChev"], "연결 권한 · 공유 목록"); drops(list, "styles", [...OLD, "protNote"], "연결 권한 · 공유 목록");
  assert.match(list, /className=\{styles\.protRow\} data-connection-row=\{item\.id\}>/); assert.match(list, /<div className=\{styles\.prot\} data-connection-settings-list="">/);
  const detail = text("app/plan/my/ConnectionSettingsDetail.tsx");
  uses(detail, "styles", ["protPage", "protHead", "protHeadBadge", "protHeadTitle", "protGroup", "protList", "protItem", "protIcon", "protName", "protValue", "protChev", "protNote", "protSaved"], "연결 상세"); drops(detail, "styles", OLD, "연결 상세");
  assert.match(detail, /className=\{styles\.protItem\} onClick=\{\(\) => setOpen\(item\.kind\)\} disabled=\{busy\} data-permission=\{item\.kind\} data-mode=\{item\.mode\}>/);
  assert.equal(detail.match(/styles\.protNote\b/g)?.length, 1, "연결 상세의 안내는 한 줄(누가 누르나)뿐 — 공유 줄 아래에는 붙이지 않는다"); assert.match(detail, /line=\{row\.unset \? UNSET_LINE : /, "빈칸이 무엇을 따르는지는 고르는 시트에서");
  assert.match(detail, /className=\{styles\.protItem\} onClick=\{\(\) => setOpen\("sharing"\)\} disabled=\{busy\} data-sharing=\{view\.sharing\.audience\}>/);
  const devices = text("app/plan/my/LoginDevices.tsx");
  uses(devices, "styles", ["protPage", "protList", "protItem", "protIcon", "protText", "protName", "protSub", "protCut", "protDanger", "protSaved", "protDangerText"], "로그인된 기기"); drops(devices, "styles", OLD, "로그인된 기기");
  assert.ok(!/style=\{\{/.test(devices), "로그인된 기기: 줄 안에 손으로 적은 모양(style)이 없다"); assert.ok(!/#[0-9a-f]{6}\b/i.test(devices), "로그인된 기기: 고정 색");
  assert.match(devices, /className=\{styles\.protDanger\} onClick=\{\(\) => setAsk\(true\)\} disabled=\{busy \|\| others === 0\} data-revoke-others="">/);
  const factor = text("app/plan/my/TwoFactor.tsx");
  uses(factor, "styles", ["protPage", "protStep", "protBadge", "protStepTitle", "protStepLine", "protQr", "protSecret", "protError", "protCta", "protSaved"], "2단계 인증"); drops(factor, "styles", OLD, "2단계 인증");
  assert.equal(factor.match(/className=\{styles\.protCta\}/g)?.length, 3, "시작하기 · 인증 · 끄기");
  const activity = text("app/plan/my/VaultActivity.tsx");
  uses(activity, "styles", ["protPage", "protCard", "protCardTitle", "protCounts", "protSub", "protGroup", "protList", "protItem", "protText", "protName", "protTime", "protMore", "protNote"], "금고 사용 기록"); drops(activity, "styles", OLD, "금고 사용 기록");
  assert.ok(!/style=\{\{/.test(activity), "금고 사용 기록: 손으로 적은 모양(style)이 없다");
  assert.match(activity, /className=\{styles\.protItem\} onClick=\{\(\) => setOpen\(group\)\} data-vault-row=\{group\.kind\}>/);
});

rule("T5 서버가 보낸 화면(계정 보호 허브 · 친구 · 프로필 · 금고) — 묶음 이름 + 선으로 나눈 줄 · 강조색 글 단추", () => {
  const css = text(PANEL), P = R.panel, view = text("app/plan/my/ActionPanel.tsx");
  assert.equal(decl(css, ".row").padding, P.rowPadding); assert.equal(decl(css, ".rowHead")["min-height"], P.rowMinHeight); assert.equal(P.rowMinHeight, L.alerts.row.minHeight);
  assert.equal(decl(css, ".value")["font-size"], P.value); assert.equal(decl(css, ".value").color, R.note.color);
  const button = decl(css, ".button, .submit");
  assert.equal(button["min-height"], P.button.minHeight); assert.equal(button["border-radius"], P.button.radius); assert.equal(button.border, P.button.border); assert.equal(button.color, P.button.color); assert.equal(button["font-weight"], P.button.weight);
  assert.ok(px(button["min-height"]) >= L.tap);
  const submit = decl(css, ".submit");
  assert.equal(submit.background, P.submit.background); assert.equal(submit.color, P.submit.color); assert.equal(submit["font-weight"], P.submit.weight);
  const darkSubmit = decl(css, `${DARK} .panel .submit`);
  assert.equal(darkSubmit.background, R.button.darkBackground); assert.equal(darkSubmit.color, R.button.darkColor);
  const input = decl(css, ".field input");
  assert.equal(input["min-height"], P.input.minHeight); assert.equal(input["font-size"], P.input.size); assert.ok(px(input["font-size"]) >= px(P.input.size), "아이폰 확대 방지"); assert.equal(input.border, L.hair);
  assert.equal(decl(css, ".button[data-danger]").color, R.note.failed);
  assert.match(view, /<div className=\{`\$\{panel\.panel\} \$\{styles\.v2\}`\} data-action-panel=\{id\} aria-busy=\{busy \|\| undefined\}>/);
  assert.match(view, /<section key=\{section\.id\} className=\{styles\.v2Group\} data-action-section=\{section\.id\}>/);
  assert.match(view, /<h2 className=\{styles\.v2GroupLabel\}>\{section\.title\}<\/h2>/); assert.match(view, /<div className=\{styles\.v2List\}>/); assert.match(view, /<span className=\{styles\.v2Title\}>\{row\.label\}<\/span>/);
  drops(view, "styles", ["group", "groupLabel", "card", "rows", "rowLabel"], "ActionPanel");
  for (const screen of ["account-security/page.tsx", "vault-info/page.tsx", "social/SocialPanel.tsx"]) assert.match(text(`app/plan/my/${screen}`), /<ActionPanel id="/, `${screen}: 같은 부품`);
});

rule("T6 색 — 토큰만 · 강조색 하나 · 채움은 새 모양 채움 · 초점 테두리", () => {
  const fixed = /#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b(?!-)/i;
  for (const [path, must, focus] of [
    [MY, /\.v2/, [".v2Button:focus-visible"]],
    [DETAIL, /\.prot/, ["button.protItem:focus-visible", ".protCut:focus-visible", ".protDanger:focus-visible", ".protMore:focus-visible", ".protCta:focus-visible"]],
  ] as const) {
    const css = text(path), part = block(css, path);
    assert.ok(part.trim().length > 200, `${path}: 덧붙인 덩어리`);
    assert.ok(!fixed.test(part), `${path}: 덧붙인 덩어리에 고정 색이 없다`);
    for (const [, selector] of part.matchAll(/(?:^|\})\s*([^{}]+?)\s*\{/g)) assert.ok(must.test(selector), `${path}: 덧붙인 규칙은 ${must.source}… 만 건드린다: ${selector}`);
    for (const selector of focus) assert.match(decl(css, selector).outline, /var\(--app-focus-ring\)/, selector);
  }
  const detail = text(DETAIL);
  assert.equal(decl(detail, ".protPage")["--sub-accent"], L.accentValue); assert.equal(decl(detail, ".protPage")["--sub-fill"], L.fillValue);
  assert.equal(decl(detail, `${DARK} .protPage`)["--sub-accent"], L.accentDark);
  const panel = text(PANEL).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!fixed.test(panel), "action-panel.module.css: 고정 색이 없다");
  for (const selector of [".button:focus-visible, .submit:focus-visible"]) assert.match(decl(text(PANEL), selector).outline, /var\(--app-focus-ring\)/);
  // 새 모양 화면이 옛 고정 색 글(.value · .two span …)을 쓰지 않으니, 화면 소스에 손으로 적은 색도 없다
  for (const path of ["components/ai-consent/AiConsentSetting.tsx", "app/plan/my/AppLockSwitches.tsx", "app/plan/my/AutonomySlider.tsx", "app/plan/my/HomeWidgetAdd.tsx", "app/plan/my/privacy/page.tsx", "app/plan/my/lock/AppLockSwitch.tsx", "app/plan/my/connection-settings/page.tsx", "app/plan/my/ConnectionSettingsDetail.tsx", "app/plan/my/LoginDevices.tsx", "app/plan/my/TwoFactor.tsx", "app/plan/my/VaultActivity.tsx", "app/plan/my/ActionPanel.tsx"])
    assert.ok(!/#[0-9a-f]{6}\b|rgba?\(/i.test(text(path).replace(/\/\*[\s\S]*?\*\//g, "")), `${path}: 고정 색`);
});

rule("T7 그대로 — 배선 · 줄 차례 · 잠금 조건 · 다른 화면이 같이 쓰는 부품", () => {
  const my = text(MY), detail = text(DETAIL);
  // 막대 한 벌은 첫 대화(app/plan/talk/TalkFirst.tsx)와 같이 쓴다 — 값이 그대로다
  const before = (css: string) => css.slice(0, css.indexOf(MARK));
  for (const selector of [".slider", ".track", ".fill", ".dot", ".thumb", ".range", ".switch", ".sub", ".subBody", ".subBack", ".toast"]) assert.ok(Object.keys(decl(before(my), selector)).length, `my.module.css ${selector}`);
  // 6칸 코드 · 로그인 쪽 2단계 인증(app/account/second-factor)이 쓰는 옛 부품은 그대로 있다
  for (const selector of [".codeWrap", ".codeBox", ".codeInput", ".cta", ".stepTitle", ".stepLine", ".error", ".sheet", ".sheetRow", ".scrim", ".empty"]) assert.ok(Object.keys(decl(before(detail), selector)).length, `settings-detail ${selector}`);
  assert.match(text("components/six-code-input.tsx"), /from "\.\.\/app\/plan\/my\/settings-detail\.module\.css"/, "6칸 코드는 로그인 쪽과 같이 쓴다 — 옛 칸 값은 그대로, 내 설정 쪽만 .protStep 안에서 바꾼다");
  assert.match(text("app/plan/talk/TalkFirst.tsx"), /from "\.\.\/my\/my\.module\.css"/);

  const consent = text("components/ai-consent/AiConsentSetting.tsx");
  assert.match(consent, /data-ai-consent-setting=\{state === null \? "unknown" : state\.agreed \? "agreed" : "not"\} aria-busy=\{busy \|\| undefined\}/);
  assert.match(consent, /fetch\("\/api\/consent\/ai", \{ method: "DELETE" \}\)/); assert.match(consent, /await \(next \? agree\(\) : withdraw\(\)\)/);
  const switches = text("app/plan/my/AppLockSwitches.tsx");
  assert.ok(switches.indexOf("data-my-switch={first.id}") < switches.indexOf("data-my-switch={second.id}"), "앱 잠금 켜기 → 알림에서 내용 가리기 차례");
  assert.match(switches, /checked=\{lock\?\.enabled \?\? false\} disabled=\{!lock \|\| busy\} aria-describedby="my-app-lock-line"/);
  assert.match(switches, /checked=\{hidden \?\? false\} disabled=\{hidden === null \|\| busy\}/);
  assert.match(switches, /data-my-app-lock=\{lock \? "" : "off"\} aria-busy=\{busy \|\| undefined\}/);
  assert.match(switches, /role="status" aria-live="polite" data-my-toast=\{toast \? "" : undefined\}/);
  const lock = text("app/plan/my/lock/AppLockSwitch.tsx");
  assert.match(lock, /checked=\{on\} disabled=\{busy\} aria-describedby="my-switch-app_lock"/); assert.match(lock, /data-my-app-lock=""/); assert.match(lock, /data-app-lock-toast=""/);
  const slider = text("app/plan/my/AutonomySlider.tsx");
  for (const mark of ["data-my-autonomy={level.id}", 'data-my-autonomy-card=""', 'data-my-autonomy-track=""', 'data-my-autonomy-fill=""', 'data-my-autonomy-dot=""', 'data-my-autonomy-thumb=""', 'data-my-autonomy-range=""', "data-autonomy-option={item.id}", 'data-my-autonomy-summary=""', 'data-my-autonomy-note=""']) assert.ok(slider.includes(mark), `단계: ${mark}`);
  assert.match(slider, /fetch\("\/api\/prefs\/autonomy", \{ method: "PUT"/);
  const widget = text("app/plan/my/HomeWidgetAdd.tsx");
  for (const mark of ['data-widget-add=""', 'data-widget-ask=""', 'data-widget-guide=""']) assert.ok(widget.includes(mark), `위젯: ${mark}`);
  const privacy = text("app/plan/my/privacy/page.tsx");
  assert.match(privacy, /PRIVACY_FACTS\.map\(\(fact\) => <div key=\{fact\.id\} data-my-fact=\{fact\.id\}><dt>\{fact\.title\}<\/dt><dd>\{fact\.line\}<\/dd><\/div>\)/); assert.match(privacy, /appLockOn\(gate\.sees\) &&/);
  const devices = text("app/plan/my/LoginDevices.tsx");
  assert.match(devices, /data-device=\{item\.current \? "current" : "other"\}/); assert.match(devices, /item\.current \? null : <button type="button" className=\{styles\.protCut\}/);
  assert.match(devices, /call\("\/api\/account\/login-sessions\/revoke-others", "POST"/); assert.match(devices, /role="alertdialog" aria-modal="true"/);
  const factor = text("app/plan/my/TwoFactor.tsx");
  assert.match(factor, /<div className=\{styles\.protPage\} data-two-factor=\{state\.kind\}>/); assert.match(factor, /disabled=\{busy \|\| code\.length !== \d\} data-two-factor-off="">/);
  assert.equal(factor.match(/<SixCodeInput value=\{code\} onChange=\{setCode\} disabled=\{busy\} \/>/g)?.length, 2);
  const detailView = text("app/plan/my/ConnectionSettingsDetail.tsx");
  assert.match(detailView, /data-connection-settings=\{view\.connection\.id\} aria-busy=\{busy \|\| undefined\}/); assert.equal(detailView.match(/<ChoiceSheet /g)?.length, 2);
  const activity = text("app/plan/my/VaultActivity.tsx");
  assert.match(activity, /data-vault-activity=""/); assert.match(activity, /data-vault-raw=""/); assert.match(activity, /fetch\(`\/api\/agent\/access-log/);
  const panel = text("app/plan/my/ActionPanel.tsx");
  for (const mark of ["data-action-row={row.id}", "data-action={button.action}", "data-action-form={button.action}", 'role="switch" className={styles.switch} aria-label={row.label} checked={row.toggle.on} disabled={busy}']) assert.ok(panel.includes(mark), `ActionPanel: ${mark}`);
  // 이미 새 모양인 화면은 건드리지 않는다
  for (const [path, mark] of [["app/plan/my/Protection.tsx", "styles.protStatus"], ["app/plan/my/AlertKinds.tsx", "styles.v2Hero"], ["app/plan/my/WorkAlerts.tsx", "styles.v2Row"], ["app/plan/my/AlertsOffNotice.tsx", "styles.v2Notice"]] as const) assert.ok(text(path).includes(mark), path);
});

if (failed) { console.log(`\nrule-sub-v2-rest-my: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-rest-my: ok");
