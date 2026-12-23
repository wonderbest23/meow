import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mv } from "../lib/measured/index.mjs";
import { TALK_FAIL_KINDS, TALK_FAIL_TABLE, talkFailBandLink } from "../lib/talk/fail-table";
import { MY_SUB_SCREENS } from "../lib/prefs/settings-menu";
import { agreedNow, consentBand, reopenSend, sendMark } from "../lib/talk/send-fail";
import { TALK_SEARCH } from "../lib/talk/search";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
import { lineRows as lineRowsRaw } from "./ui-rules-lines.mjs";
import type { TalkMessage } from "../lib/talk/protocol";
import { cssRules, declOf, makeSources, mayBePressed, pressSet, readSources, splitTop, transitionMoves, type CssRule, type Sources } from "./lib/press-hosts";
// 이름 통째로 불러온다 — 15 는 앱 안 표시의 이름 · 붙이는 함수가 없을 때도 그 칸 하나만 빨갛게 뜬다
import * as pressReset from "../lib/client/press-reset";

/*
 * 규칙: 누르는 느낌 · 간격 · 정렬(2026-12-22 사장님 — "버튼류 눌러지는 애니메이션효과 … 사용감이랑 직결되는 문제", 캡처 둘: 두 줄 안내 띠가 가운데 맞춤으로 흐트러짐 ·
 *   '전송 안 됨'이 제 말풍선보다 아래 말풍선에 더 붙음). 사례를 고치지 않고 어긴 일반 규칙을 건다.
 *   값은 참고 앱 코드 표(lib/measured/registry.json tokens/motion.* · talk/*) 한 곳 — 이 시험은 숫자를 적지 않고 표에서 읽는다.
 *   화면 쪽(계산된 간격 · 정렬 · 누른 동안의 크기)은 scripts/ui-rules.d/press-feel-spacing.mjs 가 진짜 대화 화면에서 잰다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 누름 값 한 곳 — 전역 변수(--press-scale · --press-in · --press-out · --press-ease)가 표의 press-dim 값이고, 전역 누름 규칙은 그 변수만 쓴다 · 두 번 눌러 확대 없음
 *   2) 앱의 모든 CSS(app · components — 옛 화면도 같은 규칙)의 :active 는 크기를 scale 속성 + 변수로만 줄인다 — 날 숫자 없음 · transform: scale 없음(전역 규칙과 겹쳐 두 번 줄지 않게).
 *      예외는 이름 붙인 하나(끄는 동안 '커지는' 슬라이더 알)뿐 — 그 하나가 맞는지 · 나머지가 그대로 걸리는지도 여기서 본다
 *   3) 누르면 줄어드는 것은 뚝 바뀌지 않는다 — 그 요소의 transition 에 scale 이 있다 · 부품이 제 줄로 줄일 때는 누르는 시간(--press-in)도 그 줄에 · 보기 칩은 색도 같은 시간으로
 *   4) 움직임 줄이기 — 줄어듦이 꺼지고(변수 1) transition 도 함께 줄인다 · 작은 로딩 회전 예외는 그대로 ·
 *      표에서 온 부품 누름 변수(부품 뿌리의 style 로 들어와 전역 블록이 못 바꾼다)로 줄어드는 줄은 같은 파일의 움직임 줄이기 블록에서 되돌린다
 *   5) 스위치 — 알 · 바탕이 표의 toggle-spring 값
 *   6) 아이콘 + 글 띠 — 글은 가운데 맞춤이 아니다(줄이 넘치면 왼쪽에서 시작) · 아이콘은 첫 줄 높이 · 한 줄 띠의 잰 값(높이 · 안쪽)은 그대로
 *  6b) 띠 안 링크 · 줄 묶기(2026-12-22 PR 검사: 검사 기계 글꼴 · 320 에서 [동의하기]가 셋째 줄 첫머리로 넘어가 6 밀림 · 한 줄 띠를 두 줄로 셈) —
 *      줄 안 링크의 앞 간격은 상자 여백이 아니다(줄 맨 앞으로 넘어가면 그만큼 밀린다 — 띄어쓰기는 줄 맨 앞에서 사라진다) ·
 *      화면 규칙의 줄 묶기(scripts/ui-rules-lines.mjs)는 글꼴을 타지 않는다 — 같은 줄의 글 상자와 링크 상자는 위끝이 달라도 한 줄, 글 상자가 줄 간격보다 커서 이웃 줄과 조금 겹쳐도 다른 줄
 *   7) 상태 줄 다음의 말풍선은 새 무리 — 쪽이 바뀔 때의 간격(상태 줄 위 간격보다 넓다) · 이은 모서리 없음
 *   8) 동의로 거절된 띠에는 동의 화면으로 가는 링크 — 실패 표의 다음 행동이 consent 인 줄 모두 · 띠 문구는 그대로 · 다시 열어도 붙는다 · 그 사이 동의했으면 띠를 다시 띄우지 않는다
 *   9) 다시 열 때의 동의 상태는 이 화면에 걸린 동의 붙잡기에게 묻는다(들어올 때 읽는 상태를 같이 쓴다 — 대화 화면이 새 서버 주소를 부르지 않는다)
 *  10) 말풍선 위 꼬리표(찾아보기 · 직원 연결 아이디어에서 고른 일 — 2026-12-22 사장님 "이런것도 간격이 이게맞아..?": 두 줄이 말풍선과 따로 놀았다) —
 *      한 줄 글(칸으로 쪼개지 않는다) · 글 끝은 말풍선 글 끝(옆 안쪽 여백을 변수 하나로 같이 읽는다) · 제 말풍선에 붙고 위 말과는 그 두 배 넘게(꼬리표 달린 말은 새 무리) ·
 *      넘치면 줄 끝(이름)에서 말줄임 · 가운뎃점은 꾸밈이고 글에는 쉼표(낭독)
 *  11) 전역 누름에 걸리는 것은 뚝 줄지 않는다(2026-12-22 다른 모델 대조: 공통 단추의 제 transition 이 전역 누름의 transition 을 덮었다) —
 *      누르는 것에 닿을 수 있는 규칙이 transition 을 적으면 scale 도 함께 적는다. 누르는 것인지는 쓰는 쪽(TSX)까지 읽어 가리고, 모르면 누르는 것으로 본다(scripts/lib/press-hosts.ts)
 * 11b) 그 가리개의 자기 시험 — 누르는 태그 · 부품에 넘김 · 변수에 담음 · 통째로 넘김 · role · 펼침 · 못 찾음은 '누르는 것', 누르지 않는 태그에만 붙은 것 · 꾸밈 요소 · 아이콘만 '아님'
 *  12) 띠의 링크([동의하기])로 나갔다 돌아오면 입력칸에 쓰던 글이 그대로 — 이 탭에 한 번만 맡긴다 · 같은 대화에만 · 저절로 보내지 않는다(lib/talk/draft-keep.ts) · 맡긴 계정에게만(scripts/rule-device-talk-owner.test.ts 8)
 *  13) 늦게 온 동의 확인이 더 새 띠를 덮지 않는다 — 띠를 바꿀 때마다 차례 번호가 올라가고, 기다린 사이 번호가 바뀌었으면 옛 띠를 띄우지 않는다
 *  15) 길게 눌러도 조용하다(2026-12-23 운영 iOS: [신청서 열기]를 길게 누르면 단추 글자가 선택되고 돋보기가 떴다 · 아래 탭을 길게 누르면 시스템 링크 메뉴가 떴다) —
 *      누르는 것의 글자는 선택되지 않고 시스템 메뉴가 뜨지 않고, 끌어 옮기려는 듯 떠오르지도 않는다(앱 안 링크 · 누르는 것 안의 그림). 단추류(전역 누름이 고르는 것에서 링크만 뺀 전부)는 어디서나, 앱 안 링크(같은 사이트 안으로 가는 주소: / · # · ? 로 시작. // 는 바깥)는 앱(iOS · 안드로이드) 안에서만
 *      (웹 브라우저의 링크 메뉴 — 새 탭에서 열기 · 링크 복사 — 는 그대로). 바깥으로 나가는 링크 · 전화 · 메일 링크(복사 · 공유)와 글 칸(쓰고 · 고르고 · 붙여 넣기)은 그대로.
 *      앱의 다른 CSS 가 누르는 것의 글자 선택을 되살리지 않는다(이름 붙인 것뿐) · 링크(a)나 화면 전체(html · body · :root · *)의 길게 누르기 메뉴를 끄지 않는다(바깥으로 나가는 링크의 복사 · 공유 — 이 속성은 크롬에 없어 화면 규칙이 재지 못한다). 화면 쪽은 press-feel-spacing ⑨ 가 진짜 요소의 계산된 값으로 잰다
 *  14) 누르는 것 안의 누르는 것 — 안쪽 것만 줄어든다(:active 는 조상에도 걸린다 — 입력칸 묶음(label) 안의 단추를 누르면 묶음 · 단추가 함께 줄어 두 번 줄었다: 로그인 화면 [비밀번호 보기] 0.92배)
 */
type Box = { left: number; right: number; top: number; bottom: number };
const lineRows = lineRowsRaw as (rects: Box[]) => Box[];
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
function ok(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const read = (path: string) => { try { return readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); } catch { return ""; } };
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
type Rule = { selectors: string[]; body: string };
/** CSS 글 → 규칙들(@media 안쪽 포함 · 주석 없이). 선택자는 쉼표로 나눈다(괄호 안 쉼표는 그대로) */
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  for (const [, head, body] of bare(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = head!.trim();
    if (!selector || selector.startsWith("@") || /^(?:from|to|\d+%)/.test(selector)) continue;
    const parts: string[] = []; let depth = 0, from = 0;
    for (let i = 0; i < selector.length; i++) { const c = selector[i]; if (c === "(") depth++; else if (c === ")") depth--; else if (c === "," && depth === 0) { parts.push(selector.slice(from, i).trim()); from = i + 1; } }
    parts.push(selector.slice(from).trim());
    out.push({ selectors: parts.filter(Boolean), body: body! });
  }
  return out;
}
const decl = (body: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim() ?? "";
const one = (css: string, selector: string) => rules(css).filter((item) => item.selectors.includes(selector)).map((item) => item.body).join(";");
/** 값 끝의 !important 는 뗀다 — 'none !important' 도 none 이다(누름 되돌리기 줄 html[data-press-reset]) */
const plain = (value: string) => value.replace(/\s*!important\s*$/, "").trim();
const num = (value: string) => Number.parseFloat(value.replace(/^\./, "0."));
function walk(dir: string): string[] {
  return readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".css") ? [`${dir}/${entry.name}`] : []);
}
/** 누름 규칙을 거는 곳 — 앱의 모든 CSS(옛 화면도 같은 규칙). 2026-12-22 다른 모델 대조: 대화 화면 · 공통 부품만 보던 탓에 다른 화면(로그인 · 동의 단계 · 옛 작업실)의 겹친 누름이 남았다 */
const FILES = [...walk("app"), ...walk("components")];
/** 화면 갈래마다 하나씩 — 이 파일들이 목록에 없으면 훑는 범위가 다시 좁아진 것이다 */
const MUST_SCAN = ["app/globals.css", "app/account/Account.module.css", "app/admin/AdminWorkspace.module.css", "app/plan/PlanShell.module.css", "app/plan/chat/intake.module.css", "app/plan/my/my.module.css", "app/plan/talk/talk.module.css", "components/app-button.module.css", "components/intro-site/intro-site.module.css"];
const GLOBALS = read("app/globals.css"), TALK = read("app/plan/talk/talk.module.css");
/** 목록이 길 때 — 앞의 몇 개와 개수만(PRESS_FEEL_ALL=1 이면 전부) */
const listed = (bad: string[], few = 6) => process.env.PRESS_FEEL_ALL ? `${bad.length}곳 — ${bad.join(" / ")}` : `${bad.length}곳 — ${bad.slice(0, few).join(" / ")}${bad.length > few ? ` … 외 ${bad.length - few}곳(전부 보기: PRESS_FEEL_ALL=1)` : ""}`;
const reducedMotion = (item: CssRule) => item.media.some((at) => /prefers-reduced-motion:\s*reduce/.test(at));

