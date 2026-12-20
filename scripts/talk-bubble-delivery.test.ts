import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiBubbles } from "../lib/talk/bubbles";
import { epochChanged, placeLive } from "../lib/talk/seq-sync";
import { mv, px } from "../lib/measured/index.mjs";

/*
 * 규칙 — 답 말풍선이 오는 모양(참고 앱 실측 · 앱 코드. 저장소 밖 행동 표 03 가 · 명세 21 S1 · S2 · 02 §3-3).
 *   1) 최종 답은 글자가 흘러나오지 않고 말풍선 단위로 한꺼번에 — 흘러나오는 동안 보이는 말풍선은 다 쓴(더는 바뀌지 않는) 것뿐이고,
 *      한 번 보인 말풍선은 글자가 늘거나 사라지지 않는다. 첫 말풍선이 보일 때까지는 '생각하는 중' 덩어리가 '답 쓰는 중'으로 돈다
 *   2) 위로 올려 읽는 동안 새 답이 오면 입력창 위 작은 알약(얼굴 + 답 첫머리) — 누르면 맨 아래로. 알약이 뜨면 ∨ 원 대신
 *   3) 한 말풍선이 400자를 넘으면 문장 끝에서 자른다 — 상한은 실측 표(lib/measured/registry.json)에서, 화면 · 알림 수 · 서버 parts 가 같은 함수
 *   4) 실시간 말 — 앞 번호가 이어지면 바로 붙이고, 비면 빈 곳만 받고(afterSeq), 기록 번호 체계(epoch)가 바뀌면 처음부터
 *   5) 목록은 한 말풍선에 — 상한을 넘으면 먼저 목록 앞에서 자르고, 목록 혼자 넘을 때만 항목 사이에서, 항목 하나가 넘을 때만 그 항목 안 문장 끝에서(앞 글 길이 × 항목 수 × 항목 길이 × 뒤 글 × 표시 × 사이 줄)
 * 화면 쪽(실제 크롬 · 가짜 AI 375px): scripts/ui-rules.d/bubble-delivery.mjs
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const T0 = Date.parse("2026-12-06T09:00:00Z");
type Msg = import("../lib/talk/protocol").TalkMessage;

/** 흘려 보내기 — 글을 n 글자씩 */
const chunks = (text: string, n: number) => { const out: string[] = []; for (let i = 0; i < text.length; i += n) out.push(text.slice(i, i + n)); return out; };
const SENTENCE = "오늘은 가게 앞 거리에서 지나가는 사람을 세어 보고 시간대별로 적어 둘게요. ";
const SAMPLES = [
  "이번 주에 바로 해 볼 수 있는 대책 세 가지예요.\n\n1. 무엇을: 묶음 할인을 붙여요\n   - 어떻게: 계산대 옆에 안내를 올려요\n2. 무엇을: 단골에게 안내를 보내요\n\n원하시면 가격표를 바로 만들어 드릴게요.",
  "네, 맡을게요.\n\n먼저 **기상청**을 열어 볼게요.\n\n- 오늘\n- 내일\n\n끝났어요.",
  `${SENTENCE.repeat(14).trim()}\n\n짧은 끝 문단이에요.`,
  "자세히는 [기상청 날씨](https://www.weather.go.kr/w/index.do) 에서 보세요.\n\n12. 열두 번째 줄\n\n그다음이에요.",
  "한 문단짜리 답이에요.",
  "다음 셋이에요:\n\n1\n\n1. 가\n\n2. 나",
];

