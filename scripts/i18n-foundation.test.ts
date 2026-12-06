import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * 언어 5개의 바탕(2026-12-05 사장님 승인 — 한국어(기본) · 영어 · 일본어 · 중국어(간체) · 베트남어) — 실제 AI 0 · 번역 API 0 · 운영 DB 0.
 *   a) 줄어들기만 하는 규칙   app/ · components/ 의 한국어 직접 적기 수가 기준선(scripts/i18n/korean-literals-baseline.json)을 넘지 않는다
 *   b) 자기 시험              새 한국어 문구 하나를 화면 파일에 적으면 검사가 떨어진다(셈 함수 + 실제 명령을 임시 폴더에서)
 *   c) 셈 규칙                주석은 세지 않고 · 문자열 · 템플릿(한 덩어리) · JSX 글 · 속성 글을 센다
 *   d) 번역 표                다섯 언어가 같은 열쇠 · 빈 값 없음 · {자리} 이름이 한국어와 같다 · 한국어 아닌 표에 한글이 없다
 *   e) 한국어 표 = 지금 화면   스위치가 꺼진 화면이 한 글자도 바뀌지 않게 — 메뉴 표 · 탭 이름 · 준비 중 · 사용량 문구와 같다
 *   f) 고르는 순서            고른 언어 → Accept-Language → 한국어 · 간체만 · 스위치(I18N_ENABLED=1) + 운영자일 때만
 *   g) 저장 길                /api/locale — 로그인 · 스위치 + 운영자 · 다섯 언어 또는 auto · 꺼지면 쿠키를 지운다
 *   h) 화면 연결              내 설정(제목 · 카드 · 줄 · 계정) · 아래 탭(홈 · 내 사업)이 표에서 읽는다 · 언어 줄은 스위치일 때만
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

