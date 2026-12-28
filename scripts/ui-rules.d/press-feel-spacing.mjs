/*
 * 누르는 느낌 · 간격 · 정렬 — 진짜 대화 화면에서 잰다(가짜 AI 미리보기 · 실제 AI 0 · 휴대폰 폭). 2026-12-22 사장님 캡처 둘에서 나온 일반 규칙:
 *   ① 아이콘 + 글 띠 — 글이 두 줄 넘게 되면 모든 줄이 같은 왼쪽에서 시작하고(가운데 맞춤 아님) 아이콘은 첫 줄 높이 · 화면 밖으로 넘치지 않는다(320 · 375 · 430)
 *      띠 안 링크([동의하기])가 줄 맨 앞으로 넘어가도 같은 왼쪽 — 띠 글을 잠깐 바꿔 그 장면을 만들어 잰다(글꼴마다 줄바꿈 자리가 달라 저절로는 안 생길 수 있다). 줄 묶기는 scripts/ui-rules-lines.mjs
 *   ② 상태 줄('전송 안 됨')은 늘 제 말풍선에 더 가깝다 — 말풍선 → 상태 줄(실측 8) < 상태 줄 → 다음 말풍선(쪽 바뀜 12) · 사이에 상태 줄이 낀 말풍선은 모서리를 잇지 않는다
 *   ③ 동의 안 함으로 거절된 띠에는 [동의하기] 링크(내 설정의 AI 동의 화면) · 누르는 자리는 글보다 넓다 · 동의한 뒤 다시 열면 '동의하지 않아' 띠가 없다 ·
 *      그 링크를 진짜로 눌러 동의하러 다녀오면 입력칸에 쓰던 글이 그대로 있다(못 보낸 말은 그대로 · 저절로 보내지 않는다 · 한 번 더 열면 비어 있다 — lib/talk/draft-keep.ts)
 *   ④ 한 줄 띠는 그대로 — 높이 실측 37 · 아이콘 + 글 덩어리가 가운데(같은 띠의 글만 잠깐 짧게 바꿔 잰다 — 지금 띠 글은 휴대폰 폭에서 모두 두 줄을 넘는다)
 *      같은 규칙을 주요 화면 전체에서도 — 아이콘 옆(같은 줄)에 놓인 글이 두 줄을 넘으면 가운데 맞춤이 아니다(탭 화면들 · 카드 미리보기 · 알림 틀 · 가장 좁은 320 에서)
 *   ⑤ 누르는 것은 표의 크기로 한 번만 줄어든다 — 누르고 있는 동안 보이는 크기 = 표의 누름 값(전역 누름과 부품 누름이 겹쳐 두 번 줄지 않는다) · transition 에 scale 이 있다.
 *      대화 화면(대화 안 단추 · 입력창 단추 · 탭 줄 · 띠 링크)과 카드 미리보기(/dev/talk-cards — 알약 단추 · 비교 카드 줄 · [모두 보기] · 승인 카드 단추)에서.
 *      다른 화면도 같은 값으로 — AI 동의 단계 · 내 설정의 AI 동의 화면 · 탭 화면들 · 알림 틀에서 종류마다 하나씩 눌러 잰다(2026-12-22 다른 모델 대조: 로그인 · 동의 단계의 단추가 두 번 줄었다).
 *      움직임 줄이기에서는 눌러도 줄지 않는다(1배) — 부품이 제 변수로 줄이는 비교 카드 줄 · [모두 보기] · 잠긴 화면 단추(/dev/talk-cards?lock=1)도
 *   ⑦ 전역 누름에 걸리는 것은 뚝 줄지 않는다 — 지나가는 화면마다 전역 누름이 고르는 모든 요소의 계산된 transition 에 scale(또는 all)이 0초보다 길게 있다
 *      (부품이 제 transition 을 적으며 scale 을 빼면 전역 누름의 transition 이 통째로 덮인다 — 2026-12-22 다른 모델 대조: 공통 단추). 소스 쪽은 scripts/rule-press-feel.test.ts 11
 *   ⑧ 누르는 것 안의 누르는 것은 안쪽 것만 줄어든다 — :active 는 조상에도 걸려, 입력칸 묶음(label) 안의 단추를 누르면 묶음 · 단추가 함께 줄었다(로그인 화면 [비밀번호 보기] 0.92배).
 *      화면에 그런 묶음을 잠깐 놓고(전역 CSS 만 걸린다) 안쪽 단추를 눌러 잰다 · 묶음의 빈 곳(입력칸)을 누르면 묶음이 줄어든다(바깥 누름은 살아 있다). 소스 쪽은 같은 시험 14
 *   ⑨ 길게 눌러도 조용하다(2026-12-23 운영 iOS: 단추를 길게 누르면 글자가 선택되고 돋보기가 떴다 · 아래 탭을 길게 누르면 시스템 링크 메뉴가 떴다) — 지나가는 화면마다
 *      단추류(전역 누름이 고르는 것에서 링크만 뺀 전부)의 계산된 user-select 는 none · 글 칸은 none 이 아니다(쓰고 고를 수 있다) ·
 *      앱 안 표시를 잠깐 붙이면 앱 안 링크(같은 사이트 안으로 가는 주소: / · # · ? 로 시작)도 none · 바깥으로 나가는 링크의 값은 표시가 있든 없든 같다. 소스 쪽은 같은 시험 15.
 *      떠오르지도 않는다(끌어 옮기기): 앱 안 표시가 있으면 앱 안 링크와 그 안의 그림, 표시가 없어도 단추류 안의 그림은 -webkit-user-drag 가 none.
 *      누르는 것 안의 글 칸은 text 여야 한다(사파리는 바깥의 '선택 없음'을 물려받아 입력칸이 막힌다). 재는 대상은 CSS 의 조용한 줄에서 읽지 않는다(그 줄이 틀리면 재는 대상도 같이 틀린다).
 *      화면마다 재는 조각(단추 안 그림 · 앱 안 링크 안 그림 · 바깥 링크 안 그림 · 묶음 안 입력칸 · # · ? · // 링크)을 화면 밖에 잠깐 붙였다 떼어, 그런 것이 없는 화면에서도 잰다 —
 *      앱 안 표시가 없으면(웹) 앱 안 링크는 그대로여야 한다(웹 브라우저의 링크 메뉴) · 바깥으로 나가는 링크는 표시가 있든 없든 조용해지지 않는다 ·
 *      재지 못한 화면(재다가 오류 · 터치 화면이 아님)은 조용히 넘어가지 않고 '검사 못 함'
 *      (-webkit-touch-callout 은 이 브라우저가 계산해 주지 않는다 — 같은 줄에 함께 적혀 있는지는 시험 15 가 글자 그대로 본다)
 *   ⑥ 말풍선 위 꼬리표(찾아보기에서 고른 일 — '찾아보기 · 소호오피스 비교' · 2026-12-22 사장님 "이런것도 간격이 이게맞아..?": 두 줄이 말풍선과 따로 놀았다) —
 *      한 줄 · 꼬리표 글 끝 = 말풍선 글 끝 · 제 말풍선에 붙고 위 말과는 그 두 배 넘게(내 말 바로 뒤여도 — 꼬리표 달린 말은 새 무리) · 긴 이름은 이름만 말줄임(출처 말은 다 보이고
 *      화면 밖으로 넘치지 않는다) · 글은 '출처 말, 이름'(낭독기가 붙여 읽지 않게 — 가운뎃점은 꾸밈). 찾아보기에서 [이 일 맡기기]로 진짜 보낸 말에서 잰다(320 · 375 · 430)
 * 소스 쪽(값이 표에서 오는가 · 날 숫자 없음 · 실패 표의 링크)은 scripts/rule-press-feel.test.ts. PRESS_FEEL_SHOTS=폴더 를 주면 장면 캡처를 남긴다(보고용 — 저장소에 올리지 않는다).
 * 대화는 미리보기 운영자 계정(syn-1)에게만 열려 있어 그 계정으로. 끝나면 동의를 되돌려 놓는다.
 */
import { readFileSync } from "node:fs";
import { mv } from "../../lib/measured/index.mjs";
import { lineRows } from "../ui-rules-lines.mjs";
import { appValues } from "../ui-rules-app-value.mjs";

// 사업 전 대화를 다시 여는 주소(lib/talk/search.ts TALK_SEARCH — 화면 규칙은 .mjs 라 값만 같게 적는다. 같은지는 scripts/rule-press-feel.test.ts 8 이 본다)
const TALK_SEARCH = { threadParam: "thread", threadNew: "new" };

// 꼬리표의 출처 말(종류마다) · 이름 길이 상한 — 표(lib/talk/from.ts)에서 그대로 읽는다
const { TALK_FROM_LINE, TALK_FROM_TITLE_MAX } = await import("../../lib/talk/from.ts");

