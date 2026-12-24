import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 내 계정(/plan/me) · 계정 설정(/plan/settings)의 2차 시안 모양(사장님 2026-12-16). 값은 우리가 정한 것 — lib/look/sub-v2-account.json(참고 앱 실측 아님).
 * 공통: 흰 바탕 · 강조색은 짙은 초록(--ui-accent) 하나(어두운 화면에서는 토큰이 밝아진다 — 2026-12-25 새 모양 lib/look/editorial.json) · 옅은 기운 면 · 가는 선 · 색은 토큰만.
 *   A1 내 계정   흰 바탕 하위 화면 틀 · 맨 위 프로필(둥근 옅은 기운 얼굴 + 이메일 · 복사 단추 그대로) · 이용 상태는 옅은 기운 띠 + 확인 아이콘
 *   A2 내 계정   내 사업 · 결제 내역은 나란한 요약 카드 둘 — 목록이 있으면 폭을 다 쓰고 목록을 그대로 보인다(감추지 않는다) · 빈 화면 · 단추는 공용 부품 그대로
 *   A3 내 계정   동의는 제목 띠가 있는 한 목록(줄 · 단추는 그대로, 단추는 누르는 높이 44 이상) · 자리(#me-*)와 계정 정리 줄 그대로
 *   A4 계정 설정 맨 위 프로필 카드(얼굴 + 이메일, 모르면 화면 이름) · 자주 쓰는 넷은 아이콘 타일 · 나머지는 아이콘 + › 줄 목록 · 메뉴는 표(SETTINGS_MENU_GROUPS + 보안·기기)에서만
 *   A5 계정 설정 검색은 타일 · 목록 모두를 거른다(찾는 중에는 묶음 목록) · PC 행 카드와 옛 틀 머리줄은 그대로
 * 기능 · 글 · 누르는 곳은 그대로(data-* 자리는 다른 규칙 시험 · 화면 규칙이 본다).
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** 그 규칙이 든 @media 묶음의 안쪽(괄호 짝을 세어 자른다) — 화면 폭 숫자는 여기 적지 않는다 */
function mediaWith(css: string, selector: string): string {
  const bare = uncomment(css);
  for (let at = bare.indexOf("@media"); at >= 0; at = bare.indexOf("@media", at + 1)) {
    const open = bare.indexOf("{", at); let depth = 0, end = -1;
    for (let i = open; i < bare.length; i += 1) { if (bare[i] === "{") depth += 1; else if (bare[i] === "}" && --depth === 0) { end = i; break; } }
    if (end < 0) break;
    const inner = bare.slice(open + 1, end);
    if (/max-width/.test(bare.slice(at, open)) && inner.includes(`${selector} {`)) return inner;
  }
  throw new Error(`'${selector}' 규칙이 든 휴대폰 폭 @media 묶음이 없어요`);
}
/** 고른 규칙의 선언들(같은 고르개가 여럿이면 합친다) — @media 안은 빼고 본다 */
function decl(css: string, selector: string): Record<string, string> {
  const bare = uncomment(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(read("lib/look/sub-v2-account.json"));
const TINT: string = L.tint, HAIR: string = L.hair;
const RAW_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i;
const DARK = ':global(html[data-app-theme="dark"])';

rule("A0 값 표 — 우리가 정한 값이라고 적혀 있다 · 색은 토큰만", () => {
  assert.match(L._, /사장님/); assert.match(L._, /2026-12-16/); assert.match(L._, /2차 시안/); assert.match(L._, /참고 앱을 잰 값이 아니다/);
  assert.doesNotMatch(JSON.stringify(L), RAW_COLOR, "값 표에 색을 직접 적었어요");
  for (const path of ["app/plan/me/PlanMe.module.css", "app/plan/settings/settings.module.css"]) assert.doesNotMatch(uncomment(read(path)), RAW_COLOR, `${path}: 색을 직접 적었어요`);
});

rule("A1 내 계정 — 흰 바탕 · 프로필(얼굴 + 이메일 · 복사) · 이용 상태 띠", () => {
  const page = read("app/plan/me/page.tsx"), css = read("app/plan/me/PlanMe.module.css");
  assert.match(page, new RegExp(`<SubScreen id="me" title=\\{ME_TITLE\\} tone="${L.me.tone}">`), "내 계정 바탕");
  assert.match(read("app/plan/me/MeHead.tsx"), new RegExp(`<SubScreen id="me" title=\\{ME_TITLE\\} tone="${L.me.tone}" />`), "들어가는 동안 모양도 같은 바탕");
  assert.equal(decl(css, ".page")["--v2-accent"], L.accentOnWhite);
  assert.equal(decl(css, `${DARK} .page`)["--v2-accent"], L.accentOnDark);
  assert.match(page, /<section id="me-info" className=\{styles\.profile\}/, "맨 위가 프로필 구역이 아니에요");
  const face = decl(css, ".face");
  assert.equal(face.width, L.me.face); assert.equal(face.height, L.me.face); assert.equal(face["border-radius"], "50%"); assert.equal(face.background, TINT); assert.equal(face.color, L.accent);
  assert.match(page, /className=\{styles\.face\} aria-hidden="true"><UserRound /, "얼굴은 사람 아이콘(꾸밈)");
  assert.doesNotMatch(page, /Pencil|Camera|사진 바꾸기|프로필 사진/, "없는 기능(프로필 사진 바꾸기)을 그렸어요");
  assert.match(page, /<ProfileLine title="이메일"[^\n]*aria-label="이메일 복사"[^\n]*onClick=\{\(\) => void copyEmail\(/, "이메일 줄 · 복사 단추");
  assert.match(page, /role="status">\{copied\}/, "복사 결과를 알린다");
  // 2026-12-20: 띠는 그 계정에 맞을 때만(app/plan/me/usage-band.ts · scripts/rule-final-ui-pass.test.ts U2) — 같은 띠 · 같은 색 규칙을 band 로 다시 적었다
  assert.match(page, /\{band && <p className=\{styles\.usage\} data-usage=\{band\}[^\n]*\{usage!\.label\}<\/p>\}/, "이용 상태 띠");
  assert.match(page, /band === "unknown" \? "danger"/, "확인 못 함은 위험 색 그대로");
  const band = decl(css, ".usage");
  assert.equal(band.background, TINT); assert.equal(band["border-radius"], L.me.bandRadius); assert.equal(band["min-height"], L.tap);
  assert.equal(decl(css, ".usage svg").color, L.accent);
  assert.equal(decl(css, ".usage[data-tone=danger]").color, "var(--ui-danger-text)");
});

rule("A2 내 계정 — 내 사업 · 결제 내역 요약 카드 둘, 목록이 있으면 폭을 다 쓰고 그대로 보인다", () => {
  const page = read("app/plan/me/page.tsx"), css = read("app/plan/me/PlanMe.module.css");
  const pair = decl(css, ".pair");
  assert.equal(pair["grid-template-columns"], L.me.wide); assert.equal(pair.gap, L.me.pairGap);
  assert.equal(decl(css, ".pair[data-split]")["grid-template-columns"], L.me.columns);
  assert.match(page, /<div className=\{styles\.pair\} data-split=\{plansBrief && paymentsBrief \? "" : undefined\}>/, "둘 다 짧을 때만 나란히");
  assert.match(page, /const plansBrief = !myPlans\.length && !plansStale;/, "사업 목록 · 못 불러옴 안내가 있으면 넓게");
  assert.match(page, /const paymentsBrief = !payments\?\.length;/, "결제 줄이 있으면 넓게");
  assert.match(page, /<MeGroup id="me-business" title="내 사업" icon=\{<FolderOpen [^>]*\/>\} look=\{plansBrief \? "summary" : undefined\}/);
  assert.match(page, /<MeGroup id="me-payments" title="결제 내역" icon=\{<Receipt [^>]*\/>\} look=\{paymentsBrief \? "summary" : undefined\}/);
  // 목록 · 동작은 그대로 — 사업 줄 · 전체 보기 · 결제 줄 · 환불 · 다시 확인
  assert.match(page, /myPlans\.slice\(0, 5\)\.map\(\(plan\) => <PlanRow key=\{plan\.id\} plan=\{plan\} \/>\)/);
  assert.equal((page.match(/<MeRow title="전체 보기" href=\{`\/plan\?view=\$\{PLAN_VIEW_ALL\}`\} \/>/g) ?? []).length, 2);
  assert.match(page, /payments\.map\(\(item\) => \{/); assert.match(page, /onClick=\{\(\) => void recheck\(item\.orderId\)\}/); assert.match(page, /onClick=\{\(\) => void submitRefund\(item\.orderId\)\}/);
  assert.equal((page.match(/<EmptyState icon=\{(?:FolderOpen|Receipt)\} heading="p" size="compact"/g) ?? []).length, 2, "빈 칸은 공용 빈 화면 그대로");
  const brief = decl(css, ".group[data-look=summary]");
  // 요약 카드 안 단추는 한 줄 — 좁은 칸에서 두 줄로 꺾이지 않는다(2026-12-16 사장님: "세상에 어떤 버튼이 저런 규칙으로 존재하는 거야"). 칸이 모자라면 카드가 한 줄씩 쌓인다
  const act = decl(css, ".group[data-look=summary] :global([data-empty-state] [data-empty-part=actions][data-empty-part][data-empty-part]) > *");
  assert.equal(act["white-space"], "nowrap"); assert.equal(act.width, "100%"); assert.equal(act["padding-inline"], L.me.actionPad);
  assert.ok(parseFloat(L.me.columns.match(/min\(100%, ([\d.]+)rem\)/)![1]) >= L.me.columnMinRem, "단추 한 줄이 들어갈 칸 폭");
  assert.equal(brief.border, HAIR); assert.equal(brief.background, "var(--ui-card)"); assert.equal(brief["border-radius"], decl(css, ".card")["border-radius"], "요약 카드 모서리 = 목록 카드 모서리");
  assert.equal(decl(css, ".card").border, HAIR, "흰 바탕 위 목록 카드는 가는 선");
  assert.equal(decl(css, ".groupIcon").color, L.accent);
});

rule("A3 내 계정 — 동의는 제목 띠가 있는 한 목록 · 자리와 계정 정리 줄 그대로", () => {
  const page = read("app/plan/me/page.tsx"), css = read("app/plan/me/PlanMe.module.css");
  assert.match(page, /<MeGroup id="me-consents" title="동의">\s*<AccountConsents ai=\{<AiConsentRow \/>\} \/>/);
  assert.match(read("app/plan/me/MeRows.tsx"), /data-me-group=\{id\}/, "묶음 자리 표시");
  const box = decl(css, ".group[data-me-group=me-consents]");
  assert.equal(box.border, HAIR); assert.equal(box.overflow, "hidden");
  const head = decl(css, ".group[data-me-group=me-consents] > .groupLabel");
  assert.equal(head.background, TINT); assert.equal(head["border-bottom"], HAIR);
  assert.equal(decl(css, ".group[data-me-group=me-consents] :global([data-consent-kind] + [data-consent-kind])")["border-top"], HAIR, "줄 사이 가는 선");
  const button = decl(css, ".group[data-me-group=me-consents] :global(:is([data-consent-action], [data-ai-consent-withdraw], [data-ai-consent-open]))");
  assert.equal(button["min-height"], L.tap, "동의 단추 누르는 높이"); assert.equal(button.border, HAIR);
  for (const id of ["me-info", "me-business", "me-payments", "me-consents", "me-danger"]) assert.match(page, new RegExp(`id="${id}"`), `#${id} 자리가 없다`);
  assert.match(page, /<LogoutRow look="plain" \/>\s*<DeleteAccountRow email=\{account\.email\} look="plain" \/>/);
  // 동의 줄 부품(다른 화면도 쓴다)은 건드리지 않고 이 화면 CSS 에서만 모양을 바꾼다
  assert.doesNotMatch(uncomment(read("components/ai-consent/ai-consent-row.module.css")), /v2-accent|data-me-group/);
});

const TILE_KEYS: string[] = L.settings.tiles;
rule("A4 계정 설정 — 프로필 카드 · 자주 쓰는 넷은 타일 · 나머지는 줄 목록 · 메뉴는 표에서만", () => {
  const index = read("app/plan/settings/SettingsIndex.tsx"), css = read("app/plan/settings/settings.module.css"), phone = mediaWith(css, ".tiles");
  assert.match(index, new RegExp(`const TILE_KEYS = \\[${TILE_KEYS.map((key) => `"${key}"`).join(", ")}\\];`), "타일 넷");
  // 타일은 이미 있는 메뉴 줄만 — PC 메뉴 표의 키 + 보안·기기 묶음의 키
  const keys = [...read("app/plan/SettingsMenu.tsx").matchAll(/\{ key: "([a-z]+)", href: "/g), ...index.matchAll(/\{ key: "([a-z]+)", href: "/g)].map((match) => match[1]);
  assert.equal(new Set(keys).size, keys.length, "메뉴 키가 겹쳐요");
  for (const key of TILE_KEYS) assert.ok(keys.includes(key), `타일 '${key}' 은 메뉴 표에 없는 줄이에요`);
  assert.match(index, /const MOBILE_GROUPS = \[\.\.\.SETTINGS_MENU_GROUPS\.map/, "메뉴는 PC 메뉴 표 그대로");
  assert.match(index, /const ALL = MOBILE_GROUPS\.flatMap\(\(group\) => group\.items\);/);
  assert.match(index, /const TILES = TILE_KEYS\.flatMap\(\(key\) => ALL\.filter\(\(item\) => item\.key === key\)\);/, "표에 있는 줄만 타일로");
  assert.match(index, /const REST = ALL\.filter\(\(item\) => !TILE_KEYS\.includes\(item\.key\)\);/, "나머지는 모두 줄 목록에(빠지는 줄 없음)");
  assert.match(index, /TILES\.map\(\(item\) => \{[^\n]*<Link key=\{item\.key\} href=\{item\.href\} className=\{styles\.tile\} data-settings-tile=\{item\.key\}>/);
  assert.match(index, /REST\.map\(\(item\) => \{[^\n]*<Link key=\{item\.key\} href=\{item\.href\} className=\{styles\.item\}>[^\n]*<ChevronRight className=\{styles\.chev\} aria-hidden="true" \/>/);
  // 프로필 카드 — 이메일은 이미 있는 계정 읽기(use-account)로만, 새 서버 길 없음
  assert.match(index, /import \{ useAccount \} from "\.\.\/use-account";/);
  assert.doesNotMatch(index, /fetch\(/, "계정 설정 목록이 서버를 직접 불러요");
  assert.match(index, /<div className=\{styles\.profile\} data-settings-profile="">/);
  assert.equal(decl(css, ".profile").display, "none", "PC 에서는 프로필 카드 없음(왼쪽 메뉴가 있다)");
  const card = decl(phone, ".profile");
  assert.equal(card.display, "flex"); assert.equal(card.border, HAIR); assert.equal(card["border-radius"], L.settings.cardRadius);
  const face = decl(phone, ".face");
  assert.equal(face.width, L.settings.face); assert.equal(face.height, L.settings.face); assert.equal(face["border-radius"], "50%"); assert.equal(face.background, TINT); assert.equal(face.color, L.accent);
  assert.equal(decl(phone, ".index")["--v2-accent"], L.accentOnWhite);
  assert.equal(decl(phone, `${DARK} .index`)["--v2-accent"], L.accentOnDark);
  const tiles = decl(phone, ".tiles");
  assert.equal(tiles["grid-template-columns"], L.settings.columns); assert.equal(tiles.gap, L.settings.tileGap);
  const tile = decl(phone, ".tile");
  assert.equal(tile["min-height"], L.settings.tileMinHeight); assert.equal(tile.border, HAIR); assert.equal(tile["border-radius"], L.settings.tileRadius);
  const tileIcon = decl(phone, ".tile > svg");
  assert.equal(tileIcon.width, L.settings.tileIcon); assert.equal(tileIcon.height, L.settings.tileIcon); assert.equal(tileIcon.color, L.accent);
  const row = decl(phone, ".item");
  assert.equal(row["min-height"], L.settings.rowMinHeight); assert.equal(row["font-size"], L.settings.rowText); assert.equal(row.height, undefined, "줄 높이를 고정하지 않는다(큰 글씨)");
  assert.equal(decl(phone, ".item + .item")["border-top"], HAIR);
  const rowIcon = decl(phone, ".item > svg:first-child");
  assert.equal(rowIcon.width, L.settings.rowIcon); assert.equal(rowIcon.height, L.settings.rowIcon); assert.equal(rowIcon.color, L.accent);
  for (const selector of [".tile:focus-visible", ".item:focus-visible"]) assert.match(decl(phone, selector).outline ?? "", /var\(--app-focus-ring\)/, `${selector}: 초점 선`);
});

rule("A5 계정 설정 — 검색은 타일 · 목록 모두를 거른다 · PC 행 카드 · 옛 틀 머리줄 그대로", () => {
  const index = read("app/plan/settings/SettingsIndex.tsx");
  assert.match(index, /<input ref=\{input\} type="search" placeholder="설정 검색" aria-label="설정 검색" value=\{query\}/);
  assert.match(index, /searchParams\.get\("search"\) === "1"\) input\.current\?\.focus\(\)/, "?search=1 초점");
  assert.match(index, /const groups = MOBILE_GROUPS\.map\(group => \(\{ \.\.\.group, items: group\.items\.filter\(item => !q \|\| `\$\{item\.label\} \$\{item\.words\}`\.toLowerCase\(\)\.includes\(q\)\) \}\)\)\.filter\(group => group\.items\.length\);/, "찾기는 모든 줄(타일 포함)을 본다");
  assert.match(index, /\{q \? groups\.map\(group => /, "찾는 중에는 묶음 목록");
  assert.match(index, /\{!groups\.length && <p className=\{styles\.none\} role="status">/, "없으면 알린다");
  assert.match(index, /<nav className=\{styles\.list\} aria-label="계정 설정 목록">/);
  assert.match(index, /<div className=\{styles\.pcOnly\}>\s*<SettingsSection label="계정 설정 목록">/, "PC 행 카드 그대로");
  assert.match(read("app/plan/settings/page.tsx"), /<AppFrame title="계정 설정" settings="close"><SettingsIndex \/><\/AppFrame>/, "틀 그대로");
});

if (failed) { console.log(`\nrule-sub-v2-account: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-account: ok");