/* 쓰는 쪽(TS · TSX)까지 읽어 '그 클래스가 누르는 것에 붙는가'를 가린다(scripts/lib/press-hosts.ts) — 2 의 예외 확인 · 11 이 쓴다 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PRESS_SET = pressSet(GLOBALS);
const SOURCES = readSources(ROOT, { code: ["app", "components", "lib"], css: ["app", "components"], roles: PRESS_SET.roles });

/* 표의 값 — 참고 앱 코드의 누름 · 스위치 움직임 */
const PRESS = { scale: Number(mv("tokens/motion.press-dim.scalars.scale")), in: Number(mv("tokens/motion.press-dim.curves.enter.duration")), out: Number(mv("tokens/motion.press-dim.curves.main.duration")), ease: `${mv("tokens/motion.press-dim.curves.main.type")}-${String(mv("tokens/motion.press-dim.curves.main.kind")).replace("_", "-")}` };
/** 표에서 온 변수라 그대로 두는 이름(같은 값인지 아래에서 본다) — 비교 카드 줄 · 잠긴 화면 단추(lib/talk/cards-rest-values.json) */
const MEASURED_SCALE_VARS: Record<string, string> = { "--rc-cmp-press-scale": "cards/compare.vars.--rc-cmp-press-scale", "--rc-lock-press": "cards/lock.vars.--rc-lock-press" };
const SCALE_OK = new Set(["var(--press-scale)", "none", ...Object.keys(MEASURED_SCALE_VARS).map((name) => `var(${name})`)]);

rule("1) 누름 값 한 곳 — 전역 변수는 표의 press-dim 값 · 전역 누름 규칙은 변수만 · 두 번 눌러 확대 없음", () => {
  const root = rules(GLOBALS).filter((item) => item.selectors.includes(":root") && /--press-scale\s*:/.test(item.body));
  ok(root.length >= 1, "app/globals.css :root 에 --press-scale 이 없어요");
  const base = root[0]!.body;
  ok(num(decl(base, "--press-scale")) === PRESS.scale, `--press-scale 이 표(${PRESS.scale})와 달라요: ${decl(base, "--press-scale")}`);
  ok(num(decl(base, "--press-in")) === PRESS.in && decl(base, "--press-in").endsWith("s"), `--press-in 이 표(${PRESS.in}s)와 달라요: ${decl(base, "--press-in")}`);
  ok(num(decl(base, "--press-out")) === PRESS.out && decl(base, "--press-out").endsWith("s"), `--press-out 이 표(${PRESS.out}s)와 달라요: ${decl(base, "--press-out")}`);
  ok(decl(base, "--press-ease") === PRESS.ease, `--press-ease 가 표(${PRESS.ease})와 달라요: ${decl(base, "--press-ease")}`);
  const touch = /@media \(hover: none\) and \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(bare(GLOBALS))?.[1] ?? "";
  ok(touch, "전역 누름 규칙(터치 화면)이 없어요");
  const [rest, active] = [rules(touch).find((item) => !item.selectors.some((s) => s.includes(":active"))), rules(touch).find((item) => item.selectors.some((s) => s.includes(":active")))];
  ok(rest && active, "전역 누름 규칙은 기본 줄 · 누른 줄 둘이에요");
  ok(decl(rest.body, "transition") === "scale var(--press-out) var(--press-ease)", `떼는 움직임이 변수가 아니에요: ${decl(rest.body, "transition")}`);
  ok(decl(rest.body, "touch-action") === "manipulation", "누르는 것에 touch-action: manipulation 이 없어요(두 번 눌러 확대 · 누름 지연)");
  ok(decl(active.body, "scale") === "var(--press-scale)", `누른 크기가 변수가 아니에요: ${decl(active.body, "scale")}`);
  ok(decl(active.body, "transition-duration") === "var(--press-in)", `누르는 시간이 변수가 아니에요: ${decl(active.body, "transition-duration")}`);
  for (const [name, id] of Object.entries(MEASURED_SCALE_VARS)) ok(Number(mv(id)) === PRESS.scale, `${name}(${mv(id)})이 누름 크기(${PRESS.scale})와 달라요 — 같은 누름이 두 크기가 돼요`);
});

/**
 * 하나뿐인 예외 — 눌러서 '줄어드는' 것이 아닌 :active 크기. 내 설정 자율 슬라이더의 알: 막대를 끄는 동안 알이 커진다(1 보다 큼).
 * 알(span) · 막대(div) · range 입력은 전역 누름이 고르는 것이 아니라 겹쳐 줄지 않는다. 2 가 본다: 이 줄이 꼭 하나 있고 · 1 보다 크고 · 알 · 막대 · 입력이 누르는 것이 아니고 · 다른 줄 · 다른 파일은 그대로 걸린다
 */
