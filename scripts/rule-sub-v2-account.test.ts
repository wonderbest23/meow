import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 내 계정(/plan/me)의 2차 시안 모양(사장님 2026-12-16). 값은 우리가 정한 것 — lib/look/sub-v2-account.json(참고 앱 실측 아님).
 * 공통: 흰 바탕 · 강조색은 짙은 초록(--ui-accent) 하나(어두운 화면에서는 토큰이 밝아진다 — 2026-12-25 새 모양 lib/look/editorial.json) · 옅은 기운 면 · 가는 선 · 색은 토큰만.
 *   A1 내 계정   흰 바탕 하위 화면 틀 · 맨 위 프로필(둥근 옅은 기운 얼굴 + 이메일 · 복사 단추 그대로) · 이용 상태는 옅은 기운 띠 + 확인 아이콘
 *   A2 내 계정   내 사업 → 결제 내역. 결제가 없으면 빈 상자 없이 한 줄(2026-12-28), 줄이 있으면 목록을 그대로 보인다(감추지 않는다) · 빈 화면 · 단추는 공용 부품 그대로
 *   A3 내 계정   동의는 제목 띠가 있는 한 목록(줄 · 단추는 그대로, 단추는 누르는 높이 44 이상) · 자리(#me-*)와 계정 정리 줄 그대로
 *   A4 계정 설정 목록(검색 · 타일 · 줄)은 2026-12-29 화면 점검에서 '내 설정' 하나로 합쳤다 — 옛 주소는 보내기만 한다
 * 기능 · 글 · 누르는 곳은 그대로(data-* 자리는 다른 규칙 시험 · 화면 규칙이 본다).
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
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

rule("A2 내 계정 — 내 사업 → 결제 내역, 결제가 없으면 빈 상자 없이 한 줄 · 목록이 있으면 그대로 보인다", () => {
  const page = read("app/plan/me/page.tsx"), css = read("app/plan/me/PlanMe.module.css");
  const pair = decl(css, ".pair");
  assert.equal(pair["grid-template-columns"], L.me.wide); assert.equal(pair.gap, L.me.pairGap);
  assert.match(page, /const plansBrief = !myPlans\.length && !plansStale;/, "사업 목록 · 못 불러옴 안내가 있으면 요약 카드가 아니다");
  assert.match(page, /const paymentsBrief = !payments\?\.length;/);
  assert.match(page, /<MeGroup id="me-business" title="내 사업" icon=\{<FolderOpen [^>]*\/>\} look=\{plansBrief \? "summary" : undefined\}/);
  // 결제가 없는 계정에 아이콘 · 제목 · 문장이 든 빈 상자를 두지 않는다(2026-12-28 사장님 "굳이 섹션나뉘어서") — 설정의 '결제 내역'이 오는 자리(#me-payments)는 한 줄에도 있다
  assert.match(page, /\{paymentsBrief \? <MeGroup id="me-payments"><MeCard>\s*<MeRow title="결제 내역" value=\{payments === null \? "불러오는 중" : paymentsFailed \? undefined : "없음"\}/, "결제가 없으면 한 줄");
  assert.match(page, /after=\{paymentsFailed \? <p [^>]*role="alert">결제 내역을 불러오지 못했어요\./, "못 불러온 것을 '없음'이라고 하지 않는다");
  assert.match(page, /<\/MeGroup> : <MeGroup id="me-payments" title="결제 내역" icon=\{<Receipt [^>]*\/>\}>\s*<MeCard>\{payments\.map\(\(item\) => \{/, "결제 줄이 있으면 목록 그대로");
  // 목록 · 동작은 그대로 — 사업 줄 · 전체 보기 · 결제 줄 · 환불 · 다시 확인
  assert.match(page, /myPlans\.slice\(0, 5\)\.map\(\(plan\) => <PlanRow key=\{plan\.id\} plan=\{plan\} \/>\)/);
  assert.equal((page.match(/<MeRow title="전체 보기" href=\{`\/plan\?view=\$\{PLAN_VIEW_ALL\}`\} \/>/g) ?? []).length, 2);
  assert.match(page, /myPlans\.length > 1 && <MeRow title="전체 보기"/, "사업이 하나면 '전체 보기'가 없다"); assert.match(page, /aside=\{myPlans\.length > 1 \?/, "사업이 하나면 개수가 없다");
  assert.match(page, /onClick=\{\(\) => void recheck\(item\.orderId\)\}/); assert.match(page, /onClick=\{\(\) => void submitRefund\(item\.orderId\)\}/);
  assert.equal((page.match(/<EmptyState\b/g) ?? []).length, 1, "빈 화면은 '내 사업' 하나(공용 부품)"); assert.match(page, /<EmptyState icon=\{FolderOpen\} heading="p" size="compact"/);
  const brief = decl(css, ".group[data-look=summary]");
  // 요약 카드 안 단추는 한 줄 — 좁은 칸에서 두 줄로 꺾이지 않는다(2026-12-16 사장님: "세상에 어떤 버튼이 저런 규칙으로 존재하는 거야")
  const act = decl(css, ".group[data-look=summary] :global([data-empty-state] [data-empty-part=actions][data-empty-part][data-empty-part]) > *");
  assert.equal(act["white-space"], "nowrap"); assert.equal(act.width, "100%"); assert.equal(act["padding-inline"], L.me.actionPad);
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
  // 동의한 적 없는 줄에는 상태 글이 없다 — 옆 단추(동의하기 · 번호 등록)가 이미 말한다(2026-12-28). 껐던 줄은 날짜와 함께
  const consents = read("components/account-consents/AccountConsents.tsx");
  assert.match(consents, /: \(day \? tr\("consents\.not\.on", \{ day \}\) : null\);/, "동의 안 한 상태를 글로 되풀이한다"); assert.match(consents, /\{state && <span>/);
  assert.doesNotMatch(read("components/ai-consent/AiConsentRow.tsx"), /"동의하지 않음/, "AI 줄도 같다");
  const button = decl(css, ".group[data-me-group=me-consents] :global(:is([data-consent-action], [data-ai-consent-withdraw], [data-ai-consent-open]))");
  assert.equal(button["min-height"], L.tap, "동의 단추 누르는 높이"); assert.equal(button.border, HAIR);
  for (const id of ["me-info", "me-business", "me-payments", "me-consents", "me-danger"]) assert.match(page, new RegExp(`id="${id}"`), `#${id} 자리가 없다`);
  assert.match(page, /<LogoutRow look="plain" \/>\s*<DeleteAccountRow email=\{account\.email\} look="plain" \/>/);
  // 동의 줄 부품(다른 화면도 쓴다)은 건드리지 않고 이 화면 CSS 에서만 모양을 바꾼다
  assert.doesNotMatch(uncomment(read("components/ai-consent/ai-consent-row.module.css")), /v2-accent|data-me-group/);
});

rule("A4 계정 설정 목록은 없다 — 설정 첫 화면은 '내 설정' 하나(2026-12-29 화면 점검)", () => {
  // 같은 일을 하는 설정 화면이 둘이고 모양도 달랐다. 옛 주소는 화면을 그리지 않고 보내기만 한다 — 보내는 곳은 lib/prefs/settings-home.ts(scripts/settings-row.test.ts 가 값을 본다)
  for (const path of ["app/plan/settings/page.tsx", "app/plan/settings/devices/page.tsx"]) {
    const page = uncomment(read(path));
    assert.match(page, /redirect\(settingsHome\(\(await talkPageGate\(\)\)\.ok, \(await headers\(\)\)\.get\("user-agent"\)\)\);/, `${path}: 설정 첫 화면으로 보낸다`);
    assert.doesNotMatch(page, /<[A-Z]/, `${path}: 화면을 그리지 않는다`);
  }
  assert.doesNotMatch(uncomment(read("app/plan/settings/settings.module.css")), /\.(?:tiles|tile|profile|index|search)\b/, "옛 목록의 모양이 남지 않았다");
});

if (failed) { console.log(`\nrule-sub-v2-account: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-sub-v2-account: ok");
