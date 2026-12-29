import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as phoneFrame from "../lib/client/phone-frame";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 남은 화면 맞추기 2(사장님 2026-12-17) — 새 모양에서 빠져 있던 세 곳. 값은 우리가 정한 값(lib/look/leftover-look.json), 참고 앱 실측이 아니다.
 *   색 · 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — L0 이 같은 값인지 본다.
 *   L0 값 표              우리가 정한 값이라고 적혀 있고 남은 화면 맞추기(rest-v2) · 틀(frame-v2)과 같은 색 체계
 *   L1 홈페이지 편집 화면   화면 뿌리에 강조 · 채움 값 · 어두운 화면 덮개
 *   L2 흰 바탕            회색 작업판(--app-raised 바탕) 대신 흰 바탕
 *   L3 가는 선 카드        카드 · 떠 있는 단추 · 메뉴는 가는 선 테두리, 그림자 없음(파일 전체에 번지는 그림자가 없다)
 *   L4 납작한 검정 단추    [직접 고치기] 큰 단추 · 킷의 주 단추 — 검정/브랜드색 채움 대신 검정 채움 · 그림자 없음. 다음 단계는 테만(채운 단추는 한 화면에 하나)
 *   L5 고르는 칩 없음      색 · 디자인 · 연락 방법을 고르던 칩 줄이 없다(2026-12-28 사장님 "색상은 왜 선택하며, 2줄까지왜이어지며") — 고를 것은 고르기 칸으로
 *   L6 안내 띠            단순 안내 = 옅은 기운 · 주의/오류(저장 막힘 · 횟수 모자람) = 주의 색 그대로
 *   L7 고정 색 없음        #hex · rgb() 를 직접 적지 않는다(편집 도구 모양 파일 포함)
 *   L8 손님 홈페이지       미리보기 안의 손님 홈페이지(.bw-* · 블록)는 건드리지 않는다
 *   L9 볼 수 없는 홈페이지  /launch 안내 = 사장님 도메인 안내와 같은 컴포넌트 하나(같은 모양 · 같은 글 · 같은 주소) · 나가는 길 하나 · 로고 · '내 사업 보기' 없음
 *   L10 PC 바깥 바탕       늘 밝은 공개 문서(약관 · 계좌이체 안내 · 계정 삭제)는 틀 바깥이 앱 화면(라이트)과 같은 밝은 바탕 · 첫 화면 등 다른 화면은 그대로
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
function decl(css: string, selector: string): Record<string, string> {
  const plain = bare(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of plain.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (!sel.split(",").map((item) => item.trim()).includes(selector)) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const L = JSON.parse(text("lib/look/leftover-look.json"));
const REST = JSON.parse(text("lib/look/rest-v2.json")), FRAME = JSON.parse(text("lib/look/frame-v2.json"));
const E = JSON.parse(text("lib/look/editorial.json"));
const H = L.homepage;
const DARK = ':global(html[data-app-theme="dark"])';
const FIXED = /#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b(?!-)/i;
const PAGE = "app/plan/homepage/page.module.css", MENU = "app/plan/homepage/PublishedMenu.module.css", KIT = H.kit.file as string, SCREEN = "app/plan/homepage/HomepageScreen.tsx";
const bg = (rule: Record<string, string>) => rule.background ?? rule["background-color"];
const noShadow = (rule: Record<string, string>, what: string) => assert.ok(!("box-shadow" in rule) || rule["box-shadow"] === L.button.shadow, `${what}: 그림자 없음`);

rule("L0 값 표 — 우리가 정한 값이라고 적혀 있고 남은 화면 맞추기 · 틀과 같은 색 체계", () => {
  assert.match(L._, /사장님 2026-12-17\(남은 화면 맞추기\)이 정한 우리 값이다\. 참고 앱을 잰 값이 아니다/);
  assert.equal(L.tintValue, REST.tint); assert.equal(L.accentValue, REST.accentValue); assert.equal(L.fillValue, REST.fillValue); assert.equal(L.fillDark, REST.fillDark);
  assert.equal(L.onFillValue, REST.onFillValue); assert.equal(L.onFillDark, REST.onFillDark); assert.equal(L.hair, REST.hair); assert.equal(L.ring, REST.ring);
  assert.equal(L.button.radius, REST.button.radius); assert.equal(L.button.shadow, REST.button.shadow); assert.equal(L.button.weight, REST.flat.weight);
  assert.ok(JSON.stringify(FRAME).includes(L.fillValue), "틀(frame-v2)의 채움과 같은 값");
  assert.equal(L.fillValue, E.button.fill, "새 모양 채움"); assert.equal(L.fillDark, E.button.fill, "어두운 화면도 같은 채움 토큰(밝아진다)"); for (const key of ["onFill", "onFillValue", "onFillDark"]) assert.equal(L[key], E.button.onFill, `${key} = 새 모양 채움 위 글`);
  assert.equal(L.button.radius, E.button.radius, "새 모양 단추 모서리"); assert.equal(L.button.shadow, E.button.shadow); assert.equal(L.hair, E.row.line);
});

rule("L1 홈페이지 편집 화면 — 화면 뿌리에 강조 · 채움 값 · 어두운 화면 덮개", () => {
  const css = text(PAGE), light = decl(css, ".page"), dark = decl(css, `${DARK} .page`);
  assert.equal(light["--left-accent"], L.accentValue); assert.equal(light["--left-fill"], L.fillValue); assert.equal(light["--left-fill-hover"], L.fillHoverValue);
  assert.equal(light["--left-on-fill"], L.onFillValue); assert.equal(light["--left-tint"], L.tintValue);
  assert.equal(dark["--left-accent"], L.accentDark); assert.equal(dark["--left-fill"], L.fillDark); assert.equal(dark["--left-fill-hover"], L.fillHoverDark); assert.equal(dark["--left-on-fill"], L.onFillDark);
  // 메뉴는 화면 밖(portal)에 그려져 값을 직접 든다
  const menu = decl(text(MENU), H.menu);
  assert.equal(bg(menu), L.white); assert.equal(menu.border, L.hair); noShadow(menu, "공개됨 메뉴");
});

rule("L2 흰 바탕 — 회색 작업판 대신 흰 바탕", () => {
  const css = text(PAGE);
  for (const [source, list] of [[css, H.whitePanels], [text(KIT), H.kit.whitePanels]] as Array<[string, string[]]>) for (const selector of list) assert.equal(bg(decl(source, selector)), L.white, `${selector}: 흰 바탕`);
  // 판 · 카드 바탕으로 회색 토큰을 쓰는 규칙이 남아 있지 않다(누르는 줄의 :hover 만 예외)
  for (const [, sel, inner] of `${bare(css)}${bare(text(KIT))}`.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (!/background(?:-color)?\s*:\s*[^;]*var\(--app-raised\)/.test(inner)) continue;
    assert.match(sel, /:hover|:focus-visible/, `${sel.trim()}: 회색 바탕(--app-raised)은 누르는 줄의 :hover 에만`);
  }
});

rule("L3 가는 선 카드 — 가는 선 테두리 · 그림자 없음", () => {
  const css = text(PAGE);
  for (const [source, list] of [[css, H.hairCards], [text(KIT), H.kit.hairCards]] as Array<[string, string[]]>) for (const selector of list) { const card = decl(source, selector); assert.equal(card.border, L.hair, `${selector}: 가는 선`); noShadow(card, selector); }
  // 단추만 있는 줄은 상자로 감싸지 않는다 — 예시 홈페이지에 이름 셋 · 상자 둘이 겹쳤다(2026-12-29 화면 점검)
  for (const selector of H.bareRows as string[]) { const row = decl(css, selector); for (const key of ["background", "border", "border-radius", "box-shadow", "padding"]) assert.ok(!(key in row), `${selector}: 상자가 아니다(${key})`); }
  assert.ok(!/content:\s*"미리보기"/.test(css), "미리보기 위에 이름을 또 적지 않는다");
  // 접는 줄은 카드가 아니라 가는 선 하나로 나눈 줄 — 바탕 · 모서리 · 그림자가 없다
  for (const selector of H.kit.hairRows as string[]) { const row = decl(text(KIT), selector); assert.equal(row["border-bottom"], L.hair, `${selector}: 가는 선`); for (const key of ["background", "border", "border-radius", "box-shadow"]) assert.ok(!(key in row), `${selector}: 상자가 아니다(${key})`); }
  // 파일 전체 — 번지는 그림자가 없다(없음 · 한 줄 테 · 고른 것의 강조색 테만)
  for (const path of [PAGE, MENU, KIT]) for (const [, value] of bare(text(path)).matchAll(/box-shadow\s*:\s*([^;}]+)/g)) {
    const shadow = value.trim();
    assert.ok(shadow === L.button.shadow || shadow === L.ring || /^(?:inset )?0 0 0 \S+ var\(--[a-z-]+\)$/.test(shadow), `${path}: 번지는 그림자 '${shadow}'`);
  }
});

rule("L4 납작한 검정 단추 — 큰 단추 · 킷의 주 단추 · 다음 단계는 테만", () => {
  const css = text(PAGE);
  for (const selector of H.flatButtons as string[]) {
    const button = decl(css, selector);
    assert.equal(bg(button), L.fill, `${selector}: 검정 채움`); assert.equal(button.color, L.onFill, `${selector}: 채움 위 글`);
    assert.equal(button["border-radius"], L.button.radius, `${selector}: 모서리`); assert.equal(button["font-weight"], L.button.weight, `${selector}: 굵기`); noShadow(button, selector);
    assert.ok(!/gradient/.test(bg(button)), `${selector}: 그라데이션 없음`);
  }
  /* 다음 단계 — 머리의 채운 단추와 한 화면에 있으니 테만 */
  for (const selector of H.lineLinks.list as string[]) {
    const link = decl(css, selector);
    assert.equal(link.border, H.lineLinks.border, `${selector}: 테만`); assert.equal(bg(link), L.white, `${selector}: 채우지 않는다`);
    assert.equal(link["border-radius"], L.button.radius, `${selector}: 모서리`); assert.equal(link["font-weight"], L.button.weight, `${selector}: 굵기`); noShadow(link, selector);
  }
  /* 편집 도구 — 채운 단추는 공개 하나, 고치기 · 저장은 테만 있는 단추(채운 단추는 한 화면에 하나, lib/look/tidy.json) */
  const kit = text(KIT), main = { ...decl(kit, H.kit.flatButton.base), ...decl(kit, H.kit.flatButton.on) };
  assert.equal(bg(main), L.fillValue, "공개 단추: 검정 채움"); assert.equal(main.color, L.onFillValue, "공개 단추: 채움 위 글"); assert.equal(main["border-radius"], L.button.radius, "공개 단추: 모서리"); noShadow(main, "공개 단추");
  for (const selector of H.kit.lineButtons as string[]) { const line = decl(kit, selector); assert.equal(line.border, H.kit.lineButton, `${selector}: 테만 있는 단추`); assert.equal(bg(line), L.white, `${selector}: 채우지 않는다`); assert.equal(line["border-radius"], L.button.radius, `${selector}: 모서리`); noShadow(line, selector); }
  assert.equal(bg(decl(css, ".dot")), L.accent, "만드는 중 점: 강조색");
  // 틀 안의 공통 주 단추(AppButton primary)는 틀(AppChrome [data-frame])이 납작한 검정으로 그린다 — 이 화면이 그 틀 안에 있다
  const screen = text(SCREEN);
  assert.match(screen, /<BusinessAppChrome title=\{sample \? `홈페이지 \$\{tr\("sample\.mark"\)\}` : "홈페이지"\}/, "예시 표시는 머리글 옆에 — 아래에 이름 상자를 따로 두지 않는다");
  const chrome = decl(text("app/plan/AppChrome.module.css"), ".surface[data-frame] :global([data-variant=primary][data-size])");
  assert.equal(chrome["border-radius"], L.button.radius); assert.equal(chrome["box-shadow"], L.button.shadow); assert.equal(chrome["font-weight"], L.button.weight); assert.equal(chrome.color, L.onFill, "틀 안 주 단추: 채움 위 글");
});

rule("L5 고르는 칩 없음 — 색 · 디자인 · 보기 · 연락 방법을 고르던 칩 줄이 없다", () => {
  const panel = text("components/homepage-kit-panel.tsx");
  for (const name of H.kit.gone as string[]) for (const [path, source] of [["패널", panel], [KIT, text(KIT)], [PAGE, text(PAGE)], ["globals.css", text("app/globals.css")]] as const) assert.ok(!new RegExp(`\\b${name}(?![\\w-])`).test(bare(source)), `${path}: ${name} 이 남아 있다`);
  assert.match(panel, /<Select[^>]*value=\{contact\.method\}/, "연락 방법은 고르기 칸 하나");
});

rule("L6 안내 띠 — 단순 안내 = 옅은 기운 · 주의/오류 = 주의 색 그대로", () => {
  const css = text(PAGE), screen = text(SCREEN);
  for (const selector of H.tintNotes as string[]) { const note = decl(css, selector); assert.equal(bg(note), L.tint, `${selector}: 옅은 기운`); noShadow(note, selector); }
  const note = decl(css, ".aiFillNotice"); assert.equal(note.color, "var(--ui-ink)"); assert.equal(note.border, "0", "띠에 테두리 없음");
  const warn = decl(css, H.warn.selector); assert.equal(bg(warn), H.warn.background); assert.equal(warn.color, H.warn.color);
  // 띠 일곱 — 이름 묻기 · AI 채우기 다시 · AI 예시 사진 안내 · AI 사진 만들기(AI 사진 0장) · AI 사진 권하기(단순 안내)는 표시 없음, 저장 막힘(role=alert) · 횟수 모자람은 주의
  const notices = [...screen.matchAll(/<(?:div|p) className=\{styles\.aiFillNotice\}([^>]*)>/g)].map((match) => match[1]);
  assert.equal(notices.length, H.notices.all, "안내 띠 수");
  assert.equal(notices.filter((attrs) => /data-tone="warn"/.test(attrs)).length, H.notices.warn, "주의 띠 수");
  for (const attrs of notices) if (/role="alert"/.test(attrs)) assert.match(attrs, /data-tone="warn"/, "오류(role=alert) 띠는 주의 색");
  assert.match(screen, /<p className=\{styles\.aiFillNotice\} role="status" data-tone="warn">\s*<span>\{?[^<]*<\/span>\s*<AppButton variant="primary" size="small" type="button" onClick=\{\(\) => go\(tokenPayHref\)\}>/, "횟수 모자람 띠는 주의 색");
  assert.match(screen, /<div className=\{styles\.aiFillNotice\} role="status" data-name-ask>/, "이름 묻기는 단순 안내(옅은 기운)");
  assert.match(screen, /<p className=\{styles\.aiFillNotice\} role="status" data-ai-photos>/, "AI 예시 사진 안내는 단순 안내(옅은 기운)");
  assert.match(screen, /<p className=\{styles\.aiFillNotice\} role="status" data-ai-photos-make>/, "AI 사진 만들기(AI 사진이 한 장도 없을 때)는 단순 안내(옅은 기운)");
  assert.match(screen, /<p className=\{styles\.aiFillNotice\} role="status" data-ai-photos-offer>/, "AI 사진 권하기(구글 전송 동의 전)는 단순 안내(옅은 기운)");
  // 킷의 연락처 경고는 주의 색 그대로(덮지 않는다)
  assert.ok(!/hk-contact-warn|hk-expert-done|hk-url-dirty/.test(bare(css)), "킷의 주의 · 완료 표시는 덮지 않는다");
});

rule("L7 고정 색 없음 — #hex · rgb() 를 직접 적지 않는다", () => {
  for (const path of [PAGE, MENU, KIT]) { /* 가림막(mask)의 #000 은 보이는 색이 아니라 투명도다 */ const hit = bare(text(path)).replace(/(?:-webkit-)?mask-image\s*:[^;}]*/g, "").match(FIXED); assert.ok(!hit, `${path}: 고정 색 '${hit?.[0]}'`); }
});

rule("L8 손님 홈페이지 — 미리보기 안의 손님 홈페이지는 건드리지 않는다", () => {
  const css = bare(text(PAGE)), kit = bare(text(KIT)), screen = text(SCREEN);
  assert.ok(!/\.bw-|\.lb-|\[data-landing/.test(css), "손님 홈페이지 부품(.bw-* 등)을 꾸미는 규칙이 없다");
  // 편집 도구 파일은 미리보기 안에서 두 가지만 — 누르지 못하게, 머리줄이 함께 올라가게(색 · 글자 · 크기는 건드리지 않는다)
  const inside = [...kit.matchAll(/([^{}]*\.bw-[^{}]*)\{([^}]*)\}/g)].flatMap(([, , inner]) => inner.split(";").map((part) => part.split(":")[0].trim()).filter(Boolean));
  assert.deepEqual([...new Set(inside)].sort(), ["pointer-events", "position", "top"], "손님 홈페이지 모양을 바꾸는 규칙이 있다");
  assert.equal((screen.match(/<LandingBlocksRenderer data=/g) ?? []).length >= 2, true, "미리보기는 손님 홈페이지 렌더러 그대로");
  // 컴퓨터 모양 미리보기 · 결제 전 보기의 바탕(손님 홈페이지 바탕)은 그대로
  assert.equal(bg(decl(text(PAGE), ".page[data-studio-pro] :global(.hk-preview-body)")), "var(--app-surface)");
  assert.equal(bg(decl(text(PAGE), ".proPreview")), "var(--app-surface)");
});

rule("L9 볼 수 없는 홈페이지 — /launch 안내 = 사장님 도메인 안내와 같은 컴포넌트 하나 · 나가는 길 하나", () => {
  const launch = text("app/launch/[slug]/not-found.tsx"), code = launch.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  assert.equal(code, `export { default } from "${L.missing.shared}";`, "/launch 안내는 같은 컴포넌트를 그대로 내보낸다");
  const view = text("app/customer-site/not-found.tsx"), body = view.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(body.includes(`const HOMEPAGE_MISSING_EXIT = "${L.missing.exit}";`), "나가는 주소");
  for (const key of L.missing.keys as Array<keyof typeof ko>) { assert.ok(body.includes(`t("ko", "${key}")`), `${key}: 열쇠로 읽는다`); assert.ok(ko[key]?.trim(), `${key}: 글이 있다`); }
  assert.ok(!/[ㄱ-힣]/.test(body), "한글을 직접 적지 않는다");
  // 막다른 화면이 아니다 — 나가는 길 하나(오늘창업 첫 화면). 사장님용 로고 · '내 사업 보기'는 없다
  assert.equal((body.match(/href=/g) ?? []).length, 1, "누를 곳은 하나"); assert.match(body, /<AppButton variant="primary" as="a" href=\{HOMEPAGE_MISSING_EXIT\}>/);
  assert.ok(!/<img|<Image|brand|\/plan/.test(body), "로고 · '내 사업 보기' 없음");
  assert.ok(!/from "\.\.\/not-found\.module\.css"|from "\.\.\/\.\.\/not-found\.module\.css"/.test(view + launch), "전체 404 의 옛 모양(흰 테두리 단추)을 쓰지 않는다");
  assert.match(text("app/launch/[slug]/page.tsx"), /notFound\(\)/); assert.match(text("app/customer-site/page.tsx"), /if \(!published\) notFound\(\);/);
  assert.ok(text("app/not-found.module.css").includes(".secondary"), "전체 404 의 모양 파일은 그대로 있다(다른 화면이 쓴다)");
});

rule("L10 PC 바깥 바탕 — 늘 밝은 공개 문서는 앱 화면(라이트)과 같은 바깥 바탕 · 다른 화면은 그대로", () => {
  const LIGHT = (phoneFrame as Record<string, unknown>).PHONE_FRAME_LIGHT;
  assert.equal(typeof LIGHT, "string", "늘 밝은 화면의 주소 규칙(PHONE_FRAME_LIGHT)이 있다");
  const light = new RegExp(LIGHT as string), path = (href: string) => new URL(href, "https://oneulstart.com").pathname;
  for (const href of L.shell.light as string[]) assert.ok(light.test(path(href)), `${href}: 늘 밝은 화면`);
  for (const href of L.shell.untouched as string[]) assert.ok(!light.test(path(href)), `${href}: 그대로(바깥 바탕을 정하지 않는다)`);
  const script = phoneFrame.PHONE_FRAME_BOOT_SCRIPT;
  assert.ok(script.includes(JSON.stringify(LIGHT)), "틀 스크립트가 그 규칙을 쓴다");
  assert.ok(script.includes(`#phone-shell{position:fixed;inset:0;display:grid;place-items:center;background:${L.shell.paper}}`), "밝은 바깥 바탕은 앱 화면과 같은 값(--paper)");
  // 약관 문서 · 계좌이체 안내는 어두운 화면 표식을 붙이지 않는 늘 밝은 화면이다
  const globals = text("app/globals.css");
  assert.match(globals, /\.platform-legal-page \{ min-height: 100vh; background: var\(--ui-card\); \}/); assert.match(globals, /\.manual-payment-page \{[^}]*background: var\(--ui-card\)/);
  for (const page of ["app/terms/page.tsx", "app/privacy/page.tsx", "app/refund/page.tsx", "app/business-info/page.tsx", "app/ai-notice/page.tsx", "app/account-deletion/page.tsx"]) assert.match(text(page), /platform-legal-page|PlatformLegalPage/, `${page}: 약관 문서 틀`);
});

if (failed) { console.log(`\nrule-leftover-look: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-leftover-look: 규칙 모두 통과");
