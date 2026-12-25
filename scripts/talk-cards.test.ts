import assert from "node:assert/strict";
import { lightCss } from "./lib/light-css";
import { readdirSync, readFileSync } from "node:fs";
import { cleanTalkMessages, talkHistory } from "../lib/talk/storage";
import { browserElapsed } from "../lib/agent/elapsed";
import { keptPlace } from "../lib/talk/kept-place";
import { BROWSER_REOPEN_SAID, pressOnce, reopenAsked } from "../lib/talk/reopen";
import { stillFrame } from "../lib/agent/remote/still";
import { tl } from "../lib/look/toss.mjs";

/*
 * 대화 카드 규칙(승인 카드 말고 나머지) — 참고 앱 화면을 재서 만든 명세(저장소 밖 명세 10 「화면 전수 실측」 4장)를 PR 마다 지킨다.
 * 2026-12-04 사장님: "추측으로 구현하면 절대 안 돼" — [실측] 값만, 숫자를 시험으로. 승인 카드(4-1)는 scripts/approval-card.test.ts.
 *   1) 4-2 선택지 카드 — 회색 #F4F4F4 묶음(최대 321 · r22 · 안쪽 8), 질문은 카드 안 16 #000(가장자리에서 16), 흰 줄 40(r14 · 사이 4) + 번호 칸 24 #F2F2F2 · 번호 13 #A8A8A8.
 *      누르면 곧바로 손님 말풍선(고른 보기 글)이 붙고, 카드는 그대로 남아 고른 줄만 흰 + ✓, 나머지는 흐려지고 더는 못 누른다. 확인 단추가 없다
 *   2) 4-3 서버 브라우저 카드 — 회색 #F4F4F4 말풍선(r22 · 안쪽 18 · 너비 = AI 말풍선 최대), 제목 16 굵게 #000, 안내 한 줄 16 #9A9A9A(… 로 자름) · 경과 시간 m:ss,
 *      썸네일 가로 꽉 321:158 · 테두리 1px #D8D8D4(모서리 없음), 검정 네모 42(모서리는 2026-12-25 새 모양) · 흰 굵은 글 '열기'. 끝나면 썸네일 흐림 · 옅은 표식 '만료됨 · 다시 열기' · 경과 시간 없음
 *   2-1) 만료 표식의 [다시 열기](참고 앱 도움말 "카드가 만료되면 '만료됨. 다시 열어 달라고 하기'") — 누르면 손님 말 '브라우저를 다시 열어 줘' 하나가 대화에 간다.
 *      카드가 손님 대신 말하는 기존 길(onSay = Talk 의 send — 본인확인 카드 · 보기 칩과 같은 길)로만. 두 번 눌러도 · 새로 열어도 하나(대화 기록에 그 말이 있으면 더 못 누른다)
 *   3) 4-4 작업 진행/끝 — 대화 안에 진행 카드도, 끝났어요 · ✓ 줄도 없다(진행은 머리줄 상태 한 줄, 결과는 AI 의 말)
 *   4) 답한 카드 · 끝난 브라우저 카드는 이 기기 기록에 남는다(썸네일은 저장하지 않는다). AI 에게 보내는 지난 대화에는 한 줄로
 *   5) 4-5(인증 코드 · 앱 승인 · 결제 카드)는 실측이 없어 지금 모양 그대로 — 이 파일은 그 갈래를 바꾸지 않았는지 본다
 * 실제 계산된 값(getComputedStyle)은 scripts/ui-rules.mjs ⑪ 이 확인 화면 /dev/talk-cards 에서 견준다. 크롬 없이 소스 · 순수 함수로 본다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => lightCss(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const rx = (value: string) => new RegExp(`${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=;|\\s|$)`);
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const block = (css: string, selector: string) => { const at = css.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`)); assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`); const open = css.indexOf("{", at), close = css.indexOf("}", open); return css.slice(open + 1, close); };
const has = (body: string, prop: string, value: RegExp, why: string) => assert.match(body, new RegExp(`(^|;|\\s)${prop}:\\s*${value.source}`, "i"), why);

const choiceTsx = code(read("components/agent-choice-card.tsx")), choiceCss = read("components/agent-choice-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const browserTsx = code(read("components/agent-browser-card.tsx")), browserCss = read("components/agent-browser-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
const runCard = code(read("components/agent-run-card.tsx")), cards = read("app/plan/talk/TalkCards.tsx"), talk = read("app/plan/talk/Talk.tsx");
const part = (source: string, name: string) => { const from = source.indexOf(`function ${name}(`); assert.ok(from >= 0, `${name} 이 있다`); const next = source.indexOf("\nfunction ", from + 10); return source.slice(from, next < 0 ? undefined : next); };

async function main() {
  await rule("1) 4-2 선택지 카드 — 회색 묶음 · 질문은 카드 안 · 흰 줄 40 + 번호 칸 · 고르면 ✓ · 나머지 흐림 · 손님 말풍선 자동", () => {
    const card = block(choiceCss, ".card");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    has(card, "background", /var\(--tl-card,/, `묶음 = 토스식 표 --tl-card ${tl("--tl-card")}`); has(card, "max-width", /var\(--tl-card-max,/, `너비 = 토스식 표 --tl-card-max ${tl("--tl-card-max")}`); has(card, "border-radius", /var\(--tl-card-radius,/, `모서리 = 토스식 표 --tl-card-radius ${tl("--tl-card-radius")}`); has(card, "padding", /8px/, "안쪽 8");
    assert.ok(!/border:\s*[1-9]|box-shadow/.test(card), "묶음에 테두리 · 그림자 없음");
    const question = block(choiceCss, ".question");
    has(question, "font-size", /16px/, "질문 16"); has(question, "color", /#000000/, "질문 #000"); has(question, "padding", /8px/, "질문은 가장자리에서 8 + 8 = 16");
    has(block(choiceCss, ".rows"), "gap", /4px/, "줄 사이 4");
    const row = block(choiceCss, ".card .rows button");
    has(row, "min-height", /40px/, "줄 40"); has(row, "border-radius", rx(E.card.radius), "줄 모서리 = 새 모양"); has(row, "background", /var\(--tl-inset,/, `줄 = 토스식 표 --tl-inset ${tl("--tl-inset")}(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 흰 카드 위 옅은 회색 줄)`); has(row, "font-size", /16px/, "보기 16"); has(row, "color", /#000000/, "보기 #000");
    const no = block(choiceCss, ".no");
    has(no, "width", /24px/, "번호 칸 24"); has(no, "height", /24px/, "번호 칸 24"); has(no, "background", /var\(--tl-card,/, `번호 칸 = 토스식 표 --tl-card ${tl("--tl-card")}(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 옅은 회색 줄 위 흰 칸)`); has(no, "color", /var\(--tl-sub,/, `번호 = 토스식 표 --tl-sub ${tl("--tl-sub")}(같은 결정)`); has(no, "font-size", /13px/, "번호 13");
    // 고른 뒤 — 모두 못 누름, 고른 줄은 흰 그대로 + ✓, 나머지는 흐림 .5(앱 코드 textSecondary #000 50%)
    has(block(choiceCss, ".card .rows button:disabled"), "opacity", /1 !important/, "고른 줄은 흐리지 않는다(전역 button:disabled 를 이긴다)");
    has(block(choiceCss, ".card[data-answered] .rows button:not([data-chosen])"), "opacity", /\.5 !important/, "나머지 줄은 흐림");
    assert.match(choiceTsx, /disabled=\{Boolean\(picked\)\}/, "고른 뒤 모든 줄을 못 누른다");
    assert.match(choiceTsx, /data-chosen=\{picked === option\.id \? "" : undefined\}/, "고른 줄 표시");
    assert.match(choiceTsx, /picked === option\.id && <Check/, "고른 줄 오른쪽 ✓");
    assert.ok(!/<AppButton|확인|data-agent-answer="(approve|decline)"/.test(choiceTsx), "확인 단계 · 다른 단추가 없다");
    // 질문은 카드 안(승인 카드와 다르다)
    assert.match(choiceTsx, /<section[^>]*data-agent-choice[\s\S]*<p className=\{styles\.question\}[\s\S]*<\/section>/, "질문은 카드 안");
    // 채팅 안: 선택 요청은 이 카드로, 답이 받아지면 대화 기록으로 넘기고 손님 말풍선(고른 보기 글)을 붙인다 — AI 에게는 보내지 않는다
    assert.match(runCard, /const choice = inline && request\?\.kind === "choice" && request\.id \? request : null/, "채팅 안 선택 요청 = 선택지 카드");
    assert.match(runCard, /<AgentChoiceCard[\s\S]*onChoose=\{\(optionId\) => heldAnswer\(\{ action: "choose", optionId \}\)\}/, "고르면 같은 답 길로(결과 차례 맡아 두기 heldAnswer — scripts/talk-live-order.test.ts)");
    assert.match(runCard, /const heldAnswer = async \(reply: RequestAnswer\): Promise<AnswerResult> => \{[\s\S]{0,200}await answerRequest\(reply\)/, "heldAnswer 는 같은 답 길(answerRequest)을 부른다");
    assert.match(talk, /card\.kind === "choice" \? \{ id: uid\(\), role: "user", text: card\.options\.find\(\(option\) => option\.id === card\.chosen\)\?\.label/, "손님 말풍선 = 고른 보기 글");
    const keep = talk.slice(talk.indexOf("const kept = useCallback"), talk.indexOf("}, [keepInTalk]);", talk.indexOf("const kept = useCallback")));
    assert.ok(keep.length > 0 && !/queue|pump|send\(/.test(keep), "자동 말풍선은 AI 에게 보내지 않는다");
  });

  await rule("2) 4-3 서버 브라우저 카드 — 회색 말풍선 · 제목 · 안내 한 줄 + 경과 시간 · 썸네일 321:158 · 검정 [열기], 끝나면 흐린 썸네일 · 흰 '만료됨'", () => {
    const card = block(browserCss, ".card");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 값은 lib/look/ours.json toss(실측 값은 registry 에 그대로)
    has(card, "background", /var\(--tl-card,/, `토스식 표 --tl-card ${tl("--tl-card")}`); has(card, "border-radius", /var\(--tl-card-radius,/, `토스식 표 --tl-card-radius ${tl("--tl-card-radius")}`); has(card, "padding", /18px/, "안쪽 18"); has(card, "max-width", /var\(--tl-card-max,/, "너비 = 토스식 표 --tl-card-max(승인 카드와 같은 값)");
    assert.ok(!/border:\s*[1-9]|box-shadow/.test(card), "테두리 · 그림자 없음(회색 말풍선)");
    const title = block(browserCss, ".title");
    has(title, "font-size", /16px/, "제목 16"); has(title, "font-weight", /700/, "굵게"); has(title, "color", /#000000/, "#000");
    const line = block(browserCss, ".line");
    has(line, "font-size", /16px/, "안내 16"); has(line, "color", /#9a9a9a/, "안내 #9A9A9A"); has(line, "white-space", /nowrap/, "한 줄");
    has(block(browserCss, ".text"), "text-overflow", /ellipsis/, "길면 … 로 자른다"); has(block(browserCss, ".time"), "flex", /none/, "경과 시간은 자르지 않는다");
    const thumb = block(browserCss, ".thumb");
    has(thumb, "width", /100%/, "가로 꽉"); has(thumb, "aspect-ratio", /321 \/ 158/, "321:158"); has(thumb, "border", /1px solid #d8d8d4/, "테두리 1px #D8D8D4"); has(thumb, "border-radius", /0/, "모서리 없음(명세 그림 ┌┐)");
    const open = block(browserCss, ".card .open");
    has(open, "height", /42px/, "단추 42"); has(open, "border-radius", rx(E.button.radius), "작은 모서리의 네모(2026-12-25 새 모양)"); has(open, "background", /#000000/, "검정"); has(open, "color", /#ffffff/, "흰 글"); has(open, "font-weight", /700/, "굵게");
    assert.match(browserTsx, />열기</, "단추 글 '열기'");
    // 끝/만료
    has(block(browserCss, ".card[data-expired] .thumb"), "opacity", /\.5/, "끝나면 썸네일 흐림(앱 코드 textSecondary .5)");
    const expired = block(browserCss, ".expired");
    has(expired, "height", /42px/, "같은 자리 · 같은 높이"); has(expired, "background", /var\(--tl-inset,/, `표식 = 토스식 표 --tl-inset ${tl("--tl-inset")}(사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 흰 카드 위 옅은 회색 표식)`); has(expired, "border-radius", rx(E.chip.tag), "표식 모서리(새 모양)");
    assert.match(browserTsx, />만료됨</, "'만료됨'");
    assert.match(browserTsx, /!expired && since \? <span className=\{styles\.time\}/, "끝나면 경과 시간이 사라진다");
    assert.match(browserTsx, /\{`\\u00a0· \$\{browserElapsed\(since, now\)\}`\}/, "'안내 · m:ss' 사이 띄어쓰기는 줄 안(flex)에서 사라지지 않는 빈칸으로(2026-12-04 캡처에서 '주세요· 0:02'로 붙어 보였다)");
    // 경과 시간 m:ss
    assert.equal(browserElapsed(1_000, 1_000), "0:00"); assert.equal(browserElapsed(1_000, 66_500), "1:05"); assert.equal(browserElapsed(0, 3_725_000), "62:05"); assert.equal(browserElapsed(5_000, 1_000), "0:00", "시계가 뒤로 가도 음수가 아니다");
    // 채팅 안: 로그인 · 화면 넘겨받기 요청 = 이 카드. [열기]는 넘겨받기 전체 화면(명세 10 §2-9 — components/agent-handover-screen.tsx, body 위로 뜬다)을 띄운다.
    //   그 화면의 [← 대화로]는 이 카드로 돌아온다(넘겨받기는 계속 — 명세 '카드는 그대로'). 인증번호(4-5 실측 없음) · 앱 승인은 지금 모양 그대로
    assert.match(runCard, /const browser = inline && Boolean\(onLine\) && request && request\.screen && !approve && \(request\.kind === "login" \|\| request\.kind === "browser"\) \? request : null/, "로그인 · 넘겨받기만 브라우저 카드(인증번호 · 앱 승인은 그대로)");
    assert.match(runCard, /<AgentBrowserCard[\s\S]*onOpen=\{\(\) => \{ setOpened\(true\); setBig\(true\); \}\}/, "[열기] → 넘겨받기 전체 화면");
    assert.match(runCard, /const fullScreen = expanded && big && <AgentHandoverScreen/, "전체 화면은 펼친 상태 + 크게");
    assert.match(runCard, /onBack=\{\(\) => \{ proxy\.current\?\.blur\(\); setBig\(false\); if \(browser\) setOpened\(false\); \}\}/, "[← 대화로]는 브라우저 카드로 돌아온다");
    assert.match(runCard, /\(waiting && !quiet && \(!browser \|\| opened\)\)/, "열기 전에는 펼친 카드(안내 단계 · 창)를 그리지 않는다");
  });

  await rule("2-1) 만료 알약 = '만료됨 · 다시 열기'(다시 열기 검정 굵게) — 누르면 손님 말 '브라우저를 다시 열어 줘' 하나, 두 번 눌러도 · 새로 열어도 하나", () => {
    assert.equal(BROWSER_REOPEN_SAID, "브라우저를 다시 열어 줘");
    // 모양 — 한 표식 안 한 줄: '만료됨'(회색) · '다시 열기'(검정 굵게). 명세 10 §4-3
    const pill = block(browserCss, ".expired");
    has(pill, "display", /flex/, "글과 단추가 한 줄(grid 면 두 줄로 쌓인다)"); has(pill, "color", /#7a7a7a/, "'만료됨' · 가운뎃점은 회색");
    const again = block(browserCss, ".card .reopen");
    has(again, "color", /#000000/, "'다시 열기' 검정"); has(again, "font-weight", /700/, "'다시 열기' 굵게"); has(again, "height", /100%/, "누르는 자리 = 표식 높이 42");
    assert.match(browserTsx, /<p className=\{styles\.expired\} data-agent-browser-expired=""><span>만료됨<\/span>\{onReopen \? <>\{"\\u00a0·\\u00a0"\}<button type="button" className=\{styles\.reopen\} onClick=\{reopen\} disabled=\{asked \|\| reopened\} data-agent-browser-reopen="">다시 열기<\/button><\/> : null\}<\/p>/, "만료 표식 안: 만료됨 · [다시 열기]");
    // 누르는 손 — 그려지기 전에 두 번 닿아도(같은 순간 두 번) 한 번. 대화 기록에 이미 그 말이 있으면(새로 열어도 · 다른 기기에서도) 못 누른다
    assert.match(browserTsx, /const reopen = \(\) => \{ if \(pressOnce\(pressed, reopened, \(\) => onReopen\?\.\(\)\)\) setAsked\(true\); \};/, "누르면 pressOnce 로 한 번만");
    // 기존 길로만 — 카드가 손님 대신 말하는 onSay(= Talk 의 send: 손님 말풍선 + AI 에게 보냄). 새 보내기 길을 만들지 않는다
    assert.match(cards, /card\.kind === "browser"\) return <div className=\{styles\.run\} data-talk-card="browser"><AgentBrowserCard[^>]*expired \{\.\.\.\(ended \? \{ ended \} : \{ onReopen: \(\) => onSay\(BROWSER_REOPEN_SAID\), reopened \}\)\} \/>/, "만료 카드 [다시 열기] → onSay(BROWSER_REOPEN_SAID) — 끝난 일의 카드에는 없다(scripts/rule-finished-run-card.test.ts)");
    assert.match(talk, /onSay=\{send\}[^\n]*reopened=\{card\.kind === "browser" && reopenAsked\(messages, card\.id\)\}/, "Talk: onSay 는 send, 이미 말했는지는 대화 기록에서");
    assert.ok(!/fetch\(|\/api\//.test(code(read("lib/talk/reopen.ts"))), "reopen 은 보내는 길을 따로 갖지 않는다");
    // 흉내: Talk 의 send 처럼 손님 말을 대화 끝에 붙인다 → 두 번 눌러도 하나, 새로 그려도(ref 새로) 하나
    const browserCard = { kind: "browser" as const, id: "b1", title: "사업자등록 신청", line: "여기서 로그인해 주세요" };
    const messages: { id: string; role: "user" | "assistant"; text: string; at: number; cards?: typeof browserCard[] }[] = [
      { id: "u0", role: "user", text: "사업자등록 해 줘", at: 1 }, { id: "a0", role: "assistant", text: "", at: 2, cards: [browserCard] }];
    const say = (text: string) => { messages.push({ id: `u${messages.length}`, role: "user", text, at: messages.length + 10 }); };
    const userSaid = () => messages.filter((message) => message.role === "user" && message.text === BROWSER_REOPEN_SAID).length;
    assert.equal(reopenAsked(messages, "b1"), false, "누르기 전에는 누를 수 있다");
    const pressed = { current: false };
    assert.equal(pressOnce(pressed, reopenAsked(messages, "b1"), () => say(BROWSER_REOPEN_SAID)), true);
    assert.equal(pressOnce(pressed, reopenAsked(messages, "b1"), () => say(BROWSER_REOPEN_SAID)), false, "같은 순간 두 번째 손가락");
    assert.equal(userSaid(), 1, "누르면 손님 말 하나");
    assert.equal(reopenAsked(messages, "b1"), true, "말한 뒤에는 못 누른다");
    assert.equal(pressOnce({ current: false }, reopenAsked(messages, "b1"), () => say(BROWSER_REOPEN_SAID)), false, "새로 열어도(새 부품) 대화 기록에 말이 있으면 못 누른다");
    assert.equal(userSaid(), 1, "두 번 눌러도 · 새로 열어도 하나");
    assert.equal(reopenAsked(messages, "b9"), false, "다른 카드는 따로");
    assert.equal(reopenAsked([{ id: "u", role: "user", text: BROWSER_REOPEN_SAID, at: 0 }, ...messages.slice(0, 2)], "b1"), false, "카드보다 앞선 말은 세지 않는다");
  });

  await rule("3) 4-4 작업 진행/끝 — 대화 안에 진행 카드도, 끝났어요 · ✓ 줄도 없다", () => {
    const work = code(part(cards, "WorkCard"));
    assert.ok(!/<FoldedLine/.test(work), "일 카드에 접힌 끝 줄이 없다");
    assert.ok(!/끝났어요|멈췄어요|지난 일|준비하는 중/.test(work.replace(/onEnd:[^\n]*\n/, "")), "끝 · 멈춤 · 지난 일 · 준비 글이 대화에 없다");
    assert.match(runCard, /if \(inline && onLine && \(gone \|\| status === "done" \|\| status === "failed" \|\| status === "stopped"\)\) return <section ref=\{section\} hidden/, "채팅 안 작업 카드는 끝나면 그리지 않는다");
    assert.match(runCard, /if \(inline && onLine && !expanded/, "진행 중에도 그리지 않는다(머리줄 상태 한 줄)");
    // 우리에게만 있는 카드(서류 · 값 요약 — 명세 10 의 7장)는 그대로
    assert.match(cards, /<FoldedLine kind="documents"/, "서류 카드의 접힌 줄은 그대로(우리 기능)");
    assert.match(part(cards, "ValuesCard"), /if \(!live\) return <FoldedLine/, "예전 값 요약 카드도 그대로");
  });

  await rule("4) 답한 선택지 카드 · 끝난 브라우저 카드는 이 기기 기록에 남고(썸네일 없음), AI 에게는 한 줄로", () => {
    const [kept] = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [
      { kind: "choice", id: "c1", title: "영업시간 확인", line: "", question: "어느 것을 볼까요?", options: [{ id: "o1", label: "강남점 안내" }, { id: "o2", label: "홍대점 안내" }], chosen: "o2" },
      { kind: "browser", id: "b1", title: "사업자등록 신청", line: "여기서 로그인해 주세요", emoji: "📝", thumb: "data:image/jpeg;base64,AAAA" },
      { kind: "choice", id: "c2", title: "x", line: "", question: "q", options: [{ id: "o1", label: "a" }], chosen: "zz" },
    ] }]);
    assert.equal(kept.cards?.length, 2, "고른 보기가 목록에 없으면 버린다");
    assert.deepEqual(kept.cards?.[0], { kind: "choice", id: "c1", title: "영업시간 확인", line: "", question: "어느 것을 볼까요?", options: [{ id: "o1", label: "강남점 안내" }, { id: "o2", label: "홍대점 안내" }], chosen: "o2" });
    assert.deepEqual(kept.cards?.[1], { kind: "browser", id: "b1", title: "사업자등록 신청", line: "여기서 로그인해 주세요", emoji: "📝" }, "썸네일은 저장하지 않는다");
    const said = talkHistory([kept]).map((turn) => turn.text).join("\n");
    assert.match(said, /\(선택 카드: 어느 것을 볼까요\? → 손님 답: 홍대점 안내\)/);
    assert.match(said, /\(화면 넘겨받기 카드: 사업자등록 신청 — 끝남\)/);
    assert.match(cards, /card\.kind === "choice"\) return <div className=\{styles\.run\} data-talk-card="choice"><AgentChoiceCard/, "답한 선택지 카드는 대화에 그대로(접지 않는다)");
    assert.match(cards, /card\.kind === "browser"\) return <div className=\{styles\.run\} data-talk-card="browser"><AgentBrowserCard[^>]*expired/, "끝난 브라우저 카드는 만료 모양으로 남는다");
    // 자리: 카드 → AI 의 결과 말. 넘겨받기가 끝나는 순간 결과 차례(report)가 먼저 줄을 서도 카드가 그 뒤로 밀리지 않는다(2026-12-04 flow-shots 가 잡음)
    const m = (id: string, role: "user" | "assistant", report = false) => ({ id, role, text: id, at: 1, ...(report ? { report: { runId: "r1" } } : {}) });
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant")]), 2, "결과 차례가 없으면 맨 끝");
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant"), m("n1", "user", true)]), 2, "막 줄 선 결과 차례 앞");
    assert.equal(keptPlace([m("u1", "user"), m("a1", "assistant"), m("n1", "user", true), m("a2", "assistant")]), 2, "결과 차례와 그 AI 답 앞");
    assert.equal(keptPlace([m("n0", "user", true), m("a0", "assistant"), m("u1", "user"), m("a1", "assistant")]), 4, "손님이 직접 한 말을 넘어 올라가지 않는다");
    assert.equal(keptPlace([]), 0);
    assert.match(talk, /const place = keptPlace\(current, sentAway\); return \[\.\.\.current\.slice\(0, place\), \.\.\.items, \.\.\.current\.slice\(place\)\]/, "Talk 가 기록으로 넘긴 카드를 그 자리에 넣는다(한 곳 keepInTalk)");
    assert.match(talk, /keepInTalk\(\[\{ id: uid\(\), role: "assistant", text: "", at, cards: \[view\] \}/, "답한 선택지 · 끝난 브라우저 카드도 그 한 곳으로");
  });

  await rule("4-2) 선택지 부품은 한 벌 — 번호 칸(24 · #F2F2F2) 줄을 그리는 곳은 components/agent-choice-card 하나(첫 대화 '어디까지 알아서 할까요'도 같은 부품)", () => {
    const owners: string[] = [];
    for (const dir of ["app", "components"]) for (const file of readdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true }) as string[]) {
      if (!/\.css$/.test(file)) continue;
      const css = readFileSync(new URL(`../${dir}/${file}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const [, body] of css.matchAll(/\{([^{}]*)\}/g)) if (/width:\s*24px/.test(body) && /#f2f2f2/i.test(body)) owners.push(`${dir}/${file}`);
    }
    assert.deepEqual([...new Set(owners)], ["components/agent-choice-card.module.css"], `번호 칸 선택지가 두 벌이에요: ${owners.join(", ")}`);
    const first = read("app/plan/talk/TalkFirst.tsx");
    // 첫 대화의 자율 단계는 번호 줄이 아니라 밀어서 고르는 막대(2026-12-06 사장님) — 막대는 내 설정의 막대 한 벌, 단추는 '이대로 할게요' 하나
    assert.match(first, /import slider from "\.\.\/my\/my\.module\.css";/, "첫 대화 막대는 내 설정의 막대 생김새를 그대로 쓴다(막대가 두 벌이 아니다)");
    assert.ok(!/AgentChoiceCard/.test(first), "첫 대화는 번호 줄 선택지를 쓰지 않는다");
    assert.equal((first.match(/<button/g) ?? []).length, 1, "단추는 고른 것을 저장하는 하나뿐");
    const firstCss = read("app/plan/talk/talk-first.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.ok(!/\.(track|fill|thumb|dot|range)\b/.test(firstCss), "첫 대화 카드가 막대 생김새를 따로 정하지 않는다");
  });

  await rule("4-1) 썸네일 = 그 순간 서버 화면 — 카드가 보이는 동안 그림을 받고, 대화 기록에는 지워지지 않는 그림(data 주소)으로 남긴다", async () => {
    // 그림 칸이 안 보이면 작업 서버가 0장 보낸다(#581) — 승인 · 열기 전 브라우저 카드가 화면에 있으면 '보이는 중'
    assert.match(runCard, /const on = \(\(Boolean\(look\.node\) && look\.inView\) \|\| look\.card\) && look\.front;/, "카드가 보이면 그림을 받는다");
    assert.match(runCard, /const cardLook = approval \? `a:\$\{approval\.id\}` : browser && !opened \?/, "승인 카드 · 열기 전 브라우저 카드");
    assert.match(runCard, /new IntersectionObserver\(\(entries\) => \{ look\.card = entries\.some/, "화면 밖으로 밀리면 끈다");
    // blob 주소는 두 장 뒤 · 통로가 닫히면 지워진다 — 남길 때 data 주소로
    assert.match(runCard, /void stillFrame\(lastFrame\.current\)\.then\(\(exact\) => shownStill\(\[exact, copy\]\)\)\.then\(\(thumb\) => notify\.current\.onKept/, "만료 카드 썸네일(그 순간 그림, 통로가 먼저 닫혔으면 사본 — 빈 그림은 남기지 않는다: scripts/rule-kept-picture-not-blank.test.ts)");
    assert.match(runCard, /void stillFrame\(live \?\? ""\)\.then\(\(exact\) => shownStill\(\[exact, copy\]\)\)\.then\(\(thumb\) => notify\.current\.onApproved/, "답한 승인 카드 썸네일");
    assert.match(runCard, /if \(wantThumb\.current\) \{ setThumb\(lastFrame\.current\); copyStill\(\); \}/, "카드가 떠 있는 동안 받은 그림의 사본을 떠 둔다");
    assert.match(runCard, /if \(copy\.dirty\) copy\.timer = window\.setTimeout\(run, 1000\)/, "한 번에 하나 · 1초에 한 번 · 마지막 그림은 꼭");
    let started = false;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pending = stillFrame("blob:frame-1", async () => { started = true; return new Response(new Blob([bytes], { type: "image/jpeg" })); });
    assert.ok(started, "가져오기는 부르는 그 순간 시작한다(주소가 곧 지워져도)");
    assert.equal(await pending, "data:image/jpeg;base64,/9j/2Q==");
    assert.equal(await stillFrame("data:image/jpeg;base64,AA"), "data:image/jpeg;base64,AA", "이미 data 주소면 그대로");
    assert.equal(await stillFrame(""), "");
    assert.equal(await stillFrame("blob:gone", async () => { throw new Error("revoked"); }), "", "못 읽으면 썸네일 없이");
    assert.equal(await stillFrame("blob:gone", () => { throw new Error("sync"); }), "");
    assert.equal(await stillFrame("blob:x", async () => new Response("", { status: 404 })), "");
  });

  await rule("5) 4-5(인증 코드 · 앱 승인 · 결제)는 실측이 없어 지금 모양 그대로", () => {
    assert.match(runCard, /request\?\.kind === "otp" \? OTP_GUIDE/, "인증번호는 지금의 펼친 카드(안내 단계 + 창 + [다 했어요])");
    assert.match(runCard, /quiet \? requestCard\(true\)/, "앱 승인(화면 없음)은 지금의 접힌 요청 카드");
  });

  if (failures.length) { console.log(`\ntalk-cards: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-cards: 대화 카드 실측 규칙 8개 통과");
}

void main();
