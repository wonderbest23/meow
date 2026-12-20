import assert from "node:assert/strict";

/*
 * 규칙: 문장을 덜 때 목록 항목은 머리 문장(첫 문장)이 기준이다 — 손님 글의 모든 문장 거름이 쓰는 한 길(lib/talk/sentences.ts editSentences · dropSentences · mapSentences).
 *   ① 항목의 머리 문장이 남으면 항목도 남는다(걸린 뒤 문장만 빠진다) ② 머리가 빠지면 항목째 빠지고 같은 목록의 뒤 번호가 이어진다
 *   ③ 번호 · 표시만 남은 줄도, 머리 없이 뒤 문장만 남은 조각('3. 한 번에 큰 매출이 생겨요.')도 없다 ④ 걸리는 문장이 없으면 같은 글
 *   목록 꼴: 번호(1. · 1)) · 글머리표(- · * · • · ·) · 들여쓴 표시 · 한 줄에 붙은 번호('… 1. A. 2. B.').
 * 2026-12-20 PR #961 독립 대조: 거름이 걸린 문장이 든 항목을 통째로 빼서, 머리가 멀쩡한 항목의 서류 이름 · '한도는 7천만 원' · 개봉일까지 사라졌다(옛 코드는 걸린 문장만 뺐다).
 *   같은 대조: 숫자로 끝난 문장('번호는 1588-0001. find_… 로 확인했어요.')을 문장 끝으로 보지 않아 앞 문장이 뒤 문장과 함께 빠졌다 — ⑤ 숫자 뒤 마침표도 문장 끝(홀로 선 번호 · 날짜만 빼고).
 * 칸(실제 AI 0): 꼴 9 × 항목 수(2 · 3 · 5) × 걸린 항목(첫 · 가운데 · 끝) × 걸린 자리(머리 · 가운데 · 끝 · 전부 · 머리와 끝) × 길(dropSentences · mapSentences · editSentences replace) + 현실형 답 13(손님 글 거름 전체 길)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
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
    { name: "editSentences(replace)", run: (text) => editSentences(text, (sentences) => sentences.map((sentence) => (sentence === HIT ? "사실 한 줄이에요." : sentence)), { items: "replace" }), fact: "사실 한 줄이에요." },
  ];

  await rule("1) 꼴 × 항목 수 × 걸린 항목 × 걸린 자리 × 길 — 머리가 남으면 항목도 남고, 머리가 빠지면 항목째 · 번호는 이어진다 · 조각 없음", () => {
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
        // 기대: 머리가 남는 칸은 걸린 문장만 빠진(또는 사실 한 줄로 바뀐) 항목, 머리가 걸린 칸은 고친 사실 문장뿐(replace) 또는 항목째 빠짐
        const headHit = spot === "head" || spot === "all" || spot === "headAndLast";
        const want = items.flatMap((item, k) => {
          if (k !== at) return [item];
          if (!headHit) return [path.fact ? item.map((sentence) => (sentence === HIT ? path.fact! : sentence)) : item.filter((sentence) => sentence !== HIT)];
          return path.fact ? [item.filter((sentence) => sentence === HIT).map(() => path.fact!)] : [];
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
    assert.equal(out, "앞 글이에요.\n1. 첫 항목이에요.\n2. 셋째 항목이에요.\n  1. 하위 첫째예요.\n  2. 하위 셋째예요.\n3. 다섯째 항목이에요.\n\n다른 목록이에요.\n1. 둘째예요.");
  });

  await rule("3) 한 줄에 붙은 번호 — 머리가 걸린 항목만 빠지고 남은 번호는 1부터 · 목록 앞 글은 문장마다", () => {
    const text = "서류는 세 가지예요. 걸리는 문장이 여기 있어요. 1. 걸리는 문장이 여기 있어요. 영업신고증은 구청에서 받아요. 2. 위생교육은 온라인으로 들어요. 걸리는 문장이 여기 있어요. 3. 사업자등록은 홈택스에서 해요.";
    assert.equal(dropSentences(text, (sentence) => sentence === HIT), "서류는 세 가지예요. 1. 위생교육은 온라인으로 들어요. 2. 사업자등록은 홈택스에서 해요.");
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
        "가게를 찾아봤어요.\n\n1. 이번에는 확인하지 못했어요.\n2. 근처 극장은 두 곳이에요."],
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
  await rule("7) 중첩 목록 — 빠진 윗 항목의 하위는 올라서거나(옮기기) 함께 빠진다(머리 거름) · 번호는 자리마다 이어진다 · 하위가 앞 항목 밑에 붙지 않는다", async () => {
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
      // 머리로 거르는 길 — 윗 항목 머리가 빠지면 그 하위도 함께 빠진다
      const hitInput = `영화 이야기는 여기까지예요.\n${render(clean.map((node, k) => (k === at ? { ...node, sentences: [HIT, ...node.sentences.slice(1)] } : node)), parent, kid, indent)}`;
      const dropped = dropSentences(hitInput, (sentence) => sentence === HIT);
      checkShape(dropped, `${label} · dropSentences`);
      assert.equal(dropped, `영화 이야기는 여기까지예요.\n${render(clean.filter((_, k) => k !== at), parent, kid, indent)}`, `${label} · dropSentences`);
      cells++;
    }
    assert.ok(cells >= 1500, `칸 ${cells}`);
    // 깨 보기 그 글 — 옮기기
    const broken = `1. ${line}\n   1. 1층이 좋아요.\n   2. 재료비가 30%예요.\n2. 구청 위생과에 내요.\n   1. 영업신고증을 준비하세요.`;
    assert.equal(businessLineTail(broken, line, "주말에 볼 영화 추천해 주세요"), `1. 1층이 좋아요.\n2. 재료비가 30%예요.\n3. 구청 위생과에 내요.\n   1. 영업신고증을 준비하세요.\n\n${line}`);
    assert.equal(dropSentences("정리하면 이래요.\n1. find_offices 도구로 확인했어요.\n   - 강남은 월 30만 원이에요.\n   - 마포는 월 25만 원이에요.\n2. 계약 전에 꼭 물어보세요.", (sentence) => /find_/.test(sentence)), "정리하면 이래요.\n1. 계약 전에 꼭 물어보세요.");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-list-item-head-kept: all rules passed");
}
void main();