async function main() {
  const counter = await import("./i18n/korean-literals.mjs");
  const i18n = await import("../lib/i18n");
  const locales = await import("../lib/i18n/locales");
  const settings = await import("../lib/i18n/settings");
  const menu = await import("../lib/prefs/settings-menu");
  const { usageSummary } = await import("../lib/prefs/usage-period");
  const { MY_LABEL, TALK_ENTRY_LABEL } = await import("../lib/talk/entry");
  const { ko } = await import("../lib/i18n/messages/ko");

  await rule("a) 한국어 직접 적기 — app/ · components/ 의 수가 기준선을 넘지 않는다(기준선은 main 보다 높일 수 없다)", () => {
    const baseline = JSON.parse(read(counter.BASELINE_FILE)) as { total: number };
    const { total } = counter.countRepo(ROOT);
    const verdict = counter.ratchetVerdict({ count: total, baseline: baseline.total, mainBaseline: counter.mainBaselineAt(ROOT) });
    assert.ok(verdict.ok, verdict.problems.join(" / "));
    if (verdict.notice) console.log(`     ${verdict.notice}`);
    assert.ok(Number.isInteger(baseline.total) && baseline.total > 0, "기준선은 양의 정수");
  });

  await rule("b) 자기 시험 — 화면 파일에 새 한국어 문구 하나를 적으면 검사가 떨어진다(셈 · 판정 · 실제 명령)", () => {
    const source = read("app/plan/MobileTabBar.tsx");
    const before = counter.countKoreanLiterals(source, "MobileTabBar.tsx");
    const added = source.replace("</nav>;", "<span>새 안내 문구</span></nav>;");
    assert.notEqual(added, source, "자기 시험용 글을 넣을 자리가 있다");
    assert.equal(counter.countKoreanLiterals(added, "MobileTabBar.tsx"), before + 1, "JSX 글 하나 = 1");
    assert.equal(counter.ratchetVerdict({ count: before + 1, baseline: before }).ok, false, "하나 늘면 떨어진다");
    assert.equal(counter.ratchetVerdict({ count: before, baseline: before }).ok, true, "같으면 통과");
    const lower = counter.ratchetVerdict({ count: before - 1, baseline: before });
    assert.ok(lower.ok && /--update-baseline/.test(lower.notice), "줄면 통과 + 기준선 내리기 안내");
    assert.equal(counter.ratchetVerdict({ count: 5, baseline: 6, mainBaseline: 5 }).ok, false, "기준선을 main 보다 높이면 떨어진다");
    // 실제 명령 — 임시 폴더에 화면 파일 하나를 두고 기준선을 잡은 뒤, 한국어 문자열 하나를 더하면 종료 코드 1
    const dir = mkdtempSync(join(tmpdir(), "i18n-ratchet-"));
    try {
      mkdirSync(join(dir, "app"), { recursive: true });
      cpSync(new URL("../app/plan/MobileTabBar.tsx", import.meta.url), join(dir, "app", "Bar.tsx"));
      const run = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "scripts/i18n/korean-literals.mjs"), "--root", dir, "--baseline", join(dir, "baseline.json"), ...args], { encoding: "utf8" });
      assert.equal(run("--init").status, 0, "기준선 잡기");
      assert.equal(run().status, 0, "그대로면 통과");
      writeFileSync(join(dir, "app", "New.tsx"), `export const Hint = () => <p title="새 안내">x</p>;\n`);
      const failed = run();
      assert.equal(failed.status, 1, "한국어 문자열 하나를 더하면 종료 코드 1");
      assert.match(failed.stderr, /1개 늘었어요/, "몇 개 늘었는지 말한다");
      assert.equal(run("--update-baseline").status, 1, "늘었을 때 기준선을 올리지 않는다");
      rmSync(join(dir, "app", "New.tsx"));
      writeFileSync(join(dir, "app", "Bar.tsx"), readFileSync(join(dir, "app", "Bar.tsx"), "utf8").replace(`"문의창 닫기"`, `"x"`));
      assert.equal(run("--update-baseline").status, 0, "줄었으면 기준선을 내린다");
      assert.equal(run().status, 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  await rule("c) 셈 규칙 — 주석 0 · 문자열 · 속성 · JSX 글 · 템플릿(한 덩어리) · 영어 글 0", () => {
    const sample = [
      "// 주석은 세지 않는다",
      "/* 이것도 주석 */",
      "const a = \"한글\";",
      "const b = 'english';",
      "const c = `${a} 님 ${b} 안녕`;",
      "const d = <div aria-label=\"메뉴\">안녕하세요 {a}</div>;",
      "const e = `plain ${\"속\"}`;",
    ].join("\n");
    assert.equal(counter.countKoreanLiterals(sample, "x.tsx"), 5, "한글 · 템플릿 · 속성 · JSX 글 · 템플릿 안 문자열");
    assert.equal(counter.countKoreanLiterals("const x = 1; // 한글 주석", "x.ts"), 0);
  });

  await rule("d) 번역 표 — 다섯 언어 · 같은 열쇠 · 빈 값 없음 · {자리} 같음 · 한국어 아닌 표에 한글 없음", () => {
    assert.deepEqual([...i18n.LOCALES], ["ko", "en", "ja", "zh", "vi"]);
    const keys = Object.keys(ko).sort();
    const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((hit) => hit[1]).sort().join(",");
    for (const locale of i18n.LOCALES) {
      const catalog = i18n.CATALOGS[locale] as Record<string, string>;
      assert.deepEqual(Object.keys(catalog).sort(), keys, `${locale}: 열쇠가 한국어 표와 같다`);
      for (const key of keys) {
        assert.ok(catalog[key]!.trim(), `${locale} ${key}: 빈 값`);
        assert.equal(slots(catalog[key]!), slots((ko as Record<string, string>)[key]!), `${locale} ${key}: {자리} 이름`);
        if (locale !== "ko") assert.ok(!HANGUL.test(catalog[key]!), `${locale} ${key}: 한국어가 남았다`);
      }
    }
    assert.equal(i18n.t("en", "my.connections.count", { n: 3 }), "3");
    assert.equal(i18n.t("ja", "my.connections.count", { n: 3 }), "3件");
    assert.equal(i18n.t("xx", "my.title"), "내 설정", "모르는 언어는 한국어");
    assert.equal(i18n.t("en", "usage.detail", { used: 2 }), "2 of {limit} messages today", "빠진 값은 자리를 그대로 둔다");
  });

  await rule("e) 한국어 표 = 지금 화면 — 메뉴 표 · 탭 이름 · 준비 중 · 계정 카드 · 사용량(스위치가 꺼진 화면은 글자까지 같다)", () => {
    const rows = [...menu.MY_MENU_GROUPS.flatMap((group) => group.rows)];
    for (const row of rows) {
      assert.equal(i18n.t("ko", `my.row.${row.id}` as never), row.label, `${row.id}: 한국어 표와 메뉴 표의 이름`);
      if (menu.isSoon(row)) assert.equal(i18n.t("ko", `my.row.${row.id}.now` as never), row.now, `${row.id}: 준비 중 안내`);
    }
    for (const group of menu.MY_MENU_GROUPS) {
      assert.equal(i18n.t("ko", `my.group.${group.id}` as never), group.title);
      if (group.note) { assert.equal(i18n.t("ko", `my.note.${group.note.id}.title` as never), group.note.title); assert.equal(i18n.t("ko", `my.note.${group.note.id}.line` as never), group.note.line); }
      assert.equal(settings.localGroup(group, "ko"), group, "한국어면 표 그대로(같은 객체)");
    }
    for (const locale of i18n.LOCALES.filter((item) => item !== "ko")) for (const group of menu.MY_MENU_GROUPS) {
      const local = settings.localGroup(group, locale);
      assert.deepEqual(local.rows.map((row) => [row.id, "href" in row ? row.href : null]), group.rows.map((row) => [row.id, "href" in row ? row.href : null]), `${locale}: 줄 순서 · 주소는 그대로`);
      for (const row of local.rows) assert.ok(!HANGUL.test(row.label) && (!menu.isSoon(row) || !HANGUL.test(row.now)), `${locale} ${row.id}: 번역된 이름`);
    }
    assert.equal(i18n.t("ko", "my.title"), MY_LABEL); assert.equal(i18n.t("ko", "tabs.my"), MY_LABEL); assert.equal(i18n.t("ko", "tabs.talk"), TALK_ENTRY_LABEL);
    const nav = read("app/plan/talk/TalkNav.tsx");
    for (const id of ["explore", "people", "files"]) assert.match(nav, new RegExp(`\\{ id: "${id}", label: "${i18n.t("ko", `tabs.${id}` as never)}"`), `tabs.${id}: 대화 틀 탭 이름과 같다`);
    assert.equal(i18n.t("ko", "my.soon"), menu.SOON_LABEL);
    assert.equal(i18n.t("ko", "my.soon.line", { now: "X" }), `${menu.SOON_LABEL}이에요. X`, "SoonRow 의 한국어 기본 줄과 같다");
    assert.equal(i18n.t("ko", "my.account.fallback"), menu.ACCOUNT_CARD.fallback); assert.equal(i18n.t("ko", "my.account.line"), menu.ACCOUNT_CARD.line);
    const now = new Date("2026-12-05T03:00:00Z"), resetAt = new Date("2026-12-06T00:00:00Z");
    for (const usage of [{ limit: 30, used: 6, resetAt, source: "counter" as const }, { limit: 30, used: null, resetAt: null, source: "none" as const }, { limit: 0, used: 0, resetAt: null, source: "counter" as const }, { limit: 30, used: 30, resetAt, source: "counter" as const }, { limit: 30, used: 30, resetAt: null, source: "counter" as const }]) {
      assert.deepEqual(settings.usageSummaryIn("ko", usage, now), usageSummary(usage, now), "한국어 사용량 = usageSummary");
      const ko2 = usageSummary(usage, now);
      if (ko2.percent === null) assert.equal(i18n.t("ko", "my.usage.joined", { headline: ko2.headline, detail: ko2.detail }), `${ko2.headline}. ${ko2.detail}`);
      for (const locale of ["en", "ja", "zh", "vi"] as const) {
        const local = settings.usageSummaryIn(locale, usage, now);
        assert.deepEqual([local.percent, local.remaining, local.exhausted], [ko2.percent, ko2.remaining, ko2.exhausted], `${locale}: 계산은 같다`);
        assert.ok(!HANGUL.test(local.headline + local.detail), `${locale}: 사용량 글이 번역됐다(${local.detail})`);
      }
    }
    assert.equal(settings.usageSummaryIn("en", { limit: 30, used: 6, resetAt, source: "counter" }, now).detail, "6 of 30 messages today · refills tomorrow at 9:00 AM");
  });

  await rule("f) 고르는 순서 — 고른 언어 → Accept-Language → 한국어 · 간체만 · 스위치 + 운영자일 때만", () => {
    assert.equal(locales.resolveLocale({ setting: "vi", acceptLanguage: "ja-JP" }), "vi", "고른 언어가 먼저");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "ja-JP,ja;q=0.9,en;q=0.8" }), "ja", "그다음 브라우저 언어");
    assert.equal(locales.resolveLocale({ setting: "fr", acceptLanguage: "fr-FR, en;q=0.5" }), "en", "모르는 언어는 건너뛴다");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "en;q=0.3, vi-VN;q=0.9" }), "vi", "가중치 순");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "zh-CN" }), "zh");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "zh-Hans-CN" }), "zh");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "zh-TW, en;q=0.5" }), "en", "번체는 간체로 바꾸지 않는다");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "zh-Hant" }), "ko");
    assert.equal(locales.resolveLocale({ setting: null, acceptLanguage: "en;q=0, *" }), "ko", "q=0 · * 는 고르지 않는다");
    assert.equal(locales.resolveLocale({}), "ko", "아무것도 없으면 한국어");
    assert.equal(locales.i18nEnabled({ operator: true }, {}), false, "스위치가 없으면 꺼짐");
    assert.equal(locales.i18nEnabled({ operator: false }, { I18N_ENABLED: "1" }), false, "운영자가 아니면 꺼짐");
    assert.equal(locales.i18nEnabled({ operator: true }, { I18N_ENABLED: "1" }), true);
    assert.equal(locales.i18nEnabled({ operator: true }, { I18N_ENABLED: "true" }), false, "1 만 켠다");
    const server = read("lib/i18n/server.ts");
    assert.match(server, /if \(!enabled\) return \{ locale: DEFAULT_LOCALE, enabled, setting \};/, "꺼져 있으면 쿠키 · 머리글을 보지 않고 한국어");
    const client = read("lib/i18n/client.tsx");
    assert.match(client, /return given \?\? chosen;/, "화면 부품은 서버가 정한 언어가 먼저");
    assert.ok(!/navigator\.language/.test(client), "화면 부품은 기기 언어를 직접 보지 않는다(스위치를 모르는 곳에서 손님 화면이 바뀌지 않게)");
  });

  await rule("g) 저장 길 /api/locale — 로그인 · 스위치 + 운영자 · 다섯 언어 또는 auto · 꺼지면 쿠키를 지운다", () => {
    assert.equal(locales.chooseLocale({ signedIn: false, enabled: true, value: "en" }).status, 401);
    assert.deepEqual(locales.chooseLocale({ signedIn: true, enabled: false, value: "en" }), { status: 403, body: { error: { code: "I18N_DISABLED" } }, cookie: "clear" });
    assert.deepEqual(locales.chooseLocale({ signedIn: true, enabled: true, value: "ja" }).cookie, { set: "ja" });
    assert.equal(locales.chooseLocale({ signedIn: true, enabled: true, value: "auto" }).cookie, "clear");
    for (const bad of ["fr", "", null, 7, "ko;"]) assert.equal(locales.chooseLocale({ signedIn: true, enabled: true, value: bad }).status, 400, String(bad));
    const route = read("app/api/locale/route.ts");
    assert.match(route, /isSameOriginRequest\(request\)/, "다른 사이트에서 부르지 못한다");
    assert.match(route, /i18nEnabled\(\{ operator: seesOperatorFeatures\(user\) \}\)/, "운영자(또는 모두에게 열기) 판정은 대화의 문과 같은 곳");
    assert.ok(!/export async function GET/.test(route), "쓰기 길 하나뿐");
  });

  await rule("h) 화면 연결 — 내 설정 · 아래 탭이 표에서 읽는다 · 언어 줄은 스위치일 때만 · 언어 줄은 새 창 없이 기기 고르기", () => {
    const screen = read("app/plan/my/My.tsx"), page = read("app/plan/my/page.tsx"), picker = read("app/plan/my/LocalePicker.tsx"), bar = read("app/plan/MobileTabBar.tsx");
    assert.equal(counter.countKoreanLiterals(screen, "My.tsx"), 0, "내 설정 화면에 한국어 직접 적기 0");
    assert.match(screen, /MY_MENU_GROUPS\.map\(\(base\) => localGroup\(base, locale\)\)/, "메뉴 묶음은 그 언어로 바꿔 그린다");
    assert.match(screen, /localRows\(operatorRows, locale\)/, "운영자 줄도");
    assert.match(screen, /<LocaleProvider locale=\{locale\}>/, "안쪽 화면 부품(동의 값)도 같은 언어");
    assert.match(screen, /lang=\{locale\}/, "글자 모양 · 읽기 프로그램이 그 언어로");
    assert.match(page, /requestLocale\(\{ operator: gate\.sees \}\)/, "언어는 문이 알려 준 값(운영자 또는 모두에게 열기)으로");
    assert.match(page, /localeRow=\{enabled \? <LocalePicker/, "언어 줄은 스위치 + 운영자일 때만");
    assert.match(page, /\{!enabled && setting !== null && <LocaleCookieClear \/>\}/, "꺼졌는데 남은 고른 언어는 지운다");
    assert.match(picker, /<select /, "기기 기본 고르기(새 창 · 시트 없음)");
    assert.match(picker, /fetch\("\/api\/locale", \{ method: "POST"/);
    assert.ok(!/position: fixed/.test(read("app/plan/my/LocalePicker.module.css")), "덮는 창을 만들지 않는다");
    for (const key of ["tabs.nav", "tabs.home", "tabs.plans"]) assert.match(bar, new RegExp(`tr\\("${key.replace(".", "\\.")}"\\)`), `아래 탭 ${key}`);
    assert.match(read("components/ai-consent/AiConsentSetting.tsx"), /t\(locale, state\.agreed \? "my\.consent\.agreed" : "my\.consent\.not"\)/, "동의 값도 표에서");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log("\ni18n-foundation ok");
}

void main();