async function main() {
  type Stream = typeof import("../lib/talk/stream-events");
  type Thinking = typeof import("../lib/talk/thinking");
  const S = await import("../lib/talk/stream-events") as Stream & { settledBubbles?: (text: string, options?: { keepBold?: boolean }) => string[]; talkWriting?: (messages: readonly Msg[], streaming: string | null) => string | null };
  const T = await import("../lib/talk/thinking") as Thinking & { THINKING_WORDS: Thinking["THINKING_WORDS"] & { write?: string } };
  const talk = read("app/plan/talk/Talk.tsx");

  await rule("1) 최종 답은 말풍선 단위로 한꺼번에 — 보이는 말풍선은 다 쓴 것뿐이고 한 번 보인 말풍선은 글자가 늘지 않는다", () => {
    assert.equal(typeof S.settledBubbles, "function", "lib/talk/stream-events.ts settledBubbles(흘러나오는 동안 보일 말풍선) 가 없어요");
    const settled = S.settledBubbles!;
    for (const sample of SAMPLES) for (const size of [1, 3, 5, 17]) {
      const final = S.talkBubbles(sample, S.bubbleParts(sample), { keepBold: true });
      let text = "", before: string[] = [];
      for (const piece of chunks(sample, size)) {
        text += piece;
        const shown = settled(text, { keepBold: true });
        assert.ok(shown.length >= before.length, `보인 말풍선이 사라졌어요(${size}글자씩 · ${JSON.stringify(text.slice(-30))})`);
        shown.forEach((bubble, index) => assert.equal(bubble, final[index], `보인 말풍선은 다 쓴 것 — 최종 답의 ${index + 1}번째와 같아야 해요(${size}글자씩)`));
        before = shown;
      }
      assert.equal(settled(sample).length, Math.max(0, final.length - 1), "마지막 말풍선은 확정 답(assistant)이 와야 보인다 — 끝까지 다 썼는지 흐름만으로는 모른다");
    }
    assert.match(talk, /streaming === message\.id && !message\.parts \? settledBubbles\(message\.text, \{ keepBold: true \}\) : talkBubbles\(message\.text, message\.parts, \{ keepBold: true \}\)/, "화면은 흘러나오는 답을 다 쓴 말풍선만 그린다(확정 답이 오면 parts 로 전부)");
    assert.ok(!/holdPartial\(message\.text\)/.test(talk), "자라는 글을 그대로 그리는 길이 남아 있어요");
    // 첫 말풍선이 보일 때까지 덩어리는 '답 쓰는 중'으로 돈다(기록에는 적지 않는다 — 'N초 동안 생각함'은 답이 처음 보인 때까지)
    assert.equal(typeof S.talkWriting, "function", "lib/talk/stream-events.ts talkWriting(아직 보이는 말풍선이 없는 흐르는 답) 이 없어요");
    assert.ok(T.THINKING_WORDS.write, "THINKING_WORDS.write('답 쓰는 중') 가 없어요");
    let answer: Msg = { id: "u1-a", role: "assistant", text: "", at: T0, thinking: T.thinkingStart(T0) };
    answer = T.thinkingOn(answer, { type: "activity", state: "thinking", label: "생각 중…", typing: true }, T0 + 3_000);
    answer = { ...answer, text: "이번 주에 바로 해 볼 수 있는" };
    assert.equal(S.talkWriting!([answer], "u1-a"), "u1-a");
    const writing = T.thinkingPlan([answer], { streaming: "u1-a", writing: S.talkWriting!([answer], "u1-a") } as never).top.get("u1-a")!;
    assert.equal(writing.state, "live", "말풍선이 아직 없으면 덩어리는 도는 중");
    assert.equal(writing.lines.at(-1)?.text, T.THINKING_WORDS.write, "마지막 줄 '답 쓰는 중'");
    assert.ok(!answer.thinking!.lines.some((line) => line.text === T.THINKING_WORDS.write), "'답 쓰는 중'은 그릴 때만(기록에 적지 않는다)");
    // 2026-12-09 점검 5차 H: 'N초 동안 생각함'은 보낸 때부터 답이 처음 보인 때(다 쓴 첫 말풍선)까지 — 입력 중 소식(3초)이 아니라 첫 말풍선이 보인 5초(scripts/rule-thinking-time-fixed.test.ts)
    const more = " 대책이에요.\n\n둘째 문단을 쓰는 중이에요";
    answer = { ...T.thinkingOn(answer, { type: "text", text: more }, T0 + 5_000), text: `${answer.text}${more}` };
    assert.equal(S.talkWriting!([answer], "u1-a"), null, "첫 말풍선이 보이면 쓰는 중이 아니다");
    const done = T.thinkingPlan([answer], { streaming: "u1-a", writing: S.talkWriting!([answer], "u1-a") } as never).top.get("u1-a")!;
    assert.equal(done.state, "done"); assert.equal(T.thinkingHead(done), "5초 동안 생각함", "요약은 답이 처음 보인 때까지");
    assert.equal(S.talkWriting!([{ ...answer, text: "짧", parts: [] }], "u1-a"), null, "확정 답이 왔으면 쓰는 중이 아니다");
    assert.equal(S.talkWriting!([{ ...answer, text: "", cards: [{ kind: "work", id: "w", title: "일", line: "", goal: "일" }] } as Msg], "u1-a"), null, "카드가 떴으면 덩어리는 끝(카드가 보인다)");
    assert.match(talk, /writing: talkWriting\(messages, streaming\)/, "화면이 덩어리 자리에 쓰는 중을 넘긴다");
  });

  await rule("2) 위로 올린 채 새 답이 오면 입력창 위 알약(얼굴 + 답 첫머리) — 누르면 맨 아래로, 알약이 뜨면 ∨ 대신", async () => {
    type NewAnswer = { answerMark: (messages: readonly Msg[], streaming: string | null) => { id: string | null; count: number }; newAnswerPreview: (messages: readonly Msg[], streaming: string | null, mark: { id: string | null; count: number }) => { id: string; text: string } | null };
    const N = await import("../lib/talk/new-answer" as string).catch(() => null) as NewAnswer | null;
    assert.ok(N, "lib/talk/new-answer.ts(새 답 알약 판단 한 곳) 가 없어요");
    const said = (id: string, text: string, at: number): Msg => ({ id, role: "user", text, at });
    const base: Msg[] = [said("u1", "물어볼게요", T0), { id: "u1-a", role: "assistant", text: "첫 답이에요.\n\n둘째 말풍선이에요.", at: T0 + 1, parts: [8] }, said("u2", "또 물어볼게요", T0 + 2)];
    const mark = N!.answerMark(base, null);
    assert.deepEqual(mark, { id: "u1-a", count: 2 }, "위로 올리기 시작할 때 보이던 마지막 말풍선 자리");
    assert.equal(N!.newAnswerPreview(base, null, mark), null, "새 답이 없으면 알약 없음");
    const growing: Msg = { id: "u2-a", role: "assistant", text: "**새 답**의 첫 문장이에요.\n그다음 줄", at: T0 + 3 };
    assert.equal(N!.newAnswerPreview([...base, growing], "u2-a", mark), null, "아직 다 쓰지 않은 말풍선은 미리 보이지 않는다(화면과 같은 규칙)");
    const next = { ...growing, text: `${growing.text}\n\n이어서 쓰는 중` };
    assert.deepEqual(N!.newAnswerPreview([...base, next], "u2-a", mark), { id: "u2-a", text: "새 답의 첫 문장이에요." }, "새 답 첫 말풍선의 첫 줄 · 서식 표시 없이");
    const later = N!.answerMark([...base, next], "u2-a");
    assert.deepEqual(later, { id: "u2-a", count: 1 });
    assert.deepEqual(N!.newAnswerPreview([...base, { ...next, text: `${next.text} 끝.`, parts: [next.text.indexOf("이어서")] }], null, later)?.text, "이어서 쓰는 중 끝.", "같은 답에 말풍선이 더 오면 그 말풍선");
    assert.equal(N!.newAnswerPreview([said("u9", "다른 대화", T0)], null, mark), null, "기준 말이 사라졌으면(되감기 · 다시 받기) 알약 없음");
    assert.equal(N!.newAnswerPreview([...base, { id: "r1", role: "user", text: "결과", at: T0 + 4, report: { runId: "x" } }], null, mark), null, "숨은 결과 차례 · 손님 말은 새 답이 아니다");
    const first = N!.newAnswerPreview([said("u1", "처음", T0), { id: "u1-a", role: "assistant", text: "처음 답", at: T0 + 1, parts: [] }], null, { id: null, count: 0 });
    assert.equal(first?.text, "처음 답", "올릴 때 답이 하나도 없었으면 첫 답이 새 답");
    // 화면 — 알약은 ∨ 자리에, 누르면 맨 아래로(latest)
    assert.match(talk, /\{away && \(fresh \? <TalkNewAnswer text=\{fresh\.text\} onOpen=\{latest\} \/> : <button type="button" className=\{styles\.latest\}/, "위로 올렸을 때 새 답이면 알약, 아니면 ∨");
    assert.match(talk, /const fresh = away && mark \? newAnswerPreview\(messages, streaming, mark\) : null/, "알약 글은 판단 한 곳에서");
    assert.match(talk, /setMark\(\(was\) => was \?\? answerMark\(messages, streaming\)\)/, "위로 올리기 시작할 때 자리를 적는다");
    const pill = read("app/plan/talk/TalkNewAnswer.tsx"), css = read("app/plan/talk/new-answer.module.css");
    assert.match(pill, /data-talk-new-answer/); assert.match(pill, /<img src="\/today-startup-mark-2026-128\.webp"/, "얼굴 = 대화 상대 로고(머리줄과 같은 그림)");
    assert.match(pill, /onClick=\{onOpen\}/, "누르면 맨 아래로");
    const decl = cssDecl(css);
    const box = decl(".pill"), face = decl(".face"), text = decl(".text");
    assert.equal(box["max-width"], `min(${px("doc10/12-2/pill.width")}, calc(100% - ${px("talk/input.side")} * 2))`, "알약 폭 = 실측(좁은 화면에서는 양옆을 남긴다)");
    assert.equal(box.height, px("doc10/12-2/pill.height")); assert.equal(box["border-radius"], `calc(${px("doc10/12-2/pill.height")} / 2)`);
    assert.equal(box.bottom, px("doc10/12-2/pill.toComposer"), "입력창 위 사이");
    assert.equal(box.background.toUpperCase(), String(mv("doc10/3-12/latestButton.background")).toUpperCase(), "바탕 = ∨ 원과 같은 흰색(실측)");
    assert.equal(box["padding-left"], px("m1206/newAnswer.padLeft")); assert.equal(box["padding-right"], px("m1206/newAnswer.padRight")); assert.equal(box.gap, px("m1206/newAnswer.faceGap"));
    assert.equal(face.width, px("doc10/12-2/face.size")); assert.equal(face.height, px("doc10/12-2/face.size"));
    assert.equal(text["font-size"], px("doc10/12-2/preview.fontSize")); assert.equal(text.color.toUpperCase(), String(mv("doc10/12-2/preview.color")).toUpperCase());
    assert.equal(text["white-space"], "nowrap"); assert.equal(text["text-overflow"], "ellipsis"); assert.equal(text.overflow, "hidden");
  });

  await rule("3) 한 말풍선이 400자를 넘으면 문장 끝에서 자른다 — 상한은 실측 표에서, 화면 · 알림 수 · 서버 parts 가 같은 함수", async () => {
    const max = mv("talk/bubble.maxChars") as number;
    const long = SENTENCE.repeat(20).trim();
    const pieces = aiBubbles(long);
    assert.ok(pieces.length >= 3, `긴 답이 말풍선 ${pieces.length}개 — 상한에서 잘려야 해요`);
    for (const piece of pieces) {
      assert.ok(piece.length <= max, `말풍선 하나는 ${max}자 이하(${piece.length})`);
      assert.match(piece, /[.!?。…]$/, "문장 끝에서 자른다");
    }
    assert.equal(pieces.join(" "), long, "자르기만 하고 글자는 그대로");
    // 규칙: 어떤 말풍선도 목록 번호만 남기고 끝나지 않는다("3." 뒤 내용이 다음 말풍선으로 넘어가는 버그 — 2026-12-06 사장님 캡처). 항목 길이를 바꿔 가며 상한 근처를 훑는다
    for (let size = 20; size <= 140; size += 7) for (const mark of [".", ")"]) {
      const body = "가".repeat(size) + "예요.";
      const listed = "먼저 말씀드려요.\n\n" + [1, 2, 3, 4, 5, 6].map((n) => `${n}${mark} 이름 ${n}\n- 설명: ${body}\n- 까닭: ${body}`).join("\n\n");
      for (const piece of aiBubbles(listed)) {
        assert.ok(!/(?:^|\n)[ \t]*\d{1,2}[.)][ \t]*$/.test(piece), `번호만 남은 말풍선 끝(${size}${mark}): …${piece.slice(-30)}`);
        assert.ok(!/^[ \t]*\d{1,2}[.)][ \t]*$/.test(piece), "번호뿐인 말풍선");
      }
    }
    for (const text of [...SAMPLES, long, `${long}\n\n1. 목록\n2. 둘`]) assert.deepEqual(aiBubbles(text), S.splitByParts(text, S.bubbleParts(text)), "aiBubbles(알림 말풍선 수) = 서버 parts 로 자른 화면 말풍선");
    assert.equal(S.TALK_BUBBLE_MAX, max, "자르는 상한은 실측 표 값");
    assert.ok(!new RegExp(`\\b${max}\\b`).test(read("lib/talk/bubbles.ts").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")), "lib/talk/bubbles.ts 에 상한 숫자를 직접 적지 않는다(실측 표 사본 JSON 에서 읽는다)");
    const { bubbleCount } = await import("../lib/push/room-fields");
    assert.equal(bubbleCount(long), pieces.length, "알림의 말풍선 수도 같은 자르기");
  });

  await rule("5) 목록은 한 말풍선에 — 상한을 넘으면 먼저 목록 앞에서, 목록 혼자 넘을 때만 항목 사이에서, 항목 하나가 넘을 때만 그 항목 안에서 자른다", () => {
    // 2026-12-20 손님 대화 점검(월 돌아보기): 앞 글 + 번호 목록이 합쳐 400자를 넘자 목록 가운데(1~3번 / 4~5번)가 다른 말풍선으로, 긴 항목은 번호 없는 조각 말풍선으로 갈렸다
    const max = mv("talk/bubble.maxChars") as number;
    const sentences = (length: number, seed: string) => { let out = ""; let n = 0; while (out.length < length) out += `${seed} 이야기 ${++n}번째 문장이에요. `; return out.trim(); };
    const squash = (text: string) => text.replace(/\s+/g, " ").trim();
    let cases = 0;
    for (const lead of [0, 100, 250, 380]) for (const count of [2, 3, 4, 5, 6, 7, 8]) for (const size of [30, 90, 450]) for (const after of [false, true]) for (const mark of ["n.", "-"]) for (const gap of ["\n", "\n\n"]) {
      const items = Array.from({ length: count }, (_, index) => `${mark === "n." ? `${index + 1}.` : "-"} ${sentences(size, `항목${index + 1}`)}`);
      const list = items.join("\n");
      const text = `${lead ? `${sentences(lead, "앞 글")}${gap}` : ""}${list}${after ? "\n\n끝으로 한 가지만 더 말씀드릴게요." : ""}`;
      const pieces = aiBubbles(text);
      const label = `앞 ${lead} · 항목 ${count}×${size} · ${mark} · 뒤 ${after ? "있음" : "없음"} · 사이 ${JSON.stringify(gap)}`;
      for (const piece of pieces) assert.ok(piece.length <= max, `${label}: 말풍선 ${piece.length}자 > ${max}`);
      assert.equal(squash(pieces.join("\n")), squash(text), `${label}: 이으면 원래 글`);
      if (list.length <= max) assert.ok(pieces.some((piece) => piece.includes(list)), `${label}: 목록(${list.length}자 ≤ ${max})이 두 말풍선으로 갈렸어요 — ${pieces.map((piece) => piece.length).join(" / ")}`);
      for (const item of items) if (item.length <= max) assert.ok(pieces.some((piece) => piece.includes(item)), `${label}: 항목(${item.length}자 ≤ ${max})이 두 말풍선에 걸쳤어요 — '${item.slice(0, 12)}…'`);
      cases++;
    }
    assert.ok(cases >= 600, `칸 ${cases}개`);
  });

  await rule("6) 흐르는 모든 앞부분에서 이미 보인 말풍선은 최종 답의 같은 자리 말풍선과 글자까지 같다 — 앞 글 + 목록 문단이 상한을 막 넘어도(5번 자르기와 함께)", () => {
    // 2026-12-20 PR #961 독립 대조 2차: 앞 글 + 번호 목록이 한 문단이면 흐르는 중 400자를 막 넘는 순간 '목록 앞'에서 잘려 첫 말풍선이 앞 글만으로 뜨고,
    //   목록이 더 길어지자 '창 안 마지막 항목 앞'으로 다시 잘려 첫 말풍선에 항목이 붙어 커졌다(무작위 300편 중 82편). 목록 앞 자리는 문단이 끝나거나 목록이 상한을 넘어야 정해진다
    const settled = S.settledBubbles!;
    const max = mv("talk/bubble.maxChars") as number;
    let seed = 961;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const words = ["가게", "손님", "서류", "구청", "위생교육", "신고", "매출", "임대료", "보증금", "카드 단말기", "영업신고증", "사업자등록"];
    const sentence = () => `${Array.from({ length: 3 + rand(8) }, () => words[rand(words.length)]).join(" ")}${["이에요.", "예요.", "해요.", "할 수 있어요.", "준비해 주세요."][rand(5)]}`;
    const para = (length: number) => { let out = ""; while (out.length < length) out += `${out ? " " : ""}${sentence()}`; return out; };
    const texts: string[] = [];
    const fill = (n: number, w: string) => { let s = ""; while (s.length < n) s += (s ? " " : "") + w; return s.slice(0, n).replace(/\s+$/, "."); };
    for (const introLen of [60, 120, 200, 260, 340]) for (const itemLen of [50, 70, 90, 120]) for (const count of [3, 4, 5, 6, 8]) for (const gap of ["\n\n", "\n"])
      texts.push(`${fill(introLen, "소개 문장이에요.")}${gap}${Array.from({ length: count }, (_, i) => `${i + 1}. ${fill(itemLen, "항목 설명이에요.")}`).join("\n")}\n\n${fill(40, "마무리예요.")}`);
    for (let n = 0; n < 300; n++) {
      const blocks: string[] = [];
      for (let b = 0, total = 1 + rand(4); b < total; b++) {
        const kind = rand(3);
        if (kind === 0) blocks.push(para(20 + rand(420)));
        else {
          const mark = ["n.", "-", "n)"][rand(3)], items = Array.from({ length: 2 + rand(7) }, (_, i) => `${mark === "n." ? `${i + 1}. ` : mark === "n)" ? `${i + 1}) ` : "- "}${para(10 + rand(kind === 1 ? 90 : 300))}`);
          blocks.push(rand(2) ? `${para(20 + rand(380))}\n${items.join("\n")}` : items.join("\n"));
        }
      }
      texts.push(blocks.join(rand(4) ? "\n\n" : "\n"));
    }
    let checked = 0;
    for (const text of texts) {
      const final = S.talkBubbles(text, S.bubbleParts(text), { keepBold: true });
      for (const piece of final) assert.ok(piece.length <= max, `최종 말풍선 ${piece.length}자 > ${max}`);
      let before: string[] = [];
      for (let end = 1; end <= text.length; end += 1 + rand(6)) {
        const shown = settled(text.slice(0, end), { keepBold: true });
        assert.ok(shown.length >= before.length, `보인 말풍선이 사라졌어요(${end}자 · ${JSON.stringify(text.slice(0, 40))}…)`);
        shown.forEach((bubble, index) => assert.equal(bubble, final[index], `${end}자까지 흐른 때 ${index + 1}번째 말풍선이 최종 답과 달라요 — ${bubble.length}자 '${bubble.slice(-20)}' / 최종 ${final[index]?.length}자 (${JSON.stringify(text.slice(0, 40))}…)`));
        before = shown;
      }
      checked++;
    }
    assert.ok(checked >= 500, `편 ${checked}`);
  });

  await rule("7) 하위 항목은 윗 항목과 한 말풍선에 — 항목 시작은 그 목록의 가장 얕은 줄만, 윗 항목 + 하위 항목이 상한 안이면 갈리지 않는다(흐르는 중에도 같다)", () => {
    // 2026-12-20 PR #961 독립 대조 3차: 들여쓴 하위 글머리표까지 '항목 시작'으로 세어, 400자를 넘는 번호 + 하위 목록을 하위 항목 한가운데서 갈랐다
    //   (다음 말풍선이 부모 없는 '- …'로 시작 · 무작위 911편 중 245편). main 은 윗 항목 앞에서만 갈랐다
    const max = mv("talk/bubble.maxChars") as number, settled = S.settledBubbles!;
    const fill = (n: number, w: string) => { let s = ""; while (s.length < n) s += (s ? " " : "") + w; return s.slice(0, n).replace(/\s+$/, "") + "요."; };
    let cases = 0, streamed = 0;
    for (const lead of [0, 40, 150]) for (const count of [3, 5, 7]) for (const subs of [1, 2, 3]) for (const subLen of [20, 45, 90]) for (const top of ["n.", "-", "n)"]) for (const sub of ["-", "n.", "•"]) for (const indent of ["   ", "  ", "\t", "\u3000"]) {
      const items = Array.from({ length: count }, (_, i) => {
        const head = `${top === "n." ? `${i + 1}.` : top === "n)" ? `${i + 1})` : "-"} ${fill(24, `윗항목${i + 1} 설명`)}`;
        return [head, ...Array.from({ length: subs }, (_, j) => `${indent}${sub === "n." ? `${j + 1}.` : sub} ${fill(subLen, `하위${i + 1}-${j + 1} 이야기`)}`)].join("\n");
      });
      const text = `${lead ? `${fill(lead, "앞 글 이야기")}\n` : ""}${items.join("\n")}`;
      const pieces = S.splitByParts(text, S.bubbleParts(text));
      const label = `앞 ${lead} · 항목 ${count} · 하위 ${subs}×${subLen} · ${top}/${sub} · 들여쓰기 ${JSON.stringify(indent)}`;
      for (const piece of pieces) assert.ok(piece.length <= max, `${label}: 말풍선 ${piece.length}자 > ${max}`);
      for (const item of items) if (item.length <= max) assert.ok(pieces.some((piece) => piece.includes(item)), `${label}: 윗 항목 + 하위 항목(${item.length}자 ≤ ${max})이 두 말풍선에 걸쳤어요 — '${item.split("\n")[0].slice(0, 14)}…' / ${pieces.map((piece) => JSON.stringify(piece.trimStart().slice(0, 12))).join(" · ")}`);
      for (const piece of pieces.slice(1)) assert.ok(!/^[ \t\u3000]+\S/.test(piece.replace(/^\n+/, "")) || items.some((item) => item.length > max), `${label}: 말풍선이 들여쓴 하위 항목으로 시작해요 — ${JSON.stringify(piece.slice(0, 20))}`);
      if (cases % 7 === 0) {
        const final = S.talkBubbles(text, S.bubbleParts(text), { keepBold: true });
        for (let end = 1; end <= text.length; end += 3) settled(text.slice(0, end), { keepBold: true }).forEach((bubble, index) => assert.equal(bubble, final[index], `${label}: ${end}자까지 흐른 때 ${index + 1}번째 말풍선이 최종과 달라요`));
        streamed++;
      }
      cases++;
    }
    // 대조자 재현(번호 5개 · 항목마다 하위 글머리표 · 464자) — 둘째 말풍선이 '4. 4대 보험은'으로 시작
    const report = ["창업 준비 순서를 정리해 드릴게요.", "1. 사업자등록은 홈택스에서 신청해요. 사업장이 정해진 뒤에 하시면 돼요.", "   - 필요한 서류는 임대차계약서와 신분증이에요.", "   - 처리 기간은 보통 사흘 정도 걸려요.", "2. 영업신고는 구청 위생과에서 해요. 위생교육을 먼저 받아야 해요.", "   - 위생교육은 한국외식업중앙회에서 온라인으로 받을 수 있어요.", "   - 교육 수료증을 신고할 때 함께 내야 해요.", "3. 통신판매업 신고는 온라인으로 판매할 때만 필요해요.", "   - 구매안전서비스 이용확인증이 먼저 있어야 해요.", "   - 관할 구청 민원실에서 신고하고 면허세를 내요.", "4. 4대 보험은 직원을 쓸 때 가입해요.", "   - 국민연금과 건강보험은 사업장 가입자로 신고해요.", "   - 고용보험과 산재보험은 근로복지공단에서 해요.", "5. 세무서 방문은 사업자등록증이 나온 뒤에 하세요.", "   - 간이과세자인지 일반과세자인지 먼저 정해야 해요."].join("\n");
    const split = S.splitByParts(report, S.bubbleParts(report));
    assert.ok(split.slice(1).every((piece) => /^\n?\d\. /.test(piece)), `윗 항목 앞에서만 갈린다 — ${split.map((piece) => JSON.stringify(piece.slice(0, 14))).join(" · ")}`);
    // 윗 항목 하나가 하위 항목 때문에 상한을 넘을 때만 그 안에서 — 그때도 하위 항목 앞에서 먼저 자른다(문장 가운데 아님)
    const big = `1. ${fill(30, "큰 항목")}\n${Array.from({ length: 9 }, (_, j) => `   - ${fill(60, `하위 ${j + 1} 이야기`)}`).join("\n")}\n2. ${fill(30, "다음 항목")}`;
    for (const piece of S.splitByParts(big, S.bubbleParts(big))) { assert.ok(piece.length <= max); assert.ok(/^\n?(?:[ \t]*-|\d\.) /.test(piece), `큰 항목 안에서는 하위 항목 앞에서 — ${JSON.stringify(piece.slice(0, 16))}`); }
    assert.ok(cases >= 2000 && streamed >= 250, `칸 ${cases} · 흐름 ${streamed}`);
  });

  await rule("4) 실시간 말 — 앞 번호가 이어지면 바로 붙이고, 비면 빈 곳만 받고, epoch 이 바뀌면 처음부터", async () => {
    assert.equal(placeLive(5, { seq: 6, prevSeq: 5 }), "append"); assert.equal(placeLive(5, { seq: 9, prevSeq: 7 }), "fetch"); assert.equal(placeLive(9, { seq: 9, prevSeq: 8 }), "have");
    assert.equal(epochChanged(1, 2), true); assert.equal(epochChanged(undefined, 2), false, "처음 보는 epoch 은 바뀜이 아니다");
    type Apply = { applyLive: (data: unknown, deps: LiveDeps) => Promise<string> };
    type LiveDeps = { current: () => Msg[]; apply: (change: (current: Msg[]) => Msg[]) => void; full: () => void; fetchAfter: (afterSeq: number) => Promise<{ enabled: true; messages: Msg[]; readSeq: number; lastSeq: number; logEpoch?: number; hasMore?: boolean } | { enabled: false }>; knownEpoch: () => number | undefined; read: (seq: number) => void };
    const L = await import("../lib/talk/live-apply" as string).catch(() => null) as Apply | null;
    assert.ok(L, "lib/talk/live-apply.ts(실시간 말을 화면에 — 붙이기 · 빈 곳 받기 · 처음부터) 가 없어요");
    const line = (seq: number, role: "user" | "assistant" = seq % 2 ? "user" : "assistant"): Msg => ({ id: `m${seq}`, role, text: `${seq}번 말`, at: T0 + seq, seq });
    let messages: Msg[] = [1, 2, 3, 4, 5].map((seq) => line(seq));
    messages = [...messages.slice(0, 4), { ...messages[4], reactions: [{ part: 0, emoji: "👍", actor: "user", at: T0 }] } as Msg, { id: "local-unsent", role: "user", text: "못 보낸 말", at: T0 + 50, sendError: "offline" }];
    let page: Awaited<ReturnType<LiveDeps["fetchAfter"]>> = { enabled: true, messages: [], readSeq: 0, lastSeq: 0, logEpoch: 1 };
    const fetched: number[] = [], reads: number[] = [];
    let fulls = 0;
    const deps: LiveDeps = { current: () => messages, apply: (change) => { messages = change(messages); }, full: () => { fulls += 1; }, fetchAfter: async (after) => { fetched.push(after); return page; }, knownEpoch: () => 1, read: (seq) => reads.push(seq) };
    const advanced = (last: number, prev?: number, element?: Msg) => ({ room_id: "plan-1", kind: "advanced", last_seq: last, ...(prev !== undefined ? { prev_seq: prev } : {}), ...(element ? { element: { v: 1, message: element } } : {}) });

    assert.equal(await L!.applyLive(advanced(6, 5, line(6)), deps), "append", "앞 번호가 이어지면 실어 온 말을 바로 붙인다");
    assert.deepEqual(fetched, [], "이어진 말은 받으러 가지 않는다");
    assert.deepEqual(messages.map((m) => m.id), ["m1", "m2", "m3", "m4", "m5", "m6", "local-unsent"], "번호 차례 자리에 — 이 기기에만 있는 나중 말(보내지 못함)은 그 뒤에 그대로");
    assert.equal(await L!.applyLive(advanced(6, 5, line(6)), deps), "have", "이미 가진 번호는 버린다");
    page = { enabled: true, messages: [line(7), line(8), line(9)], readSeq: 0, lastSeq: 9, logEpoch: 1 };
    assert.equal(await L!.applyLive(advanced(9, 8, line(9)), deps), "fetch", "앞 번호가 비면 빈 곳만 받는다");
    assert.deepEqual(fetched, [6], "afterSeq = 내가 가진 마지막 번호");
    assert.deepEqual(messages.filter((m) => m.seq).map((m) => m.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9], "빈 곳이 번호 차례로 채워진다");
    assert.ok(messages.some((m) => m.id === "local-unsent"), "보내지 못한 말은 남는다");
    assert.deepEqual(messages.find((m) => m.id === "m5")?.reactions?.map((r) => r.emoji), ["👍"], "이 기기에만 있는 반응은 남는다");
    assert.deepEqual(reads, [9], "받은 데까지 읽음");
    // 번호만 온 말(실어 온 말 없음) — 이 시험의 대화 번호일 뿐 참고 앱 값이 아니다
    const numberedOnly = 10;
    page = { enabled: true, messages: [{ ...line(numberedOnly), text: "번호만 온 말" }], readSeq: 0, lastSeq: numberedOnly, logEpoch: 1 };
    assert.equal(await L!.applyLive(advanced(numberedOnly), deps), "fetch", "말 없이 번호만 오면(여럿 · 보내는 중) 빈 곳을 받는다");
    assert.deepEqual(fetched, [6, 9]);
    assert.equal(messages.find((m) => m.seq === numberedOnly)?.text, "번호만 온 말");
    assert.equal(await L!.applyLive(advanced(numberedOnly), deps), "have", "번호가 같으면 아무것도 안 한다");
    page = { enabled: true, messages: [line(11)], readSeq: 0, lastSeq: 11, logEpoch: 2 };
    const before = messages;
    assert.equal(await L!.applyLive(advanced(11, numberedOnly), deps), "full", "epoch 이 바뀌었으면 처음부터(빈 곳 받기 결과는 쓰지 않는다)");
    assert.equal(messages, before); assert.equal(fulls, 1);
    page = { enabled: true, messages: [line(11)], readSeq: 0, lastSeq: 30, logEpoch: 1, hasMore: true };
    const fullsBefore = fulls;
    assert.equal(await L!.applyLive(advanced(30), deps), "full", "빈 곳이 한 쪽보다 크면 처음부터");
    assert.equal(fulls, fullsBefore + 1, "처음부터 다시 합치기를 한 번 불렀다");
    assert.equal(await L!.applyLive({ room_id: "plan-1", kind: "removed" }, deps), "full", "대화가 지워졌으면 처음부터");
    assert.equal(await L!.applyLive({ room_id: "plan-1", kind: "pending", on: false, mine: true }, deps), "full", "답이 끝났으면(번호는 그대로) 다시 합친다");
    assert.equal(await L!.applyLive({ room_id: "plan-1", kind: "pending", on: true, mine: true }, deps), "ignore");
    const unnumbered = { ...deps, current: () => [{ id: "x", role: "user", text: "번호 없음", at: T0 } as Msg] };
    assert.equal(await L!.applyLive(advanced(3, 2), unnumbered), "full", "번호를 아직 모르면(대화 번호 꺼짐) 처음부터 — 지금처럼");
    // 서버 — 새 말 사건에 앞 번호(prev_seq)를 싣는다 · 화면 통로는 사건을 넘긴다 · 화면은 이 함수로 받는다
    const { RoomWatcher } = await import("../lib/talk/live-events");
    let rows = [1, 2].map((seq) => ({ ownerHash: "A", planKey: "p", clientMsgId: `m${seq}`, seq, role: (seq % 2 ? "user" : "assistant") as "user" | "assistant", kind: "said" as const, status: "done" as const, text: `${seq}`, cards: null, choices: null, meta: null, at: new Date(T0 + seq).toISOString() }));
    const watcher = new RoomWatcher([{ key: "p", after: 2 }], async (_key, after) => ({ rows: rows.filter((row) => row.seq > after) as never, lastSeq: rows.at(-1)?.seq ?? 0 }), () => T0);
    rows = [...rows, { ...rows[0], clientMsgId: "m3", seq: 3, text: "3" }];
    const [event] = await watcher.tick();
    assert.equal((event.data as { prev_seq?: number }).prev_seq, 2, "새 말 사건에 앞 번호");
    assert.match(read("lib/talk/live-events-client.ts"), /latest\.current\(data\)/, "통로는 사건을 화면에 넘긴다");
    assert.match(talk, /useTalkLiveEvents\(ready && live \? planId \?\? "new" : null, \(data\) => \{ if \(!busy\.current\) void applyLive\(data, \{/, "화면은 실시간 말을 applyLive 로 받는다");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk bubble delivery: 말풍선 단위로 한꺼번에 · 새 답 알약 · 400자 자르기 · 실시간 빈 번호만 받기");
}

/** CSS 한 규칙(맨 바깥)의 선언 — 선택자가 글자 그대로 같은 것 */
function cssDecl(css: string) {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return (selector: string): Record<string, string> => {
    for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
      if (sel.trim() !== selector) continue;
      return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
    }
    return {};
  };
}
void main();