const SAYS = ["홈페이지 만들 수 있어?", "로고 만들어 줘", "명함도 만들어 줘"];
const SHORT = "보내지 못했어요.";
// 줄을 채우는 낱말 — 한 걸음(낱말 + 빈칸)이 띠 안 링크([동의하기])보다 좁아야 링크만 다음 줄로 넘어가는 낱말 수가 꼭 있다
const LINE_WORD = "가";
const BAND_WIDTHS = [320, 375, 430];
const CONSENT_SCREEN = "/plan/my/ai-consent";
// 로그인 직후의 AI 동의 단계(공통 단추가 계정 화면 틀 안에 놓인다 — 두 규칙이 겹치던 자리)
const CONSENT_STEP = "/account/ai-consent";
// 보내지 않고 입력칸에 남겨 둘 글 — 띠의 링크로 나갔다 돌아와도 그대로 있어야 한다
const DRAFT = "보내려다 만 말이에요";
// 전역 누름이 고르는 것 — app/globals.css 의 터치 화면 블록에서 그대로 읽는다(여기에 따로 적지 않는다 · 못 읽으면 ⑦ 이 '검사 못 함')
const PRESS_SELECTOR = /@media \(hover: none\) and \(pointer: coarse\) \{\s*(:where\([^{]*?\)) \{/.exec(readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))?.[1] ?? "";
// 길게 눌러도 조용해야 하는 것(⑨) — CSS 의 조용한 줄에서 읽지 않는다(그 줄이 틀리면 재는 대상도 같이 틀린다 · 줄 자체는 시험 15 가 글자 그대로 본다):
//   단추류 = 전역 누름이 고르는 것에서 링크만 뺀 전부 · 앱 안 링크 = 같은 사이트 안으로 가는 주소(/ · # · ? 로 시작. // 는 바깥) · 앱 안 표시의 이름 = 붙이는 쪽(lib/client/press-reset.ts)이 내보낸 값
//   앱이 내보낸 값 그대로(앱 코드를 글로 읽지 않는다 — scripts/ui-rules-app-value.mjs · scripts/rule-key-values.test.ts 9). 못 읽으면 "" → 아래 '검사 못 함'
const NATIVE_APP_ATTR = (() => { try { return String(appValues("lib/client/press-reset.ts", ["NATIVE_APP_ATTR"]).NATIVE_APP_ATTR); } catch { return ""; } })();
function quietTargets(pressSelector, attr) {
  const inner = pressSelector.slice(":where(".length, -1), items = [];
  let depth = 0, from = 0;
  for (let at = 0; at <= inner.length; at++) {
    const ch = inner[at];
    if (ch === "(" || ch === "[") depth++; else if (ch === ")" || ch === "]") depth--;
    if (at === inner.length || (ch === "," && depth === 0)) { items.push(inner.slice(from, at).trim()); from = at + 1; }
  }
  const controls = items.filter((item) => item && !/^a(?![a-z0-9-])/.test(item));
  return pressSelector.startsWith(":where(") && controls.length >= 2 && controls.length === items.length - 1 && /^data-[a-z][a-z-]*$/.test(attr) ? { controls: `:where(${controls.join(", ")})`, links: 'a[href^="/"]:not([href^="//"]), a[href^="#"], a[href^="?"]', attr } : null;
}
const QUIET_LINES = quietTargets(PRESS_SELECTOR, NATIVE_APP_ATTR);

export default async function pressFeelSpacing({ page, BASE, width, check, violations, sleep }) {
  if (typeof page.waitForSelector !== "function" || width >= 800) return;
  const fail = (text) => violations.push(`${width}px · 누름 · 간격 · 정렬 · ${text}`);
  const shots = process.env.PRESS_FEEL_SHOTS;
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }).catch(() => {}); };
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const say = async (text) => { const box = await until("입력칸", () => page.$("[data-talk-composer] textarea")); await box.click(); await page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.select()); await page.keyboard.press("Backspace"); await box.type(text, { delay: 1 }); await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click()); };
  const consent = (method) => page.evaluate(`${method === "DELETE" ? `fetch("/api/consent/ai", { method: "DELETE" })` : `fetch("/api/consent/ai").then(r => r.json()).then(s => fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }))`}.then(r => r.ok)`).catch(() => false);
  const path = () => { try { return new URL(page.url()).pathname; } catch { return ""; } };
  const height = 812;
  const PRESS = Number(mv("tokens/motion.press-dim.scalars.scale")), TURN = Number(mv("talk/bubble.turnGap")), SAME = Number(mv("talk/bubble.sameGap")), BELOW = Number(mv("talk/receipt.below")), OUTER = Number(mv("mv5/bubbleGroup.outer")), BAND_H = Number(mv("talk/fail.band"));

  /**
   * 누른 동안 보이는 크기를 잰다 — 고른 것마다 화면 가운데로 옮기고, 누른 채(마우스 내림) 폭을 재고, 밖으로 옮겨 뗀다(눌림 · 이동은 일어나지 않는다).
   * 보이는 크기 = 누른 동안의 폭 ÷ 누르기 전 폭 = 표의 누름 값이어야 한다(전역 누름과 부품 누름이 겹치면 더 작아진다). picks = [고르는 말, 몇 개까지][] · least = 적어도 이만큼은 재야 한다.
   * still = 움직임 줄이기 장면(눌러도 그대로 1배 · transition 은 보지 않는다). 잰 개수를 돌려준다
   */
  const pressScene = async (scene, picks, least, { still = false } = {}) => {
    const want = still ? 1 : PRESS;
    const targets = await page.evaluate((list) => {
      const usable = (el) => { const b = el.getBoundingClientRect(); return b.width > 8 && b.height > 8 && !el.disabled && getComputedStyle(el).pointerEvents !== "none" && getComputedStyle(el).visibility !== "hidden"; };
      const found = list.flatMap(([selector, max]) => [...document.querySelectorAll(selector)].filter(usable).slice(0, max));
      return [...new Set(found)].map((el, index) => { el.setAttribute("data-press-probe", String(index)); return { index, name: (el.getAttribute("aria-label") || el.innerText || el.tagName).trim().replace(/\s+/g, " ").slice(0, 16) }; });
    }, picks);
    const done = [];
    for (const target of targets) {
      // 누르기 바로 앞에 자리 · 폭을 다시 잰다(앞의 누름 · 옮김으로 화면이 움직였을 수 있다). 그 자리 맨 위에 그 요소(또는 그 안쪽)가 있을 때만 누른다
      const at = await page.evaluate((index) => {
        const el = document.querySelector(`[data-press-probe="${index}"]`);
        if (!el) return null;
        let b = el.getBoundingClientRect();
        if (b.top < 60 || b.bottom > innerHeight - 60) { el.scrollIntoView({ block: "center" }); b = el.getBoundingClientRect(); }
        const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2, hit = document.elementFromPoint(x, y);
        return { x, y, wide: b.width, onTop: Boolean(hit && (el === hit || el.contains(hit))) };
      }, target.index);
      if (!at?.onTop) continue;
      await page.mouse.move(at.x, at.y); await page.mouse.down(); await sleep(450);
      const pressed = await page.evaluate((index) => {
        const el = document.querySelector(`[data-press-probe="${index}"]`);
        return el ? { active: el.matches(":active"), wide: el.getBoundingClientRect().width, props: getComputedStyle(el).transitionProperty } : null;
      }, target.index);
      await page.mouse.move(2, 2); await page.mouse.up(); await sleep(350);
      if (!pressed || !pressed.active) { fail(`${scene}: 검사 못 함 — '${target.name}' 을 누른 상태로 만들지 못했어요`); continue; }
      const shown = pressed.wide / at.wide;
      done.push(`${target.name} ${shown.toFixed(3)}`);
      if (Math.abs(shown - want) > 0.006) fail(still ? `${scene}: '${target.name}' 을 누르면 ${shown.toFixed(3)}배가 돼요 — 움직임 줄이기에서는 줄지 않아야 해요(1배)` : `${scene}: '${target.name}' 을 누르면 ${shown.toFixed(3)}배가 돼요 — 표의 누름 값은 ${PRESS}(두 규칙이 겹쳤거나 줄어들지 않아요)`);
      if (!still && !/(?:^|,\s*)(?:scale|all)(?:,|$)/.test(pressed.props)) fail(`${scene}: '${target.name}' 의 누름이 뚝 바뀌어요 — transition 에 scale 이 없어요(${pressed.props})`);
    }
    await page.evaluate(() => document.querySelectorAll("[data-press-probe]").forEach((el) => el.removeAttribute("data-press-probe")));
    if (done.length < least) fail(`${scene}: 검사 못 함 — 눌러 잰 것이 ${done.length}개뿐이에요(찾은 것 ${targets.length}개 · 적어도 ${least}개)`);
    if (shots) console.log(`누름(${scene}) ${done.length}/${targets.length}: ${done.join(" · ")}`);
    return done.length;
  };

  /**
   * ⑦ 전역 누름에 걸리는 것은 뚝 줄지 않는다 — 지금 화면에서 전역 누름이 고르는 모든 요소(보이고 · 누를 수 있고 · 크기를 바꿀 상자가 있는 것)의
   * 계산된 transition 에 scale(또는 all)이 0초보다 길게 있어야 한다. 본 개수를 돌려준다(못 봤으면 0)
   */
  const noSnap = async (scene) => {
    if (!PRESS_SELECTOR) return 0;
    const seen = await page.evaluate((selector) => {
      if (!matchMedia("(hover: none) and (pointer: coarse)").matches) return null;
      const seconds = (value) => (value.endsWith("ms") ? Number.parseFloat(value) / 1000 : Number.parseFloat(value));
      const bad = []; let count = 0;
      for (const el of document.querySelectorAll(selector)) {
        const style = getComputedStyle(el), b = el.getBoundingClientRect();
        // 글 속 링크(display: inline)는 크기가 바뀌지 않는다(변형이 걸리지 않는 상자)
        if (b.width < 8 || b.height < 8 || el.matches(":disabled") || style.visibility === "hidden" || style.pointerEvents === "none" || style.display === "inline" || style.display === "contents") continue;
        count++;
        const props = style.transitionProperty.split(",").map((item) => item.trim()), times = style.transitionDuration.split(",").map((item) => seconds(item.trim()));
        const at = props.findLastIndex((prop) => prop === "scale" || prop === "all");
        if (at >= 0 && times[at % times.length] > 0) continue;
        bad.push(`<${el.tagName.toLowerCase()}${el.classList[0] ? ` .${el.classList[0].slice(0, 40)}` : ""}> '${(el.getAttribute("aria-label") || el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 14)}' (transition: ${style.transitionProperty} ${style.transitionDuration})`);
      }
      return { count, bad };
    }, PRESS_SELECTOR).catch(() => null);
    if (!seen) return 0;
    if (seen.bad.length) fail(`${scene}: 누르면 뚝 줄어드는 것이 ${seen.bad.length}개 있어요(transition 에 scale 이 없어요) — ${seen.bad.slice(0, 3).join(" / ")}`);
    if (shots) console.log(`뚝 줄지 않음(${scene}): ${seen.count}개 가운데 ${seen.bad.length}개 어김`);
    return seen.count;
  };

  /**
   * ⑨ 길게 눌러도 조용하다 — 지금 화면에서 단추류의 계산된 user-select 는 none, 글 칸은 none 이 아니다. 앱 안 표시를 잠깐 붙이면 앱 안 링크도 none 이고,
   * 바깥으로 나가는 링크의 값은 표시가 있든 없든 같다(표시는 재고 나서 처음대로 돌려놓는다). 본 개수(단추류 + 앱 안 링크)를 돌려준다(못 봤으면 0)
   */
  let quietFields = 0, quietLinks = 0;
  const noSelect = async (scene) => {
    if (!QUIET_LINES) return 0;
    const seen = await page.evaluate(({ controls, links, attr }) => {
      if (!matchMedia("(hover: none) and (pointer: coarse)").matches) return null;
      const root = document.documentElement;
      const shown = (el) => { const style = getComputedStyle(el), b = el.getBoundingClientRect(); return b.width >= 8 && b.height >= 8 && style.visibility !== "hidden"; };
      const value = (el) => getComputedStyle(el).userSelect, drag = (el) => getComputedStyle(el).webkitUserDrag;
      const name = (el) => `<${el.tagName.toLowerCase()}${el.classList[0] ? ` .${el.classList[0].slice(0, 40)}` : ""}> '${(el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 14)}'`;
      const bad = []; let count = 0, fields = 0, pictures = 0;
      for (const el of document.querySelectorAll(controls)) { if (!shown(el)) continue; count++; if (value(el) !== "none") bad.push(`${name(el)} 단추류인데 user-select: ${value(el)}`); }
      for (const el of document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]), textarea, [contenteditable]:not([contenteditable=false])")) {
        if (!shown(el)) continue;
        fields++;
        if (value(el) === "none") bad.push(`${name(el)} 글 칸인데 user-select: none`);
        // 누르는 것(묶음 · 단추) 안의 글 칸은 text 라고 적혀 있어야 한다 — 사파리는 바깥의 '선택 없음'을 물려받아 입력칸이 막힌다
        else if (el.parentElement?.closest(controls) && value(el) !== "text") bad.push(`${name(el)} 누르는 것 안의 글 칸인데 user-select: ${value(el)}(text 여야 해요)`);
      }
      const inApp = [...document.querySelectorAll(links)].filter(shown), outside = [...document.querySelectorAll("a[href]")].filter((el) => shown(el) && !inApp.includes(el));
      const had = root.hasAttribute(attr), kept = root.getAttribute(attr);
      root.removeAttribute(attr);
      const web = outside.map((el) => `${value(el)} · ${drag(el)}`);
      // 단추류 안의 그림은 어디서나(표시가 없어도) 떠오르지 않는다
      for (const el of document.querySelectorAll(`${controls} img`)) { if (!shown(el)) continue; pictures++; if (drag(el) !== "none") bad.push(`${name(el)} 단추류 안의 그림인데 -webkit-user-drag: ${drag(el)}`); }
      // 재는 조각 — 화면 밖에 잠깐 붙였다 뗀다(주소로 가지 않는다 · 그림은 주소가 없다)
      const probe = document.createElement("div");
      probe.setAttribute("aria-hidden", "true"); probe.style.cssText = "position:fixed;left:-9999px;top:0";
      probe.innerHTML = '<button type="button"><img alt=""></button><a href="/probe"><img alt=""></a><a href="https://example.com/"><img alt=""></a><label><input type="text"></label><a href="#probe">가</a><a href="?probe=1">나</a><a href="//example.com/">다</a>';
      document.body.append(probe);
      const [inButton, inLink, inOutside] = probe.querySelectorAll("img"), [probeLink, probeOutside, probeHash, probeQuery, probeOther] = probe.querySelectorAll("a");
      const same = [probeHash, probeQuery], sameNow = () => same.map((el) => `${value(el)} · ${drag(el)}`).join(" / "), otherNow = () => `${value(probeOther)} · ${drag(probeOther)}`, otherWeb = otherNow();
      if (same.some((el) => value(el) === "none" || drag(el) === "none")) bad.push(`재는 조각: 앱 안 표시가 없는데(웹) # · ? 링크가 조용해졌어요(${sameNow()})`);
      const outsideNow = () => `${value(probeOutside)} · ${drag(probeOutside)} · ${drag(inOutside)}`, outsideWeb = outsideNow();
      // 바깥으로 나가는 링크는 조용해지지 않는다 — 표시가 있든 없든 값이 같은지만 보면, 늘 꺼져 있는 것(a[href^="http"] { user-select: none })을 놓친다
      if (value(probeOutside) === "none" || drag(probeOutside) === "none" || value(probeOther) === "none" || drag(probeOther) === "none") bad.push(`재는 조각: 바깥으로 나가는 링크인데 조용해졌어요(${outsideWeb} / ${otherWeb}) — 링크 복사 · 공유가 죽어요`);
      if (drag(inButton) !== "none") bad.push(`재는 조각: 단추 안의 그림인데 -webkit-user-drag: ${drag(inButton)} — 길게 누르면 떠올라요`);
      if (value(probe.querySelector("button")) !== "none" || value(probe.querySelector("label")) !== "none") bad.push(`재는 조각: 단추 · 입력칸 묶음인데 user-select: ${value(probe.querySelector("button"))} · ${value(probe.querySelector("label"))}`);
      if (value(probe.querySelector("input")) !== "text") bad.push(`재는 조각: 묶음 안의 입력칸인데 user-select: ${value(probe.querySelector("input"))}(text 여야 해요 — 사파리는 묶음의 '선택 없음'을 물려받아요)`);
      if (value(probeLink) === "none" || drag(probeLink) === "none" || drag(inLink) === "none") bad.push(`재는 조각: 앱 안 표시가 없는데(웹) 앱 안 링크가 조용해졌어요(user-select ${value(probeLink)} · 끌기 ${drag(probeLink)} · 그림 끌기 ${drag(inLink)}) — 웹 브라우저의 링크 메뉴가 죽어요`);
      root.setAttribute(attr, "");
      for (const el of inApp) {
        count++;
        if (value(el) !== "none") bad.push(`${name(el)} 앱 안 링크인데(앱 안 표시 있음) user-select: ${value(el)}`);
        if (drag(el) !== "none") bad.push(`${name(el)} 앱 안 링크인데(앱 안 표시 있음) -webkit-user-drag: ${drag(el)} — 길게 누르면 떠올라요`);
        for (const img of el.querySelectorAll("img")) { if (!shown(img)) continue; pictures++; if (drag(img) !== "none") bad.push(`${name(img)} 앱 안 링크 안의 그림인데(앱 안 표시 있음) -webkit-user-drag: ${drag(img)}`); }
      }
      outside.forEach((el, at) => { const now = `${value(el)} · ${drag(el)}`; if (now !== web[at]) bad.push(`${name(el)} 바깥으로 나가는 링크인데 앱 안 표시에 값이 바뀌어요(${web[at]} → ${now})`); });
      if (value(probeLink) !== "none" || drag(probeLink) !== "none" || drag(inLink) !== "none") bad.push(`재는 조각: 앱 안 표시가 있는데 앱 안 링크 · 그 안의 그림이 조용하지 않아요(user-select ${value(probeLink)} · 끌기 ${drag(probeLink)} · 그림 끌기 ${drag(inLink)})`);
      if (outsideNow() !== outsideWeb) bad.push(`재는 조각: 바깥으로 나가는 링크인데 앱 안 표시에 값이 바뀌어요(${outsideWeb} → ${outsideNow()})`);
      if (same.some((el) => value(el) !== "none" || drag(el) !== "none")) bad.push(`재는 조각: 앱 안 표시가 있는데 # · ? 링크(같은 사이트 안)가 조용하지 않아요(${sameNow()})`);
      if (otherNow() !== otherWeb) bad.push(`재는 조각: // 로 시작하는 링크(바깥)인데 앱 안 표시에 값이 바뀌어요(${otherWeb} → ${otherNow()})`);
      probe.remove();
      if (had) root.setAttribute(attr, kept ?? ""); else root.removeAttribute(attr);
      return { count, fields, pictures, links: inApp.length, outside: outside.length, bad };
    }, QUIET_LINES).catch((error) => ({ failed: String(error?.message ?? error).slice(0, 80) }));
    // 재지 못한 화면은 조용히 넘어가지 않는다(터치 화면이 아님 · 재다가 오류) — 그 화면만 빠진 채 초록이 되는 길을 막는다
    if (!seen) { fail(`${scene}: 검사 못 함: 터치 화면으로 열리지 않아 길게 눌러도 조용한지 재지 못했어요`); return 0; }
    if (seen.failed) { fail(`${scene}: 검사 못 함: 길게 눌러도 조용한지 재지 못했어요(${seen.failed})`); return 0; }
    if (seen.bad.length) fail(`${scene}: 길게 누르면 글자가 선택되거나 떠오르거나 글 칸이 막혀요 — ${seen.bad.slice(0, 3).join(" / ")}${seen.bad.length > 3 ? ` … 외 ${seen.bad.length - 3}개` : ""}`);
    if (shots) console.log(`길게 눌러도 조용함(${scene}): 단추류 · 앱 안 링크 ${seen.count}개(링크 ${seen.links}) · 글 칸 ${seen.fields}개 · 누르는 것 안 그림 ${seen.pictures}개(재는 조각의 그림은 따로 본다) · 바깥 링크 ${seen.outside}개 가운데 ${seen.bad.length}개 어김`);
    quietFields += seen.fields; quietLinks += seen.links;
    return seen.count;
  };

  /**
   * ⑤ 다른 화면 — 지금 화면에서 전역 누름이 고르는 것 가운데 종류(태그 + 첫 클래스)마다 하나씩, 많아야 max 개를 눌러 잰다(아래 탭 줄은 대화 화면에서 잰다). 잰 개수를 돌려준다
   */
  const pressKinds = async (scene, max, least = 0, opts = {}) => {
    if (!PRESS_SELECTOR) return 0;
    await page.evaluate((selector, limit) => {
      const kinds = new Set();
      for (const el of document.querySelectorAll(selector)) {
        if (kinds.size >= limit) break;
        const style = getComputedStyle(el), b = el.getBoundingClientRect();
        if (b.width < 8 || b.height < 8 || el.matches(":disabled") || style.visibility === "hidden" || style.pointerEvents === "none" || style.display === "inline" || style.display === "contents" || el.closest("[data-talk-tabs]")) continue;
        const kind = `${el.tagName} ${el.classList[0] ?? ""}`;
        if (kinds.has(kind)) continue;
        kinds.add(kind); el.setAttribute("data-press-kind", "");
      }
    }, PRESS_SELECTOR, max).catch(() => {});
    const count = await pressScene(scene, [["[data-press-kind]", max]], least, opts);
    await page.evaluate(() => document.querySelectorAll("[data-press-kind]").forEach((el) => el.removeAttribute("data-press-kind"))).catch(() => {});
    return count;
  };

  /** 아이콘 옆(가로로 나란한 flex · grid 줄)에 놓인 글 가운데 두 줄을 넘는데 가운데 맞춤인 것 — 줄마다 따로 가운데로 가 아이콘과 어긋난다 */
  const centeredIconRows = () => page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const kids = [...el.children];
      if (kids.length < 2 || kids.length > 3) continue;
      const style = getComputedStyle(el);
      if (!/flex|grid/.test(style.display) || (style.display.includes("flex") && style.flexDirection.startsWith("column"))) continue;
      const icon = kids.find((kid) => kid.tagName.toLowerCase() === "svg");
      const text = kids.find((kid) => kid !== icon && kid.tagName.toLowerCase() !== "svg" && kid.innerText?.trim());
      if (!icon || !text) continue;
      const i = icon.getBoundingClientRect(), t = text.getBoundingClientRect();
      if (i.width < 8 || t.width < 8 || i.right > t.left + 1) continue;
      const line = Number.parseFloat(getComputedStyle(text).lineHeight) || 0;
      if (!line || t.height < line * 1.8) continue;
      if (getComputedStyle(text).textAlign === "center") out.push(`${String(el.className?.baseVal ?? el.className).split(/\s+/)[0] || el.tagName} '${text.innerText.trim().slice(0, 18)}…'`);
    }
    return out;
  });

  /** 띠 · 말풍선 간격을 화면에서 잰다 */
  const measure = async () => {
    const seen = await measureRaw();
    if (seen.band) { const lines = lineRows(seen.band.rects), first = lines[0]; seen.band.lines = lines.map((row) => ({ left: row.left, right: row.right })); seen.band.firstMid = first ? (first.top + first.bottom) / 2 : null; }
    return seen;
  };
  const measureRaw = () => page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const band = document.querySelector("[data-talk-band]"), span = band?.querySelector("span"), icon = band?.querySelector("svg"), link = band?.querySelector("[data-talk-band-link]");
    let bandOut = null;
    if (band && span && icon) {
      // 줄마다 왼쪽 시작점 — 글 · 링크의 줄 상자를 그대로 읽어 온다(줄로 묶는 일은 scripts/ui-rules-lines.mjs lineRows — 링크는 글 끝에 이어진다)
      const range = document.createRange(); range.selectNodeContents(span);
      const rects = [...range.getClientRects()].map((rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }));
      // 글(첫 글 노드)의 마지막 상자 — 링크가 글에 붙었는지 볼 때
      const words = document.createRange(); if (span.firstChild) words.selectNodeContents(span.firstChild);
      const tail = [...words.getClientRects()].filter((rect) => rect.width >= 1).pop();
      const b = box(band), i = box(icon);
      const above = link ? document.elementFromPoint((box(link).left + box(link).right) / 2, box(link).top - 9) : null;
      bandOut = {
        text: span.innerText.trim(), height: b.height, left: b.left, right: b.right, view: document.documentElement.clientWidth,
        rects, align: getComputedStyle(span).textAlign,
        iconMid: (i.top + i.bottom) / 2, iconLeft: i.left, iconRight: i.right,
        link: link ? { href: link.getAttribute("href"), text: link.innerText.trim(), inside: band.contains(link), wideHit: above === link, left: box(link).left, gap: tail ? box(link).left - tail.right : null } : null,
      };
    }
    const mine = [...document.querySelectorAll("[data-talk-thread] [data-side=me]")];
    const gaps = mine.map((row, index) => {
      const bubble = row.querySelector("[data-talk-bubble]"), receipt = row.querySelector("[data-talk-receipt]"), next = mine[index + 1]?.querySelector("[data-talk-bubble]");
      if (!bubble) return null;
      const style = getComputedStyle(bubble);
      return { receipt: receipt?.innerText.trim() ?? null, toReceipt: receipt ? box(receipt).top - box(bubble).bottom : null, toNext: receipt && next ? box(next).top - box(receipt).bottom : null, corners: [style.borderTopRightRadius, style.borderBottomRightRadius].map((value) => Number.parseFloat(value)) };
    }).filter(Boolean);
    return { band: bandOut, gaps };
  });

  /** 띠 글(첫 글 노드)을 잠깐 바꾼다 — 바꾸기 전 글을 돌려준다(되돌릴 때 쓴다 · 글 노드가 없으면 null) */
  const setBandText = (text) => page.evaluate((next) => { const node = document.querySelector("[data-talk-band] span")?.firstChild; if (!node || node.nodeType !== Node.TEXT_NODE) return null; const kept = node.textContent; node.textContent = next; return kept; }, text);
  /**
   * 띠 안 링크가 다음 줄 맨 앞으로 넘어가는 글 — 낱말(LINE_WORD)을 하나씩 늘려 링크가 처음 줄을 넘기는 낱말 수를 찾는다(한 번의 계산 안에서 · 글은 되돌린다 · 못 찾으면 0).
   * 글꼴마다 줄바꿈 자리가 달라 '링크가 줄 맨 앞' 장면은 저절로는 안 생길 수 있다(2026-12-22 PR 검사: 검사 기계 글꼴 · 320 에서만 [동의하기]가 셋째 줄 첫머리로 넘어갔다)
   */
  const wordsToWrapLink = () => page.evaluate((word) => {
    const span = document.querySelector("[data-talk-band] span"), node = span?.firstChild, link = span?.querySelector("[data-talk-band-link]");
    if (!node || node.nodeType !== Node.TEXT_NODE || !link) return 0;
    // 끝줄에 한 낱말만 남기지 않는 줄바꿈(globals.css text-wrap-style)이 켜져 있으면 링크만 넘어가는 장면이 안 생긴다 — 이 장면을 만들 때만 끈다(아래에서 되돌린다). 그 줄바꿈을 모르는 옛 브라우저에서는 이 장면이 실제로 나온다
    span.style.setProperty("text-wrap-style", "auto");
    const kept = node.textContent;
    try {
      for (let count = 2; count <= 120; count++) {
        node.textContent = Array.from({ length: count }, () => word).join(" ");
        const range = document.createRange(); range.selectNodeContents(node);
        const last = [...range.getClientRects()].filter((rect) => rect.width >= 1).pop();
        // 링크 위끝이 글 마지막 줄의 가운데보다 아래 = 링크가 다음 줄로 넘어갔다
        if (last && link.getBoundingClientRect().top >= (last.top + last.bottom) / 2) return count;
      }
      return 0;
    } finally { node.textContent = kept; }
  }, LINE_WORD);

  /**
   * 꼬리표(말풍선 위 한 줄)를 화면에서 잰다 — 대화의 마지막 꼬리표 · 제 말풍선 · 바로 위 이웃.
   * twin: 꼬리표 없는 내 말(그 말의 복제본)을 바로 앞에 잠깐 끼워 '내 말 바로 뒤' 장면을 만들고, 재고 나서 뺀다(한 번의 계산 안에서 — 화면은 그리지 않는다)
   */
  const measureTag = (twin = false) => page.evaluate((withTwin) => {
    const box = (el) => el.getBoundingClientRect(), style = (el) => getComputedStyle(el);
    const label = [...document.querySelectorAll("[data-talk-thread] [data-side=me] > [data-talk-from]")].at(-1), row = label?.parentElement, bubble = row?.querySelector("[data-talk-bubble]");
    if (!label || !row || !bubble) return null;
    const source = label.querySelector("span"), name = label.querySelector("b");
    if (!source?.firstChild || !name?.firstChild) return { parts: false };
    // 글자가 실제로 놓인 자리(상자가 아니라 글) — 글 노드의 범위 상자
    const ink = (el) => { const range = document.createRange(); range.selectNodeContents(el.firstChild); return range.getBoundingClientRect(); };
    let added = null;
    if (withTwin) { added = row.cloneNode(true); added.querySelector("[data-talk-from]")?.remove(); added.querySelector("[data-talk-receipt]")?.remove(); row.before(added); }
    try {
      let above = row.previousElementSibling;
      while (above && box(above).height < 1) above = above.previousElementSibling;
      const l = box(label), b = box(bubble), n = box(name), s = box(source), r = box(row), next = label.nextElementSibling, sameSide = Boolean(above?.matches("[data-side=me]")), aboveBubble = sameSide ? above.querySelector("[data-talk-bubble]") : null;
      const view = document.documentElement.clientWidth, sourceInk = ink(source), nameInk = ink(name);
      // 꼬리표의 글 자리(상자에서 옆 안쪽 여백을 뺀 곳) — 글은 여기서 잘린다
      const inLeft = l.left + Number.parseFloat(style(label).paddingLeft), inRight = l.right - Number.parseFloat(style(label).paddingRight);
      return {
        parts: true, text: label.textContent, sourceText: source.firstChild.textContent, nameText: name.firstChild.textContent,
        height: l.height, line: Number.parseFloat(style(label).lineHeight), tops: [sourceInk.top, nameInk.top],
        // 꼬리표 글의 오른쪽 끝 — 이름 글의 끝. 넘치면 글이 잘리는 자리(글 자리 · 이름 칸의 끝 — 말줄임표는 그 안쪽, 마지막으로 들어간 글자 바로 뒤에 놓인다)
        inkRight: Math.min(nameInk.right, n.right, inRight), textRight: b.right - Number.parseFloat(style(bubble).paddingRight), bubbleRight: b.right,
        own: next ? box(next).top - l.bottom : null, above: above ? l.top - box(above).bottom : null, sameSide,
        corners: aboveBubble ? [Number.parseFloat(style(aboveBubble).borderBottomRightRadius), Number.parseFloat(style(bubble).borderTopRightRadius)] : null,
        // 화면 밖 — 꼬리표가 제 줄(대화 폭) 안에 있고, 그 줄이 화면 안에 있고, 문서가 옆으로 밀리지 않는다
        outside: l.left < r.left - 0.5 || l.right > r.right + 0.5 || r.left < -0.5 || r.right > view + 0.5 || document.scrollingElement.scrollWidth > view + 1,
        // 출처 말이 다 보인다 — 글이 꼬리표의 글 자리 · 제 칸 안에 있다
        sourceShown: sourceInk.left >= inLeft - 0.5 && sourceInk.right <= Math.min(inRight, s.right) + 0.5,
        between: n.left - sourceInk.right,
        // 이름이 넘쳐 잘렸는가 · 잘린 자리에 말줄임(…)을 거는 것(꼬리표 자신이나 이름 칸)이 있는가 · 이름이 보이는 폭
        nameCut: nameInk.right > Math.min(inRight, n.right) + 0.5, cuts: [name, label].some((el) => style(el).textOverflow === "ellipsis" && style(el).overflowX !== "visible"),
        nameWide: Math.min(n.right, inRight) - Math.max(n.left, inLeft),
      };
    } finally { added?.remove(); }
  }, twin);
  /** 꼬리표의 글(출처 말 · 이름)만 잠깐 바꾼다 — 앞의 글을 돌려준다(되돌릴 때 쓴다) */
  const swapTag = (sourceText, nameText) => page.evaluate((to) => {
    const label = [...document.querySelectorAll("[data-talk-thread] [data-side=me] > [data-talk-from]")].at(-1), source = label?.querySelector("span")?.firstChild, name = label?.querySelector("b")?.firstChild;
    if (!source || !name) return null;
    const kept = { sourceText: source.textContent, nameText: name.textContent };
    source.textContent = to.sourceText; name.textContent = to.nameText;
    return kept;
  }, { sourceText, nameText });

  /** ⑥ 말풍선 위 꼬리표 — 찾아보기에서 지금 되는 일을 골라 [이 일 맡기기]로 진짜 보낸 말에서 잰다(동의한 상태 · 가짜 AI 한 차례) */
  const tagScene = async () => {
    await page.goto(`${BASE}/plan/explore`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await until("지금 되는 일감 줄", () => page.$("[data-explore-task][data-state=ready]"), 60000);
    await sleep(800);
    // 일 번호를 적지 않고 화면에서 고른다 — 지금 되는 첫 일의 줄을 눌러 시트의 [이 일 맡기기](시트 없이 줄에 [시작]이 있는 판이면 그 단추)
    await page.evaluate(() => document.querySelector("[data-explore-task][data-state=ready] [data-explore-open]")?.click());
    await until("시작 단추", () => page.$("dialog[data-explore-sheet][open] a[data-explore-sheet-start], [data-explore-task][data-state=ready] a[data-explore-start]"), 15000);
    const title = await page.evaluate(() => {
      const sheet = document.querySelector("dialog[data-explore-sheet][open]"), link = sheet?.querySelector("a[data-explore-sheet-start]") ?? document.querySelector("[data-explore-task][data-state=ready] a[data-explore-start]");
      link?.setAttribute("data-tag-start", "");
      return ((sheet ? sheet.querySelector("h2") : link?.closest("[data-explore-task]")?.querySelector("[data-explore-title]"))?.textContent ?? "").trim();
    });
    if (!title) { fail("꼬리표: 검사 못 함 — 찾아보기에서 고른 일의 이름을 읽지 못했어요"); return; }
    await page.evaluate(() => document.querySelector("[data-tag-start]")?.click());
    await until("대화 화면", async () => path() === "/plan/talk" && (await page.$("[data-talk-composer] textarea")), 60000);
    const made = await until("꼬리표 달린 말", () => page.evaluate((name) => [...document.querySelectorAll("[data-talk-thread] [data-side=me] > [data-talk-from]")].at(-1)?.querySelector("b")?.textContent === name, title), 60000).catch(() => null);
    if (!made) { fail(`꼬리표: 검사 못 함 — [이 일 맡기기]로 시작해도 '${title}' 꼬리표가 달린 말이 생기지 않았어요`); return; }
    // 그 말의 답이 끝날 때까지 — 다음 장면 · 다음 규칙이 도는 중인 차례를 물려받지 않게(답이 없어도 꼬리표는 잰다)
    await until("답이 끝난다", () => page.evaluate(() => {
      const row = [...document.querySelectorAll("[data-talk-thread] [data-side=me] > [data-talk-from]")].at(-1)?.parentElement;
      let answered = false;
      for (let after = row?.nextElementSibling; after; after = after.nextElementSibling) if (after.querySelector("[data-talk-message=assistant]")?.innerText.trim()) answered = true;
      return answered && !document.querySelector("[data-talk-thinking][data-state=live]");
    }), 45000).catch(() => null);
    await sleep(600);
    // 긴 이름 — 상한 길이를 꽉 채운다(띄어쓰기가 있어도 줄이 바뀌지 않아야 한다)
    const LONG = `${`${title} `.repeat(TALK_FROM_TITLE_MAX).slice(0, TALK_FROM_TITLE_MAX - 1)}끝`;
    const SOURCES = Object.values(TALK_FROM_LINE);
    const oneLine = (tag) => Math.abs(tag.height - tag.line) <= 0.6 && Math.abs(tag.tops[0] - tag.tops[1]) <= 1;
    for (const at of BAND_WIDTHS) {
      await page.setViewport({ width: at, height, isMobile: true, hasTouch: true });
      await sleep(500);
      const where = `${at}px 꼬리표`;
      const tag = await measureTag();
      if (!tag?.parts) { fail(`${where}: 검사 못 함 — 꼬리표의 출처 말 · 이름을 찾지 못했어요`); continue; }
      await shot(`from-${at}`);
      if (shots) console.log(`꼬리표 ${at}: 글 '${tag.text}' · 높이 ${tag.height} / 한 줄 ${tag.line} · 꼬리표 글 끝 ${tag.inkRight.toFixed(2)} · 말풍선 글 끝 ${tag.textRight.toFixed(2)} · 말풍선 끝 ${tag.bubbleRight.toFixed(2)} · 제 말풍선과 ${tag.own?.toFixed(2)} · 위 말과 ${tag.above?.toFixed(2)}`);
      // 낭독 — 글은 '출처 말, 이름'(가운뎃점은 꾸밈이라 글에 없다)
      if (tag.text !== `${TALK_FROM_LINE.suggestion}, ${title}`) fail(`${where}: 꼬리표 글이 '출처 말, 이름'이 아니에요('${tag.text}') — 낭독기가 붙여 읽거나 다르게 읽어요`);
      // ① 한 줄
      if (!oneLine(tag)) fail(`${where}: 한 줄이 아니에요(높이 ${tag.height.toFixed(1)} · 한 줄 높이 ${tag.line} · 출처 말 위 ${tag.tops[0].toFixed(1)} · 이름 위 ${tag.tops[1].toFixed(1)})`);
      else if (!(tag.between > 1)) fail(`${where}: 출처 말과 이름이 붙어 있어요(사이 ${tag.between.toFixed(1)} — 가운뎃점 자리가 없어요)`);
      // ② 꼬리표 글 끝 = 말풍선 글 끝(말풍선 오른쪽 끝 − 안쪽 여백)
      if (Math.abs(tag.inkRight - tag.textRight) > 1) fail(`${where}: 꼬리표 오른쪽 끝(${tag.inkRight.toFixed(1)})이 말풍선 글 오른쪽 끝(${tag.textRight.toFixed(1)} — 말풍선 끝 ${tag.bubbleRight.toFixed(1)})과 달라요`);
      // ③ 가까움 — 제 말풍선에 붙고(같은 쪽 이어짐 간격 ~ 쪽 바뀜 간격의 절반), 위 말과는 그 두 배 넘게
      if (tag.own === null || tag.own < SAME - 0.6 || tag.own > TURN / 2 + 0.6) fail(`${where}: 꼬리표 ↔ 제 말풍선 간격이 ${SAME}~${TURN / 2} 이 아니에요(${tag.own?.toFixed(1)})`);
      else {
        if (tag.above !== null && tag.above < tag.own * 2 - 0.6) fail(`${where}: 꼬리표가 제 말풍선(${tag.own.toFixed(1)})에 견줘 위 말(${tag.above.toFixed(1)})에 너무 붙어 있어요 — 위와는 두 배 넘게 떨어져야 해요`);
        // 내 말 바로 뒤에 와도(같은 쪽 이어짐 간격으로 붙지 않는다 — 꼬리표 달린 말은 새 무리 · 모서리도 잇지 않는다)
        const twin = await measureTag(true);
        if (!twin?.parts || !twin.sameSide || twin.above === null || twin.own === null) fail(`${where}: 검사 못 함 — '내 말 바로 뒤' 장면을 만들지 못했어요`);
        else {
          if (twin.above < twin.own * 2 - 0.6) fail(`${where}: 내 말 바로 뒤에 오면 꼬리표가 제 말풍선(${twin.own.toFixed(1)})보다 위 말풍선(${twin.above.toFixed(1)})에 더 붙어요 — 꼬리표 달린 말은 새 무리로 띄워야 해요`);
          if (!twin.corners || twin.corners.some((value) => Math.abs(value - OUTER) > 0.5)) fail(`${where}: 꼬리표를 사이에 둔 두 말풍선의 모서리를 이었어요(${twin.corners?.join(" · ")})`);
          if (shots) console.log(`꼬리표 ${at}(내 말 바로 뒤): 제 말풍선과 ${twin.own.toFixed(2)} · 위 말풍선과 ${twin.above.toFixed(2)} · 모서리 ${twin.corners?.join(" / ")}`);
        }
      }
      if (tag.outside) fail(`${where}: 꼬리표가 화면 밖으로 넘쳐요`);
      // ④ 긴 이름(상한 길이) — 출처 말 종류마다: 한 줄 그대로 · 이름에서 말줄임 · 출처 말은 다 보임 · 화면 밖으로 넘치지 않음 · 글이 잘리는 자리는 그대로 말풍선 글 끝(그 너머로 글이 나가지 않는다)
      for (const [index, source] of SOURCES.entries()) {
        const kept = await swapTag(source, LONG);
        if (!kept) { fail(`${where}: 검사 못 함 — 꼬리표 글을 긴 이름으로 바꾸지 못했어요`); break; }
        await sleep(150);
        const long = await measureTag();
        if (!index) { await shot(`from-long-${at}`); if (at === width) await check(page, "자율 채팅(말풍선 위 꼬리표 · 긴 이름)", width); }
        await swapTag(kept.sourceText, kept.nameText);
        const what = `${where}(긴 이름 · '${source}')`;
        if (!long?.parts) { fail(`${what}: 검사 못 함 — 꼬리표를 찾지 못했어요`); continue; }
        if (shots) console.log(`꼬리표 ${at} 긴 이름('${source}'): 높이 ${long.height} · 글이 잘리는 자리 ${long.inkRight.toFixed(2)} / 말풍선 글 끝 ${long.textRight.toFixed(2)} · 이름이 보이는 폭 ${long.nameWide.toFixed(1)} · 줄임 ${long.nameCut}(말줄임 ${long.cuts}) · 출처 말 보임 ${long.sourceShown} · 넘침 ${long.outside}`);
        if (!oneLine(long)) fail(`${what}: 한 줄이 아니에요(높이 ${long.height.toFixed(1)} · 한 줄 높이 ${long.line})`);
        if (long.outside) fail(`${what}: 꼬리표가 화면 밖으로 넘쳐요`);
        if (!long.sourceShown) fail(`${what}: 출처 말이 잘려요 — 줄어드는 것은 이름뿐이어야 해요`);
        if (!long.nameCut || !long.cuts || long.nameWide < long.line) fail(`${what}: 긴 이름이 말줄임(…)으로 줄지 않거나 이름 자리가 없어요(이름이 보이는 폭 ${long.nameWide.toFixed(1)})`);
        if (Math.abs(long.inkRight - long.textRight) > 1) fail(`${what}: 꼬리표 글이 잘리는 자리(${long.inkRight.toFixed(1)})가 말풍선 글 오른쪽 끝(${long.textRight.toFixed(1)})과 달라요`);
      }
    }
  };

  // 동의하지 않은 손님으로 — 철회하고 대화 화면에 들어간다(동의 단계가 뜨면 [동의하지 않고 계속])
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/talk?new=1")}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("대화 화면이나 동의 단계", async () => path() === "/plan/talk" || path() === "/account/ai-consent", 60000).catch(() => null);
  await sleep(500);
  if (!(await consent("DELETE"))) { fail("검사 못 함: 동의 철회가 되지 않았어요"); return; }
  if (!PRESS_SELECTOR) fail("검사 못 함: app/globals.css 에서 전역 누름이 고르는 것을 읽지 못했어요");
  if (!QUIET_LINES) fail("검사 못 함: 길게 눌러도 조용해야 하는 것(단추류 · 앱 안 표시의 이름)을 읽지 못했어요");
  // ⑦ 이 본 요소 수 · ⑤ 가 대화 화면 · 카드 미리보기 밖에서 눌러 잰 수 — 끝에서 '정말 쟀는가'를 본다
  let snapSeen = 0, pressedElsewhere = 0, quietSeen = 0;
  try {
    // ⑤ ⑦ AI 동의 단계(로그인 직후 한 화면 — 공통 단추가 계정 화면 틀 안에 놓인다). 동의하지 않은 지금만 열린다. 누르기만 하고 떼는 곳은 밖이라 동의 · 거절은 일어나지 않는다
    await page.setViewport({ width, height, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}${CONSENT_STEP}`, { waitUntil: "domcontentloaded", timeout: 120000 });
    if (await until("AI 동의 단계", () => page.$("[data-ai-consent-step=ask] [data-ai-consent-step-agree]"), 30000).catch(() => null)) {
      await sleep(600);
      snapSeen += await noSnap("AI 동의 단계");
      quietSeen += await noSelect("AI 동의 단계");
      pressedElsewhere += await pressScene("AI 동의 단계", [["[data-ai-consent-step] button", 2]], 2);
      await shot("consent-step");
    } else fail("AI 동의 단계: 검사 못 함 — 동의하지 않은 계정인데 단계 화면이 열리지 않았어요");
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    await until("대화 화면이나 동의 단계", async () => (await page.$("[data-talk-composer] textarea")) || (await page.$("[data-ai-consent-step=ask]")), 60000);
    if (await page.$("[data-ai-consent-step=ask]")) {
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-decline]")?.click());
      await until("'AI 없이' 안내", () => page.$("[data-ai-consent-step=declined]"), 15000);
      await page.evaluate(() => document.querySelector("[data-ai-consent-step-continue]")?.click());
    }
    await until("입력칸", () => page.$("[data-talk-composer] textarea"), 60000);
    await sleep(1200);
    for (const [index, text] of SAYS.entries()) { await say(text); await until(`'${text}' 가 거절된다`, async () => (await page.$$("[data-talk-receipt]")).length > index && (await page.$("[data-talk-band]")), 20000); await sleep(300); }

    // ① ② ③ — 폭 셋에서
    for (const at of BAND_WIDTHS) {
      await page.setViewport({ width: at, height, isMobile: true, hasTouch: true });
      await sleep(500);
      const seen = await measure();
      const where = `${at}px 띠`;
      if (!seen.band) { fail(`${where}: 검사 못 함 — 거절 띠가 없어요`); continue; }
      const { band } = seen;
      if (band.lines.length < 2) fail(`${where}: 검사 못 함 — 동의 안내가 한 줄이에요(줄바꿈 장면이 아니에요)`);
      const lefts = band.lines.map((row) => row.left);
      if (Math.max(...lefts) - Math.min(...lefts) > 1) fail(`${where}: 줄마다 시작점이 달라요(${lefts.map(Math.round).join(" · ")}) — 넘친 글은 같은 왼쪽에서 시작해야 해요`);
      if (!["start", "left"].includes(band.align)) fail(`${where}: 글이 ${band.align} 맞춤이에요`);
      if (band.firstMid === null || Math.abs(band.iconMid - band.firstMid) > 1.5) fail(`${where}: 아이콘이 첫 줄 높이가 아니에요(아이콘 가운데 ${Math.round(band.iconMid)} · 첫 줄 가운데 ${Math.round(band.firstMid ?? -1)})`);
      if (band.iconRight > lefts[0] + 0.5) fail(`${where}: 아이콘이 글과 겹쳐요`);
      if (band.left < -0.5 || band.right > band.view + 0.5 || Math.max(...band.lines.map((row) => row.right)) > band.right + 0.5) fail(`${where}: 띠나 글이 화면 밖으로 넘쳐요`);
      if (!band.link) fail(`${where}: 동의 안 함 띠에 [동의하기] 링크가 없어요`);
      else {
        if (band.link.href !== CONSENT_SCREEN || band.link.text !== "동의하기" || !band.link.inside) fail(`${where}: 링크가 내 설정의 AI 동의 화면이 아니에요(${band.link.text} → ${band.link.href})`);
        if (!band.link.wideHit) fail(`${where}: 링크 누르는 자리가 글 높이뿐이에요(위아래로 넓혀야 해요)`);
      }
      const stacked = seen.gaps.filter((row) => row.receipt === "전송 안 됨");
      if (stacked.length < SAYS.length) fail(`${where}: 검사 못 함 — '전송 안 됨' 말풍선이 ${stacked.length}개뿐이에요`);
      for (const [index, row] of stacked.entries()) {
        if (row.toReceipt === null || Math.abs(row.toReceipt - BELOW) > 0.6) fail(`${at}px 상태 줄 ${index + 1}: 제 말풍선과의 사이가 실측(${BELOW})과 달라요(${row.toReceipt?.toFixed(1)})`);
        if (row.toNext !== null && !(row.toNext > (row.toReceipt ?? 0))) fail(`${at}px 상태 줄 ${index + 1}: 제 말풍선(${row.toReceipt?.toFixed(1)})보다 아래 말풍선(${row.toNext.toFixed(1)})에 더 붙어 있어요`);
        if (row.toNext !== null && Math.abs(row.toNext - TURN) > 0.6) fail(`${at}px 상태 줄 ${index + 1}: 다음 말풍선과의 사이가 쪽 바뀜 간격(${TURN})이 아니에요(${row.toNext.toFixed(1)})`);
        if (row.corners.some((value) => Math.abs(value - OUTER) > 0.5)) fail(`${at}px 상태 줄 ${index + 1}: 상태 줄을 사이에 둔 말풍선의 모서리를 이었어요(${row.corners.join(" · ")})`);
      }
      for (const found of await centeredIconRows()) fail(`${where}: 아이콘 옆 글이 두 줄을 넘는데 가운데 맞춤이에요 — ${found}`);
      await shot(`band-receipt-${at}`);
      // 링크가 줄 맨 앞에 오는 장면 — 띠 글을 잠깐 바꿔 [동의하기]만 다음 줄로 넘긴다. 줄 맨 앞에 온 링크도 글 줄과 같은 왼쪽에서 시작해야 한다(링크 앞 간격이 상자 여백이면 그만큼 밀린다). 재고 나서 글을 되돌린다
      const words = band.link ? await wordsToWrapLink() : 0;
      if (band.link && !words) fail(`${where}: 검사 못 함 — [동의하기]가 줄 맨 앞에 오는 장면을 만들지 못했어요`);
      else if (words) {
        const kept = await setBandText(Array.from({ length: words }, () => LINE_WORD).join(" "));
        await sleep(120);
        const wrapped = (await measure()).band;
        await shot(`band-link-linestart-${at}`);
        if (kept !== null) await setBandText(kept);
        await page.evaluate(() => document.querySelector("[data-talk-band] span")?.style.removeProperty("text-wrap-style"));
        const rows = wrapped?.lines ?? [], last = rows[rows.length - 1];
        if (!wrapped?.link || rows.length < 2 || Math.abs(last.left - wrapped.link.left) > 0.5) fail(`${where}: 검사 못 함 — [동의하기]가 줄 맨 앞에 오지 않았어요(${rows.length}줄)`);
        else if (Math.abs(wrapped.link.left - rows[0].left) > 1) fail(`${where}: 줄 맨 앞에 온 [동의하기]가 글 줄과 시작점이 달라요(글 ${Math.round(rows[0].left)} · 링크 ${Math.round(wrapped.link.left)}) — 링크 앞 간격은 줄 맨 앞에서 0 이어야 해요`);
      }
      if (at === width) await check(page, "자율 채팅(동의 안 함 띠 · 못 보낸 말 셋)", width);
    }
    await page.setViewport({ width, height, isMobile: true, hasTouch: true });
    await sleep(300);

    // ④ 한 줄 띠는 그대로 — 같은 띠의 글만 잠깐 짧게 바꿔(지금 띠 글은 휴대폰 폭에서 모두 두 줄 넘는다) 높이 실측 · 아이콘 + 글 덩어리 가운데를 잰다. 재고 나서 글을 되돌린다
    const kept = await setBandText(SHORT);
    if (kept === null) fail("검사 못 함: 띠 글을 찾지 못했어요");
    else {
      await sleep(150);
      const { band } = await measure();
      await setBandText(kept);
      if (!band || band.lines.length !== 1) fail(`검사 못 함: 짧은 글인데 띠가 ${band?.lines.length ?? 0}줄이에요`);
      else {
        if (Math.abs(band.height - BAND_H) > 0.6) fail(`한 줄 띠 높이가 실측(${BAND_H})과 달라요(${band.height.toFixed(1)})`);
        const leftRoom = band.iconLeft - band.left, rightRoom = band.right - band.lines[0].right;
        if (Math.abs(leftRoom - rightRoom) > 1.5) fail(`한 줄 띠의 아이콘 + 글이 가운데가 아니에요(왼쪽 ${leftRoom.toFixed(1)} · 오른쪽 ${rightRoom.toFixed(1)})`);
        if (band.firstMid === null || Math.abs(band.iconMid - band.firstMid) > 1.5) fail("한 줄 띠의 아이콘이 글 높이 가운데가 아니에요");
        // 링크는 글 끝에서 한 칸 띄어 이어진다 — 붙지 않는다
        if (band.link && !(band.link.gap > 1)) fail(`한 줄 띠의 [동의하기]가 글에 붙었어요(사이 ${band.link.gap?.toFixed(1)})`);
      }
    }

    // ⑤ 누르는 것은 표의 크기로 한 번만 — 대화 안 단추 · 입력창 단추 · 탭 줄 · 띠 링크
    const touch = await page.evaluate(() => matchMedia("(hover: none) and (pointer: coarse)").matches);
    if (!touch) fail("검사 못 함: 터치 화면으로 열리지 않았어요(전역 누름 규칙이 걸리지 않아요)");
    // 입력칸에 초점이 있으면 탭 줄이 숨는다 — 초점을 빼고 화면이 자리 잡은 뒤 고른다
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await sleep(400);
    await pressScene("대화 화면", [["[data-talk-thread] button", 2], ["[data-talk-composer] button:not([type=submit])", 1], ["[data-talk-tabs] a[href]", 2], ["[data-talk-band-link]", 1]], 4);
    if (path() !== "/plan/talk") fail(`누른 채 재다가 화면이 바뀌었어요(${path()})`);
    snapSeen += await noSnap("대화 화면");
    quietSeen += await noSelect("대화 화면");

    // ③ 이어서 — 입력칸에 글을 쓰다 말고(보내지 않는다) 띠의 [동의하기]를 진짜로 눌러 동의 화면으로 나간다. 돌아와서 보는 것은 아래(다시 연 화면)에서
    const box = await page.$("[data-talk-composer] textarea");
    if (box) { await box.click(); await page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.select()); await page.keyboard.press("Backspace"); await box.type(DRAFT, { delay: 1 }); }
    const typed = await page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.value ?? "");
    if (typed !== DRAFT) fail(`검사 못 함: 입력칸에 글을 쓰지 못했어요('${typed.slice(0, 20)}')`);
    await page.evaluate(() => document.querySelector("[data-talk-band-link]")?.click());
    if (await until("내 설정의 AI 동의 화면", async () => path() === CONSENT_SCREEN && (await page.$("[data-my-sub=aiConsent] [data-ai-consent-switch]")), 30000).catch(() => null)) {
      await sleep(800);
      // ⑤ ⑦ 내 설정의 AI 동의 화면 — 돌아가기 · 스위치 줄
      snapSeen += await noSnap("내 설정 › AI 동의");
      quietSeen += await noSelect("내 설정 › AI 동의");
      pressedElsewhere += await pressKinds("내 설정 › AI 동의", 3);
    } else fail(`띠의 [동의하기]를 눌러도 내 설정의 AI 동의 화면이 열리지 않아요(${path()})`);
  } finally {
    // 다음 규칙을 위해 다시 동의해 둔다
    await consent("POST");
  }

  // ③ 동의한 뒤 다시 열면 — '동의하지 않아' 띠가 다시 뜨지 않는다(못 보낸 말은 남는다). 같은 대화(사업 전 대화)를 다시 연다 — 그냥 /plan/talk 는 마지막 사업 대화로 간다
  await page.goto(`${BASE}/plan/talk?${TALK_SEARCH.threadParam}=${TALK_SEARCH.threadNew}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea"), 60000).catch(() => null);
  await sleep(2500);
  const reopened = () => page.evaluate(() => ({ band: document.querySelector("[data-talk-band]")?.innerText.trim() ?? "", unsent: [...document.querySelectorAll("[data-talk-receipt]")].filter((el) => el.innerText.trim() === "전송 안 됨").length, here: location.pathname, draft: document.querySelector("[data-talk-composer] textarea")?.value ?? null, mine: document.querySelectorAll("[data-talk-thread] [data-talk-message=user]").length, answering: Boolean(document.querySelector("[data-talk-thinking][data-state=live]")) }));
  const after = await reopened();
  if (after.here !== "/plan/talk") { fail(`검사 못 함: 동의한 뒤 대화 화면이 열리지 않았어요(${after.here})`); return; }
  const tabPaths = await page.evaluate(() => [...document.querySelectorAll("[data-talk-tabs] a[href]")].map((a) => a.getAttribute("href")).filter((href) => href?.startsWith("/")));
  if (after.unsent < SAYS.length) fail(`검사 못 함: 다시 연 화면에 못 보낸 말이 ${after.unsent}개뿐이에요(같은 대화가 아니에요)`);
  if (/동의/.test(after.band)) fail(`동의한 뒤 다시 열었는데 '동의하지 않아' 띠가 그대로예요('${after.band.slice(0, 24)}…')`);
  // 띠의 [동의하기]로 다녀온 손님 — 입력칸에 쓰던 글이 그대로 있다(보내기만 누르면 된다). 저절로 보내지는 않는다(내 말 · 못 보낸 말의 수가 그대로 · 답을 기다리는 중이 아니다)
  await shot("roundtrip-back-draft");
  if (shots) console.log(`동의하러 다녀온 뒤: 입력칸 '${after.draft}' · 내 말 ${after.mine} · 못 보낸 말 ${after.unsent} · 띠 '${after.band.slice(0, 20)}'`);
  if (after.draft !== DRAFT) fail(`띠의 [동의하기]로 동의하러 다녀오면 입력칸에 쓰던 글이 사라져요('${String(after.draft).slice(0, 20)}') — '전송 안 됨' 말풍선만 남고 보낼 길이 없어요`);
  if (after.mine !== SAYS.length || after.unsent !== SAYS.length || after.answering) fail(`동의하고 돌아오자 말이 저절로 보내졌어요(내 말 ${after.mine}개 · 못 보낸 말 ${after.unsent}개 — 보내기는 손님이 눌러요)`);
  // 맡겨 둔 글은 한 번만 — 같은 화면을 한 번 더 열면 입력칸이 비어 있다(새로 고침 · 뒤로 가기마다 옛 글이 다시 들어가지 않는다)
  await page.goto(`${BASE}/plan/talk?${TALK_SEARCH.threadParam}=${TALK_SEARCH.threadNew}`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea"), 60000).catch(() => null);
  await sleep(1500);
  const again = await reopened();
  if (again.draft) fail(`대화를 다시 열 때마다 옛 글이 입력칸에 들어가요('${again.draft.slice(0, 20)}') — 맡겨 둔 글은 한 번만 돌려줘요`);
  if (again.unsent < SAYS.length) fail(`검사 못 함: 한 번 더 연 화면에 못 보낸 말이 ${again.unsent}개뿐이에요(같은 대화가 아니에요)`);

  // ⑥ 말풍선 위 꼬리표 — 터지면 '검사 못 함'으로 남기고 다음 장면은 그대로 돈다
  await tagScene().catch((error) => fail(`꼬리표: 검사 못 함 — ${String(error?.message ?? error).slice(0, 120)}`));
  await page.setViewport({ width, height, isMobile: true, hasTouch: true });

  // ⑤ 이어서 — 카드 미리보기(/dev/talk-cards · 값은 가짜)의 알약 단추 · 비교 카드 줄 · 승인 카드 단추도 같은 크기로 한 번만 줄어든다
  await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("카드 미리보기", () => page.$("[data-talk-cards-preview] [data-talk-pill]"), 60000).catch(() => null);
  await sleep(1200);
  await pressScene("카드 미리보기", [["[data-talk-pill]", 3], ["a[data-talk-compare-item]", 2], ["[data-talk-compare-all-open]", 1], ["[data-agent-approval] button", 2]], 5);
  snapSeen += await noSnap("카드 미리보기");
  quietSeen += await noSelect("카드 미리보기");
  // ⑧ 누르는 것 안의 누르는 것 — 입력칸 묶음(label > input + button)을 잠깐 놓고 눌러 본다. 안쪽 단추는 표의 크기로 한 번만(묶음까지 줄면 그만큼 더 작아진다) · 묶음의 빈 곳을 누르면 묶음이 줄어든다
  await page.evaluate(() => {
    const label = document.createElement("label"), input = document.createElement("input"), button = document.createElement("button");
    label.setAttribute("data-press-nest", "");
    // 비계의 크기는 잰 값이 아니다 — 화면 비율 · 글자 크기 단위로만 적는다(묶음의 한가운데는 입력칸, 단추는 그 옆)
    label.style.cssText = "position:fixed;left:6vw;top:30vh;z-index:2147483647;display:flex;align-items:center;gap:1em;box-sizing:border-box;width:80vw;height:5em;padding:1em;font-size:1rem;background:white;border:1px solid black";
    input.type = "text"; input.setAttribute("aria-label", "묶음의 입력칸"); input.style.cssText = "width:40vw;height:3em;margin:0";
    button.type = "button"; button.textContent = "안쪽 단추"; button.style.cssText = "width:26vw;height:3em;margin:0";
    label.append(input, button); document.body.append(label);
  });
  await sleep(200);
  await pressScene("누르는 것 안의 누르는 것(안쪽 단추)", [["[data-press-nest] > button", 1]], 1);
  await pressScene("누르는 것 안의 누르는 것(바깥 묶음)", [["label[data-press-nest]", 1]], 1);
  await page.evaluate(() => { document.querySelector("[data-press-nest]")?.remove(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  // ⑤ 움직임 줄이기 — 눌러도 줄지 않는다(1배). 부품이 제 변수로 줄이는 비교 카드 줄 · [모두 보기]도(전역 변수를 1 로 바꾸는 것만으로는 닿지 않던 곳)
  if (typeof page.emulateMediaFeatures === "function") {
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await sleep(300);
    await pressScene("카드 미리보기(움직임 줄이기)", [["[data-talk-pill]", 1], ["a[data-talk-compare-item]", 1], ["[data-talk-compare-all-open]", 1], ["[data-agent-approval] button", 1]], 3, { still: true });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    await sleep(200);
  } else fail("검사 못 함: 움직임 줄이기를 흉내 낼 수 없어요");
  // ⑤ 이어서 — 잠긴 앱 화면(/dev/talk-cards?lock=1 · 화면 전체를 덮는다)의 단추도 제 변수로 줄인다: 보통 때는 표의 크기로 한 번만 · 움직임 줄이기에서는 그대로(1배)
  await page.goto(`${BASE}/dev/talk-cards?lock=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("잠긴 화면", () => page.$("[data-rest-fixture='app-lock'] [data-app-unlock]"), 60000).catch(() => null);
  await sleep(800);
  await pressScene("잠긴 화면", [["[data-app-unlock]", 1]], 1);
  if (typeof page.emulateMediaFeatures === "function") {
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await sleep(300);
    await pressScene("잠긴 화면(움직임 줄이기)", [["[data-app-unlock]", 1]], 1, { still: true });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
    await sleep(200);
  }

  // ① 이어서 — 주요 화면 전체에서: 아이콘 옆 글이 두 줄을 넘으면 가운데 맞춤이 아니다(가장 좁은 폭에서 — 줄이 가장 많이 넘친다)
  if (tabPaths.length < 4) fail(`검사 못 함: 탭 화면 주소를 ${tabPaths.length}개밖에 찾지 못했어요`);
  await page.setViewport({ width: BAND_WIDTHS[0], height, isMobile: true, hasTouch: true });
  for (const at of [...new Set([...tabPaths, "/dev/talk-cards", "/dev/notice-frames"])]) {
    await page.goto(`${BASE}${at}`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
    await sleep(1500);
    for (const found of await centeredIconRows().catch(() => [])) fail(`${at}(${BAND_WIDTHS[0]}px): 아이콘 옆 글이 두 줄을 넘는데 가운데 맞춤이에요 — ${found}`);
    // ⑤ ⑦ 이어서 — 그 화면의 누르는 것도 뚝 줄지 않고, 종류마다 하나씩 눌러 보면 표의 크기로 한 번만 줄어든다
    snapSeen += await noSnap(`${at}(${BAND_WIDTHS[0]}px)`);
    quietSeen += await noSelect(`${at}(${BAND_WIDTHS[0]}px)`);
    pressedElsewhere += await pressKinds(`${at}(${BAND_WIDTHS[0]}px)`, 2);
  }
  await page.setViewport({ width, height, isMobile: true, hasTouch: true });
  if (snapSeen < 30) fail(`검사 못 함: 전역 누름이 고르는 요소를 ${snapSeen}개밖에 보지 못했어요(뚝 줄지 않는지 잴 것이 없어요)`);
  if (pressedElsewhere < 8) fail(`검사 못 함: 대화 화면 · 카드 미리보기 밖에서 눌러 잰 것이 ${pressedElsewhere}개뿐이에요`);
  if (quietSeen < 30) fail(`검사 못 함: 길게 눌러도 조용해야 하는 것(단추류 · 앱 안 링크)을 ${quietSeen}개밖에 보지 못했어요`);
  if (quietFields < 1) fail(`검사 못 함: 글 칸을 하나도 보지 못했어요(입력칸이 그대로 쓰이는지 잴 것이 없어요)`);
  if (quietLinks < 5) fail(`검사 못 함: 앱 안 링크를 ${quietLinks}개밖에 보지 못했어요(탭 줄 · 메뉴 줄)`);
}
