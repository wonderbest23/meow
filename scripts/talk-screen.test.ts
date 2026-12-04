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
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const talk = read("app/plan/talk/Talk.tsx"), cards = read("app/plan/talk/TalkCards.tsx"), css = read("app/plan/talk/talk.module.css");
const runCard = read("components/agent-run-card.tsx"), remote = read("components/agent-remote.tsx"), page = read("app/plan/talk/page.tsx");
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
  assert.ok(/\.composer \{[^}]*z-index: 5/.test(css) && /\.sheet \{[^}]*z-index: 4/.test(css) && /\.sheet \{[^}]*bottom: calc\(76px/.test(css), "시트는 입력창 위에서 끝나고 입력창이 그 위에 있다");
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
  assert.ok(/data-layout="inline"/.test(inline) && /data-agent-run-guide/.test(runCard) && /\{guideBlock\}/.test(inline) && /\{doneButton\}/.test(inline), "펼친 카드: 안내 · 서버 화면 · [다 했어요]");
  assert.ok(inline.indexOf("{guideBlock}") < inline.indexOf("data-live-room") && inline.indexOf("data-live-room") < inline.indexOf("{doneButton}"), "순서: 안내(맨 위) → 화면 → [다 했어요](아래)");
  assert.ok(/<dialog ref=\{dialog\} role="dialog" aria-modal="true"/.test(popup), "기존 팝업 모드는 그대로(dialog)");
  assert.ok(/layout = "popup"/.test(runCard) && /layout: AgentRunLayout = "popup"/.test(remote), "기본은 팝업 — 다른 화면은 바뀌지 않는다");
  assert.ok(/scrollIntoView\(\{ behavior: "smooth", block: "end" \}\)/.test(runCard), "사람 차례가 되면 대화가 그 카드로 스크롤된다");
  assert.ok(/const expanded = inline && active && !gone && \(waiting \|\| peek\)/.test(runCard), "사람 차례에는 펼치고, 진행 중에는 접는다(손님이 펼쳐 볼 수 있다)");
  // 화면 위에 얹은 단추가 그 아래 칸을 가리지 않는다 — [확대] 토글은 서버 화면 창 밖에
  const windowStart = inline.indexOf("<div className={styles.window}"), windowEnd = inline.indexOf("</div>", windowStart);
  assert.ok(windowStart > 0 && !/<button/.test(inline.slice(windowStart, windowEnd)), "서버 화면 창 안에는 단추를 얹지 않는다");
  assert.ok(/useAgentRemoteRun\([^)]*undefined, "inline"/.test(cards.replace(/\n\s*/g, " ")), "자율 채팅의 작업 카드는 채팅 안 펼침으로 연다");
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
  const task = part("TaskCard"), taskChain = braces(task, task.indexOf("{!live ? null"));
  assert.equal(task.split("<AppButton").length, taskChain.split("<AppButton").length, "작업 카드의 단추는 모두 한 조건 사슬 안에");
  assert.ok(/data-outcome="done"/.test(task) && !/<AppButton/.test(task.slice(task.indexOf('data-outcome="done"'), task.indexOf("</section>", task.indexOf('data-outcome="done"')))), "끝난 작업 카드에는 단추가 없다");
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

console.log("talk-screen: 입력창 · 채팅 안 작업 카드 · 카드 단추 · 확대 좌표 · 기기 기록 통과");
