import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 첫마디('○○ 하고 싶어요')의 가벼운 질문 답은 AI 가 조금 흔들려도 같은 모양 —
 *   첫 말풍선 = 되짚기 + 건너뛰기 한 줄(표의 글 그대로 · 한 번) + 번호 질문(보기 괄호), 빈 알림 말 · '임시로 정해 두고' 같은 말 없음, 건너뛰기 말이 따로 말풍선이 되지 않음.
 * 2026-12-10 손님 대화 점검 8차 1 · 2 · 3 · 4 · 6(운영 8fac3a6f): 7차(235ceb6f)에는 "되짚기 + 까닭 + '건너뛰셔도 돼요.' + 질문 둘"이던 답이
 *   "먼저 한 가지만 짐작으로 정리해 둘게요. …나머지 값은 제가 임시로 정해 두고 나중에 바꿀 수 있어요." · "먼저 제가 이해한 내용을 짧게 정리할게요."(정리 없음) ·
 *   "일단 제가 임시로 정해 두고, 나중에 언제든 바꿀 수 있어요."로 바뀌고 '건너뛰셔도 괜찮아요.'가 따로 말풍선이 됐다.
 *   이 차례의 지침이 바뀐 곳(#848)은 biz-start 가 아니었다 — 도구 목록(부를 수 없는 도구를 '준비 중'으로) · 상태의 [오늘] 줄 · 사실 질문 줄 끝 날짜 문장. 모양이 AI 글에만 달려 있었다.
 * 칸(실제 AI 0):
 *   1) 7차 · 8차 실제 글 열 개 — 손님 글이 되는 한 곳(customerText)을 지나면 모두 같은 모양
 *   2) 흔들림 칸 — 건너뛰기 말의 자리(앞 · 뒤 · 따로 문단 · 없음) × 말씨(돼요 · 괜찮아요 · 됩니다) × 빈 알림 말 유무 → 같은 모양 · 한 번 더 지나도 같다(말풍선마다 다시 거르는 화면)
 *   3) 질문 줄이 없는 답 · 질문이 셋 이상인 답 · 질문 사이에 다른 글이 낀 답은 그대로
 *   4) 지침(biz-start)은 이 차례 모양만 말한다 — 되짚기 한 문장 · 보기 셋 질문 둘까지 · 그 밖의 말 없음 · 건너뛰기 말은 서비스가 씀
 *   5) 2026-12-10 점검 9차 1 · 3(운영 051ef457): 지침이 '되짚기 한 문장만'이라 해도 "말씀하신 내용만 가지고 먼저 방향을 잡아 볼게요." ·
 *      "어떤 손님에게, 어떻게 팔지가 방향을 가장 많이 바꿔요."(서비스 가게에 '팔지')처럼 둘째 문장이 붙었다 — 코드가 맞춘다: 질문 앞 글은 첫 문장(되짚기) + 건너뛰기 한 줄뿐
 *   6) 2026-12-10 점검 10차 5(운영 3aa9e13f — 5번 칸이 낳은 퇴행): "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요"는 질문인데, 9차에 다 하던 답(언제 내는지 · 안 내도 되는 경우 · 20일 · 출처)이
 *      "유튜브 편집 일로 돈을 받고 계시면, … 필요할 수 있어요. 건너뛰셔도 돼요. 1. 일감은 어떻게 받나요? (…)"로 잘렸다. 글만 보고 정했기 때문이다.
 *      규칙: 고정 말(자르기 · 건너뛰기 한 줄)은 첫마디 차례에만 — 손님 말이 질문이 아니고(물음표 · '까요 · 나요 · 는지 · ㄹ지 · 모르겠 · 궁금' 같은 물음 끝 없음, 표 data/talk/light-questions.json askCues)
 *      질문 앞 글에 사실(숫자 · 출처 문장)이 없을 때만. 손님 말을 아는 곳은 엔진(lib/talk/engine.ts — customerText(final, { message }))뿐이라 손님 말 없이 부르면(화면의 말풍선 다시 거르기) 고치지 않는다.
 *      질문한 차례의 답은 한 글자도 바뀌지 않고 번호 질문도 AI 가 쓴 그대로. 지침(biz-start)도 '물은 말이면 이 모양이 아니라 답 먼저'를 말한다
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/* 7차(235ceb6f) · 8차(8fac3a6f) 실제 답 — 말풍선은 빈 줄로(저장 모양) */
const ROUND7 = [
  "꽃집을 열고 싶으시군요. 아직 어떤 꽃집인지, 누가 올지는 정해지지 않았어요. 건너뛰셔도 돼요.\n\n1. 어떤 꽃집인가요? (생화 매장 판매 · 꽃다발 예약 주문 · 화분과 식물 위주)\n2. 손님은 누가 올 것 같나요? (근처 주민 · 선물 사려는 직장인 · 행사 주문 고객)",
  "중고 명품 가방을 온라인으로 파시려는 거군요. 방향을 잡는 데 도움이 될 질문 두 가지만 드릴게요. 건너뛰셔도 돼요.\n\n1. 가방은 어떻게 구하실 건가요? (제 물건을 정리해서 판매 · 매입해서 되팔기 · 위탁 판매)\n2. 어디서 파실 생각인가요? (번개장터 · 당근 같은 중고 앱 · 내 쇼핑몰 · 인스타그램)\n\n중고 명품은 정품 여부를 손님이 가장 많이 걱정해요. 그래서 감정서나 구매 영수증을 함께 보여 주는 방식이 많이 쓰여요.",
  "네일숍 창업을 준비 중이시군요. 네일숍은 매장에서 손님을 직접 만나는 서비스라, 어떤 시술을 하고 누가 오는지에 따라 방향이 꽤 달라져요. 건너뛰셔도 돼요.\n\n1. 어떤 네일숍인가요? (젤네일 · 케어 위주 · 네일아트 전문)\n2. 손님은 누가 올 것 같나요? (근처 주민 · 직장인 · 20대 손님)",
  "성인 대상 영어 회화 스터디룸을 하시려는 거군요. 누가 이끄는지, 누가 오는지에 따라 방향이 꽤 달라져요. 건너뛰셔도 돼요.\n\n1. 어떤 방식인가요? (강사가 이끄는 수업 · 참가자끼리 하는 자유 스터디 · 공간만 빌려주는 대여)\n2. 손님은 누가 올 것 같나요? (직장인 · 취업 준비생 · 주부나 은퇴한 분)",
  "직접 구운 쿠키를 온라인으로 팔고 싶으시군요. 어떤 쿠키를 어디서 파느냐에 따라 방향이 꽤 달라져요. 건너뛰셔도 돼요.\n\n1. 어떤 쿠키인가요? (선물용 소량 세트 · 일반 낱개 판매 · 주문 제작 쿠키)\n2. 어디서 파실 생각인가요? (인스타그램 · 스마트스토어 · 내 쇼핑몰)",
];
const ROUND8 = [
  "꽃집을 열고 싶으시군요. 먼저 한 가지만 짐작으로 정리해 둘게요. 동네 손님이 들르는 작은 가게이고, 나머지 값은 제가 임시로 정해 두고 나중에 바꿀 수 있어요.\n\n1. 어떤 꽃을 주로 팔까요? (생화 다발 · 화분과 식물 · 선물용 꽃바구니)\n2. 손님은 누가 될까요? (근처 주민 · 직장인 선물 · 행사나 기념일 주문)\n\n건너뛰셔도 괜찮아요.",
  "중고 명품 가방 온라인 판매를 하시려는군요. 먼저 제가 이해한 내용을 짧게 정리할게요.\n\n1. 어떤 가방을 주로 다룰까요? (본인이 쓰던 가방 · 매입해서 되팔기 · 위탁 판매)\n2. 어디서 팔 생각이세요? (번개장터·당근 같은 중고 앱 · 스마트스토어 · 인스타그램)\n\n건너뛰셔도 괜찮아요.",
  "네일숍 창업을 준비 중이시군요. 일단 제가 임시로 정해 두고, 나중에 언제든 바꿀 수 있어요.\n\n1. 어떤 형태로 하실 생각인가요? (혼자 운영하는 작은 샵 · 직원과 함께 하는 샵 · 집이나 방문 출장)\n2. 손님은 누가 될까요? (근처 주민 · 직장인 · 특별한 날 찾는 손님)\n\n건너뛰셔도 괜찮아요.",
  "성인 대상 영어 회화 스터디룸을 하시려는군요. 일단 나머지는 제가 임시로 정해 두고, 나중에 언제든 바꿀 수 있어요.\n\n1. 어떤 방식으로 운영하실 건가요? (강사가 이끄는 수업 · 회원끼리 모여 말하는 자유 스터디 · 외국인 튜터와 하는 소그룹)\n2. 손님은 누가 될까요? (직장인 · 취업·이직 준비생 · 여행이나 취미로 배우는 성인)\n\n건너뛰셔도 괜찮아요.",
  "직접 구운 쿠키를 온라인으로 팔고 싶으시군요. 나머지는 제가 임시로 정해 두고, 나중에 언제든 바꿀 수 있어요.\n\n1. 어떤 쿠키를 팔까요? (선물용 소포장 · 데일리 간식 · 주문 제작 쿠키)\n2. 어디서 팔 생각이세요? (스마트스토어 · 인스타그램 · 당근 같은 동네 앱)\n\n건너뛰셔도 괜찮아요.",
];
/* 손님 글에 남으면 안 되는 말(표의 빈 말이 맞는지 — 실제 글에서 나온 것) */
const NEVER = [/짐작으로\s*정리/, /임시로\s*정해/, /나중에\s*(?:언제든\s*)?바꿀\s*수\s*있어요/, /정리할게요/, /건너뛰셔도\s*괜찮아요/];
const QUESTION = /^\d[.)]\s.+\?\s\(.+·.+\)$/;

