import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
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
import { tl } from "../lib/look/toss.mjs";

/*
 * 승인 카드 규칙 — 참고 앱 화면을 재서 만든 명세(저장소 밖 명세 09 「승인 카드 실측 2026-12-04」)를 PR 마다 지킨다.
 * 2026-12-04 사장님: "임의로 만든 디자인이잖아" · "추측으로 구현하면 절대 안 돼" — 실측에 있는 것만, 그리고 그 모양이 다시 어긋나지 않게.
 *   1) 상태 알약('답 기다리는 중') · '화면 보기' 글자 단추 · 파란 테두리가 없다
 *   2) 실행 단추는 오른쪽 · #000 바탕 #FFF 글자 굵게 · 동사 한 단어, 거절 단추는 왼쪽 · #F4F4F4 바탕 #DB1A1D 글자 '취소' · 네모 44(누르는 자리 48 · 모서리는 2026-12-25 새 모양) · 반반 · 사이 8
 *      (숫자는 명세 §5-1 픽셀로 다시 잰 값. 실제 계산된 값은 scripts/ui-rules.mjs ⑪ 이 /dev/talk-cards 에서 getComputedStyle 로 견준다)
 *   3) 질문은 카드 안이 아니라 카드 다음 말풍선(대화의 AI 답 모양)
 *   4) 답한 뒤: 두 단추 모두 못 누름 · 고른 쪽 ✓ · 카드 회색 · 손님 말풍선 자동 추가(실측 글: "제출하지 말고 취소해 주세요.") — 그 말은 AI 에게 보내지 않는다
 *   5) 375px 에서 넘치지 않는다(줄어드는 칸 · 줄바꿈 · 단추 글 줄임). 실제 화면은 scripts/talk-preview/general-shots.ts 가 375px 로 잰다
 *   6) 비밀번호 · 인증번호 · 카드 · 주민등록번호 · 생년월일 · 전화 같은 값은 이름–값 목록에 절대 보이지 않는다(엔진 · 오늘창업 서버 · 화면 · 이 기기 기록 네 겹)
 *   7) 카드 제목은 AI 가 지은 '하려는 일의 이름'(짧은 명사구) + 이모지 — 손님 원래 문장이 아니다(도구 입력 title · emoji)
 * 크롬 없이 소스 · 순수 함수 · 가짜 웹(실제 AI · 실제 사이트 0원)으로 본다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => lightCss(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
/** 주석을 뺀 코드 — 설명 글에 쓴 낱말로 규칙이 속지 않게 */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
/** CSS 한 규칙의 몸통(선택자가 정확히 같은 첫 규칙) */
const block = (css: string, selector: string) => { const at = css.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`)); assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`); const open = css.indexOf("{", at), close = css.indexOf("}", open); return css.slice(open + 1, close); };

