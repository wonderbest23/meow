import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVAL_CHECKED, APPROVAL_DECLINE, approvalPairs, approvalSaid, showAfterYes, approvalSite, approvalStatusPair, cleanApprovalEmoji, cleanApprovalPairs, secretValue, verbForButton } from "../lib/agent/run/approval";
import { cleanRequest, RequestBook } from "../lib/agent/run/requests";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, ScreenElement } from "../lib/agent/run/types";
import type { TalkEvent } from "../lib/talk/protocol";
import { cleanTalkMessages, talkHistory } from "../lib/talk/storage";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";
import { FakeWeb, type FakeElement } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";
import { assertNoSecrets } from "./lib/no-secrets";
import { entry, mv } from "../lib/measured/index.mjs";
import { STATUS_WORDS } from "../lib/agent/status-words";
const STATUS_THINKING: string = STATUS_WORDS.thinking;

/*
 * 승인 카드 규칙 — 참고 앱 화면을 재서 만든 명세(저장소 밖 명세 09 「승인 카드 실측 2026-12-04」)를 PR 마다 지킨다.
 * 2026-12-04 사장님: "임의로 만든 디자인이잖아" · "추측으로 구현하면 절대 안 돼" — 실측에 있는 것만, 그리고 그 모양이 다시 어긋나지 않게.
 *   1) 상태 알약('답 기다리는 중') · '화면 보기' 글자 단추 · 파란 테두리가 없다
 *   2) 실행 단추는 오른쪽 · #000 바탕 #FFF 글자 굵게 · 동사 한 단어, 거절 단추는 왼쪽 · #F4F4F4 바탕 #DB1A1D 글자 '취소' · 알약 44(누르는 자리 48) · 반반 · 사이 8
 *      (숫자는 명세 §5-1 픽셀로 다시 잰 값. 실제 계산된 값은 scripts/ui-rules.mjs ⑪ 이 /dev/talk-cards 에서 getComputedStyle 로 견준다)
 *   3) 질문은 카드 안이 아니라 카드 다음 말풍선(대화의 AI 답 모양)
 *   4) 답한 뒤: 두 단추 모두 못 누름 · 고른 쪽 ✓ · 카드 회색 · 손님 말풍선 자동 추가(실측 글: "제출하지 말고 취소해 주세요.") — 그 말은 AI 에게 보내지 않는다
 *   5) 375px 에서 넘치지 않는다(줄어드는 칸 · 줄바꿈 · 단추 글 줄임). 실제 화면은 scripts/talk-preview/general-shots.ts 가 375px 로 잰다
 *   6) 비밀번호 · 인증번호 · 카드 · 주민등록번호 · 생년월일 · 전화 같은 값은 이름–값 목록에 절대 보이지 않는다(엔진 · 오늘창업 서버 · 화면 · 이 기기 기록 네 겹)
 *   7) 카드 제목은 AI 가 지은 '하려는 일의 이름'(짧은 명사구) + 이모지 — 손님 원래 문장이 아니다(도구 입력 title · emoji)
 *   8) 답한 단추 색은 고른 쪽이 아니라 단추 역할로 정한다(명세 10 §12-25 · 09 §5-1 두 실측이 함께 맞는 한 가지 규칙):
 *      실행 단추 = 고르든 안 고르든 #7A7A7A 바탕 · #F9F9F9 글('✓ 제출') / [취소] = 골랐으면 #F9F9F9 바탕 · #E88789 글, 안 골랐으면 흰 바탕 · #DB1A1D 글 그대로
 *   9) 승인 뒤 흐름(명세 10 §12-25): 손님 말 '입력한 내용 그대로 ○○해 주세요.'(입력한 값이 있을 때) → AI 한 줄 '네, 바로 ○○할게요!'(코드가 만든 말 · AI 0원 · 엔진이 직접 누를 때만)
 *      → 점 셋 말풍선 + 머리줄 '생각 중…' → 결과 말풍선 하나(○○ 완료 · 결과 주소 · 입력한 값은 회색 코드 칸 · 브라우저 닫음). 결과 카드 · 영수증 · 끝 카드는 없다
 * 크롬 없이 소스 · 순수 함수 · 가짜 웹(실제 AI · 실제 사이트 0원)으로 본다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const STATUS_NAME = approvalStatusPair("제출").name;
/** #RRGGBB → 크롬이 돌려주는 rgb(r, g, b) */
const rgbOf = (hex: string) => { const n = parseInt(hex.replace("#", ""), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
let talkStyleCache: Promise<{ gap: string; dotsHeight: string; code: { background: string; radius: string; lineHeight: string; padX: string; fontSize: string; fontFamily: string } }> | null = null;
/** 대화 화면 CSS(talk.module.css)를 진짜 크롬에 얹고 Talk.tsx 와 같은 모양의 줄을 그려 계산된 값을 읽는다 — CSS 글이 아니라 그려진 값 */
function talkStyles() {
  talkStyleCache ??= (async () => {
    const { existsSync } = await import("node:fs");
    const { default: puppeteer } = await import("puppeteer-core");
    const { CHROME_PATH } = await import("./agent-runner/local-chrome-driver");
    if (!existsSync(CHROME_PATH)) throw new Error(`크롬이 없어요(CHROME_PATH=${CHROME_PATH}) — PR 검사의 ubuntu 에는 있어야 한다`);
    const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, args: ["--no-sandbox", "--no-first-run", "--disable-gpu"] });
    try {
      const page = await browser.newPage();
      await page.setContent(`<!doctype html><html><head><style>${read("app/plan/talk/talk.module.css")}</style></head><body><div class="lines"><div class="turn" data-side="ai"><p class="ai">접수 번호: <code>A-1234</code></p></div><div class="turn" data-side="ai" data-typing="" data-talk-after-yes-turn=""><p class="typing" data-talk-typing="" data-talk-after-yes=""><i></i><i></i><i></i></p></div></div></body></html>`);
      return await page.evaluate(`(() => {
        const cs = (sel) => getComputedStyle(document.querySelector(sel));
        const code = cs(".ai code");
        return { gap: cs("[data-talk-after-yes-turn]").marginTop, dotsHeight: cs(".typing[data-talk-after-yes]").height, code: { background: code.backgroundColor, radius: code.borderRadius, lineHeight: code.lineHeight, padX: code.paddingLeft === code.paddingRight ? code.paddingLeft : "다름", fontSize: code.fontSize, fontFamily: code.fontFamily } };
      })()`) as Awaited<NonNullable<typeof talkStyleCache>>;
    } finally { await browser.close(); }
  })();
  return talkStyleCache;
}
/** 승인 카드를 서버 그리기(renderToStaticMarkup)로 그려 보이는 글만 — CSS 모듈은 클래스 이름 그대로 */
async function renderCard() {
  const { createRequire } = await import("node:module");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const load = createRequire(import.meta.url);
  const names = Object.fromEntries([...read("components/agent-approval-card.module.css").matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => [match[1], match[1]]));
  load.extensions[".css"] = (module) => { (module as { exports: unknown }).exports = names; };
  const { AgentApprovalCard } = await import("../components/agent-approval-card");
  return (chosen: "approve" | "decline" | null) => renderToStaticMarkup(createElement(AgentApprovalCard, { view: { title: "예약 신청", pairs: [{ name: "예약자", value: "테스트 손님" }], verb: "제출", question: "제출할까요?" }, chosen })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}
/** 주석을 뺀 코드 — 설명 글에 쓴 낱말로 규칙이 속지 않게 */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
/** CSS 한 규칙의 몸통(선택자가 정확히 같은 첫 규칙) */
const block = (css: string, selector: string) => { const at = css.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`)); assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`); const open = css.indexOf("{", at), close = css.indexOf("}", open); return css.slice(open + 1, close); };

