import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { tl } from "../lib/look/toss.mjs";
import { mv } from "../lib/measured/index.mjs";

/*
 * 대화 카드 안 단추는 실측 부품만(2026-12-04 사장님: "추측으로 구현하면 절대 안 돼" · "스스로 추측하거나 임의로 하지 말고 그대로 학습해").
 * 참고 앱에서 잰 단추는 셋뿐이다(저장소 밖 명세 09 §5-1 · 명세 10 §2-4 · §4-3):
 *   승인 카드 단추   네모 44(누르는 자리 48) · 반반 · 사이 8 — 거절 #F4F4F4 바탕 #DB1A1D 글 보통 굵기 / 실행 #000 바탕 #FFF 글 굵게 17
 *   서버 브라우저 카드 [열기]   검정 네모 42 · 가로 꽉 · 흰 굵은 글 16
 *   둘러보기 칩      네모 32 · #F4F4F4 바탕 · #000 글 15 굵기 500(앱 코드 typeCapsuleLabel medium)
 * 우리에게만 있는 카드(사업계획서 만들기 · 결과물 · 값 요약 · 서류 · 본인확인 · 다시 들어왔을 때 줄)와 보기 칩도 이 셋만 쓴다 — 파란 그라데이션 주 단추 · 흰 테두리 단추 · 점선 칩은 대화 안에 없다.
 * 실행도 거절도 아닌 곁 단추(서명 카드 [내 서명 먼저 넣기] · [링크 복사])는 부품의 soft — 새 값 없이 잰 값(거절 단추 바탕 · 굵기 + 되돌리기 창 [취소] 검정 글)만 묶었다(규칙 1 · 6).
 * '사업계획서 만들기' 카드는 승인 카드 부품 그대로다(흰 카드 r28 · 제목 + 옆 상태 표(2026-12-11 — 예전 끝 줄 '상태') · [취소] 왼쪽 / 동사 한 단어 오른쪽 · 질문은 카드 다음 말풍선).
 * 실제 계산된 값(getComputedStyle)은 scripts/ui-rules.mjs ⑰ 가 확인 화면 /dev/talk-cards 에서 본다. 여기는 크롬 없이 소스로 본다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const rx = (value: string) => new RegExp(`${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=;|\\s|$)`);
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const css = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const block = (sheet: string, selector: string) => { const at = sheet.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`)); assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`); const open = sheet.indexOf("{", at), close = sheet.indexOf("}", open); return sheet.slice(open + 1, close); };
const has = (body: string, prop: string, value: RegExp, why: string) => assert.match(body, new RegExp(`(^|;|\\s)${prop}:\\s*${value.source}`, "i"), why);
const part = (source: string, name: string) => { const from = source.indexOf(`function ${name}(`); assert.ok(from >= 0, `${name} 이 있다`); const next = source.indexOf("\nfunction ", from + 10); return source.slice(from, next < 0 ? undefined : next); };
/** JSX 여는 꼬리표 하나(`<button … >`) — 속성 안 { } 의 화살표(=>)에서 끊기지 않게 괄호 깊이를 센다 */
const openTags = (source: string, names: readonly string[]) => {
  const out: string[] = [];
  for (const hit of source.matchAll(new RegExp(`<(?:${names.join("|")})(?=[\\s>/])`, "g"))) {
    let depth = 0, at = hit.index ?? 0;
    for (; at < source.length; at++) { const c = source[at]; if (c === "{") depth++; else if (c === "}") depth--; else if (c === ">" && depth === 0) break; }
    out.push(source.slice(hit.index, at + 1));
  }
  return out;
};
/** CSS 규칙 묶음 [고르개, 몸] — 주석 뺀 글에서 */
const rules = (sheet: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body] as const);

/**
 * 대화 안에 그려지는 우리 카드의 소스 — ⑰ 이 재는 장면(/dev/talk-cards 의 [data-card-fixture])의 우리 카드는 모두 여기 있어야 한다(규칙 6 이 장면에서 거꾸로 찾아 확인).
 * 인증 코드 · 앱 승인 · 결제 카드(components/agent-request-card — 참고 앱에도 있는 카드)는 실측이 없어(명세 10 §4-5 · §11) 지금 모양 그대로 둔다 —
 * 실측이 나오면 그 값으로 다시 만들고 이 목록에 넣는다(scripts/talk-cards.test.ts 5).
 */