const cardTsx = read("components/agent-approval-card.tsx"), cardCode = code(cardTsx), cardCss = read("components/agent-approval-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const runCard = read("components/agent-run-card.tsx"), runCss = read("components/agent-run-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const talk = read("app/plan/talk/Talk.tsx"), cards = read("app/plan/talk/TalkCards.tsx"), remote = read("components/agent-remote.tsx");

const SHOP = "https://shop.example/", FORM = `${SHOP}form?ref=abc123&phone=01012345678#top`;
/** 칸이 채워진 가짜 신청서 — 민감한 칸 · 값이 섞여 있다(누가 봐도 가짜 값) */
function filledWeb() {
  const web = new FakeWeb({ [FORM]: { text: "예약 신청서", elements: [
    { label: "예약자", kind: "input", inputType: "text" },
    { label: "인원", kind: "input", inputType: "text" },
    { label: "비밀번호", kind: "input", inputType: "password" },
    { label: "인증번호", kind: "input", inputType: "text" },
    { label: "연락처", kind: "input", inputType: "tel" },
    { label: "메모", kind: "textarea" },
    { label: "제출하기", to: `${SHOP}done` },
  ] }, [`${SHOP}done`]: { text: "접수됨" } });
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
    assert.match(card, /border:\s*var\(--tl-card-border, 0\)/, "카드 테는 대화 표 한 곳에서(파란 테두리 아님)");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    assert.ok(/background:\s*var\(--tl-card,/.test(card) && tl("--tl-card") === "#ffffff", "카드 흰 바탕(토스식 표 --tl-card)");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    assert.match(card, /border-radius:\s*var\(--tl-card-radius,/, "모서리 = 토스식 표 --tl-card-radius"); assert.match(card, /padding:\s*18px/, "안쪽 18");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    assert.ok(/box-shadow:\s*var\(--tl-card-shadow,/.test(card) && tl("--tl-card-shadow") === "none", "그림자 = 토스식 표 --tl-card-shadow(없음)");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    assert.match(card, /max-width:\s*var\(--tl-card-max,/, "너비 = 토스식 표 --tl-card-max");
    assert.ok(!/--app-(accent|primary)|blue|#2563eb|#3b82f6/i.test(cardCss), "파란 색(강조 · 주 색)을 쓰지 않는다");
    assert.ok(!/border(?!:\s*0)|box-shadow:\s*0 0 0/.test(block(runCss, ".approval")), "승인 차례의 감싸개에 테두리가 없다");
  });

  await rule("2) 실행 단추는 오른쪽 · 검정 · 흰 글자 굵게 · 동사 한 단어, 거절 단추는 왼쪽 · 옅은 회색 · 빨간 글자 '취소'", async () => {
    assert.ok(cardCode.indexOf('data-agent-answer="decline"') > 0 && cardCode.indexOf('data-agent-answer="decline"') < cardCode.indexOf('data-agent-answer="approve"'), "거절(취소)이 먼저(왼쪽), 실행이 나중(오른쪽)");
    assert.equal(APPROVAL_DECLINE, "취소");
    const row = block(cardCss, ".card .buttons");
    assert.match(row, /grid-template-columns:\s*1fr 1fr/, "반반"); assert.match(row, /gap:\s*8px/, "사이 8"); assert.match(row, /margin-top:\s*12px/, "위 12");
    const button = block(cardCss, ".card .buttons button");
    assert.match(button, /height:\s*44px/, "단추 높이 44(§5-1)"); assert.match(block(cardCss, ".card .buttons button::after"), /inset:\s*-2px 0/, "누르는 자리 48");
    assert.match(button, /opacity:\s*1/, "흐리게 하지 않는다"); assert.ok(button.includes(`border-radius: ${E.button.radius};`), "작은 모서리의 네모(새 모양)"); assert.match(button, /font-size:\s*17px/, "17");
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
    assert.deepEqual(state.request?.options?.map((item) => item.label), ["제출하기", "취소"], "단추 글 [제출하기, 취소] — 최종 제출도 승인하면 엔진이 누르는 단추라(사장님 결정 D4) 사이트 단추 이름 그대로(2026-12-06 실측)");
    assert.equal(state.request?.verb, "제출하기");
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
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    assert.match(block(cardCss, ".card[data-answered]"), /background:\s*var\(--tl-answered,/, "답한 카드는 토스식 표 --tl-answered");
    // 답한 단추 색(역할 × 고름 네 칸)은 실측 표에서 읽어 견준다 — scripts/rule-answered-card-cells.test.ts
    // app/globals.css 의 'button:disabled { opacity: .46 !important }' 를 이겨야 한다 — !important 없이는 #7A7A7A 가 #BCBCBC 로 보인다(미리보기에서 겪음)
    assert.match(block(cardCss, ".card .buttons button:disabled"), /opacity:\s*1 !important/, "못 누르는 단추도 흐리게 하지 않는다");
    // 되돌리기 어려운 단추 카드의 거절 = 브라우저를 닫는다(2026-12-06 실측 상황 2-다) · 단계 카드 · 전화는 그 걸음만 취소(2026-12-04 명세 09)
    assert.equal(approvalSaid("제출", "decline"), "제출하지 말고 브라우저를 닫아 주세요.");
    assert.equal(approvalSaid("보내기", "decline"), "보내지 말고 브라우저를 닫아 주세요.");
    assert.equal(approvalSaid("카트에 넣기", "decline"), "카트에 넣지 말고 브라우저를 닫아 주세요.", "사이트 단추 이름에서 말 모양");
    assert.equal(approvalSaid("채우기", "decline"), "채우지 말고 취소해 주세요.", "단계 카드는 브라우저를 닫지 않는다");
    assert.equal(approvalSaid("제출", "approve"), "제출해 주세요.");
    assert.equal(approvalSaid("카트에 넣기", "approve"), "[카트에 넣기] 눌러 주세요.");
    assert.deepEqual(approvalStatusPair("제출"), { name: "상태", value: "제출 전 대기 중 (아직 제출하지 않았어요)" }, "표의 동사 — 상태 줄 실측 글 그대로(명세 09)");
    assert.deepEqual(approvalStatusPair("카트에 넣기"), { name: "상태", value: "[카트에 넣기] 누르기 직전에서 멈춰 두었어요" }, "사이트 단추 카드 — 어느 단추 직전에서 멈췄는지(2026-12-06 실측 상황 2-나)");
    // 대화 화면: 받아진 답 → 답한 승인 카드 + 손님 말풍선. 이 말은 줄을 세우지 않는다(AI 를 부르지 않는다)
    const start = talk.indexOf("const approved = useCallback("), end = talk.indexOf("}, [keepInTalk]);", start);
    assert.ok(start > 0 && end > start, "대화 화면에 승인 답을 받는 곳이 있다");
    const body = talk.slice(start, end);
    assert.ok(/approvalSaid\(card\.verb, card\.chosen\)/.test(body) && /role: "user"/.test(body) && /kind: "approval"/.test(body), "답한 승인 카드 + 고른 뜻의 손님 말풍선");
    assert.ok(!/queue\.current|pump\(|send\(/.test(body), "자동 말풍선은 AI 에게 보내지 않는다(말 한 번 값 · 겹친 답 없음)");
    // 넣는 한 곳(keepInTalk — 자리 · 서버에 올림 · scripts/talk-live-order.test.ts)도 줄을 세우지 않는다
    const keepStart = talk.indexOf("const keepInTalk = useCallback("), keepBody = talk.slice(keepStart, talk.indexOf("}, [releaseReport, sentAway, update]);", keepStart));
    assert.ok(keepStart > 0 && keepBody.length > 0 && !/queue\.current|pump\(|send\(/.test(keepBody), "keepInTalk 도 자동 말풍선을 AI 에게 보내지 않는다");
    assert.match(talk, /onApproved=\{\(answered\) => approved\(answered, card\.id\)\}/);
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
    // 사이트 단추 이름은 짧고 글자뿐인 단추 모양만 — 영문만이면 행동 낱말이 있어야 하고, 길거나 · 숫자가 많거나 · 비밀번호 모양 · 꺾쇠 글은 버린다
    for (const bad of ["rm -rf", "x".repeat(13), "1234-5678 결제", "<script>", "abc123!@#xyz", "결제\n하기 아주 길게 이어진 단추 이름"]) assert.equal(cleanRequest({ id: "req-4", kind: "approve", status: "pending", reason: "submit", message: "m", since: 1, verb: bad })?.verb, undefined, `버린다: ${bad}`);
    for (const good of ["카트에 넣기", "바로구매", "Add to cart", "신청하기"]) assert.equal(cleanRequest({ id: "req-5", kind: "approve", status: "pending", reason: "submit", message: "m", since: 1, verb: good })?.verb, good, `싣는다: ${good}`);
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
    // 차례마다 새 기록 — 한 차례 안의 둘째 start_work 는 줄에 선다(lib/talk/work-line.ts), 이 규칙은 차례 셋의 제목을 본다
    (ctx as { turn: unknown }).turn = { say: [], question: "", cards: 0 };
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", start_url: "https://shop.example/" }, "call-2");
    (ctx as { turn: unknown }).turn = { say: [], question: "", cards: 0 };
    await tool.run!(ctx, { goal, plan: "문의를 채우고 보내기 전에 여쭤볼게요.", title: goal, emoji: "abc", start_url: "https://shop.example/" }, "call-3");
    const made = events.flatMap((event) => (event.type === "card" ? [event.card as { title: string; emoji?: string }] : []));
    assert.deepEqual(made.map((card) => [card.title, card.emoji ?? ""]), [["예약 문의 보내기", "📅"], ["맡긴 일", ""], ["맡긴 일", ""]], "AI 가 지은 이름 + 이모지, 없거나 손님 문장이면 '맡긴 일'(손님 문장을 제목으로 쓰지 않는다)");
    for (const ok of ["📝", "✉️", "📅", "👍🏽", "🧑‍🍳"]) assert.equal(cleanApprovalEmoji(ok), ok, `이모지: ${ok}`);
    for (const bad of ["abc", "📝📝", "예약", "", "📝 예약"]) assert.equal(cleanApprovalEmoji(bad), undefined, `이모지 아님: ${bad}`);
    assert.equal(approvalSite("https://shop.example/"), "shop.example"); assert.equal(approvalSite("chrome://settings"), ""); assert.equal(approvalSite("https://httpbin.org/forms/post"), "httpbin.org/forms/post", "실측 예와 같은 모양");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\napproval-card: 승인 카드 실측 규칙 7개 통과");
}
void main();
