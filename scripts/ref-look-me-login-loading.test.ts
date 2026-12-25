import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 내 계정 · 로그인 · 불러오는 중 — 참고 앱 모양 한 벌(2026-12-06).
 * 숫자는 여기 적지 않고 lib/measured/registry.json(account/* 실측 · login/* · loading/* 앱 코드)에서 읽는다.
 * 규칙: ① 불러오는 중은 화면마다 따로 그리지 않고 점 셋 궤도(Orbit) 하나, 못 불러옴은 한 줄 + 검정 알약(ScreenFail) 하나
 *       ② 로그인이 필요한 화면은 같은 한 벌(TalkLoginGate) ③ 내 계정은 하위 화면 틀(SubScreen) + 흰 카드 줄 — 결제 · 환불 · 탈퇴 동작은 그대로
 *       ④ 로그인 SNS 는 폭 가득 네모 단추(모서리는 2026-12-25 새 모양) — 동의 문장 · 서버 길 그대로
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const uncomment = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const num = (id: string) => { const value = mv(id); assert.equal(typeof value, "number", `${id}: 숫자가 아니다`); return value as number; };
const remOf = (value: number) => `${String(+(value / 16).toFixed(4)).replace(/^0\./, ".")}rem`;
const esc = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rule = (css: string, selector: string) => {
  const at = css.search(new RegExp(`(?:^|\\n)${esc(selector)} \\{`));
  assert.ok(at >= 0, `'${selector}' 규칙이 없다`);
  return css.slice(at, css.indexOf("}", at) + 1);
};
const alphaOf = (color: string) => Number(/(?:,|\/)\s*([\d.]+)\s*\)$/.exec(color)?.[1]);

// 1) 불러오는 중 · 못 불러옴
const state = uncomment(read("components/screen-state.module.css"));
const dot = rule(state, ".orbit i");
assert.match(dot, new RegExp(`width: ${num("loading/dot.size")}px; height: ${num("loading/dot.size")}px;`), "점 지름");
assert.match(dot, new RegExp(`animation: orbitDot ${num("loading/orbit.duration")}s linear infinite`), "한 바퀴 시간 · 일정한 속도");
const phases = mv("loading/orbit.phases") as number[];
for (const [index, phase] of phases.slice(1).entries()) {
  const delay = (phase * num("loading/orbit.duration")).toFixed(4).replace(/^0\./, ".").replace(/0+$/, "");
  assert.match(state, new RegExp(`\\.orbit i:nth-child\\(${index + 2}\\) \\{ animation-delay: -${esc(delay)}s; \\}`), `점 ${index + 2} 출발 자리`);
}
const back = +(1 - num("loading/orbit.depth")).toFixed(2), front = +(1 + num("loading/orbit.depth")).toFixed(2);
assert.match(state, new RegExp(`0% \\{ transform: translate\\(0, -${num("loading/orbit.ry")}px\\) scale\\(${String(back).replace(/^0\./, ".")}\\); \\}`), "맨 위(뒤)에서 작아진다");
assert.match(state, new RegExp(`50% \\{ transform: translate\\(0, ${num("loading/orbit.ry")}px\\) scale\\(${front}\\); \\}`), "맨 아래(앞)에서 커진다");
assert.match(state, new RegExp(`25% \\{ transform: translate\\(-${num("loading/orbit.rx")}px, 0\\) scale\\(1\\); \\}`), "가로 반지름");
assert.equal(mv("loading/orbit.reduceMotion"), "freeze");
assert.match(state, /@media \(prefers-reduced-motion: reduce\) \{\s*\.orbit i \{ animation: none;/, "움직임 줄이기면 멈춘다");
assert.match(rule(state, ".fail"), new RegExp(`gap: ${num("loading/fail.gap")}px;`), "못 불러옴 줄 → 단추 사이");
assert.match(rule(state, ".fail p"), new RegExp(`font-size: ${esc(remOf(num("loading/fail.text")))};`), "못 불러옴 한 줄 크기");
assert.match(rule(state, ".retry"), new RegExp(`height: ${num("loading/fail.button")}px; padding: 0 ${num("loading/fail.buttonSide")}px;`), "다시 시도 알약");
const planLoading = read("app/plan/PlanLoading.tsx");
assert.match(planLoading, /<Orbit label=\{note\} \/>/, "공용 불러오는 중이 점 셋 궤도를 쓴다");
assert.match(planLoading, /<ScreenFail line=/, "늦어지면 못 불러옴 한 벌");
assert.doesNotMatch(uncomment(read("app/plan/PlanLoading.module.css")), /\.ring\b/, "예전 도는 고리가 남았다");

// 2) 로그인이 필요한 화면 — 한 벌
assert.match(read("app/plan/PlanGate.tsx"), /if \(reason === "login_required"\) return <TalkLoginGate line=\{SIDE_LOGIN_LINE\} next=\{backTo\} \/>;/, "PlanGate 로그인 갈래가 같은 한 벌이 아니다");
assert.match(read("components/talk-side-screen.tsx"), /<TalkLoginGate line=\{SIDE_LOGIN_LINE\}/, "옆 화면 로그인 안내가 같은 한 줄이 아니다");
assert.match(read("app/plan/me/page.tsx"), /<TalkLoginGate line=\{SIDE_LOGIN_LINE\} next="\/plan\/me" \/>/, "내 계정 로그인 안내");

// 3) 내 계정 — 하위 화면 틀 + 흰 카드 줄
const me = read("app/plan/me/page.tsx");
// 바탕은 2차 시안(사장님 2026-12-16 — 우리가 정한 값 lib/look/sub-v2-account.json, 규칙 시험 scripts/rule-sub-v2-account.test.ts)에서 흰색으로 바뀌었다. 틀(하위 화면) · 줄 안쪽 실측 값은 그대로
const meTone = String(JSON.parse(read("lib/look/sub-v2-account.json")).me.tone);
assert.match(me, new RegExp(`<SubScreen id="me" title=\\{ME_TITLE\\} tone="${meTone}">`), "내 계정이 하위 화면 틀이 아니다");
assert.doesNotMatch(uncomment(read("app/plan/me/layout.tsx")), /AppFrame/, "예전 설정 틀이 남았다");
for (const id of ["me-info", "me-business", "me-payments", "me-consents", "me-danger"]) assert.match(me, new RegExp(`id="${id}"`), `#${id} 자리가 없다`);
assert.match(me, /<LogoutRow look="plain" \/>/, "로그아웃은 카드 밖 글자 줄");
assert.match(me, /<DeleteAccountRow email=\{[^}]+\} look="plain" \/>/, "회원 탈퇴는 카드 밖 빨간 글자 줄");
const meCss = uncomment(read("app/plan/me/PlanMe.module.css"));
assert.match(rule(meCss, ".card"), /border-radius: var\(--ui-r\);/, "카드 모서리 = 새 모양");
const row = rule(meCss, ".row");
assert.match(row, new RegExp(`min-height: ${esc(remOf(num("account/row.height")))};`), "줄 높이");
assert.match(row, new RegExp(`padding: [^;]* ${esc(remOf(num("account/row.inset")))};`), "줄 글 왼쪽 안쪽");
assert.match(rule(meCss, ".rowWrap + .rowWrap::before"), new RegExp(`left: ${num("account/row.inset")}px; right: ${num("account/row.inset")}px; height: 1px; background: var\\(--ui-hair\\);`), "구분선 안쪽 양쪽");
assert.match(rule(meCss, ".rowTitle"), new RegExp(`font-size: ${esc(remOf(num("account/row.label")))};`), "줄 이름 크기");
assert.match(rule(meCss, ".rowSub"), new RegExp(`font-size: ${esc(remOf(num("account/switch.sub")))};`), "줄 아래 한 줄 크기");
assert.match(rule(meCss, ".group"), new RegExp(`margin-top: ${esc(remOf(num("account/group.gapFirst")))};`), "카드 사이");
const plainGroup = rule(meCss, ".plainGroup");
assert.match(plainGroup, new RegExp(`gap: ${esc(remOf(num("account/plain.gap")))};`), "글자 줄 사이");
assert.match(plainGroup, new RegExp(`margin-top: ${esc(remOf(num("account/group.gap")))};`), "마지막 카드 → 글자 줄");
assert.match(rule(meCss, ".plainRow"), new RegExp(`min-height: ${esc(remOf(num("account/plain.height")))};`), "글자 줄 높이");
assert.match(rule(meCss, ".plainRow.plainDanger"), /color: var\(--ui-danger-text\);/, "탈퇴 글자 색 토큰");
assert.match(read("components/workspace-theme.module.css"), new RegExp(`--ui-danger-text: ${String(mv("account/plain.dangerColor")).toLowerCase()};`), "탈퇴 글자 색 값");

// 4) 로그인 — 폭 가득 네모 단추 · 동의 문장
const auth = read("components/account-auth-form.tsx");
for (const key of ["kakao", "google", "apple"]) assert.match(auth, new RegExp(`\\{SNS_START_LABEL\\.${key}\\}`), `${key} 단추 글`);
assert.match(auth, /leavePhoneFrame\(`\/api\/auth\/kakao/, "카카오 길 그대로");
assert.match(auth, /nativeLogin\("apple"\)/, "애플 길 그대로");
assert.match(auth, /finishIdTokenLoginRef\.current\("google", response\.credential\)/, "구글 길 그대로");
assert.match(auth, /SNS로 계속하면 <DocLink href="\/terms"/, "동의 문장 그대로");
const authCss = uncomment(read("components/account-auth-form.module.css"));
const pill = rule(authCss, ".root .form .google,\n.root .form .apple,\n.root .form .kakao");
assert.match(pill, new RegExp(`min-height: ${num("login/button.height")}px;`), "단추 높이(보통 글씨에선 60 그대로)");
assert.doesNotMatch(pill, /(^|[ ;{])height: /, "고정 높이 금지 — 큰 글씨 200%에서 글이 단추 밖으로 넘쳤다(2026-12-07 사이트 점검 A-61)");
assert.match(pill, new RegExp(`gap: ${num("login/button.iconGap")}px;`), "아이콘 → 글");
assert.match(pill, new RegExp(`font-size: ${esc(remOf(num("login/button.label")))}; font-weight: 500;`), "단추 글");
assert.ok(pill.includes(`border-radius: ${E.button.radius};`), "작은 모서리의 네모(새 모양)");
const snsRow = rule(authCss, ".root .form .snsRow");
assert.match(snsRow, new RegExp(`gap: ${num("login/button.gap")}px;`), "단추 사이");
assert.match(snsRow, new RegExp(`max-width: ${num("login/button.width")}px;`), "단추 최대 폭");
assert.match(rule(authCss, ".root .form .snsIcon"), new RegExp(`width: ${num("login/button.icon")}px; height: ${num("login/button.icon")}px;`), "아이콘 칸");
const kakao = /\n\.root \.form \.kakao \{ background:[^}]*\}/.exec(authCss)?.[0] ?? ""; // 묶음 규칙(.google, .apple, .kakao) 다음의 카카오만의 규칙
assert.match(kakao, new RegExp(`background: ${String(mv("login/kakao.background")).toLowerCase()};`), "카카오 바탕");
assert.equal(alphaOf(/color: (rgb\([^)]*\))/.exec(kakao)?.[1] ?? ""), alphaOf(String(mv("login/kakao.label"))), "카카오 글 진하기");
const theme = read("components/workspace-theme.module.css");
assert.match(theme, new RegExp(`--ui-ink: ${String(mv("login/google.background")).toLowerCase()};`), "구글 단추 바탕 = 밝은 화면 글자 색 토큰");
assert.match(theme, new RegExp(`--ui-on-ink: ${String(mv("login/google.label")).toLowerCase()};`), "구글 단추 글 = 그 위 글자 색 토큰");
assert.match(rule(authCss, ".root .form .googlePlaceholder"), /background: var\(--ui-ink\b[^;]*; color: var\(--ui-on-ink\b/, "구글 단추 색 토큰");
assert.match(authCss, /\.root \.form div\.google \{ overflow: hidden; \}/, "공식 버튼이 단추 밖으로 넘치지 않는다");
const note = rule(authCss, ".root .form .note");
assert.match(note, new RegExp(`max-width: ${num("login/button.width")}px; margin: ${num("login/consent.top")}px 0 0;`), "동의 문장 폭 · 위 여백");
assert.match(note, new RegExp(`font-size: ${esc(remOf(num("login/consent.size")))}; line-height: ${esc(remOf(num("login/consent.line")))}; text-align: center;`), "동의 문장 크기 · 행간 · 가운데");
assert.match(read("components/workspace-theme.module.css"), new RegExp(`--ui-legal: rgb\\(0 0 0 / ${esc(String(alphaOf(String(mv("login/consent.color")))).replace(/^0\./, "."))}\\);`), "동의 문장 색");
assert.match(rule(authCss, ".root .form > p.formError"), new RegExp(`font-size: ${esc(remOf(num("login/error.size")))};[^}]*text-align: center;`), "오류 한 줄");

console.log("ref look (me · login · loading): ok");