const CARD_SOURCES = ["app/plan/talk/TalkCards.tsx", "app/plan/talk/TalkDocumentsCard.tsx", "components/agent-identity-card.tsx", "app/plan/talk/TalkOutbound.tsx", "app/plan/talk/TalkOwnSign.tsx", "app/plan/talk/TalkApply.tsx"] as const;
/** 카드 소스 + 다시 들어왔을 때 줄(대화 화면 Talk.tsx — 화면 전체라 규칙 6 의 '단추 하나하나'는 보지 않는다) */
const CHAT_SOURCES = [...CARD_SOURCES, "app/plan/talk/Talk.tsx"] as const;
/** 참고 앱에서 잰 부품 그 자체(그 CSS 가 실측 값의 근거) — 장면이 이 부품을 그리면 규칙 6 은 그 소스를 다시 보지 않는다 */
const MEASURED_PARTS = ["components/agent-approval-card.tsx", "components/agent-choice-card.tsx", "components/agent-browser-card.tsx", "components/agent-vault-login-card.tsx", "components/talk-pill.tsx"] as const;
/**
 * 카드 소스 안에서 TalkPill 이 아닌 단추 · 링크가 쓸 수 있는 잰 부품 class(그 밖은 모두 TalkPill):
 *   approval.no · approval.yes  승인 카드 단추 줄(명세 09 §5-1 — components/agent-approval-card.module.css '.card .buttons')
 *   settings.open                설정 여는 카드 [설정 열기](앱 코드 명세 23 C-9 — app/plan/talk/settings-card.module.css, 연결이 없을 때의 연동 카드가 같은 틀)
 */
const MEASURED_BUTTON_CLASSES = ["approval.no", "approval.yes", "settings.open"] as const;