async function main() {
  const { customerText } = await import("../lib/talk/customer-words");
  const { aiBubbles } = await import("../lib/talk/bubbles");
  const { talkBubbles } = await import("../lib/talk/stream-events");
  const light = await import("../lib/talk/light-questions").catch(() => null);
  const SKIP = light?.LIGHT_SKIP ?? "건너뛰셔도 돼요.";
  /** 이 차례의 손님 말 — 첫마디(사업 종류만 말한 말). 고정 말은 엔진이 손님 말을 보고 정한다(6번 칸 — 질문한 차례에는 손대지 않는다) */
  const START = { message: "꽃집을 열고 싶어요" };

  /** 모양 검사 — 첫 말풍선에 되짚기 · 건너뛰기 한 줄 · 질문, 건너뛰기는 글 전체에 한 번 */
  const shaped = (input: string, label: string, restate = input.split(/(?<=[.!?])\s+/)[0]!) => {
    const out = customerText(input, START);
    const bubbles = aiBubbles(out);
    const first = bubbles[0] ?? "";
    assert.equal(out.split(SKIP).length - 1, 1, `${label}: 건너뛰기 한 줄은 한 번 — ${JSON.stringify(out)}`);
    assert.ok(first.includes(SKIP), `${label}: 건너뛰기 말은 첫 말풍선에 — ${JSON.stringify(bubbles)}`);
    const lines = first.split("\n").filter((line) => line.trim());
    const questions = lines.filter((line) => QUESTION.test(line.trim()));
    assert.ok(questions.length >= 1 && questions.length <= 2, `${label}: 첫 말풍선에 질문 줄 하나나 둘 — ${JSON.stringify(first)}`);
    const lead = first.slice(0, first.indexOf(questions[0]!));
    assert.ok(lead.trim().endsWith(SKIP), `${label}: 건너뛰기 말은 질문 바로 앞(첫 문단 끝) — ${JSON.stringify(lead)}`);
    assert.ok(!bubbles.slice(1).some((bubble) => bubble.trim() === SKIP), `${label}: 건너뛰기 말만 든 말풍선이 없다`);
    for (const pattern of NEVER) assert.doesNotMatch(out, pattern, `${label}: ${pattern}`);
    // 되짚기(원래 첫 문장)는 남는다
    assert.ok(first.startsWith(restate), `${label}: 되짚기 문장이 첫머리 — ${JSON.stringify(first)}`);
    // 한 번 더 지나도 · 말풍선마다 다시 걸러도 같다
    assert.equal(customerText(out, START), out, `${label}: 두 번 지나면 같다`);
    const shown = talkBubbles(out, undefined);
    assert.equal(shown.join("\n\n").split(SKIP).length - 1, 1, `${label}: 화면 말풍선에서도 한 번`);
    return out;
  };

  rule("1) 7차 · 8차 실제 글 열 개 — 같은 모양", () => {
    ROUND7.forEach((text, index) => shaped(text, `7차 ${[1, 2, 3, 4, 6][index]}`));
    ROUND8.forEach((text, index) => shaped(text, `8차 ${[1, 2, 3, 4, 6][index]}`));
    // 7차 2 의 질문 뒤 진짜 내용(정품 걱정)은 남는다
    assert.match(customerText(ROUND7[1]!, START), /정품 여부를 손님이 가장 많이 걱정해요/);
    // 7차 모양에서 질문 앞 둘째 문장(까닭)은 빠진다 — 9차부터 질문 앞 글은 되짚기 한 문장 + 건너뛰기 한 줄(5번 칸). 그 밖은 그대로
    assert.equal(customerText(ROUND7[0]!, START), ROUND7[0]!.replace(" 아직 어떤 꽃집인지, 누가 올지는 정해지지 않았어요.", ""));
  });

  rule("2) 흔들림 칸 — 건너뛰기 자리 × 말씨 × 빈 알림 말 → 같은 모양", () => {
    const restate = "꽃집을 열고 싶으시군요.";
    const qs = "1. 어떤 꽃집인가요? (생화 매장 판매 · 꽃다발 예약 주문 · 화분과 식물 위주)\n2. 손님은 누가 올 것 같나요? (근처 주민 · 선물 사려는 직장인 · 행사 주문 고객)";
    const skips = ["건너뛰셔도 돼요.", "건너뛰셔도 괜찮아요.", "건너뛰어도 됩니다.", "답하지 않으셔도 돼요."];
    const fillers = ["", "먼저 제가 이해한 내용을 짧게 정리할게요.", "나머지는 제가 임시로 정해 두고, 나중에 언제든 바꿀 수 있어요.", "먼저 한 가지만 짐작으로 정리해 둘게요."];
    let cells = 0;
    for (const skip of skips) for (const filler of fillers) {
      const lead = [restate, filler].filter(Boolean).join(" ");
      for (const [where, text] of [
        ["앞", `${lead} ${skip}\n\n${qs}`],
        ["뒤 문단", `${lead}\n\n${qs}\n\n${skip}`],
        ["뒤 같은 문단", `${lead}\n\n${qs}\n${skip}`],
        ["첫머리", `${skip} ${lead}\n\n${qs}`],
        ["없음", `${lead}\n\n${qs}`],
      ] as const) {
        const out = shaped(text, `${where} · ${skip} · ${filler || "빈 말 없음"}`, restate);
        assert.equal(out, `${restate} ${SKIP}\n\n${qs}`, `${where} · ${skip} · ${filler}`);
        cells++;
      }
    }
    assert.equal(cells, skips.length * fillers.length * 5);
  });

  rule("3) 이 모양이 아닌 답은 그대로", () => {
    for (const keep of [
      "울산에서 카페를 준비 중이시면 아래 정책자금이 맞아 보여요.\n\n1. 일반경영안정자금: 한도는 7천만 원이에요.\n2. 청년고용연계자금: 만 39세 이하 청년 대표라면 맞아요.",
      "1. 어떤 꽃집인가요? (생화 · 꽃다발 · 화분)\n2. 손님은 누구인가요? (주민 · 직장인 · 행사)\n3. 예산은요? (천만 원 · 삼천만 원 · 오천만 원)",
      "1. 어떤 꽃집인가요? (생화 · 꽃다발 · 화분)\n그 밖에 궁금한 점도 있어요.\n2. 손님은 누구인가요? (주민 · 직장인 · 행사)",
      "건너뛰셔도 돼요. 다음에 이어서 해요.",
    ]) assert.equal(customerText(keep, START), keep, keep);
  });

  rule("5) 9차 1 · 3 — 질문 앞 글은 되짚기 첫 문장 + 건너뛰기 한 줄뿐(둘째 문장은 빠진다)", () => {
    const ROUND9 = [
      ["꽃집을 열고 싶으시군요. 말씀하신 내용만 가지고 먼저 방향을 잡아 볼게요. 건너뛰셔도 돼요.\n\n1. 꽃집은 어떤 손님이 주로 올까요? (근처 주민 · 선물하는 직장인 · 행사나 기업 주문)\n2. 꽃을 어떻게 팔고 싶으세요? (매장 방문 · 배달과 정기구독 · 행사 꽃 주문)", "꽃집을 열고 싶으시군요."],
      ["네일숍 창업을 준비 중이시군요. 어떤 손님에게, 어떻게 팔지가 방향을 가장 많이 바꿔요. 건너뛰셔도 돼요.\n\n1. 어떤 손님이 주로 올까요? (근처 주민 · 20~30대 직장인 · 웨딩이나 행사 손님)\n2. 어떤 방식으로 운영하고 싶으세요? (혼자 하는 1인 샵 · 직원과 함께하는 매장 · 예약제 프라이빗 샵)", "네일숍 창업을 준비 중이시군요."],
    ] as const;
    for (const [text, restate] of ROUND9) {
      const out = shaped(text, `9차 ${restate}`, restate);
      assert.equal(out.split("\n\n")[0], `${restate} ${SKIP}`, `질문 앞 글: ${JSON.stringify(out)}`);
      assert.equal(out.split("\n\n").slice(1).join("\n\n"), text.split("\n\n").slice(1).join("\n\n"), "질문 줄은 그대로");
    }
    // 둘째 · 셋째 문장이 어떤 말이든(까닭 · 알림 · 다짐) — 첫 문장만
    for (const extra of ["방향을 잡는 데 도움이 될 질문 두 가지만 드릴게요.", "누가 오는지에 따라 방향이 꽤 달라져요. 예산도 중요해요.", "좋은 생각이에요!"]) {
      const out = customerText(`쿠키를 팔고 싶으시군요. ${extra}\n\n1. 어디서 파실 건가요? (스마트스토어 · 인스타그램 · 동네 주문)`, START);
      assert.equal(out, `쿠키를 팔고 싶으시군요. ${SKIP}\n\n1. 어디서 파실 건가요? (스마트스토어 · 인스타그램 · 동네 주문)`, extra);
    }
  });

  const { TALK_RULES } = await import("../lib/talk/prompt");
  const start = TALK_RULES.find((row) => row.id === "biz-start")?.text ?? "";
  rule("4) 지침 biz-start — 되짚기 한 문장 · 보기 셋 질문 둘까지 · 그 밖의 말 없음 · 건너뛰기 말은 서비스가", () => {
    assert.match(start, /one sentence that says back what you understood/);
    assert.match(start, /at most two light questions/);
    assert.match(start, /each with three example answers/);
    assert.match(start, /and nothing else/);
    assert.match(start, /no line announcing a summary/);
    assert.match(start, /nothing about guessing, setting values for now or changing them later/);
    assert.match(start, /the service itself adds one line saying they can skip them/);
    assert.doesNotMatch(start, /one or two sentences/);
  });

  rule("6) 10차 5 — 질문한 차례의 답은 그대로(자르지 않고 건너뛰기 한 줄도 없음) · 첫마디 차례만 고정 말", () => {
    const ASKED = "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요";
    /* 9차 5 답(운영 051ef457) — 말풍선은 빈 줄로 */
    const ROUND9_CASE5 = "유튜브 편집 일은 프리랜서로 일감을 받는 경우가 많아요. 사업자등록을 꼭 해야 하는지는 일의 방식과 소득 규모에 따라 달라서, 최종 판단은 세무서나 세무사에게 확인하세요.\n\n사업자를 내는 쪽으로 기우는 경우는 이래요.\n- 여러 곳에서 계속 일감을 받는 경우\n- 세금계산서를 요구하는 업체와 일하는 경우\n- 사무실이나 장비를 갖추고 사업처럼 일하는 경우\n\n사업자 없이도 일할 수 있는 경우는 이래요.\n- 가끔 일감을 받는 경우\n- 받을 때 3.3%를 떼고 받는 경우\n\n사업자등록은 사업을 시작한 날부터 20일 안에 신청해야 해요. 국세청 사업자등록 안내 기준이에요.\n\n지금 일하시는 방식이 어떤가요?\n\n1. 거래처 수: 한두 곳 / 여러 곳\n2. 대금 받는 방식: 3.3% 떼고 받음 / 세금계산서 발행 요구";
    /* 10차 5 — 화면에 남은 글에서 코드가 넣은 건너뛰기 한 줄을 뺀 것(AI 가 쓴 첫 문장 + 질문) · 잘리기 전 모양(답 + 질문) */
    const ROUND10_CASE5 = "유튜브 편집 일로 돈을 받고 계시면, 보통 프리랜서로 일하는 경우도 사업자등록이 필요할 수 있어요.\n\n1. 일감은 어떻게 받나요? (유튜버 개인에게 직접 · 편집 대행 회사를 통해 · 크몽 같은 외주 사이트)";
    const ROUND10_FULL = "유튜브 편집 일로 돈을 받고 계시면, 보통 프리랜서로 일하는 경우도 사업자등록이 필요할 수 있어요. 여러 곳에서 계속 일감을 받거나 세금계산서를 요구받으면 사업자를 내는 쪽이 맞아요. 가끔 받는 일이고 3.3%를 떼고 받는다면 사업자 없이도 일할 수 있어요.\n\n1. 일감은 어떻게 받나요? (유튜버 개인에게 직접 · 편집 대행 회사를 통해 · 크몽 같은 외주 사이트)";
    for (const text of [ROUND9_CASE5, ROUND10_CASE5, ROUND10_FULL]) {
      assert.equal(customerText(text, { message: ASKED }), text, `질문한 차례: ${text.slice(0, 30)}`);
      assert.ok(!customerText(text, { message: ASKED }).includes(SKIP) || text.includes(SKIP), "건너뛰기 한 줄을 넣지 않는다");
    }
    // 물음 끝 칸 — 질문 · 모르겠다 · 궁금하다 · 해야 하나요 · 얼마 들까요 → 그대로
    const ROUND8_FLOWER = ROUND8[0]!;
    for (const message of [ASKED, "간이과세자도 세금계산서 발행할 수 있어요?", "카페 차리려면 뭐부터 해야 하나요", "네일숍 하려는데 위생교육 받아야 하는지 궁금해요", "꽃집 하고 싶은데 얼마나 들까요", "쿠키를 온라인으로 팔아도 되는지 모르겠어요", "꽃집을 할지 말지 고민이에요"]) {
      assert.equal(customerText(ROUND8_FLOWER, { message }), ROUND8_FLOWER, `물은 말: ${message}`);
    }
    // 첫마디 칸 — 종류만 말한 말 → 고정 말
    for (const message of ["꽃집을 열고 싶어요", "네일숍 창업을 준비 중이에요", "중고 명품 가방을 온라인으로 팔고 싶어요", "직접 구운 쿠키를 온라인으로 팔려고 해요", "성인 영어 회화 스터디룸을 하려고요", "동네에 작은 꽃집"]) {
      assert.ok(customerText(ROUND8_FLOWER, { message }).startsWith(`꽃집을 열고 싶으시군요. ${SKIP}`), `첫마디: ${message}`);
    }
    // 첫마디여도 질문 앞 글에 사실(숫자 · 출처 문장)이 있으면 답이 든 글 — 그대로
    const factual = "꽃집을 열고 싶으시군요. 꽃집은 사업자등록을 사업 시작 20일 안에 해요. 국세청 사업자등록 안내 기준이에요.\n\n1. 어떤 꽃을 주로 팔까요? (생화 다발 · 화분과 식물 · 선물용 꽃바구니)";
    assert.equal(customerText(factual, START), factual, "사실이 든 질문 앞 글");
    // 손님 말 없이(화면의 말풍선 다시 거르기) 부르면 고치지 않는다 — 엔진이 손님 말과 함께 한 번만
    assert.equal(customerText(ROUND8_FLOWER), ROUND8_FLOWER, "손님 말 없이는 그대로");
    assert.ok(!talkBubbles(ROUND10_FULL, undefined).join("\n").includes(SKIP), "화면 말풍선에도 건너뛰기 한 줄 없음");
    const engine = readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8");
    assert.match(engine, /customerText\(final, \{ now: context\.now\?\.\(\), message: input\.message(?:, listTitles: false)?(?:, drafts: draftTurn\(input\.state\))? \}\)/, "엔진은 손님 말과 함께 거른다"); // 2026-12-20: 엔진은 목록 이름 줄 나누기를 모든 문장 거름 뒤에 따로 해(listTitles: false) — 손님 말 · 오늘을 넘기는 것은 그대로
    assert.match(start, /If their message asks something/, "지침 biz-start: 물은 말이면 답 먼저");
    assert.match(start, /answer it first/, "지침 biz-start: 답 먼저");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-light-question-shape: all rules passed");
}
void main();
