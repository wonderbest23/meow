import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
import { makeCheck, makeContrastProbe, NO_PHONE_FRAME, phoneFrameExemption } from "./ui-rules-check.mjs";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다
import { FOLDER_WIDTHS } from "./ui-rules-folder.mjs";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다
import { knownMismatchVerdict, KNOWN_MISMATCHES } from "./ui-rules.d/registry-driven.mjs";
import { ENTRIES, MEASURE_WIDTHS, TOLERANCE } from "../lib/measured/index.mjs";

/** 폭은 화면 규칙과 같은 목록에서(숫자를 따로 적지 않는다) — 휴대폰 · 넓은 화면 · 휴대폰(큰 것) */
const [PHONE, DESK] = FOLDER_WIDTHS as [number, number];
const PHONE_BIG = MEASURE_WIDTHS[1];
const INNER = 430; // 가짜 휴대폰 틀 안쪽 폭
const phoneWidth = (w: number) => w !== DESK;

/*
 * 규칙 시험 — 공통 검사(check)에 빠져나갈 길이 없다(2026-12-05 #684 리뷰).
 *   리뷰가 찾은 것: check 의 collect 옵션이 위반을 다른 배열로 보내고 본 화면 목록에서도 뺐다 → { noPhoneFrame: true, collect: [] } 로 /plan/talk 의 공통 검사가 위반 0 · 화면 0 이 됐다.
 *   1) 그 호출을 그대로 해도 위반은 전체 위반으로 간다 — 허용되지 않은 noPhoneFrame · 모르는 옵션(collect)도 위반 · 휴대폰 틀 규칙도 돈다 · 본 화면 목록에 남는다
 *   2) 휴대폰 틀 규칙을 빼는 것은 NO_PHONE_FRAME 주소 · 넓은 폭 · 소개 사이트 화면이 모두 맞을 때만('/' 를 375 에서 빼면 '휴대폰 폭인데 틀이 있다'를 못 본다)
 *   3) 뺐을 때 넘침은 전체 폭으로 본다(fullWidth) — '다른 공통 검사는 그대로 돈다'가 참이다(예전에는 1440 이라 넘침 묶음(W<=440)이 돌지 않았다)
 *   4) 자기 시험(contrastProbe)은 넣은 입력칸이 대비로 잡히는지만 참/거짓 — 위반 배열을 받지 않는다
 *   5) 소스: check 는 makeCheck 한 곳에서만 만들고, 어느 화면 규칙도 check 에 collect 를 넘기지 않는다
 *   6) 알려진 불일치(known-mismatches.json)는 기록한 code 그대로일 때만 통과 — code 에서도 벗어나면 떨어진다
 */

type Item = { rule: string; what: string; detail: string };
function fakePage({ path, introSite }: { path: string; introSite: boolean }) {
  const evaluated: string[] = [];
  const page = {
    evaluated,
    async evaluate(script: string) {
      evaluated.push(String(script));
      if (String(script).includes("location.pathname")) return { path, introSite };
      return undefined;
    },
  };
  return page;
}
function harness(found: Item[] = [{ rule: "대비", what: "입력칸", detail: "1.00:1" }]) {
  const violations: string[] = [], seenScreens: string[] = [], frameCalls: string[] = [], commonCalls: Array<{ width: number; fullWidth: boolean }> = [];
  const check = makeCheck({
    violations, seenScreens, phoneWidth,
    checkPhoneFrame: async (_page: unknown, screen: string, viewport: number) => { frameCalls.push(`${screen}@${viewport}`); return phoneWidth(viewport) ? viewport : INNER; },
    commonChecks: async (_page: unknown, width: number, { fullWidth }: { fullWidth: boolean }) => { commonCalls.push({ width, fullWidth }); return found; },
  });
  return { check, violations, seenScreens, frameCalls, commonCalls };
}

