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
function filledWeb(button = "제출하기") {
  const web = new FakeWeb({ [FORM]: { text: "예약 신청서", elements: [
    { label: "예약자", kind: "input", inputType: "text" },
    { label: "인원", kind: "input", inputType: "text" },
    { label: "비밀번호", kind: "input", inputType: "password" },
    { label: "인증번호", kind: "input", inputType: "text" },
    { label: "연락처", kind: "input", inputType: "tel" },
    { label: "메모", kind: "textarea" },
    { label: button, to: `${SHOP}done?no=1` },
  ] }, [`${SHOP}done?no=1`]: { text: "접수됨" } });
  web.at = FORM;
  for (const [label, value] of [["예약자", "테스트 손님"], ["인원", "2명"], ["비밀번호", "Secret-pass1!"], ["인증번호", "123456"], ["연락처", "010-0000-0000"], ["메모", "4111 1111 1111 1111"]]) web.values.set(`${FORM}|${label}`, value);
  return web;
}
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
    const expect: Array<[string, string, string?]> = [["제출하기", "제출"], ["예약 문의 보내기", "보내기"], ["Submit order", "제출"], ["결제하기", "결제"], ["예약하기", "예약"], ["삭제", "삭제"], ["회원 가입하기", "가입"], ["다음", "제출", "submit"], ["", "결제", "payment"], ["???", "진행"]];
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
    assert.match(yesDone, /background:\s*#7a7a7a/i); assert.match(yesDone, /color:\s*#f9f9f9/i);
    assert.match(block(cardCss, ".card .buttons .no[data-chosen]"), /background:\s*#f9f9f9/i, "고른 [취소]는 #F9F9F9");
    assert.match(block(cardCss, ".card .buttons .no[data-chosen]"), /color:\s*#e88789/i, "고른 [취소]는 옅은 빨강 #E88789");
    // app/globals.css 의 'button:disabled { opacity: .46 !important }' 를 이겨야 한다 — !important 없이는 #7A7A7A 가 #BCBCBC 로 보인다(미리보기에서 겪음)
    assert.match(block(cardCss, ".card .buttons button:disabled"), /opacity:\s*1 !important/, "못 누르는 단추도 흐리게 하지 않는다");
    assert.equal(approvalSaid("제출", "decline"), "제출하지 말고 취소해 주세요.", "실측 글 그대로");
    assert.equal(approvalSaid("보내기", "decline"), "보내지 말고 취소해 주세요.");
    assert.equal(approvalSaid("제출", "approve"), "제출해 주세요.");
    assert.deepEqual(approvalStatusPair("제출"), { name: "상태", value: "제출 전 대기 중 (아직 제출하지 않았어요)" }, "상태 줄 — 실측 글 그대로");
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
    assert.equal(workTitle("예약 문의 보내기", goal), "예약 문의 보내기");
    for (const bad of [goal, "예약 문의 보내 줘", "예약 문의 보내 주세요", "예약할까요?", "가", "예약 문의를 대신 보내 드리는 아주 긴 일 이름입니다"]) assert.equal(workTitle(bad, goal), null, `받지 않는다: ${bad}`);
    const events: TalkEvent[] = [];
    const ctx = { ownerHash: "owner", planId: null, said: [goal], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), turn: { say: [], question: "", cards: 0 },
      work: { start: async () => ({ ok: true, runId: "run-0123456789abcdef0123" }), pending: async () => null, answer: async () => true } } as unknown as TalkToolContext;
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", title: "예약 문의 보내기", emoji: "📅", start_url: "https://shop.example/" }, "call-1");
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", start_url: "https://shop.example/" }, "call-2");
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", title: goal, emoji: "abc", start_url: "https://shop.example/" }, "call-3");
    const made = events.flatMap((event) => (event.type === "card" ? [event.card as { title: string; emoji?: string }] : []));
    assert.deepEqual(made.map((card) => [card.title, card.emoji ?? ""]), [["예약 문의 보내기", "📅"], ["맡긴 일", ""], ["맡긴 일", ""]], "AI 가 지은 이름 + 이모지, 없거나 손님 문장이면 '맡긴 일'(손님 문장을 제목으로 쓰지 않는다)");
    for (const ok of ["📝", "✉️", "📅", "👍🏽", "🧑‍🍳"]) assert.equal(cleanApprovalEmoji(ok), ok, `이모지: ${ok}`);
    for (const bad of ["abc", "📝📝", "예약", "", "📝 예약"]) assert.equal(cleanApprovalEmoji(bad), undefined, `이모지 아님: ${bad}`);
    assert.equal(approvalSite("https://shop.example/"), "shop.example"); assert.equal(approvalSite("chrome://settings"), ""); assert.equal(approvalSite("https://httpbin.org/forms/post"), "httpbin.org/forms/post", "실측 예와 같은 모양");
  });

  await rule("8) 답한 단추 색은 고른 쪽이 아니라 단추 역할로 정한다 — 실행 = #7A7A7A · #F9F9F9, [취소] = 골랐으면 #F9F9F9 · #E88789 / 안 골랐으면 흰 바탕 · #DB1A1D", () => {
    const yes = block(cardCss, ".card .buttons .yes:disabled"), noKept = block(cardCss, ".card .buttons .no:disabled"), noChosen = block(cardCss, ".card .buttons .no[data-chosen]");
    assert.match(yes, /background:\s*#7a7a7a/i, "실행 단추는 답한 뒤 늘 #7A7A7A(고른 '✓ 제출'도 · 안 고른 것도)"); assert.match(yes, /color:\s*#f9f9f9/i);
    assert.match(noKept, /background:\s*#ffffff/i, "안 고른 [취소]는 흰 바탕(실측 12-25-b)"); assert.match(noKept, /color:\s*#db1a1d/i, "안 고른 [취소]는 빨간 글 그대로");
    assert.match(noChosen, /background:\s*#f9f9f9/i); assert.match(noChosen, /color:\s*#e88789/i);
    // 고른 쪽 · 안 고른 쪽으로 색을 나누는 규칙이 다시 생기지 않는다(그러면 실행을 골랐을 때 흰 바탕이 된다 — 실측과 반대)
    assert.ok(!/\.card \.buttons button(:disabled)?(:not\(\[data-chosen\]\)|\[data-chosen\])\s*\{/.test(cardCss), "색은 .yes · .no 역할마다");
    assert.ok(!/\.card \.buttons \.yes\[data-chosen\]\s*\{/.test(cardCss), "실행 단추는 골라도 따로 칠하지 않는다");
    assert.ok(cardCss.indexOf(".card .buttons .no[data-chosen]") > cardCss.indexOf(".card .buttons .no:disabled"), "고른 [취소] 규칙이 뒤에 와서 이긴다");
  });

  await rule("9) 승인 뒤 흐름 — 손님 말 · AI 한 줄(0원) · 점 셋 + 생각 중 · 결과 말풍선 하나(코드 칸 · 브라우저 닫음)", async () => {
    const { approvalAck } = await import("../lib/agent/run/approval");
    // 손님 말 — 입력한 값이 있으면 실측 글 그대로, 없으면 예전 그대로
    assert.equal(approvalSaid("제출", "approve", true), "입력한 내용 그대로 제출해 주세요.", "실측 12-25 글 그대로");
    assert.equal(approvalSaid("보내기", "approve", true), "입력한 내용 그대로 보내 주세요.");
    assert.equal(approvalSaid("제출", "approve"), "제출해 주세요."); assert.equal(approvalSaid("제출", "decline", true), "제출하지 말고 취소해 주세요.", "거절은 입력 여부와 상관없다");
    // AI 한 줄 — 동사마다 '네, 바로 ○○할게요!'
    assert.equal(approvalAck("제출"), "네, 바로 제출할게요!", "실측 12-25 글 그대로");
    assert.equal(approvalAck("보내기"), "네, 바로 보낼게요!"); assert.equal(approvalAck("걸기"), "네, 바로 걸게요!"); assert.equal(approvalAck("열기"), "네, 바로 열게요!");
    for (const verb of ["제출", "결제", "주문", "구매", "예약", "신청", "가입", "등록", "보내기", "삭제", "탈퇴", "동의", "저장", "로그인", "확인", "열기", "누르기", "채우기", "걸기", "진행", "모름"]) assert.match(approvalAck(verb), /^네, 바로 [가-힣]+게요!$/, `한 줄 모양 — ${verb}`);
    // 대화 화면 — 실행을 골랐고 엔진이 직접 누를 때(self)만 AI 한 줄. AI 에게 보내지 않는다(줄 세우지 않음). 거절에는 없다(실측 12-9)
    const start = talk.indexOf("const approved = useCallback("), end = talk.indexOf("}, [update]);", start), body = talk.slice(start, end);
    assert.match(body, /approvalSaid\(card\.verb, card\.chosen, Boolean\(card\.self && card\.pairs\?\.length\)\)/, "엔진이 입력한 값을 그대로 낼 때만 '입력한 내용 그대로'(화면을 넘기는 카드 · 전화 카드는 예전 말)");
    assert.match(body, /card\.chosen === "approve" && card\.self/, "AI 한 줄은 실행 + 엔진이 직접 누를 때만");
    assert.match(body, /approvalAck\(card\.verb\)/); assert.ok(!/queue\.current|pump\(|send\(/.test(body), "AI 를 부르지 않는다");
    // 점 셋 + 머리줄 '생각 중…' — 그 한 줄이 마지막 말이고 일이 아직 돌고 있는 동안만
    assert.match(talk, /data-talk-after-yes/, "AI 한 줄 아래 점 셋 말풍선");
    assert.match(talk, /afterYes \? STATUS_WORDS\.thinking/, "그동안 머리줄은 '생각 중…'");
    // 엔진 — 직접 누르는 승인 카드에 self, 끝날 때 결과 주소 · 승인한 값 · 동사를 결과에 싣는다. 오늘창업 서버가 다시 거른다
    const runner = read("lib/agent/run/runner.ts"), service = read("lib/agent/remote/service.ts"), requests = read("lib/agent/run/requests.ts");
    assert.match(runner, /self: true/, "엔진이 직접 누르는 승인 카드 표시"); assert.match(runner, /url: approvalSite\(observation\.url\)/, "결과 주소 = 호스트 + 경로만");
    assert.match(requests, /input\.self === true/, "오늘창업 서버는 self 를 참 · 거짓으로만 넘긴다");
    assert.match(service, /cleanApprovalPairs\(state\.result\.entered\)/); assert.match(service, /cleanApprovalSite\(state\.result\.url\)/);
    // 엔진을 가짜 웹으로 — 승인하면 엔진이 그 버튼을 누르고, 결과에 주소 · 승인한 값이 실린다(민감한 값은 없다)
    // '제출'처럼 최종 버튼은 엔진이 누르지 않고 화면을 넘긴다(안전 규칙 — guard.ts pressTier) — 그때는 self 가 없다(AI 한 줄 · 점 셋도 없다)
    const handWeb = filledWeb();
    const handRun = await new AgentRun({ id: "run-hand", task: { goal: "예약 신청서를 내 줘", start: SHOP }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return { kind: "click", ...handWeb.spot("제출하기") } as AgentAction; } }, driver: handWeb, stepDelayMs: 0, sleep: async () => {} }).start();
    assert.equal(handRun.request?.kind, "approve"); assert.ok(!handRun.request?.self, "화면을 넘기는 승인 카드에는 self 가 없다");
    const web = filledWeb("예약 문의 보내기");
    let n = 0;
    const brain: Brain = { wantsScreenshot: false, async next() { n += 1; return (n === 1 ? { kind: "click", ...web.spot("예약 문의 보내기") } : { kind: "done", summary: "예약 문의를 보냈어요." }) as AgentAction; } };
    const run = new AgentRun({ id: "run-after", task: { goal: "예약 문의를 보내 줘", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {} });
    const paused = await run.start();
    assert.equal(paused.request?.kind, "approve"); assert.equal(paused.request?.self, true, "엔진이 직접 누르는 승인 카드");
    await run.answer(paused.request!.id, { action: "approve" });
    for (let tries = 0; tries < 50 && run.state.status === "running"; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
    const ended = run.state;
    assert.equal(ended.status, "done", `끝난다 — ${ended.status} ${ended.ended ?? ""}`);
    assert.equal(ended.result?.url, "shop.example/done", "결과 주소(물음표 뒤 없음)");
    assert.deepEqual(ended.result?.entered, [{ name: "예약자", value: "테스트 손님" }, { name: "인원", value: "2명" }], "승인한 값");
    assert.equal(ended.result?.verb, "보내기");
    assertNoSecrets(ended, SECRET_VALUES, "결과에도 민감한 값이 없다");
    // 결과 차례 — 실측 결과 말풍선 모양을 자료 · 덧말로
    const { workReport } = await import("../lib/talk/report");
    const report = workReport({ status: "done", result: { summary: "주문 폼을 제출했어요.", url: "httpbin.org/post", verb: "제출", entered: [{ name: "custname", value: "Test" }, { name: "size", value: "medium (중간)" }] }, ended: null, goal: "시험 양식 제출" })!;
    assert.match(report.state, /결과 주소: httpbin\.org\/post/); assert.match(report.state, /입력한 값: custname=Test · size=medium \(중간\)/); assert.match(report.state, /브라우저: 닫음/);
    assert.match(report.state, /`backticks`/, "이 차례만 결과 주소 · 값을 코드 칸으로");
    assert.equal(report.card, undefined, "결과 카드 · 영수증 · 끝 카드가 없다");
    assert.equal(report.say, "제출 완료했어요. 결과 주소 `httpbin.org/post` 에 입력한 값이 그대로 들어갔어요.\n`Test` · `medium (중간)` 확인했고, 브라우저는 닫아 두었어요.", "AI 가 말하지 않아도 같은 모양의 한 말풍선");
    const { talkBubbles } = await import("../lib/talk/stream-events");
    assert.equal(talkBubbles(report.say, undefined).length, 1, "결과는 말풍선 하나(실측 12-25-c — 결과 카드 · 둘째 말풍선 없음)");
    assert.match(report.state, /ONE message bubble/, "AI 에게도 말풍선 하나로");
    const plainDone = workReport({ status: "done", result: { summary: "날씨를 읽었어요." }, ended: null, goal: "x" })!;
    assert.ok(!/`|브라우저: 닫음/.test(plainDone.state + plainDone.say), "승인한 값이 없는 일은 예전 그대로");
    // 화면 — 말풍선 안 `코드` 는 회색 코드 칸(고정폭)
    const { codePieces } = await import("../lib/talk/reply-style");
    assert.deepEqual(codePieces("주소 `httpbin.org/post` 확인"), [{ text: "주소 " }, { text: "httpbin.org/post", code: true }, { text: " 확인" }]);
    assert.deepEqual(codePieces("짝이 안 맞는 `글"), [{ text: "짝이 안 맞는 `글" }]);
    assert.match(talk, /codePieces\(/, "AI 말풍선이 코드 칸을 그린다");
    const talkCss = read("app/plan/talk/talk.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const chip = block(talkCss, ".ai code");
    assert.match(chip, /font-family:[^;]*monospace/, "고정폭 글꼴"); assert.match(chip, /background:\s*#/, "회색 칸");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\napproval-card: 승인 카드 실측 규칙 9개 통과");
}
void main();