const GROWS_WHILE_DRAGGED = { file: "app/plan/my/my.module.css", selector: ".slider:has(.range:active:not(:disabled)) .thumb" } as const;
/** transform 이 scale(숫자) 하나뿐일 때 그 숫자 — 아니면 NaN */
const onlyScale = (body: string) => Number(/^scale\(\s*(\d*\.?\d+)\s*\)$/.exec(decl(body, "transform"))?.[1] ?? Number.NaN);
const grows = (file: string, item: Rule) => file === GROWS_WHILE_DRAGGED.file && item.selectors.length === 1 && item.selectors[0] === GROWS_WHILE_DRAGGED.selector && onlyScale(item.body) > 1 && !decl(item.body, "scale");
/** 그 CSS 의 :active 줄 가운데 크기를 변수 없이 줄이는 것(겹쳐 두 번 줄어드는 것) · 본 :active 줄 수 */
function shrinkProblems(file: string, css: string): { bad: string[]; seen: number } {
  const bad: string[] = []; let seen = 0;
  for (const item of rules(css)) {
    if (!item.selectors.some((s) => s.includes(":active"))) continue;
    seen++;
    if (grows(file, item)) continue;
    if (/transform\s*:[^;]*scale\(/.test(item.body)) bad.push(`${file} '${item.selectors.join(", ")}' — transform: scale 은 전역 누름(scale 속성)과 겹쳐 두 번 줄어요`);
    const scale = plain(decl(item.body, "scale"));
    if (scale && !SCALE_OK.has(scale)) bad.push(`${file} '${item.selectors.join(", ")}' — scale: ${scale}(변수 var(--press-scale) 로)`);
  }
  return { bad, seen };
}

rule("2) 앱의 모든 CSS 의 :active — 크기는 scale 속성 + 변수로만(날 숫자 · transform: scale 없음) · 예외는 커지는 슬라이더 알 하나", () => {
  ok(FILES.length >= 150, `CSS 파일을 다 훑지 않아요(${FILES.length}개)`);
  for (const file of MUST_SCAN) ok(FILES.includes(file), `${file} 을 훑지 않아요 — 누름 규칙은 앱의 모든 CSS 에 걸어요`);
  const found = FILES.map((file) => shrinkProblems(file, read(file)));
  const bad = found.flatMap((item) => item.bad), seen = found.reduce((sum, item) => sum + item.seen, 0);
  ok(!bad.length, listed(bad));
  // 앱 전체의 :active 줄은 60개 남짓(2026-12-22) — 옛 범위(대화 화면 · 공통 부품)만 보면 25개다
  ok(seen >= 55, `:active 줄을 ${seen}개밖에 못 봤어요 — 훑는 범위가 줄었어요`);
  // 예외 하나 — 정말 그 한 줄이고, 커지는 것이고, 전역 누름이 고르는 요소가 아니다
  const exempt = FILES.flatMap((file) => rules(read(file)).filter((item) => grows(file, item)));
  ok(exempt.length === 1, `커지는 슬라이더 알 예외는 꼭 한 줄이어야 해요(${exempt.length}줄) — 없어졌으면 예외도 지워요`);
  for (const part of [GROWS_WHILE_DRAGGED.selector, ".slider", ".range", ".thumb"]) { const why = mayBePressed(SOURCES, PRESS_SET, GROWS_WHILE_DRAGGED.file, part); ok(!why, `슬라이더 알 예외: '${part}' 가 전역 누름에 걸릴 수 있어요(${why}) — 그러면 겹쳐 줄어드니 예외가 아니에요`); }
  // 나머지는 그대로 걸린다 — 같은 선택자라도 줄어들면 · 같은 파일의 다른 줄 · 다른 파일의 같은 선택자 · 날 숫자 · 다른 transform 과 섞인 scale
  const caught = (file: string, css: string) => shrinkProblems(file, css).bad.length;
  ok(caught(GROWS_WHILE_DRAGGED.file, `${GROWS_WHILE_DRAGGED.selector} { transform: scale(.98); }`) === 1, "예외 줄이 줄어드는 값이어도 통과시켜요");
  // 예외 줄에 날 숫자 scale 이 붙으면 예외가 아니다 — transform: scale 과 날 숫자, 둘 다 걸린다
  const both = shrinkProblems(GROWS_WHILE_DRAGGED.file, `${GROWS_WHILE_DRAGGED.selector} { transform: scale(1.12); scale: .97; }`).bad;
  ok(both.some((line) => line.includes("transform: scale")) && both.some((line) => line.includes("scale: .97")), `예외 줄에 날 숫자 scale 이 있어도 통과시켜요(${both.join(" | ") || "걸린 것 없음"})`);
  ok(caught(GROWS_WHILE_DRAGGED.file, ".other:active { transform: scale(1.12); }") === 1, "예외 파일의 다른 줄까지 통과시켜요");
  ok(caught("components/other.module.css", `${GROWS_WHILE_DRAGGED.selector} { transform: scale(1.12); }`) === 1, "다른 파일의 같은 선택자까지 통과시켜요");
  ok(caught("app/x.module.css", ".a:active:not(:disabled) { scale: .97; }") === 1 && caught("app/x.module.css", ".a:active { transform: translateX(-50%) scale(.98); }") === 1 && caught("app/x.module.css", "@media (hover: hover) { .a:active { transform: scale(.99); } }") === 1, "날 숫자 · 다른 transform 과 섞인 scale · @media 안의 줄을 놓쳐요");
  ok(caught("app/x.module.css", ".a:active { scale: var(--press-scale); transform: translateX(-50%); } .b:active { scale: none; }") === 0, "변수로 줄이는 줄을 잘못 걸어요");
});

rule("3) 줄어드는 것은 뚝 바뀌지 않는다 — 그 요소의 transition 에 scale · 보기 칩은 색도 같은 시간", () => {
  const bad: string[] = [];
  let seen = 0;
  for (const file of FILES) {
    const all = rules(read(file));
    for (const item of all) {
      const scale = plain(decl(item.body, "scale"));
      if (!scale || scale === "none") continue;
      for (const selector of item.selectors.filter((s) => s.includes(":active"))) {
        seen++;
        const base = selector.replace(/:active/g, "").replace(/:not\(:disabled\)/g, "").trim();
        // 그 요소의 transition 선언 가운데 하나라도(움직임 줄이기의 'transition: none' 은 따로 둔 예외 줄이다)
        const transitions = all.filter((other) => other.selectors.includes(base)).map((other) => decl(other.body, "transition")).filter(Boolean);
        if (!transitions.some((value) => /(?:^|,\s*)scale\s+var\(--(?:press-out|rc-cmp-press-time)\)/.test(value))) bad.push(`${file} '${base}' — transition 에 scale 이 없어요('${transitions.join(" | ") || "없음"}')`);
        // 누르는 시간도 표의 값 — 부품이 제 줄로 줄일 때는 그 줄에 함께 적는다(부품의 transition 이 전역 누름 줄의 시간을 덮을 수 있다)
        if (scale === "var(--press-scale)" && decl(item.body, "transition-duration") !== "var(--press-in)") bad.push(`${file} '${selector}' — 누르는 시간이 없어요(transition-duration: var(--press-in))`);
      }
    }
  }
  ok(!bad.length, listed(bad));
  ok(seen >= 20, `누름 줄을 ${seen}개밖에 못 찾았어요 — 훑는 범위가 줄었어요`);
  const chip = decl(one(TALK, ".chip"), "transition");
  for (const prop of ["scale", "background-color", "color"]) ok(new RegExp(`(?:^|,\\s*)${prop} var\\(--press-out\\) var\\(--press-ease\\)`).test(chip), `보기 칩 transition 에 ${prop} 이 없어요('${chip}')`);
  ok(decl(one(TALK, ".chip:active"), "transition-duration") === "var(--press-in)", "보기 칩을 누르는 시간이 변수가 아니에요");
  for (const [file, selector] of [["components/talk-pill.module.css", ".pill"], ["components/agent-approval-card.module.css", ".card .buttons button"]] as const)
    ok(/scale var\(--press-out\) var\(--press-ease\)/.test(decl(one(read(file), selector), "transition")), `${file} '${selector}' — 누름 transition 이 변수가 아니에요`);
});

rule("4) 움직임 줄이기 — 줄어듦이 꺼지고 transition 도 함께 줄인다 · 작은 로딩 회전은 그대로", () => {
  const blocks = [...bare(GLOBALS).matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((match) => match[1]!);
  ok(blocks.length >= 2, "전역 움직임 줄이기 블록을 못 찾았어요");
  const star = blocks.flatMap((block) => rules(block)).find((item) => item.selectors.includes("*"));
  ok(star, "전역 움직임 줄이기에 '*' 규칙이 없어요");
  ok(/!important/.test(decl(star.body, "transition-duration")) && num(decl(star.body, "transition-duration")) < 1 && decl(star.body, "transition-duration").includes("ms"), `transition 을 줄이지 않아요('${decl(star.body, "transition-duration")}')`);
  ok(/!important/.test(decl(star.body, "animation-duration")), "animation 줄이기가 사라졌어요");
  ok(blocks.some((block) => rules(block).some((item) => item.selectors.includes(":root") && num(decl(item.body, "--press-scale")) === 1)), "움직임 줄이기에서 --press-scale 이 1 이 아니에요(변수를 쓰는 부품이 그대로 줄어요)");
  ok(blocks.some((block) => /\.spin\.spin, \.admin-support-loading svg \{ animation: spin 2\.4s linear infinite !important; \}/.test(block)), "작은 로딩 회전 예외가 사라졌어요");
  // 누름 변수는 전역 한 곳에서만 정한다(기본 · 움직임 줄이기) — 다른 곳에서 다시 정하면 움직임 줄이기의 1 이 닿지 않는다
  const holders = FILES.flatMap((file) => cssRules(read(file)).filter((item) => /(?:^|[;\s])--press-scale\s*:/.test(item.body)).map((item) => `${file} ${item.selectors.join(", ")}${reducedMotion(item) ? " (줄이기)" : ""}`));
  const reducedHolders = holders.filter((line) => line.endsWith("(줄이기)")), baseHolders = holders.filter((line) => !line.endsWith("(줄이기)"));
  ok(baseHolders.length === 1 && reducedHolders.length === 1 && holders.every((line) => line.startsWith("app/globals.css :root")), `--press-scale 은 app/globals.css :root 의 기본 한 곳 · 움직임 줄이기 한 곳에서만 정해요(${holders.join(" | ")})`);
  // 표에서 온 부품 누름 변수(비교 카드 줄 · 잠긴 화면 단추 — 부품 뿌리의 style 로 들어와 전역 블록이 못 바꾼다)로 줄어드는 :active 줄은,
  // 같은 파일의 움직임 줄이기 블록에서 같은 선택자를 scale: none 으로 되돌린다(2026-12-22 다른 모델 대조: 움직임 줄이기에서도 이 둘은 그대로 줄었다)
  const own: string[] = [], kept: string[] = [];
  for (const file of FILES) {
    const all = cssRules(read(file));
    all.forEach((item, index) => {
      const scale = declOf(item.body, "scale");
      if (reducedMotion(item) || !/^var\(--/.test(scale) || scale === "var(--press-scale)") return;
      for (const selector of item.selectors.filter((part) => part.includes(":active"))) {
        own.push(`${file} ${selector}`);
        if (!all.some((other, at) => at > index && reducedMotion(other) && other.selectors.includes(selector) && declOf(other.body, "scale") === "none")) kept.push(`${file} '${selector}' — scale: ${scale}`);
      }
    });
  }
  ok(own.length > Object.keys(MEASURED_SCALE_VARS).length, `부품 누름 변수를 쓰는 줄을 ${own.length}개밖에 못 찾았어요(비교 카드 줄 · [모두 보기] · 잠긴 화면 단추)`);
  for (const name of Object.keys(MEASURED_SCALE_VARS)) ok(FILES.some((file) => cssRules(read(file)).some((item) => declOf(item.body, "scale") === `var(${name})`)), `${name} 을 쓰는 누름 줄이 없어요 — 안 쓰면 MEASURED_SCALE_VARS 에서도 지워요`);
  ok(!kept.length, `움직임 줄이기에서도 그대로 줄어요(같은 파일의 @media (prefers-reduced-motion: reduce) 에서 같은 선택자를 scale: none 으로) — ${listed(kept)}`);
  // 화면 규칙이 움직임 줄이기를 켜고 진짜로 눌러 본다(비교 카드 줄 · [모두 보기] 포함 — 1배)
  ok(/emulateMediaFeatures\(\[\{ name: "prefers-reduced-motion", value: "reduce" \}\]\);[\s\S]{0,400}?a\[data-talk-compare-item\][\s\S]{0,200}?\{ still: true \}/.test(read("scripts/ui-rules.d/press-feel-spacing.mjs")), "화면 규칙(press-feel-spacing ⑤)이 움직임 줄이기에서 눌러 보지 않아요");
  // 잠긴 화면 단추도 — 보통 때 한 번(표의 크기) · 움직임 줄이기에서 한 번(1배)
  const screen = read("scripts/ui-rules.d/press-feel-spacing.mjs");
  ok(screen.includes('await pressScene("잠긴 화면", [["[data-app-unlock]", 1]], 1);'), "화면 규칙(press-feel-spacing ⑤)이 잠긴 화면 단추를 눌러 보지 않아요");
  ok(/emulateMediaFeatures\(\[\{ name: "prefers-reduced-motion", value: "reduce" \}\]\);[\s\S]{0,120}?await pressScene\("잠긴 화면\(움직임 줄이기\)", \[\["\[data-app-unlock\]", 1\]\], 1, \{ still: true \}\);/.test(screen), "화면 규칙(press-feel-spacing ⑤)이 움직임 줄이기에서 잠긴 화면 단추를 눌러 보지 않아요");
});

rule("5) 스위치 — 알 · 바탕이 표의 toggle-spring 값", () => {
  const css = read("app/plan/my/my.module.css");
  // CSS 는 앞의 0 을 뺀 꼴(.3s · .34)로 적는다 — 값은 표에서
  const n = (value: unknown) => String(value).replace(/^0\./, ".");
  const knob = `${n(mv("tokens/motion.toggle-spring.curves.knob.duration"))}s cubic-bezier(${n(mv("tokens/motion.toggle-spring.curves.knob.c1x"))}, ${n(mv("tokens/motion.toggle-spring.curves.knob.c1y"))}, ${n(mv("tokens/motion.toggle-spring.curves.knob.c2x"))}, ${n(mv("tokens/motion.toggle-spring.curves.knob.c2y"))})`;
  const back = `${n(mv("tokens/motion.toggle-spring.curves.background.duration"))}s cubic-bezier(${n(mv("tokens/motion.toggle-spring.curves.background.c1x"))}, ${n(mv("tokens/motion.toggle-spring.curves.background.c1y"))}, ${n(mv("tokens/motion.toggle-spring.curves.background.c2x"))}, ${n(mv("tokens/motion.toggle-spring.curves.background.c2y"))})`;
  ok(decl(one(css, ".switch::after"), "transition") === `transform ${knob}`, `스위치 알: '${decl(one(css, ".switch::after"), "transition")}' ≠ 'transform ${knob}'`);
  ok(decl(one(css, ".switch"), "transition") === `background-color ${back}`, `스위치 바탕: '${decl(one(css, ".switch"), "transition")}' ≠ 'background-color ${back}'`);
});

rule("6) 아이콘 + 글 띠 — 글은 가운데 맞춤이 아니다(넘치면 왼쪽에서) · 아이콘은 첫 줄 높이 · 한 줄 띠의 잰 값 그대로", () => {
  const band = one(TALK, ".band");
  ok(band, "talk.module.css 에 .band 가 없어요");
  ok(decl(band, "text-align") !== "center", "띠 글이 가운데 맞춤이에요 — 두 줄이 되면 줄마다 따로 가운데로 가 흐트러져요");
  ok(decl(band, "display") === "grid" && decl(band, "justify-content") === "center", "한 줄 띠는 아이콘 + 글 덩어리가 가운데(격자 · justify-content: center)");
  ok(decl(band, "grid-template-columns") === "auto minmax(0, auto)", `띠 칸: 아이콘(auto) + 글(minmax(0, auto) — 넘치면 줄바꿈)이어야 해요('${decl(band, "grid-template-columns")}')`);
  ok(decl(band, "align-items") === "start", "아이콘이 글 덩어리의 가운데에 있어요 — 첫 줄 높이에 맞춰요(align-items: start)");
  ok(decl(band, "align-content") === "center", "한 줄 띠의 글이 띠 높이 가운데가 아니에요(align-content: center)");
  ok(decl(one(TALK, ".band > span"), "text-align") === "start", "띠 글(span)이 왼쪽에서 시작하지 않아요");
  // 아이콘이 첫 줄 가운데에 오려면 — 아이콘 위아래 여백 = (글 한 줄 높이 − 아이콘 높이) ÷ 2. 글 줄 높이는 rem(뿌리 글자 크기 = 띠 글 크기 표의 rem 기준)
  const root = Number(mv("talk/fail.text")) / num(decl(band, "font-size"));
  const line = num(decl(band, "line-height")) * root, icon = num(decl(one(TALK, ".band svg"), "height"));
  ok(icon > 0 && icon <= line && num(decl(one(TALK, ".band svg"), "margin").split(/\s+/)[0] ?? "") === (line - icon) / 2, `아이콘이 첫 줄 가운데가 아니에요(줄 ${line} · 아이콘 ${icon} → 위아래 ${(line - icon) / 2})`);
  // 한 줄 띠의 높이는 잰 값 그대로 — 안쪽 위아래 여백 + 글 한 줄이 그 높이를 넘기지 않는다(넘기면 한 줄 띠가 커진다). 입력창과의 사이는 measured-values-6 이 지킨다
  const high = Number(mv("talk/fail.band")), pad = num(decl(band, "padding").split(/\s+/)[0] ?? "");
  ok(decl(band, "min-height") === `${high}px`, "한 줄 띠 높이(잰 값)가 바뀌었어요");
  ok(pad > 0 && pad * 2 + line <= high, `한 줄 띠가 잰 높이(${high})를 넘겨요(위아래 여백 ${pad} × 2 + 글 한 줄 ${line})`);
});

rule("6b) 띠 안 링크 앞 간격은 상자 여백이 아니다 · 화면 규칙의 줄 묶기는 글꼴을 타지 않는다", () => {
  // 줄 안 링크 — 앞쪽 상자 여백(margin · padding)이 있으면 링크가 줄 맨 앞으로 넘어갔을 때 그만큼 밀려 줄 시작점이 어긋난다. 글과의 사이는 띄어쓰기로(줄 맨 앞에서는 사라진다)
  const link = one(TALK, ".band a");
  ok(link, "talk.module.css 에 .band a 가 없어요");
  for (const prop of ["margin", "margin-left", "margin-inline", "margin-inline-start", "padding", "padding-left", "padding-inline", "padding-inline-start"]) {
    const value = decl(link, prop);
    ok(!value || value.split(/\s+/).every((part) => num(part) === 0), `띠 안 링크에 앞쪽 상자 여백이 있어요(${prop}: ${value}) — 링크가 줄 맨 앞으로 넘어가면 그만큼 밀려요. 글과의 사이는 띄어쓰기로`);
  }
  ok(/\{" "\}<Link href=\{shownLink\.href\} data-talk-band-link/.test(read("app/plan/talk/Talk.tsx")), "대화 화면의 띠 링크 앞에 띄어쓰기({\" \"})가 없어요 — 링크가 글에 붙어요");
  // 줄 묶기 — 글 한 줄 높이(띠의 line-height)로 줄을 놓고, 글꼴마다 다른 글 상자 높이(줄 간격의 0.9 ~ 1.3배)로 돌린다. 링크 상자는 줄 높이 그대로라 같은 줄에서도 글 상자와 위끝이 다르다
  const band = one(TALK, ".band"), line = num(decl(band, "line-height")) * (Number(mv("talk/fail.text")) / num(decl(band, "font-size")));
  ok(line > 0, "띠 글 한 줄 높이를 읽지 못했어요");
  // 줄 안 자리(시험용 좌표 — 참고 앱 값이 아니다): 글 시작 · 여백만큼 밀린 링크 시작 · 짧은 글 끝 · 그 옆 링크 시작 · 링크 끝 · 꽉 찬 줄 끝
  const [from, pushed, shortEnd, linkFrom, linkEnd, fullEnd] = [38, 44, 180, 184, 240, 290] as const;
  const edges = (rows: Box[]) => rows.map((row) => `${row.left}~${row.right}`).join(" ");
  for (const ratio of [0.9, 1, 1.13, 1.3]) {
    const tall = line * ratio;
    for (let start = 0; start < line * 2; start += 0.25) {
      const text = (row: number, left: number, right: number) => ({ left, right, top: start + line * row + (line - tall) / 2, bottom: start + line * row + (line + tall) / 2 });
      const box = (row: number, left: number, right: number) => ({ left, right, top: start + line * row, bottom: start + line * (row + 1) });
      const where = `글 상자 ${tall.toFixed(1)} · 위끝 ${start}`;
      // 한 줄 — 글 + 링크 상자 + 링크 글
      const single = edges(lineRows([text(0, from, shortEnd), box(0, linkFrom, linkEnd), text(0, linkFrom, linkEnd)]));
      ok(single === `${from}~${linkEnd}`, `한 줄 띠를 잘못 묶었어요(${single} · ${where})`);
      // 두 줄 — 링크가 둘째 줄 글 끝에 이어진다
      const two = edges(lineRows([text(0, from, fullEnd), text(1, from, shortEnd), box(1, linkFrom, linkEnd), text(1, linkFrom, linkEnd)]));
      ok(two === `${from}~${fullEnd} ${from}~${linkEnd}`, `두 줄 띠를 잘못 묶었어요(${two} · ${where})`);
      // 세 줄 — 글 두 줄 + 줄 맨 앞으로 넘어간 링크(여백만큼 밀린 것까지 그대로 읽는다 — 밀림을 잡는 것은 화면 규칙)
      const three = edges(lineRows([text(0, from, fullEnd), text(1, from, shortEnd), box(2, pushed, linkEnd), text(2, pushed, linkEnd)]));
      ok(three === `${from}~${fullEnd} ${from}~${shortEnd} ${pushed}~${linkEnd}`, `세 줄 띠를 잘못 묶었어요(${three} · ${where})`);
    }
  }
  // 폭이 없는 상자(접힌 빈칸)는 줄을 만들지 않는다
  ok(lineRows([{ left: from, right: from, top: 0, bottom: line }]).length === 0, "폭 없는 상자를 줄로 셌어요");
});

rule("7) 상태 줄 다음의 말풍선은 새 무리 — 쪽 바뀜 간격(상태 줄 위 간격보다 넓다) · 이은 모서리 없음", () => {
  const turn = Number(mv("talk/bubble.turnGap")), below = Number(mv("talk/receipt.below"));
  ok(turn > below, `표: 쪽 바뀜 간격(${turn})이 상태 줄 위 간격(${below})보다 넓어야 상태 줄이 제 말풍선에 붙어요`);
  ok(decl(one(TALK, ".receipt"), "margin-top") === `${below}px`, "상태 줄 위 간격(잰 값)이 바뀌었어요");
  const after = rules(TALK).filter((item) => item.selectors.some((s) => /^\.lines > \[data-side\]:has\(> \.receipt\) \+ \[data-side\]$/.test(s)));
  ok(after.length === 1 && decl(after[0]!.body, "margin-top") === `${turn}px`, `상태 줄이 달린 말 다음 말은 ${turn}px 띄워요(.lines > [data-side]:has(> .receipt) + [data-side])`);
  // 같은 쪽 2 규칙보다 뒤에 있어야 이긴다(무게가 같거나 높게)
  const same = bare(TALK).indexOf('.lines > [data-side="me"] + [data-side="me"]'), at = bare(TALK).indexOf(".lines > [data-side]:has(> .receipt) + [data-side]");
  ok(same >= 0 && at > same, "상태 줄 규칙이 '같은 쪽 2' 규칙보다 앞에 있어요(덮여요)");
  // 이은 모서리 규칙(같은 쪽 연달아) 뒤에서 — 상태 줄을 사이에 둔 두 말풍선은 바깥 모서리 그대로
  const outer = `${mv("mv5/bubbleGroup.outer")}px`, plain = bare(TALK);
  ok(decl(one(TALK, ".lines > .mine:has(> .receipt) + .mine > .me"), "border-top-right-radius") === outer, "상태 줄 다음 말풍선의 위 모서리를 이었어요(바깥 모서리 그대로여야 해요)");
  ok(decl(one(TALK, ".lines > .mine:has(> .receipt) > .me"), "border-bottom-right-radius") === outer, "상태 줄이 달린 말풍선의 아래 모서리를 이었어요(바깥 모서리 그대로여야 해요)");
  ok(plain.indexOf(".lines > .mine:has(> .receipt) > .me") > plain.indexOf(".lines > .mine:has(+ .mine) > .me"), "상태 줄 모서리 규칙이 이은 모서리 규칙보다 앞에 있어요(덮여요)");
});

rule("8) 동의로 거절된 띠에는 동의 화면으로 가는 링크 — 표의 consent 줄 모두 · 문구 그대로 · 다시 열어도", () => {
  const consent = TALK_FAIL_KINDS.filter((kind) => TALK_FAIL_TABLE[kind].next === "consent");
  ok(consent.length >= 2, "실패 표에 다음 행동이 consent 인 줄이 없어요");
  for (const kind of TALK_FAIL_KINDS) {
    const row = TALK_FAIL_TABLE[kind], link = talkFailBandLink(row.line);
    if (row.next !== "consent") { ok(!row.link, `${kind}: 동의 줄이 아닌데 표에 링크가 있어요`); ok(!consentBand(row.line), `${kind}: 동의 띠가 아닌데 동의 띠로 읽혀요`); continue; }
    ok(consentBand(row.line), `${kind}: 동의 띠로 읽히지 않아요`);
    ok(row.link && row.link.href === MY_SUB_SCREENS.aiConsent.href, `${kind}: 링크가 내 설정의 AI 동의 화면(${MY_SUB_SCREENS.aiConsent.href})이 아니에요`);
    ok(row.link.label === "동의하기", `${kind}: 링크 글이 '동의하기'가 아니에요`);
    ok(link && link.href === row.link.href && link.label === row.link.label, `${kind}: 띠 글로 링크를 찾지 못해요`);
    // 다시 열어도 — 남는 것은 띠 글뿐이라 글로 링크를 찾는다
    const said: TalkMessage = { id: "m", role: "user", text: "로고 만들어 줘", at: 1, ...sendMark(row.line, kind) };
    const back = reopenSend([said]);
    ok(back.band === row.line && talkFailBandLink(back.band)?.href === row.link.href, `${kind}: 다시 열었을 때 띠에 링크가 없어요`);
  }
  ok(talkFailBandLink("") === null && talkFailBandLink("연결이 끊겨 보내지 못했어요") === null, "다른 띠에 동의 링크가 붙어요");
  const talk = read("app/plan/talk/Talk.tsx");
  ok(/talkFailBandLink\(shownBand\)/.test(talk), "대화 화면이 띠 글로 표의 링크를 찾지 않아요");
  ok(/data-talk-band-link/.test(talk), "띠 안 링크 표시(data-talk-band-link)가 없어요");
  // 화면 규칙이 적어 둔 '사업 전 대화 다시 열기' 주소가 표(lib/talk/search.ts)와 같다
  ok(read("scripts/ui-rules.d/press-feel-spacing.mjs").includes(`const TALK_SEARCH = { threadParam: "${TALK_SEARCH.threadParam}", threadNew: "${TALK_SEARCH.threadNew}" };`), "화면 규칙의 다시 열기 주소가 lib/talk/search.ts TALK_SEARCH 와 달라요");
  // 띠의 [동의하기]로 동의하고 돌아오면 — 다시 열 때 동의 상태를 보고, 동의했으면 '동의하지 않아' 띠를 띄우지 않는다(이 화면에 걸린 동의 붙잡기에게 묻는다 — 새 서버 주소를 부르지 않는다)
  ok(/consentBand\(back\.band\)\) void agreedNow\(window\.fetch[^\n]*if \(!agreed\) setBand\(back\.band\)/.test(talk), "다시 열 때 동의 띠를 동의 상태와 맞추지 않아요(동의한 뒤에도 '동의하지 않아' 띠가 남아요)");
});

rule("10) 말풍선 위 꼬리표 — 한 줄 · 글 끝은 말풍선과 같은 변수 · 제 말풍선에 붙는다 · 이름만 말줄임 · 꼬리표 달린 말은 새 무리", () => {
  const pad = Number(mv("talk/bubble.padX")), same = Number(mv("talk/bubble.sameGap")), turn = Number(mv("talk/bubble.turnGap")), outer = `${mv("mv5/bubbleGroup.outer")}px`, plain = bare(TALK);
  /** 줄임 꼴(위 · 오른 · 아래 · 왼) → 네 칸 */
  const four = (value: string) => { const p = value.trim().split(/\s+/); return [p[0] ?? "", p[1] ?? p[0] ?? "", p[2] ?? p[0] ?? "", p[3] ?? p[1] ?? p[0] ?? ""] as const; };
  // 옆 안쪽 여백은 변수 하나 — 말풍선(.me)과 꼬리표(.from)가 같은 것을 읽는다(숫자를 두 군데 적지 않는다). 값은 말풍선 실측 그대로
  const NAME = "--talk-me-pad-x", USE = `var(${NAME})`;
  const holders = rules(TALK).filter((item) => new RegExp(`${NAME}\\s*:`).test(item.body));
  ok(holders.length === 1, `${NAME} 는 한 곳에서만 정해요(${holders.length}곳)`);
  ok([".me", ".from"].every((selector) => holders[0]!.selectors.includes(selector)), `${NAME} 는 말풍선(.me) · 꼬리표(.from) 자신에게 걸어요 — 조상에 걸면 그 밖에서 쓰는 말풍선(들린 복제본 · 통화 방)이 옆 여백을 잃어요`);
  ok(decl(holders[0]!.body, NAME) === `${pad}px`, `${NAME}(${decl(holders[0]!.body, NAME)})이 말풍선 실측 옆 여백(${pad})과 달라요`);
  const me = one(TALK, ".me"), from = one(TALK, ".from"), source = one(TALK, ".from > span"), name = one(TALK, ".from > b");
  ok(from, "talk.module.css 에 꼬리표(.from)가 없어요");
  const [, meRight, , meLeft] = four(decl(me, "padding")), [, fromRight, , fromLeft] = four(decl(from, "padding"));
  ok(meRight === USE && meLeft === USE, `말풍선 옆 안쪽 여백이 변수가 아니에요('${decl(me, "padding")}')`);
  ok(fromRight === USE && fromLeft === USE, `꼬리표 옆 안쪽 여백이 말풍선과 같은 변수가 아니에요('${decl(from, "padding")}') — 글 끝이 말풍선 글 끝과 어긋나요`);
  // 상자는 말풍선과 같은 최대 폭 · 같은 상자 셈 · 오른쪽 바깥 여백 없음 → 꼬리표 글 끝 = 말풍선 글 끝
  ok(decl(from, "max-width") && decl(from, "max-width") === decl(me, "max-width") && decl(from, "box-sizing") === decl(me, "box-sizing"), "꼬리표 상자의 최대 폭 · 상자 셈이 말풍선과 달라요");
  const [, gapRight, gapBelow] = four(decl(from, "margin"));
  ok(num(gapRight) === 0, `꼬리표 오른쪽에 바깥 여백(${gapRight})이 있어요 — 말풍선 끝과 따로 놀아요`);
  // 한 줄 — 줄바꿈 없음 · 오른쪽 맞춤 · 한 글자 크기. 한 줄 글 그대로 둔다(flex · grid 로 칸을 쪼개면 낭독기가 출처 말 · 쉼표 · 이름을 따로따로 읽는다)
  ok(decl(from, "white-space") === "nowrap" && ["right", "end"].includes(decl(from, "text-align")), "꼬리표가 한 줄(nowrap) · 오른쪽 맞춤이 아니에요");
  ok(!/flex|grid/.test(decl(from, "display")) && [source, name].every((body) => !decl(body, "display") && !decl(body, "float")), "꼬리표 글을 칸으로 쪼갰어요 — 출처 말 · 이름은 한 줄 글 그대로여야 낭독기가 한 덩어리로 읽어요");
  ok([source, name].every((body) => !decl(body, "font-size") && !decl(body, "line-height")), "출처 말 · 이름의 글자 크기 · 줄 높이가 따로예요 — 한 줄은 한 크기");
  // 긴 이름 — 줄 끝(이름)에서 … 로 줄고, 앞에 놓인 출처 말은 그대로 남는다(글 차례: 출처 말 → 이름 — scripts/talk-explore-start.test.ts 5 · 화면에서는 ui-rules.d/press-feel-spacing.mjs ⑥)
  ok(decl(from, "overflow") === "hidden" && decl(from, "text-overflow") === "ellipsis" && num(decl(from, "min-width")) === 0, "긴 이름이 말줄임(…)으로 줄지 않아요(꼬리표: overflow hidden · text-overflow ellipsis · min-width 0)");
  ok([source, name].every((body) => !decl(body, "overflow") && !decl(body, "text-overflow") && !decl(body, "max-width")), "출처 말 · 이름을 따로 자르면 안 돼요 — 줄 끝(이름)에서만 줄어야 출처 말이 남아요");
  // 가까움 — 꼬리표는 제 말풍선에 붙고(같은 쪽 이어짐 간격보다 좁지 않게), 위 말과는 그 두 배 넘게(쪽 바뀜 간격)
  const below = num(gapBelow);
  ok(gapBelow.endsWith("px") && below >= same && below * 2 <= turn, `꼬리표 ↔ 제 말풍선 간격(${gapBelow})은 ${same} 이상 · 쪽 바뀜 간격(${turn})의 절반 이하여야 해요(위 말과는 두 배 넘게 떨어지게)`);
  const group = rules(TALK).filter((item) => item.selectors.includes(".lines > [data-side] + .mine:has(> .from)"));
  ok(group.length === 1 && decl(group[0]!.body, "margin-top") === `${turn}px`, `꼬리표가 달린 말은 새 무리 — 앞 말이 같은 쪽이어도 ${turn}px 띄워요(.lines > [data-side] + .mine:has(> .from)). 같은 쪽 ${same} 로 붙으면 꼬리표가 제 말풍선보다 위 말풍선에 더 붙어요`);
  ok(plain.indexOf(".lines > [data-side] + .mine:has(> .from)") > plain.indexOf('.lines > [data-side="me"] + [data-side="me"]'), "꼬리표 무리 규칙이 '같은 쪽 이어짐' 규칙보다 앞에 있어요");
  ok(decl(one(TALK, ".lines > .mine + .mine:has(> .from) > .me"), "border-top-right-radius") === outer, "꼬리표가 달린 말풍선의 위 모서리를 앞 말풍선과 이었어요(바깥 모서리 그대로여야 해요)");
  ok(decl(one(TALK, ".lines > .mine:has(+ .mine > .from) > .me"), "border-bottom-right-radius") === outer, "꼬리표 달린 말 앞 말풍선의 아래 모서리를 이었어요(바깥 모서리 그대로여야 해요)");
  ok(plain.indexOf(".lines > .mine:has(+ .mine > .from) > .me") > plain.indexOf(".lines > .mine:has(+ .mine) > .me"), "꼬리표 모서리 규칙이 이은 모서리 규칙보다 앞에 있어요");
  // 가운뎃점은 눈에만 보이는 꾸밈(CSS) — 글에는 쉼표가 있고 화면에서는 가려 둔다(낭독기는 '출처 말, 이름'으로 읽는다 · 글 차례는 scripts/talk-explore-start.test.ts 5)
  ok(/"·"/.test(decl(one(TALK, ".from > span::after"), "content")), "출처 말 뒤 가운뎃점(꾸밈 · .from > span::after)이 없어요");
  const hidden = one(TALK, ".from > i");
  ok(decl(hidden, "position") === "absolute" && decl(hidden, "overflow") === "hidden" && /inset\(50%\)|rect\(0/.test(`${decl(hidden, "clip-path")} ${decl(hidden, "clip")}`), "낭독용 쉼표(.from > i)를 화면에서 가리지 않았어요");
  ok(decl(from, "position") === "relative", "가린 쉼표가 꼬리표 밖에 놓일 수 있어요(.from 이 position: relative 여야 해요)");
});

/**
 * 전역 누름의 transition 을 덮는 줄 — 누르는 것에 닿을 수 있는 선택자가 transition(· transition-property · all)을 적으면서 scale 을 함께 적지 않은 곳.
 * 움직임 줄이기 블록 안은 보지 않는다(거기서는 줄어들지 않는다 — 4). pressed = 누르는 것으로 본 선택자 수 · plain = 누르지 않는 것으로 가려 낸 수 · moved = scale 을 함께 적은 줄 수
 */
function snapProblems(files: { path: string; text: string }[], sources: Sources, press: { tags: Set<string>; roles: Set<string> }): { bad: string[]; pressed: number; plain: number; moved: number } {
  const bad: string[] = []; let pressed = 0, plain = 0, moved = 0;
  for (const file of files) for (const item of cssRules(file.text)) {
    if (reducedMotion(item)) continue;
    const kills = (["transition", "transition-property"] as const).map((prop) => [prop, declOf(item.body, prop)] as const).filter(([, value]) => value && !transitionMoves(value).scale);
    // all: unset · initial · revert 는 transition 까지 처음 값(0초)으로 돌린다
    const reset = declOf(item.body, "all");
    if (!kills.length && !reset) { if (declOf(item.body, "transition")) moved++; continue; }
    for (const selector of item.selectors) {
      const why = mayBePressed(sources, press, file.path, selector);
      if (!why) { plain++; continue; }
      pressed++;
      for (const [prop, value] of kills) bad.push(`${file.path}:${item.line} '${selector}' — ${prop}: ${value} 에 scale 이 없어요(${why})`);
      if (reset) bad.push(`${file.path}:${item.line} '${selector}' — all: ${reset} 는 누름 transition 도 지워요(${why})`);
    }
  }
  return { bad, pressed, plain, moved };
}

rule("11) 전역 누름에 걸리는 것은 뚝 줄지 않는다 — 누르는 것에 닿는 줄이 transition 을 적으면 scale 도 함께(모르면 누르는 것으로 본다)", () => {
  ok(PRESS_SET.tags.has("button") && PRESS_SET.tags.has("a") && PRESS_SET.roles.has("button"), `전역 누름 선택자를 읽지 못했어요('${PRESS_SET.selector}')`);
  const found = snapProblems(FILES.map((path) => ({ path, text: read(path) })), SOURCES, PRESS_SET);
  ok(!found.bad.length, `누르면 뚝 줄어요 — 그 줄의 transition 끝에 'scale var(--press-out) var(--press-ease)' 를 함께 적어요. ${listed(found.bad)}`);
  // 검사가 실제로 돌았다 — 가려 낸 것(누르지 않는 것)도 · scale 을 함께 적은 줄도 넉넉히 있다
  ok(found.plain >= 80, `누르지 않는 것으로 가려 낸 줄이 ${found.plain}개뿐이에요 — 가리개가 돌지 않았어요`);
  ok(found.moved >= 80, `transition 에 scale 을 함께 적은 줄이 ${found.moved}개뿐이에요 — 훑는 범위가 줄었어요`);
  // 소스가 못 보는 것(펼침으로 받은 role · style 속성)은 화면 규칙 ⑦ 이 진짜 요소의 계산된 transition 으로 잰다 — 전역 누름이 고르는 것은 globals.css 에서 읽고, 지나가는 화면마다 잰다
  const screen = read("scripts/ui-rules.d/press-feel-spacing.mjs");
  ok(/const PRESS_SELECTOR = [^\n]*app\/globals\.css/.test(screen) && (screen.match(/snapSeen \+= await noSnap\(/g) ?? []).length >= 5 && /if \(snapSeen < \d+\) fail\(/.test(screen), "화면 규칙(press-feel-spacing ⑦)이 진짜 요소의 transition 을 재지 않아요");
  ok((screen.match(/pressedElsewhere \+= await press(?:Scene|Kinds)\(/g) ?? []).length >= 3 && /if \(pressedElsewhere < \d+\) fail\(/.test(screen), "화면 규칙(press-feel-spacing ⑤)이 대화 화면 밖의 누름 크기를 재지 않아요");
  // 공통 단추 · 첫 화면 닫는 단추(대조에서 나온 두 사례)는 이름으로도 본다
  for (const [file, selector] of [["components/app-button.module.css", ".button[data-variant]"], ["components/home-brand-closing.module.css", ".actions button"]] as const) {
    const value = declOf(cssRules(read(file)).filter((item) => !reducedMotion(item) && item.selectors.includes(selector)).map((item) => item.body).join(";"), "transition");
    ok(/(?:^|,\s*)scale var\(--press-out\) var\(--press-ease\)/.test(value), `${file} '${selector}' — transition 에 누름(scale var(--press-out) var(--press-ease))이 없어요('${value}')`);
  }
  // 공통 단추의 선택자는 전역 누름 줄과 세기가 같다(어느 쪽 시간이 이길지 CSS 순서에 달린다) — 누르는 시간을 제 줄에 적어 순서를 타지 않게 한다
  const pressed = cssRules(read("components/app-button.module.css")).filter((item) => !reducedMotion(item) && item.selectors.includes(".button[data-variant]:active:not(:disabled)")).map((item) => item.body).join(";");
  ok(declOf(pressed, "transition-duration") === "var(--press-in)", `components/app-button.module.css '.button[data-variant]:active:not(:disabled)' — 누르는 시간(transition-duration: var(--press-in))이 없어요`);
});

rule("11b) 가리개 자기 시험 — 누르는 것 · 모르는 것은 걸리고, 누르지 않는 것으로 보이는 것만 빠진다", () => {
  const press = { tags: new Set(["a", "button", "summary", "label"]), roles: new Set(["button"]) };
  const css = (path: string, text: string) => ({ path, text });
  const code = [
    { path: "app/x/One.tsx", text: `import s from "./one.module.css";\nimport { ChevronDown } from "lucide-react";\nimport Link from "next/link";\nexport function One({ rest, kind }: { rest: object; kind: string }) {\n  const held = s.held;\n  return <div className={s.box}><button className={\`\${s.btn} \${s.both}\`}>가</button><span className={s.both}>나</span><Link href="/" className={s.link}>다</Link><ChevronDown className={s.icon} /><div role="button" className={s.roleBtn} /><div role={kind} className={s.roleAny} /><div role="status" className={s.roleStatus} /><p {...rest} className={s.spread} /><i className={held} /><ul className="g-list"><li className="g-item" /></ul><a className="g-link" /></div>;\n}\nexport const outside = "g-word";\n` },
    { path: "app/x/Two.tsx", text: `import t from "./two.module.css";\nimport { Card } from "./Card";\nexport const Two = () => { const pick = (t: number) => t + 1; return <Card look={t} n={pick(1)} />; };\n` },
    { path: "app/x/Three.tsx", text: `import frame from "./three.module.css";\nexport function Three() { const run = () => { const frame = requestAnimationFrame(() => undefined); cancelAnimationFrame(frame); }; return <section className={frame.pane} onClick={run} />; }\n` },
  ];
  const sources = makeSources(code, [css("app/x/one.module.css", ""), css("app/x/two.module.css", ""), css("app/x/three.module.css", ""), css("app/x/four.module.css", ".base { color: red; } .more { composes: base; }")], press.roles);
  const may = (file: string, selector: string) => mayBePressed(sources, press, file, selector);
  const ONE = "app/x/one.module.css";
  // 누르는 것 · 모르는 것 — 걸린다
  for (const [file, selector, what] of [
    [ONE, ".btn", "누르는 태그(<button>)에 붙은 클래스"], [ONE, ".link", "우리 부품(<Link>)에 넘긴 클래스"], [ONE, ".held", "변수에 담아 쓴 클래스"], [ONE, ".roleBtn", 'role="button" 을 단 태그'],
    [ONE, ".roleAny", "role 이 계산되는 태그"], [ONE, ".spread", "{...펼침}이 있는 태그"], [ONE, ".never", "쓰는 곳을 못 찾은 클래스"], [ONE, ".box > button", "누르는 태그를 적은 선택자"],
    [ONE, ".box > div", "누르는 role 을 달아 쓰기도 하는 태그만 적은 선택자"], [ONE, ".box :is(.box, .btn)", ":is() 갈래 가운데 하나가 누르는 것"], [ONE, ".box > *", "클래스도 태그도 없는 선택자"], [ONE, ".box [data-x]", "속성만 적은 선택자"],
    [ONE, ".btn:hover", "누르는 것의 상태 줄"], [ONE, '.box [role="button"]', "누르는 role 을 적은 선택자"], [ONE, ":global(.g-link)", "전역 클래스가 누르는 태그에 붙음"], [ONE, ":global(.g-word)", "전역 클래스 낱말이 className 밖의 글에 있음"],
    ["app/x/two.module.css", ".any", "모듈을 통째로 넘김"], ["app/x/nobody.module.css", ".x", "불러오는 파일이 없는 CSS"], ["app/x/four.module.css", ".base", "다른 클래스가 composes 로 끌어 쓰는 클래스"], ["app/x/global.css", ".g-link", "전역 CSS 의 클래스가 누르는 태그에 붙음"],
  ] as const) ok(may(file, selector), `${what}('${selector}')를 누르지 않는 것으로 봤어요`);
  // 누르지 않는 것으로 보이는 것 — 빠진다
  for (const [file, selector, what] of [
    [ONE, ".box", "누르지 않는 태그(<div>)에만 붙은 클래스"], [ONE, ".icon", "아이콘 묶음 부품(<svg>)에 넘긴 클래스"], [ONE, ".roleStatus", "누르는 role 이 아닌 role 을 단 태그"], [ONE, ".btn::before", "꾸밈 요소"],
    [ONE, ".btn > span", "누르지 않는 태그를 적은 선택자"], [ONE, ".btn.box", "누르지 않는 태그에만 붙는 클래스와 겹쳐 적은 선택자"], [ONE, ".box :is(.box, .icon)", ":is() 갈래가 모두 누르지 않는 것"], [ONE, ":global(.g-item)", "전역 클래스가 누르지 않는 태그에만 붙음"],
    ["app/x/three.module.css", ".pane", "같은 이름의 지역 변수가 있어도 className 의 쓰임만 센다"], ["app/x/global.css", ".g-list > li", "전역 CSS 의 누르지 않는 태그"],
  ] as const) ok(!may(file, selector), `${what}('${selector}')를 누르는 것으로 봤어요(${may(file, selector)})`);
  // 한 클래스가 누르는 태그 · 누르지 않는 태그 두 곳에 붙으면 누르는 것
  ok(may(ONE, ".both"), "누르는 태그에도 붙는 클래스(.both)를 누르지 않는 것으로 봤어요");
  // 검사 함수 — 누르는 것의 transition 에 scale 이 없으면 걸고, 함께 적었거나 · 누르지 않는 것이거나 · 움직임 줄이기 블록 안이면 걸지 않는다
  const snaps = (text: string) => snapProblems([css(ONE, text)], sources, press).bad.length;
  ok(snaps(".btn { transition: background .2s; }") === 1 && snaps(".btn { transition: none; }") === 1 && snaps(".btn { transition-property: opacity; }") === 1 && snaps(".btn { all: unset; }") === 1 && snaps("@media (hover: hover) { .btn:hover { transition: color .2s, transform .2s; } }") === 1, "누르는 것의 transition 을 덮는 줄을 놓쳐요");
  ok(snaps(".btn { transition: background .2s, scale var(--press-out) var(--press-ease); }") === 0 && snaps(".btn { transition: .2s ease; }") === 0 && snaps(".btn { transition: all .2s; }") === 0 && snaps(".btn { transition-duration: .1s; }") === 0, "scale 을 함께 적은(또는 전부 움직이는) 줄을 잘못 걸어요");
  ok(snaps(".box { transition: opacity .2s; } .btn::after { transition: transform .2s; } .icon { transition: transform .2s; }") === 0, "누르지 않는 것 · 꾸밈 요소의 transition 을 잘못 걸어요");
  ok(snaps("@media (prefers-reduced-motion: reduce) { .btn { transition: none; } }") === 0, "움직임 줄이기 블록 안의 줄을 걸어요(거기서는 줄어들지 않는다)");
  // transition 값 읽기 — 속성 이름을 안 적은 항목은 전부(all)
  ok(transitionMoves("opacity .2s, scale var(--press-out) var(--press-ease)").scale && transitionMoves(".2s").scale && transitionMoves("all .2s ease-in").scale && !transitionMoves("transform .2s cubic-bezier(.2, .8, .2, 1), opacity .2s").scale && transitionMoves("none").none, "transition 값을 잘못 읽어요");
});

rule("13) 늦게 온 동의 확인이 더 새 띠를 덮지 않는다 — 띠를 바꿀 때마다 차례 번호가 오르고, 기다린 사이 바뀌었으면 옛 띠를 띄우지 않는다", () => {
  const talk = read("app/plan/talk/Talk.tsx");
  // 띠를 바꾸는 길은 하나(setBand) — 부를 때마다 차례 번호가 오른다. 번호 없이 바로 바꾸는 길(putBand)은 그 안 한 곳뿐
  ok(/const setBand = useCallback\(\(line: string\) => \{ bandSeq\.current \+= 1; putBand\(line\); \}, \[\]\);/.test(talk), "띠를 바꿀 때 차례 번호(bandSeq)를 올리지 않아요");
  ok((talk.match(/\bputBand\(/g) ?? []).length === 1 && /const \[band, putBand\] = useState\(""\);/.test(talk), "차례 번호를 올리지 않고 띠를 바로 바꾸는 곳이 있어요(putBand 는 setBand 안 한 곳에서만)");
  // 다시 열 때 — 동의 상태를 기다리기 전에 번호를 적어 두고, 답이 왔을 때 번호가 그대로일 때만 옛 띠를 띄운다(그 사이 손님이 새 말을 보냈거나 새 까닭이 떴으면 버린다)
  const reopen = /const back = reopenSend\(all\.current\);[\s\S]{0,900}?\}, \[ready\]\);/.exec(talk)?.[0] ?? "";
  ok(reopen, "다시 열 때의 못 보낸 말 처리(reopenSend)를 찾지 못했어요");
  const mark = reopen.indexOf("const seq = bandSeq.current;"), wait = reopen.indexOf("agreedNow(");
  ok(mark >= 0 && wait > mark, "동의 상태를 기다리기 전에 띠 차례 번호를 적어 두지 않아요");
  ok(/\.then\(\(agreed\) => \{ if \(bandSeq\.current !== seq\) return; if \(!agreed\) setBand\(back\.band\); \}\)/.test(reopen), "늦게 온 동의 확인이 그 사이 바뀐 띠를 덮어써요(번호가 바뀌었으면 버려야 해요)");
});

/* 15 가 쓰는 것 — 길게 눌러도 조용한 줄 넷(터치 블록 안: 단추류 · 앱 안 링크 · 누르는 것 안의 글 칸 · 누르는 것 안의 그림). 14 의 '그 밖의 줄' 판정도 이 줄들을 안다 */
const NATIVE_ATTR: string = pressReset.NATIVE_APP_ATTR ?? "";
const QUIET: Record<string, string> = { "-webkit-user-select": "none", "user-select": "none", "-webkit-touch-callout": "none" };
const FIELDS: Record<string, string> = { "-webkit-user-select": "text", "user-select": "text" };
// 링크 · 그림은 제 스스로 끌어 옮겨지는 것이다 — 메뉴만 끄면 길게 누를 때 흰 카드처럼 떠오른다(2026-12-23 시뮬레이터 사파리). 그래서 끌기도 끈다
const NO_DRAG: Record<string, string> = { "-webkit-user-drag": "none" };
const LINKS: Record<string, string> = { ...QUIET, ...NO_DRAG };
function quietLines(): { controls: string; links: string; fields: string; controlPictures: string; linkPictures: string } {
  // 단추류 = 전역 누름이 고르는 것에서 링크만 뺀 나머지 전부(전역 누름에 새 종류를 더하면 이 줄도 함께 늘어난다)
  const controls = `:where(${splitTop(PRESS_SET.selector).filter((item) => !/^a(?![a-z0-9-])/.test(item)).join(", ")})`;
  // 앱 안 링크 = 같은 사이트 안으로 가는 주소(/ · # · ? 로 시작. // 는 바깥으로 나간다) — 전화 · 메일 · 바깥 링크는 들어가지 않는다
  const links = `:where(html[${NATIVE_ATTR}]) :where(a[href^="/"]:not([href^="//"]), a[href^="#"], a[href^="?"])`;
  return { controls, links, fields: `${controls} :where(input, textarea, [contenteditable])`, controlPictures: `${controls} :where(img)`, linkPictures: `${links} :where(img)` };
}
/** 조용한 줄 넷 — 줄 하나의 선택자 목록 전체. 선택자를 하나씩 따로 견주면 조용한 선택자를 섞어 쓴 새 줄(단추류, 단추류 안 글 칸 { touch-action: none })이 '아는 줄'로 빠진다 — 줄 전체로 견준다 */
const quietLineLists = (want = quietLines()): string[] => [want.controls, want.links, want.fields, `${want.controlPictures}, ${want.linkPictures}`];
/** 한 줄(규칙)에 적힌 그 속성의 값 전부 — 같은 속성을 두 번 적으면 뒤의 값이 이긴다('user-select: none; user-select: text' 는 text). 첫 값만 읽으면 되살린 것을 놓친다 */
const declsAll = (body: string, prop: string) => [...body.matchAll(new RegExp(`(?:^|[;\\s{])${prop}\\s*:\\s*([^;]+)`, "g"))].map((match) => match[1]!.trim());
/** 링크(a) · 화면 전체(html · body · :root · *)를 고르는 선택자 — 여기에 길게 누르기 메뉴 끄기를 걸면 바깥으로 나가는 링크까지 꺼진다 */
const WIDE_TARGET = /(?:^|[\s>+~(,])(?:a|html|body|\*)(?=$|[\s>+~),.:#\[])|:root\b/;
/** 선택을 되살리는 줄(user-select 가 none 이 아닌 줄) 가운데 누르는 것에 닿을 수 있다고 보이는 것 — 이름 붙인 것뿐(까닭과 함께) */
const SELECT_AGAIN: Record<string, string> = {
  "app/plan/talk/talk.module.css · .lines [data-talk-press][data-talk-selecting]": "말풍선의 글 고르기 상태 — 말풍선은 읽는 글이다(누르는 것이 아니다 · 속성만 적힌 선택자라 '모름'으로 걸린다)",
  "app/plan/my/channel/channel.module.css · .caption": "글 올리기 화면의 본문 글 — 읽고 베끼는 글(쓰는 곳을 못 찾아 '모름'으로 걸린다)",
};

rule("15) 길게 눌러도 조용하다 — 누르는 것의 글자가 선택되지 않고 시스템 메뉴가 뜨지 않는다(단추류는 어디서나 · 앱 안 링크는 앱에서만 · 글 칸 · 바깥 링크는 그대로)", () => {
  const touch = /@media \(hover: none\) and \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(bare(GLOBALS))?.[1] ?? "";
  ok(touch && PRESS_SET.selector, "전역 누름 규칙(터치 화면)을 읽지 못했어요");
  ok(/^data-[a-z-]+$/.test(NATIVE_ATTR), "앱 안 표시의 이름(lib/client/press-reset.ts NATIVE_APP_ATTR)이 없어요 — 앱 안 링크를 길게 누르면 시스템 링크 메뉴가 떠요");
  const want = quietLines(), all = splitTop(PRESS_SET.selector), inTouch = rules(touch);
  ok(want.controls.includes("button") && splitTop(want.controls.slice(":where(".length, -1)).length === all.length - 1, `단추류 목록을 만들지 못했어요('${want.controls}')`);
  const show = (expect: Record<string, string>) => Object.entries(expect).map(([prop, value]) => `${prop}: ${value}`).join("; ");
  const exactly = (selector: string, expect: Record<string, string>, what: string) => {
    const found = inTouch.filter((item) => item.selectors.length === 1 && item.selectors[0] === selector);
    ok(found.length === 1, `${what} 줄이 터치 블록에 ${found.length}개예요(하나여야 해요) — ${selector} { ${show(expect)}; }`);
    const got = found[0]!.body.split(";").map((part) => part.trim()).filter(Boolean).map((part) => [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1).trim()] as const);
    // 수가 같고 적은 것마다 맞아도 모자라다 — 같은 속성을 두 번 적고 하나를 빼면(-webkit-user-select 를 빼고 user-select 를 두 번) 수는 같다. 바라는 속성이 빠짐없이 있어야 한다(iOS 는 -webkit- 줄을 듣는다)
    ok(got.length === Object.keys(expect).length && got.every(([prop, value]) => expect[prop] === value) && Object.keys(expect).every((prop) => got.some(([name]) => name === prop)), `${what} 줄은 '${show(expect)}' 를 빠짐없이, 그것만 적어요('${found[0]!.body.trim()}')`);
  };
  exactly(want.controls, QUIET, "단추류(길게 눌러도 글자 선택 · 시스템 메뉴 없음)");
  exactly(want.links, LINKS, "앱 안 링크(앱 안에서만 — 메뉴도 없고 떠오르지도 않는다)");
  exactly(want.fields, FIELDS, "누르는 것 안의 글 칸(그대로 쓰고 고른다)");
  // 조용한 누르는 것 안의 그림 — 그림은 제 스스로 끌리는 것이라(물려받지 않는다) 한 줄에 둘을 함께 적는다: 단추류 안(어디서나) · 앱 안 링크 안(앱에서만)
  const lists = quietLineLists(want), pictureList = `${want.controlPictures}, ${want.linkPictures}`;
  const pictures = inTouch.filter((item) => item.selectors.join(", ") === pictureList);
  ok(pictures.length === 1 && pictures[0]!.body.split(";").map((part) => part.trim()).filter(Boolean).join("; ") === show(NO_DRAG), `누르는 것 안의 그림 줄이 없거나 달라요 — ${want.controlPictures}, ${want.linkPictures} { ${show(NO_DRAG)}; } (그림을 길게 누르면 끌어 옮기려는 듯 떠올라요)`);
  // 그 넷 말고는 터치 블록에서 선택 · 길게 누르기를 건드리는 줄이 없다(줄 전체로 견준다 — 조용한 선택자를 섞어 쓴 줄도 걸린다) — 링크 전부(a[href])나 글 칸에 '선택 없음'을 걸면 바깥 링크의 복사 · 공유, 입력칸의 쓰기가 죽는다
  const others = inTouch.filter((item) => /(?:user-select|touch-callout|user-drag)\s*:/.test(item.body) && !lists.includes(item.selectors.join(", ")));
  ok(!others.length, `터치 블록의 다른 줄이 선택 · 길게 누르기 · 끌어 옮기기를 건드려요 — ${others.map((item) => item.selectors.join(", ")).join(" | ")}`);
  // 앱의 다른 CSS 가 누르는 것의 글자 선택 · 시스템 메뉴 · 끌기를 되살리지 않는다 — 누르는 것에 닿을 수 있는 줄(모르면 닿는다고 본다)은 이름 붙인 것뿐
  const again: string[] = []; let revive = 0;
  for (const path of FILES) for (const item of cssRules(read(path))) {
    // 같은 속성을 두 번 적은 줄은 적힌 값 전부를 본다(첫 값만 읽으면 'none; text' 를 놓친다)
    const values = ["user-select", "-webkit-user-select", "-webkit-touch-callout", "-webkit-user-drag"].flatMap((prop) => declsAll(item.body, prop)).filter(Boolean).map(plain);
    if (!values.some((value) => value !== "none")) continue;
    for (const selector of item.selectors) {
      if (path === "app/globals.css" && selector === want.fields) continue;
      revive++;
      const id = `${path} · ${selector}`;
      if (mayBePressed(SOURCES, PRESS_SET, path, selector) && !(id in SELECT_AGAIN)) again.push(id);
    }
  }
  ok(!again.length, `누르는 것의 글자 선택 · 시스템 메뉴 · 끌기를 되살려요 — 읽고 베끼는 글이면 누르지 않는 요소에 붙이고, 꼭 필요하면 SELECT_AGAIN 에 까닭과 함께 적어요. ${listed(again)}`);
  ok(revive >= 5, `선택을 되살리는 줄을 ${revive}개만 봤어요 — 훑는 범위가 줄었어요`);
  for (const id of Object.keys(SELECT_AGAIN)) {
    const [path, selector] = id.split(" · ") as [string, string];
    ok(cssRules(read(path)).some((item) => item.selectors.includes(selector)), `SELECT_AGAIN 의 '${id}' 가 이제 없어요 — 그 줄을 지워요`);
  }
  // 앱의 다른 CSS 가 링크의 길게 누르기 메뉴를 넓게 끄지 않는다 — 링크(a)나 화면 전체(html · body · :root · *)에 -webkit-touch-callout: none 을 걸면 바깥으로 나가는 링크의 복사 · 공유가 죽는다.
  //   이 속성은 크롬에 없어 화면 규칙 ⑨ 가 재지 못한다(글자 선택 쪽은 ⑨ 가 잰다) — 글로 잡는다. 앱 안 링크는 위 조용한 줄이 이미 맡는다. 이름 붙은 묶음에 걸어 그 안으로 물려주는 것(.screen[data-live] 같은 것)은 그 묶음의 뜻이라 여기서 보지 않는다
  const wide: string[] = []; let menuOff = 0;
  for (const path of FILES) for (const item of cssRules(read(path))) {
    if (!declsAll(item.body, "-webkit-touch-callout").some((value) => plain(value) === "none")) continue;
    for (const selector of item.selectors) {
      menuOff++;
      if (path === "app/globals.css" && selector === want.links) continue;
      if (WIDE_TARGET.test(selector)) wide.push(`${path} · ${selector}`);
    }
  }
  ok(!wide.length, `링크나 화면 전체의 길게 누르기 메뉴를 꺼요 — 바깥으로 나가는 링크의 복사 · 공유가 죽어요(앱 안 링크는 터치 블록의 조용한 줄이 맡아요). ${listed(wide)}`);
  ok(menuOff >= 2, `길게 누르기 메뉴를 끄는 줄을 ${menuOff}개만 봤어요 — 훑는 범위가 줄었어요(조용한 줄 둘은 늘 있어요)`);
  // 앱 안 표시 — 앱(iOS · 안드로이드) 안일 때만 html 에 붙고, 떠날 때 뗀다(모든 화면에 하나: components/press-reset.tsx → app/layout.tsx)
  const install = pressReset.installPressReset;
  ok(typeof install === "function", "lib/client/press-reset.ts installPressReset 가 없어요");
  const attrs = new Map<string, string>(), hooks = { addEventListener() { /* 듣는 것은 이 칸이 보지 않는다 */ }, removeEventListener() { /* 같음 */ } };
  const doc = { ...hooks, documentElement: { setAttribute: (key: string, value: string) => { attrs.set(key, value); }, removeAttribute: (key: string) => { attrs.delete(key); } }, visibilityState: "visible", activeElement: null };
  const win = { ...hooks, location: { hostname: "example.test", href: "https://example.test/plan/talk" } };
  const offWeb = install(doc, win, { native: () => false });
  ok(!attrs.has(NATIVE_ATTR), "웹 브라우저인데 앱 안 표시가 붙었어요(웹의 링크 메뉴 — 새 탭에서 열기 · 링크 복사 — 가 죽어요)");
  offWeb();
  const offApp = install(doc, win, { native: () => true });
  ok(attrs.has(NATIVE_ATTR), "앱 안인데 표시가 없어요(앱 안 링크를 길게 누르면 시스템 링크 메뉴가 떠요)");
  offApp();
  ok(!attrs.has(NATIVE_ATTR), "화면을 떠날 때 앱 안 표시를 떼지 않아요");
  ok(/<PressReset\b/.test(read("app/layout.tsx")) && /installPressReset\(document, window\)/.test(read("components/press-reset.tsx")), "앱 안 표시를 붙이는 부품(components/press-reset.tsx)이 모든 화면(app/layout.tsx)에 걸려 있지 않아요");
  // 화면 규칙이 진짜 요소의 계산된 값을 잰다 — 단추류 · (앱 표시가 있을 때) 앱 안 링크는 none, 글 칸은 none 이 아님, 바깥 링크는 앱 표시가 있어도 그대로
  const screen = read("scripts/ui-rules.d/press-feel-spacing.mjs");
  ok(/const NATIVE_APP_ATTR = [^\n]*appValues\("lib\/client\/press-reset\.ts", \["NATIVE_APP_ATTR"\]\)/.test(screen) && /const QUIET_LINES = quietTargets\(PRESS_SELECTOR, NATIVE_APP_ATTR\);/.test(screen) && (screen.match(/quietSeen \+= await noSelect\(/g) ?? []).length >= 5 && /if \(quietSeen < \d+\) fail\(/.test(screen) && /if \(quietFields < \d+\) fail\(/.test(screen) && /if \(quietLinks < \d+\) fail\(/.test(screen) && /webkitUserDrag/.test(screen) && /재는 조각: 단추 안의 그림인데 -webkit-user-drag/.test(screen) && /재는 조각: 바깥으로 나가는 링크인데 조용해졌어요/.test(screen) && /\.catch\(\(error\) => \(\{ failed: /.test(screen) && /if \(seen\.failed\) \{ fail\(/.test(screen) && /if \(!seen\) \{ fail\(/.test(screen), "화면 규칙(press-feel-spacing ⑨)이 진짜 요소의 글자 선택 · 끌어 옮기기 값을 재지 않아요");
});

rule("14) 누르는 것 안의 누르는 것 — 안쪽 것만 줄어든다(바깥 · 안이 겹쳐 두 번 줄지 않는다)", () => {
  const touch = /@media \(hover: none\) and \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(bare(GLOBALS))?.[1] ?? "";
  ok(touch && PRESS_SET.selector, "전역 누름 규칙(터치 화면)을 읽지 못했어요");
  // :has() 는 겹쳐 쓸 수 없다(겹치면 줄 전체가 버려진다) — 안쪽 목록은 :has 가 든 것만 뺀 나머지 전부(전역 누름에 새 종류를 더하면 여기도 함께 늘어난다)
  const all = splitTop(PRESS_SET.selector), inner = all.filter((item) => !item.includes(":has("));
  ok(inner.includes("button") && inner.includes("a[href]") && inner.length >= all.length - 1, `안쪽 목록을 만들지 못했어요('${inner.join(", ")}')`);
  const base = `:where(${all.join(", ")})`, want = `${base}:active:has(:where(${inner.join(", ")}):active:not(:disabled))`;
  // 터치 블록의 줄은 기본 줄 · 누른 줄 · '안쪽 것만' 줄, 그리고 길게 눌러도 조용한 줄 넷(선택자 · 적는 것은 15 가 글자 그대로 본다) — 그 밖의 줄이 끼어들면 여기서 걸린다
  //   조용한 줄은 줄 전체(선택자 목록)로 견준다 — 선택자를 하나씩 따로 보면, 조용한 선택자를 섞어 쓴 새 줄이 '아는 줄'로 빠진다
  //   줄을 다른 @규칙으로 싸지도 않는다 — @media (min-width: …) · @supports 로 싸면 선택자와 적는 것은 그대로인데 휴대폰에서 꺼진다(이 시험은 선택자와 적는 것만 읽는다)
  ok(!touch.includes("@"), "터치 블록 안에 다른 @규칙이 있어요 — 줄을 싸지 말고 터치 블록에 바로 적어요(싼 줄은 선택자가 같아도 휴대폰에서 꺼질 수 있어요)");
  const quiet = quietLineLists();
  const found = rules(touch).filter((item) => !item.selectors.every((selector) => selector === base || selector === `${base}:active:not(:disabled)`) && !quiet.includes(item.selectors.join(", ")));
  ok(found.length === 1 && found[0]!.selectors.length === 1 && found[0]!.selectors[0] === want, `전역 누름에 '안쪽 것만 줄어든다' 줄이 없거나 달라요 — ${want} { scale: none; } ('${found.map((item) => item.selectors.join(", ")).join(" | ") || "없음"}')`);
  const body = found[0]!.body.split(";").map((part) => part.trim()).filter(Boolean);
  ok(body.length === 1 && body[0] === "scale: none", `그 줄은 scale: none 하나만 적어요('${body.join("; ")}')`);
  // 누른 줄(scale: var(--press-scale))보다 뒤에 온다 — 세기가 같아져도 이 줄이 이긴다
  const order = rules(touch).map((item) => item.selectors.join(", "));
  ok(order.indexOf(want) > order.findIndex((selector) => selector.endsWith(":active:not(:disabled)")), "'안쪽 것만' 줄이 누른 줄보다 앞에 있어요");
  // 화면 규칙이 진짜 화면에 그런 묶음을 놓고 눌러 본다 — 안쪽 단추만 표의 크기로 · 묶음의 빈 곳을 누르면 묶음이 줄어든다(바깥 누름은 살아 있다)
  const screen = read("scripts/ui-rules.d/press-feel-spacing.mjs");
  ok(/pressScene\("누르는 것 안의 누르는 것\(안쪽 단추\)", \[\["\[data-press-nest\] > button", 1\]\], 1\)/.test(screen) && /pressScene\("누르는 것 안의 누르는 것\(바깥 묶음\)", \[\["label\[data-press-nest\]", 1\]\], 1\)/.test(screen), "화면 규칙(press-feel-spacing ⑧)이 누르는 것 안의 누르는 것을 눌러 보지 않아요");
});

void (async () => {
  const name = "9) 다시 열 때 동의 상태 — 들어올 때 읽는 상태를 기다려 쓴다 · 동의했을 때만 띠를 숨긴다 · 붙잡기가 없거나 못 읽으면 띠를 띄운다";
  try {
    ok(await agreedNow({ enter: async () => "agreed", agreed: () => true }) === true, "동의한 손님인데 동의하지 않았다고 읽어요");
    ok(await agreedNow({ enter: async () => "step", agreed: () => false }) === false, "동의하지 않은 손님을 동의했다고 읽어요");
    ok(await agreedNow({ enter: async () => "skipped", agreed: () => null }) === false, "모르는 상태를 동의로 읽어요");
    ok(await agreedNow(null) === false && await agreedNow({}) === false && await agreedNow({ enter: "x", agreed: true }) === false, "동의 붙잡기가 없는데 동의로 읽어요");
    ok(await agreedNow({ enter: async () => { throw new Error("읽지 못함"); }, agreed: () => false }) === false, "상태를 못 읽었는데 동의로 읽어요");
    // 들어올 때 읽기가 끝난 뒤의 값을 쓴다(읽는 중의 옛 값이 아니다)
    let known: boolean | null = null;
    ok(await agreedNow({ enter: async () => { await Promise.resolve(); known = true; }, agreed: () => known }) === true, "들어올 때 읽기를 기다리지 않고 옛 값을 썼어요");
    console.log(`PASS ${name}`);
  } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
  const kept = "12) 띠의 링크로 나갔다 돌아오면 입력칸에 쓰던 글이 그대로 — 한 번만 · 같은 대화에만 · 저절로 보내지 않는다";
  try {
    const found = await import("../lib/talk/draft-keep").catch(() => null) as { keepTalkDraft?: unknown; takeTalkDraft?: unknown; TALK_DRAFT_KEEP?: { ms?: unknown; key?: unknown } } | null;
    ok(found && typeof found.keepTalkDraft === "function" && typeof found.takeTalkDraft === "function", "lib/talk/draft-keep.ts 에 keepTalkDraft · takeTalkDraft 가 없어요 — 동의하러 다녀오면 '전송 안 됨' 말풍선만 남고 입력칸이 비어요");
    const keepBy = found.keepTalkDraft as (storage: unknown, planId: string | null, text: string, now: number, by: string | null) => boolean, takeBy = found.takeTalkDraft as (storage: unknown, planId: string | null, now: number, by: string | null) => string | null;
    // 이 칸은 한 계정의 화면 안에서 본다 — 맡긴 계정에게만 돌려주는 것(다른 계정 · 계정 모름)은 scripts/rule-device-talk-owner.test.ts 8
    const ME = "account-me";
    const keep = (storage: unknown, planId: string | null, text: string, now: number) => keepBy(storage, planId, text, now, ME), take = (storage: unknown, planId: string | null, now: number) => takeBy(storage, planId, now, ME);
    // 망가진 값을 볼 때 — 주인 칸은 멀쩡하게 채워 둔다(주인이 없어서가 아니라 그 값이 망가져서 버리는지 본다)
    const owned = (raw: string) => { try { const value: unknown = JSON.parse(raw); return value && typeof value === "object" && !Array.isArray(value) ? JSON.stringify({ ...value, by: ME }) : raw; } catch { return raw; } };
    const life = Number(found.TALK_DRAFT_KEEP?.ms);
    ok(Number.isFinite(life) && life >= 5 * 60_000 && life <= 60 * 60_000, `맡겨 두는 시간(${life})이 5분 ~ 1시간이 아니에요 — 동의 글을 읽고 돌아올 만큼, 하지만 오래 남지 않게`);
    // 맡겨 둔 글도 쓰다 만 대화 입력이다 — 그 묶음(coach-input:) 안에 둔다. 로그아웃 · 계정 바뀜은 묶음 하나로 지우고(lib/plan-builder/plan-store.ts), 지우는 쪽이 기능마다 열쇠를 따로 알지 않는다
    const slot = String(found.TALK_DRAFT_KEEP?.key ?? "");
    ok(slot.startsWith("coach-input:") && slot.length > "coach-input:".length, `맡겨 두는 열쇠(${slot})가 쓰다 만 대화 입력 묶음(coach-input:) 밖이에요 — 로그아웃 · 계정 바뀜이 묶음으로 지우는 자리에서 빠져요`);
    ok(!/TALK_DRAFT_KEEP/.test(read("lib/plan-builder/plan-store.ts")), "지우는 쪽(plan-store)이 맡겨 두는 열쇠를 따로 알고 있어요 — 묶음 하나로 지워요(열쇠가 늘 때마다 지우는 줄을 더하지 않게)");
    const box = () => { const map = new Map<string, string>(); return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key) }; };
    const NOW = 1_800_000_000_000, SAID = "명함도 만들어 줘";
    // 같은 대화로 돌아오면 그 글 — 한 번만(꺼내면 지운다). null = 사업 전 대화
    let tab = box();
    // 저장소에 남은 칸 수 — 함수로 읽는다(타입 검사가 앞 줄에서 본 값으로 좁혀 두지 않게)
    const held = () => tab.map.size;
    ok(keep(tab, null, SAID, NOW) === true && held() === 1 && take(tab, null, NOW + 60_000) === SAID, "맡긴 글이 같은 대화(사업 전 대화)에 돌아오지 않아요");
    ok(take(tab, null, NOW + 61_000) === null && held() === 0, "맡긴 글을 두 번 돌려줘요(새로 고침 · 뒤로 가기로 다시 들어가요)");
    tab = box();
    ok(keep(tab, "plan-1", SAID, NOW) === true && take(tab, "plan-1", NOW + 1000) === SAID && held() === 0, "맡긴 글이 같은 사업 대화에 돌아오지 않아요");
    // 다른 대화에는 주지 않고 버린다(사업 대화 ↔ 사업 전 대화 · 다른 사업)
    for (const [from, to] of [["plan-1", null], [null, "plan-1"], ["plan-1", "plan-2"]] as const) {
      tab = box(); keep(tab, from, SAID, NOW);
      ok(take(tab, to, NOW + 1000) === null && held() === 0 && take(tab, from, NOW + 2000) === null, `다른 대화(${from} → ${to})에 글을 돌려주거나, 버리지 않고 남겨 둬요`);
    }
    // 오래된 글 · 시계가 어긋난 글은 버린다
    tab = box(); keep(tab, null, SAID, NOW);
    ok(take(tab, null, NOW + life) === SAID, "맡겨 두는 시간 안인데 돌려주지 않아요");
    tab = box(); keep(tab, null, SAID, NOW);
    ok(take(tab, null, NOW + life + 1) === null && held() === 0, "오래된 글을 돌려줘요");
    tab = box(); keep(tab, null, SAID, NOW);
    ok(take(tab, null, NOW - 1) === null && held() === 0, "미래에 맡긴 글(시계가 어긋남)을 돌려줘요");
    // 빈 글은 맡기지 않고, 앞서 맡긴 것도 지운다(손님이 입력칸을 비우고 떠났다)
    tab = box(); keep(tab, null, SAID, NOW);
    ok(keep(tab, null, "  \n ", NOW + 1) === false && held() === 0 && take(tab, null, NOW + 2) === null, "빈 글을 맡기거나 앞서 맡긴 글을 남겨 둬요");
    // 나중에 맡긴 것이 앞의 것을 덮는다(하나만 맡는다)
    tab = box(); keep(tab, "plan-1", "앞의 글", NOW); keep(tab, null, SAID, NOW + 5);
    ok(held() === 1 && take(tab, null, NOW + 10) === SAID, "맡긴 글이 둘이 되거나 나중 글이 아니에요");
    // 저장소가 없거나 막혔거나 망가진 값이어도 터지지 않는다
    ok(keep(null, null, SAID, NOW) === false && take(null, null, NOW) === null && take(undefined, null, NOW) === null, "저장소가 없을 때 터지거나 글을 지어내요");
    const broken = { getItem: () => { throw new Error("막힘"); }, setItem: () => { throw new Error("막힘"); }, removeItem: () => { throw new Error("막힘"); } };
    ok(keep(broken, null, SAID, NOW) === false && take(broken, null, NOW) === null, "저장소가 막혔을 때 터져요");
    for (const value of ["", "x", "[]", "null", "3", JSON.stringify({ plan: null, text: 3, at: NOW }), JSON.stringify({ plan: null, text: SAID }), JSON.stringify({ plan: 1, text: SAID, at: NOW }), JSON.stringify({ text: SAID, at: NOW }), JSON.stringify({ plan: null, text: "   ", at: NOW }), JSON.stringify({ plan: null, text: SAID, at: "어제" })]) {
      tab = box(); keep(tab, null, SAID, NOW);
      const key = [...tab.map.keys()][0]!; tab.map.set(key, owned(value));
      ok(take(tab, null, NOW + 1) === null && held() === 0, `망가진 값(${value.slice(0, 28)})을 글로 돌려주거나 남겨 둬요`);
    }
    // 긴 글은 보낼 수 있는 길이까지만
    const { TALK_LIMITS } = await import("../lib/talk/config");
    tab = box(); keep(tab, null, "가".repeat(TALK_LIMITS.message + 50), NOW);
    ok(take(tab, null, NOW + 1)?.length === TALK_LIMITS.message, "보낼 수 있는 길이를 넘는 글을 돌려줘요");
    // 화면 — 띠의 링크를 누를 때 입력칸의 글을 맡기고, 대화가 열리면 꺼내 빈 입력칸에만 돌려준다. 보내지 않는다(보내기는 손님이 누른다)
    const talk = read("app/plan/talk/Talk.tsx");
    ok(/<Link href=\{shownLink\.href\} data-talk-band-link="" onClick=\{\(\) => \{ keepTalkDraft\(tabStorage\(\), plan\.current, draft, Date\.now\(\), account\); \}\}>/.test(talk), "띠의 링크를 누를 때 입력칸의 글을 맡기지 않아요");
    const reopen = /useEffect\(\(\) => \{\s*if \(!ready\) return;[\s\S]{0,1200}?\}, \[ready\]\);/.exec(talk)?.[0] ?? "";
    const GIVE_BACK = /const keptDraft = takeTalkDraft\(tabStorage\(\), plan\.current, Date\.now\(\), account\);\s*if \(keptDraft\) setDraft\(\(current\) => \(current\.trim\(\) \? current : keptDraft\)\);/;
    ok(GIVE_BACK.test(reopen), "대화가 열릴 때(ready) 맡겨 둔 글을 빈 입력칸에 돌려주지 않아요(쓰던 글이 있으면 덮지 않는다)");
    // 그 한 문장을 빼면 꺼내는 곳 · 꺼낸 글을 쓰는 곳이 남지 않는다 — 맡겨 둔 글은 입력칸에 돌려주는 데만 쓴다
    const elsewhere = talk.replace(GIVE_BACK, "");
    ok(elsewhere !== talk && !/takeTalkDraft\(|\bkeptDraft\b/.test(elsewhere), "맡겨 둔 글(keptDraft)을 입력칸에 돌려주는 것 말고 다른 데(보내기 · 줄 세우기)에 써요 — 보내기는 손님이 눌러요");
    // 화면 규칙이 진짜 화면에서 다녀온다 — 띠의 링크를 누르고 · 돌아와 입력칸의 글 · 저절로 보내지 않음 · 한 번만
    const screen = read("scripts/ui-rules.d/press-feel-spacing.mjs");
    ok(/querySelector\("\[data-talk-band-link\]"\)\?\.click\(\)/.test(screen) && /if \(after\.draft !== DRAFT\) fail\(/.test(screen) && /after\.mine !== SAYS\.length \|\| after\.unsent !== SAYS\.length \|\| after\.answering/.test(screen) && /if \(again\.draft\) fail\(/.test(screen), "화면 규칙(press-feel-spacing ③)이 띠의 링크로 다녀오는 장면을 재지 않아요");
    console.log(`PASS ${kept}`);
  } catch (error) { failed++; console.log(`FAIL ${kept}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
  if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); }
  console.log("\nrule-press-feel: 모두 통과");
})();
