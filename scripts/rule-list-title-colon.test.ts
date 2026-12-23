import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 목록 줄('N. 이름: 설명' · '- 이름: 설명')의 이름이 이미 ': '를 품으면(제목 '도그 스타: 마지막 희망') 구분 ':' 자리에서 줄을 바꾼다 —
 *   이름이 제 줄을 차지해 ':'가 한 줄에 잇달지 않는다. 구분은 줄의 마지막 ': '. 구분 ':' 하나는 줄바꿈으로 바뀌고(이름 줄이 ':'로 끝나지 않는다 — 30차 22),
 *   이름 속 ':'와 다른 글자 · 부호는 그대로(scripts/rule-text-letters-kept.test.ts 가 부호까지 견준다 — 이 쌍점 하나만 그 시험의 이름 붙은 예외).
 *   ': '가 하나뿐인 줄 · 목록이 아닌 줄은 그대로. 두 번 해도 같다.
 *   그린 화면에서도 — ':'로 끝나는 낱말은 같은 줄의 다음 낱말과 한 줄 묶음(lib/talk/line-breaks.ts (서)): 이름 속 ':'가 줄바꿈 자리가 아니다.
 * 2026-12-11 손님 대화 점검 29차 22: "2. 도그 스타: 마지막 희망: 묵직한 SF를 찾을 때 어울려요."
 * 2026-12-11 손님 대화 점검 30차 22(375pt 화면): '2. 극장판 짱구는 못말려:' / '기기괴괴! 나의 요괴 바캉스:' / '지난 주말 2위예요. …' · '3. 헥스: 마녀왕국:' —
 *   이름 줄 끝에 ':'가 매달렸고, 이름이 속 ':' 바로 뒤에서 갈렸다.
 * 2026-12-23 실제 AI 재확인(네일숍 답): "- 하는 법: 다시 오는 손님에게 혜택(예: 케어 서비스 추가)을 드려요." — 괄호 속 '예: '를 구분으로 읽어 줄이 '혜택(예' / '케어 서비스 추가)을'로 깨졌다.
 *   규칙: 구분 쌍점은 이름 바로 뒤의 것 — 설명 속 쌍점(둥근 괄호 안 · 끝난 문장 뒤)은 구분이 아니다. 이름 쪽 쌍점이 둘 이상일 때만 마지막 것에서 나눈다(칸 7).
 * 칸(실제 AI 0): 29차 줄 · 짱구 극장판 줄 그대로 / 번호 · 괄호 번호 · 글머리 · 들여쓰기 / ': ' 하나 · 셋 / 목록 아닌 줄 · 설명이 번호로 시작 /
 *   손님 글이 되는 한 곳(customerText)을 지남 / 두 번 / 30차 세 줄을 앱 말풍선 폭(실측 표의 말풍선 여백 · 글자 크기로 375pt)과 12 ~ 24em 에서 줄 나누기 흉내
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 빈칸 · 줄바꿈만 뺀 글(부호는 남는다 — rule-text-letters-kept 와 같은 견줌) */
const letters = (text: string) => text.replace(/\s+/g, "");
/** 한 줄에 ':'가 둘 이상인 목록 줄 */
const doubled = (text: string) => text.split("\n").some((line) => /^[ \t]*(?:\d{1,2}[.)]|[-•])[ \t]/.test(line) && line.split(": ").length >= 3);
/** 구분 쌍점 하나만 줄바꿈으로 — 그 밖의 글자 · 부호는 그대로인지 견줄 때(원래 글의 그 줄 마지막 ': '만 뺀다) */
const separatorDropped = (text: string) => text.split("\n").map((line) => {
  if (!/^[ \t]*(?:\d{1,2}[.)]|[-•])[ \t]/.test(line) || line.split(": ").length < 3) return line;
  const at = line.lastIndexOf(": ");
  return `${line.slice(0, at)} ${line.slice(at + 2)}`;
}).join("\n");
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const ROUND29 = "2. 도그 스타: 마지막 희망: 묵직한 SF를 찾을 때 어울려요.";
const SHIN = "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스: 12월 3일 개봉했고, 가족이 함께 보기 좋아요.";
/** 30차 22 — AI 가 쓴 세 줄(앞 줄 '폭설'은 이름에 ':'가 없다) */
const ROUND30 = [
  "1. 폭설: 외딴 기차역에서 벌어지는 미스터리예요. 3주 연속 주말 1위였고, 누적 관객은 100만 명을 넘었어요.",
  "2. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스: 지난 주말 2위예요. 가족과 함께 보기 좋아요.",
  "3. 헥스: 마녀왕국: 지난 주말 3위예요.",
];
const TITLES30 = ["극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스", "헥스: 마녀왕국"];

