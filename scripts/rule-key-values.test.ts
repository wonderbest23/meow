import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import Module from "node:module";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 손님이 집중해서 봐야 하는 값은 굵게 — 2026-12-12 사장님 "가격 쪽에는 굵기 볼드 처리해서 전체적으로 가독성 높여. 굳이 가격뿐만 아니라 사용자가 집중적으로 봐야 하는 부분들 말이야."
 *   무엇을 = data/talk/card-text.json emphasis(카드 종류마다 역할 또는 '없음' + 까닭) · 생김새 = lib/look/ours.json emphasis · 그리는 부품 하나 = components/talk-key-value.tsx KeyValue.
 *   화면 쪽은 scripts/ui-rules.d/key-values.mjs 가 /dev/talk-cards 의 모든 장면(375 · 320)에서 잰다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 카드 종류 표(kinds)의 모든 종류가 집중 값 항목을 갖는다 — 역할(이름 → 무엇) 또는 '없음'과 까닭(둘 다는 아님) · 표 밖 종류 없음(말풍선 bubble 하나만 더)
 *   2) 한 카드의 역할 수 ≤ 상한(2 이하) · 칸 고르기(pairs)는 pair 역할이 있을 때만 · 칸 자리 = 상한 − 다른 역할 수 ≥ 1
 *   3) 생김새 — 굵기 600 이상 · 본문색(밝은 테마 검정 쪽) · 어두운 테마 덮개 · 부품 CSS 는 표의 변수만(숫자 · 색 직접 없음)
 *   4) 표의 모든 (종류, 역할)을 화면 코드가 그 부품으로 쓰고, 코드가 쓰는 (종류, 역할)은 모두 표에 있다(className 을 손으로 붙인 굵게가 아니라 표 → 부품)
 *   5) 칸 고르기 — 칸 순서대로 · 표에 있는 이름만 · 남은 자리까지
 *   6) 말풍선 금액 — 금액 · 비율 꼴은 모두 굵은 자리 안 · 다른 글은 굵지 않다 · 글자 · 빈칸 · 줄바꿈 하나 바뀌지 않는다(줄바꿈 묶음 글자만 빼면 원래 글) · 묶음(data-nobreak) 그대로
 *   7) 카드 그림 — 비교 카드 줄의 값(금액만 굵게 · 출처 · 후기 수는 옅게) · 서류 기한 · 승인 카드 돈 칸 · 전화 카드 번호 · 상대 · 예약 때 · 끝난 일 결과 값 · 한 줄 굵은 자리 ≤ 상한
 *  10) 글 속 값을 찾아 굵게 하는 카드(사업계획서) — 카드가 지금 실제로 보여 주는 줄에 굵은 자리가 있다. 값이 숫자가 아니라 말(무료)이면 표의 words 로(2026-12-27 무료로 바뀌며 굵은 자리가 사라진 것을 화면 규칙 CI 만 잡았다)
 *   9) 화면 규칙(scripts/ui-rules.d)이 쓰는 앱 값은 앱이 내보낸 값 그대로 — 앱 코드를 글로 읽지 않는다(2026-12-20 PR #961: 금액 꼴을 new RegExp 로 바꾸자 화면 규칙이 빈 꼴을 읽었다)
 *   8) 금액 꼴 읽기 — 조항 번호(제7조 · 제2항)와 '원'으로 시작하는 낱말(원상복구 · 원칙 · 원래 · 원인)은 금액이 아니다 · 진짜 금액은 뒤에 오는 말(조사 · 짜리 · 대 · 가량 …)과 함께 그대로 · 말풍선 · 카드 값 · 창업 정보 형광펜이 같은 꼴(2026-12-20 손님 대화 점검: '제7조 원상복구'의 '7조 원'이 굵게)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const path = `${dir}/${name}`;
    if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) yield* walk(path);
    else if (/\.tsx?$/.test(name)) yield path;
  }
}
type Entry = { roles?: Record<string, string>; pairs?: string[]; words?: string[]; quiet?: string[]; none?: string };
const TABLE = JSON.parse(read("data/talk/card-text.json")) as { kinds: Record<string, string[]>; emphasis?: Record<string, Entry>; emphasisLimit?: number };
const LOOK = (JSON.parse(read("lib/look/ours.json")) as Record<string, { vars?: Record<string, string> }>).emphasis?.vars ?? {};
const WJ = "⁠";
/** 태그를 빼고 글만(묶음 글자 · 줄이 안 바뀌는 빈칸은 원래 글로) */
const textOf = (html: string) => html.replace(/<wbr\/?>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#x27;/g, "'").split(WJ).join("").replace(/\u00a0/g, " ");
/** 굵은 자리(data-key-value)의 글 — 역할과 함께 */
const keysOf = (html: string) => [...html.matchAll(/<b [^>]*data-key-value="([^"]+)"[^>]*>([\s\S]*?)<\/b>/g)].map((match) => ({ role: match[1]!, text: textOf(match[2]!) }));

async function main() {
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const limit = TABLE.emphasisLimit ?? 0;
  const table = TABLE.emphasis ?? {};

  await rule("1) 카드 종류 표의 모든 종류는 집중 값 역할 또는 '없음' + 까닭을 갖는다 · 표 밖 종류 없음", () => {
    assert.ok(TABLE.emphasis, "data/talk/card-text.json 에 emphasis 표가 없어요");
    for (const kind of Object.keys(TABLE.kinds)) {
      const entry = table[kind];
      assert.ok(entry, `카드 종류 '${kind}'의 집중 값 항목이 없어요(역할 또는 none + 까닭)`);
      const roles = Object.entries(entry.roles ?? {});
      assert.ok(roles.length > 0 !== Boolean(entry.none), `'${kind}': 역할과 none 중 꼭 하나만`);
      if (entry.none) assert.ok(entry.none.trim().length >= 8, `'${kind}': '없음' 까닭이 너무 짧아요`);
      for (const [role, what] of roles) assert.ok(/^[a-z]+$/.test(role) && what.trim().length >= 8, `'${kind}.${role}': 역할 이름(영문 소문자) · 무엇(8자 이상)`);
    }
    for (const kind of Object.keys(table)) assert.ok(kind in TABLE.kinds || kind === "bubble", `표 밖 종류 '${kind}'`);
    assert.ok(table.bubble?.roles?.amount, "말풍선 금액 역할(bubble.amount)");
  });

  await rule("2) 한 카드의 역할 수 ≤ 상한(2 이하) · 칸 고르기는 pair 역할이 있을 때만 · 칸 자리 ≥ 1", () => {
    assert.ok(limit >= 1 && limit <= 2, `emphasisLimit ${limit} — 한 카드에 한두 가지(강조가 죽지 않게)`);
    for (const [kind, entry] of Object.entries(table)) {
      const roles = Object.keys(entry.roles ?? {});
      assert.ok(roles.length <= limit, `'${kind}': 역할 ${roles.length}가지 > ${limit}`);
      assert.equal(Boolean(entry.pairs), roles.includes("pair"), `'${kind}': pairs 는 pair 역할과 함께만`);
      if (entry.pairs) { assert.ok(entry.pairs.length > 0, `'${kind}': 빈 pairs`); assert.ok(limit - (roles.length - 1) >= 1, `'${kind}': 칸 자리가 없어요`); }
      for (const selector of entry.quiet ?? []) assert.ok(selector.trim().length > 0, `'${kind}': 빈 quiet`);
    }
  });

  await rule("3) 생김새 — 굵기 600 이상 · 본문색(검정 쪽) · 어두운 테마 덮개 · 부품 CSS 는 표의 변수만", () => {
    assert.ok(Number(LOOK["--key-weight"]) >= 600, `--key-weight ${LOOK["--key-weight"]} < 600`);
    const hex = /^#([0-9a-f]{6})$/i.exec(LOOK["--key-ink"] ?? "");
    assert.ok(hex, `--key-ink ${LOOK["--key-ink"]} — 밝은 테마 본문색(#rrggbb)`);
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex![1]!.slice(at, at + 2), 16));
    assert.ok(Math.max(r!, g!, b!) <= 0x22, `--key-ink ${LOOK["--key-ink"]} 이 본문색(검정 쪽)이 아니에요`);
    assert.match(LOOK["--key-ink-dark"] ?? "", /^var\(--ui-ink\)$/, "어두운 테마 = 본문색 변수(--ui-ink)");
    assert.ok(existsSync(new URL("../components/talk-key-value.module.css", import.meta.url)), "부품 CSS(components/talk-key-value.module.css)");
    const css = read("components/talk-key-value.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgb|\b[1-9]00\b/i, "CSS 에 숫자 · 색 직접 없음(lib/look/ours.json emphasis 만)");
    assert.match(css, /font-weight:\s*var\(--key-weight\)/, "굵기 = --key-weight");
    assert.match(css, /color:\s*var\(--key-ink\)/, "색 = --key-ink");
    // 2026-12-12 사장님 승인 '토스식 표준' — 가격은 한 단계 크게(크기도 표 한 곳)
    assert.match(LOOK["--key-price-size"] ?? "", /^\d+px$/, "가격 크기(--key-price-size)");
    assert.match(css, /\.key\[data-key-value="price"\]\s*\{[^}]*font-size:\s*var\(--key-price-size\)/, "가격 = 한 단계 큰 크기");
    assert.match(css, /html\[data-app-theme="dark"\][^{]*\{[^}]*color:\s*var\(--key-ink-dark\)/, "어두운 테마 덮개");
    for (const name of new Set(css.match(/--key-[a-z-]+/g) ?? [])) assert.ok(name in LOOK, `CSS 의 ${name} 가 표에 없어요`);
    assert.match(read("components/talk-key-value.tsx"), /oursVars\("emphasis"\)/, "부품은 표의 변수를 style 로 받는다");
  });

  await rule("4) 표의 모든 (종류, 역할)을 화면 코드가 부품으로 쓰고, 코드의 (종류, 역할)은 모두 표에 있다", () => {
    const used = new Set<string>();
    const sources = [...walk("app"), ...walk("components")].filter((path) => path.endsWith(".tsx") && !path.startsWith("app/dev/"));
    for (const path of sources) {
      const source = read(path);
      for (const match of source.matchAll(/<KeyValue kind="([a-z_-]+)" role="([a-z]+)"/g)) used.add(`${match[1]}.${match[2]}`);
      for (const match of source.matchAll(/\{ kind: "([a-z_-]+)", role: "([a-z]+)" \}/g)) used.add(`${match[1]}.${match[2]}`);
      for (const match of source.matchAll(/keyPairs\("([a-z_-]+)"/g)) used.add(`${match[1]}.pair`);
    }
    // 승인 카드 부품은 종류를 view 로 받는다(승인 · 전화) — 그 부품 안의 역할은 두 종류 모두
    const approval = read("components/agent-approval-card.tsx");
    if (/keyPairs\(kind/.test(approval)) { used.add("approval.pair"); used.add("call.pair"); }
    if (/<KeyValue kind=\{kind\} role="site"/.test(approval)) used.add("call.site");
    // 말풍선 — bound-text 가 말풍선 자리에서 감싼다
    if (/BUBBLE_KEY: KeyMark = \{ kind: "bubble", role: "amount" \}/.test(read("components/bound-text.tsx"))) used.add("bubble.amount");
    for (const [kind, entry] of Object.entries(table)) for (const role of Object.keys(entry.roles ?? {})) assert.ok(used.has(`${kind}.${role}`), `표의 '${kind}.${role}'을 그리는 코드가 없어요(KeyValue · keyPairs)`);
    for (const key of used) { const [kind, role] = key.split("."); assert.ok(table[kind!]?.roles?.[role!], `코드가 쓰는 '${key}'가 표에 없어요`); }
    // 손으로 붙인 굵게 — 카드 부품이 값 칸에 font-weight 를 직접 더하지 않았는지(집중 값은 부품 하나)
    assert.doesNotMatch(read("components/talk-compare-card.module.css"), /\.sub\s*\{[^}]*font-weight/, "가격 줄에 손으로 붙인 굵기");
  });

  await rule("5) 칸 고르기 — 칸 순서대로 · 표에 있는 이름만 · 남은 자리까지", async () => {
    const { keyPairs } = await import("../lib/talk/key-values");
    assert.deepEqual([...keyPairs("approval", ["예약자", "받는 사람", "인원", "예약금", "금액"])], ["받는 사람", "예약금"], "승인: 칸 순서대로 둘");
    assert.deepEqual([...keyPairs("approval", ["예약자", "인원"])], [], "표에 없는 칸 이름은 고르지 않는다");
    assert.deepEqual([...keyPairs("call", ["상대", "물을 것", "첫마디"])], ["상대"], "전화: 번호(site)가 한 자리 → 칸 하나");
    assert.deepEqual([...keyPairs("outbound", ["문서", "서명할 사람", "보내는 방법", "기한"])], ["서명할 사람", "기한"], "서명");
    assert.deepEqual([...keyPairs("apply", ["region", "industry", "officeType"])], ["region"], "신청(사무실): 지역");
    assert.deepEqual([...keyPairs("schedule", ["when"])], [], "pair 역할이 없는 종류");
    // 값 줄의 대표 값(first) — 기간 말 + 첫 금액 하나, 괄호 속 · 둘째 값은 옅게 · 낱말 중간의 '월'은 떼지 않는다
    const { keyRanges } = await import("../lib/talk/key-values");
    const pick = (text: string, kind?: "compare") => keyRanges(text, kind).map(([start, end]) => text.slice(start, end));
    assert.deepEqual(pick("1년 240,000원(월 20,000원꼴) · 월 결제 25,000원", "compare"), ["1년 240,000원"]);
    assert.deepEqual(pick("월 33,000원 ~ 월 88,000원", "compare"), ["월 33,000원"]);
    assert.deepEqual(pick("매월 77,000원", "compare"), ["매월 77,000원"]);
    assert.deepEqual(pick("세월 77,000원", "compare"), ["77,000원"]);
    assert.deepEqual(pick("월 33,000원 ~ 월 88,000원"), ["33,000원", "88,000원"], "말풍선(종류 없음)은 금액 꼴 모두 · 기간 말 없음");
  });

  await rule("6) 말풍선 금액 — 금액 · 비율은 모두 굵은 자리 · 다른 글은 굵지 않다 · 글자 그대로 · 묶음 그대로", async () => {
    const { boundText } = await import("../components/bound-text");
    const { lineBreakRuns, BUBBLE_MAX_EM } = await import("../lib/talk/line-breaks");
    const { amountRanges } = await import("../lib/client/amount-highlight");
    const samples = [
      "가장 저렴한 곳은 월 70,000원(부가세 포함)인 가나세무예요.",
      "한도는 7천만 원, 5년(거치 2년), 금리 4.72%예요.",
      "직전 연도 공급대가(매출) 합계가 4,800만 원 이상이면 발행해요.",
      "1억 2천만 원 가운데 23.7%, 3만원이에요.",
      "울산신용보증재단(052-289-2300)에서 알아볼 수 있어요. 12월 16일 개봉이에요.",
      "1. 일반경영안정자금: 한도는 7천만 원이에요.\n2. 혁신성장촉진자금: 한도는 2억 원이에요.",
      "금액이 없는 말풍선이에요.",
    ];
    for (const text of samples) {
      const html = renderToStaticMarkup(createElement("p", null, boundText(text, "bubble") as ReactNode));
      assert.equal(textOf(html), text, `글자가 바뀌었어요: '${text.slice(0, 30)}'`);
      const want = amountRanges(text).map(([start, end]) => text.slice(start, end));
      const got = keysOf(html);
      assert.ok(got.every((key) => key.role === "amount"), `말풍선 굵은 자리 역할 ${got.map((key) => key.role)}`);
      assert.deepEqual(got.map((key) => key.text), want, `굵은 자리 ≠ 금액 꼴: '${text.slice(0, 30)}'`);
      // 묶음(줄이 안 바뀌는 조각) 수 · 사이 빈칸 조각 수는 줄바꿈 묶음(lineBreakRuns)이 정한 그대로 — 굵게가 묶음을 쪼개거나 더하지 않는다
      const runs = lineBreakRuns(text, BUBBLE_MAX_EM);
      assert.equal(html.match(/data-nobreak/g)?.length ?? 0, runs.filter((run) => run.keep).length, `묶음 수: '${text.slice(0, 30)}'`);
      assert.equal(html.match(/data-gap/g)?.length ?? 0, runs.filter((run) => !run.keep && run.gap).length, `사이 빈칸 수: '${text.slice(0, 30)}'`);
    }
    // 카드 자리(place 없음)는 굵게 없다 — 카드는 표의 역할만
    assert.equal(keysOf(renderToStaticMarkup(createElement("p", null, boundText(samples[0]!) as ReactNode))).length, 0, "카드 자리 기본은 굵게 없음");
  });

  await rule("7) 카드 그림 — 값 줄의 금액 · 서류 기한 · 승인 돈 칸 · 전화 번호와 상대 · 예약 때 · 결과 값이 굵고, 부가 정보는 옅다 · 한 줄 ≤ 상한", async () => {
    const { TalkCompareCard } = req("../components/talk-compare-card") as typeof import("../components/talk-compare-card");
    const compare = { title: "서울 강남구 세무 기장료 가격", line: "월 기장료 · 2곳 · 저렴한 순", columns: ["", ""] as [string, string], rows: [], items: [
      { name: "마바세무회계", url: "https://tax.example.kr/1", sub: "월 77,000원(부가세 포함)", source: "tax.example.kr", reviews: 1204, pick: "후기가 가장 많아요" },
      { name: "사아세무", url: "https://tax.example.kr/2", sub: "월 88,000원", source: "tax.example.kr", reviews: 76 },
    ] };
    const html = renderToStaticMarkup(createElement(TalkCompareCard, { compare } as never));
    assert.deepEqual(keysOf(html).map((key) => `${key.role}:${key.text}`), ["price:월 77,000원", "price:월 88,000원"], "비교 카드: 기간 말 + 금액만 굵게(괄호 · 출처 · 후기 수는 옅게)");
    assert.doesNotMatch(html, /data-talk-compare-source=""[^>]*>[^<]*<b|data-talk-compare-reviews=""[^>]*>[^<]*<b/, "출처 · 후기 수는 굵지 않다");
    assert.ok(textOf(html).includes("월 77,000원(부가세 포함)"), "값 줄 글자 그대로");

    const { WorkChecklistCard } = req("../components/work-checklist-card") as typeof import("../components/work-checklist-card");
    const row = (id: string, source: string, due: string | null) => ({ id, name: `서류 ${id}`, status: "customer", statusLabel: "올려 주세요", tone: "warning", source, reason: "", due, where: null, condition: null, files: [], blanks: [] });
    const docs = renderToStaticMarkup(createElement(WorkChecklistCard, { card: { boardId: "b", title: "부가세 신고 서류", line: "", rows: [row("1", "손님 보유", "12월 20일까지"), row("2", "발급", null)], unread: [], transcribed: false, ready: 0, total: 2, makeable: 0 } } as never));
    assert.deepEqual(keysOf(docs).map((key) => `${key.role}:${key.text}`), ["due:12월 20일까지"], "서류: 기한만 굵게(얻는 곳은 옅게)");
    assert.ok(textOf(docs).includes("손님 보유 · 12월 20일까지"), "서류 줄 글자 그대로");

    const { AgentApprovalCard } = req("../components/agent-approval-card") as typeof import("../components/agent-approval-card");
    const approval = renderToStaticMarkup(createElement(AgentApprovalCard, { view: { title: "예약 문의 보내기", verb: "보내기", question: "보낼까요?", site: "dalbit.example", pairs: [{ name: "예약자", value: "가나" }, { name: "인원", value: "2명" }, { name: "예약금", value: "30,000원" }] } }));
    assert.deepEqual(keysOf(approval).map((key) => `${key.role}:${key.text}`), ["pair:30,000원"], "승인: 돈 칸만 굵게(주소 줄 · 다른 칸은 그대로)");

    const { callApprovalView } = await import("../lib/talk/call-card");
    const call = renderToStaticMarkup(createElement(AgentApprovalCard, { view: callApprovalView({ kind: "call", id: "c", title: "영업시간 묻기", line: "", counterpart: "가나 카페", number: "02-000-0000", questions: ["토요일에도 여나요?"], disclosure: "AI가 대신 전화드렸어요.", ticket: "t" } as never) }));
    assert.deepEqual(keysOf(call).map((key) => `${key.role}:${key.text}`), ["site:02-000-0000", "pair:가나 카페"], "전화: 번호 · 상대");

    const { AgentChoiceCard } = req("../components/agent-choice-card") as typeof import("../components/agent-choice-card");
    const schedule = renderToStaticMarkup(createElement(AgentChoiceCard, { view: { question: "할까요?", options: [{ id: "confirm", label: "예약하기" }], head: { title: "매출 정리", line: "매주 월요일 오전 9시", key: { kind: "schedule", role: "when" } } } } as never));
    assert.deepEqual(keysOf(schedule).map((key) => `${key.role}:${key.text}`), ["when:매주 월요일 오전 9시"], "예약: 때");

    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /<KeyValue kind="task" role="result">\{card\.outcome\.value\}<\/KeyValue>/, "끝난 일: 결과 값");
    assert.match(read("app/plan/talk/TalkScheduleCard.tsx"), /key: \{ kind: "schedule", role: "when" \}/, "예약 카드가 때를 표의 역할로 넘긴다");
    for (const [name, markup] of [["비교", html], ["서류", docs], ["승인", approval], ["전화", call]] as const) {
      const roles = new Set(keysOf(markup).map((key) => key.role));
      assert.ok(roles.size <= limit, `${name}: 역할 ${roles.size} > ${limit}`);
    }
  });

  await rule("8) 금액 꼴 읽기 — 조항 번호(제N조 · 제N항 · 제N호)와 '원'으로 시작하는 낱말은 금액이 아니다 · 진짜 금액은 'N(단위)원' 그대로 · 읽는 모든 곳이 같은 꼴", async () => {
    const { amountRanges } = await import("../lib/client/amount-highlight");
    const { keyRanges } = await import("../lib/talk/key-values");
    const { boundText } = await import("../components/bound-text");
    const { keyParts } = await import("../lib/startup-info/highlight");
    // 금액을 읽는 모든 곳(말풍선 굵게 · 카드 값 · 계획서 형광펜 · 창업 정보 형광펜) — 각자 찾은 '원'으로 끝나는 조각
    const readers: [string, (text: string) => string[]][] = [
      ["amountRanges", (text) => amountRanges(text).map(([start, end]) => text.slice(start, end))],
      ["keyRanges", (text) => keyRanges(text).map(([start, end]) => text.slice(start, end))],
      ["keyRanges(compare)", (text) => keyRanges(text, "compare").map(([start, end]) => text.slice(start, end))],
      ["boundText(bubble)", (text) => keysOf(renderToStaticMarkup(createElement("p", null, boundText(text, "bubble") as ReactNode))).map((key) => key.text)],
      // 창업 정보 형광펜은 금액 앞뒤의 '최대 · 이상 · 이하 …'까지 한 조각으로 칠한다(그 파일의 BEFORE · AFTER) — 금액 꼴만 견준다
      ["startup keyParts", (text) => keyParts(text).filter((part) => part.key).map((part) => part.text.replace(/^(?:(?:최대|최고|총|약|연간?|월)\s?)/, "").replace(/\s?(?:이내|이하|이상|내외|미만|안팎|한도)$/, ""))],
    ];
    const wons = (found: string[]) => found.filter((piece) => /원/.test(piece));
    // (1) 금액이 아닌 것 — 앞(조항 번호 · 조 단위처럼 보이는 수 · 맨 수) × 뒤('원'으로 시작하는 낱말)
    const heads = ["제7조 ", "제12조 ", "제2항 ", "제3호 ", "7조 ", "3조 ", "3"];
    const words = ["원상복구", "원칙", "원래", "원인을", "원본", "원문", "원하는", "원했어요", "원리", "원형", "원서", "원고", "원작", "원천", "원룸", "원두", "원료", "원활", "원가", "원만한"];
    for (const head of heads) for (const word of words) for (const text of [`${head}${word}`, `계약서 ${head}${word} 조항은 꼭 읽어 보세요.`]) {
      for (const [name, read] of readers) assert.deepEqual(wons(read(text)), [], `${name}: '${text}'의 '원'을 금액으로 읽었어요`);
    }
    // (2) 진짜 금액 — 수 × 띄어쓰기 × 뒤에 오는 말
    const numbers = ["7조", "3만", "1,500", "2억", "5천", "1억 2천만", "4.5만"];
    const tails = ["", ".", ",", ")", "(부가세 포함)", "이에요", "입니다", "이고", "을", "이", "은", "의", "에", "으로", "짜리", "대", "권", "씩", "가량", "어치", "상당", "부터", "까지", "인데", "정도", "이상", "이하", "미만", " 정도", " 들어요"];
    for (const number of numbers) for (const space of ["", " "]) for (const tail of tails) {
      if (number === "1,500" && space === " ") continue; // '1,500 원'은 쓰지 않는 꼴 — 띄어쓰기는 단위 뒤에서만 본다
      const amount = `${number}${space}원`;
      for (const text of [`${amount}${tail}`, `보증금은 ${amount}${tail} 남아요`]) {
        for (const [name, read] of readers) {
          if (name === "keyRanges(compare)" && text !== `${amount}${tail}`) continue; // 비교 카드 값은 값 줄의 첫 금액만 — 문장 꼴은 말풍선 쪽이 본다
          assert.deepEqual(wons(read(text)), [amount], `${name}: '${text}' → ${JSON.stringify(read(text))}`);
        }
      }
    }
    // (3) 섞인 글 — 조항 번호와 진짜 금액이 함께
    const mixed: [string, string[]][] = [["제3조에 따라 보증금 3만 원을 돌려줘요.", ["3만 원"]], ["제7조 원상복구 비용은 2억 원이에요.", ["2억 원"]], ["제2항 원칙에 따라 월 77,000원(부가세 포함)이에요.", ["77,000원"]],
      // '제'로 끝나는 낱말 뒤 · 받을 말 표 밖의 뒷말 — 진짜 금액(2026-12-20 PR #961 대조: '결제 9,900원' · '1,000원마다'가 굵게 안 보였다 · 전체 표는 scripts/rule-amount-shape.test.ts)
      ["결제 9,900원이에요.", ["9,900원"]], ["소득공제 500만 원까지 받아요.", ["500만 원"]], ["1,000원마다 1점이 쌓여요.", ["1,000원"]], ["제7조에 따라 결제 4만 원마다 환불해요.", ["4만 원"]]];
    for (const [text, want] of mixed) for (const [name, read] of readers) {
      if (name === "keyRanges(compare)") continue;
      assert.deepEqual(wons(read(text)), want, `${name}: '${text}'`);
    }
    // (4) 금액 꼴은 한 곳 — '조'를 돈 단위로 읽는 꼴은 lib/client/amount-highlight.ts 의 끝 꼴(WON_END)을 함께 쓴다(따로 된 꼴이 '원상복구'를 다시 금액으로 읽지 않게)
    const owner = "lib/client/amount-highlight.ts";
    assert.match(read(owner), /export const WON_END\b/, "금액 끝 꼴(WON_END)을 한 곳에서 내보낸다");
    for (const path of [...walk("lib"), ...walk("components"), ...walk("app")]) {
      if (path === owner) continue;
      const source = read(path);
      // 한 줄에 수 꼴(\d) · '조'를 단위로 든 꼴 · '원'이 함께 있는 곳 = 금액(…조 원) 꼴. 수만 읽는 꼴(조 · 억 · 만 단위 숫자 읽기)은 '원'이 없어 해당 없음
      const lines = source.split("\n").filter((line) => /\\d/.test(line) && /\[[^\]]*조[^\]]*\]|\(\?:조\||[^가-힣]조\|억/.test(line) && /원/.test(line.replace(/\/\/.*$|\/\*.*?\*\//g, "")));
      if (!lines.length) continue;
      assert.match(source, /WON_END/, `${path}: '조'를 돈 단위로 읽는 금액 꼴이 ${owner} 의 WON_END 를 쓰지 않아요 — ${lines[0]!.trim().slice(0, 80)}`);
    }
  });

  /*
   * 9) 화면 규칙이 쓰는 앱 값은 앱이 쓰는 값 그대로 — scripts/ui-rules.d 는 앱 코드(.ts · .tsx)를 글로 읽어 정규식으로 값을 뽑지 않고, 그 모듈이 내보낸 값을 받는다(scripts/ui-rules-app-value.mjs).
   *    2026-12-20 PR #961: lib/client/amount-highlight.ts 의 금액 꼴을 글자 그대로 쓴 /…/g 에서 new RegExp(…) 로 바꾸자, key-values.mjs 가 'const AMOUNT = /(.+)/g;' 로 읽던 꼴이 빈 글이 되어
   *    빈 꼴이 말풍선마다 빈 자리를 금액으로 세고 굵게가 멀쩡한 말풍선 60칸을 위반으로 셌다(화면 규칙 CI). 앱 쪽 모양이 바뀌면 검사가 조용히 엉뚱해지는 길을 막는다.
   *    ① ui-rules.d 의 어느 규칙도 앱 코드(.ts · .tsx)를 readFileSync 로 읽지 않는다 ② 금액 꼴(key-values.mjs AMOUNT) = 앱 꼴(AMOUNT_SOURCE) · 빈 글에 맞지 않는다 · 말풍선 글에서 앱과 같은 자리를 읽는다
   *    ③ 줄 폭(line-break-binding.mjs TAG_LINE_EM) = 앱 값
   */
  await rule("9) 화면 규칙이 쓰는 앱 값은 앱 값 그대로 — ui-rules.d 는 앱 코드를 글로 읽지 않는다 · 금액 꼴 · 줄 폭이 앱과 같다", async () => {
    const dir = "scripts/ui-rules.d";
    const textReads: string[] = [];
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      if (!name.endsWith(".mjs")) continue;
      const source = read(`${dir}/${name}`);
      for (const match of source.matchAll(/readFileSync\(\s*new URL\(\s*["'`]([^"'`]+\.tsx?)["'`]/g)) textReads.push(`${name}: ${match[1]}`);
    }
    assert.deepEqual(textReads, [], `화면 규칙이 앱 코드를 글로 읽어요(내보낸 값을 받을 것 — scripts/ui-rules-app-value.mjs): ${textReads.join(" · ")}`);
    const app = await import("../lib/client/amount-highlight");
    const keyValues = (await import("./ui-rules.d/key-values.mjs" as string)) as { AMOUNT?: string };
    assert.equal(typeof app.AMOUNT_SOURCE, "string", "lib/client/amount-highlight.ts 가 금액 꼴(AMOUNT_SOURCE)을 내보낸다");
    assert.equal(keyValues.AMOUNT, app.AMOUNT_SOURCE, "화면 규칙의 금액 꼴 = 앱 꼴");
    assert.ok(keyValues.AMOUNT && !new RegExp(keyValues.AMOUNT).test(""), "화면 규칙의 금액 꼴이 비었거나 빈 글에 맞아요");
    // 화면 규칙이 실제로 본 말풍선 글(2026-12-20 CI) — 브라우저 안의 셈(새 RegExp(꼴, "g") · 빈칸 뺌)이 앱의 금액 자리와 같다
    const bubbles = ["가장 저렴한 곳은 월 77,000원인 마바세무회계(이마바 세무사)예요.", "가장 저렴한 값(월 88,000원)인 곳 중 후기가 가장 많은 곳이에요.", "한도는 1억 2천만 원이고, 첫 달은 3천 500원만 내요. 금리는 연 5.72%예요.", "간이과세자는 연 매출 4,800만 원 미만이면 세금계산서를 못 끊어요. 부가세는 3.3%예요.", "계약서 제7조 원상복구 조항을 보세요. 결제 9,900원이에요."];
    for (const text of bubbles) {
      const ui: string[] = [...text.matchAll(new RegExp(keyValues.AMOUNT!, "g"))].map((match) => match[0].replace(/\s+/g, ""));
      const own = app.amountRanges(text).map(([from, to]) => text.slice(from, to).replace(/\s+/g, ""));
      assert.deepEqual(ui, own, `화면 규칙 셈 ≠ 앱 셈: '${text}'`);
      assert.ok(own.length > 0, `금액이 하나도 안 읽혀요: '${text}'`);
    }
    const lineApp = await import("../lib/talk/line-breaks");
    const lineRule = (await import("./ui-rules.d/line-break-binding.mjs" as string)) as { TAG_LINE_EM?: number };
    assert.equal(lineRule.TAG_LINE_EM, lineApp.TAG_LINE_EM, "화면 규칙의 줄 폭(TAG_LINE_EM) = 앱 값");
  });

  await rule("10) 글 속 값을 굵게 하는 카드는 지금 보여 주는 줄에 굵은 자리가 있다 — 값이 말(무료)이어도 · 낱말 첫머리에서만 · 글자 그대로", async () => {
    const { boundText } = await import("../components/bound-text");
    const { planOfferLine } = await import("../lib/talk/paid-offers");
    const show = (text: string) => { const html = renderToStaticMarkup(createElement("p", null, boundText(text, undefined, { kind: "confirm-plan", role: "price" }) as ReactNode)); assert.equal(textOf(html), text, "글자 그대로"); return keysOf(html).map((key) => `${key.role}:${key.text}`); };
    assert.match(read("app/plan/talk/TalkCards.tsx"), /boundText\(state\.line, undefined, \{ kind: "confirm-plan", role: "price" \}\)/, "사업계획서 카드의 줄은 이 길로 그린다");
    assert.deepEqual(show(planOfferLine()), ["price:무료"], `카드 줄 '${planOfferLine()}'`);
    assert.deepEqual(show("전체 9,900원 · 첫 장은 무료예요"), ["price:9,900원", "price:무료"], "금액과 말이 함께면 앞에서부터");
    assert.deepEqual(show("유무료 구분 없이 써요"), [], "낱말 가운데는 떼지 않는다");
    for (const [kind, entry] of Object.entries(table)) if (entry.words) { assert.ok(entry.roles?.price, `'${kind}': words 는 값(price) 역할과 함께만`); assert.ok(entry.words.length > 0 && entry.words.every((word) => word.trim().length >= 2), `'${kind}': 빈 words`); }
  });

  if (failed) { console.log(`\nrule-key-values: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-key-values: 집중 값 규칙 10개 통과");
}
void main();
