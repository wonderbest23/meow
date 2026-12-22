import { readdirSync, readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import { TALK_FAIL_KINDS, TALK_FAIL_TABLE, talkFailBandLink } from "../lib/talk/fail-table";
import { MY_SUB_SCREENS } from "../lib/prefs/settings-menu";
import { agreedNow, consentBand, reopenSend, sendMark } from "../lib/talk/send-fail";
import { TALK_SEARCH } from "../lib/talk/search";
// @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
import { lineRows as lineRowsRaw } from "./ui-rules-lines.mjs";
import type { TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 누르는 느낌 · 간격 · 정렬(2026-12-22 사장님 — "버튼류 눌러지는 애니메이션효과 … 사용감이랑 직결되는 문제", 캡처 둘: 두 줄 안내 띠가 가운데 맞춤으로 흐트러짐 ·
 *   '전송 안 됨'이 제 말풍선보다 아래 말풍선에 더 붙음). 사례를 고치지 않고 어긴 일반 규칙을 건다.
 *   값은 참고 앱 코드 표(lib/measured/registry.json tokens/motion.* · talk/*) 한 곳 — 이 시험은 숫자를 적지 않고 표에서 읽는다.
 *   화면 쪽(계산된 간격 · 정렬 · 누른 동안의 크기)은 scripts/ui-rules.d/press-feel-spacing.mjs 가 진짜 대화 화면에서 잰다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 누름 값 한 곳 — 전역 변수(--press-scale · --press-in · --press-out · --press-ease)가 표의 press-dim 값이고, 전역 누름 규칙은 그 변수만 쓴다 · 두 번 눌러 확대 없음
 *   2) 대화 화면 · 공통 부품의 :active 는 크기를 scale 속성 + 변수로만 줄인다 — 날 숫자 없음 · transform: scale 없음(전역 규칙과 겹쳐 두 번 줄지 않게)
 *   3) 누르면 줄어드는 것은 뚝 바뀌지 않는다 — 그 요소의 transition 에 scale 이 있다 · 보기 칩은 색도 같은 시간으로
 *   4) 움직임 줄이기 — 줄어듦이 꺼지고(변수 1) transition 도 함께 줄인다 · 작은 로딩 회전 예외는 그대로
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
const num = (value: string) => Number.parseFloat(value.replace(/^\./, "0."));
function walk(dir: string): string[] {
  return readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(`${dir}/${entry.name}`) : entry.name.endsWith(".css") ? [`${dir}/${entry.name}`] : []);
}
/** 누름 규칙을 거는 두 폴더 — 대화 화면 · 공통 부품 */
const FILES = [...walk("app/plan/talk"), ...walk("components")];
const GLOBALS = read("app/globals.css"), TALK = read("app/plan/talk/talk.module.css");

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

rule("2) 대화 화면 · 공통 부품의 :active — 크기는 scale 속성 + 변수로만(날 숫자 · transform: scale 없음)", () => {
  ok(FILES.length > 40, `CSS 파일을 못 찾았어요(${FILES.length})`);
  const bad: string[] = [];
  for (const file of FILES) for (const item of rules(read(file))) {
    if (!item.selectors.some((s) => s.includes(":active"))) continue;
    if (/transform\s*:[^;]*scale\(/.test(item.body)) bad.push(`${file} '${item.selectors.join(", ")}' — transform: scale 은 전역 누름(scale 속성)과 겹쳐 두 번 줄어요`);
    const scale = decl(item.body, "scale");
    if (scale && !SCALE_OK.has(scale)) bad.push(`${file} '${item.selectors.join(", ")}' — scale: ${scale}(변수 var(--press-scale) 로)`);
  }
  ok(!bad.length, bad.slice(0, 4).join(" / "));
});

rule("3) 줄어드는 것은 뚝 바뀌지 않는다 — 그 요소의 transition 에 scale · 보기 칩은 색도 같은 시간", () => {
  const bad: string[] = [];
  let seen = 0;
  for (const file of FILES) {
    const all = rules(read(file));
    for (const item of all) {
      const scale = decl(item.body, "scale");
      if (!scale || scale === "none") continue;
      for (const selector of item.selectors.filter((s) => s.includes(":active"))) {
        seen++;
        const base = selector.replace(/:active/g, "").replace(/:not\(:disabled\)/g, "").trim();
        // 그 요소의 transition 선언 가운데 하나라도(움직임 줄이기의 'transition: none' 은 따로 둔 예외 줄이다)
        const transitions = all.filter((other) => other.selectors.includes(base)).map((other) => decl(other.body, "transition")).filter(Boolean);
        if (!transitions.some((value) => /(?:^|,\s*)scale\s+var\(--(?:press-out|rc-cmp-press-time)\)/.test(value))) bad.push(`${file} '${base}' — transition 에 scale 이 없어요('${transitions.join(" | ") || "없음"}')`);
      }
    }
  }
  ok(seen >= 6, `누름 줄을 못 찾았어요(${seen})`);
  ok(!bad.length, bad.slice(0, 4).join(" / "));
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
  if (failed) { console.log(`\n${failed}개 실패`); process.exit(1); }
  console.log("\nrule-press-feel: 모두 통과");
})();
