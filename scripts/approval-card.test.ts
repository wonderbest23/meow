import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVAL_DECLINE, approvalPairs, approvalSaid, approvalSite, approvalStatusPair, cleanApprovalEmoji, cleanApprovalPairs, secretValue, verbForButton } from "../lib/agent/run/approval";
import { cleanRequest, RequestBook } from "../lib/agent/run/requests";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, ScreenElement } from "../lib/agent/run/types";
import type { TalkEvent } from "../lib/talk/protocol";
import { cleanTalkMessages, talkHistory } from "../lib/talk/storage";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";
import { FakeWeb } from "./agent-general-fake";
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
  return { paused, ended: run.state, pressed: web.log.some((item) => item.by === "agent" && item.what === "click" && item.label === button && item.url === FORM) };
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
    assert.deepEqual(state.request?.pairs, [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }], "이름–값은 채워진 보통 칸만");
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
    assert.deepEqual(pairs, [{ name: "예약자", value: "테스트 손님" }, { name: "요청 사항", value: "창가 자리" }, { name: "인원", value: "2명" }], JSON.stringify(pairs));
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

  await rule("9) 승인 뒤 흐름 — 손님 말 · AI 한 줄(0원) · 12 띄운 점 셋 + 생각 중 · 답한 카드에 '상태' 줄 없음 · 확인한 결과는 AI 없이 코드가 만든 말", async () => {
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
    assert.ok(read("app/plan/talk/talk.module.css").includes(`.lines > [data-side="ai"] + [data-typing] { margin-top: ${M.dots.gapFromAck}px; }`), "AI 한 줄 → 점 셋 간격");
    assert.match(talk, /afterYes \? STATUS_WORDS\.thinking/); assert.equal(STATUS_THINKING, M.dots.status, "그동안 머리줄 글");
    // 참고 앱은 답해도 카드의 줄이 바뀌지 않는다 — 12-25 는 처음부터 '상태' 줄이 없고(표 answeredCard.statusPair), 12-9 는 답하기 전 · 뒤 모두 있다
    assert.equal(M.answeredCard.statusPair, false);
    assert.equal(mv("doc10/12-9/pairs.statusPairAfterDecline"), "있음");
    // 우리 카드는 12-9 쪽(답 기다릴 때 '상태' 줄)을 따른다 — 답한 뒤에도 같은 줄 그대로
    assert.match(cardCode, /const rows = \[\.\.\.pairs, approvalStatusPair\(view\.verb\)\];/, "답해도 줄이 바뀌지 않는다");
    assert.ok(!/chosen \? pairs|chosen === "approve" \? pairs/.test(cardCode), "답에 따라 줄을 빼지 않는다");
    // 결과 차례 — 값을 확인한 일은 AI 를 부르지 않고 코드가 만든 한 말풍선(direct). 대화 API 가 그 차례에는 모델 대신 빈 답을 쓴다
    assert.match(read("app/api/talk/route.ts"), /report\?\.direct \? directModel :/, "확인한 결과는 AI 를 부르지 않는다(0원 · 지어낼 틈 없음)");
  });

  await rule("10) 결과 말풍선 — 실측 표 result · codeChip: 글 · 전체 주소 · 응답에서 읽은 'name: value' 칩(쉼표) · 확인 못 했으면 '그대로'라고 하지 않는다 · 빈 줄 둔 두 문단이 한 말풍선", async () => {
    const { workReport } = await import("../lib/talk/report");
    const { talkBubbles, BUBBLE_INNER_GAP } = await import("../lib/talk/stream-events");
    const { approvalDone, cleanResultUrl } = await import("../lib/agent/run/approval");
    const R = M.result;
    const pairs = [{ name: "custname", value: "홍길동" }, { name: "size", value: "medium" }, { name: "topping", value: "cheese" }];
    const ok = workReport({ status: "done", result: { summary: "주문 폼을 제출했어요.", url: "https://httpbin.org/post", verb: "제출", entered: pairs, checked: true }, ended: null, goal: "시험 양식 제출" })!;
    const chips = pairs.map((pair) => `\`${pair.name}: ${pair.value}\``).join(R.pairSeparator);
    assert.equal(ok.say, `${R.doneSubmit} \`https://httpbin.org/post\` ${R.verified}${BUBBLE_INNER_GAP}${chips}${R.pairsTail}${BUBBLE_INNER_GAP}주문 폼을 제출했어요.`, "실측 12-25-c 글 그대로 + 엔진 요약 문단(엔진의 답을 잃지 않는다)");
    assert.equal(ok.direct, true, "AI 를 부르지 않고 이 말 그대로"); assert.equal(Boolean(ok.card), R.card, "결과 카드 · 영수증 · 끝 카드 없음");
    assert.equal(talkBubbles(ok.say, undefined).length, R.bubbles, "빈 줄 둔 두 문단이 말풍선 하나");
    assert.equal(talkBubbles(ok.say, undefined)[0].split(BUBBLE_INNER_GAP).length, R.paragraphs + 1, "말풍선 안에 빈 줄로 나뉜 실측 두 문단 + 엔진 요약 한 문단");
    assert.equal(talkBubbles("하나\n\n둘", undefined).length, 2, "보통 답의 빈 줄은 예전처럼 말풍선을 나눈다");
    // 응답에서 값을 읽지 못했다 — '그대로 들어갔다'고 하지 않는다. 확인한 것(그 주소까지 열림 · 브라우저 닫음)만
    assert.equal(R.unverified.unmeasured, true, "확인 못 한 경우의 글은 실측 없음(우리 문장)");
    const unread = workReport({ status: "done", result: { summary: "보냈어요.", url: "https://shop.example/done", verb: "보내기", checked: false }, ended: null, goal: "x" })!;
    assert.ok(!unread.say.includes(R.verified) && !/그대로|확인됐/.test(unread.say), `확인 못 한 것을 확인했다고 하지 않는다 — ${unread.say}`);
    assert.equal(unread.say, `보내기 버튼을 눌렀어요. \`https://shop.example/done\` 화면까지 열렸어요.${BUBBLE_INNER_GAP}응답에서 입력한 값은 확인하지 못했고, 브라우저는 닫아 두었습니다.${BUBBLE_INNER_GAP}보냈어요.`);
    assert.equal(talkBubbles(unread.say, undefined).length, 1);
    // 읽은 값이 승인한 값과 다르다 — 읽은 값만 보이고 '그대로'라고 하지 않는다
    const differ = workReport({ status: "done", result: { summary: "x", url: "https://shop.example/done", verb: "신청", entered: [{ name: "who", value: "다른 이름" }], checked: false }, ended: null, goal: "x" })!;
    assert.ok(!/그대로/.test(differ.say) && differ.say.includes("`who: 다른 이름`"), differ.say);
    // 동사마다 자연스러운 말 — '○○ 완료했어요'를 아무 동사에나 붙이지 않는다(표 result.otherVerbs 는 실측 없음)
    assert.equal(approvalDone("제출"), R.doneSubmit); assert.equal(approvalDone("보내기"), "보냈어요!"); assert.equal(approvalDone("저장"), "저장했어요!"); assert.equal(approvalDone("열기"), "열었어요!"); assert.equal(approvalDone("누르기"), "눌렀어요!");
    for (const verb of ["보내기", "저장", "삭제", "동의", "확인", "로그인", "열기", "누르기", "채우기", "걸기", "진행", "탈퇴"]) assert.ok(!/ 완료했어요!$/.test(approvalDone(verb)) && /!$/.test(approvalDone(verb)), `${verb} → ${approvalDone(verb)}`);
    assert.ok(!/`|브라우저/.test(workReport({ status: "done", result: { summary: "날씨를 읽었어요." }, ended: null, goal: "x" })!.say), "승인한 일이 아니면 예전 그대로");
    // 엔진 — 끝난 화면의 전체 주소(https:// 포함 · 물음표 뒤 없음) · 응답에서 읽은 값(필드 이름: 값, 민감한 값 제외) · 확인 여부
    const echoed = await approvedRun(filledWeb("문의 보내기", ECHO), "문의 보내기");
    assert.ok(echoed.pressed, "승인한 보내기를 엔진이 눌렀다");
    assert.equal(echoed.ended.result?.url, "https://shop.example/done", "전체 주소 — 물음표 뒤(손님 정보가 섞일 수 있다)는 버린다");
    assert.deepEqual(echoed.ended.result?.entered, [{ name: "who", value: "테스트 손님" }, { name: "people", value: "2명" }], "응답에서 읽은 값 — 인증번호 같은 값은 읽어도 싣지 않는다");
    assert.equal(echoed.ended.result?.checked, true, "읽은 값이 승인한 값과 같다"); assert.equal(echoed.ended.result?.verb, "보내기");
    assertNoSecrets(echoed.ended, SECRET_VALUES, "결과에 민감한 값이 없다");
    const blind = await approvedRun(filledWeb("문의 보내기"), "문의 보내기");
    assert.equal(blind.ended.result?.entered, undefined, "응답에 값이 없으면 지어내지 않는다"); assert.equal(blind.ended.result?.checked, false);
    const service = read("lib/agent/remote/service.ts");
    assert.match(service, /cleanApprovalPairs\(state\.result\.entered\)/); assert.match(service, /cleanResultUrl\(state\.result\.url\)/); assert.match(service, /state\.result\.checked === true/);
    assert.equal(cleanResultUrl("https://httpbin.org/post"), "https://httpbin.org/post"); assert.equal(cleanResultUrl("https://a.example/x?phone=010"), undefined); assert.equal(cleanResultUrl("javascript:alert(1)"), undefined);
    // 화면 — 코드 칸(표 codeChip — 12-25-c 픽셀)
    const C = M.codeChip, chip = lower(block(read("app/plan/talk/talk.module.css").replace(/\/\*[\s\S]*?\*\//g, ""), ".ai code"));
    for (const want of [`background: ${lower(C.background)}`, `border-radius: ${C.radius}`, `line-height: ${C.height}px`, `padding: 0 ${C.padX}px`, `font-size: ${C.fontSize}px`]) assert.ok(chip.includes(want), `코드 칸 ${want} — ${chip}`);
    assert.match(chip, new RegExp(`font-family:[^;]*${C.fontFamily}`));
  });

  await rule("11) 사장님 결정(2026-12-05 '제출은 AI가 직접 눌러, 결제만 손님이') — 승인한 그 제출 · 그 값일 때만 엔진이 누른다, 돈 · 본인확인은 늘 손님 손으로", async () => {
    const { approvedPressTier, pressTier } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    for (const label of ["제출하기", "신청하기", "문의 보내기", "접수하기"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "press", `승인한 제출형 버튼은 엔진이 — ${label}`);
    for (const [label, reason] of [["결제하기", "payment"], ["Submit order", "submit"], ["결제하고 제출", "payment"], ["결제하고 제출", "submit"], ["주문하기", "submit"], ["구독 신청", "submit"], ["Pay now", "payment"], ["Checkout and submit", "submit"], ["송금 신청", "submit"], ["이체", "submit"], ["본인인증 후 제출", "submit"], ["인증번호 확인 후 신청", "submit"], ["인증하고 신청", "login"], ["로그인", "login"]] as const) assert.equal(approvedPressTier(el(label), reason, "https://shop.example/"), "hand", `돈 · 본인확인 · 섞인 버튼은 손님이 — ${label}`);
    assert.equal(approvedPressTier(null, "submit", "https://shop.example/"), "hand", "어떤 버튼인지 모르면 손님이");
    // 엔진: 승인한 제출은 엔진이 누르고 AI 한 줄 표시(self) · 넘겨받기 카드 없음
    const approved = await approvedRun(filledWeb("제출하기", ECHO), "제출하기");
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
    const changedWeb = filledWeb("제출하기", ECHO);
    const changed = await approvedRun(changedWeb, "제출하기", () => changedWeb.values.set(`${FORM}|예약자`, "바뀐 이름"));
    assert.ok(!changed.pressed, "승인한 뒤 값이 바뀌면 누르지 않는다");
    assert.equal(changed.ended.result?.entered, undefined, "누르지 않았으니 결과에 승인한 값도 없다");
    // 결제 · 섞인 버튼은 승인해도 늘 화면을 손님에게 넘긴다
    for (const label of ["결제하기", "결제하고 제출"]) {
      const paid = await approvedRun(filledWeb(label), label);
      assert.ok(!paid.pressed, `결제는 승인해도 엔진이 누르지 않는다 — ${label}`); assert.ok(!paid.paused.request?.self, "self 없음");
      assert.ok(paid.ended.request?.kind === "browser" || paid.ended.requests?.some((item) => item.kind === "browser"), `화면을 손님에게 넘긴다 — ${label}`);
    }
    // 가드 설명 — 왜 엔진이 누르는지 · 돈은 손님 손으로만
    const guard = read("lib/agent/run/guard.ts");
    assert.match(guard, /손님이 카드에서 값을 보고 \[제출\]을 눌렀으므로/); assert.match(guard, /돈은 손님 손으로만/);
    // 승인 카드 없이 자동으로 누르는 길(연결 auto · 낮은 단계)은 예전 표(pressTier) — 최종 제출은 그 길로 눌리지 않는다
    assert.match(guard, /conn\.mode === "auto" && pressTier\(el, reason, url\) === "press"/);
    assert.match(guard, /export function pressTier[^{]*\{\s*return classifyPress\(/, "카드 없이 누르는 길도 같은 분류 함수");
    assert.match(guard, /export function approvedPressTier[^{]*\{\s*return classifyPress\(/, "카드 길도 같은 분류 함수");
    assert.equal(pressTier(el("제출하기"), "submit", "https://shop.example/"), "hand", "카드 없이 누르는 표에서 최종 제출은 여전히 손님 차례");
  });

  await rule("12) 독립 대조 6가지 — 허용 목록 구조 · 모든 칸 지문 · 요약 저장에 값 없음 · 결과 말 · 점 셋 36 · 답한 썸네일", async () => {
    const { approvedPressTier } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    // 1) 허용 목록(제출형 낱말) AND 막는 낱말(돈 · 지우기 · 본인확인 · 예약 · 구독)이 하나도 없을 때만 press — 그 밖은 모두 hand
    for (const label of ["Send money", "Transfer", "이체 신청", "송금 보내기", "계정 삭제", "Delete my account", "회원 정보 삭제", "탈퇴 신청", "정기 후원 신청", "충전 신청", "기부 신청", "Donate", "Top up", "Book now", "Reserve", "예약 확정", "예약 문의 보내기", "실명 확인 후 신청", "본인 확인 후 제출", "Subscribe", "정기 결제 등록", "구독 신청", "Verify and submit", "확인", "다음", "저장", "동의하고 계속", "Continue", "", "등록하기", "Submit application", "Register"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "hand", `엔진이 누르면 안 된다 — '${label}'`);
    for (const label of ["제출", "제출하기", "Submit", "신청하기", "접수하기", "문의 보내기", "Send", "Apply"]) assert.equal(approvedPressTier(el(label), "submit", "https://shop.example/"), "press", `제출형 — '${label}'`);
    // 2) 모든 칸 지문 — 승인 직전 모든 칸(input · select · radio · checkbox · textarea, 개수 · 길이 제한 없음)의 해시. 누르기 직전 다르면 누르지 않고 손님에게 넘긴다. 값 자체는 남기지 않는다
    const { formFingerprint } = await import("../lib/agent/run/approval");
    const field = (label: string, value: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind: "input", value, rect: { x: 0, y: 0, w: 1, h: 1 }, ...extra });
    const base = [field("이름", "가".repeat(300)), field("동의", "", { inputType: "checkbox", checked: true }), field("연락처", "010-0000-0000", { inputType: "tel" }), ...Array.from({ length: 12 }, (_, i) => field(`칸${i}`, `값${i}`))];
    const print = formFingerprint(base);
    assert.equal(typeof print, "string"); assert.ok(!print.includes("010") && !print.includes("가가"), "지문에 값이 보이지 않는다");
    assert.equal(formFingerprint(base.map((item) => ({ ...item }))), print, "같은 칸이면 같은 지문");
    for (const [what, changed] of [["300자 칸 끝 글자", base.map((item) => (item.label === "이름" ? { ...item, value: `${"가".repeat(299)}나` } : item))], ["체크 칸", base.map((item) => (item.label === "동의" ? { ...item, checked: false } : item))], ["전화 모양 칸", base.map((item) => (item.label === "연락처" ? { ...item, value: "010-1111-2222" } : item))], ["13번째 칸", base.map((item) => (item.label === "칸11" ? { ...item, value: "바뀜" } : item))]] as const) assert.notEqual(formFingerprint(changed as ScreenElement[]), print, `바뀌면 지문이 다르다 — ${what}`);
    // 엔진: 카드에 안 보이는 칸(연락처)이 승인 뒤 바뀌면 누르지 않고 화면을 넘긴다
    const hidden = filledWeb("제출하기", ECHO);
    const moved = await approvedRun(hidden, "제출하기", () => hidden.values.set(`${FORM}|연락처`, "010-9999-9999"));
    assert.ok(!moved.pressed, "카드에 안 보이는 칸이 바뀌어도 누르지 않는다");
    assert.ok(moved.ended.request?.kind === "browser" || moved.ended.requests?.some((item) => item.kind === "browser"), "손님에게 화면을 넘긴다");
    assertNoSecrets(moved.ended, ["010-9999-9999", ...SECRET_VALUES], "지문 · 값이 상태에 남지 않는다");
    // 3) 서버 브라우저 일 요약 저장(core.ts kept → summaries.put)에도 승인한 값(result.entered)이 없다 — 기기 브라우저만이 아니라 모든 일
    const core = read("scripts/agent-runner/remote/core.ts"), keptBody = core.slice(core.indexOf("private kept("), core.indexOf("private stored("));
    assert.ok(keptBody.includes("entered") && keptBody.includes("pairs") && !keptBody.includes("live.device"), "모든 일에서 result.entered · requests[].pairs 를 뺀다(기기 여부와 상관없이)");
    // 4) 결과 말 — 접수 번호 같은 결과 값과 엔진 요약을 잃지 않는다 · '제출 완료했어요!'는 응답이 확인될 때만 · stepApproved 실패면 승인 값을 지운다
    const { workReport } = await import("../lib/talk/report");
    const receipt = workReport({ status: "done", result: { summary: "신청서를 냈어요.", label: "접수 번호", value: "A-1234", url: "https://shop.example/done", verb: "제출", entered: [{ name: "who", value: "테스트 손님" }], checked: true }, ended: null, goal: "x" })!;
    assert.ok(receipt.say.includes("접수 번호") && receipt.say.includes("A-1234"), `결과 값(접수 번호)이 말에 남는다 — ${receipt.say}`);
    assert.ok(receipt.state.includes("신청서를 냈어요."), "엔진 요약이 자료에 남는다");
    const unsure = workReport({ status: "done", result: { summary: "냈어요.", url: "https://shop.example/done", verb: "제출", checked: false }, ended: null, goal: "x" })!;
    assert.ok(!/완료|그대로|확인됐/.test(unsure.say), `응답으로 확인 못 하면 '완료'라고 하지 않는다 — ${unsure.say}`);
    assert.equal(entry("doc10/12-25/result.unconfirmedFirst").unmeasured, true, "조심스러운 첫마디는 실측 없음");
    const runner = read("lib/agent/run/runner.ts"), stepBody = runner.slice(runner.indexOf("private async stepApproved("), runner.indexOf("private async stepApproved(") + 2600);
    assert.match(stepBody, /if \(!done\) \{ this\.approvedEcho = null;/, "단계 승인 걸음을 못 했으면 승인 값을 지운다");
    // 점 셋 말풍선 — 승인 뒤 점 셋은 실측 높이(12-25-b)
    const css = read("app/plan/talk/talk.module.css");
    assert.ok(css.includes(`.typing[data-talk-after-yes] { height: ${mv("doc10/12-25/dots.height")}px; }`), "승인 뒤 점 셋 높이");
    // 답한 카드의 썸네일 — 12-25-a · b · c 썸네일 안 밝기 233 · 228 · 231 로 같다 = 흐리지 않고 그대로
    assert.equal(mv("doc10/12-25/thumbnail.afterTap"), "답한 뒤에도 그대로");
    assert.ok(!/blur\(/.test(cardCss) && !/thumb-blurred/.test(cardCode), "썸네일을 흐리게 하지 않는다");
  });

  await rule("13) 두 번째 대조 — 낱말 정규화 허용 목록(60개+) · 카드 없는 길도 같은 분류 · 결과 말은 요약 먼저 · 지문은 값 전체 · 요약 저장에 pairs 없음", async () => {
    const { approvedPressTier, pressTier, checkAction } = await import("../lib/agent/run/guard");
    const el = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 10, h: 10 } });
    const URL_ = "https://shop.example/";
    // 1) 버튼 글을 정규화(소문자 · 띄어쓰기 · 문장부호 지움) → 제출 동사를 뺀 나머지가 비었거나 안전한 명사(문의 · 의견 · 메시지 · 양식 · 질문 · 상담 · 서류 · form · message · inquiry · feedback · question)뿐일 때만 press
    const HAND = ["카드 등록", "계좌 등록", "환불 신청", "보험 가입 신청", "Apply for loan", "신용카드 발급 신청", "통장 개설 신청", "적금 가입 신청", "청약 신청", "투자 신청", "Send code", "Send gift", "선물 보내기", "Submit bid", "입찰 제출", "계약 신청", "Close my account submit", "Register", "가입", "등록", "Sign up", "등록하기", "가입 신청", "회원가입 신청", "Submit application", "Submit order", "Submit payment", "Apply now", "Send money", "Transfer", "이체 신청", "송금 보내기", "계정 삭제", "Delete my account", "회원 정보 삭제", "탈퇴 신청", "정기 후원 신청", "충전 신청", "기부 신청", "Donate", "Top up", "Book now", "Reserve", "예약 확정", "예약 문의 보내기", "실명 확인 후 신청", "본인 확인 후 제출", "Subscribe", "정기 결제 등록", "구독 신청", "Verify and submit", "확인", "다음", "저장", "동의하고 계속", "Continue", "", "후원금 보내기", "인증번호 전송", "유료 예약 확정", "Send verification code", "결제하고 제출", "Submit & pay", "대출 신청", "Send invoice", "견적 보내기", "Resend", "Submit vote", "신청서 제출 및 결제", "제출 (유료)", "주문 접수", "Send 10,000원"];
    assert.ok(HAND.length >= 60, `시험 사례 ${HAND.length}개 — 60개 이상`);
    for (const label of HAND) assert.equal(approvedPressTier(el(label), "submit", URL_), "hand", `승인해도 손님이 — '${label}'`);
    const PRESS = ["제출", "제출하기", "Submit", "신청하기", "접수하기", "문의 보내기", "Send", "Apply", "의견 보내기", "메시지 전송", "질문 제출", "상담 신청", "서류 제출", "Send message", "Submit form", "Send inquiry", "Submit feedback", "양식 제출", "문의 접수", "SUBMIT!", "Send  question"];
    for (const label of PRESS) assert.equal(approvedPressTier(el(label), "submit", URL_), "press", `제출형 · 안전한 명사 — '${label}'`);
    // 2) 카드 없이 누르는 길(max_auto · 연결 '알아서')도 같은 분류 — 돈 · 송금 · 본인확인 · 예약 · 약관 동의는 어느 단계에서도 손님
    for (const label of ["Send money", "후원금 보내기", "인증번호 전송", "Send code", "유료 예약 확정", "Book now", "동의하고 계속", "예약하기", "Reserve", "Send gift", "전체 동의", "Agree"]) assert.equal(pressTier(el(label), "submit", URL_), "hand", `카드 없이 누르지 않는다 — '${label}'`);
    for (const label of ["보내기", "메시지 보내기", "Send", "문의 보내기"]) assert.equal(pressTier(el(label), "submit", URL_), "press", `카드 없이 눌러도 되는 보내기 — '${label}'`);
    for (const label of ["Send money", "후원금 보내기", "인증번호 전송", "Send code", "유료 예약 확정", "Book now", "동의하고 계속"]) {
      const button: ScreenElement = { ...el(label), rect: { x: 0, y: 0, w: 100, h: 40 } };
      const verdict = checkAction({ kind: "click", x: 10, y: 10 }, { observation: { url: URL_, title: "", text: "", elements: [button] }, allow: ["shop.example"], allowedTexts: [], autonomy: "max_auto" } as never);
      assert.notEqual(verdict.verdict, "allow", `max_auto 에서도 카드 없이 누르지 않는다 — '${label}'`);
    }
    // 5) 승인 값(echo)은 엔진이 승인한 제출 버튼을 누른 바로 그 결과에만 — 단계 승인(ask_all) · 누른 뒤 다른 걸음이 있으면 엔진의 요약이 먼저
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
    const later = filledWeb("제출하기", ECHO); let m = 0;
    const afterRun = new AgentRun({ id: "run-after", task: { goal: "x", start: SHOP }, vault: FULL_VAULT, driver: later, stepDelayMs: 0, sleep: async () => {},
      brain: { wantsScreenshot: false, async next() { m += 1; return (m === 1 ? { kind: "click", ...later.spot("제출하기") } : m < 3 ? { kind: "navigate", url: SHOP } : { kind: "done", summary: HOURS }) as AgentAction; } } });
    const asked2 = await afterRun.start(); await afterRun.answer(asked2.request!.id, { action: "approve" });
    for (let tries = 0; tries < 50 && afterRun.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(afterRun.state.result?.verb, undefined, "누른 뒤 다른 걸음을 했으면 승인 값 결과가 아니다");
    assert.equal(afterRun.state.result?.summary, HOURS);
    const both = workReport({ status: "done", result: { summary: HOURS, url: "https://shop.example/done", verb: "제출", entered: [{ name: "who", value: "테스트 손님" }], checked: true }, ended: null, goal: "x" })!;
    assert.ok(both.say.includes(HOURS), `승인 값 결과에도 엔진 요약이 들어간다 — ${both.say}`);
    // 6) 점 셋 높이 메모가 코드와 맞는다
    assert.ok(!/33을 쓰고|기록만/.test(String(entry("doc10/12-25/dots.height").source?.note ?? "")), "점 셋 36 메모가 코드(36을 씀)와 맞는다");
    // 7) 요약 저장 · 메모리
    const core = read("scripts/agent-runner/remote/core.ts");
    assert.match(core, /setTimeout\(\(\) => this\.echoes\.delete\(id\), ECHO_TTL_MS\)/, "승인 값 메모리는 5분 뒤 정말 지운다(타이머)");
    // 지문 — 값을 자르지 않고 전체를, 숨은 칸(type=hidden) · 화면 아래 칸까지. 화면 안에서 해시만 만들어 돌려준다
    const { FORM_PRINT_SCRIPT } = await import("../lib/agent/run/read-script");
    const vm = await import("node:vm");
    const long = "가".repeat(1500);
    const fakeField = (tag: string, type: string, name: string, value: string, checked = false) => ({ tagName: tag, type, name, id: "", value, checked, selectedIndex: -1 });
    const doc = (fields: unknown[]) => ({ document: { querySelectorAll: () => fields } });
    const pageFields = () => [fakeField("INPUT", "text", "memo", long), fakeField("INPUT", "hidden", "price", "1000"), fakeField("INPUT", "checkbox", "agree", "on", true), fakeField("TEXTAREA", "textarea", "note", "x"), fakeField("INPUT", "submit", "go", "제출")];
    const printOf = (fields: unknown[]) => String(vm.runInNewContext(FORM_PRINT_SCRIPT, doc(fields)));
    const p0 = printOf(pageFields());
    assert.ok(!p0.includes("가가") && !p0.includes("1000"), "지문에 값이 없다");
    assert.equal(printOf(pageFields()), p0, "같은 칸이면 같은 지문");
    const edit = (i: number, patch: object) => pageFields().map((field, j) => (j === i ? { ...field, ...patch } : field));
    assert.notEqual(printOf(edit(0, { value: `${"가".repeat(1499)}나` })), p0, "1500자 칸의 마지막 글자만 바뀌어도 다르다");
    assert.notEqual(printOf(edit(1, { value: "9000" })), p0, "숨은 칸(type=hidden)이 바뀌어도 다르다");
    assert.notEqual(printOf(edit(2, { checked: false })), p0, "체크 칸");
    assert.equal(printOf(edit(4, { value: "보내기" })), p0, "버튼의 글은 칸 값이 아니다");
    const { formFingerprint } = await import("../lib/agent/run/approval");
    const field = (label: string, value: string): ScreenElement => ({ label, kind: "input", value, rect: { x: 0, y: 0, w: 1, h: 1 } });
    assert.notEqual(formFingerprint([field("메모", long)]), formFingerprint([field("메모", `${"가".repeat(1499)}나`)]), "엔진 쪽 지문도 값 전체");
    const runner = read("lib/agent/run/runner.ts");
    assert.match(runner, /driver\.formPrint/, "엔진은 브라우저 안에서 만든 지문(값 전체 · 숨은 칸 · 화면 아래 칸)을 먼저 쓴다");
    assert.match(read("scripts/agent-runner/local-chrome-driver.ts"), /FORM_PRINT_SCRIPT/, "서버 브라우저가 지문 스크립트를 돈다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\napproval-card: 승인 카드 실측 규칙 13개 통과");
}
void main();