async function main() {
  const { listTitleSeparator, LIST_NAME_SEPARATOR } = await import("../lib/talk/list-items");
  const { customerText } = await import("../lib/talk/customer-words");

  await rule("1) 29차 22 · 짱구 줄 그대로 — 이름은 제 줄(구분 ':' 자리가 줄바꿈 · 이름 줄이 ':'로 끝나지 않음) · 이름 속 ':'는 그대로 · 다른 글자 · 부호 그대로", () => {
    assert.equal(LIST_NAME_SEPARATOR, "\n");
    assert.equal(listTitleSeparator(ROUND29), "2. 도그 스타: 마지막 희망\n묵직한 SF를 찾을 때 어울려요.");
    assert.equal(listTitleSeparator(SHIN), "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스\n12월 3일 개봉했고, 가족이 함께 보기 좋아요.");
    for (const line of [ROUND29, SHIN]) {
      const out = listTitleSeparator(line);
      assert.equal(letters(out), letters(separatorDropped(line)));
      assert.equal(letters(out).length, letters(line).length - 1, "빠지는 것은 쌍점 하나");
      assert.ok(!doubled(out));
      assert.ok(!out.split("\n")[0]!.endsWith(":"), out);
    }
  });

  await rule("2) 목록 꼴마다 — 번호 · 괄호 번호 · 글머리 · 들여쓰기 · 이름에 ':' 둘", () => {
    assert.equal(listTitleSeparator("- 아바타: 불과 재: 3위예요."), "- 아바타: 불과 재\n3위예요.");
    assert.equal(listTitleSeparator("  3) 가: 나: 다: 설명이에요."), "  3) 가: 나: 다\n설명이에요.");
    assert.equal(listTitleSeparator("• 미션: 파이널: 액션이에요."), "• 미션: 파이널\n액션이에요.");
  });

  await rule("3) 그대로인 줄 — ': ' 하나 · 목록 아님 · 이미 줄표 · 빈 글 · 시각 · 설명이 번호로 시작", () => {
    for (const line of ["1. 일반경영안정자금: 한도 7천만 원, 연 4.72%예요.", "주의할 점: 예산이: 다 나가면 마감해요.", "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스 — 12세 이상, 105분이에요.", "", "2. 상영 10:30 · 13:00: 두 번이에요.", "1. 가: 나: 2. 다음이에요."]) assert.equal(listTitleSeparator(line), line);
  });

  await rule("4) 손님 글이 되는 한 곳(customerText)을 지난다 · 다른 줄 · 문단은 그대로 · 두 번 해도 같다", () => {
    const reply = `이번 주말에 볼 만한 영화예요.\n\n${SHIN}\n${ROUND29}\n3. 위키드: 포 굿: 노래를 좋아하시면 어울려요.\n\n원하시면 상영 시간도 찾아 드릴게요.`;
    const out = customerText(reply);
    assert.ok(out.includes("2. 도그 스타: 마지막 희망\n묵직한 SF를 찾을 때 어울려요."), out);
    assert.ok(out.includes("3. 위키드: 포 굿\n노래를 좋아하시면 어울려요."), out);
    assert.ok(out.startsWith("이번 주말에 볼 만한 영화예요.\n\n"), out);
    assert.ok(!doubled(out), out);
    assert.equal(letters(out), letters(separatorDropped(reply)));
    assert.equal(customerText(out), out, "두 번 해도 같다");
  });

  const { lineBreakRuns, widthEm, BUBBLE_MAX_EM } = await import("../lib/talk/line-breaks");
  const { talkBubbles } = await import("../lib/talk/stream-events");
  const { boldOnce } = await import("../lib/talk/reply-style");
  const WJ = "⁠", NBSP = " ";
  const plainRun = (text: string) => text.split(WJ).join("").split(NBSP).join(" ");
  // 줄 나누기 흉내(rule-line-break-binding 13번과 같은 꼴 · 같은 폭 어림 widthEm) — 묶음은 통째로, 그냥 글은 빈칸에서, 줄바꿈은 새 줄. 줄 첫머리 빈칸은 버린다
  const layout = (runs: ReadonlyArray<{ text: string; keep: boolean }>, room: number) => {
    const pieces = runs.flatMap((run) => (run.keep ? [plainRun(run.text)] : plainRun(run.text).split(/( |\n)/).filter(Boolean)));
    const lines: string[] = [""];
    for (const piece of pieces) {
      const line = lines.at(-1)!;
      if (piece === "\n") { lines.push(""); continue; }
      if (piece === " ") { if (line) lines[lines.length - 1] = `${line} `; continue; }
      if (line && widthEm(`${line}${piece}`) > room) lines.push(piece);
      else lines[lines.length - 1] = `${line}${piece}`;
    }
    return lines.map((line) => line.trim());
  };
  // 앱 말풍선 글 자리 — 실측 표(lib/measured/registry.json)의 말풍선 여백(side · farSide · padX)과 글자 크기로 375pt 화면의 글 폭(em)
  const registry = JSON.parse(read("lib/measured/registry.json")) as { entries: Array<{ id: string; value: number }> };
  const valueOf = (id: string) => { const hit = registry.entries.find((entry) => entry.id === id); assert.ok(hit, `실측 표 ${id}`); return hit.value; };
  const room375 = (375 - valueOf("talk/bubble.side") - valueOf("talk/bubble.farSide") - 2 * valueOf("talk/bubble.padX")) / valueOf("talk/bubble.text");
  /** 화면 줄 — 손님 글(customerText) → 말풍선 → 굵게 조각 → 줄바꿈 묶음(말풍선 상한) → 줄 나누기 흉내 */
  const screen = (text: string, room: number) => talkBubbles(customerText(text), undefined, { keepBold: true }).flatMap((bubble) => layout(boldOnce(bubble).flatMap((piece) => lineBreakRuns(piece.text, BUBBLE_MAX_EM)), room));
  /** 목록 항목의 화면 줄 — 번호 · 글머리 줄부터 다음 번호 · 글머리 줄 앞까지 */
  const itemLines = (lines: readonly string[]) => {
    const out: string[][] = [];
    for (const line of lines) { if (/^(?:\d{1,2}[.)]|[-•]) /.test(line)) out.push([line]); else if (out.length && line) out.at(-1)!.push(line); }
    return out;
  };

  await rule("5) 30차 22 세 줄 — 375pt 말풍선: 이름 줄은 ':'로 끝나지 않음 · 이름은 속 ':'에서 갈리지 않음 · 이름 글자 그대로 · 설명은 제 줄", () => {
    const reply = `이번 주말에 볼 만한 영화예요.\n\n${ROUND30.join("\n")}`;
    const text = customerText(reply);
    assert.ok(text.includes(`2. ${TITLES30[0]}\n지난 주말 2위예요.`), text);
    assert.ok(text.includes(`3. ${TITLES30[1]}\n지난 주말 3위예요.`), text);
    assert.ok(text.includes(ROUND30[0]!), "이름에 ':'가 없는 줄은 그대로");
    assert.ok(room375 > BUBBLE_MAX_EM && room375 < 24, `375pt 말풍선 글 폭 ${room375}em`);
    const items = itemLines(screen(reply, room375));
    assert.deepEqual(items, [
      ["1. 폭설: 외딴 기차역에서 벌어지는", "미스터리예요. 3주 연속 주말 1위였고,", "누적 관객은 100만 명을 넘었어요."],
      ["2. 극장판 짱구는 못말려: 기기괴괴!", "나의 요괴 바캉스", "지난 주말 2위예요. 가족과", "함께 보기 좋아요."],
      ["3. 헥스: 마녀왕국", "지난 주말 3위예요."],
    ]);
    for (const lines of items) for (const line of lines) assert.ok(!/[:：]$/.test(line), `':'로 끝나는 줄: ${JSON.stringify(lines)}`);
    // 이름은 속 ':' 바로 뒤에서 갈리지 않는다 — 이름 줄들을 이으면 이름 그대로
    for (const [index, title] of [[1, TITLES30[0]!], [2, TITLES30[1]!]] as const) {
      const lines = items[index]!, joined = lines.slice(0, lines.findIndex((line) => line.startsWith("지난 주말"))).join(" ");
      assert.equal(joined, `${index + 1}. ${title}`, `이름 글자 그대로: ${JSON.stringify(lines)}`);
      assert.ok(!lines.some((line) => /못말려:$|헥스:$/.test(line)), `속 ':' 뒤에서 갈림: ${JSON.stringify(lines)}`);
    }
  });

  await rule("6) 어느 말풍선 폭(12 ~ 24em)에서도 — 목록 항목 안의 화면 줄은 ':'로 끝나지 않음 · 넘침 없음 · 묶음을 이어 붙이면 원래 글", () => {
    const replies = [`이번 주말에 볼 만한 영화예요.\n\n${ROUND30.join("\n")}`, `${SHIN}\n${ROUND29}\n3. 위키드: 포 굿: 노래를 좋아하시면 어울려요.`, "- 아바타: 불과 재: 3위예요.\n- 미션: 파이널: 액션이에요.\n- 위치: 성수역 3번 출구 바로 앞이라 다니기 편해요."];
    let counted = 0;
    for (const reply of replies) for (let room = 12; room <= 24; room += 0.5) {
      for (const bubble of talkBubbles(customerText(reply), undefined, { keepBold: true })) for (const piece of boldOnce(bubble)) {
        const runs = lineBreakRuns(piece.text, BUBBLE_MAX_EM);
        assert.equal(plainRun(runs.map((run) => run.text).join("")), piece.text, "이어 붙이면 원래 글");
        for (const run of runs) if (run.keep) assert.ok(widthEm(run.text) <= BUBBLE_MAX_EM, `묶음 폭 ${widthEm(run.text)}em`);
      }
      for (const lines of itemLines(screen(reply, room))) for (const line of lines) {
        assert.ok(!/[:：]$/.test(line), `${room}em: ':'로 끝나는 줄 ${JSON.stringify(lines)}`);
        assert.ok(widthEm(line) <= room || !line.includes(" "), `${room}em 넘침: '${line}'`);
        counted++;
      }
    }
    assert.ok(counted >= 200, `센 줄 ${counted}`);
  });

  await rule("7) 설명 속 쌍점은 구분이 아니다 — 괄호 안('(예: …)') · 끝난 문장 뒤('…예요. 참고: …')의 쌍점에서는 줄이 바뀌지 않고 글이 그대로 · 이름에 ':'가 든 줄은 그 뒤에 괄호 · 문장이 와도 이름 뒤에서 나뉨", () => {
    const kept = [
      "- 하는 법: 다시 오는 손님에게 혜택(예: 케어 서비스 추가)을 드려요.",
      "1. 가격: 한 번에 3만 원대(참고: 재료비는 따로)로 잡아요.",
      "- 준비물: 통장 사본（예: 사업용 계좌）이 필요해요.",
      "2. 신고: 구청에 해요. 참고: 위생 교육을 먼저 받아야 해요.",
      "- 기한: 다음 달 25일까지예요! 준비물: 신분증이에요.",
      "- 순서: 먼저 신고할까요? 답: 네, 신고가 먼저예요.",
    ];
    for (const line of kept) {
      assert.equal(listTitleSeparator(line), line, line);
      assert.equal(customerText(line), line, `손님 글이 되는 한 곳: ${line}`);
    }
    // 이름에 ':'가 든 줄 — 설명에 괄호 · 다음 문장이 있어도 이름 뒤 구분에서 나뉜다(괄호 · 문장 속 쌍점은 그대로)
    assert.equal(listTitleSeparator("2. 도그 스타: 마지막 희망: 묵직한 SF(예: 우주 이야기)를 찾을 때 어울려요."), "2. 도그 스타: 마지막 희망\n묵직한 SF(예: 우주 이야기)를 찾을 때 어울려요.");
    assert.equal(listTitleSeparator("3. 헥스: 마녀왕국: 지난 주말 3위예요. 참고: 12세 이상이에요."), "3. 헥스: 마녀왕국\n지난 주말 3위예요. 참고: 12세 이상이에요.");
    assert.equal(listTitleSeparator(SHIN), "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스\n12월 3일 개봉했고, 가족이 함께 보기 좋아요.", "이름 속 '!'는 문장 끝이 아니다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-list-title-colon: all rules passed");
}
void main();
