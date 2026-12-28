import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ACTION_KINDS, ALWAYS_ASK, AUTONOMY_COOKIE, AUTONOMY_DEFAULT, AUTONOMY_LEVELS, MemoryAutonomyStore, autonomyAt, autonomyCookieValue, autonomyIndex, isAutonomyLevel, mustAsk, readAutonomyCookie, saveAutonomy, type ActionKind, type AutonomyLevel } from "../lib/prefs/autonomy";
import { FEATURE_SWITCHES } from "../ops/feature-switches";
import { supportChatPhoneHide } from "../components/support-chat-visibility";
import { CONNECTION_KEEP_DAYS } from "../lib/agent/connections";
import { PRIVACY_FACTS } from "../lib/prefs/privacy";
import { TALK_USAGE_BUCKET, usageSummary, usageWindow, type TalkUsage } from "../lib/prefs/usage";

/*
 * 내 설정(/plan/my)의 규칙 — 순수 함수와 화면 소스로 본다(크롬 없이 PR 마다 돈다).
 *   (a) mustAsk 는 어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제에 true — 단계 값이 틀렸거나 모르는 행동이어도 묻는 쪽으로 간다
 *   (b) 단계가 올라갈수록 묻는 것이 줄어들 뿐, 늘지 않는다(다 물어보기 ⊇ 되돌리기 어려운 것만 ⊇ 최대한 알아서)
 *   (c) 저장 — 계정에 묶인다(같은 기기의 다른 계정 값은 읽히지 않는다) · 틀린 값은 저장되지 않고 기본 단계로 읽힌다
 *   (d) 사용량 — 하루 한도 대비 %와 초기화 시각. 쓴 양을 모르면 %를 지어내지 않는다
 *   (e) 개인정보 보호 안내 — 저장소의 실제 구현과 맞는 말만(과장하는 낱말이 없다 · 근거 파일이 있다)
 *   (f) 3칸 슬라이더 — 칸 번호 ↔ 저장 값 왕복이 운영 표(account_prefs.autonomy)의 세 값과 같고, 칸 밖 값은 더 알아서 하는 쪽으로 미끄러지지 않는다
 * 진짜로 눌러 보는 확인(375px 넘침)은 scripts/ui-rules.mjs 의 '내 설정' 장면.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const LEVELS = AUTONOMY_LEVELS.map((level) => level.id);
const KINDS = Object.keys(ACTION_KINDS) as ActionKind[];
const phoneOn = FEATURE_SWITCHES.some((row) => row.env === "TALK_PHONE_ENABLED" && (row.state === "on" || row.state === "secret-on"));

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
    // 꺼 둔 기능을 한다고 말하지 않는다(2026-12-29 첫 화면 흠 — 전화 걸기는 운영에서 꺼져 있는데 '전화까지 알아서'라고 했다)
    if (!phoneOn) assert.ok(!/전화|통화/.test(level.line), `${level.id}: 꺼 둔 전화를 한다고 말하지 않는다 — ${level.line}`);
    else if (!mustAsk(level.id, "call")) assert.ok(/전화/.test(level.line), `${level.id}: 전화를 켰으면 묻지 않고 건다는 것을 알린다`);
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
  assert.match(server, /accountLimit\("talk-turns", options\.operator === true\)/, "한도는 대화 문과 같은 계정 한도 표에서 읽는다(운영자/손님 한도 — scripts/account-limits.test.ts)");
  assert.ok(!/bump_rate_limit|checkRateLimit\(/.test(server.replace(/\/\*[\s\S]*?\*\//g, "")), "읽기는 횟수를 올리지 않는다(카운터를 부르지 않고 표를 읽기만 한다)");
}

// ── (e) 개인정보 보호 안내 ──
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
  for (const need of ["no-password", "sealed", "gov", "erase", "alias", "chat-history"]) assert.ok(ids.includes(need), `안내에 '${need}' 줄이 있다`);
  // 줄을 합쳐도(2026-12-29 화면 점검: 여덟 줄 → 여섯 줄) 약속은 줄지 않는다 — 합친 줄이 앞의 약속을 모두 말하고, 그 근거를 그대로 가진다
  const said = (id: string) => { const fact = PRIVACY_FACTS.find((item) => item.id === id)!; return `${fact.title} ${fact.line}`; }, based = (id: string) => PRIVACY_FACTS.find((item) => item.id === id)!.basis.map((basis) => basis.file);
  assert.match(said("sealed"), /암호화.*하나씩.*푸는 열쇠는 다른 곳/, "잠그기 + 푸는 열쇠는 따로");
  for (const file of ["lib/agent/vault-sealed/crypto.ts", "supabase/migrations/20261203120000_agent_sealed_items.sql", "lib/agent/vault-api.ts", "lib/agent/vault-sealed/remote-store.ts"]) assert.ok(based("sealed").includes(file), `sealed: 근거 ${file}`);
  assert.match(said("erase"), new RegExp(`${CONNECTION_KEEP_DAYS}일 미사용.*연결 해제.*탈퇴`), "기간 · 끊기 · 탈퇴 셋 모두");
  for (const file of ["lib/agent/connections.ts", "lib/agent/vault-api.ts", "lib/agent/connections-service.ts", "lib/agent/site-login-wipe.ts", "lib/account-delete.ts"]) assert.ok(based("erase").includes(file), `erase: 근거 ${file}`);
  // 설명이 제목을 되풀이하지 않는다 — 제목의 낱말 절반 이상이 설명에 또 나오면 되풀이다
  for (const fact of PRIVACY_FACTS) { const words = fact.title.split(/[\s·]+/).filter((word) => word.length >= 2); assert.ok(words.filter((word) => fact.line.includes(word)).length * 2 < words.length, `${fact.id}: 설명이 제목을 되풀이한다 — ${fact.title} / ${fact.line}`); }
}

// ── (f) 3칸 슬라이더 — 칸 번호 ↔ 저장 값 왕복이 운영 표 account_prefs.autonomy 의 세 값과 같다(참고 앱 실측 2-7-2 · 명세 6-0 의 10번) ──
{
  const migration = read("supabase/migrations/20261204120000_agent_work_tables.sql");
  const allowed = [...(migration.match(/account_prefs_autonomy check \(autonomy in \(([^)]+)\)\)/)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
  assert.deepEqual(allowed, LEVELS, "운영 표가 받는 세 값 = 슬라이더 세 칸(왼쪽부터 같은 순서)");
  for (let index = 0; index < LEVELS.length; index++) {
    assert.equal(autonomyAt(index), LEVELS[index], `칸 ${index} → ${LEVELS[index]}`);
    assert.equal(autonomyIndex(autonomyAt(index)), index, `칸 ${index} 왕복`);
  }
  for (const level of LEVELS) assert.equal(autonomyAt(autonomyIndex(level)), level, `${level} 왕복`);
  // 칸 밖 · 이상한 값은 가까운 끝 칸 · 기본 단계(더 알아서 하는 쪽으로 미끄러지지 않는다)
  assert.equal(autonomyAt(-1), "ask_all");
  assert.equal(autonomyAt(9), "max_auto");
  assert.equal(autonomyAt(Number.NaN), AUTONOMY_DEFAULT);
  assert.equal(autonomyAt(1.4), "ask_irreversible");
  for (const broken of ["everything", undefined, null, 2, "MAX_AUTO"]) assert.equal(autonomyIndex(broken), LEVELS.indexOf(AUTONOMY_DEFAULT), `모르는 값(${String(broken)}) → 기본 단계 칸`);
  for (const level of AUTONOMY_LEVELS) assert.ok(level.short.length >= 4 && level.short.length <= 9, `${level.id}: 칸 아래 짧은 이름(9자 안 — 375px 에서 세 이름이 겹치지 않게) — ${level.short}`);
  const slider = read("app/plan/my/AutonomySlider.tsx");
  assert.match(slider, /type="range"/, "라디오 줄이 아니라 슬라이더(실측: 3칸 슬라이더)");
  assert.match(slider, /min=\{0\} max=\{LAST\} step=\{1\}/, "세 칸에만 멈춘다");
  assert.match(slider, /autonomyAt\(/, "칸 → 저장 값은 표의 함수로");
  assert.match(slider, /autonomyIndex\(/, "저장 값 → 칸도 표의 함수로");
  assert.match(slider, /fetch\("\/api\/prefs\/autonomy", \{ method: "PUT"/, "고르면 바로 저장한다(#570 과 같은 길 — account_prefs)");
  assert.match(slider, /const shown = ok \? target : before;/, "저장이 안 되면 앞의 칸으로 되돌린다");
  assert.match(slider, /ALWAYS_ASK_LINE/, "'어느 단계에서도 결제 · 송금 · 최종 제출 · 삭제는 먼저 물어요'가 늘 보인다");
  assert.match(slider, /AUTONOMY_LEVELS\[index\]\.line/, "고른 칸의 설명이 요약 카드에 보인다");
  assert.ok(!existsSync(new URL("../app/plan/my/AutonomyPicker.tsx", import.meta.url)), "옛 라디오 줄 부품은 남기지 않는다");
}

// ── 화면 ──
{
  const page = read("app/plan/my/page.tsx"), screen = read("app/plan/my/My.tsx"), autonomyPage = read("app/plan/my/autonomy/page.tsx");
  assert.match(page, /talkPageGate\(\)/, "자율 채팅과 같은 문");
  assert.ok(existsSync(new URL("../app/plan/my/loading.tsx", import.meta.url)), "로딩 모양이 있다");
  assert.match(screen, /href=\{APPS_HREF\}/, "연결 목록은 나 탭 › 앱 · 서비스 연결로 간다(주소는 lib/connect/apps.ts — scripts/connect-apps.test.ts)");
  assert.match(autonomyPage, /href=\{APPS_HREF\}[^>]*data-my-autonomy-connections/, "단계 화면 아래 '연결된 앱' 줄도 같은 화면으로(실측 2-7-2)");
  assert.match(autonomyPage, /autonomyStore\(\)\.read\(identity\.ownerHash\)/, "단계 화면은 같은 저장(표 먼저 · 없으면 쿠키)에서 읽는다");
  assert.match(autonomyPage, /<AutonomySlider initial=\{level\} \/>/, "단계 화면은 슬라이더");
  assert.match(read("lib/prefs/autonomy.ts"), /export const ALWAYS_ASK_LINE = "[^"]*결제[^"]*송금[^"]*제출[^"]*삭제[^"]*"/, "그 한 줄에 네 가지가 모두 있다");
  // 본인 정보 지우기 — 지우는 길이 생기기 전까지 준비 중이라 그리지 않는다(scripts/settings-menu.test.ts). 지울 수 없는데 지울 수 있는 것처럼 보이지 않는다
  assert.match(screen, /isSoon\(row\) \? null/, "본인 정보 지우기는 되기 전까지 그리지 않는다");
  for (const path of ["app/plan/my/My.tsx", "app/plan/my/AutonomySlider.tsx", "app/plan/my/autonomy/page.tsx", "app/plan/my/alerts/page.tsx", "app/plan/my/privacy/page.tsx", "app/plan/my/SubScreen.tsx", "lib/prefs/autonomy.ts", "lib/prefs/privacy.ts", "lib/prefs/settings-menu.ts"]) assert.ok(!/\uD53C\uD074|p[i]ckle/i.test(read(path)), `${path}: 경쟁 제품 이름이 없다`);
  // 휴대폰에서 떠 있는 상담 단추가 카드 오른쪽의 [시작] · 상태 표시를 가리지 않는다(375px 캡처에서 겹쳤다) — 하위 화면도
  for (const path of ["/plan/explore", "/plan/my", "/plan/my/autonomy", "/plan/my/alerts", "/plan/my/privacy"]) assert.equal(supportChatPhoneHide(path), "", `${path}: 휴대폰에서 상담 단추를 숨긴다`);
  assert.equal(supportChatPhoneHide("/plan/me"), undefined, "기존 마이페이지는 그대로");
  assert.equal(supportChatPhoneHide("/plan/myplan"), undefined, "비슷한 이름의 다른 주소는 그대로");
  // 기존 채팅과 같은 틀 — 옛 사이트 머리줄(PlanShell)이 화면 위에 한 겹 더 붙지 않는다(375px 캡처에서 머리줄이 두 개였다). 하위 화면도 — 대화 틀 주소 표(lib/talk/entry.ts TALK_FRAME_PATHS)가 '/plan/my/…'까지 덮는다
  assert.match(read("app/plan/PlanShell.tsx"), /onTalkFrame\(pathname\)/, "둘러보기 · 내 설정 · 그 하위 화면은 자율 채팅처럼 자기 틀만 쓴다");
  const css = read("app/plan/my/my.module.css");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "색은 토큰(--ui-* 실측 색 · --app-*)만 쓴다");
}

storeRules().then(() => console.log(`prefs-autonomy: ok (행동 ${KINDS.length}가지 × 단계 ${LEVELS.length} · 언제나 묻는 일 ${ALWAYS_ASK.length}가지)`)).catch((error) => { console.error(error); process.exit(1); });