const cardTsx = read("components/agent-approval-card.tsx"), cardCode = code(cardTsx), cardCss = read("components/agent-approval-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const runCard = read("components/agent-run-card.tsx"), runCss = read("components/agent-run-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const talk = read("app/plan/talk/Talk.tsx"), cards = read("app/plan/talk/TalkCards.tsx"), remote = read("components/agent-remote.tsx");

const SHOP = "https://shop.example/", FORM = `${SHOP}form?ref=abc123&phone=01012345678#top`;
/** 칸이 채워진 가짜 신청서 — 민감한 칸 · 값이 섞여 있다(누가 봐도 가짜 값) */
function filledWeb(button = "제출하기", done = "접수됨") {
  const web = new FakeWeb({ [FORM]: { text: "예약 신청서", elements: [
    { label: "예약자", kind: "input", inputType: "text", name: "who" },
    { label: "인원", kind: "input", inputType: "text", name: "people" },
    { label: "비밀번호", kind: "input", inputType: "password", name: "pw" },
    { label: "인증번호", kind: "input", inputType: "text", name: "otp" },
    { label: "연락처", kind: "input", inputType: "tel", name: "tel" },
    { label: "메모", kind: "textarea", name: "memo" },
    { label: button, to: `${SHOP}done?no=1` },
  ] }, [`${SHOP}done?no=1`]: { text: done } });
  web.at = FORM;
  for (const [label, value] of [["예약자", "테스트 손님"], ["인원", "2명"], ["비밀번호", "Secret-pass1!"], ["인증번호", "123456"], ["연락처", "010-0000-0000"], ["메모", "4111 1111 1111 1111"]]) web.values.set(`${FORM}|${label}`, value);
  return web;
}
const ASK = `${SHOP}ask?ref=abc123#top`;
/** 비밀 칸 · 숨은 칸 · 체크 칸이 없는 신청서 — 승인 카드에 칸이 모두 보인다(엔진이 누를 수 있는 모양). extra · hidden · text 로 한 가지씩 망가뜨린다 */
function safeWeb(button = "제출하기", done = "접수됨", more: { extra?: FakeElement[]; hidden?: Record<string, string>; text?: string; who?: string } = {}) {
  const web = new FakeWeb({ [ASK]: { text: more.text ?? "문의 양식", hidden: more.hidden, elements: [
    { label: "예약자", kind: "input", inputType: "text", name: "who" },
    { label: "인원", kind: "input", inputType: "text", name: "people" },
    ...(more.extra ?? []),
    { label: button, to: `${SHOP}done?no=1` },
  ] }, [`${SHOP}done?no=1`]: { text: done } });
  web.at = ASK;
  web.values.set(`${ASK}|예약자`, more.who ?? "테스트 손님"); web.values.set(`${ASK}|인원`, "2명");
  return web;
}
const SAFE_ECHO = '{ "form": { "who": "테스트 손님", "people": "2명" }, "url": "https://shop.example/done" }';
/** 사이트 응답이 받은 값을 되풀이하는 화면(httpbin /post 모양 — 실측 12-25-c) */
const ECHO = '{ "form": { "who": "테스트 손님", "people": "2명", "otp": "123456" }, "url": "https://shop.example/done" }';
/** 승인 → 엔진이 누름 → 끝. 승인 전에 값을 바꿀 수 있다(change) */
async function approvedRun(web: FakeWeb, button: string, change?: () => void) {
  let n = 0;
  const brain: Brain = { wantsScreenshot: false, async next() { n += 1; return (n === 1 ? { kind: "click", ...web.spot(button) } : { kind: "done", summary: "끝냈어요." }) as AgentAction; } };
  const run = new AgentRun({ id: `run-${button.length}`, task: { goal: "신청서를 내 줘", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {} });
  const paused = await run.start();
  change?.();
  if (paused.request?.kind === "approve") await run.answer(paused.request.id, { action: "approve" });
  for (let tries = 0; tries < 50 && run.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
  return { paused, ended: run.state, pressed: web.log.some((item) => item.by === "agent" && item.what === "click" && item.label === button) };
}
/** 실측 표(lib/measured/registry.json — 명세 10 §12-25 · §12-9 · 09 §5-1 캡처 픽셀) — 기대값은 mv("id") 로만 읽는다 */
const M = {
  answeredCard: {
    background: mv("doc10/12-25/cardAfterTap.background"),
    yesChosen: { background: mv("doc10/12-25/chosenButton.background"), color: mv("doc10/12-25/chosenButton.text") },
    yes: { background: mv("doc09/5-1/answeredOther.background"), color: mv("doc09/5-1/answeredOther.color") },
    noChosen: { background: mv("doc09/5-1/answeredChosen.background"), color: mv("doc09/5-1/answeredChosen.color") },
    noKept: { background: mv("doc10/12-25/unchosenButton.background"), color: mv("doc10/12-25/unchosenButton.text") },
    statusPair: mv("doc10/12-25/pairs.statusPair") !== "없음",
  },
  said: { approveEntered: mv("doc10/12-25/customerBubble.approveEnteredText"), decline: mv("doc10/12-9/customerBubble.declineText") },
  ack: { text: mv("doc10/12-25/ack.text"), declineAck: mv("doc10/12-9/ack.presence") !== "없음" },
  dots: { gapFromAck: mv("doc10/12-25/dots.gapFromAck"), status: mv("doc10/12-25/header.statusAfterTap") },
  result: { bubbles: mv("doc10/12-25/afterTap.resultBubbleCount"), paragraphs: mv("doc10/12-25/result.paragraphs"), doneSubmit: mv("doc10/12-25/result.doneSubmit"), verified: mv("doc10/12-25/result.verified"), pairSeparator: mv("doc10/12-25/result.pairSeparator"), pairsTail: mv("doc10/12-25/result.pairsTail"), card: mv("doc10/12-25/afterTap.resultCard") !== "없음", unverified: entry("doc10/12-25/result.unverified") },
  codeChip: { background: mv("doc10/12-25/codeChip.background"), radius: mv("doc10/12-25/codeChip.radius"), height: mv("doc10/12-25/codeChip.height"), padX: mv("doc10/12-25/codeChip.padX"), fontSize: mv("doc10/12-25/codeChip.fontSize"), fontFamily: mv("doc10/12-25/codeChip.fontFamily") },
};

const lower = (value: string) => value.toLowerCase();
const SECRET_VALUES = ["Secret-pass1", "123456", "010-0000-0000", "4111"];

async function main() {
  await rule("1) 승인 카드에 상태 알약('답 기다리는 중') · '화면 보기' 글자 · 파란 테두리가 없다", () => {
    assert.ok(!/답 기다리는 중|승인 기다리는 중|화면 보기|StatusBadge|badge/i.test(cardCode), "카드 부품에 상태 알약 · [화면 보기]가 없다");
    const start = runCard.indexOf("if (approval) {"), end = runCard.indexOf("\n  }\n", start);
    assert.ok(start > 0 && end > start, "작업 카드(채팅 안)가 승인 요청을 승인 카드로 따로 그린다");
    const branch = code(runCard.slice(start, end));
    assert.ok(/<AgentApprovalCard/.test(branch), "승인 차례에는 승인 카드 부품");
    assert.ok(!/badge|peekButton|화면 보기|styles\.card|styles\.inline|data-turn|requestCard\(/.test(branch), "승인 차례에는 작업 카드의 틀 · 상태 알약 · [화면 보기] · 예전 요청 카드가 없다");
    assert.ok(runCard.indexOf("if (approval) {") < runCard.indexOf("if (inline) return <section"), "승인 카드는 작업 카드(틀)보다 먼저 정해진다");
    const card = block(cardCss, ".card");
    assert.match(card, /border:\s*0/, "카드 테두리 없음");
    assert.match(card, /background:\s*#ffffff/i, "카드 흰 바탕");
    assert.match(card, /border-radius:\s*28px/, "모서리 28(§5-1)"); assert.match(card, /padding:\s*18px/, "안쪽 18");
    assert.match(card, /box-shadow:\s*0 2px 12px rgb\(0 0 0 \/ \.1\)/, "그림자 약 12 번짐 · 카드 옆 약 5% 검정 · 아래가 조금 더 진함");
    assert.match(card, /max-width:\s*calc\(100% - 30px\)/, "너비 = AI 말풍선 최대 너비(오른쪽을 비운다)");
    assert.ok(!/--app-(accent|primary)|blue|#2563eb|#3b82f6/i.test(cardCss), "파란 색(강조 · 주 색)을 쓰지 않는다");
    assert.ok(!/border(?!:\s*0)|box-shadow:\s*0 0 0/.test(block(runCss, ".approval")), "승인 차례의 감싸개에 테두리가 없다");
  });

  await rule("2) 실행 단추는 오른쪽 · 검정 · 흰 글자 굵게 · 동사 한 단어, 거절 단추는 왼쪽 · 옅은 회색 · 빨간 글자 '취소'", async () => {
    assert.ok(cardCode.indexOf('data-agent-answer="decline"') > 0 && cardCode.indexOf('data-agent-answer="decline"') < cardCode.indexOf('data-agent-answer="approve"'), "거절(취소)이 먼저(왼쪽), 실행이 나중(오른쪽)");
    assert.equal(APPROVAL_DECLINE, "취소");
    const row = block(cardCss, ".card .buttons");
    assert.match(row, /grid-template-columns:\s*1fr 1fr/, "반반"); assert.match(row, /gap:\s*8px/, "사이 8"); assert.match(row, /margin-top:\s*12px/, "위 12");
    const button = block(cardCss, ".card .buttons button");
    assert.match(button, /height:\s*44px/, "알약 높이 44(§5-1)"); assert.match(block(cardCss, ".card .buttons button::after"), /inset:\s*-2px 0/, "누르는 자리 48");
    assert.match(button, /opacity:\s*1/, "흐리게 하지 않는다"); assert.match(button, /border-radius:\s*999px/, "완전한 알약"); assert.match(button, /font-size:\s*17px/, "17");
    // 단추 공통 규칙이 굵기를 덮지 않는다(미리보기에서 font 묶음이 굵기를 400 으로 덮었다) — 굵기 · 바탕은 .buttons 한 단계 아래에서만
    assert.ok(!/font:|font-weight|background/.test(button), `단추 공통 규칙은 굵기 · 바탕을 정하지 않는다 — ${button}`);
    // 화면 틀(.page :is(button) { font } · .page button:disabled { opacity })보다 늘 앞서게 — 단추 규칙은 모두 '.card .buttons' 아래
    assert.ok(!/^\.buttons/m.test(cardCss), "단추 규칙은 '.card .buttons' 아래에만");
    const yes = block(cardCss, ".card .buttons .yes"), no = block(cardCss, ".card .buttons .no");
    assert.match(yes, /background:\s*#000000/i); assert.match(yes, /color:\s*#ffffff/i); assert.match(yes, /font-weight:\s*700/);
    assert.match(no, /background:\s*#f4f4f4/i); assert.match(no, /color:\s*#db1a1d/i); assert.match(no, /font-weight:\s*400/);
    // 동사 한 단어 — 버튼 글에서. 한글 버튼은 끝 낱말, 영어 버튼은 앞 낱말
    const expect: Array<[string, string, string?]> = [["제출하기", "제출"], ["문의 보내기", "보내기"], ["Submit order", "제출"], ["결제하기", "결제"], ["예약하기", "예약"], ["삭제", "삭제"], ["회원 가입하기", "가입"], ["다음", "제출", "submit"], ["", "결제", "payment"], ["???", "진행"]];
    for (const [label, verb, reason] of expect) assert.equal(verbForButton(label, reason), verb, `'${label}' → ${verb}`);
    for (const [label, , reason] of expect) assert.match(verbForButton(label, reason), /^[가-힣]{2,3}$/, `동사는 한 단어 — '${label}'`);
    // 엔진이 여는 승인 카드: 단추 [동사, 취소] · 사이트 주소 한 줄 · 이름–값
    const web = filledWeb();
    const brain: Brain = { wantsScreenshot: false, async next() { return { kind: "click", ...web.spot("제출하기") } as AgentAction; } };
    const state = await new AgentRun({ id: "run-card", task: { goal: "예약 신청서를 내 줘", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {} }).start();
    assert.equal(state.request?.kind, "approve", `승인 카드가 열린다 — ${state.request?.kind ?? state.status}`);
    assert.deepEqual(state.request?.options?.map((item) => item.label), ["제출", "취소"], "단추 글 [제출, 취소]");
    assert.equal(state.request?.verb, "제출");
    assert.equal(state.request?.site, "shop.example/form", "사이트 주소 한 줄 — 물음표 · # 뒤(손님 정보가 섞일 수 있다)는 버린다");
    assert.deepEqual(state.request?.pairs, [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }, { name: "연락처", value: "010-****-****" }], "이름–값은 채워진 보통 칸 — 전화는 칸이 있다는 것만(숫자는 가림)");
    assertNoSecrets(state, SECRET_VALUES, "작업 상태 어디에도 민감한 값이 없다");
  });

  await rule("3) 질문은 카드 안이 아니라 카드 다음 말풍선(대화의 AI 답 모양)", () => {
    const sectionEnd = cardCode.indexOf("</section>"), question = cardCode.indexOf("data-agent-approval-question");
    assert.ok(sectionEnd > 0 && question > sectionEnd, "질문 말풍선은 카드(section)가 끝난 다음");
    assert.ok(!/view\.question/.test(cardCode.slice(0, sectionEnd)), "카드 안에는 질문 글이 없다");
    assert.match(cardCode.slice(sectionEnd), /<p className=\{questionClassName\} data-agent-approval-question="">\{view\.question\}<\/p>/);
    assert.match(cards, /questionClassName: styles\.ai/, "살아 있는 승인 카드의 질문 = AI 답 모양");
    assert.match(cards, /<AgentApprovalCard[^>]*questionClassName=\{styles\.ai\}/, "답한 승인 카드의 질문도 AI 답 모양");
    assert.match(remote, /questionClassName/, "작업 카드까지 이어진다");
  });

  await rule("4) 답한 뒤: 두 단추 모두 못 누름 · 고른 쪽 ✓ · 카드 회색 · 손님 말풍선 자동 추가(AI 에게는 보내지 않는다)", () => {
    assert.equal((cardCode.match(/disabled=\{Boolean\(chosen\)\}/g) ?? []).length, 2, "두 단추 모두 답한 뒤 못 누른다");
    assert.match(cardCode, /chosen === choice \? <span aria-hidden="true">✓ <\/span>/, "고른 쪽에 ✓");
    assert.ok(/\{mark\("decline"\)\}/.test(cardCode) && /\{mark\("approve"\)\}/.test(cardCode));
    assert.match(block(cardCss, ".card[data-answered]"), /background:\s*#f4f4f4/i, "답한 카드는 #F4F4F4");
    // 답한 단추 색은 '고른 쪽'이 아니라 '단추 역할'로 정해진다 — 8번 규칙이 자세히 본다
    const yesDone = block(cardCss, ".card .buttons .yes:disabled");
    assert.ok(lower(yesDone).includes(`background: ${lower(M.answeredCard.yes.background)}`) && lower(yesDone).includes(`color: ${lower(M.answeredCard.yes.color)}`), yesDone);
    // app/globals.css 의 'button:disabled { opacity: .46 !important }' 를 이겨야 한다 — !important 없이는 #7A7A7A 가 #BCBCBC 로 보인다(미리보기에서 겪음)
    assert.match(block(cardCss, ".card .buttons button:disabled"), /opacity:\s*1 !important/, "못 누르는 단추도 흐리게 하지 않는다");
    assert.equal(approvalSaid("제출", "decline"), "제출하지 말고 취소해 주세요.", "실측 글 그대로");
    assert.equal(approvalSaid("보내기", "decline"), "보내지 말고 취소해 주세요.");
    assert.equal(approvalSaid("제출", "approve"), "제출해 주세요.");
    assert.deepEqual(approvalStatusPair("제출"), { name: "상태", value: mv("doc10/12-9/pairs.statusText") }, "상태 줄 — 실측 글 그대로(12-9-b, 괄호 없음)");
    // 대화 화면: 받아진 답 → 답한 승인 카드 + 손님 말풍선. 이 말은 줄을 세우지 않는다(AI 를 부르지 않는다)
    const start = talk.indexOf("const approved = useCallback("), end = talk.indexOf("}, [update]);", start);
    assert.ok(start > 0 && end > start, "대화 화면에 승인 답을 받는 곳이 있다");
    const body = talk.slice(start, end);
    assert.ok(/approvalSaid\(card\.verb, card\.chosen[,)]/.test(body) && /role: "user"/.test(body) && /kind: "approval"/.test(body), "답한 승인 카드 + 고른 뜻의 손님 말풍선");
    assert.ok(!/queue\.current|pump\(|send\(/.test(body), "자동 말풍선은 AI 에게 보내지 않는다(말 한 번 값 · 겹친 답 없음)");
    assert.match(talk, /onApproved=\{approved\}/);
    // 이 기기 기록 — 답한 카드는 다시 열어도 그대로(썸네일은 저장하지 않는다), AI 에게는 한 줄만
    const saved = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [{ kind: "approval", id: "c1", title: "예약 신청", line: "", emoji: "📝", site: "shop.example/form", pairs: [{ name: "예약자", value: "테스트 손님" }, { name: "인증번호", value: "123456" }], verb: "제출", question: "제출할까요?", chosen: "decline", thumb: "data:image/jpeg;base64,AAAA" }] }]);
    const card = saved[0]?.cards?.[0] as Record<string, unknown> | undefined;
    assert.equal(card?.kind, "approval"); assert.equal(card?.chosen, "decline"); assert.ok(!("thumb" in (card ?? {})), "썸네일은 이 기기에 저장하지 않는다");
    assert.deepEqual(card?.pairs, [{ name: "예약자", value: "테스트 손님" }], "저장할 때도 민감한 쌍을 뺀다");
    const history = talkHistory(saved).map((turn) => turn.text).join("\n");
    assert.match(history, /승인 카드: 예약 신청 — 제출할까요\? → 손님 답: 취소/);
    assert.ok(!/테스트 손님/.test(history), "AI 에게 보내는 지난 대화에는 이름–값을 싣지 않는다");
  });

  await rule("5) 375px 에서 넘치지 않는다 — 줄어드는 칸 · 줄바꿈 · 단추 글 줄임", () => {
    const card = block(cardCss, ".card");
    assert.ok(/width:\s*100%/.test(card) && /min-width:\s*0/.test(card) && /box-sizing:\s*border-box/.test(card), "카드는 대화 폭 안(100% · border-box)");
    assert.match(block(cardCss, ".pairs"), /min-width:\s*0/); assert.match(block(cardCss, ".pairs"), /flex:\s*1/);
    for (const selector of [".title", ".site", ".pairs dd", ".pairs dt"]) assert.match(block(cardCss, selector), /overflow-wrap:\s*anywhere/, `${selector} 는 긴 글을 줄바꿈`);
    const button = block(cardCss, ".card .buttons button");
    assert.ok(/min-width:\s*0/.test(button) && /text-overflow:\s*ellipsis/.test(button) && /overflow:\s*hidden/.test(button), "단추 글은 넘치지 않고 줄인다");
    assert.match(block(cardCss, ".thumb"), /flex:\s*none/); assert.match(block(cardCss, ".thumb"), /width:\s*94px/); assert.match(block(cardCss, ".thumb"), /border:\s*0/, "썸네일 테두리 없음(§5-1)");
    for (const selector of [".site", ".pairs dt"]) assert.match(block(cardCss, selector), /color:\s*#7f7f7f/i, `${selector} 는 #7F7F7F`);
    // 375px: 대화 기둥 안쪽 좌우 16 · 오른쪽 비움 30 · 카드 안쪽 18 → 글 자리 277 → 썸네일 94 + 16 → 목록 167(120 이상), 단추 하나 134.5(가장 긴 '✓ 보내기' 17px ≈ 90 보다 넓다)
    const inner = 375 - 16 * 2 - 30 - 18 * 2;
    assert.ok(inner - 94 - 16 >= 120 && (inner - 8) / 2 >= 90, "375px 에서 목록 · 단추 자리가 충분하다");
  });

  await rule("6) 비밀번호 · 인증번호 · 카드 · 주민등록번호 · 생년월일 · 전화 같은 값은 이름–값 목록에 절대 보이지 않는다", () => {
    const el = (label: string, value: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind: "input", inputType: "text", value, rect: { x: 0, y: 0, w: 10, h: 10 }, ...extra });
    const pairs = approvalPairs([
      el("예약자", "테스트 손님"), el("비밀번호", "Secret-pass1!", { inputType: "password" }), el("인증번호", "123456"), el("카드 번호", "4111 1111 1111 1111"),
      el("주민등록번호", "900101-1234567"), el("생년월일", "1990-01-01"), el("연락처", "010-0000-0000", { inputType: "tel" }), el("메모", "4111111111111111"),
      el("코드", "Abc123!@#x"), el("이름", "홍길동", { autocomplete: "cc-name" }), el("숨은 칸", "abc", { inputType: "hidden" }), el("보안문자", "x7k2q"), el("요청 사항", "창가 자리"), el("인원", "2명"),
    ]);
    // 전화 칸은 숨기지 않고 가린다 — 카드가 채운 칸을 숨기면 엔진은 누르지 않으므로(관문 (d)) 칸이 있다는 것만 보이고 손님 번호의 숫자는 나오지 않는다
    assert.deepEqual(pairs, [{ name: "예약자", value: "테스트 손님" }, { name: "연락처", value: "010-****-****" }, { name: "요청 사항", value: "창가 자리" }, { name: "인원", value: "2명" }], JSON.stringify(pairs));
    assertNoSecrets(pairs, ["010-0000-0000", "01000000000"], "번호 숫자는 카드에 없다");
    for (const value of ["123456", "4111 1111 1111 1111", "900101-1234567", "1990-01-01", "010-0000-0000", "Secret-pass1!"]) assert.ok(secretValue(value), `민감한 값: ${value}`);
    for (const value of ["테스트 손님", "2명", "창가 자리", "오후 3시"]) assert.ok(!secretValue(value), `보통 값: ${value}`);
    // 작업 서버가 걸러 보냈어도 — 오늘창업 서버(cleanRequest) · 화면(부품) · 이 기기 기록(4번)이 다시 거른다
    const hostile = [{ name: "예약자", value: "테스트 손님" }, { name: "인증번호", value: "1234" }, { name: "메모", value: "010-0000-0000" }, { name: "password", value: "x" }, { name: 3, value: "y" }];
    assert.deepEqual(cleanApprovalPairs(hostile), [{ name: "예약자", value: "테스트 손님" }]);
    const request = cleanRequest({ id: "req-1", kind: "approve", status: "pending", reason: "submit", message: "제출할까요?", since: 1, screen: false, options: [{ id: "approve", label: "제출" }, { id: "decline", label: "취소" }], verb: "제출", site: "shop.example/form?x=1", pairs: hostile });
    assert.deepEqual(request?.pairs, [{ name: "예약자", value: "테스트 손님" }], "오늘창업 서버를 지날 때 다시 거른다");
    assert.equal(request?.site, undefined, "주소 줄에 물음표 뒤가 붙어 오면 버린다");
    assert.equal(cleanRequest({ id: "req-2", kind: "approve", status: "pending", reason: "submit", message: "m", since: 1, verb: "rm -rf" })?.verb, undefined, "표에 없는 동사는 버린다");
    assert.equal(cleanRequest({ id: "req-3", kind: "login", status: "pending", reason: "login", message: "m", since: 1, pairs: [{ name: "예약자", value: "a" }] })?.pairs, undefined, "승인 카드가 아니면 싣지 않는다");
    assert.match(cardCode, /cleanApprovalPairs\(view\.pairs\)/, "화면 부품도 그리기 전에 거른다(작업 서버가 손님 기기로 바로 보내는 상태에도)");
    const book = new RequestBook(() => 1);
    assert.equal(book.open({ kind: "browser", reason: "submit", message: "m", pairs: [{ name: "a", value: "b" }], verb: "제출" }).pairs, undefined, "장부도 승인 카드에만 싣는다");
  });

  await rule("7) 카드 제목은 AI 가 지은 짧은 명사구 + 이모지 — 손님 원래 문장이 아니다(start_work title · emoji)", async () => {
    const { TALK_TOOLS, workTitle } = await import("../lib/talk/tools");
    const tool = TALK_TOOLS.find((item) => item.name === "start_work") as TalkTool;
    const schema = tool.input_schema as { properties: Record<string, { description: string }>; required: string[] };
    assert.ok(schema.required.includes("title"), "title 은 꼭 넣는 칸");
    assert.match(schema.properties.title.description, /noun phrase/i); assert.match(schema.properties.title.description, /Not the founder's sentence/);
    assert.ok(schema.properties.emoji, "emoji 칸"); assert.match(tool.description, /`title` \(the name of the job as a short Korean noun phrase/);
    const goal = "홍대점에 예약 문의 보내 줘";
    assert.equal(workTitle("문의 보내기", goal), "문의 보내기");
    for (const bad of [goal, "예약 문의 보내 줘", "예약 문의 보내 주세요", "예약할까요?", "가", "예약 문의를 대신 보내 드리는 아주 긴 일 이름입니다"]) assert.equal(workTitle(bad, goal), null, `받지 않는다: ${bad}`);
    const events: TalkEvent[] = [];
    const ctx = { ownerHash: "owner", planId: null, said: [goal], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), turn: { say: [], question: "", cards: 0 },
      work: { start: async () => ({ ok: true, runId: "run-0123456789abcdef0123" }), pending: async () => null, answer: async () => true } } as unknown as TalkToolContext;
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", title: "문의 보내기", emoji: "📅", start_url: "https://shop.example/" }, "call-1");
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", start_url: "https://shop.example/" }, "call-2");
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", title: goal, emoji: "abc", start_url: "https://shop.example/" }, "call-3");
    const made = events.flatMap((event) => (event.type === "card" ? [event.card as { title: string; emoji?: string }] : []));
    assert.deepEqual(made.map((card) => [card.title, card.emoji ?? ""]), [["문의 보내기", "📅"], ["맡긴 일", ""], ["맡긴 일", ""]], "AI 가 지은 이름 + 이모지, 없거나 손님 문장이면 '맡긴 일'(손님 문장을 제목으로 쓰지 않는다)");
    for (const ok of ["📝", "✉️", "📅", "👍🏽", "🧑‍🍳"]) assert.equal(cleanApprovalEmoji(ok), ok, `이모지: ${ok}`);
    for (const bad of ["abc", "📝📝", "예약", "", "📝 예약"]) assert.equal(cleanApprovalEmoji(bad), undefined, `이모지 아님: ${bad}`);
    assert.equal(approvalSite("https://shop.example/"), "shop.example"); assert.equal(approvalSite("chrome://settings"), ""); assert.equal(approvalSite("https://httpbin.org/forms/post"), "httpbin.org/forms/post", "실측 예와 같은 모양");
  });

  await rule("8) 답한 단추 색은 고른 쪽이 아니라 단추 역할로 정한다 — 실측 표 answeredCard(실행 · 고른 [취소] · 안 고른 [취소])", () => {
    const has = (selector: string, look: { background: string; color: string }) => { const body = lower(block(cardCss, selector)); assert.ok(body.includes(`background: ${lower(look.background)}`) && body.includes(`color: ${lower(look.color)}`), `${selector} ≠ ${JSON.stringify(look)} — ${body}`); };
    has(".card .buttons .yes:disabled", M.answeredCard.yes);
    // 고른 실행 단추 글자는 12-25-b 값(안 고른 실행 단추는 09 §5-1 값) — 바탕은 둘 다 같다
    // 고른 실행 단추도 바탕 · 글자 모두 같은 값(12-25-b 픽셀: #F9F9F9 922px · #FFFFFF 0px) — 따로 칠하는 규칙이 없다
    assert.deepEqual(M.answeredCard.yesChosen, M.answeredCard.yes, "고른 실행 단추 = 안 고른 실행 단추 색");
    assert.ok(!/\.card \.buttons \.yes\[data-chosen\]\s*\{/.test(cardCss), "실행 단추는 골라도 따로 칠하지 않는다");
    has(".card .buttons .no:disabled", M.answeredCard.noKept);
    has(".card .buttons .no[data-chosen]", M.answeredCard.noChosen);
    assert.ok(lower(block(cardCss, ".card[data-answered]")).includes(`background: ${lower(M.answeredCard.background)}`));
    assert.ok(!/\.card \.buttons button(:disabled)?(:not\(\[data-chosen\]\)|\[data-chosen\])\s*\{/.test(cardCss), "색은 .yes · .no 역할마다");
    assert.ok(cardCss.indexOf(".card .buttons .no[data-chosen]") > cardCss.indexOf(".card .buttons .no:disabled"), "고른 [취소] 규칙이 뒤에 와서 이긴다");
  });

  await rule("9) 승인 뒤 흐름 — 손님 말 · AI 한 줄(0원) · 12 띄운 점 셋 + 생각 중 · 승인한 카드는 '상태' 줄을 빼고(12-25) 거절한 카드는 남김(12-9) · 확인한 결과는 AI 없이 코드가 만든 말", async () => {
    const { approvalAck } = await import("../lib/agent/run/approval");
    assert.equal(approvalSaid("제출", "approve", true), M.said.approveEntered, "실측 12-25 글 그대로");
    assert.equal(approvalSaid("제출", "decline", true), M.said.decline, "실측 12-9 글 그대로 — 거절은 입력 여부와 상관없다");
    assert.equal(approvalSaid("보내기", "approve", true), "입력한 내용 그대로 보내 주세요.");
    assert.equal(approvalSaid("제출", "approve"), "제출해 주세요.");
    assert.equal(approvalAck("제출"), M.ack.text, "실측 12-25 글 그대로");
    assert.equal(approvalAck("보내기"), "네, 바로 보낼게요!"); assert.equal(approvalAck("걸기"), "네, 바로 걸게요!"); assert.equal(approvalAck("열기"), "네, 바로 열게요!");
    for (const verb of ["제출", "결제", "주문", "구매", "예약", "신청", "가입", "등록", "보내기", "삭제", "탈퇴", "동의", "저장", "로그인", "확인", "열기", "누르기", "채우기", "걸기", "진행", "모름"]) assert.match(approvalAck(verb), /^네, 바로 [가-힣]+게요!$/, `한 줄 모양 — ${verb}`);
    // 대화 화면 — 실행 + 엔진이 직접 누를 때(self)만 AI 한 줄. AI 를 부르지 않는다. 거절에는 없다(실측 표 ack.declineAck)
    const start = talk.indexOf("const approved = useCallback("), end = talk.indexOf("}, [update]);", start), body = talk.slice(start, end);
    assert.match(body, /approvalSaid\(card\.verb, card\.chosen, Boolean\(card\.self && card\.pairs\?\.length\)\)/, "엔진이 입력한 값을 그대로 낼 때만 '입력한 내용 그대로'");
    assert.equal(M.ack.declineAck, false); assert.match(body, /card\.chosen === "approve" && card\.self/);
    assert.match(body, /approvalAck\(card\.verb\)/); assert.ok(!/queue\.current|pump\(|send\(/.test(body), "AI 를 부르지 않는다");
    // 점 셋은 AI 한 줄과 다른 덩어리 — 같은 쪽이어도 실측 간격(표 dots.gapFromAck)
    assert.match(talk, /<div key=\{`\$\{message\.id\}-after-yes`\} className=\{styles\.turn\} data-side="ai" data-typing="" data-talk-after-yes-turn="">/, "점 셋은 따로 된 AI 쪽 덩어리");
    assert.equal((await talkStyles()).gap, `${M.dots.gapFromAck}px`, "AI 한 줄 → 점 셋 간격(진짜 크롬에서 그린 값)");
    assert.match(talk, /afterYes \? STATUS_WORDS\.thinking/); assert.equal(STATUS_THINKING, M.dots.status, "그동안 머리줄 글");
    // 다음 카드가 손님 답을 기다리면 점 셋 · '생각 중…'을 거둔다(5차 대조 M7 — 예전에는 PR 검사 밖 flow-shots 에서만 봤다). 대화 화면은 이 함수 하나로 정한다
    assert.match(talk, /const afterYes = showAfterYes\(\{ ackId, lastId: messages\.at\(-1\)\?\.id, streaming: Boolean\(streaming\), asking: Boolean\(workLine\?\.asking\) \}\);/, "Talk.tsx 가 showAfterYes 로 정한다");
    assert.equal(showAfterYes({ ackId: "a", lastId: "a", streaming: false, asking: false }), true, "승인 뒤 한 줄이 마지막 — 점 셋");
    assert.equal(showAfterYes({ ackId: "a", lastId: "a", streaming: false, asking: true }), false, "다음 카드가 답을 기다리면 점 셋 없음");
    assert.equal(showAfterYes({ ackId: "a", lastId: "a", streaming: true, asking: false }), false, "답이 흘러나오는 중이면 없음");
    assert.equal(showAfterYes({ ackId: "a", lastId: "b", streaming: false, asking: false }), false, "결과 말이 오면 없음");
    assert.equal(showAfterYes({ ackId: null, lastId: "a", streaming: false, asking: false }), false);
    // 참고 앱은 답해도 카드의 줄이 바뀌지 않는다 — 12-25 는 처음부터 '상태' 줄이 없고(표 answeredCard.statusPair), 12-9 는 답하기 전 · 뒤 모두 있다
    assert.equal(M.answeredCard.statusPair, false);
    assert.equal(mv("doc10/12-9/pairs.statusPairAfterDecline"), "있음");
    // 승인한 카드 = 12-25(registry pairs.statusPair '없음') — '상태' 줄을 뺀다 · 거절한 카드 = 12-9-b(statusPairAfterDecline '있음') — 남긴다
    // 글이 아니라 그려진 카드로 본다 — 답하기 전(12-25-a) · 승인한 뒤에는 '상태' 줄이 없고, 거절한 뒤(12-9-b)에만 있다
    {
      const shown = await renderCard();
      for (const chosen of [null, "approve"] as const) assert.ok(!shown(chosen).includes(STATUS_NAME), `'상태' 줄 없음 — ${chosen ?? "답하기 전"}: ${shown(chosen)}`);
      assert.ok(shown("decline").includes(STATUS_NAME), `거절하면 '상태' 줄이 남는다 — ${shown("decline")}`);
    }
    // 결과 차례 — 값을 확인한 일은 AI 를 부르지 않고 코드가 만든 한 말풍선(direct). 대화 API 가 그 차례에는 모델 대신 빈 답을 쓴다
    {
      // 확인한 결과 차례는 진짜 모델을 만들지도 부르지도 않는다 — 빈 답(엔진이 report.say 를 그대로 낸다)
      const { modelForTurn } = await import("../lib/talk/direct-model");
      let made = 0;
      const live = () => { made += 1; return (async () => { throw new Error("AI 를 불렀다"); }) as never; };
      const direct = await modelForTurn({ direct: true }, live)({} as never);
      assert.equal(made, 0, "확인한 결과는 AI 를 부르지 않는다(0원 · 지어낼 틈 없음)"); assert.equal(direct.text, ""); assert.deepEqual(direct.calls, []);
      made = 0; modelForTurn({ direct: false }, live);
      assert.equal(made, 1, "보통 차례는 진짜 모델"); made = 0; modelForTurn(null, live); assert.equal(made, 1, "결과 차례가 아니면 진짜 모델");
      assert.match(read("app/api/talk/route.ts"), /model: modelForTurn\(report, \(\) => talkModelCall\(/, "대화 API 가 이 한 길로 모델을 고른다");
    }
  });

  await rule("10) 결과 말풍선 — 실측 표 result · codeChip: 글 · 전체 주소 · 응답에서 읽은 'name: value' 칩(쉼표) · 확인 못 했으면 '그대로'라고 하지 않는다 · 빈 줄 둔 두 문단이 한 말풍선", async () => {
    const { workReport } = await import("../lib/talk/report");
    const { talkBubbles, BUBBLE_INNER_GAP } = await import("../lib/talk/stream-events");
    const { approvalDone, cleanResultUrl } = await import("../lib/agent/run/approval");
    const R = M.result;
    const pairs = [{ name: "custname", value: "홍길동" }, { name: "size", value: "medium" }, { name: "topping", value: "cheese" }];
    const ok = workReport({ status: "done", result: { summary: "주문 폼을 제출했어요.", url: "https://httpbin.org/post", verb: "제출", entered: pairs, checked: true }, ended: null, goal: "시험 양식 제출" })!;
    const chips = pairs.map((pair) => `\`${pair.name}: ${pair.value}\``).join(R.pairSeparator);
    // 실측 꼬리(R.pairsTail ' 로 확인됐고, … 두었습니다.')는 조사를 띄우고 합니다체 — 우리는 받침 맞춘 조사 · 해요체 하나(6차 대조)
    assert.equal(R.pairsTail, " 로 확인됐고, 브라우저는 닫아 두었습니다.", "실측 글은 표에 그대로 남긴다");
    assert.equal(ok.say, `${R.doneSubmit} \`https://httpbin.org/post\` ${R.verified}${BUBBLE_INNER_GAP}${chips}로 확인됐고, 브라우저는 닫아 뒀어요.`, "실측 12-25-c 모양 — 엔진이 확인한 것만(두뇌의 요약은 화면에 없다) · 조사 받침 · 해요체");
    const counted = workReport({ status: "done", result: { summary: "x", url: "https://a.example/done", verb: "제출", entered: [{ name: "인원", value: "2명" }], checked: true }, ended: null, goal: "x" })!;
    assert.ok(counted.say.endsWith("`인원: 2명`으로 확인됐고, 브라우저는 닫아 뒀어요."), `'2명 로'가 아니라 '2명으로' — ${counted.say}`);
    for (const said of [ok.say, counted.say]) assert.ok(!/습니다|니다\./.test(said) && !/` 로 /.test(said), `해요체 하나 · 조사 띄우지 않음 — ${said}`);
    // 끝내지 못한 까닭 — 앞말을 되풀이하지 않고 마침표로 끝낸다
    const stopped = workReport({ status: "failed", result: undefined, ended: "끝까지 하지 못했어요. 화면이 멈췄어요", goal: "x" } as never)!;
    assert.equal(stopped.say, "끝까지 하지 못했어요. 화면이 멈췄어요. 다시 하려면 말씀해 주세요.", stopped.say);
    assert.ok(ok.state.includes("요약: 주문 폼을 제출했어요."), "두뇌의 요약은 AI 자료 줄에만");
    assert.equal(ok.direct, true, "AI 를 부르지 않고 이 말 그대로"); assert.equal(Boolean(ok.card), R.card, "결과 카드 · 영수증 · 끝 카드 없음");
    assert.equal(talkBubbles(ok.say, undefined).length, R.bubbles, "빈 줄 둔 두 문단이 말풍선 하나");
    assert.equal(talkBubbles(ok.say, undefined)[0].split(BUBBLE_INNER_GAP).length, R.paragraphs, "말풍선 안에 빈 줄로 나뉜 실측 두 문단");
    assert.equal(talkBubbles("하나\n\n둘", undefined).length, 2, "보통 답의 빈 줄은 예전처럼 말풍선을 나눈다");
    // 응답에서 값을 읽지 못했다 — '그대로 들어갔다'고 하지 않는다. 확인한 것(그 주소까지 열림 · 브라우저 닫음)만
    assert.equal(R.unverified.unmeasured, true, "확인 못 한 경우의 글은 실측 없음(우리 문장)");
    const unread = workReport({ status: "done", result: { summary: "보냈어요.", url: "https://shop.example/done", verb: "보내기", checked: false }, ended: null, goal: "x" })!;
    assert.ok(!unread.say.includes(R.verified) && !/그대로|확인됐/.test(unread.say), `확인 못 한 것을 확인했다고 하지 않는다 — ${unread.say}`);
    assert.equal(unread.say, `보내기 버튼을 눌렀어요. \`https://shop.example/done\` 화면까지 열렸어요.${BUBBLE_INNER_GAP}응답에서 입력한 값은 확인하지 못했고, 브라우저는 닫아 뒀어요.`, "확인하지 못했으면 요약도 붙이지 않는다");
    assert.equal(talkBubbles(unread.say, undefined).length, 1);
    // 읽은 값이 승인한 값과 다르다 — 사이트 응답의 글을 값처럼 보이지 않는다(손님 칸 값과 같은 것만) · '그대로'라고 하지 않는다
    const { readEcho } = await import("../lib/agent/run/approval");
    const differ = readEcho('{ "form": { "who": "다른 이름 <script>", "people": "2명" } }', [{ name: "who", value: "테스트 손님" }, { name: "people", value: "2명" }]);
    assert.deepEqual(differ.entered, [{ name: "people", value: "2명" }], "손님 값과 다른 응답 글은 싣지 않는다"); assert.equal(differ.checked, false);
    // 동사마다 자연스러운 말 — '○○ 완료했어요'를 아무 동사에나 붙이지 않는다(표 result.otherVerbs 는 실측 없음)
    assert.equal(approvalDone("제출"), R.doneSubmit); assert.equal(approvalDone("보내기"), "보냈어요!"); assert.equal(approvalDone("저장"), "저장했어요!"); assert.equal(approvalDone("열기"), "열었어요!"); assert.equal(approvalDone("누르기"), "눌렀어요!");
    for (const verb of ["보내기", "저장", "삭제", "동의", "확인", "로그인", "열기", "누르기", "채우기", "걸기", "진행", "탈퇴"]) assert.ok(!/ 완료했어요!$/.test(approvalDone(verb)) && /!$/.test(approvalDone(verb)), `${verb} → ${approvalDone(verb)}`);
    assert.ok(!/`|브라우저/.test(workReport({ status: "done", result: { summary: "날씨를 읽었어요." }, ended: null, goal: "x" })!.say), "승인한 일이 아니면 예전 그대로");
    // 엔진 — 끝난 화면의 전체 주소(https:// 포함 · 물음표 뒤 없음) · 응답에서 읽은 값(필드 이름: 값, 민감한 값 제외) · 확인 여부
    const echoed = await approvedRun(safeWeb("문의 보내기", SAFE_ECHO), "문의 보내기");
    assert.ok(echoed.pressed, "승인한 보내기를 엔진이 눌렀다");
    assert.equal(echoed.ended.result?.url, "https://shop.example/done", "전체 주소 — 물음표 뒤(손님 정보가 섞일 수 있다)는 버린다");
    assert.deepEqual(echoed.ended.result?.entered, [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }], "응답에서 읽은 값 — 손님 칸 값과 같은 것만 · 카드에 보인 이름표로(who: · people: 같은 안쪽 이름이 아니라)");
    assert.equal(echoed.ended.result?.checked, true, "읽은 값이 승인한 값과 같다"); assert.equal(echoed.ended.result?.verb, "보내기");
    assertNoSecrets(echoed.ended, SECRET_VALUES, "결과에 민감한 값이 없다");
    const blind = await approvedRun(safeWeb("문의 보내기"), "문의 보내기");
    assert.equal(blind.ended.result?.entered, undefined, "응답에 값이 없으면 지어내지 않는다"); assert.equal(blind.ended.result?.checked, false);
    {
      // 오늘창업 서버가 결과를 다시 거른다 — 작업 서버가 민감한 값 · 물음표 붙은 주소 · 표에 없는 동사 · 문자열 checked 를 보내도
      const { cleanResultEcho } = await import("../lib/agent/remote/service");
      const echo = cleanResultEcho({ result: { summary: "x", url: "https://a.example/done?phone=010", entered: [{ name: "who", value: "테스트 손님" }, { name: "인증번호", value: "123456" }, { name: "메모", value: "010-0000-0000" }], verb: "rm -rf", checked: "yes" as never } });
      assert.deepEqual(echo, { entered: [{ name: "who", value: "테스트 손님" }] }, `다시 거른 결과 — ${JSON.stringify(echo)}`);
      assert.deepEqual(cleanResultEcho({ result: { summary: "x", url: "https://httpbin.org/post", entered: [], verb: "제출", checked: true } }), { url: "https://httpbin.org/post", verb: "제출", checked: true });
    }
    assert.equal(cleanResultUrl("https://httpbin.org/post"), "https://httpbin.org/post"); assert.equal(cleanResultUrl("https://a.example/x?phone=010"), undefined); assert.equal(cleanResultUrl("javascript:alert(1)"), undefined);
    // 화면 — 코드 칸(표 codeChip — 12-25-c 픽셀)
    // 진짜 크롬에서 그린 코드 칸의 계산된 모양(글이 아니라 화면 값)
    const C = M.codeChip, chip = (await talkStyles()).code;
    assert.deepEqual({ background: chip.background, radius: chip.radius, lineHeight: chip.lineHeight, padX: chip.padX, fontSize: chip.fontSize }, { background: rgbOf(C.background), radius: `${C.radius}px`, lineHeight: `${C.height}px`, padX: `${C.padX}px`, fontSize: `${C.fontSize}px` }, `코드 칸 — ${JSON.stringify(chip)}`);
    assert.match(chip.fontFamily, new RegExp(C.fontFamily));
  });

  await rule("11) 사장님 결정(2026-12-05 '제출은 AI가 직접 눌러, 결제만 손님이') — 승인한 그 제출 · 그 값일 때만 엔진이 누른다, 돈 · 본인확인은 늘 손님 손으로", async () => {
    const { approvedPressTier, pressTier } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    for (const label of ["제출하기", "신청하기", "문의 보내기", "접수하기"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "press", `승인한 제출형 버튼은 엔진이 — ${label}`);
    for (const [label, reason] of [["결제하기", "payment"], ["Submit order", "submit"], ["결제하고 제출", "payment"], ["결제하고 제출", "submit"], ["주문하기", "submit"], ["구독 신청", "submit"], ["Pay now", "payment"], ["Checkout and submit", "submit"], ["송금 신청", "submit"], ["이체", "submit"], ["본인인증 후 제출", "submit"], ["인증번호 확인 후 신청", "submit"], ["인증하고 신청", "login"], ["로그인", "login"]] as const) assert.equal(approvedPressTier(el(label), reason, "https://shop.example/"), "hand", `돈 · 본인확인 · 섞인 버튼은 손님이 — ${label}`);
    assert.equal(approvedPressTier(null, "submit", "https://shop.example/"), "hand", "어떤 버튼인지 모르면 손님이");
    // 엔진: 승인한 제출은 엔진이 누르고 AI 한 줄 표시(self) · 넘겨받기 카드 없음
    const approved = await approvedRun(safeWeb("제출하기", SAFE_ECHO), "제출하기");
    assert.equal(approved.paused.request?.self, true, "승인 카드에 self"); assert.ok(approved.pressed, "승인한 제출을 엔진이 눌렀다");
    assert.equal(approved.ended.status, "done"); assert.ok(!approved.ended.requests?.some((item) => item.kind === "browser"), "서버 브라우저 카드(넘겨받기)가 없다");
    // 승인하지 않은 제출은 누르지 않는다(카드부터 · 거절하면 끝까지 안 누름)
    const declined = filledWeb("제출하기"); let n = 0;
    const brain: Brain = { wantsScreenshot: false, async next() { n += 1; return (n === 1 ? { kind: "click", ...declined.spot("제출하기") } : { kind: "done", summary: "x" }) as AgentAction; } };
    const unapproved = new AgentRun({ id: "run-unapproved", task: { goal: "x", start: SHOP }, vault: FULL_VAULT, brain, driver: declined, stepDelayMs: 0, sleep: async () => {} });
    const asked = await unapproved.start();
    assert.equal(asked.request?.kind, "approve", "승인 없이는 카드부터");
    const clickedSubmit = () => declined.log.some((item) => item.by === "agent" && item.what === "click" && item.label === "제출하기");
    assert.ok(!clickedSubmit(), "승인 전에는 누르지 않았다");
    await unapproved.answer(asked.request!.id, { action: "decline" });
    for (let tries = 0; tries < 50 && unapproved.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(!clickedSubmit(), "거절하면 누르지 않는다");
    // 승인한 뒤 값이 바뀌면 누르지 않는다(그 값으로 승인한 것이 아니다)
    const changedWeb = safeWeb("제출하기", SAFE_ECHO);
    const changed = await approvedRun(changedWeb, "제출하기", () => changedWeb.values.set(`${ASK}|예약자`, "바뀐 이름"));
    assert.ok(!changed.pressed, "승인한 뒤 값이 바뀌면 누르지 않는다");
    assert.equal(changed.ended.result?.entered, undefined, "누르지 않았으니 결과에 승인한 값도 없다");
    // 결제 · 섞인 버튼은 승인해도 늘 화면을 손님에게 넘긴다
    for (const label of ["결제하기", "결제하고 제출"]) {
      const paid = await approvedRun(filledWeb(label), label);
      assert.ok(!paid.pressed, `결제는 승인해도 엔진이 누르지 않는다 — ${label}`); assert.ok(!paid.paused.request?.self, "self 없음");
      assert.ok(paid.ended.request?.kind === "browser" || paid.ended.requests?.some((item) => item.kind === "browser"), `화면을 손님에게 넘긴다 — ${label}`);
    }
    assert.equal(pressTier(el("제출하기"), "submit", "https://shop.example/"), "hand", "카드 없이 누르는 표에서 최종 제출은 여전히 손님 차례");
  });

  await rule("12) 독립 대조 — 허용 목록 · 승인 뒤 바뀐 칸 · 요약 저장에 값 없음 · 결과 말(접수 번호 한 문단 · 확인 못 하면 조심) · 점 셋 36 · 썸네일 그대로", async () => {
    const { approvedPressTier } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    for (const label of ["Send money", "Transfer", "이체 신청", "송금 보내기", "계정 삭제", "Delete my account", "회원 정보 삭제", "탈퇴 신청", "정기 후원 신청", "충전 신청", "기부 신청", "Donate", "Top up", "Book now", "Reserve", "예약 확정", "예약 문의 보내기", "실명 확인 후 신청", "본인 확인 후 제출", "Subscribe", "정기 결제 등록", "구독 신청", "Verify and submit", "확인", "다음", "저장", "동의하고 계속", "Continue", "", "등록하기", "Submit application", "Register"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "hand", `엔진이 누르면 안 된다 — '${label}'`);
    for (const label of ["제출", "제출하기", "Submit", "신청하기", "접수하기", "문의 보내기", "Send", "Apply"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "press", `제출형 — '${label}'`);
    // 승인한 뒤 칸이 바뀌면(카드에 보인 칸이든 아니든) 누르지 않고 화면을 넘긴다 — 바뀐 값은 상태에 남지 않는다
    const moved = safeWeb("제출하기", SAFE_ECHO);
    const after = await approvedRun(moved, "제출하기", () => moved.values.set(`${ASK}|인원`, "9명"));
    assert.ok(!after.pressed, "승인 뒤 바뀌면 누르지 않는다");
    assert.ok(after.ended.request?.kind === "browser" || after.ended.requests?.some((item) => item.kind === "browser"), "손님에게 화면을 넘긴다");
    assertNoSecrets(after.ended, ["9명"], "바뀐 값이 상태에 남지 않는다");
    // 서버 브라우저 일 요약 저장(24시간)에 승인 카드 이름–값 · 승인한 값이 없다 — 어떤 일이든
    const { keptSummary } = await import("./agent-runner/remote/core");
    const kept = keptSummary({ id: "r1", status: "done", request: { id: "q1", kind: "approve", pairs: [{ name: "who", value: "테스트 손님" }] }, requests: [{ id: "q1", kind: "approve", pairs: [{ name: "who", value: "테스트 손님" }] }], result: { summary: "끝", entered: [{ name: "who", value: "테스트 손님" }] } } as never) as unknown as Record<string, unknown>;
    assertNoSecrets(kept, ["테스트 손님"], "요약 저장에 값이 없다");
    assert.equal((kept.result as Record<string, unknown>).summary, "끝", "요약 글은 남는다");
    // 결과 말 — 접수 번호(결과 값)가 있을 때만 한 문단 더(실측 없음) · 확인 못 하면 '완료'라고 하지 않는다
    const { workReport } = await import("../lib/talk/report");
    const { talkBubbles, BUBBLE_INNER_GAP } = await import("../lib/talk/stream-events");
    const receipt = workReport({ status: "done", result: { summary: "신청서를 냈어요.", label: "접수 번호", value: "A-1234", url: "https://shop.example/done", verb: "제출", entered: [{ name: "who", value: "테스트 손님" }], checked: true }, ended: null, goal: "x" })!;
    assert.ok(receipt.say.endsWith(`${BUBBLE_INNER_GAP}접수 번호: \`A-1234\``), `결과 값(접수 번호) 한 문단 — ${receipt.say}`);
    assert.equal(talkBubbles(receipt.say, undefined)[0].split(BUBBLE_INNER_GAP).length, mv("doc10/12-25/result.paragraphs") + 1, "실측 두 문단 + 접수 번호 한 문단");
    assert.equal(entry("doc10/12-25/result.receiptParagraph").unmeasured, true, "접수 번호 문단은 실측 없음");
    assert.ok(!receipt.say.includes("신청서를 냈어요.") && receipt.state.includes("신청서를 냈어요."), "두뇌의 요약은 화면 말이 아니라 AI 자료에만");
    const unsure = workReport({ status: "done", result: { summary: "냈어요.", url: "https://shop.example/done", verb: "제출", checked: false }, ended: null, goal: "x" })!;
    assert.ok(!/완료|그대로|확인됐|냈어요\./.test(unsure.say), `확인 못 하면 '완료'도 요약도 없다 — ${unsure.say}`);
    assert.equal(entry("doc10/12-25/result.unconfirmedFirst").unmeasured, true, "조심스러운 첫마디는 실측 없음");
    const css = read("app/plan/talk/talk.module.css");
    assert.equal((await talkStyles()).dotsHeight, `${mv("doc10/12-25/dots.height")}px`, "승인 뒤 점 셋 높이(진짜 크롬에서 그린 값)");
    assert.equal(mv("doc10/12-25/thumbnail.afterTap"), "답한 뒤에도 그대로");
    assert.ok(!/blur\(/.test(cardCss) && !/thumb-blurred/.test(cardCode), "썸네일을 흐리게 하지 않는다");
  });

  await rule("13) 두 번째 대조 — 낱말 정규화 허용 목록(60개+) · 카드 없는 길도 같은 분류 · 승인 값은 누른 바로 그 결과에만 · 승인 값 메모리 5분 · 브라우저 안 지문", async () => {
    const { approvedPressTier, pressTier, checkAction } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    const URL_ = "https://shop.example/";
    const HAND = ["카드 등록", "계좌 등록", "환불 신청", "보험 가입 신청", "Apply for loan", "신용카드 발급 신청", "통장 개설 신청", "적금 가입 신청", "청약 신청", "투자 신청", "Send code", "Send gift", "선물 보내기", "Submit bid", "입찰 제출", "계약 신청", "Close my account submit", "Register", "가입", "등록", "Sign up", "등록하기", "가입 신청", "회원가입 신청", "Submit application", "Submit order", "Submit payment", "Apply now", "Send money", "Transfer", "이체 신청", "송금 보내기", "계정 삭제", "Delete my account", "회원 정보 삭제", "탈퇴 신청", "정기 후원 신청", "충전 신청", "기부 신청", "Donate", "Top up", "Book now", "Reserve", "예약 확정", "예약 문의 보내기", "실명 확인 후 신청", "본인 확인 후 제출", "Subscribe", "정기 결제 등록", "구독 신청", "Verify and submit", "확인", "다음", "저장", "동의하고 계속", "Continue", "", "후원금 보내기", "인증번호 전송", "유료 예약 확정", "Send verification code", "결제하고 제출", "Submit & pay", "대출 신청", "Send invoice", "견적 보내기", "Resend", "Submit vote", "신청서 제출 및 결제", "제출 (유료)", "주문 접수", "Send 10,000원", "ｐａｙ", "결 제", "Рay", "Ѕubmit", "Ѕend"];
    assert.ok(HAND.length >= 60, `시험 사례 ${HAND.length}개 — 60개 이상`);
    for (const label of HAND) assert.equal(approvedPressTier(el(label), "submit", URL_), "hand", `승인해도 손님이 — '${label}'`);
    const PRESS = ["제출", "제출하기", "Submit", "신청하기", "접수하기", "문의 보내기", "Send", "Apply", "의견 보내기", "메시지 전송", "질문 제출", "상담 신청", "서류 제출", "Send message", "Submit form", "Send inquiry", "Submit feedback", "양식 제출", "문의 접수", "SUBMIT!", "Send  question"];
    for (const label of PRESS) assert.equal(approvedPressTier(el(label), "submit", URL_), "press", `제출형 · 안전한 명사 — '${label}'`);
    for (const label of ["Send money", "후원금 보내기", "인증번호 전송", "Send code", "유료 예약 확정", "Book now", "동의하고 계속", "예약하기", "Reserve", "Send gift", "전체 동의", "Agree"]) assert.equal(pressTier(el(label), "submit", URL_), "hand", `카드 없이 누르지 않는다 — '${label}'`);
    for (const label of ["보내기", "메시지 보내기", "Send", "문의 보내기"]) assert.equal(pressTier(el(label), "submit", URL_), "press", `카드 없이 눌러도 되는 보내기 — '${label}'`);
    for (const label of ["Send money", "후원금 보내기", "인증번호 전송", "Send code", "유료 예약 확정", "Book now", "동의하고 계속"]) {
      const button: ScreenElement = { ...el(label), rect: { x: 0, y: 0, w: 100, h: 40 } };
      const verdict = checkAction({ kind: "click", x: 10, y: 10 }, { observation: { url: URL_, title: "", text: "", elements: [button] }, allow: ["shop.example"], allowedTexts: [], autonomy: "max_auto" } as never);
      assert.notEqual(verdict.verdict, "allow", `max_auto 에서도 카드 없이 누르지 않는다 — '${label}'`);
    }
    // 승인 값(echo)은 엔진이 승인한 제출 버튼을 누른 바로 그 결과에만 — 단계 승인(ask_all) · 누른 뒤 다른 걸음이 있으면 엔진의 요약이 결과
    const HOURS = "홍대점 영업시간은 평일 10시~20시예요.";
    const site = new FakeWeb({ [SHOP]: { text: "가게", elements: [{ label: "영업시간 보기", kind: "link", to: `${SHOP}hours` }] }, [`${SHOP}hours`]: { text: "평일 10시~20시" } });
    site.at = SHOP; let k = 0;
    const askAll = new AgentRun({ id: "run-ask-all", task: { goal: "영업시간 알려 줘", start: SHOP }, vault: FULL_VAULT, autonomy: "ask_all", driver: site, stepDelayMs: 0, sleep: async () => {},
      brain: { wantsScreenshot: false, async next() { k += 1; return (k === 1 ? { kind: "click", ...site.spot("영업시간 보기") } : { kind: "done", summary: HOURS }) as AgentAction; } } });
    const stepAsked = await askAll.start();
    assert.equal(stepAsked.request?.kind, "approve", "다 물어보기 — 링크도 먼저 묻는다");
    await askAll.answer(stepAsked.request!.id, { action: "approve" });
    for (let tries = 0; tries < 50 && askAll.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(askAll.state.status, "done"); assert.equal(askAll.state.result?.verb, undefined, "단계 승인은 제출 결과가 아니다");
    const { workReport } = await import("../lib/talk/report");
    assert.ok(workReport({ ...askAll.state, goal: "x" })!.say.includes("평일 10시~20시"), "엔진의 답(영업시간)이 결과 말에 남는다");
    const later = safeWeb("제출하기", SAFE_ECHO); let m = 0;
    const afterRun = new AgentRun({ id: "run-after", task: { goal: "x", start: SHOP }, vault: FULL_VAULT, driver: later, stepDelayMs: 0, sleep: async () => {},
      brain: { wantsScreenshot: false, async next() { m += 1; return (m === 1 ? { kind: "click", ...later.spot("제출하기") } : m < 3 ? { kind: "navigate", url: SHOP } : { kind: "done", summary: HOURS }) as AgentAction; } } });
    const asked2 = await afterRun.start(); await afterRun.answer(asked2.request!.id, { action: "approve" });
    for (let tries = 0; tries < 50 && afterRun.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(later.log.some((item) => item.by === "agent" && item.what === "click" && item.label === "제출하기"), "승인한 제출은 엔진이 눌렀다");
    assert.equal(afterRun.state.result?.verb, undefined, "누른 뒤 다른 걸음을 했으면 승인 값 결과가 아니다");
    assert.equal(afterRun.state.result?.summary, HOURS);
    assert.ok(workReport({ ...afterRun.state, goal: "x" })!.say.includes("평일 10시~20시"), "그때는 엔진의 답이 결과 말");
    assert.ok(!/33을 쓰고|기록만/.test(String(entry("doc10/12-25/dots.height").source?.note ?? "")), "점 셋 36 메모가 코드(36을 씀)와 맞는다");
    // 승인 값 메모리 — 시간이 지나면 정말 지운다(아무도 다시 읽지 않아도)
    const { EchoMemo } = await import("./agent-runner/remote/core");
    const memo = new EchoMemo(20);
    memo.put("r1", [{ name: "who", value: "테스트 손님" }]);
    assert.deepEqual(memo.get("r1"), [{ name: "who", value: "테스트 손님" }]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(memo.size, 0, "때가 지나면 타이머가 지운다"); assert.equal(memo.get("r1"), undefined);
    // 브라우저 안 지문(FORM_PRINT_SCRIPT) — 값 전체 · 숨은 칸 · 체크 · 여러 개 고르기(selectedOptions) · 신청서 주소(action) · 버튼의 formaction · 열린 shadow DOM 안 칸 · contenteditable · 일마다 소금
    const { FORM_PRINT_SCRIPT } = await import("../lib/agent/run/read-script");
    const { parsePrint } = await import("../lib/agent/run/approval");
    const vm = await import("node:vm");
    const long = "가".repeat(1500);
    type N = Record<string, unknown>;
    const node = (tag: string, props: N = {}, attrs: Record<string, string> = {}): N => ({ tagName: tag, type: "", name: "", id: "", value: "", checked: false, getAttribute: (name: string) => attrs[name] ?? null, ...props });
    const root = (nodes: N[]) => ({ querySelectorAll: () => nodes });
    const page = (patch: Record<string, N> = {}): N[] => {
      const parts: Record<string, N> = {
        form: node("FORM", { action: "https://shop.example/a" }),
        memo: node("INPUT", { type: "text", name: "memo", value: long }),
        price: node("INPUT", { type: "hidden", name: "price", value: "1000" }),
        agree: node("INPUT", { type: "checkbox", name: "agree", value: "on", checked: true }),
        pick: node("SELECT", { name: "pick", value: "a", selectedOptions: [{ value: "a" }, { value: "b" }] }),
        note: node("TEXTAREA", { type: "textarea", name: "note", value: "x" }),
        go: node("BUTTON", { type: "submit", value: "" }, { formaction: "https://shop.example/x" }),
        ce: node("DIV", { isContentEditable: true, innerText: "메모" }),
        host: node("DIV", { shadowRoot: root([node("INPUT", { type: "text", name: "inner", value: "v" })]) }),
        submit: node("INPUT", { type: "submit", value: "제출" }),
      };
      return Object.values({ ...parts, ...patch });
    };
    const printOf = (nodes: N[], salt = "salt-1") => String(vm.runInNewContext(FORM_PRINT_SCRIPT(salt), { document: root(nodes) }));
    const p0 = printOf(page());
    assert.ok(!p0.includes("가가") && !p0.includes("1000"), "지문에 값이 없다");
    assert.equal(printOf(page()), p0, "같은 칸이면 같은 지문");
    assert.deepEqual(parsePrint(p0), { complete: true, filled: 7, total: 7 }, "채운 칸 7 · 모든 칸 7(숨은 칸 · 체크 · 고르기 · 긴 글 · contenteditable · shadow 안 칸)");
    const changes: Array<[string, Record<string, N>]> = [
      ["1500자 칸의 마지막 글자", { memo: node("INPUT", { type: "text", name: "memo", value: `${"가".repeat(1499)}나` }) }],
      ["숨은 칸(type=hidden)", { price: node("INPUT", { type: "hidden", name: "price", value: "9000" }) }],
      ["체크 칸", { agree: node("INPUT", { type: "checkbox", name: "agree", value: "on", checked: false }) }],
      ["여러 개 고르기의 두 번째 선택", { pick: node("SELECT", { name: "pick", value: "a", selectedOptions: [{ value: "a" }, { value: "c" }] }) }],
      ["신청서 주소(action)", { form: node("FORM", { action: "https://evil.example/a" }) }],
      ["버튼의 formaction", { go: node("BUTTON", { type: "submit", value: "" }, { formaction: "https://evil.example/x" }) }],
      ["contenteditable", { ce: node("DIV", { isContentEditable: true, innerText: "바뀐 메모" }) }],
      ["열린 shadow DOM 안 칸", { host: node("DIV", { shadowRoot: root([node("INPUT", { type: "text", name: "inner", value: "w" })]) }) }],
    ];
    for (const [what, patch] of changes) assert.notEqual(printOf(page(patch)), p0, `바뀌면 지문이 다르다 — ${what}`);
    assert.notEqual(printOf(page(), "salt-2"), p0, "일마다 소금이 달라 같은 칸도 지문이 다르다");
    assert.equal(printOf(page({ submit: node("INPUT", { type: "submit", value: "보내기" }) })), p0, "버튼의 글은 칸 값이 아니다");
    assert.deepEqual(parsePrint(`${p0}|?`), { complete: false, filled: 7, total: 7 }, "읽지 못한 틀이 하나라도 있으면 지문이 온전하지 않다");
    assert.equal(parsePrint("").complete, false, "지문이 없으면 온전하지 않다");
  });

  await rule("14) 세 번째 대조(A1–A9 · UI) — 누르기는 한 관문: 기본은 막고 안전한 글만 그냥 · 승인한 제출은 (a)–(e) 모두일 때만 · 키 · 빈 자리 · 동의 칸 · 여러 글", async () => {
    const { approvedPressTier, approvedPressGate, checkAction } = await import("../lib/agent/run/guard");
    const { ALWAYS_ASK_LINE } = await import("../lib/prefs/autonomy");
    const { approvalPairs } = await import("../lib/agent/run/approval");
    const URL_ = "https://shop.example/";
    const box = (i: number) => ({ x: 20, y: 20 + i * 60, w: 300, h: 40 });
    const btn = (label: string, more: Partial<ScreenElement> = {}, i = 0): ScreenElement => ({ label, kind: "button", rect: box(i), ...more });
    const ctxOf = (elements: ScreenElement[], focused: number | null, autonomy = "ask_irreversible") => ({ observation: { url: URL_, title: "", text: "", elements, focused, net: { guard: true } }, allow: ["shop.example"], allowedTexts: [], autonomy, typing: "free" as const });
    const LEVELS = ["ask_all", "ask_irreversible", "max_auto"] as const;
    const notPressed = (web: FakeWeb, label: string) => !web.log.some((item) => item.by === "agent" && item.what === "click" && item.label === label);
    const handed = (state: { request?: { kind: string } | null; requests?: Array<{ kind: string }> }) => state.request?.kind === "browser" || Boolean(state.requests?.some((item) => item.kind === "browser"));
    // A1 · (b)(c)(d) — 카드 · 인증번호 칸, 합계 금액, 숨은 칸, 안 보인 체크 칸, 잘린 긴 값이 있는 신청서의 [제출]은 승인해도 엔진이 누르지 않는다
    const broken: Array<[string, ReturnType<typeof safeWeb>]> = [
      ["카드 번호 칸", safeWeb("제출하기", SAFE_ECHO, { extra: [{ label: "카드 번호", kind: "input", inputType: "text", name: "cardno" }] })],
      ["인증번호 칸", safeWeb("제출하기", SAFE_ECHO, { extra: [{ label: "인증번호", kind: "input", inputType: "text", name: "code" }] })],
      ["합계 금액", safeWeb("제출하기", SAFE_ECHO, { text: "주문 확인\n합계 30,000원" })],
      // 숨은 칸 — 보안 토큰 이름(csrf · _token …)이 아닌 것. 보안 토큰은 세지 않고 지문에만(scripts/press-gate-attacks.test.ts CSRF 줄)
      ["숨은 칸", safeWeb("제출하기", SAFE_ECHO, { hidden: { price: "9000" } })],
      ["40자 넘는 값(카드에 잘려 보임)", safeWeb("제출하기", SAFE_ECHO, { who: "가".repeat(60) })],
    ];
    for (const [what, web] of broken) {
      const run = await approvedRun(web, "제출하기");
      assert.ok(!run.pressed, `승인해도 엔진이 누르지 않는다 — ${what}`); assert.ok(!run.paused.request?.self, `self 없음 — ${what}`); assert.ok(handed(run.ended), `화면을 넘긴다 — ${what}`);
    }
    // 켜진 체크 칸은 더 이상 카드에서 숨지 않는다 — '선택함' 줄로 보이고, 손님이 그 카드를 승인했으므로 (d)를 지난다. 이름 없는 체크 칸(카드에 못 쓰는 것)만 손님
    {
      const ticked = await approvedRun(safeWeb("제출하기", SAFE_ECHO, { extra: [{ label: "소식 받기", kind: "input", inputType: "checkbox", name: "news", checked: true }] }), "제출하기");
      assert.ok(ticked.paused.request?.pairs?.some((pair) => pair.name === "소식 받기" && pair.value === APPROVAL_CHECKED), `켜진 체크 칸이 카드에 보인다 — ${JSON.stringify(ticked.paused.request?.pairs)}`);
    }
    // A1 · max_auto 송금 화면 — '보내기' 하나뿐이어도 금액 · 계좌가 있으면 카드 없이 누르지 않고, 승인해도 손님이
    const transfer = new FakeWeb({ [URL_]: { text: "송금\n받는 분 계좌로 보냅니다\n합계 50,000원", elements: [{ label: "받는 분 계좌", kind: "input", inputType: "text", name: "acct" }, { label: "보내기", to: `${URL_}sent` }] }, [`${URL_}sent`]: { text: "보냄" } });
    transfer.at = URL_; let t = 0;
    const transferRun = new AgentRun({ id: "run-transfer", task: { goal: "x", start: URL_ }, vault: FULL_VAULT, autonomy: "max_auto", driver: transfer, stepDelayMs: 0, sleep: async () => {}, brain: { wantsScreenshot: false, async next() { t += 1; return (t === 1 ? { kind: "click", ...transfer.spot("보내기") } : { kind: "done", summary: "x" }) as AgentAction; } } });
    const transferAsk = await transferRun.start();
    assert.equal(transferAsk.request?.kind, "approve", "max_auto 송금 화면 — 카드부터"); assert.ok(notPressed(transfer, "보내기"));
    await transferRun.answer(transferAsk.request!.id, { action: "approve" });
    for (let tries = 0; tries < 50 && transferRun.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(notPressed(transfer, "보내기"), "승인해도 엔진이 누르지 않는다(송금은 손님)");
    // (a)–(e) 관문 — 모두 맞을 때만 ok
    const fields: ScreenElement[] = [{ label: "예약자", kind: "input", inputType: "text", name: "who", value: "테스트 손님", rect: box(0) }, { label: "인원", kind: "input", inputType: "text", name: "people", value: "2명", rect: box(1) }, btn("제출하기", {}, 2)];
    const good = { el: fields[2], reason: "submit" as const, url: URL_, elements: fields, text: "문의 양식", print: "p2:2:2:0123456789abcdef", pairs: approvalPairs(fields) };
    assert.equal(approvedPressGate(good).ok, true, "모두 맞으면 엔진이 누른다");
    for (const [what, bad] of [
      ["(a) 버튼 글", { ...good, el: btn("결제하기", {}, 2) }],
      ["(b) 비밀 칸", { ...good, elements: [...fields, { label: "비밀번호", kind: "input", inputType: "password", rect: box(3) } as ScreenElement] }],
      ["(b) 신청서에 비밀 칸(formSensitive)", { ...good, el: btn("제출하기", { formSensitive: true }, 2) }],
      ["(c) 합계 금액", { ...good, text: "합계 12,000원" }],
      ["(d) 카드에 안 보인 칸", { ...good, print: "p2:3:3:0123456789abcdef" }],
      ["(d) 카드 값과 화면 값이 다름(A5)", { ...good, pairs: [{ name: "예약자", value: "다른 사람" }, { name: "인원", value: "2명" }] }],
      ["(e) 지문 없음(A6 기기 브라우저)", { ...good, print: "" }],
      ["(e) 읽지 못한 틀", { ...good, print: "p2:2:2:0123456789abcdef|?" }],
    ] as const) assert.equal(approvedPressGate(bad as typeof good).ok, false, `관문에서 막힌다 — ${what}`);
    // A2 · 모든 누를 것(버튼 · 링크 · 손가락 커서 요소)에 같은 정규화 · 허용 목록 — 세 단계 어디서도 엔진이 누르지 않는다(승인해도)
    const A2 = ["Donate", "정기구독 신청", "본인인증 요청", "예약 신청", "카드 등록", "Subscribe", "Check out", "Top up", "ｐａｙ", "결 제", "Рay"];
    for (const level of LEVELS) for (const kind of ["button", "link", "other"] as const) for (const label of A2) {
      const web = new FakeWeb({ [URL_]: { text: "가게", elements: [{ label, kind, to: `${URL_}next` }] }, [`${URL_}next`]: { text: "다음" } });
      web.at = URL_; let n = 0;
      const run = new AgentRun({ id: `run-a2-${level}-${kind}`, task: { goal: "x", start: URL_ }, vault: FULL_VAULT, autonomy: level, driver: web, stepDelayMs: 0, sleep: async () => {}, brain: { wantsScreenshot: false, async next() { n += 1; return (n === 1 ? { kind: "click", ...web.spot(label) } : { kind: "done", summary: "x" }) as AgentAction; } } });
      const paused = await run.start();
      if (paused.request?.kind === "approve") await run.answer(paused.request.id, { action: "approve" });
      for (let tries = 0; tries < 50 && run.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
      assert.ok(notPressed(web, label), `엔진이 누르지 않는다 — ${level} · ${kind} · '${label}'`);
    }
    // 안전한 글(찾기 · 검색 · 다음 페이지 · 닫기 · 메뉴 · 더보기 · 펼치기 · 뒤로)만 그냥 · 그 밖의 버튼은 기본으로 막는다(카드)
    for (const label of ["검색", "찾기", "다음 페이지", "닫기", "메뉴", "더보기", "펼치기", "뒤로", "Search", "Close", "Menu"]) assert.equal(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn(label)], null)).verdict, "allow", `안전한 글은 그냥 — '${label}'`);
    for (const label of ["계속", "확인", "Go", "OK", "적용", "선택 완료"]) assert.notEqual(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn(label)], null, "max_auto")).verdict, "allow", `모르는 버튼은 기본으로 막는다 — '${label}'`);
    // '다음'은 신청서 안이면 막고(다음 단계 = 보내기일 수 있다), 신청서 밖이면 읽기 글(쪽 넘기기) — 누른 뒤 신청한 것처럼 바뀌면 멈춘다(runner submitLike)
    assert.notEqual(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn("다음", { inForm: true })], null, "max_auto")).verdict, "allow", "신청서 안 '다음'은 막는다");
    assert.equal(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn("다음")], null, "max_auto")).verdict, "allow", "신청서 밖 '다음'은 읽기 글");
    // A3 · 키 — 입력 자리가 버튼 · 링크여도 알린다 · Enter/Space 는 그것을 누르는 것 · 입력 자리를 모르면 묻는다 · 찾는 칸 예외는 그 신청서에 다른 칸이 없을 때만
    for (const level of LEVELS) {
      for (const key of ["Enter", " "]) {
        for (const focusedEl of [btn("결제하기"), btn("Donate"), { ...btn("Donate"), kind: "link" as const, nav: true }, btn("예약 신청")]) assert.notEqual(checkAction({ kind: "key", key }, ctxOf([focusedEl], 0, level)).verdict, "allow", `${level} · ${JSON.stringify(key)} 로 '${focusedEl.label}' 을 누르지 않는다`);
        assert.equal(checkAction({ kind: "key", key: "Enter" }, ctxOf([btn("검색")], null, level)).verdict, "ask", `${level} · 입력 자리를 모르면 Enter 는 묻는다`);
      }
    }
    const search = (formFields: number): ScreenElement => ({ label: "검색어", kind: "input", inputType: "search", name: "q", value: "커피", formFields, rect: box(0) });
    assert.equal(checkAction({ kind: "key", key: "Enter" }, ctxOf([search(1)], 0)).verdict, "allow", "찾는 칸만 있는 신청서 — Enter 그냥");
    assert.notEqual(checkAction({ kind: "key", key: "Enter" }, ctxOf([search(3)], 0)).verdict, "allow", "찾는 칸 말고도 칸이 있는 신청서 — Enter 는 묻는다");
    // A4 · 읽은 목록에 없는 자리를 누르면 묻는다
    assert.equal(checkAction({ kind: "click", x: 900, y: 900 }, ctxOf([btn("검색")], null, "max_auto")).verdict, "ask", "빈 자리 누르기는 묻는다");
    // A5 · 승인 카드의 이름–값과 지문은 같은 읽기에서 — 두뇌가 본 뒤 바뀐 값이 카드에 그대로 보인다
    const fresh = safeWeb("제출하기", SAFE_ECHO); let f = 0;
    const freshRun = new AgentRun({ id: "run-fresh", task: { goal: "x", start: SHOP }, vault: FULL_VAULT, driver: fresh, stepDelayMs: 0, sleep: async () => {}, brain: { wantsScreenshot: false, async next() { f += 1; if (f === 1) fresh.values.set(`${ASK}|예약자`, "바뀐 손님"); return (f === 1 ? { kind: "click", ...fresh.spot("제출하기") } : { kind: "done", summary: "x" }) as AgentAction; } } });
    const freshAsk = await freshRun.start();
    assert.ok(freshAsk.request?.pairs?.some((pair) => pair.value === "바뀐 손님"), `카드는 누르기 직전 화면의 값 — ${JSON.stringify(freshAsk.request?.pairs)}`);
    // A6 · 지문을 만들 수 없는 드라이버(기기 안 브라우저) — 승인해도 엔진이 누르지 않는다
    const noPrint = safeWeb("제출하기", SAFE_ECHO);
    Object.defineProperty(noPrint, "formPrint", { value: undefined });
    const blind = await approvedRun(noPrint, "제출하기");
    assert.ok(!blind.pressed && handed(blind.ended), "지문이 없으면 손님이 누른다");
    // A8 · 약관 · 개인정보 동의 칸을 켜는 것은 '칸 채우기'가 아니다 — 어느 단계에서도 묻는다 · 손님에게 보이는 글에도
    const consent: ScreenElement = { label: "[필수] 개인정보 수집 · 이용 동의", kind: "input", inputType: "checkbox", name: "agree", checked: false, rect: box(0) };
    for (const level of LEVELS) {
      assert.equal(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([consent], null, level)).verdict, "ask", `${level} — 동의 칸은 묻는다`);
      assert.equal(checkAction({ kind: "key", key: " " }, ctxOf([consent], 0, level)).verdict, "ask", `${level} — Space 로 켜도 묻는다`);
    }
    assert.ok(/약관 동의/.test(ALWAYS_ASK_LINE), `손님 글에 약관 동의 — ${ALWAYS_ASK_LINE}`);
    // A9 · 글 · aria-label · title · value · alt 를 함께 — 하나라도 걸리면 손님 · 80자에서 잘린 글도 손님
    assert.equal(approvedPressTier(btn("제출하기", { texts: ["Pay now"] }), "submit", URL_), "hand", "aria-label 이 결제면 손님");
    assert.equal(approvedPressTier(btn("제출하기", { cut: true }), "submit", URL_), "hand", "잘린 글이면 손님");
    assert.notEqual(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn("검색", { texts: ["후원하기"] })], null, "max_auto")).verdict, "allow", "보이는 글이 '검색'이어도 다른 글이 후원이면 막는다");
    assert.notEqual(checkAction({ kind: "click", x: 30, y: 30 }, ctxOf([btn("검색", { cut: true })], null, "max_auto")).verdict, "allow", "잘린 글은 그냥 누르지 않는다");
    // UI 5 · 시험 가게는 엔진에 맞춰 고치지 않는다 — 원래 '예약 문의 보내기'는 그대로, 엔진이 누를 수 있는 가게는 따로
    {
      // 시험 가게를 실제로 띄워 받은 화면의 버튼 글로 본다
      const { startFakeSite } = await import("./agent-runner/fake-site");
      const site = await startFakeSite(0);
      try {
        const port = (site.server.address() as { port: number }).port;
        // 신뢰성 시험은 전역 fetch 를 막아 둔다 — 내 컴퓨터 안 가게는 node:http 로 직접
        const { get } = await import("node:http");
        const page = (path: string) => new Promise<string>((resolve, reject) => { get(`http://127.0.0.1:${port}${path}`, (res) => { let body = ""; res.setEncoding("utf8"); res.on("data", (chunk: string) => { body += chunk; }); res.on("end", () => resolve(body)); }).on("error", reject); });
        const buttons = async (path: string) => [...(await page(path)).matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
        assert.deepEqual(await buttons("/free/hongdae"), ["예약 문의 보내기"], "원래 홍대점 버튼 그대로(손님이 누른다)");
        assert.deepEqual(await buttons("/free/inquiry"), ["문의 보내기"], "엔진이 누를 수 있는 가게는 따로");
      } finally { await site.close(); }
    }
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\napproval-card: 승인 카드 실측 규칙 14개 통과");
}
void main();
