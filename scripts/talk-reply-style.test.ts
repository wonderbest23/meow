import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plainText } from "../lib/talk/bubbles";
import { TALK_RULES } from "../lib/talk/prompt";
import { boldOnce, REPLY_FORMAT, REPLY_STYLE_RULES, replyStyleText, reusedFromRows, reusedLine, reusedNote } from "../lib/talk/reply-style";

/*
 * 답변 방식 — 명세 01 §3-3(LOG 0001 · 0005 · 0012 · 0017 [확인] 모양) · ② C-13~15 · 18 · 20, 10 §12-5-a [본 것] 굵은 글.
 *   지침   일 결과 = 말풍선 둘(한 일 + 손님이 할 일 하나 / 그동안 할 것 + 예전 값 + 번호 목록 "무엇: 보기 / 보기") · 찾아보기 = 결론 → 대안 → 이유, 숫자에 출처 ·
 *          손님 할 일은 말풍선 마지막 문장 · 물을 것이 둘 이상이면 번호 목록(셋까지) · 서식은 굵게(말풍선에 한 번) · 목록 · "항목: 내용"만
 *   엔진   도구가 손님이 이번 말에 말하지 않은 예전 값을 쓰면 "(전에 말씀하신 ○○은 그대로 쓸게요)" 한 줄 — AI 가 빠뜨려도
 *   화면   굵게는 말풍선마다 첫 한 번만, 나머지 표시는 지운다
 */
const style = TALK_RULES.find((rule) => rule.id === "style"), format = TALK_RULES.find((rule) => rule.id === "format");
assert.ok(style && style.text === replyStyleText(), "지침 표에 답변 방식 한 덩어리(lib/talk/reply-style.ts 에서)");
assert.equal(format?.text, REPLY_FORMAT, "서식 규칙도 같은 곳에서");
assert.match(REPLY_FORMAT, /\*\*bold\*\* at most once per message bubble/, "굵게는 말풍선에 한 번까지");
assert.match(REPLY_FORMAT, /no # headings/); assert.match(REPLY_FORMAT, /no tables/); assert.match(REPLY_FORMAT, /no `code`/); assert.match(REPLY_FORMAT, /"항목: 내용"/);
const want: Array<[string, RegExp]> = [
  ["work-result", /two bubbles/], ["work-result", /what you did and the one thing the founder must do/], ["work-result", /그동안/],
  ["search", /conclusion first, then what can be done instead, then the reason/], ["search", /source in the same sentence/],
  ["last-action", /last sentence of that bubble/], ["questions", /numbered list/], ["questions", /무엇: 보기 \/ 보기/], ["questions", /no more than three/],
  ["either-or", /one question with two options/],
];
for (const [id, pattern] of want) assert.match(REPLY_STYLE_RULES.find((rule) => rule.id === id)?.text ?? "", pattern, `${id}: ${pattern}`);
assert.ok(REPLY_STYLE_RULES.every((rule) => !/[가-힣]{2,} 해요\b/.test(rule.id)), "규칙 id 는 영어 짧은 이름");

// ── 화면: 굵게 한 번 ──
assert.deepEqual(boldOnce("결론은 **안 돼요**. 그리고 **이것**도"), [{ text: "결론은 " }, { text: "안 돼요", bold: true }, { text: ". 그리고 이것도" }], "첫 굵게만, 나머지는 표시만 지움");
assert.deepEqual(boldOnce("그냥 글"), [{ text: "그냥 글" }]);
assert.equal(plainText("가 **나** # 다"), "가 나 # 다", "기본은 지금처럼 굵게 표시를 지운다");
assert.equal(plainText("가 **나**", { keepBold: true }), "가 **나**", "말풍선용은 굵게 표시를 남긴다(boldOnce 가 한 번만)");
assert.equal(plainText("## 제목\n| a |\n|---|", { keepBold: true }).includes("#"), false, "제목 · 표는 그대로 평문으로");

// ── 엔진: 예전 값 다시 씀 ──
assert.equal(reusedLine(["상호", "업종"]), "(전에 말씀하신 상호 · 업종은 그대로 쓸게요)", "받침 없는 끝 → 는/은 맞춤");
assert.equal(reusedLine(["개업일"]), "(전에 말씀하신 개업일은 그대로 쓸게요)");
assert.equal(reusedLine(["상호"]), "(전에 말씀하신 상호는 그대로 쓸게요)");
const rows = [{ label: "상호", value: "냥냥커피" }, { label: "업종", value: "카페", guess: true }, { label: "주소", value: "서울 마포구" }];
assert.deepEqual(reusedFromRows(rows, "홈택스 사업자 등록 해 줘"), ["상호", "주소"], "짐작이 아니고 이번 말에 없던 값");
assert.deepEqual(reusedFromRows(rows, "냥냥커피로 등록해 줘"), ["주소"], "이번 말에 나온 값은 빼고");
assert.equal(reusedNote(["상호"], "네, 맡을게요."), "(전에 말씀하신 상호는 그대로 쓸게요)", "AI 가 빠뜨리면 엔진이 붙인다");
assert.equal(reusedNote(["상호"], "전에 말씀하신 상호는 그대로 쓸게요."), null, "AI 가 이미 말했으면 붙이지 않는다");
assert.equal(reusedNote([], "네"), null);

// ── 연결 ──
const engine = readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8");
assert.ok(/reusedNote\(turn\.reused \?\? \[\], final\)/.test(engine), "엔진은 차례 끝에 예전 값 한 줄을 확인한다");
const tools = readFileSync(new URL("../lib/talk/tools.ts", import.meta.url), "utf8");
assert.ok(/\(context\.turn\.reused \?\?= \[\]\)\.push\(\.\.\.reusedFromRows\(card\.rows, context\.turn\.message \?\? ""\)\)/.test(tools), "카드 값을 쓰는 도구가 다시 쓴 값을 알린다");
const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
assert.ok(/boldOnce\(/.test(talk) && /<strong>/.test(talk), "화면은 말풍선마다 굵게 한 번");
// 확정 답의 말풍선(parts — lib/talk/stream-events.ts)도 굵게 표시를 남겨 화면이 한 번만 굵게 한다
assert.ok(/talkBubbles\([^;]*\{ keepBold: true(, keepCode: true)? \}\)/.test(talk), "말풍선은 parts 로 자르고 굵게 표시를 남긴다(코드 칸 표시도 — 실측 12-25-c)");
console.log("talk-reply-style: ok");
