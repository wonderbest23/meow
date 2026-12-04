import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ACTION_KINDS, ALWAYS_ASK, AUTONOMY_COOKIE, AUTONOMY_DEFAULT, AUTONOMY_LEVELS, MemoryAutonomyStore, autonomyCookieValue, isAutonomyLevel, mustAsk, readAutonomyCookie, saveAutonomy, type ActionKind, type AutonomyLevel } from "../lib/prefs/autonomy";
import { supportChatPhoneHide } from "../components/support-chat-visibility";
import { PRIVACY_FACTS } from "../lib/prefs/privacy";
import { TALK_USAGE_BUCKET, usageSummary, usageWindow, type TalkUsage } from "../lib/prefs/usage";

/*
 * 내 설정(/plan/my)의 규칙 — 순수 함수와 화면 소스로 본다(크롬 없이 PR 마다 돈다).
 *   (a) mustAsk 는 어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제에 true — 단계 값이 틀렸거나 모르는 행동이어도 묻는 쪽으로 간다
 *   (b) 단계가 올라갈수록 묻는 것이 줄어들 뿐, 늘지 않는다(다 물어보기 ⊇ 되돌리기 어려운 것만 ⊇ 최대한 알아서)
 *   (c) 저장 — 계정에 묶인다(같은 기기의 다른 계정 값은 읽히지 않는다) · 틀린 값은 저장되지 않고 기본 단계로 읽힌다
 *   (d) 사용량 — 하루 한도 대비 %와 초기화 시각. 쓴 양을 모르면 %를 지어내지 않는다
 *   (e) 개인정보 · 보안 안내 — 저장소의 실제 구현과 맞는 말만(과장하는 낱말이 없다 · 근거 파일이 있다)
 * 진짜로 눌러 보는 확인(375px 넘침)은 scripts/ui-rules.mjs 의 '내 설정' 장면.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const LEVELS = AUTONOMY_LEVELS.map((level) => level.id);
const KINDS = Object.keys(ACTION_KINDS) as ActionKind[];

// ── (a) 결제 · 송금 · 최종 제출 · 삭제는 언제나 묻는다 ──
{
  assert.deepEqual(LEVELS, ["ask_all", "ask_irreversible", "max_auto"], "세 단계 — 다 물어보기 · 되돌리기 어려운 것만 · 최대한 알아서");
  assert.equal(AUTONOMY_DEFAULT, "ask_irreversible", "기본은 '되돌리기 어려운 것만 묻기'");
  for (const kind of ["pay", "transfer", "submit_final", "delete"] as const) {
    assert.ok(ALWAYS_ASK.includes(kind), `${kind} 는 '언제나 묻는 일' 표에 있다`);
    for (const level of LEVELS) assert.equal(mustAsk(level, kind), true, `${level} · ${kind}: 묻는다`);
    // 단계 값이 틀려도(저장이 깨졌거나 누가 손댔어도) 묻는다
    for (const broken of ["", "MAX_AUTO", "auto", "none", null, undefined, 3, {}, "max_auto "]) assert.equal(mustAsk(broken as AutonomyLevel, kind), true, `틀린 단계(${String(broken)}) · ${kind}: 묻는다`);
  }
  // 본인 인증(로그인 · 인증번호)도 손님 몫이다
  for (const level of LEVELS) assert.equal(mustAsk(level, "auth"), true, `${level} · auth: 묻는다`);
  // 모르는 행동은 묻는 쪽으로
  for (const level of LEVELS) for (const unknown of ["", "wire", "PAY", "erase", null, undefined, 1]) assert.equal(mustAsk(level, unknown as ActionKind), true, `${level} · 모르는 행동(${String(unknown)}): 묻는다`);
  // 틀린 단계는 가장 조심스러운 단계로 본다 — 알아서 하는 일이 하나도 늘지 않는다
  for (const kind of KINDS) assert.equal(mustAsk("nope" as AutonomyLevel, kind), mustAsk("ask_all", kind), `틀린 단계 · ${kind}: '다 물어보기'와 같다`);
  // 표에 '언제나 묻는 일'로 적힌 것은 화면의 설명과 같은 목록이다
  for (const kind of ALWAYS_ASK) assert.equal(ACTION_KINDS[kind].auto, null, `${kind}: 알아서 하는 단계가 없다`);
  // 순수 함수 — 같은 입력에 같은 답, 바깥(시간 · 환경 · 저장)을 보지 않는다
  const source = read("lib/prefs/autonomy.ts");
  const body = source.slice(source.indexOf("export function mustAsk"), source.indexOf("}", source.indexOf("export function mustAsk")) + 1);
  assert.ok(body.length > 20 && !/process\.|Date|fetch|await|cookies|document|window/.test(body), "mustAsk 는 바깥을 보지 않는 순수 함수");
  assert.ok(!/from "next\/|from "react"|"use client"/.test(source), "autonomy.ts 는 next · react 를 쓰지 않는다(작업 서버 러너가 그대로 가져다 쓴다)");
}

// ── (b) 단계가 올라갈수록 묻는 것이 줄어들 뿐이다 ──
{
  for (const kind of KINDS) {
    const asks = LEVELS.map((level) => mustAsk(level, kind));
    for (let i = 1; i < asks.length; i++) assert.ok(asks[i - 1] || !asks[i], `${kind}: 더 알아서 하는 단계(${LEVELS[i]})가 덜 알아서 하는 단계보다 더 묻지 않는다`);
  }
  // 단계마다 실제로 다르다 — 세 단계가 같은 답이면 고르는 뜻이 없다
  const asked = (level: AutonomyLevel) => KINDS.filter((kind) => mustAsk(level, kind)).length;
  assert.ok(asked("ask_all") > asked("ask_irreversible") && asked("ask_irreversible") > asked("max_auto"), "묻는 일의 수: 다 물어보기 > 되돌리기 어려운 것만 > 최대한 알아서");
  // 기본 단계 — 찾아보기 · 초안은 알아서, 남에게 나가는 것(메시지 · 예약 · 전화)은 묻는다
  assert.equal(mustAsk("ask_irreversible", "look"), false);
  assert.equal(mustAsk("ask_irreversible", "draft"), false);
  assert.equal(mustAsk("ask_irreversible", "fill"), false);
  for (const kind of ["send", "book", "call"] as const) { assert.equal(mustAsk("ask_irreversible", kind), true, `기본 단계 · ${kind}: 묻는다`); assert.equal(mustAsk("max_auto", kind), false, `최대한 알아서 · ${kind}: 알아서`); }
  assert.equal(mustAsk("ask_all", "look"), true, "다 물어보기: 사이트를 열기 전에도 묻는다");
  assert.equal(mustAsk("ask_all", "draft"), false, "다 물어보기여도 대화 안에서 글을 쓰는 것은 묻지 않는다(아무것도 나가지 않는다)");
  // 화면 설명 — 단계마다 이름 · 한 줄, 어느 단계의 글도 결제 · 제출을 알아서 한다고 말하지 않는다
  for (const level of AUTONOMY_LEVELS) {
    assert.ok(level.label.length >= 4 && level.label.length <= 16 && level.line.length >= 10 && level.line.length <= 60 && !level.line.includes("\n"), `${level.id}: 이름 + 한 줄 설명`);
    assert.ok(!/(결제|송금|제출|삭제)[^.]*알아서/.test(level.line), `${level.id}: 결제 · 제출을 알아서 한다고 말하지 않는다`);
  }
}

// ── (c) 저장 ──
async function storeRules() {
  assert.ok(isAutonomyLevel("max_auto") && !isAutonomyLevel("MAX") && !isAutonomyLevel(null));
  const a = "a".repeat(64), b = "b".repeat(64);
  const value = autonomyCookieValue("max_auto", a);
  assert.match(value, /^max_auto\.[a-f0-9]{16}$/, "쿠키 값 = 단계 + 계정 꼬리표(계정 번호 원문 · 이메일은 싣지 않는다)");
  assert.equal(readAutonomyCookie(value, a), "max_auto", "같은 계정이면 읽힌다");
  assert.equal(readAutonomyCookie(value, b), AUTONOMY_DEFAULT, "같은 기기의 다른 계정에는 기본 단계");
  for (const broken of [undefined, "", "max_auto", "max_auto.", `auto.${a.slice(0, 16)}`, `max_auto.${a.slice(0, 16)}.x`, "x".repeat(500)]) assert.equal(readAutonomyCookie(broken, a), AUTONOMY_DEFAULT, `깨진 값(${String(broken).slice(0, 20)})은 기본 단계`);
  assert.match(AUTONOMY_COOKIE, /^[a-z_]+$/);

  const store = new MemoryAutonomyStore();
  assert.equal(await store.read(a), AUTONOMY_DEFAULT, "저장 전에는 기본 단계");
  assert.deepEqual(await saveAutonomy(store, a, "ask_all"), { status: 200, body: { level: "ask_all" } });
  assert.equal(await store.read(a), "ask_all");
  assert.equal(await store.read(b), AUTONOMY_DEFAULT, "남의 값은 읽히지 않는다");
  assert.equal((await saveAutonomy(store, a, "everything")).status, 400, "틀린 단계는 저장하지 않는다");
  assert.equal((await saveAutonomy(store, a, undefined)).status, 400);
  assert.equal(await store.read(a), "ask_all", "거절한 뒤에도 앞의 값 그대로");
  assert.equal((await saveAutonomy(store, null, "max_auto")).status, 401, "로그인하지 않으면 저장하지 않는다");
  const failing = { read: async () => AUTONOMY_DEFAULT, write: async () => { throw new Error("down"); } };
  const failed = await saveAutonomy(failing, a, "max_auto");
  assert.equal(failed.status, 503, "저장이 안 되면 됐다고 말하지 않는다");
  assert.ok(!JSON.stringify(failed.body).includes("down"), "오류 글에 속 사정을 싣지 않는다");

  const route = read("app/api/prefs/autonomy/route.ts");
  assert.match(route, /crossSiteBlocked\(request\)/, "다른 사이트의 화면이 단계를 바꾸지 못한다");
  assert.match(route, /saveAutonomy\(/, "저장 규칙은 한 곳(saveAutonomy)");
}

// ── (d) 사용량 ──
{
  const DAY = 86_400_000;
  // 하루 창은 공유 카운터(bump_rate_limit)와 같은 자리에서 끊긴다 — 세계 표준시 0시 = 한국 시간 오전 9시
  const now = new Date("2026-12-04T03:20:00Z");
  const window = usageWindow(now);
  assert.equal(window.start.toISOString(), "2026-12-04T00:00:00.000Z");
  assert.equal(window.resetAt.toISOString(), "2026-12-05T00:00:00.000Z");
  assert.equal(window.resetAt.getTime() - window.start.getTime(), DAY);
  assert.equal(TALK_USAGE_BUCKET, "talk-turn-daily", "자율 채팅이 세는 카운터 이름과 같다");
  assert.match(read("lib/talk/server.ts"), /const TALK_DAILY_BUCKET = TALK_USAGE_BUCKET;/, "자율 채팅이 실제로 그 이름으로 센다(바뀌면 여기도 바꾼다)");
  assert.match(read("lib/talk/server.ts"), /checkRateLimit\(TALK_DAILY_BUCKET, userId, \{ limit: limit \+ back, windowMs: DAY_MS \}\)/, "하루 창으로 센다(끊긴 차례로 돌려준 수만큼 한도에 더한다)");
  assert.match(read("lib/prefs/usage-server.ts"), /`\$\{TALK_USAGE_BUCKET\}:refund`/, "내 설정의 쓴 양도 돌려준 수를 뺀다");

  const known: TalkUsage = { limit: 150, used: 18, resetAt: window.resetAt, source: "counter" };
  const summary = usageSummary(known, now);
  assert.equal(summary.percent, 12);
  assert.equal(summary.headline, "오늘 12% 썼어요");
  assert.match(summary.detail, /내일 오전 9시/, `초기화 시각을 한국 시간으로 — ${summary.detail}`);
  assert.equal(usageSummary({ ...known, used: 150 }, now).percent, 100);
  assert.equal(usageSummary({ ...known, used: 999 }, now).percent, 100, "100%를 넘지 않는다");
  assert.equal(usageSummary({ ...known, used: 1 }, now).percent, 1, "조금이라도 썼으면 0%가 아니다");
  assert.equal(usageSummary({ ...known, used: 0 }, now).percent, 0);
  assert.match(usageSummary(known, new Date("2026-12-04T16:00:00Z")).detail, /오늘 오전 9시/, "한국 시간으로 날이 바뀐 뒤(새벽 1시)에는 '오늘 오전 9시'");
  // 쓴 양을 모르면 %를 지어내지 않는다
  const unknown = usageSummary({ limit: 150, used: null, resetAt: null, source: "none" }, now);
  assert.equal(unknown.percent, null, "쓴 양을 모르면 %가 없다");
  assert.ok(!/%/.test(unknown.headline + unknown.detail) && /150/.test(unknown.headline), `한도만 말한다 — ${unknown.headline} / ${unknown.detail}`);
  // 한도가 0 이면(모두 막힘) 0으로 나누지 않는다
  const closed = usageSummary({ limit: 0, used: 0, resetAt: window.resetAt, source: "counter" }, now);
  assert.equal(closed.percent, null);
  assert.ok(!/NaN|Infinity/.test(closed.headline + closed.detail));
  // 미리보기 값은 합성 미리보기에서만 — 운영에서 지어낸 값이 보이지 않게
  const server = read("lib/prefs/usage-server.ts");
  assert.match(server, /syntheticPreviewEnabled\(\)/, "미리보기 값은 합성 미리보기일 때만");
  // 운영자 · 손님 한도가 따로다(TALK_DAILY_TURN_LIMIT · TALK_CUSTOMER_DAILY_TURNS) — 값 비교는 scripts/talk-entry.test.ts 2번
  assert.match(server, /talkTurnLimitFor\(options\.operator === true\)/, "한도는 자율 채팅의 설정을 그대로 읽는다(운영자/손님 한도)");
  assert.ok(!/bump_rate_limit|checkRateLimit\(/.test(server.replace(/\/\*[\s\S]*?\*\//g, "")), "읽기는 횟수를 올리지 않는다(카운터를 부르지 않고 표를 읽기만 한다)");
}

// ── (e) 개인정보 · 보안 안내 ──
{
  assert.ok(PRIVACY_FACTS.length >= 5 && PRIVACY_FACTS.length <= 8, "안내는 한 장(5~8줄)");
  const HYPE = /완벽|절대|100\s*%|무조건|해킹\s*(불가|걱정 없)|군사|은행\s*(급|수준)|최고 수준|안전을 보장|보장합니다|보장해요|유출될 일|걱정하지 않아도|누구도 볼 수 없/;
  for (const fact of PRIVACY_FACTS) {
    assert.ok(fact.title.length <= 28 && fact.line.length <= 90, `${fact.id}: 짧게 — ${fact.line.length}자`);
    assert.ok(!HYPE.test(`${fact.title} ${fact.line}`), `${fact.id}: 과장하는 말이 없다 — ${fact.line}`);
    assert.ok(fact.basis.length > 0, `${fact.id}: 근거 파일이 적혀 있다`);
    for (const basis of fact.basis) {
      assert.ok(existsSync(new URL(`../${basis.file}`, import.meta.url)), `${fact.id}: 근거 파일 ${basis.file} 이 있다`);
      assert.match(read(basis.file), basis.has, `${fact.id}: 근거 파일 ${basis.file} 에 그 구현이 있다(${basis.has}) — 구현이 바뀌면 안내도 바꾼다`);
    }
  }
  const ids = PRIVACY_FACTS.map((fact) => fact.id);
  for (const need of ["no-password", "sealed", "gov", "expire", "disconnect"]) assert.ok(ids.includes(need), `안내에 '${need}' 줄이 있다`);
}

// ── 화면 ──
{
  const page = read("app/plan/my/page.tsx"), screen = read("app/plan/my/My.tsx"), picker = read("app/plan/my/AutonomyPicker.tsx");
  assert.match(page, /talkPageGate\(\)/, "자율 채팅과 같은 문");
  assert.ok(existsSync(new URL("../app/plan/my/loading.tsx", import.meta.url)), "로딩 모양이 있다");
  assert.match(screen, /agentConnectionsHref\(/, "연결 목록은 기존 '앱 · 서비스 연결' 화면으로 간다(주소는 기존 함수)");
  assert.match(picker, /AUTONOMY_LEVELS\.map/, "세 단계는 표에서 그린다");
  assert.match(picker, /ALWAYS_ASK_LINE/, "'어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요'가 늘 보인다");
  assert.match(read("lib/prefs/autonomy.ts"), /export const ALWAYS_ASK_LINE = "[^"]*결제[^"]*송금[^"]*제출[^"]*삭제[^"]*"/, "그 한 줄에 네 가지가 모두 있다");
  // 본인 정보 지우기 — 지금은 준비 중 줄(누르면 '준비 중이에요. 지금은 …'만 열린다 · scripts/settings-menu.test.ts). 지우는 길이 생기기 전에 지웠다고 말하지 않는다
  assert.match(screen, /data-my-erase/, "본인 정보 지우기 자리");
  const erase = screen.slice(screen.indexOf("data-my-erase"), screen.indexOf("</section>", screen.indexOf("data-my-erase")));
  assert.ok(/<MenuRows rows=\{\[ERASE_ROW\]\} \/>/.test(erase) && !/<AppButton|onClick|href=/.test(erase), "지우기는 아직 지우는 단추가 없는 '준비 중' 줄");
  for (const path of ["app/plan/my/My.tsx", "app/plan/my/AutonomyPicker.tsx", "lib/prefs/autonomy.ts", "lib/prefs/privacy.ts"]) assert.ok(!/피클|pickle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
  // 휴대폰에서 떠 있는 상담 단추가 카드 오른쪽의 [시작] · 상태 표시를 가리지 않는다(375px 캡처에서 겹쳤다)
  for (const path of ["/plan/explore", "/plan/my"]) assert.equal(supportChatPhoneHide(path), "", `${path}: 휴대폰에서 상담 단추를 숨긴다`);
  assert.equal(supportChatPhoneHide("/plan/me"), undefined, "기존 마이페이지는 그대로");
  // 기존 채팅과 같은 틀 — 옛 사이트 머리줄(PlanShell)이 두 화면 위에 한 겹 더 붙지 않는다(375px 캡처에서 머리줄이 두 개였다)
  assert.match(read("app/plan/PlanShell.tsx"), /pathname\.startsWith\("\/plan\/explore"\) \|\| pathname === "\/plan\/my"/, "둘러보기 · 내 설정은 자율 채팅처럼 자기 틀만 쓴다");
  const css = read("app/plan/my/my.module.css");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "색은 토큰(--app-*)만 쓴다");
}

storeRules().then(() => console.log(`prefs-autonomy: ok (행동 ${KINDS.length}가지 × 단계 ${LEVELS.length} · 언제나 묻는 일 ${ALWAYS_ASK.length}가지)`)).catch((error) => { console.error(error); process.exit(1); });
