import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 로그인 · 회원가입 화면 정리(사장님 2026-12-15: "로그인이 상단에 쏠려 있고 어렵네, 동의 항목도 너무 크고 다 펼쳐져 있어서 이상하네" · 바나나3 시안).
 *  L1  로그인 화면은 간편 로그인(카카오 · 구글 · 애플)이 먼저, 그 아래 '또는 이메일로' 구분선, 그 아래 이메일 칸 — 처음 온 사람이 이메일 칸부터 마주치지 않는다
 *  L2  계정 화면(/account)의 폼은 화면 높이를 채우고 세로 가운데 — 위에 몰리고 아래가 텅 비지 않는다. 팝업(로그인 창)은 그대로
 *  L3  회원가입 동의 목록은 작은 모양(compact) — 결제 · 문의 양식의 목록은 그대로
 *  L4  AI 국외 이전 동의의 요약표(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)는 접어 두고 '자세히 보기'로 편다. 한 줄 안내와 문서 보기(›)는 그대로 보인다
 *  L5  회원가입 · 비밀번호 재설정은 예전 순서 그대로(이메일 칸이 먼저)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const uncomment = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const form = read("components/account-auth-form.tsx");
const css = uncomment(read("components/account-auth-form.module.css"));

/* L1 */
const render = form.slice(form.indexOf("return (\n    /* plan-ui"));
assert.ok(render.length > 0, "폼 그리는 곳을 찾았다");
const snsAt = render.indexOf("{mode === \"login\" && snsSection}");
const groupAt = render.indexOf("<div className={styles.group}");
assert.ok(snsAt > 0 && groupAt > 0 && snsAt < groupAt, "로그인 화면에서 간편 로그인이 이메일 칸보다 먼저 와야 해요");
assert.match(render, /\{mode === "login" && <p className=\{styles\.or\}><span>\{tr\("auth\.orEmail"\)\}<\/span><\/p>\}/, "간편 로그인과 이메일 사이 '또는 이메일로' 구분선");
assert.match(render, /\{mode !== "login" && entry && snsSection\}/, "회원가입 화면은 간편 로그인이 아래에 그대로");
assert.equal((render.match(/snsSection\}/g) ?? []).length, 2, "간편 로그인 칸은 한 화면에 한 번만 그린다");
assert.match(read("lib/i18n/messages/ko.ts"), /"auth\.orEmail": "또는 이메일로",\n  "auth\.aiDetail\.more": "자세히 보기",/, "글은 번역 표에서");
assert.match(css, /\.root \.form \.or \{[^}]*display: flex;[^}]*align-items: center;/, "구분선 모양");
assert.match(css, /\.root \.form \.or::before,\s*\.root \.form \.or::after \{[^}]*flex: 1;[^}]*height: 1px;[^}]*background: var\(--app-line\)/, "구분선 양쪽 선");
assert.match(css, /\.root \.form \.header \+ \.sns \{ margin-top: 0; \}/, "간편 로그인이 맨 위일 때 위 여백은 머리말 여백만");

/* L2 */
const page = read("app/account/page.tsx");
assert.match(page, /<section className=\{`\$\{styles\.auth\} \$\{styles\.authFill\} account-auth-shell`\}>/, "계정 화면의 폼 자리는 화면 높이를 채운다");
const accountCss = uncomment(read("app/account/Account.module.css"));
assert.match(accountCss, /\.authFill \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*justify-content: center;[^}]*min-height: calc\(100dvh - [^)]*\);/, "세로 가운데 · 화면 높이");
for (const dialog of ["components/login-dialog.tsx", "components/login-dialog-host.tsx"]) assert.doesNotMatch(read(dialog), /authFill/, `${dialog}: 팝업은 화면 높이를 채우지 않는다`);

/* L3 */
const consent = read("components/consent-list.tsx");
assert.match(consent, /compact\?: boolean/, "동의 목록에 작은 모양 선택");
assert.match(consent, /className=\{`\$\{styles\.list\} \$\{compact \? styles\.compact : ""\} \$\{className \?\? ""\}`\}/, "작은 모양은 목록 뿌리의 클래스 하나로");
const consentCss = uncomment(read("components/consent-list.module.css"));
const compactText = /\.compact \.text \{([^}]*)\}/.exec(consentCss)?.[1] ?? "";
assert.match(compactText, /font-size: \.875rem;/, "작은 모양 글 14px");
assert.match(consentCss, /\.compact \.check \{[^}]*width: 20px; height: 20px;/, "작은 모양 체크 20px");
assert.match(consentCss, /\.compact \.row \{[^}]*min-height: 44px;/, "작게 해도 누르는 자리는 44px");
assert.match(consentCss, /\.compact \{[^}]*border: 1px solid var\(--consent-divider\);[^}]*border-radius: 12px;/, "작은 모양은 옅은 테두리 상자 하나에");
assert.match(form, /<ConsentList compact className=\{styles\.consentList\}/, "회원가입 동의는 작은 모양");
for (const other of ["app/plan/pay/PlanCheckout.tsx", "components/public-landing-client.tsx", "components/homepage-alert-settings.tsx"]) assert.doesNotMatch(read(other), /<ConsentList compact/, `${other}: 다른 화면 목록은 그대로`);

/* L4 */
assert.match(form, /note: <span data-signup-ai-consent="">\{AI_CONSENT_LEAD\}<\/span>,/, "한 줄 안내는 접지 않는다");
assert.match(form, /detail: <details className=\{styles\.aiDetail\}><summary>\{tr\("auth\.aiDetail\.more"\)\}<\/summary><AiConsentSummary notice=\{transfer\.notice\} look="list" \/><\/details>,/, "요약표는 접어 두고 '자세히 보기'로 편다(같은 요약 부품)");
assert.match(form, /href: transfer\.notice\.policyHref/, "문서 보기(›)는 그대로");
assert.match(css, /\.root \.form \.aiDetail \{ margin: 0 0 8px; \}/, "펼친 요약은 제 들여쓰기만(겹쳐 밀리지 않게)");
assert.match(css, /\.root \.form \.aiDetail > summary \{[^}]*padding-left: 30px;/, "'자세히 보기'는 체크 글과 같은 줄 시작");
assert.match(css, /\.root \.form \.aiDetail > summary:focus-visible \{[^}]*outline: 2px solid/, "키보드 초점이 보인다");
assert.match(css, /\.root \.form \.aiDetail > summary \{[^}]*min-height: 44px;/, "'자세히 보기' 누르는 자리 44px");

/* L5 */
assert.match(render, /\{mode !== "login" && entry && snsSection\}/);
assert.ok(render.indexOf("{mode === \"register\" && <ConsentList") > groupAt, "회원가입: 이메일 칸 → 동의");

console.log("rule-login-calm: ok");
