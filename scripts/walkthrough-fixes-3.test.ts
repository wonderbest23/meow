/*
 * 손님 여정 3회차(가짜 AI 미리보기, 2026-11-30) 고친 것을 지킨다.
 * 0) 결제한 손님이 edit=facts 주소로 와도 값 고치기(답 바꿔 다시 쓰기)가 열리지 않는다 — 결제 여부를 모를 땐 켜지 않고, 결제됨이면 글자 편집기로.
 *    서버가 거절하면 값 고치기 창 안에 이유 한 줄.
 * 1~9) 디자인 점검 순위 9개.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { factEditAllowed, factEntryMode, type FactEditGateInput } from "../lib/plan-builder/fact-edit-gate";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let passed = 0;
const ok = (fn: () => void) => { fn(); passed += 1; };
const base: FactEditGateInput = { hasCoach: true, hasPlan: true, sample: false, paid: false, accessPending: false, accessError: false };

// 0-1 결제 여부를 모르는 동안(불러오는 중 · 실패)에는 값 고치기를 켜지 않고, edit=facts 주소는 기다린다
ok(() => {
  assert.equal(factEditAllowed({ ...base, accessPending: true }), false);
  assert.equal(factEditAllowed({ ...base, accessError: true }), false);
  assert.equal(factEntryMode({ ...base, accessPending: true }), "wait");
});
// 0-2 결제 확인 뒤: 값 고치기 꺼짐, edit=facts 는 글자 편집기로. 결제 전이면 값 고치기
ok(() => {
  assert.equal(factEditAllowed({ ...base, paid: true }), false);
  assert.equal(factEntryMode({ ...base, paid: true }), "text");
  assert.equal(factEditAllowed(base), true);
  assert.equal(factEntryMode(base), "facts");
  assert.equal(factEntryMode({ ...base, sample: true }), "none");
  assert.equal(factEntryMode({ ...base, accessError: true }), "none");
});
// 0-3 화면이 그 규칙을 쓰고, 결제됨이 확인되면 열린 값 고치기를 닫는다
ok(() => {
  const ws = read("app/plan/document/DocumentWorkspace.tsx");
  assert.match(ws, /const factEditable = factEditAllowed\(factGate\);/);
  assert.match(ws, /accessPending: !!props\.accessPending/);
  assert.match(ws, /if \(factEntry === "facts"\) setFactMode\(true\); else setEditing\(true\);/);
  assert.match(ws, /if \(!factEditable && factMode\) \{ setFactMode\(false\); setFactPick\(null\); \}/);
  assert.doesNotMatch(ws, /const factEditable = !!coachHref && !!planId && !isSample && !props\.paid;/, "예전 규칙(결제 여부를 모를 때 켜짐)이 돌아오지 않는다");
});
// 0-4 서버가 거절하면(paid_locked 등) 값 고치기 창 안에 이유 한 줄
ok(() => {
  const fact = read("app/plan/document/FactEdit.tsx");
  const popover = fact.slice(fact.indexOf("data-fact-popover>"));
  assert.match(popover, /\{edit\.error && <p className=\{styles\.factError\} role="alert" data-fact-popover-error>\{edit\.error\.message\}/);
  assert.match(fact, /data\?\.code === "paid_locked" \|\| data\?\.code === "rewrite_closed"\)\) \{ setError\(/);
});
// 1 계획서를 쓴 사업 요약: '대화로 수정하기' 대신 '계획서 보기', 태블릿·PC 에서 글자 너비
ok(() => {
  const bw = read("app/plan/workspace/BusinessWorkspace.tsx");
  assert.match(bw, /\{written \? <AppButton variant="primary" className=\{styles\.primary\} onClick=\{openDocument\}>계획서 보기/);
  // 대화로 가는 길은 한 화면에 하나 — 본문에 대화 단추가 있는 화면(요약 · 계획서)에는 위 '대화 이어가기'를 두지 않는다(2026-12-29 화면 점검)
  assert.match(bw, /action=\{view === "operations" \|\| view === "documents" \|\| \(view === "summary" && !\(hub\.coach && written\)\) \? undefined : hub\.coach/);
  assert.match(read("app/plan/BusinessHub.module.css"), /@media \(min-width:600px\) \{ \.section > \.primary, \.section > \.secondary \{ width:var\(--app-state-button\);/);
});
// 2 휴대폰 설정은 내 설정 하나(2026-12-29) — PC 메뉴에 있는 줄은 그대로
ok(() => {
  assert.match(read("app/plan/settings/page.tsx"), /redirect\(settingsHome\(/);
  const menu = read("app/plan/SettingsMenu.tsx");
  for (const label of ["결제 내역", "알림 설정", "고객센터", "약관·정책"]) assert.match(menu, new RegExp(`label: "${label}"`));
});
// 3 결제 화면 맨 위에 경고 그림(!)이 뜨지 않는다 — 2026-12-28 부터 그림 없이 이름 · 값이 맨 위(lib/look/tidy.json)
ok(() => {
  const pay = read("app/plan/pay/PlanCheckout.tsx");
  assert.doesNotMatch(pay, /\{blocked \? <AlertCircle/);
  assert.match(pay, /<section className=\{styles\.summary\}>\s*<h1 className=\{styles\.heading\}>\{copy\.title\}<\/h1>\s*\{!inApp && <p className=\{styles\.price\}>/);
});
// 4 내 계정 카드 안 빈 칸은 작은 공통 빈 상태(결제 내역은 2026-12-28 에 빈 상자 대신 한 줄 — rule-sub-v2-account A2)
ok(() => {
  assert.equal((read("app/plan/me/page.tsx").match(/<EmptyState [^>]*size="compact"/g) ?? []).length, 1);
  assert.match(read("app/plan/BusinessEmptyState.module.css"), /\.root\[data-size=compact\] \.title\[data-empty-part\]\[data-empty-part\] \{ color:var\(--app-muted\); font-size:\.9375rem; font-weight:500; \}/);
});
// 5 계좌이체 확인 실패: 단추 한 줄 같은 모양, 주문번호 없으면 로그인 단추 없음
ok(() => {
  const page = read("app/payment/transfer/page.tsx");
  assert.match(page, /<div className="manual-payment-actions">\{orderId && <Link[^>]*>로그인하기<ChevronRight \/><\/Link>\}<Link href="\/">홈으로<ChevronRight \/><\/Link><\/div>/);
});
// 6 볼 수 없는 공개 홈페이지에도 갈 곳 하나
// (2026-12-17 남은 화면 맞추기) /launch 안내는 사장님 도메인 안내(app/customer-site/not-found.tsx)와 같은 컴포넌트 하나를 쓴다 — 갈 곳 하나는 그 컴포넌트에서 본다
ok(() => {
  assert.match(read("app/launch/[slug]/not-found.tsx"), /^export \{ default \} from "\.\.\/\.\.\/customer-site\/not-found";$/m);
  const shared = read("app/customer-site/not-found.tsx");
  assert.match(shared, /<div className=\{styles\.actions\}><AppButton variant="primary" as="a" href=\{HOMEPAGE_MISSING_EXIT\}>\{t\("ko", "site\.missing\.home"\)\}<ChevronRight/);
  assert.match(shared, /const HOMEPAGE_MISSING_EXIT = "https:\/\/oneulstart\.com\/";/);
  assert.equal((shared.match(/href=/g) ?? []).length, 1);
});
// 7 '사업계획서 만들기'는 휴대폰에서만 줄 너비
ok(() => {
  const css = read("app/plan/chat/intake.module.css");
  assert.match(css, /@media \(max-width: 599px\) \{ \.resultAction \{ justify-items: stretch; \} \.resultAction > \.primaryButton \{ width: 100%; \}/);
  assert.doesNotMatch(css, /@media \(max-width: 900px\) \{ \.resultAction/);
});
// 8 법률 휴대폰 탭 줄은 감싼다(옆으로 밀기 · 스크롤 막대 없음)
ok(() => {
  assert.match(read("app/globals.css"), /\.platform-legal-layout > aside nav \{ display: flex; flex-wrap: wrap; width: auto; overflow: visible; gap: 0 16px; \}/);
  assert.equal(existsSync(new URL("../components/legal-tab-scroll.tsx", import.meta.url)), false);
});
// 9 상담 단추는 모든 화면에서 아래로 읽는 동안 비켜 선다(휴대폰)
ok(() => {
  const launcher = read("components/support-chat-launcher.tsx");
  assert.match(launcher, /export function SupportChatLauncher\(\) \{\n  useSupportTuck\(\);/);
  assert.match(launcher, /matchMedia\("\(max-width: 640px\)"\)/);
  assert.doesNotMatch(read("components/home-prompt-hero.tsx"), /data-support-tucked", ""/, "홈만의 따로 규칙이 남지 않는다");
  assert.match(read("app/globals.css"), /@media \(max-width: 640px\) \{\n  \.support-chat-widget:not\(\.open\) \{ transition/);
});

console.log(`walkthrough fixes 3: ${passed} ok`);
