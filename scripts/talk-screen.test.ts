import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { supportChatHidden } from "../components/support-chat-visibility";
import { clampPan, fitScreen, panBy, pointInScreen, zoomUseful, zoomView } from "../lib/agent/remote/screen-fit";
import type { TalkBusiness } from "../lib/talk/business";
import { TALK_MESSAGES, type TalkMessage } from "../lib/talk/protocol";
import { talkResume } from "../lib/talk/resume";
import { cleanTalkCard, cleanTalkMessages, talkHistory, talkKey } from "../lib/talk/storage";

/*
 * 자율 채팅 화면(/plan/talk)의 규칙 — 소스와 순수 함수로 본다(크롬 없이 PR 마다 돈다). 진짜로 누르는 확인은 scripts/talk-preview/shots.ts · scripts/ui-rules.mjs.
 * 1) 입력창은 어떤 상태에서도 막히거나 숨겨지지 않는다(disabled · readOnly · hidden · 조건부 그리기 없음)
 * 2) 작업 카드는 팝업(dialog)이 아니라 대화 안 요소로 그려진다 — 기존 팝업 모드(다른 화면이 쓴다)는 그대로
 * 3) 카드마다 단추 하나
 * 4) 서버 화면을 확대 · 밀어 옮겨도 누른 좌표가 정확하다
 * 5) 이 기기에 적는 대화 기록 — 모양이 틀린 것 · 바깥 주소는 버린다. 다시 들어왔을 때의 한 줄
 * 6) 생김새는 기존 채팅(/plan/studio)과 같다 — 같은 화면 틀(BusinessAppChrome) · 같은 가운데 기둥 폭 · 색은 토큰만. 값을 실제로 견주는 것은 scripts/ui-rules.mjs 규칙 ④
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const talk = read("app/plan/talk/Talk.tsx"), cards = read("app/plan/talk/TalkCards.tsx"), css = read("app/plan/talk/talk.module.css");
const runCard = read("components/agent-run-card.tsx"), remote = read("components/agent-remote.tsx"), page = read("app/plan/talk/page.tsx"), frameSource = read("app/plan/talk/TalkFrame.tsx");
/** 여는 중괄호에서 짝이 맞는 닫는 중괄호까지 */
const braces = (source: string, from: number) => { let depth = 0; for (let i = from; i < source.length; i++) { if (source[i] === "{") depth++; else if (source[i] === "}" && --depth === 0) return source.slice(from, i + 1); } return ""; };

