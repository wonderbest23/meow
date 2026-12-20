import assert from "node:assert/strict";

/*
 * 규칙: 문장을 덜 때 목록 항목은 걸린 문장만 빠진다 — 손님 글의 모든 문장 거름이 쓰는 한 길(lib/talk/sentences.ts editSentences · dropSentences · mapSentences).
 *   ① 머리 문장이 걸려도 그 문장만 빠지고 뒷 문장 · 하위 항목은 남는다(사실을 잃지 않는다) ② 머리 앞의 항목 이름('단체 주문 받기: ')은 머리 문장의 일부다 — 거름은 이름째 머리 문장 하나로
 *     판단한다(main 과 같다). 이름만 따로 남기거나 따로 거르지 않는다 — 2026-12-20 PR #961 독립 대조 8 · 9 · 10차: 이름만 남기면 걸린 말이 이름으로 나갔고(8차), 이름만 거르면
 *     이름 없는 본문이 뜻을 바꿨고(9차), 이름이 걸릴 때 머리째 빼면 앞 거름이 옮겨 붙인 이름 때문에 뒤 거름이 다른 사실 문장을 뺐다(10차 — 거름 이어 부르기 · 계획서 카드 거름).
 *     그래서 이름째 빠진 머리 뒤의 조각('3. 한 번에 큰 매출이 생겨요.' — 2026-12-19 월 돌아보기 답)은 main 과 같이 남는다(오픈 뒤 따로 — 보고서 '오픈 뒤' 목록).
 *   ③ 문장이 다 빠진 항목만 빠지고 같은 목록의 뒤 번호가 이어진다 — 그 항목의 하위 항목은 그 자리 · 번호를 잇는다
 *   ④ 번호 · 표시만 남은 줄은 없다 ⑤ 걸리는 문장이 없으면 같은 글 ⑥ 고쳐 쓴 문장(사실 한 줄 · 약어 풀이)은 그 자리만 바뀐다 — 항목의 다른 문장은 남고 이름이 두 번 붙지 않는다
 *   2026-12-20 PR #961 독립 대조 1 · 5 · 6 · 7차: 머리가 빠지면 항목째 빼는 규칙은 서류 이름 · 값 · 하위 항목의 사실을 함께 잃었다(main 은 그 문장만 뺐다). 곁말 · 내용을 동사 표로 가르던 6차 길도 표 밖 동사('알아봤어요 · 정리했어요')에서 값을 잃었다.
 *   7차: 머리를 사실 한 줄로 바꾸면 항목을 그 줄만으로 줄여 값을 지웠고, 약어를 풀어 쓴 머리('부가세(VAT): …')에 이름 'VAT: '가 한 번 더 붙었다.
 *   목록 꼴: 번호(1. · 1)) · 글머리표(- · * · • · ·) · 들여쓴 표시 · 한 줄에 붙은 번호('… 1. A. 2. B.').
 * 2026-12-20 PR #961 독립 대조: 거름이 걸린 문장이 든 항목을 통째로 빼서, 머리가 멀쩡한 항목의 서류 이름 · '한도는 7천만 원' · 개봉일까지 사라졌다(옛 코드는 걸린 문장만 뺐다).
 *   같은 대조: 숫자로 끝난 문장('번호는 1588-0001. find_… 로 확인했어요.')을 문장 끝으로 보지 않아 앞 문장이 뒤 문장과 함께 빠졌다 — ⑤ 숫자 뒤 마침표도 문장 끝(홀로 선 번호 · 날짜만 빼고).
 * 칸(실제 AI 0): 꼴 9 × 항목 수(2 · 3 · 5) × 걸린 항목(첫 · 가운데 · 끝) × 걸린 자리(머리 · 가운데 · 끝 · 전부 · 머리와 끝) × 길(dropSentences · mapSentences · editSentences replace) + 현실형 답 13(손님 글 거름 전체 길)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 25).join("\n     ") : String(error)}`); }
}

const HIT = "걸리는 문장이 여기 있어요.";
// "inline-start": 한 줄에 붙은 번호가 줄 맨 앞에서 시작('1. A. 2. B.' — 줄 앞이 번호 목록 표시처럼 보인다 · 2026-12-20 PR #961 3차 깨 보기: '2. <줄> 3.'에서 '2.'만 남았다)
const MARKERS = ["1. ", "1) ", "- ", "* ", "• ", "· ", "  - ", "  1. ", "inline", "inline-start"] as const;
const inlineMark = (marker: string) => marker === "inline" || marker === "inline-start";
const SPOTS = ["head", "middle", "last", "all", "headAndLast"] as const;
const markerOf = (marker: string, n: number) => (/\d/.test(marker) ? marker.replace("1", String(n)) : marker);
const MARK = /^([ \t]*)(?:(\d{1,2})[.)]|[-*•·])[ \t]+(?=\S)/;

/** 항목 하나 — 본문 문장들(걸린 자리 반영) */
function itemSentences(k: number, spot: (typeof SPOTS)[number] | null): string[] {
  const base = [`항목 ${k + 1} 서류는 영업신고증이에요.`, `한도는 ${k + 7}천만 원이에요.`, `기간은 ${k + 2}년이에요.`];
  if (spot === "head") base[0] = HIT;
  if (spot === "middle") base.splice(1, 0, HIT);
  if (spot === "last") base.push(HIT);
  if (spot === "all") base.splice(0, base.length, HIT);
  if (spot === "headAndLast") { base[0] = HIT; base.push(HIT); }
  return base;
}