async function main() {
  await rule("1) 단추 부품 한 벌(components/talk-pill) = 참고 앱 실측 값 — 승인 카드 단추 · 서버 브라우저 카드 [열기]와 같은 값", () => {
    const pill = css("components/talk-pill.module.css");
    const base = block(pill, ".pill");
    has(base, "border-radius", rx(E.button.radius), "작은 모서리의 네모(2026-12-25 새 모양)"); has(base, "border", /0/, "테두리 없음"); has(base, "opacity", /1/, "흐리지 않는다");
    const half = block(pill, ".pill[data-size=half]");
    has(half, "height", /44px/, "승인 카드 단추 44"); has(half, "font-size", /17px/, "17");
    has(block(pill, ".pill[data-size=half]::after"), "inset", /-2px 0/, "누르는 자리 48");
    const wide = block(pill, ".pill[data-size=wide]");
    has(wide, "height", /42px/, "[열기] 42"); has(wide, "width", /100%/, "가로 꽉"); has(wide, "font-size", /16px/, "16");
    const go = block(pill, ".pill[data-tone=go]"), no = block(pill, ".pill[data-tone=no]");
    has(go, "background", /#000000/, "실행 #000"); has(go, "color", /#ffffff/, "흰 글"); has(go, "font-weight", /700/, "굵게");
    has(no, "background", /#f4f4f4/, "거절 #F4F4F4"); has(no, "color", /#db1a1d/, "빨간 글"); has(no, "font-weight", /400/, "보통 굵기");
    // soft — 곁 단추(실행도 거절도 아닌 것: 서명 카드 [내 서명 먼저 넣기] · [링크 복사]). 새 값 없이 잰 값만 — 회색 바탕 · 보통 굵기는 승인 카드 거절 단추(09 §5-1),
    //   검정 글은 참고 앱의 곁 단추 되돌리기 창 [취소](10 §3-8 — 회색 바탕 검정 글). 빨간 글은 '그만두기'에만 쓴다
    const soft = block(pill, ".pill[data-tone=soft]");
    has(soft, "background", new RegExp(String(mv("doc09/5-1/rejectButton.background")), "i"), "곁 단추 바탕 = 거절 단추 바탕(실측 표)");
    has(soft, "color", new RegExp(String(mv("doc10/3-8/rewindDialog.cancelTextColor")), "i"), "곁 단추 글 = 되돌리기 창 [취소] 검정(실측 표)");
    has(soft, "font-weight", new RegExp(String(mv("doc09/3/rejectButton.weight"))), "곁 단추 굵기 = 거절 단추 보통 굵기(실측 표)");
    assert.match(code(read("components/talk-pill.tsx")), /tone\?: "go" \| "no" \| "off" \| "soft"/, "tone 은 넷(go · no · off · soft)");
    assert.match(pill, /:global\(html\[data-app-theme="dark"\]\) \.pill\[data-tone=soft\] \{[^}]*var\(--ui-chip\)[^}]*var\(--ui-ink\)/, "어두운 화면 곁 단추 = 칩 바탕 · 본문 글(어두운 표)");
    has(block(pill, ".pill:disabled"), "opacity", /1 !important/, "못 누르는 단추도 흐리지 않는다(전역 button:disabled 를 이긴다)");
    // 같은 값이 실측 카드에 있다 — 새로 지은 값이 아니다
    const approval = css("components/agent-approval-card.module.css"), browser = css("components/agent-browser-card.module.css");
    for (const [what, sheet, values] of [["승인 카드", approval, ["height: 44px", "#000000", "#ffffff", "#f4f4f4", "#db1a1d", "font-size: 17px", "inset: -2px 0"]], ["브라우저 카드", browser, ["height: 42px", "font-size: 16px", "#000000"]]] as const) {
      for (const value of values) assert.ok(sheet.includes(value), `${what} CSS 에 ${value} 가 있다(부품 값의 근거)`);
    }
    const tsx = code(read("components/talk-pill.tsx"));
    assert.match(tsx, /data-tone=\{tone\}/, "색은 tone 하나(go · no)"); assert.match(tsx, /data-size=\{size\}/, "크기는 size 하나(half · wide)");
    assert.ok(!/style=\{/.test(tsx), "부르는 쪽이 색 · 크기를 덮지 않는다");
  });

  await rule("2) 대화 안 우리 카드 · 줄에는 AppButton(파란 그라데이션 · 흰 테두리 단추)이 없다 — 단추는 TalkPill · 실측 카드 부품만", () => {
    for (const path of CHAT_SOURCES) {
      const source = code(read(path));
      assert.ok(!/<AppButton\b/.test(source), `${path}: 대화 안에 AppButton 이 있어요`);
      assert.ok(!/from "[./]*components\/app-button"|from "\.\/app-button"/.test(source), `${path}: app-button 을 가져오지 않는다`);
    }
    // 서류 카드(상황판 부품 work-checklist-card — 대화 안에만 쓴다)의 단추도 TalkPill
    const checklist = code(read("components/work-checklist-card.tsx"));
    assert.ok(!/<AppButton\b/.test(checklist) && /<TalkPill /.test(checklist), "서류 카드 단추 = 잰 단추");
    // 대화 칸의 CSS 에 파란 그라데이션 · 주 단추 색이 없다
    const talkCss = css("app/plan/talk/talk.module.css");
    assert.ok(!/--app-cta|linear-gradient/.test(talkCss), "talk.module.css 에 파란 그라데이션이 없다");
  });

  await rule("3) '사업계획서 만들기' 카드 = 승인 카드 부품 그대로 — 흰 카드 · 제목(옆에 상태 작은 표) · [취소] 왼쪽 / 동사 한 단어 오른쪽 · 질문은 카드 다음 말풍선", () => {
    const cards = code(read("app/plan/talk/TalkCards.tsx"));
    const confirm = part(cards, "ConfirmPlanCard");
    assert.match(cards, /import approval from "\.\.\/\.\.\/\.\.\/components\/agent-approval-card\.module\.css"/, "승인 카드 CSS(실측 값) 그대로");
    assert.match(confirm, /className=\{approval\.card\}/, "흰 카드 r28 · 그림자");
    assert.match(confirm, /className=\{approval\.title\}/, "제목 굵게 17");
    // 예전 이름–값 끝 줄 '상태'(실측)는 2026-12-11 사장님 결정('상태는 제목 옆 작은 표')으로 제목 옆 표가 됐다 — scripts/rule-card-text-plain.test.ts 13
    assert.match(confirm, /<CardTitle title=\{`\$\{card\.title\} 만들기`\} tag=\{CARD_STATUS\["confirm-plan"\]\[state\.step\]\}/, "상태는 제목 옆 작은 표");
    assert.doesNotMatch(confirm, /<dt>상태<\/dt>/, "'상태' 이름 칸 없음");
    assert.match(confirm, /className=\{approval\.buttons\}/, "단추 줄(반반 · 사이 8)");
    const no = confirm.indexOf("approval.no"), yes = confirm.indexOf("approval.yes");
    assert.ok(no > 0 && yes > no, "[취소]가 왼쪽 · 실행이 오른쪽");
    assert.match(confirm, /\{APPROVAL_DECLINE\}/, "거절 단추 글 = 승인 카드와 같은 '취소'");
    assert.match(confirm, /<p className=\{questionClassName\} data-agent-approval-question="">\{PLAN_QUESTION\}<\/p>/, "질문은 카드 다음 말풍선(AI 답 모양)");
    assert.ok(!/<AppButton|<TalkPill/.test(confirm), "승인 카드 단추 말고 다른 단추가 없다");
    const verbs = [...confirm.matchAll(/PLAN_VERB\.(\w+)/g)].map((hit) => hit[1]);
    assert.ok(verbs.length >= 1, "실행 단추 글은 표(PLAN_VERB)에서");
    const table = cards.match(/const PLAN_VERB = \{([^}]*)\}/)?.[1] ?? "";
    for (const [, word] of table.matchAll(/:\s*"([^"]*)"/g)) assert.match(word, /^[가-힣]{2,3}( [가-힣]{2,3})?$/, `실행 단추 글 '${word}' 은 짧은 동사(구)`);
    // 답한 뒤: 카드는 회색으로 남고(접지 않음) 고른 쪽 ✓
    assert.match(confirm, /data-answered=\{chosen \? "" : undefined\}/, "답한 뒤 회색");
    assert.match(confirm, /data-chosen=\{chosen === "decline" \? "" : undefined\}/, "고른 쪽 표시(취소)");
    assert.match(confirm, /data-chosen=\{chosen === "approve" \? "" : undefined\}/, "고른 쪽 표시(실행)");
  });

  await rule("4) 우리에게만 있는 카드(결과물 · 값 요약 · 서류 · 본인확인 · 다시 들어왔을 때 줄)는 틀을 바꾸지 않고(명세 10 §7) 단추만 잰 부품 — 단추 하나 = 검정 [열기] 네모(가로 꽉 42)", () => {
    const cards = code(read("app/plan/talk/TalkCards.tsx"));
    const result = part(cards, "ResultCard");
    assert.match(result, /className=\{styles\.card\} data-talk-card="result" data-row/, "결과물 카드 틀은 그대로(아이콘 · 제목 · 한 줄)");
    assert.match(result, /<TalkPill (?:\{\.\.\.\(what === "files" \? \{ href \} : \{ onClick: \(\) => onOpen\(\{ title, href \}\) \}\)\}|onClick=\{\(\) => onOpen\(\{ title, href \}\)\})>열기<\/TalkPill>/, "결과물 카드 단추 = 잰 [열기]");
    assert.match(part(cards, "ValuesCard"), /<TalkPill /, "값 요약 카드 단추 = 잰 단추");
    assert.match(code(read("components/agent-identity-card.tsx")), /<TalkPill type="submit"/, "본인확인 카드 단추 = 잰 단추");
    assert.match(code(read("app/plan/talk/Talk.tsx")), /<TalkPill onClick=\{\(\) => send\(resume\.say\)\}>/, "다시 들어왔을 때 줄 단추 = 잰 단추");
    for (const path of ["app/plan/talk/TalkCards.tsx", "components/agent-identity-card.tsx", "app/plan/talk/Talk.tsx"]) assert.ok(!/<TalkPill[^>]*(tone|size)=/.test(code(read(path)).replace(/<TalkPill tone="no" size="half"|<TalkPill size="half"/g, "")), `${path}: 단추 하나짜리는 기본(검정 · 가로 꽉)`);
  });

  await rule("5) 보기 칩 · '이어서 해 줘' 칩 = 둘러보기 칩 실측 꼴(32 · 15 · 500 · 모서리는 새 모양) + 색은 토스식 칩 표(--tl-chip-* · 말풍선과 다른 색) — 흰 테두리 · 점선 칩이 없다", () => {
    const talkCss = css("app/plan/talk/talk.module.css");
    const chip = block(talkCss, ".chip");
    has(chip, "height", /32px/, "칩 32"); has(chip, "border-radius", rx(E.chip.radius), "작은 모서리(새 모양)"); has(chip, "background", /var\(--tl-chip-bg,/, `토스식 표 --tl-chip-bg ${tl("--tl-chip-bg")}(사장님 2026-12-13 결정 — 누르는 칩은 AI 말풍선과 다른 색, 일부러 다르게: 옅은 파랑 칩 · 규칙 rule-toss-look 7)`); has(chip, "color", /var\(--tl-chip-ink,/, `칩 글 = 토스식 표 --tl-chip-ink ${tl("--tl-chip-ink")}(같은 결정)`);
    has(chip, "font-size", /\.9375rem/, "15 = .9375rem(큰 글씨 따라감)"); has(chip, "font-weight", /500/, "굵기 500"); has(chip, "border", /1px solid var\(--tl-chip-line, #000000\)/, "검정 가는 테(새 모양)");
    assert.ok(!/\.chip\[data-ghost\]/.test(talkCss), "점선 칩(모르겠어요)이 따로 없다");
    const explore = css("app/plan/explore/explore.module.css");
    const measured = block(explore, ".chip");
    for (const value of ["height: 32px", `border-radius: ${E.chip.radius}`, "font-size: 15px", "font-weight: 500"]) assert.ok(measured.includes(value), `둘러보기 칩(실측)에 ${value}`);
    assert.ok(!/data-ghost/.test(code(read("app/plan/talk/Talk.tsx"))), "Talk 가 점선 칩 표시를 붙이지 않는다");
  });

  await rule("6) 카드 단추는 부품만 — ⑰ 이 재는 장면의 카드 소스에서 단추 · 링크는 TalkPill 이나 잰 부품 class 뿐, 카드 CSS 는 단추 모양을 손으로 짓지 않는다(2026-12-13 서명 카드 손 단추 3개가 ⑰ 빨강)", () => {
    // ㉠ 장면에서 거꾸로 — /dev/talk-cards 의 [data-card-fixture] 장면이 그리는 부품은 모두 카드 소스이거나 잰 부품이다(새 카드가 이 규칙을 비켜 가지 못하게)
    const fixture = code(read("app/dev/talk-cards/TalkCardsFixture.tsx"));
    const from = new Map<string, string>();
    for (const [, names, path] of fixture.matchAll(/import \{([^}]*)\} from "([^"]+)"/g)) for (const name of names.split(",")) from.set(name.trim().replace(/^type\s+/, ""), path);
    const drawn = new Set<string>();
    for (const line of fixture.split("\n")) if (line.includes("data-card-fixture")) for (const [, name] of line.matchAll(/<([A-Z]\w+)/g)) drawn.add(name);
    assert.ok(drawn.size >= 5, `장면 부품을 찾았다(${[...drawn].join(" · ")})`);
    const known = new Set<string>([...CARD_SOURCES, ...MEASURED_PARTS]);
    for (const name of drawn) {
      const path = from.get(name);
      assert.ok(path, `장면 부품 ${name} 의 출처가 있다`);
      const file = `${posix.normalize(posix.join("app/dev/talk-cards", path))}.tsx`;
      assert.ok(known.has(file), `장면 부품 ${name}(${file}) 이 카드 소스 · 잰 부품 목록에 없다 — CARD_SOURCES 에 넣는다`);
    }
    // 연동 카드(TalkOutbound)는 링크 서명을 TalkOwnSign 에 맡긴다 — ⑰ 장면 sign-* 가 그것을 잰다
    assert.match(code(read("app/plan/talk/TalkOutbound.tsx")), /<TalkOwnSign /, "연동 카드가 서명 카드를 그린다");
    // ㉡ 단추 · 링크 하나하나 — TalkPill(부품 안의 <button>) 이 아니면 잰 부품 class 만
    for (const path of CARD_SOURCES) for (const tag of openTags(code(read(path)), ["button", "a", "Link"])) {
      const cls = /className=\{([\w.]+)\}/.exec(tag)?.[1] ?? "";
      assert.ok((MEASURED_BUTTON_CLASSES as readonly string[]).includes(cls), `${path}: 손으로 지은 단추 ${tag.replace(/\s+/g, " ").slice(0, 100)} — TalkPill 을 쓴다`);
    }
    // ㉢ 카드 CSS — 카드 소스가 가져오는 CSS 중 잰 부품 CSS(잰 단추 class 가 사는 곳)와 대화 화면 전체 CSS(talk.module.css — 입력칸 · 메뉴 단추가 함께 있고 칩은 규칙 5)를 뺀 것
    const measuredCss = new Set<string>(), cardCss = new Map<string, string>();
    for (const path of CARD_SOURCES) {
      const source = read(path);
      for (const [, id, rel] of source.matchAll(/import (\w+) from "([^"]+\.module\.css)"/g)) {
        const file = posix.normalize(posix.join(posix.dirname(path), rel));
        if (MEASURED_BUTTON_CLASSES.some((name) => name.startsWith(`${id}.`))) measuredCss.add(file); else if (!file.endsWith("app/plan/talk/talk.module.css")) cardCss.set(`${path}:${id}`, file);
      }
    }
    assert.ok(measuredCss.has("components/agent-approval-card.module.css"), "잰 부품 CSS 를 찾았다");
    const pillClasses = new Map<string, Set<string>>();
    for (const path of CARD_SOURCES) for (const tag of openTags(code(read(path)), ["TalkPill"])) {
      const hit = /className=\{(\w+)\.(\w+)\}/.exec(tag);
      if (!hit) continue;
      const file = cardCss.get(`${path}:${hit[1]}`);
      assert.ok(file, `${path}: TalkPill 자리 class ${hit[0]} 는 카드 CSS 에서`);
      pillClasses.set(file, (pillClasses.get(file) ?? new Set()).add(hit[2]));
    }
    for (const file of new Set(cardCss.values())) for (const [selector, body] of rules(css(file))) {
      assert.ok(!/(^|[\s,>+~(])button\b/.test(selector), `${file}: '${selector}' — 카드 CSS 가 단추를 꾸민다(부품 값을 덮는다)`);
      // 글을 적는 칸(input)은 단추가 아니다 — 칸 모양은 rule-editorial-look 의 '사' 가 본다
      if (/\sinput$/.test(selector)) continue;
      assert.ok(!(/border-radius:\s*((9\d|\d{3,})px|var\(--ui-r\))/.test(body) && /(^|;|\s)background(-color)?:/.test(body) && /(^|;|\s)(min-)?height:/.test(body)), `${file}: '${selector}' — 손으로 지은 단추(알약 · 새 모양 네모)`);
      for (const name of pillClasses.get(file) ?? []) if (new RegExp(`\\.${name}(?![\\w-])`).test(selector)) assert.ok(!/(^|;|\s)(background|color|height|min-height|font|font-size|font-weight|border|border-radius|padding)(-color)?:/.test(body), `${file}: TalkPill 자리 class .${name} 이 모양(${body.trim().slice(0, 60)})을 덮는다 — 자리(여백 · 정렬)만`);
    }
  });

  if (failures.length) { console.log(`\ntalk-card-parts: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-card-parts: 대화 카드 단추 실측 부품 규칙 6개 통과");
}

void main();