async function main() {
  // 1) 리뷰가 보인 탈출 그대로 — 이제 막힌다
  {
    const h = harness();
    const collect: string[] = [];
    await h.check(fakePage({ path: "/plan/talk", introSite: false }), "자율 채팅", DESK, { noPhoneFrame: true, collect });
    assert.equal(collect.length, 0, "collect 로 위반이 빠져나가지 않는다");
    assert.ok(h.violations.some((v) => v.includes("모르는 옵션 'collect'")), "모르는 옵션은 위반");
    assert.ok(h.violations.some((v) => v.includes("NO_PHONE_FRAME 에 까닭이 있는 주소만(/plan/talk)")), "허용 안 된 noPhoneFrame 은 전체 위반으로");
    assert.ok(h.violations.some((v) => v.includes("대비: 입력칸")), "공통 검사 위반이 전체 위반으로 간다");
    assert.deepEqual(h.frameCalls, [`자율 채팅@${DESK}`], "허용 안 되면 휴대폰 틀 규칙이 그대로 돈다");
    assert.deepEqual(h.commonCalls, [{ width: INNER, fullWidth: false }], "틀 안 폭(430)으로 공통 검사");
    assert.deepEqual(h.seenScreens, [`자율 채팅@${DESK}`], "본 화면 목록에 남는다");
  }
  // 옵션 없이도, 다른 어떤 옵션 이름으로도 위반이 빠지지 않는다
  for (const key of ["collect", "sink", "violations", "quiet"]) {
    const h = harness();
    await h.check(fakePage({ path: "/", introSite: true }), "첫 화면", PHONE, { [key]: [] });
    assert.ok(h.violations.some((v) => v.includes(`모르는 옵션 '${key}'`)), `옵션 ${key} 는 위반`);
    assert.ok(h.violations.some((v) => v.includes("대비: 입력칸")), `옵션 ${key} 를 줘도 공통 검사 위반은 전체 위반으로`);
    assert.deepEqual(h.seenScreens, [`첫 화면@${PHONE}`]);
  }

  // 2) 휴대폰 틀 규칙을 빼는 조건 — 셋이 모두 맞을 때만
  assert.equal(phoneFrameExemption({ path: "/", viewport: DESK, phone: false, introSite: true }), null, "넓은 화면의 소개 사이트 '/' 는 뺀다");
  assert.match(phoneFrameExemption({ path: "/", viewport: PHONE, phone: true, introSite: true }), /넓은 화면/, "'/' 라도 휴대폰 폭은 안 뺀다");
  assert.match(phoneFrameExemption({ path: "/", viewport: PHONE_BIG, phone: true, introSite: true }), /넓은 화면/);
  assert.match(phoneFrameExemption({ path: "/", viewport: DESK, phone: false, introSite: false }), /소개 사이트/, "'/' 라도 소개 사이트 화면이 아니면 안 뺀다");
  assert.match(phoneFrameExemption({ path: "/plan/talk", viewport: DESK, phone: false, introSite: true }), /NO_PHONE_FRAME/, "목록에 없는 주소는 안 뺀다");
  assert.match(phoneFrameExemption({ path: "constructor", viewport: DESK, phone: false, introSite: true }), /NO_PHONE_FRAME/, "객체 기본 속성 이름도 목록이 아니다");
  for (const [path, why] of Object.entries(NO_PHONE_FRAME)) assert.ok(String(why).length > 10, `${path} 까닭 한 줄`);
  {
    // '/' 를 375 에서 빼려 하면 위반 + '휴대폰 폭인데 틀이 있다' 검사(휴대폰 틀 규칙)가 그대로 돈다
    const h = harness([]);
    await h.check(fakePage({ path: "/", introSite: true }), "새 소개 화면", PHONE, { noPhoneFrame: true });
    assert.ok(h.violations.some((v) => v.startsWith(`${PHONE}px · 새 소개 화면 · 휴대폰 틀:`) && v.includes("넓은 화면")), "휴대폰 폭에서 noPhoneFrame 은 위반");
    assert.deepEqual(h.frameCalls, [`새 소개 화면@${PHONE}`], "휴대폰 틀 규칙(틀이 없어야 한다)이 돈다");
    assert.deepEqual(h.commonCalls, [{ width: PHONE, fullWidth: false }]);
  }
  {
    // '/' 1440 인데 소개 사이트가 아니면(스위치 꺼진 옛 첫 화면) 빼지 않는다
    const h = harness([]);
    await h.check(fakePage({ path: "/", introSite: false }), "첫 화면", DESK, { noPhoneFrame: true });
    assert.ok(h.violations.some((v) => v.includes("소개 사이트 화면([data-intro-site])에서만")));
    assert.deepEqual(h.frameCalls, [`첫 화면@${DESK}`]);
  }

  // 3) 허용되면 휴대폰 틀 규칙만 빠지고, 공통 검사는 전체 폭(넘침 포함)으로 돈다
  {
    const wide = `가로 ${DESK + 60}px > ${DESK}px`;
    const h = harness([{ rule: "넘침", what: "화면 전체", detail: wide }]);
    await h.check(fakePage({ path: "/", introSite: true }), `새 소개 화면(${DESK})`, DESK, { noPhoneFrame: true });
    assert.deepEqual(h.frameCalls, [], "휴대폰 틀 규칙만 뺀다");
    assert.deepEqual(h.commonCalls, [{ width: DESK, fullWidth: true }], "넘침도 전체 폭으로 본다");
    assert.deepEqual(h.violations, [`${DESK}px · 새 소개 화면(${DESK}) · 넘침: 화면 전체 — ${wide}`]);
    assert.deepEqual(h.seenScreens, [`새 소개 화면(${DESK})@${DESK}`]);
  }
  {
    // 보통 화면 — 휴대폰 틀 규칙 → 그 안쪽 폭으로 공통 검사
    const h = harness([]);
    await h.check(fakePage({ path: "/plan", introSite: false }), "대화", DESK);
    assert.deepEqual(h.frameCalls, [`대화@${DESK}`]);
    assert.deepEqual(h.commonCalls, [{ width: INNER, fullWidth: false }]);
    assert.deepEqual(h.violations, []);
  }
  {
    // 공통 검사가 터지면 '검사 실패' 위반(조용히 0 이 아니다)
    const violations: string[] = [], seenScreens: string[] = [];
    const check = makeCheck({ violations, seenScreens, phoneWidth, checkPhoneFrame: async () => PHONE, commonChecks: async () => { throw new Error("깨짐"); } });
    await check(fakePage({ path: "/plan", introSite: false }), "대화", PHONE);
    assert.ok(violations.some((v) => v.includes("검사 실패")));
  }

  // 4) 자기 시험 — 넣은 입력칸이 대비로 잡혀야 true, 넣고 지운다
  {
    const page = fakePage({ path: "/", introSite: true });
    const probe = makeContrastProbe(async (_p: unknown, _w: number) => [{ rule: "대비", what: "대비 시험", detail: "1.00:1" }]);
    assert.equal(await probe(page, DESK, { fullWidth: true }), true);
    assert.ok(page.evaluated[0].includes("__contrast_probe") && page.evaluated.at(-1)!.includes("remove()"), "넣고 지운다");
    assert.equal(await makeContrastProbe(async () => [{ rule: "대비", what: "다른 입력칸", detail: "" }])(page, DESK), false, "다른 칸의 대비 위반으로 통과하지 않는다");
    assert.equal(await makeContrastProbe(async () => [])(page, DESK), false);
    assert.equal(makeContrastProbe.length, 1, "자기 시험은 공통 검사만 받는다(위반 배열 없음)");
  }

  // 5) 소스 — check 는 makeCheck 한 곳, 어느 화면 규칙도 check 에 collect 를 넘기지 않는다
  {
    const dir = new URL("./", import.meta.url), ruleDir = new URL("./ui-rules.d/", import.meta.url);
    const files = [
      ...readdirSync(dir).filter((f) => /^ui-rules.*\.mjs$/.test(f)).map((f) => [f, readFileSync(new URL(f, dir), "utf8")] as const),
      ...readdirSync(ruleDir).filter((f) => f.endsWith(".mjs")).map((f) => [`ui-rules.d/${f}`, readFileSync(new URL(f, ruleDir), "utf8")] as const),
    ];
    const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const [name, src] of files) {
      assert.doesNotMatch(code(src), /\bcollect\s*:/, `${name}: check 에 collect 를 넘기지 않는다`);
      if (name !== "ui-rules-check.mjs") assert.doesNotMatch(code(src), /function check\s*\(/, `${name}: check 를 따로 만들지 않는다(makeCheck 한 곳)`);
    }
    const makers = files.flatMap(([name, src]) => (code(src).match(/makeCheck\(/g) ?? []).map(() => name)).filter((n) => n !== "ui-rules-check.mjs");
    assert.deepEqual(makers, ["ui-rules.mjs"], "makeCheck 는 ui-rules.mjs 에서 한 번");
    const main = code(readFileSync(new URL("./ui-rules.mjs", import.meta.url), "utf8"));
    assert.match(main, /if \(W <= 440 \|\| FULL\) \{/, "넘침 묶음은 휴대폰 폭 또는 전체 폭(FULL)에서 돈다");
    assert.match(main, /page\.evaluate\(CHECK\(width, fullWidth\)\)/, "공통 검사에 fullWidth 를 넘긴다");
    assert.doesNotMatch(main, /NO_PHONE_FRAME\s*=/, "NO_PHONE_FRAME 은 ui-rules-check.mjs 한 곳");
  }

  // 6) 알려진 불일치 — 기록한 code 그대로일 때만 통과
  {
    const known = KNOWN_MISMATCHES as Record<string, { value: unknown; code: unknown; fixIn: string }>;
    const width = ENTRIES.find((x) => x.id === "doc11/6/securityPill.firstWidthWide")!;
    const row = known["doc11/6/securityPill.firstWidthWide"], code = row.code as number, table = width.value as number;
    assert.equal(knownMismatchVerdict(width, code, row).kind, "known");
    assert.equal(knownMismatchVerdict(width, code + TOLERANCE.px * 0.8, row).kind, "known", "오차(±1px) 안");
    assert.equal(knownMismatchVerdict(width, code + TOLERANCE.px * 2, row).kind, "drift", "오차 밖이면 떨어진다");
    assert.equal(knownMismatchVerdict(width, code + (table - code) / 7, row).kind, "drift", "예전에 적어 둔 값(CI 와 18.7 차이)처럼 code 에서 벗어나면 떨어진다");
    assert.equal(knownMismatchVerdict(width, table - TOLERANCE.px / 2, row).kind, "fixed", "표와 맞으면 지우라고 떨어진다");
    assert.equal(knownMismatchVerdict(width, null, row).kind, "drift", "못 찾으면(없음) 통과가 아니다");
    const range = ENTRIES.find((x) => x.id === "doc10/12-9/pairLabel.fontSize")!;
    const rangeRow = known["doc10/12-9/pairLabel.fontSize"], font = rangeRow.code as number, [, top] = range.range as [number, number];
    assert.equal(knownMismatchVerdict(range, `${font}px`, rangeRow).kind, "known");
    assert.equal(knownMismatchVerdict(range, `${font + 1}px`, rangeRow).kind, "drift", "글자 크기는 오차 0");
    assert.equal(knownMismatchVerdict(range, `${top}px`, rangeRow).kind, "fixed", "범위 안이면 맞음");
    const text = ENTRIES.find((x) => x.id === "doc10/2-9-addendum/browserCard.button")!;
    assert.equal(knownMismatchVerdict(text, "열기", { value: "브라우저 열기", code: "열기", fixIn: "시험" }).kind, "known");
    assert.equal(knownMismatchVerdict(text, "열어 보기", { value: "브라우저 열기", code: "열기", fixIn: "시험" }).kind, "drift");
    // 지금 목록의 code 는 모두 자기 자신과 맞고(잰 꼴) 표와는 다르다
    for (const [id, r] of Object.entries(KNOWN_MISMATCHES as Record<string, { code: unknown }>)) {
      const e = ENTRIES.find((x) => x.id === id)!;
      const got = e.where?.css === "font-size" && typeof r.code === "number" ? `${r.code}px` : r.code;
      assert.equal(knownMismatchVerdict(e, got, r).kind, "known", `${id} code ${JSON.stringify(r.code)} 는 잰 꼴로 그대로 통과`);
    }
  }

  console.log("ui-rules-check: 공통 검사에 빠져나갈 길 없음(collect 막힘 · 틀 빼기 3조건 · 전체 폭 넘침 · 자기 시험 분리) · 알려진 불일치는 code 그대로일 때만 — ok");
}

void main().catch((error) => { console.error(error); process.exit(1); });