async function main() {
  const one = await import("../lib/talk/sentences");
  const { dropSentences, mapSentences, editSentences, sentencesOf } = one;
  const paths: { name: string; run: (text: string) => string; fact?: string }[] = [
    { name: "dropSentences", run: (text) => dropSentences(text, (sentence) => sentence === HIT) },
    { name: "mapSentences", run: (text) => mapSentences(text, (sentence) => (sentence === HIT ? "" : sentence)) },
    // 문장을 사실 한 줄로 바꾸는 거름 — 그 문장만 바뀌고 항목의 다른 문장은 남는다(머리여도 — 2026-12-20 PR #961 독립 대조 7차: 머리를 바꾸면 뒷 문장의 값을 지웠다. main 은 남겼다)
    { name: "editSentences(사실 한 줄)", run: (text) => editSentences(text, (sentences) => sentences.map((sentence) => (sentence === HIT ? "사실 한 줄이에요." : sentence))), fact: "사실 한 줄이에요." },
  ];

  await rule("1) 꼴 × 항목 수 × 걸린 항목 × 걸린 자리 × 길 — 걸린 문장만 빠지고(머리여도) 다 빠진 항목만 빠진다 · 번호는 이어진다 · 표시만 남은 줄 없음", () => {
    let cells = 0;
    for (const path of paths) for (const marker of MARKERS) for (const count of [2, 3, 5]) for (const at of [0, Math.floor(count / 2), count - 1]) {
      const clean = Array.from({ length: count }, (_, k) => itemSentences(k, null));
      const render = (items: string[][]) => {
        const lines = items.map((item, k) => `${inlineMark(marker) ? `${k + 1}. ` : markerOf(marker, k + 1)}${item.join(" ")}`);
        return marker === "inline" ? `서류는 이래요. ${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : marker === "inline-start" ? `서류는 이래요.\n${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : `서류는 이래요.\n${lines.join("\n")}\n\n더 궁금하면 물어보세요.`;
      };
      assert.equal(path.run(render(clean)), render(clean), `${path.name} · ${JSON.stringify(marker)}: 걸리는 문장이 없으면 같은 글이어야 해요`);
      for (const spot of SPOTS) {
        const items = clean.map((item, k) => (k === at ? itemSentences(k, spot) : item));
        const input = render(items);
        const out = path.run(input);
        const label = `${path.name} · ${JSON.stringify(marker)} · ${count}개 · ${at + 1}번째 · ${spot}`;
        // 기대: 빼는 길은 걸린 문장만 빠진 항목(머리여도 — 다 빠지면 항목째), 사실 한 줄로 바꾸는 길은 그 자리만 바뀐 항목(머리여도)
        const want = items.flatMap((item, k) => {
          if (k !== at) return [item];
          if (!path.fact) { const left = item.filter((sentence) => sentence !== HIT); return left.length ? [left] : []; }
          return [item.map((sentence) => (sentence === HIT ? path.fact! : sentence))];
        });
        assert.equal(out, render(want), `${label} — ${JSON.stringify(out)}`);
        assert.ok(!out.includes(HIT), `${label}: 걸린 문장이 남았어요`);
        for (const line of out.split("\n")) assert.doesNotMatch(line, /^[ \t]*(?:\d{1,2}[.)]|[-*•·])[ \t]*$/, `${label}: 표시만 남은 줄`);
        assert.equal(path.run(out), out, `${label}: 두 번 돌리면 달라져요`);
        cells++;
      }
    }
    assert.ok(cells >= 1000, `칸 ${cells}`);
  });

  await rule("2) 같은 목록의 번호는 이어진다 — 걸린 항목이 여럿 · 목록이 둘 · 들여쓴 하위 목록", () => {
    const text = "앞 글이에요.\n1. 첫 항목이에요.\n2. 걸리는 문장이 여기 있어요. 뒤 문장이에요.\n3. 셋째 항목이에요.\n  1. 하위 첫째예요.\n  2. 걸리는 문장이 여기 있어요.\n  3. 하위 셋째예요.\n4. 걸리는 문장이 여기 있어요.\n5. 다섯째 항목이에요. 걸리는 문장이 여기 있어요.\n\n다른 목록이에요.\n1. 걸리는 문장이 여기 있어요.\n2. 둘째예요.";
    const out = dropSentences(text, (sentence) => sentence === HIT);
    assert.equal(out, "앞 글이에요.\n1. 첫 항목이에요.\n2. 뒤 문장이에요.\n3. 셋째 항목이에요.\n  1. 하위 첫째예요.\n  2. 하위 셋째예요.\n4. 다섯째 항목이에요.\n\n다른 목록이에요.\n1. 둘째예요.");
  });

  await rule("3) 한 줄에 붙은 번호 — 걸린 문장만 빠지고(머리여도) 다 빠진 항목만 빠진다 · 남은 번호는 1부터 · 목록 앞 글은 문장마다", () => {
    const text = "서류는 세 가지예요. 걸리는 문장이 여기 있어요. 1. 걸리는 문장이 여기 있어요. 영업신고증은 구청에서 받아요. 2. 위생교육은 온라인으로 들어요. 걸리는 문장이 여기 있어요. 3. 사업자등록은 홈택스에서 해요.";
    assert.equal(dropSentences(text, (sentence) => sentence === HIT), "서류는 세 가지예요. 1. 영업신고증은 구청에서 받아요. 2. 위생교육은 온라인으로 들어요. 3. 사업자등록은 홈택스에서 해요.");
    assert.equal(dropSentences("서류는 이래요. 1. 걸리는 문장이 여기 있어요. 2. 위생교육은 온라인으로 들어요. 3. 사업자등록은 홈택스에서 해요.", (sentence) => sentence === HIT), "서류는 이래요. 1. 위생교육은 온라인으로 들어요. 2. 사업자등록은 홈택스에서 해요.");
  });

  await rule("4) 숫자로 끝난 문장도 문장 끝 — 홀로 선 번호 · 날짜 · 소수는 끊지 않는다", async () => {
    assert.deepEqual(sentencesOf("고객센터 번호는 1588-0001. find_priced_providers 로 확인했어요."), ["고객센터 번호는 1588-0001.", "find_priced_providers 로 확인했어요."]);
    assert.deepEqual(sentencesOf("자본금은 5000. 위치는 서울이에요."), ["자본금은 5000.", "위치는 서울이에요."]);
    assert.deepEqual(sentencesOf("기준일은 2026. 12. 20. 기준이에요. 금리는 연 3.5%예요."), ["기준일은 2026. 12. 20. 기준이에요.", "금리는 연 3.5%예요."]);
    assert.deepEqual(sentencesOf("서류는 두 가지예요. 1. 영업신고증이에요. 2. 통장 사본이에요."), ["서류는 두 가지예요.", "1. 영업신고증이에요.", "2. 통장 사본이에요."]);
    const { dropIdentifierSentences } = await import("../lib/talk/customer-words");
    assert.equal(dropIdentifierSentences("고객센터 번호는 1588-0001. find_priced_providers 로 확인했어요."), "고객센터 번호는 1588-0001.");
  });

  // 현실형 답 13 — 손님 글 거름 전체 길(엔진이 확정 답에 거는 차례 그대로). 옛 코드는 걸린 문장만 뺐고, 첫 PR 은 항목째 빼서 정보가 사라졌다(A · B · C · E · H · J · M)
  await rule("5) 현실형 답 13 — 멀쩡한 정보는 남고 걸린 문장만 빠진다", async () => {
    const cw = await import("../lib/talk/customer-words");
    const li = await import("../lib/talk/list-items");
    const { cardSaidWhere } = await import("../lib/talk/card-said-where");
    const { signPromise, signPromiseKept } = await import("../lib/integrations/sign-follow");
    const { dropRepeatedSentences } = await import("../lib/talk/repeat-blocks");
    const now = new Date("2026-12-10T03:00:00Z"), message = "카페 서류가 궁금해요";
    const pipe = (text: string) => {
      let out = li.numberedItemsOnOwnLines(text);
      // 엔진과 같다 — 서명 카드 없는 차례의 서명 약속은 뒤의 signPromiseKept 가 맡는다(lib/talk/engine.ts owned)
      out = cardSaidWhere(out, { cards: [], say: [], owned: signPromise } as never);
      out = cw.customerText(out, { now, message, listTitles: false });
      out = cw.dropUnaskedSelfConduct(out, { acted: false, message });
      out = signPromiseKept(out, false, true);
      out = li.listTitleSeparator(out);
      return dropRepeatedSentences(out);
    };
    const CASES: [string, string, string][] = [
      ["A 둘째 항목 뒤 문장에 도구 이름", "카페 창업에 필요한 서류예요.\n\n1. 영업신고증: 구청 위생과에서 받아요. 신고 뒤 3일 안에 나와요.\n2. 위생교육 이수증: 한국외식업중앙회에서 받아요. find_priced_providers 로 값을 찾았어요.\n3. 사업자등록증: 홈택스에서 신청해요. 보통 3일 걸려요.",
        "카페 창업에 필요한 서류예요.\n\n1. 영업신고증: 구청 위생과에서 받아요. 신고 뒤 3일 안에 나와요.\n2. 위생교육 이수증: 한국외식업중앙회에서 받아요.\n3. 사업자등록증: 홈택스에서 신청해요. 보통 3일 걸려요."],
      ["B 항목 뒤 문장이 카드 되풀이", "필요한 서류를 정리했어요.\n\n1. 영업신고증을 준비하세요. 카드를 띄웠어요.\n2. 위생교육을 받으세요.\n3. 통장 사본을 챙기세요.",
        "필요한 서류를 정리했어요.\n\n1. 영업신고증을 준비하세요.\n2. 위생교육을 받으세요.\n3. 통장 사본을 챙기세요."],
      ["C 한 줄에 붙은 목록", "서류는 세 가지예요. 1. 영업신고증은 구청에서 받아요. find_priced_providers 로 확인했어요. 2. 위생교육은 온라인으로 들어요. 3. 사업자등록은 홈택스에서 해요.",
        "서류는 세 가지예요.\n1. 영업신고증은 구청에서 받아요.\n2. 위생교육은 온라인으로 들어요.\n3. 사업자등록은 홈택스에서 해요."],
      ["D 출처 문장 합치기", "1. 부가세는 연 2회 신고해요. 국세청 기준이에요.\n2. 종합소득세는 5월에 신고해요. 홈택스 기준이에요.\n3. 4대 보험은 매달 신고해요.",
        "1. 부가세는 연 2회 신고해요.\n2. 종합소득세는 5월에 신고해요. 국세청과 홈택스 기준이에요.\n3. 4대 보험은 매달 신고해요."],
      ["E 어긋난 날수", "이번 주 영화예요.\n\n1. 듄 파트 3은 12월 8일 개봉이에요. 개봉 30일 만에 천만이에요.\n2. 어벤져스는 12월 16일 개봉이에요.",
        "이번 주 영화예요.\n\n1. 듄 파트 3은 12월 8일 개봉이에요.\n2. 어벤져스는 12월 16일 개봉이에요."],
      ["F 항목 전부가 묻지 않은 내 행동", "세금계산서 발행 방법이에요.\n\n1. 홈택스에 로그인해요.\n2. 발행 버튼은 직접 눌러야 하는 단계라서, 발행할 때는 제가 대신 누르지 않고 그 앞에서 멈춰요.\n3. 발행 내역을 확인해요.",
        "세금계산서 발행 방법이에요.\n\n1. 홈택스에 로그인해요.\n2. 발행 내역을 확인해요."],
      ["G 머리가 안의 사정", "가게를 찾아봤어요.\n\n1. 검색 결과가 영화관 상영작과 맞지 않았어요. 이번 주말 상영작은 확인하지 못했어요.\n2. 근처 극장은 두 곳이에요.",
        // 기대 바꿈(2026-12-20 PR #961 독립 대조 7차): 머리를 사실 한 줄로 바꿔도 그 문장만 — 뒷 문장은 남는다(main · 목록 아닌 글과 같다)
        "가게를 찾아봤어요.\n\n1. 이번에는 확인하지 못했어요. 이번 주말 상영작은 확인하지 못했어요.\n2. 근처 극장은 두 곳이에요."],
      ["H 항목 뒤 문장이 지키지 못할 서명 약속", "계약서를 만들었어요.\n\n1. 근로계약서를 만들었어요. 이어서 서명 링크 카드를 띄울게요.\n2. 알바생 이름을 확인했어요.",
        "계약서를 만들었어요.\n\n1. 근로계약서를 만들었어요.\n2. 알바생 이름을 확인했어요.\n\n서명 링크를 만들려면 서명할 분 이름이 필요해요. 알려 주시겠어요?"],
      ["I 목록 뒤 보통 글", "1. 부가세는 연 2회예요.\n2. 소득세는 5월이에요.\n\n정리하면 이래요. find_priced_providers 로 찾은 값이에요. 궁금하면 물어보세요.",
        "1. 부가세는 연 2회예요.\n2. 소득세는 5월이에요.\n\n정리하면 이래요. 궁금하면 물어보세요."],
      ["J 글머리표", "- 첫째, 서류를 모아요. 영업신고증을 챙겨요.\n- 둘째, 구청에 가요. find_priced_providers 로 시간을 봤어요.\n- 셋째, 기다려요.",
        "- 첫째, 서류를 모아요. 영업신고증을 챙겨요.\n- 둘째, 구청에 가요.\n- 셋째, 기다려요."],
      ["K 이름: 부제: 설명", "1. 영업신고: 구청: 위생과에서 해요. 서류는 신분증이에요.\n2. 위생교육: 협회: 온라인으로 들어요.",
        "1. 영업신고: 구청\n위생과에서 해요. 서류는 신분증이에요.\n2. 위생교육: 협회\n온라인으로 들어요."],
      ["L 날짜 · 소수", "2026. 12. 20. 기준이에요. 부가세는 10%예요. 금리는 연 3.5%예요.", "2026. 12. 20. 기준이에요. 부가세는 10%예요. 금리는 연 3.5%예요."],
      ["M 소수 든 목록 · 뒤 문장에 도구 이름", "1. 연 3.5% 금리예요.\n2. 한도는 7천만 원이에요. find_priced_providers 로 봤어요.\n3. 기간은 5년이에요.",
        "1. 연 3.5% 금리예요.\n2. 한도는 7천만 원이에요.\n3. 기간은 5년이에요."],
    ];
    for (const [name, input, want] of CASES) assert.equal(pipe(input), want, name);
  });

  /*
   * 6) 사업으로 잇는 한 줄(lib/talk/business-line.ts businessLineTail)도 같은 목록 규칙 — 그 줄은 내용이 아니라 덧붙은 말이라, 항목에서 그 줄만 빠지고(끝 문단으로 옮기거나 · 사업 질문 차례면 뺀다)
   *    항목의 다른 문장은 남는다. 그 줄만 있던 항목은 항목째 빠지고 같은 목록의 뒤 번호가 이어진다. 번호 · 표시만 남은 줄은 없다.
   *    2026-12-20 PR #961 독립 대조 2차: 그 줄이 든 항목을 통째로 빼서('1. 영업신고증을 준비하세요. <줄>' → 항목째) 멀쩡한 앞 문장이 사라지고 목록이 '2.'로 시작했다 ·
   *    사업 질문 차례(dropSteerLine)는 '2. <줄>'에서 '2.'만 남겼다.
   *    칸: 꼴 9 × 항목 수(2 · 3 · 5) × 걸린 항목(첫 · 가운데 · 끝) × 줄 자리(머리 · 가운데 · 꼬리 · 홀로) × 길(옮기기 · 사업 질문 차례 빼기) + 중첩 목록
   */
  await rule("6) 사업으로 잇는 한 줄 — 항목에서 그 줄만 빠지고 항목은 남는다 · 그 줄뿐인 항목만 빠지고 번호는 이어진다 · 조각 없음(옮기기 · 빼기 두 길)", async () => {
    const { businessLine, businessLineTail } = await import("../lib/talk/business-line");
    const line = businessLine({ title: "카페" }, []);
    const LINE_SPOTS = ["head", "middle", "tail", "alone"] as const;
    const steerPaths = [
      { name: "옮기기", message: "주말에 볼 영화 추천해 주세요", tail: `\n\n${line}` },
      { name: "사업 질문 차례 빼기", message: "부가세 신고는 언제 해요?", tail: "" },
    ];
    const withLine = (k: number, spot: (typeof LINE_SPOTS)[number]): string[] => {
      const base = itemSentences(k, null);
      if (spot === "head") return [line, ...base];
      if (spot === "middle") return [base[0]!, line, ...base.slice(1)];
      if (spot === "tail") return [...base, line];
      return [line];
    };
    let cells = 0;
    for (const path of steerPaths) for (const marker of MARKERS) for (const count of [2, 3, 5]) for (const at of [0, Math.floor(count / 2), count - 1]) for (const spot of LINE_SPOTS) {
      const render = (items: string[][]) => {
        const lines = items.map((item, k) => `${inlineMark(marker) ? `${k + 1}. ` : markerOf(marker, k + 1)}${item.join(" ")}`);
        return marker === "inline" ? `영화 이야기는 여기까지예요. ${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : marker === "inline-start" ? `영화 이야기는 여기까지예요.\n${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : `영화 이야기는 여기까지예요.\n${lines.join("\n")}\n\n더 궁금하면 물어보세요.`;
      };
      const clean = Array.from({ length: count }, (_, k) => itemSentences(k, null));
      const items = clean.map((item, k) => (k === at ? withLine(k, spot) : item));
      const out = businessLineTail(render(items), line, path.message);
      const want = `${render(spot === "alone" ? clean.filter((_, k) => k !== at) : clean)}${path.tail}`;
      const label = `${path.name} · ${JSON.stringify(marker)} · ${count}개 · ${at + 1}번째 · ${spot}`;
      assert.equal(out, want, `${label} — ${JSON.stringify(out)}`);
      for (const row of out.split("\n")) assert.doesNotMatch(row, /^[ \t]*(?:\d{1,2}[.)]|[-*•·])[ \t]*$/, `${label}: 표시만 남은 줄`);
      cells++;
    }
    // 중첩 목록 — 하위 항목의 그 줄 · 그 줄뿐인 하위 항목
    const nested = `영화는 재밌어요.\n1. 첫째예요.\n  1. 하위 첫째예요. ${line}\n  2. ${line}\n  3. 하위 셋째예요.\n2. ${line}\n3. 셋째예요.`;
    assert.equal(businessLineTail(nested, line, "영화 추천해 줘"), `영화는 재밌어요.\n1. 첫째예요.\n  1. 하위 첫째예요.\n  2. 하위 셋째예요.\n2. 셋째예요.\n\n${line}`);
    assert.equal(businessLineTail(nested, line, "부가세 신고는 언제 해요?"), "영화는 재밌어요.\n1. 첫째예요.\n  1. 하위 첫째예요.\n  2. 하위 셋째예요.\n2. 셋째예요.");
    assert.ok(cells >= 600, `칸 ${cells}`);
    /*
     * 꾸밈표에 싸인 그 줄('**<줄>**' · '<줄> 😊' · '(<줄>)' · '> <줄>') — 줄이 빠지면 꾸밈표도 함께 빠진다. 번호 · 꾸밈표만 남은 항목 · 문단은 없다(그 줄뿐인 항목은 항목째 빠지고 번호가 이어진다)
     * 2026-12-20 PR #961 3차 깨 보기: '2. **<줄>**' → '2. ** **' · '- <줄> 😊' → '- 😊' · '2. (<줄>) 3.' → '2. ( )' (무작위 3000편 중 114편)
     */
    const WRAPS = ["**{l}**", "*{l}*", "{l} 😊", "😊 {l}", "({l})", "_{l}_", "{l} 🙂🙂", "\"{l}\"", "“{l}”", "「{l}」"];
    let wrapped = 0;
    for (const path of steerPaths) for (const wrap of WRAPS) for (const marker of MARKERS) for (const count of [2, 3]) for (const at of [0, count - 1]) for (const spot of LINE_SPOTS) {
      const render = (items: string[][]) => {
        const lines = items.map((item, k) => `${inlineMark(marker) ? `${k + 1}. ` : markerOf(marker, k + 1)}${item.join(" ")}`);
        return marker === "inline" ? `영화 이야기는 여기까지예요. ${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : marker === "inline-start" ? `영화 이야기는 여기까지예요.\n${lines.join(" ")}\n\n더 궁금하면 물어보세요.` : `영화 이야기는 여기까지예요.\n${lines.join("\n")}\n\n더 궁금하면 물어보세요.`;
      };
      const clean = Array.from({ length: count }, (_, k) => itemSentences(k, null));
      const items = clean.map((item, k) => (k === at ? withLine(k, spot).map((sentence) => (sentence === line ? wrap.replace("{l}", line) : sentence)) : item));
      const out = businessLineTail(render(items), line, path.message);
      const want = `${render(spot === "alone" ? clean.filter((_, k) => k !== at) : clean)}${path.tail}`;
      assert.equal(out, want, `꾸밈표 ${JSON.stringify(wrap)} · ${path.name} · ${JSON.stringify(marker)} · ${count}개 · ${at + 1}번째 · ${spot} — ${JSON.stringify(out)}`);
      wrapped++;
    }
    assert.ok(wrapped >= 500, `꾸밈표 칸 ${wrapped}`);
    // 문단 하나가 꾸밈표 + 그 줄뿐이면 문단째 빠진다
    for (const wrap of ["**{l}**", "> {l}", "({l})", "{l} 😊", "\"{l}\""]) {
      const input = `영화는 재밌어요.\n\n${wrap.replace("{l}", line)}`;
      assert.equal(businessLineTail(input, line, "영화 추천해 줘"), `영화는 재밌어요.\n\n${line}`, `${JSON.stringify(input)} 옮기기`);
      assert.equal(businessLineTail(input, line, "부가세 신고는 언제 해요?"), "영화는 재밌어요.", `${JSON.stringify(input)} 빼기`);
    }
  });

  /*
   * 7) 중첩 목록 — 하위 항목은 윗 항목의 몫. 윗 항목이 빠지면 하위 항목이 앞 항목 밑에 붙지 않는다(같은 자리 번호가 겹치거나 글 앞으로 들여쓰기를 잃고 올라서지 않는다).
   *    덜지 않고 옮기는 길(사업으로 잇는 한 줄 — 옮기기 · 사업 질문 차례 빼기)은 하위 항목이 그 자리로 올라서고(글 손실 없음), 머리로 거르는 길(dropSentences)은 함께 빠진다(머리가 기준).
   *    어느 길이든: 같은 자리 · 같은 부호 번호는 1부터 이어진다 · 들여쓴 줄 위에는 늘 그 윗 항목 줄이 있다 · 표시만 남은 줄 없음 · 첫 줄은 들여쓰지 않는다.
   * 2026-12-20 PR #961 3차 깨 보기 셋째: '1. <줄>\n   1. 1층이 좋아요.\n   2. …\n2. 구청 …' → '1. 1층이 좋아요.\n   2. …\n1. 구청 …'(위 단계 '1.'이 둘) ·
   *   '1. find_offices 도구로 확인했어요.\n   - 강남은 …'의 머리를 빼자 '- 강남은 …'이 앞 글 밑으로 갔다
   */
  await rule("7) 중첩 목록 — 빠진 윗 항목의 하위는 그 자리로 올라선다 · 머리만 걸린 윗 항목은 남는다 · 번호는 자리마다 이어진다 · 하위가 앞 항목 밑에 붙지 않는다", async () => {
    const { businessLine, businessLineTail } = await import("../lib/talk/business-line");
    const line = businessLine({ title: "카페" }, []);
    const PARENTS = ["1. ", "1) ", "- "], KIDS = ["1. ", "- ", "1) "], INDENTS = ["   ", "  ", "    "];
    type Node = { sentences: string[]; kids: string[][] };
    const render = (nodes: Node[], parent: string, kid: string, indent: string) => nodes.map((node, k) => [`${markerOf(parent, k + 1)}${node.sentences.join(" ")}`, ...node.kids.map((sentences, j) => `${indent}${markerOf(kid, j + 1)}${sentences.join(" ")}`)].join("\n")).join("\n");
    /** 번호는 자리(들여쓰기)마다 · 같은 부호끼리 1부터 이어진다 — 더 얕은 줄이 끼면 그 자리의 새 묶음 */
    const checkShape = (out: string, label: string) => {
      const rows = out.split("\n");
      assert.ok(!/^[ \t]/.test(rows[0] ?? ""), `${label}: 첫 줄이 들여쓰였어요 — ${JSON.stringify(out)}`);
      const counters = new Map<string, number>();
      rows.forEach((row, at) => {
        assert.doesNotMatch(row, /^[ \t]*(?:\d{1,2}[.)]|[-*•·])[ \t]*$/, `${label}: 표시만 남은 줄`);
        if (!row.trim()) { counters.clear(); return; }
        const indent = row.match(/^[ \t]*/)![0].length;
        for (const key of [...counters.keys()]) if (Number(key.split("|")[0]) > indent) counters.delete(key);
        // 들여쓴 줄 위로 더 얕은 첫 줄은 목록 항목이다(하위가 앞 글 밑에 붙지 않는다)
        if (indent > 0) {
          const above = rows.slice(0, at).reverse().find((before) => before.trim() && before.match(/^[ \t]*/)![0].length < indent);
          assert.ok(above && MARK.test(above), `${label}: 하위 줄 '${row.trim()}' 위가 목록 항목이 아니에요 — ${JSON.stringify(out)}`);
        }
        const numbered = /^[ \t]*(\d{1,2})([.)])[ \t]/.exec(row);
        if (!numbered) return;
        const key = `${indent}|${numbered[2]}`, want = (counters.get(key) ?? 0) + 1;
        assert.equal(Number(numbered[1]), want, `${label}: '${row.trim()}' 번호가 ${want} 이어야 해요 — ${JSON.stringify(out)}`);
        counters.set(key, want);
      });
    };
    let cells = 0;
    for (const parent of PARENTS) for (const kid of KIDS) for (const indent of INDENTS) for (const count of [2, 3]) for (const at of [0, count - 1]) for (const kidCount of [1, 2, 3]) for (const spot of ["parentAlone", "kidAlone", "kidTail", "parentHead"] as const) {
      const clean: Node[] = Array.from({ length: count }, (_, k) => ({ sentences: itemSentences(k, null).slice(0, 2), kids: k === at || k === 0 ? Array.from({ length: kidCount }, (_, j) => [`하위 ${k + 1}-${j + 1}은 ${j + 3}천만 원이에요.`]) : [] }));
      const withLine: Node[] = clean.map((node, k) => k !== at ? node : spot === "parentAlone" ? { ...node, sentences: [line] } : spot === "parentHead" ? { ...node, sentences: [line, ...node.sentences] } : spot === "kidAlone" ? { ...node, kids: [...node.kids.slice(0, 1), [line], ...node.kids.slice(1)] } : { ...node, kids: node.kids.map((sentences, j) => (j === 0 ? [...sentences, line] : sentences)) });
      const input = `영화 이야기는 여기까지예요.\n${render(withLine, parent, kid, indent)}`;
      const label = `${JSON.stringify(parent)} · 하위 ${JSON.stringify(kid)} · 들여쓰기 ${indent.length} · ${count}개 · ${at + 1}번째 · 하위 ${kidCount} · ${spot}`;
      for (const message of ["주말에 볼 영화 추천해 주세요", "부가세 신고는 언제 해요?"]) {
        const out = businessLineTail(input, line, message);
        const body = message.includes("영화") ? out.replace(new RegExp(`\\n\\n${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "") : out;
        assert.ok(!body.includes(line), `${label}: 그 줄이 본문에 남았어요 — ${JSON.stringify(out)}`);
        checkShape(body, `${label} · ${message}`);
        // 옮기는 길은 글을 잃지 않는다 — 그 줄 밖의 문장은 모두 같은 차례로 남는다
        const want = withLine.flatMap((node) => [...node.sentences, ...node.kids.flat()]).filter((sentence) => sentence !== line);
        const left = body.split("\n").flatMap((row) => sentencesOf(row.replace(MARK, "")));
        assert.deepEqual(left.slice(1), want, `${label}: 남은 문장 — ${JSON.stringify(out)}`);
        cells++;
      }
      // 빼는 길 — 윗 항목 머리만 빠지면 그 항목(뒷 문장 · 하위 항목)은 남는다
      const hitInput = `영화 이야기는 여기까지예요.\n${render(clean.map((node, k) => (k === at ? { ...node, sentences: [HIT, ...node.sentences.slice(1)] } : node)), parent, kid, indent)}`;
      const dropped = dropSentences(hitInput, (sentence) => sentence === HIT);
      checkShape(dropped, `${label} · dropSentences`);
      assert.equal(dropped, `영화 이야기는 여기까지예요.\n${render(clean.map((node, k) => (k === at ? { ...node, sentences: node.sentences.slice(1) } : node)), parent, kid, indent)}`, `${label} · dropSentences`);
      // 빼는 길 — 윗 항목 문장이 다 빠지면 하위 항목이 그 자리 · 번호를 잇는다(하위 문장을 잃지 않는다)
      const allInput = `영화 이야기는 여기까지예요.\n${render(clean.map((node, k) => (k === at ? { ...node, sentences: [HIT] } : node)), parent, kid, indent)}`;
      const emptied = dropSentences(allInput, (sentence) => sentence === HIT);
      checkShape(emptied, `${label} · dropSentences(다 빠짐)`);
      assert.deepEqual(emptied.split("\n").flatMap((row) => sentencesOf(row.replace(MARK, ""))).slice(1), clean.flatMap((node, k) => [...(k === at ? [] : node.sentences), ...node.kids.flat()]), `${label} · dropSentences(다 빠짐) 남은 문장 — ${JSON.stringify(emptied)}`);
      cells++;
      cells++;
    }
    assert.ok(cells >= 1500, `칸 ${cells}`);
    // 깨 보기 그 글 — 옮기기
    const broken = `1. ${line}\n   1. 1층이 좋아요.\n   2. 재료비가 30%예요.\n2. 구청 위생과에 내요.\n   1. 영업신고증을 준비하세요.`;
    assert.equal(businessLineTail(broken, line, "주말에 볼 영화 추천해 주세요"), `1. 1층이 좋아요.\n2. 재료비가 30%예요.\n3. 구청 위생과에 내요.\n   1. 영업신고증을 준비하세요.\n\n${line}`);
    assert.equal(dropSentences("정리하면 이래요.\n1. find_offices 도구로 확인했어요.\n   - 강남은 월 30만 원이에요.\n   - 마포는 월 25만 원이에요.\n2. 계약 전에 꼭 물어보세요.", (sentence) => /find_/.test(sentence)), "정리하면 이래요.\n1. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요.\n3. 계약 전에 꼭 물어보세요.");
  });

  /*
   * 8) 어느 거름이든 항목의 머리 문장이 걸리면 그 문장만 빠진다 — 뒷 문장(서류 이름 · 값)과 하위 항목은 남는다. 머리 앞의 항목 이름은 머리 문장의 일부라 함께 빠진다(②).
   *    2026-12-20 PR #961 독립 대조 5차: 머리가 '위에 띄운 카드에 정리해 두었어요.' · 'find_offices 도구로 확인했어요.' · '말씀하신 내용은 적어 뒀어요.'인 항목을 통째로 빼서
   *    서류 셋 중 둘 · '강남은 월 30만 원' · '가장 저렴한 값'이 사라졌다. 6차: 곁말 · 내용을 동사 표로 갈랐더니 표 밖 동사('find_offices 로 알아봤어요 · show_card 로 정리했어요')에서 다시 값을 잃었다.
   *    → 가르지 않는다. 이름째 빠진 머리 뒤 조각('3. 한 번에 큰 매출이 생겨요.')은 main 과 같다(② — 이름을 따로 다루는 길은 8~10차 대조에서 거름 판정과 어긋났다)
   */
  await rule("8) 어느 거름이든 머리가 걸리면 그 문장만 — 거름 × 꼴 4 × 항목 수 × 걸린 항목: 뒷 문장 · 하위 항목은 남고 번호 그대로 · 머리 앞 이름은 머리와 함께", async () => {
    const cw = await import("../lib/talk/customer-words");
    const li = await import("../lib/talk/list-items");
    const { cardSaidWhere } = await import("../lib/talk/card-said-where");
    const { signPromise, signPromiseKept } = await import("../lib/integrations/sign-follow");
    const { dropFillerSentences } = await import("../lib/talk/light-questions");
    const ask = "이번 달 장사를 같이 돌아봐 줘";
    const FILTERS: Array<[string, (text: string) => string, string]> = [
      ["카드 자리", (text) => cardSaidWhere(text, { cards: [], say: [] } as never), "위에 띄운 카드에 정리해 두었어요."],
      ["카드 자리(눌러 주세요)", (text) => cardSaidWhere(text, { cards: [], say: [] } as never), "위에 이미 띄운 카드에서 눌러 주세요."],
      ["채움 말", dropFillerSentences, "먼저 제가 이해한 내용을 짧게 정리할게요."],
      ["내가 누르는 일", (text) => cw.dropUnaskedSelfConduct(text, { acted: false, message: ask }), "단체 주문 결제는 제가 대신 누르지 않아요."],
      ["저장된 다른 사업", (text) => cw.dropSavedBusinessTie(text, { names: ["중고 명품 가방"], message: ask }), "중고 명품 가방을 파실 때도 같아요."],
      ["서명 약속(서명 카드 차례)", (text) => signPromiseKept(text, true, true), "카드에서 서명 요청을 눌러 주세요."],
      ["내부 자료 이름", (text) => cw.customerText(text), "단체 주문은 show_card로 정리돼요."],
      ["어긋난 날수", (text) => cw.dropStaleDayCounts(`12월 8일 개봉한 영화예요.\n${text}`, new Date("2026-12-10T03:00:00Z")).replace(/^12월 8일 개봉한 영화예요\.\n/, ""), "개봉 30일 만에 관객이 늘었어요."],
      // 내부 이름 뒤 어떤 말이 와도(표에 없는 동사 — 6차 대조가 찾은 서른셋 가운데 넷 · 할 일 안내 · 상태 말)
      ...["find_offices 도구로 확인했어요.", "find_offices 로 알아봤어요.", "show_card 로 정리했어요.", "web_search 로 비교했어요.", "find_offices 로 찾아 드렸어요.", "고객 명단은 save_facts 로 저장하면 돼요.", "메뉴판은 save_facts 에 저장돼 있어요.", "신고 서류는 web_search 로 확인할 수 있어요."]
        .map((hit) => [`내부 이름 '${hit}'`, cw.dropIdentifierSentences, hit] as [string, (text: string) => string, string]),
    ];
    const FORMS = ["1. ", "1) ", "- ", "inline"] as const;
    const render = (form: (typeof FORMS)[number], items: string[][]) => {
      const lead = "정리하면 이래요.";
      if (form === "inline") return `${lead} ${items.map((item, k) => `${k + 1}. ${item.join(" ")}`).join(" ")}\n\n궁금하면 물어보세요.`;
      return `${lead}\n${items.map((item, k) => `${markerOf(form, k + 1)}${item.join(" ")}`).join("\n")}\n\n궁금하면 물어보세요.`;
    };
    const facts = (k: number) => [`서류는 영업신고증 ${k + 1}호예요.`, `값은 월 ${k + 2}0만 원이에요.`];
    const wrong: string[] = [];
    let cells = 0;
    for (const [kind, run, hit] of FILTERS) for (const form of FORMS) for (const count of [2, 3, 5]) for (let at = 0; at < count; at++) {
      const items = Array.from({ length: count }, (_, k) => facts(k));
      // 기대 = 걸린 문장이 처음부터 없던 글을 같은 거름에 넣은 것(손님 글 거름은 한 줄 목록을 제 줄로 · '이름: 부제:'를 두 줄로 맞춘다)
      const out = run(render(form, items.map((item, k) => (k === at ? [hit, ...item] : item))));
      cells++;
      // 손님 글 전체 거름(customerText) 밖의 거름은 걸린 문장이 없는 글을 그대로 둔다 — 기대가 거름 탓에 함께 망가지지 않게
      if (!kind.startsWith("내부 자료") && run(render(form, items)) !== render(form, items)) wrong.push(`${kind} · ${form}: 걸린 문장이 없는 글이 바뀌었어요`);
      if (out !== run(render(form, items)) || out.includes(hit)) wrong.push(`${kind} · ${form} · ${count}개 · ${at + 1}번: ${JSON.stringify(out)}`);
    }
    // 문장이 다 빠진 윗 항목의 바로 아래 하위 항목은 그 항목 자리를 잇는다 — 윗 목록의 표시 · 번호로(번호는 이어진다)
    for (const [kind, run, hit] of FILTERS) for (const [marker, sub] of [["1. ", "- "], ["1. ", "1. "], ["- ", "- "], ["- ", "1) "]] as const) {
      const outer = (n: number) => markerOf(marker, n);
      const nested = `정리하면 이래요.\n${outer(1)}${hit}\n   ${markerOf(sub, 1)}강남은 월 30만 원이에요.\n   ${markerOf(sub, 2)}마포는 월 25만 원이에요.\n${outer(2)}계약 전에 꼭 물어보세요.`;
      const want = `정리하면 이래요.\n${outer(1)}강남은 월 30만 원이에요.\n${outer(2)}마포는 월 25만 원이에요.\n${outer(3)}계약 전에 꼭 물어보세요.`;
      const out = run(nested);
      cells++;
      if (out !== run(want) || out.includes(hit)) wrong.push(`하위 항목 ${kind} · '${marker}' 밑 '${sub}': ${JSON.stringify(out)}`);
      // 이름이 있는 윗 항목도 같다 — 이름은 머리 문장의 일부라 함께 빠지고 하위 항목이 그 자리 · 번호를 잇는다(②)
      const titled = `정리하면 이래요.\n${outer(1)}사무실 값: ${hit}\n   ${markerOf(sub, 1)}강남은 월 30만 원이에요.\n${outer(2)}계약 전에 꼭 물어보세요.`;
      const keptTitle = run(titled);
      cells++;
      if (keptTitle !== run(`정리하면 이래요.\n${outer(1)}강남은 월 30만 원이에요.\n${outer(2)}계약 전에 꼭 물어보세요.`) || keptTitle.includes(hit)) wrong.push(`이름 있는 윗 항목 ${kind} · '${marker}' 밑 '${sub}': ${JSON.stringify(keptTitle)}`);
    }
    // 머리 앞의 항목 이름은 머리 문장째 판단한다('신메뉴: <걸린 문장> 가을 메뉴 셋이에요.' → '가을 메뉴 셋이에요.' — main 과 같다 · ②). 머리가 안 걸리면 이름은 그대로
    for (const [kind, run, hit] of FILTERS) for (const title of ["신메뉴: ", "이름 1: 부제 1: ", "**서류**: ", "단체 주문 받기: "]) {
      const out = run(`정리하면 이래요.\n1. ${title}${hit} 가을 메뉴 셋이에요.\n2. 값은 월 20만 원이에요.`);
      cells++;
      if (out !== run(`정리하면 이래요.\n1. 가을 메뉴 셋이에요.\n2. 값은 월 20만 원이에요.`) || out.includes(hit)) wrong.push(`이름 '${title}' · ${kind}: ${JSON.stringify(out)}`);
      const second = run(`정리하면 이래요.\n1. ${title}가을 메뉴 셋이에요. ${hit}\n2. 값은 월 20만 원이에요.`);
      cells++;
      if (second !== run(`정리하면 이래요.\n1. ${title}가을 메뉴 셋이에요.\n2. 값은 월 20만 원이에요.`) || second.includes(hit)) wrong.push(`이름 '${title}' · 뒷 문장 · ${kind}: ${JSON.stringify(second)}`);
    }
    // 따옴표 · 괄호 안의 쌍점은 항목 이름이 아니다
    for (const head of ["'이름: 홍길동' 칸을 고쳤어요.", "(참고: 내부 메모) 칸을 고쳤어요.", "“메모: 확인” 칸을 고쳤어요."]) {
      const out = dropSentences(`정리하면 이래요.\n1. ${head} 값은 10원이에요.`, (sentence) => sentence === head);
      cells++;
      if (out !== "정리하면 이래요.\n1. 값은 10원이에요.") wrong.push(`따옴표 이름 '${head}': ${JSON.stringify(out)}`);
    }
    // 5 · 6차 대조자가 본 글 그대로 — 엔진이 확정 답에 거는 차례(rule 5 와 같은 길)
    const now = new Date("2026-12-10T03:00:00Z"), message = "카페 서류가 궁금해요";
    const pipe = (text: string) => {
      let out = li.numberedItemsOnOwnLines(text);
      out = cardSaidWhere(out, { cards: [], say: [], owned: signPromise } as never);
      out = cw.customerText(out, { now, message, listTitles: false });
      out = cw.dropUnaskedSelfConduct(out, { acted: false, message });
      out = signPromiseKept(out, false, true);
      return li.listTitleSeparator(out);
    };
    const SEEN: Array<[string, string]> = [
      ["서류는 이래요. 1. 위에 띄운 카드에 정리해 두었어요. 영업신고증이에요. 2. 위에 띄운 카드에 정리해 두었어요. 위생교육 이수증이에요. 3. 사업자등록증이에요.", "서류는 이래요.\n1. 영업신고증이에요.\n2. 위생교육 이수증이에요.\n3. 사업자등록증이에요."],
      ["1. 위에 이미 띄운 카드에서 눌러 주세요. 영업신고증은 원본이에요.\n2. 이수증은 6시간이에요.", "1. 영업신고증은 원본이에요.\n2. 이수증은 6시간이에요."],
      ["1. find_offices 도구로 확인했어요. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요.", "1. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요."],
      ["정리하면 이래요.\n1. find_offices 로 알아봤어요. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요.", "정리하면 이래요.\n1. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요."],
      ["손님이 줄어든 건 이렇게 해 볼 수 있어요.\n1. 단골 안부 문자: 수신 동의받은 분께 보내요. 재방문이 늘 거예요.\n2. 평일 낮 음료 할인: 한가한 시간에 손님을 모아요. 하루 몇 잔이라도 늘 거예요.\n3. 단체 주문 받기: show_card로 단체 주문을 정리해요. 한 번에 큰 매출이 생겨요.", "손님이 줄어든 건 이렇게 해 볼 수 있어요.\n1. 단골 안부 문자: 수신 동의받은 분께 보내요. 재방문이 늘 거예요.\n2. 평일 낮 음료 할인: 한가한 시간에 손님을 모아요. 하루 몇 잔이라도 늘 거예요.\n3. 한 번에 큰 매출이 생겨요."],
    ];
    for (const [input, want] of SEEN) { cells++; const out = pipe(input); if (out !== want) wrong.push(`본 글: ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`); }
    assert.ok(cells >= 500, `칸 ${cells}`);
    assert.deepEqual(wrong, [], `${wrong.length}/${cells} — ${wrong.join("\n")}`);
  });

  /*
   * 9) 부호 앞 빈칸('요 !' · '요 ?' · '요 .')도 문장 끝 — 걸린 문장만 빠지고 앞 문장은 남는다(2026-12-20 PR #961 독립 대조 5차: 문장 나누기를 한 곳으로 모으며 부호 바로 앞이 빈칸이면
   *    끝으로 보지 않아 '카페는 월 매출이 중요해요 ! save_facts 로 저장했어요.'에서 앞 문장까지 빠졌고, 카드 자리 거름은 답 전체를 비상 한 줄로 바꿨다 — main 은 갈랐다)
   */
  await rule("9) 부호 앞 빈칸도 문장 끝 — 걸린 문장만 빠진다(거름 넷 × 부호 셋 × 빈칸 수)", async () => {
    const cw = await import("../lib/talk/customer-words");
    const { cardSaidWhere } = await import("../lib/talk/card-said-where");
    assert.deepEqual(sentencesOf("카페는 월 매출이 중요해요 ! 다음으로 넘어가요."), ["카페는 월 매출이 중요해요 !", "다음으로 넘어가요."]);
    assert.deepEqual(sentencesOf("어떠세요 ? 그럼 시작해요."), ["어떠세요 ?", "그럼 시작해요."]);
    const ask = "이번 달 장사를 같이 돌아봐 줘";
    const RUNS: Array<[string, (text: string) => string, string]> = [
      ["customerText", (text) => cw.customerText(text), "save_facts 로 저장했어요."],
      ["customerText(도구)", (text) => cw.customerText(text), "take_action 도구를 불렀어요."],
      ["cardSaidWhere", (text) => cardSaidWhere(text, { cards: [], say: [] } as never), "위에 띄운 카드에서 눌러 주세요."],
      ["dropUnaskedSelfConduct", (text) => cw.dropUnaskedSelfConduct(text, { acted: false, message: ask }), "단체 주문 결제는 제가 대신 누르지 않아요."],
    ];
    const wrong: string[] = [];
    for (const [name, run, hit] of RUNS) for (const mark of ["!", "?", "."]) for (const gap of [" ", "  "]) for (const tail of ["", " 다음으로 넘어가요."]) {
      const front = `카페는 월 매출이 중요해요${gap}${mark}`;
      const out = run(`${front} ${hit}${tail}`);
      const want = `${front}${tail}`;
      if (out !== want) wrong.push(`${name} '${front} ${hit}${tail}' → ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length} — ${wrong.slice(0, 3).join(" / ")}`);
  });

  /*
   * 10) 고쳐 쓴 문장은 그 자리만 바뀐다 — 항목의 다른 문장(값)은 남고, 항목 이름은 따로 한 덩이라(8차) 거름이 이름을 고치면 고친 이름 한 번 · 안 고치면 그대로 한 번(두 번 붙지 않는다).
   *     2026-12-20 PR #961 독립 대조 7차: ① 안의 사정 거름(dropInternalState)이 머리를 사실 한 줄로 바꾸면 '강남은 월 30만 원이에요' · '가장 저렴한 곳은 …'을 지웠다(main 은 남김)
   *     ② 약어 풀이(plainLatin)가 'VAT: 월 3만 원' 머리를 '부가세(VAT): 월 3만 원'으로 고치자 이름 'VAT: '가 한 번 더 붙었다('- VAT: 부가세(VAT): …').
   */
  await rule("10) 고쳐 쓴 문장은 그 자리만 — 고친 길 × 이름 × 꼴 × 걸린 자리: 다른 문장은 남고 이름은 두 번 붙지 않는다 · 7차 대조자 본 글", async () => {
    const cw = await import("../lib/talk/customer-words");
    const REWRITES: Array<[string, (sentence: string) => string]> = [
      ["약어 풀이", (sentence) => sentence.replace("VAT", "부가세(VAT)")],
      ["사실 한 줄", (sentence) => (sentence.includes("VAT") ? "이번에는 가격을 확인하지 못했어요." : sentence)],
      ["앞을 덜어 냄", (sentence) => sentence.replace(/^.*VAT[^가-힣]*/, "")],
    ];
    const TITLES = ["", "VAT: ", "VAT 별도: ", "**VAT**: ", "세금: 부제: ", "단체 주문 받기: "];
    const wrong: string[] = [];
    let cells = 0;
    for (const [kind, rewrite] of REWRITES) for (const title of TITLES) for (const form of ["1. ", "- ", "inline"] as const) for (const spot of [0, 1]) {
      const head = title.includes("VAT") ? `${title}월 3만 원이에요.` : `${title}VAT 는 월 3만 원이에요.`;
      const item = spot === 0 ? [head, "강남은 월 30만 원이에요."] : ["강남은 월 30만 원이에요.", head.replace(title, "")];
      const items = [item, ["마포는 월 25만 원이에요."]];
      const render = (list: string[][]) => (form === "inline" ? `정리하면 이래요. ${list.map((one, k) => `${k + 1}. ${one.join(" ")}`).join(" ")}` : `정리하면 이래요.\n${list.map((one, k) => `${form === "1. " ? `${k + 1}. ` : form}${one.join(" ")}`).join("\n")}`);
      const unit = (sentence: string) => (sentence.includes("VAT") ? rewrite(sentence) : sentence);
      const out = mapSentences(render(items), unit);
      // 기대: 머리 앞의 이름은 머리 문장의 일부 — 거름은 이름째 머리 문장 하나를 고친다(main 과 같다 · ②). 고친 머리에 이름을 다시 붙이지 않는다
      const headOut = (sentence: string) => unit(sentence);
      const want = render(items.map((one) => one.map((sentence, k) => (k === 0 ? headOut(sentence) : unit(sentence))).filter(Boolean)));
      cells++;
      if (out !== want) wrong.push(`${kind} · 이름 '${title}' · ${form} · ${spot ? "뒷 문장" : "머리"}: ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`);
      // 이름은 두 번 붙지 않는다(7차 대조 'VAT: 부가세(VAT): …') — 들어간 글보다 많이 나오지 않는다
      if (title && out.split(title.trimEnd()).length > render(items).split(title.trimEnd()).length) wrong.push(`이름 겹침 · ${kind} · '${title}' · ${form}: ${JSON.stringify(out)}`);
    }
    // 7차 대조자 본 글 그대로 — main 과 같은 결과
    const SEEN: Array<[string, (text: string) => string, string, string]> = [
      ["안의 사정", cw.dropInternalState, "1. 검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요.", "1. 이번에는 가격을 확인하지 못했어요. 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요."],
      ["손님 글(안의 사정)", (text) => cw.customerText(text), "3. 검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요. 가장 저렴한 곳은 월 30,000원 (비상주)인 엑스 센터예요.", "3. 이번에는 가격을 확인하지 못했어요. 가장 저렴한 곳은 월 30,000원 (비상주)인 엑스 센터예요."],
      ["약어 풀이", cw.plainLatin, "- VAT: 월 3만 원이에요. 부가세는 별도예요.", "- 부가세(VAT): 월 3만 원이에요. 부가세는 별도예요."],
      ["손님 글(약어 풀이)", (text) => cw.customerText(text), "1. VAT: 월 3만 원이에요. 부가세는 별도예요.\n2. NCB: 신용 점수예요.", "1. 부가세(VAT): 월 3만 원이에요. 부가세는 별도예요.\n2. 신용평점(NCB): 신용 점수예요."],
    ];
    for (const [kind, run, input, want] of SEEN) { cells++; const out = run(input); if (out !== want) wrong.push(`본 글 ${kind}: ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`); }
    assert.ok(cells >= 100, `칸 ${cells}`);
    assert.deepEqual(wrong, [], `${wrong.length}/${cells} — ${wrong.join("\n")}`);
  });

  /*
   * 11) 항목 이름은 머리 문장의 일부 — 걸리는 말(도구 이름 · 내가 안 누르는 일 · 저장된 다른 사업 · 카드 자리 말)이 이름에 있으면 그 머리 문장째 빠지고, 이름만 남거나
   *     이름 없는 본문만 남지 않는다. 다른 문장 · 항목의 사실은 남는다. 거름을 이어 불러도 같다(엔진 close 차례).
   *     2026-12-20 PR #961 독립 대조 8차: 쌍점 앞 토막을 이름으로 남겨 'find_offices 로 찾은 곳: 마포는 …'이 나갔다. 9차: 이름만 거르면 '대신 누르지 않는 단계: 세금계산서 발행' → '세금계산서 발행'.
   *     10차: 앞 거름이 남긴 이름을 뒤 거름이 머리째 빼며 '강남은 월 30만 원'을 잃었고(거름 이어 부르기), 계획서 카드 거름은 이름만 걸리고 머리 전체는 안 걸려 값 문장을 잃었다.
   */
  await rule("11) 항목 이름은 머리 문장의 일부 — 걸리는 말이 든 이름 × 거름 × 꼴 × 하위 항목: 걸린 말은 남지 않고 다른 문장은 남는다 · 거름 이어 부르기 · 8 · 9 · 10차 대조자 본 글", async () => {
    const cw = await import("../lib/talk/customer-words");
    const cs = await import("../lib/talk/card-said-where");
    const IDENT = /[a-z]+_[a-z]+/;
    const CASES: Array<{ name: string; run: (text: string) => string; titles: string[]; banned: RegExp }> = [
      { name: "도구 이름", run: cw.dropIdentifierSentences, titles: ["find_offices 로 찾은 곳: ", "save_facts: ", "**show_card** 결과: ", "결과: find_offices: "], banned: IDENT },
      { name: "손님 글(도구 이름)", run: (text) => cw.customerText(text), titles: ["find_offices 로 찾은 곳: ", "save_facts: ", "**show_card** 결과: "], banned: IDENT },
      { name: "내가 누르는 말", run: (text) => cw.dropUnaskedSelfConduct(text, { acted: false, message: "사무실 값 알려 주세요" }), titles: ["단체 주문 결제는 제가 대신 누르지 않아요: "], banned: /대신 누르지/ },
      { name: "카드 자리 말", run: (text) => cs.cardSaidWhere(text, { cards: [], say: [] }), titles: ["위에 이미 띄운 카드에서 눌러 주세요: "], banned: /카드에서 눌러/ },
      { name: "문장 덜기(머리에 걸린 말)", run: (text) => dropSentences(text, (sentence) => sentence.includes(HIT)), titles: ["확인했어요: ", "제가 정리했어요: ", "이렇게 했다: "], banned: /확인했어요|정리했어요|했다:/ },
    ];
    const HEAD = "서류 목록이에요.";
    const wrong: string[] = [];
    let cells = 0;
    for (const one of CASES) for (const title of one.titles) for (const form of ["1. ", "- ", "inline", "kids"] as const) {
      const head = one.name.startsWith("문장 덜기") ? `${title}${HIT}` : `${title}${HEAD}`;
      const text = form === "inline" ? `정리하면 이래요. 1. ${head} 강남은 월 30만 원이에요. 2. 마포는 월 25만 원이에요.`
        : form === "kids" ? `정리하면 이래요.\n1. ${head}\n   - 강남은 월 30만 원이에요.\n2. 마포는 월 25만 원이에요.`
        : `정리하면 이래요.\n${form === "1. " ? "1. " : form}${head} 강남은 월 30만 원이에요.\n${form === "1. " ? "2. " : form}마포는 월 25만 원이에요.`;
      cells++;
      const out = one.run(text);
      const why: string[] = [];
      if (one.banned.test(out)) why.push("걸린 말이 남음");
      // 이름이 걸리면 그 머리 문장째 — 이름 없는 본문이 남지 않는다(9차 · ②)
      if (!one.name.startsWith("문장 덜기") && out.includes(HEAD)) why.push("걸린 이름의 본문이 이름 없이 남음");
      for (const fact of ["강남은 월 30만 원이에요.", "마포는 월 25만 원이에요."]) if (!out.includes(fact)) why.push(`사실 잃음 '${fact}'`);
      if (out.split("\n").some((line) => /^\s*(?:\d{1,2}[.)]|[-*•·])\s*$/.test(line))) why.push("표시만 남은 줄");
      if (why.length) wrong.push(`${one.name} · 이름 '${title}' · ${form}: ${why.join(" · ")} — ${JSON.stringify(out)}`);
    }
    // 머리가 안 걸리면 이름은 그대로 — 뒷 문장만 걸려도 이름 · 머리는 남는다
    for (const title of ["단체 주문 받기: ", "신메뉴: ", "**서류**: ", "VAT 별도: "]) {
      cells++;
      const out = cw.dropIdentifierSentences(`이번 달 정리예요.\n3. ${title}한 번에 큰 매출이 생겨요. show_card로 단체 주문을 정리해요.`);
      if (out !== `이번 달 정리예요.\n3. ${title}한 번에 큰 매출이 생겨요.`) wrong.push(`멀쩡한 이름 '${title}': ${JSON.stringify(out)}`);
    }
    // 10차 대조자 본 글 — 거름 이어 부르기(앞 거름이 머리의 걸린 문장을 빼도 이름이 뒷 문장에 옮겨 붙어 뒤 거름에 걸리지 않는다)
    const CHAIN: Array<[string, () => string, string]> = [
      ["손님 글(도구 이름 → 안의 이름)", () => cw.customerText("사무실 값이에요.\n1. 확인된 표: 단체 주문은 show_card로 정리돼요. 강남은 월 30만 원이에요.\n2. 서초는 월 28만 원이에요.", { message: "이번 달 장사를 같이 돌아봐 줘" }), "사무실 값이에요.\n1. 강남은 월 30만 원이에요.\n2. 서초는 월 28만 원이에요."],
      ["카드 자리 → 손님 글", () => cw.customerText(cs.cardSaidWhere("사무실 값이에요.\n- 확인된 표: 위에 이미 띄운 카드에서 눌러 주세요. 강남은 월 30만 원이에요.", { cards: [], say: [] }), { message: "사무실 값 알려 주세요", listTitles: false }), "사무실 값이에요.\n- 강남은 월 30만 원이에요."],
      ["카드 자리 → 손님 글(한 줄 목록)", () => cw.customerText(cs.cardSaidWhere("사무실 값이에요. 1. find_offices 로 찾은 곳: 위에 이미 띄운 카드에서 눌러 주세요. 강남은 월 30만 원이에요. 2. 서초는 월 28만 원이에요.", { cards: [], say: [] }), { message: "사무실 값 알려 주세요", listTitles: false }), "사무실 값이에요.\n1. 강남은 월 30만 원이에요.\n2. 서초는 월 28만 원이에요."],
    ];
    for (const [name, run, want] of CHAIN) { cells++; const out = run(); if (out !== want) wrong.push(`본 글(10차) ${name}: ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`); }
    // 10차 대조자 본 글 — 계획서 카드 거름(make_plan settle): 이름만으로는 카드 말이어도 머리 문장 전체가 카드 말이 아니면 남는다(main 과 같다)
    {
      const { TALK_TOOLS } = await import("../lib/talk/tools");
      const { planOptionalTools } = await import("../lib/talk/plan-optional");
      const make = planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness: false }).find((tool) => tool.name === "make_plan")!;
      const settle = async (reply: string) => { const result = await make.settle!({ history: [], turn: { message: "안녕", say: [] }, planId: undefined, store: {}, ownerHash: "x" } as never, { called: [], reply, cards: [], choices: undefined } as never); return result && "fix" in result && result.fix ? result.fix(reply) : reply; };
      for (const [input, fact] of [["계획서 카드는 위에 있어요.\n1. 카드 누르기: 신용카드 수수료는 월 3만 원이에요.\n2. 서초: 월 28만 원이에요.", "신용카드 수수료는 월 3만 원이에요."], ["계획서 카드는 위에 있어요.\n- 카드 열어 보기: 명함 카드 값은 월 3만 원이에요.", "명함 카드 값은 월 3만 원이에요."]] as const) {
        cells++;
        const out = await settle(input);
        if (!out.includes(fact)) wrong.push(`본 글(10차) 계획서 카드: '${fact}'를 잃었어요 — ${JSON.stringify(out)}`);
      }
    }
    // 9차 대조자 본 글 — 이름만 걸려도 그 머리 문장째(main · 8차와 같음). 엔진 close 차례(카드 자리 → 손님 글 → 내가 누르는 말 → 저장된 다른 사업)
    const close = (text: string, message: string, names: string[]) => cw.dropSavedBusinessTie(cw.dropUnaskedSelfConduct(cw.customerText(cs.cardSaidWhere(text, { cards: [], say: [] }), { message, listTitles: false }), { acted: false, message }), { names, message });
    const CLOSE: Array<[string, string, string, string[], string]> = [
      ["저장된 다른 사업이 이름", "카페 창업 준비는 이래요.\n- 원두 거래처: 소량 주문이 가능한 곳을 찾아요.\n- 중고 명품 가방: 정품 인증이 가장 중요해요.\n- 인테리어: 철거부터 해요.", "카페 창업 준비 같이 해 줘", ["중고 명품 가방"], "카페 창업 준비는 이래요.\n- 원두 거래처: 소량 주문이 가능한 곳을 찾아요.\n- 인테리어: 철거부터 해요."],
      ["안 누르는 일이 이름(하위 없음)", "이렇게 나뉘어요.\n- 대신 누르지 않는 단계: 세금계산서 발행\n- 도와드리는 일: 서류 정리", "세금계산서 발행할 수 있어요?", [], "이렇게 나뉘어요.\n- 도와드리는 일: 서류 정리"],
      ["안 누르는 일이 이름(번호)", "이렇게 나뉘어요.\n1. 제가 직접 누르지 않는 것: 결제 · 서명 · 제출\n2. 제가 정리해 드리는 것: 서류 목록 · 일정", "세금계산서 발행할 수 있어요?", [], "이렇게 나뉘어요.\n1. 제가 정리해 드리는 것: 서류 목록 · 일정"],
      // 앞 말 덜기(referBack)가 이름 자리의 곁말을 덜면 쌍점도 함께 — main 은 '1. : 강남은 …'을 남겼다(9차 뒤 탐침 · data/talk/customer-words.json state.referBack)
      ["곁말뿐인 이름", "정리하면 이래요.\n1. 앞서 말씀드린 대로: 강남은 월 30만 원이에요. 마포는 월 25만 원이에요.\n2. 서초는 월 28만 원이에요.", "사무실 값 알려 주세요", [], "정리하면 이래요.\n1. 강남은 월 30만 원이에요. 마포는 월 25만 원이에요.\n2. 서초는 월 28만 원이에요."],
      ["곁말뿐인 이름(글머리표)", "정리하면 이래요.\n- 아까 말씀드린 것처럼: 강남은 월 30만 원이에요.", "사무실 값 알려 주세요", [], "정리하면 이래요.\n- 강남은 월 30만 원이에요."],
    ];
    for (const [name, text, message, names, want] of CLOSE) { cells++; const out = close(text, message, names); if (out !== want) wrong.push(`본 글(9차) ${name}: ${JSON.stringify(out)} ≠ ${JSON.stringify(want)}`); }
    // 8차 대조자 본 글 그대로
    const SEEN: Array<[string, () => string, RegExp, string[]]> = [
      ["손님 글", () => cw.customerText("사무실 값이에요.\n1. find_offices 로 찾은 곳: 강남은 월 30만 원이에요. 마포는 월 25만 원이에요.\n2. 서초는 월 28만 원이에요."), IDENT, ["마포는 월 25만 원이에요.", "서초는 월 28만 원이에요."]],
      ["도구 이름", () => cw.dropIdentifierSentences("정리했어요.\n- save_facts: 고객 명단을 저장했어요. 단골은 열 명이에요."), IDENT, ["단골은 열 명이에요."]],
      ["내가 누르는 말", () => cw.dropUnaskedSelfConduct("1. 단체 주문 결제는 제가 대신 누르지 않아요: 직접 눌러 주세요. 강남은 월 30만 원이에요.", { acted: false, message: "사무실 값 알려 주세요" }), /대신 누르지/, ["강남은 월 30만 원이에요."]],
      ["카드 자리 말", () => cs.cardSaidWhere("1. 위에 이미 띄운 카드에서 눌러 주세요: 서류 목록이에요. 영업신고증이에요.", { cards: [], say: [] }), /카드에서 눌러/, ["영업신고증이에요."]],
    ];
    for (const [name, run, banned, facts] of SEEN) {
      cells++;
      const out = run();
      if (banned.test(out) || facts.some((fact) => !out.includes(fact))) wrong.push(`본 글 ${name}: ${JSON.stringify(out)}`);
    }
    assert.ok(cells >= 50, `칸 ${cells}`);
    assert.deepEqual(wrong, [], `${wrong.length}/${cells} — ${wrong.join("\n")}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-list-item-head-kept: all rules passed");
}
void main();