// ── 1) 입력창은 언제나 열려 있다 ──
{
  const start = talk.indexOf("<form className={styles.composer}"), end = talk.indexOf("</form>", start);
  assert.ok(start > 0 && end > start, "입력창(form)이 있다");
  const composer = talk.slice(start, end);
  assert.ok(/<textarea /.test(composer) && /<button type="submit"/.test(composer), "입력칸과 보내기 단추");
  assert.ok(!/\b(disabled|readOnly|inert)\b|(?<![-\w])hidden\b/.test(composer) && !/<(form|textarea|button)[^>]*aria-hidden/.test(composer), "입력창에 막는 속성(disabled · readOnly · hidden · inert)이 없다");
  assert.ok(!/\b(disabled|readOnly|inert)=/.test(talk), "대화 화면 어디에도 막는 속성이 없다");
  // 조건부로 그리지 않는다 — form 바로 앞이 '&&' 나 '?' 가 아니다(어떤 상태에서도 그려진다)
  const before = talk.slice(0, start).replace(/\{\/\*[\s\S]*?\*\/\}\s*$/, "").trimEnd();
  assert.ok(!/(&&|\?|:)$/.test(before), `입력창은 조건 없이 그려진다 — 앞: ${before.slice(-30)}`);
  assert.equal(talk.split("<form className={styles.composer}").length, 2, "입력창은 하나");
  // 답을 기다리는 동안 보낸 말은 줄을 선다(막지 않는다)
  assert.ok(/queue\.current\.push\(message\.id\)/.test(talk) && /if \(busy\.current\) return;/.test(talk), "기다리는 동안 보낸 말은 줄을 선다");
  assert.ok(!/busy|streaming|waiting/.test(composer.replace(/placeholder=\{[^}]*\}/, "")), "입력창은 답을 기다리는 상태를 보지 않는다");
  // 스타일로도 숨기지 않는다
  for (const rule of css.match(/[^{}]*\.composer[^{}]*\{[^}]*\}/g) ?? []) assert.ok(!/display:\s*none|visibility:\s*hidden|pointer-events:\s*none|opacity:\s*0[;\s}]/.test(rule), `입력창을 숨기는 스타일이 없다 — ${rule.slice(0, 60)}`);
  assert.ok(/\.composer \{[^}]*z-index: 5/.test(css) && /\.sheet \{[^}]*z-index: 4/.test(css), "입력창이 시트보다 위에 있다(시트가 입력창 위에서 끝나는 것은 6번 — 시트는 대화 칸 안, 입력창은 그 아래)");
  // 고객센터 단추가 보내기 단추를 덮지 않는다(미리보기에서 덮였다)
  assert.equal(supportChatHidden("/plan/talk", false), true, "자율 채팅에서는 떠 있는 고객센터 단추를 숨긴다");
  assert.ok(/aria-label="메시지"/.test(composer) && /aria-label="보내기"/.test(composer));
  // 화면이 부르는 서버는 /api/talk 하나(카드는 기존 길을 그대로 쓴다)
  assert.deepEqual([...talk.matchAll(/fetch\((`|")([^`"$?]+)/g)].map((hit) => hit[2]), ["/api/talk", "/api/talk"], "대화 화면이 부르는 서버는 /api/talk 뿐");
  assert.deepEqual([...new Set([...cards.matchAll(/fetch\((`|")([^`"$?]+)/g)].map((hit) => hit[2]))], ["/api/plan/chat"], "확인 카드는 기존 작성 길(/api/plan/chat)을 그대로 부른다");
}

// ── 2) 작업 카드는 팝업이 아니라 대화 안에서 펼쳐진다 ──
{
  const inlineStart = runCard.indexOf("if (inline) return <section"), popupStart = runCard.indexOf("return <section className={styles.card} data-agent-run-card", inlineStart + 30);
  assert.ok(inlineStart > 0 && popupStart > inlineStart, "채팅 안 펼침이 따로 그려진다");
  const inline = runCard.slice(inlineStart, popupStart), popup = runCard.slice(popupStart);
  assert.ok(!/<dialog|showModal|aria-modal|role="dialog"/.test(inline), "채팅 안 펼침에는 dialog(팝업)가 없다");
  assert.ok(/data-layout="inline"/.test(inline) && /data-agent-run-guide/.test(runCard) && /\{guideBlock\}/.test(inline) && /\{requestCard\(quiet\)\}/.test(inline), "펼친 카드: 안내 · 서버 화면 · 승인 요청 카드([다 했어요])");
  assert.ok(inline.indexOf("{guideBlock}") < inline.indexOf("data-live-room") && inline.indexOf("data-live-room") < inline.indexOf("{requestCard(quiet)}"), "순서: 안내(맨 위) → 화면 → [다 했어요](아래)");
  assert.ok(/<dialog ref=\{dialog\} role="dialog" aria-modal="true"/.test(popup), "기존 팝업 모드는 그대로(dialog)");
  assert.ok(/layout = "popup"/.test(runCard) && /layout: AgentRunLayout = "popup"/.test(remote), "기본은 팝업 — 다른 화면은 바뀌지 않는다");
  assert.ok(/scrollIntoView\(\{ behavior: "smooth", block: "end" \}\)/.test(runCard), "사람 차례가 되면 대화가 그 카드로 스크롤된다");
  assert.ok(/const expanded = inline && active && !gone && \(\(waiting && !quiet\) \|\| peek\)/.test(runCard) && /const quiet = Boolean\(request && !request\.screen\)/.test(runCard), "화면을 직접 만져야 하는 차례에만 저절로 펼친다 — 진행 중 · 앱 승인 · 버튼 승인 · 선택을 기다리는 동안은 접혀 있다(손님이 펼쳐 볼 수 있다)");
  // 화면 위에 얹은 단추가 그 아래 칸을 가리지 않는다 — [확대] 토글은 서버 화면 창 밖에
  const windowStart = inline.indexOf("<div className={styles.window}"), windowEnd = inline.indexOf("</div>", windowStart);
  assert.ok(windowStart > 0 && !/<button/.test(inline.slice(windowStart, windowEnd)), "서버 화면 창 안에는 단추를 얹지 않는다");
  assert.ok(/useAgentWorkRun\(/.test(cards) && /export function useAgentWorkRun\(/.test(remote) && /layout="inline"/.test(remote.slice(remote.indexOf("export function useAgentWorkRun("))), "자율 채팅의 일 카드는 채팅 안 펼침으로 연다");
  assert.ok(!/<dialog|showModal/.test(talk + cards), "자율 채팅 화면에는 dialog 가 없다(시트도 대화 위에 올라오는 영역)");
  assert.ok(/talkPageGate\(\)/.test(page) && /notFound\(\)/.test(page), "화면도 같은 문을 지난다(꺼져 있으면 없는 화면)");
  assert.ok(/pathname\.startsWith\("\/plan\/talk"\)/.test(read("app/plan/PlanShell.tsx")), "자율 채팅은 화면 틀을 스스로 그린다");
}

// ── 3) 카드마다 단추 하나 ──
{
  const part = (name: string) => { const from = cards.indexOf(`function ${name}(`); const next = cards.indexOf("\nfunction ", from + 10); return cards.slice(from, next < 0 ? undefined : next); };
  assert.equal(part("ResultCard").split("<AppButton").length - 1, 1, "결과물 카드: [열기] 하나");
  // 확인 카드 · 작업 카드: 단추들은 한 갈래(조건 사슬 하나) 안에 있다 — 한 상태에 하나만 그려진다
  const confirm = part("ConfirmPlanCard"), confirmChain = braces(confirm, confirm.indexOf("{state.step === \"started\" ?"));
  assert.equal(confirm.split("<AppButton").length, confirmChain.split("<AppButton").length, "확인 카드의 단추는 모두 한 조건 사슬 안에");
  assert.ok(/사업계획서를 지금 만들까요\?/.test(confirm) && />\{state\.step === "failed" \? "다시 만들기" : "만들기"\}</.test(confirm), "확인 카드 문구");
  // 일 카드에는 단추가 없다 — 말 한마디로 이미 시작했다(시작 단추 없음). 손님이 누를 것은 승인 요청 카드(작업 카드 안)뿐이다
  const task = part("WorkCard");
  assert.equal(task.split("<AppButton").length - 1, 0, "일 카드에는 단추가 없다(시작 단추 · 끝난 뒤 단추 모두)");
  assert.ok(!/시작하기|data-talk-start/.test(cards), "대화 카드 어디에도 [시작하기]가 없다");
  assert.equal(part("ValuesCard").split("<AppButton").length - 1, 1, "(예전 대화의) 값 요약 카드: [넣을 내용 보기] 하나");
  // 손님 문구에 내부 말(영어 낱말)이 없다
  for (const [key, text] of Object.entries(TALK_MESSAGES)) assert.ok(!/[A-Za-z]{2,}/.test(text.replace(/AI/g, "")) && /요\.$|요$/.test(text.replace(/\.$/, "요")), `안내 문구는 쉬운 해요체 — ${key}`);
}

// ── 4) 확대 · 밀어 옮기기 — 누른 좌표가 정확하다 ──
{
  const frame = { width: 900, height: 1200 }, room = { width: 300, height: 240 };
  const fit = zoomView(frame, room, "fit"), actual = zoomView(frame, room, "actual");
  assert.deepEqual(fit, { scale: 300 / 900, width: 300, height: 400, maxX: 0, maxY: 160 }, "폭 맞춤: 폭은 창에 맞고 세로로 넘친다");
  assert.deepEqual(actual, { scale: 1, width: 900, height: 1200, maxX: 600, maxY: 960 }, "1배: 서버 화면의 점 하나가 화면의 점 하나");
  assert.equal(zoomView({ width: 320, height: 480 }, { width: 640, height: 300 }, "fit").scale, 1.5, "키우는 것은 1.5배까지");
  assert.deepEqual(zoomView({ width: 0, height: 0 }, room, "fit"), { scale: 0, width: 0, height: 0, maxX: 0, maxY: 0 });
  assert.ok(zoomUseful(frame, room) && !zoomUseful({ width: 320 }, { width: 309 }) && zoomUseful({ width: 320 }, { width: 274 }), "[확대]는 서버 화면이 눈에 띄게 넓을 때만");
  // 손가락을 위로 100 밀면 아래쪽 100 이 보인다. 끝에 닿으면 남은 몫은 서버 화면을 민다(같은 방향)
  assert.deepEqual(panBy({ x: 0, y: 0 }, { dx: 0, dy: -100 }, fit), { pan: { x: 0, y: 100 }, rest: { dx: 0, dy: 0 } });
  assert.deepEqual(panBy({ x: 0, y: 100 }, { dx: 0, dy: -100 }, fit), { pan: { x: 0, y: 160 }, rest: { dx: 0, dy: 40 } }, "아래 끝에서 더 밀면 남은 40 은 서버 화면을 아래로");
  assert.deepEqual(panBy({ x: 0, y: 0 }, { dx: 30, dy: 50 }, actual), { pan: { x: 0, y: 0 }, rest: { dx: -30, dy: -50 } }, "위 · 왼쪽 끝에서 더 당기면 서버 화면을 위 · 왼쪽으로");
  assert.deepEqual(clampPan({ x: 9999, y: -5 }, actual), { x: 600, y: 0 });
  // 어떤 확대 · 어떤 위치에서도: 창 안에서 누른 점 → 서버 화면의 같은 점
  for (const view of [fit, actual]) for (const pan of [{ x: 0, y: 0 }, { x: view.maxX, y: view.maxY }, { x: Math.round(view.maxX / 3), y: Math.round(view.maxY / 2) }]) for (const point of [{ x: 1, y: 1 }, { x: 150, y: 120 }, { x: 299, y: 239 }]) {
    const hit = pointInScreen(point, pan, view);
    const server = { x: hit.x * frame.width, y: hit.y * frame.height };
    assert.ok(Math.abs(server.x - (point.x + pan.x) / view.scale) < 1.6 && Math.abs(server.y - (point.y + pan.y) / view.scale) < 1.6, `누른 자리가 맞다(배율 ${view.scale.toFixed(2)} · 옮김 ${pan.x},${pan.y})`);
    // 화면이 쓰는 식(그림 상자에서 잰 비율)과 같다: (손가락 − 그림 왼쪽) / 그림 폭, 그림 왼쪽 = 창 왼쪽 − 옮긴 거리
    assert.ok(Math.abs(hit.x - (point.x - -pan.x) / view.width) < 1e-9 && Math.abs(hit.y - (point.y - -pan.y) / view.height) < 1e-9);
  }
  assert.deepEqual(pointInScreen({ x: -50, y: 9999 }, { x: 0, y: 0 }, fit), { x: 0, y: 1 }, "그림 밖은 가장자리로");
  assert.ok(/const box = \(image\.current \?\? event\.currentTarget\)\.getBoundingClientRect\(\)/.test(runCard), "화면은 그림 상자에서 비율을 잰다(옮겨도 · 확대해도 같은 식)");
  assert.ok(/panBy\(panNow\.current, \{ dx, dy \}, view\)/.test(runCard) && /moved\.rest\.dy \* scale/.test(runCard), "먼저 창 안에서 옮기고 남은 몫만 서버 화면을 민다");
  assert.deepEqual(fitScreen({ width: 900, height: 600 }, { width: 300, height: 300 }), { width: 300, height: 200 }, "팝업의 맞춤 계산은 그대로");
}

// ── 5) 이 기기의 대화 기록 · 다시 들어왔을 때 ──
{
  assert.equal(talkKey(null), "oneulstart.talk.new"); assert.equal(talkKey("plan_1"), "oneulstart.talk.plan_1");
  const task = { kind: "task", id: "c1", planId: "plan_1", recipeId: "biz-registration", title: "사업자등록", line: "로그인만 직접", rows: [{ label: "상호", value: "달빛" }, { label: 3 }], startable: true, href: "/plan/agent/biz-registration?planId=plan_1" };
  assert.deepEqual(cleanTalkCard(task), { ...task, rows: [{ label: "상호", value: "달빛" }] });
  for (const href of ["https://evil.example/x", "//evil.example", "javascript:alert(1)", "/admin", "/plan/../admin?x=<script>"]) assert.equal(cleanTalkCard({ ...task, href }), null, `바깥 · 이상한 주소의 카드는 버린다 — ${href}`);
  assert.equal(cleanTalkCard({ ...task, kind: "popup" }), null);
  assert.deepEqual((cleanTalkCard({ ...task, outcome: { status: "done", line: "접수했어요", label: "접수 번호", value: "OS-1", extra: "x" } }) as { outcome?: unknown }).outcome, { status: "done", line: "접수했어요", label: "접수 번호", value: "OS-1" });
  // 일 카드 — 시작 주소는 https 만, 작업 번호 · 설명서 이름은 글자 모양만. 모르는 칸은 버린다
  const work = { kind: "work", id: "w1", title: "가게 영업시간 확인", line: "영업시간만 읽어 올게요.", goal: "가게 영업시간 확인", startUrl: "https://shop.example/", runId: "run-0123456789abcdef0123", at: 5, extra: "x" };
  assert.deepEqual(cleanTalkCard(work), { kind: "work", id: "w1", title: "가게 영업시간 확인", line: "영업시간만 읽어 올게요.", goal: "가게 영업시간 확인", startUrl: "https://shop.example/", runId: "run-0123456789abcdef0123", at: 5 });
  assert.equal((cleanTalkCard({ ...work, startUrl: "http://10.0.0.1/", runId: "../x", recipeId: "A B" }) as Record<string, unknown>).startUrl, undefined, "이상한 주소 · 번호는 버린다");
  assert.equal(cleanTalkCard({ ...work, goal: "" }), null);
  assert.ok(talkHistory([{ id: "5", role: "assistant", text: "", at: 5, cards: [cleanTalkCard({ ...work, outcome: { status: "done", line: "평일 10시~20시예요" } })!] }])[0].text.includes("맡은 일의 결과: 가게 영업시간 확인 — 평일 10시~20시예요"), "끝난 일은 결과를 적어 보낸다");
  const raw = [{ id: "a", role: "user", text: "안녕", at: 1 }, { id: "b", role: "assistant", text: "", at: 2 }, { id: "c", role: "system", text: "x", at: 3 }, { id: "d", role: "assistant", text: "", at: 4, cards: [task], choices: ["가", "", 3] }, "junk", { id: "e", role: "assistant", text: "답", at: "어제" }];
  const kept = cleanTalkMessages(raw);
  assert.deepEqual(kept.map((message) => message.id), ["a", "d"], "모양이 틀린 말 · 빈 말은 버린다");
  assert.deepEqual(kept[1].choices, ["가"]);
  assert.equal(cleanTalkMessages(Array.from({ length: 500 }, (_, index) => ({ id: `m${index}`, role: "user", text: "말", at: index }))).length, 200, "200개까지만 둔다");
  const messages: TalkMessage[] = [{ id: "1", role: "user", text: "사업자등록 해 줘", at: 1 }, { id: "2", role: "assistant", text: "준비했어요.", at: 2, cards: [cleanTalkCard(task)!] }, { id: "3", role: "assistant", text: "지금은 답하지 못했어요.", at: 3, failed: true }];
  assert.deepEqual(talkHistory(messages), [{ role: "user", text: "사업자등록 해 줘" }, { role: "assistant", text: "준비했어요.\n(화면에 보여 준 카드: 사업자등록 값 요약)" }], "AI 에게는 글만 — 카드는 한 줄로, 실패 안내는 빼고");
  assert.ok(talkHistory([{ id: "4", role: "assistant", text: "", at: 4, cards: [cleanTalkCard({ ...task, outcome: { status: "done", line: "접수했어요", label: "접수 번호", value: "OS-1" } })!] }])[0].text.includes("작업 결과: 사업자등록 — 접수했어요 · 접수 번호 OS-1"), "끝난 작업은 결과를 적어 보낸다");

  const business = (over: Partial<TalkBusiness>): TalkBusiness => ({ planId: "p", title: "달빛", revision: 1, known: [], guessed: [], open: [], keys: [], hasDirection: false, hasPlan: false, ready: true, ...over });
  assert.equal(talkResume(null), null);
  assert.deepEqual(talkResume(business({ open: [{ key: "budget", label: "준비 예산", question: "?", choices: [] }] })), { done: "사업 내용을 적어 뒀어요", next: "준비 예산 정하기", say: "이어서 정할게요" });
  assert.deepEqual(talkResume(business({})), { done: "사업 내용을 다 정했어요", next: "사업계획서 만들기", say: "사업계획서 만들어 줘" });
  assert.deepEqual(talkResume(business({ hasPlan: true })), { done: "사업계획서까지 만들었어요", next: "사업자등록", say: "사업자등록 해 줘" });
  assert.ok(/data-talk-resume/.test(talk) && talk.split("<AppButton").length - 1 === 1, "다시 들어왔을 때: 한 줄 + 단추 하나");
  assert.ok(/어떤 사업을 하고 싶으세요\? 대충 말해도 돼요\./.test(talk) && /const STARTERS = \[[^\]]*\]/.test(talk) && talk.match(/const STARTERS = \[([^\]]*)\]/)![1].split('", "').length === 4, "빈 화면: 한 줄 + 예시 칩 네 개");
}

// ── 6) 생김새는 기존 채팅과 같다(2026-12-04 사장님: "UIUX가 왜 기존 채팅이랑 달라?") ──
{
  const intakeCss = read("app/plan/chat/intake.module.css");
  // 기존 채팅(한 칸 대화)의 가운데 기둥 — 그 숫자를 여기서 읽어 견준다(한쪽만 바뀌면 여기서 걸린다)
  const studioColumn = intakeCss.match(/\[data-focus\] \.inputContent \{ width: 100%; max-width: (\d+px); padding: \d+px (\d+px)/);
  const studioComposer = intakeCss.match(/\[data-focus\] \.composer \{ width: 100%; max-width: (\d+px); margin-inline: auto; padding: 0 (\d+px)/);
  assert.ok(studioColumn && studioComposer && studioColumn[1] === studioComposer[1], "기존 채팅의 기둥 폭을 읽었다");
  const rule = (selector: string) => { const hit = css.match(new RegExp(`(?:^|\\n)\\.${selector} \\{([^}]*)\\}`)); assert.ok(hit, `자율 채팅 스타일에 .${selector} 가 있다`); return hit![1]; };
  for (const selector of ["lines", "empty", "dock"]) {
    assert.ok(new RegExp(`max-width: ${studioColumn![1]};`).test(rule(selector)) && /margin(-inline)?: (0 )?auto/.test(rule(selector)), `.${selector} 는 기존 채팅과 같은 가운데 기둥(${studioColumn![1]}) 안에 있다`);
    assert.ok(new RegExp(`padding(-inline)?: [^;]*\\b${studioColumn![2]}\\b`).test(rule(selector)), `.${selector} 의 좌우 여백은 기존 채팅과 같다(${studioColumn![2]})`);
  }
  // 기둥보다 넓은 max-width 를 어디에도 두지 않는다(옆 창인 시트는 뺀다)
  for (const [, selector, body] of css.matchAll(/(?:^|\n)\s*([^{}@\n]+) \{([^}]*)\}/g)) {
    if (/\.sheet\b/.test(selector)) continue;
    for (const [, value] of body.matchAll(/max-width: (\d+)px/g)) assert.ok(Number(value) <= parseInt(studioColumn![1], 10), `${selector.trim()} 의 max-width ${value}px 가 기둥(${studioColumn![1]})보다 넓다`);
  }
  // 같은 화면 틀 — 왼쪽 좁은 줄 · 둥근 판 · 배경 · 서랍은 기존 채팅과 같은 컴포넌트가 그린다(따로 그리지 않는다)
  assert.ok(/import BusinessAppChrome, \{ type ChromeMenu \} from "\.\.\/BusinessAppChrome"/.test(frameSource) && /<BusinessAppChrome [^>]*showRail=\{false\}[^>]*\bhero\b[^>]*rail=\{/.test(frameSource.replace(/\n\s*/g, " ")), "화면 틀은 기존 채팅과 같은 BusinessAppChrome(좁은 줄 + 그라데이션 판)");
  assert.ok(/className=\{`\$\{frame\.page\} \$\{styles\.page\}`\}/.test(frameSource) && /import frame from "\.\.\/chat\/page\.module\.css"/.test(frameSource), "바깥 틀(main)도 기존 채팅과 같은 것");
  assert.ok(/import studio from "\.\.\/studio\/Studio\.module\.css"/.test(frameSource) && ["mHead", "round44", "namePill", "topBar", "chatHead", "bizName", "bizTitle", "tool"].every((name) => frameSource.includes(`studio.${name}`)), "머리줄은 기존 채팅의 머리줄 모양(휴대폰 44 원 · 이름 알약, PC 48 막대)을 그대로 쓴다");
  // 진짜 화면 · 들어가는 동안 · 로그인 안내가 모두 같은 틀
  for (const [name, source] of [["Talk.tsx", talk], ["loading.tsx", read("app/plan/talk/loading.tsx")], ["TalkLogin.tsx", read("app/plan/talk/TalkLogin.tsx")]]) assert.ok(/<TalkFrame /.test(source) && !/<main/.test(source), `${name} 는 TalkFrame 안에 그린다`);
  // 색은 토큰만 · 공용 단추의 글자를 덮지 않는다(운영 빌드에서 단추 글자가 가늘어졌다)
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(bare), "자율 채팅 스타일에 날 색이 없다(--app-* 토큰만)");
  assert.ok(!/\.page :is\([^)]*button[^)]*\) \{[^}]*font:/.test(bare) && !/\.page button \{[^}]*font/.test(bare), "화면 전체의 단추 글자를 덮어쓰지 않는다(AppButton 글자가 바뀐다)");
  assert.ok(!/\.page::before/.test(bare), "배경은 화면 틀(AppChrome .hero)이 맡는다 — 따로 그리지 않는다");
  // 결과물 시트는 대화 칸 안에서 열린다 — 입력창은 그 칸 밖(아래)이라 가려질 수 없다
  const room = talk.indexOf("className={styles.room}"), sheetAt = talk.indexOf("data-talk-sheet"), dock = talk.indexOf("className={styles.dock}");
  assert.ok(room > 0 && room < sheetAt && sheetAt < dock && /\.room \{[^}]*position: relative/.test(css), "시트는 대화 칸(.room) 안, 입력창(.dock)은 그 아래");
}

// ── 7) 대신 하는 화면은 기본으로 접혀 있다 · 본인확인은 입력 카드 한 번 · 그동안에도 대화는 이어진다 ──
{
  const inlineStart = runCard.indexOf("if (inline) return <section"), popupStart = runCard.indexOf("return <section className={styles.card} data-agent-run-card", inlineStart + 30);
  const inline = runCard.slice(inlineStart, popupStart);
  const folded = inline.slice(inline.lastIndexOf("</> : <>"));
  assert.ok(folded.length > 20 && !/<img|styles\.thumb|styles\.window|liveScreen\(/.test(folded), "접힌 카드에는 서버 화면 그림이 없다(미리보기도 없다) — 상태 한 줄만");
  assert.ok(/role="status"/.test(folded) && /\{foldedLine\}/.test(folded), "접힌 카드: 상태 한 줄");
  assert.ok(/const peek(Button)? = /.test(runCard) && /data-agent-run-open=""[^>]*>화면 보기</.test(runCard) && /setPeek\(true\)/.test(runCard), "[화면 보기]로 펼칠 수 있다");
  assert.ok(/const \[peek, setPeek\] = useState\(false\)/.test(runCard), "처음에는 접혀 있다");
  // 앱 승인을 기다리는 차례 — 한 줄 + [인증했어요]. 화면은 펼치지 않는다
  assert.ok(/const approve = waiting && !gone && state\?\.handoff\?\.approve \? state\.handoff : null/.test(runCard), "앱 승인 차례는 작업 상태(handoff.approve)에서 읽는다");
  assert.ok(/\{quiet \? requestCard\(true\) : /.test(folded) && /approve \? IDENTITY_APPROVED_LABEL : HANDOFF_DONE/.test(runCard), "승인 차례: 접힌 카드에 승인 요청 카드 하나([인증했어요])");
  assert.equal(folded.split("<AppButton").length - 1, 0, "접힌 카드의 주 단추는 그것 하나(따로 그리는 AppButton 없음)");
  // 본인확인 입력 카드 — 값이 가는 곳은 한 곳, 이 기기 · 대화 · 분석에 남기지 않는다
  const idCard = read("components/agent-identity-card.tsx");
  assert.deepEqual([...new Set([...idCard.matchAll(/fetch\((`|")([^`"$?]+)/g)].map((hit) => hit[2]))], ["/api/agent/identity"], "본인확인 값이 가는 곳은 /api/agent/identity 하나");
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|track\(|analytics|console\./.test(idCard), "입력 카드는 이 기기 저장소 · 분석 · 콘솔에 아무것도 남기지 않는다");
  assert.ok(!/\bvalue=\{|defaultValue=/.test(idCard) && /form\.current\?\.reset\(\)/.test(idCard), "입력칸 값은 상태에 두지 않고(비제어), 보낸 뒤 비운다");
  assert.ok(!/useState<[^>]*(name|birth|phone)[^>]*>\(/.test(idCard.replace(/field\?: Field/g, "")), "이름 · 생년월일 · 번호를 상태에 두지 않는다");
  assert.equal(idCard.split("<AppButton").length - 1, 1, "입력 카드: 단추 하나");
  assert.equal(idCard.split("<TextField").length - 1, 3, "입력 카드: 이름 · 생년월일 · 휴대폰 번호 세 칸");
  assert.ok(/onSaved\(\): void/.test(idCard) && !/onSaved\([a-z]/.test(idCard), "맡겼다는 사실만 위로 알린다(값은 넘기지 않는다)");
  // 대화 쪽은 값을 모른다 — 카드가 대신 보내는 말은 정해진 한마디
  const part = (name: string) => { const from = cards.indexOf(`function ${name}(`); const next = cards.indexOf("\nfunction ", from + 10); return cards.slice(from, next < 0 ? undefined : next); };
  const task = part("WorkCard");
  assert.ok(/onSay\(IDENTITY_SAID\)/.test(task) && !/onSay\((?!IDENTITY_SAID\))/.test(task.replace("onSay(text: string): void", "")), "작업 카드가 대화에 보내는 말은 정해진 한마디뿐");
  assert.ok(/<AgentIdentityCard app=\{card\.identity\.app\} onSaved=\{\(\) =>/.test(task), "본인확인이 있는 일은 입력 카드를 거친다(값을 받지 않는 콜백)");
  assert.ok(/agentIdentityAsk\(\)\.then\(\(answer\) => \{ if \(answer === "ask"\) setForm\(true\); else void begin\(\); \}\)/.test(task) && /body\.saved !== true && body\.available === true \? "ask" : "go"/.test(idCard), "이미 맡겼으면 다시 묻지 않고, 맡을 수 없으면(금고 꺼짐) 묻지 않고 지금 방식으로 시작한다");
  assert.ok(!/name="(name|birth|phone)"/.test(talk + cards), "대화 화면 · 카드 파일에는 본인확인 입력칸이 없다");
  // 대행이 도는 동안에도 입력창은 그대로 — 입력창은 작업 상태를 보지 않고, 작업 카드는 대화 줄 안에 있다
  const start = talk.indexOf("<form className={styles.composer}"), composer = talk.slice(start, talk.indexOf("</form>", start));
  assert.ok(!/\b(run|agent|identity|asking|task|handoff|approve)\b/i.test(composer.replace(/placeholder=\{[^}]*\}/, "")), "입력창은 서버 작업 · 본인확인 상태를 보지 않는다");
  assert.ok(!/position:\s*fixed|inset:\s*0/.test(read("components/agent-identity-card.module.css")), "입력 카드는 화면을 덮지 않는다(대화 안 카드)");
  const runCss = read("components/agent-run-card.module.css");
  for (const rule of runCss.match(/[^{}]*\.inline(?!\[data-big\])[^{}]*\{[^}]*\}/g) ?? []) assert.ok(!/position:\s*fixed/.test(rule), `접힌 · 펼친 작업 카드는 대화를 덮지 않는다 — ${rule.slice(0, 50)}`);
}

console.log("talk-screen: 입력창 · 채팅 안 작업 카드 · 카드 단추 · 확대 좌표 · 기기 기록 · 기존 채팅과 같은 생김새 · 접힌 대행 화면과 본인확인 카드 통과");
