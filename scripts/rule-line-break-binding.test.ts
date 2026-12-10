import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 말풍선 · 비교 카드 줄을 그릴 때 여는 괄호는 뒤 글자에, 닫는 괄호 · 쉼표는 앞 글자에, 닫는 괄호 뒤 조사는 괄호에 묶고, ' ·' · ' ,' 앞 빈칸은 줄이 안 바뀌는 빈칸 — 한 함수(lib/talk/line-breaks.ts).
 * 2026-12-10 손님 대화 점검 8차 3 · 4 · 14 · 17: 저장된 글에 줄바꿈이 없는데 화면에서 '(' 가 줄 끝에, '·' 가 줄 첫머리에 왔다(iOS WebKit 의 keep-all 은 여는 괄호 뒤에서 줄을 바꾼다).
 * 칸(실제 AI 0 · 화면은 scripts/ui-rules.d/line-break-binding.mjs 가 잰다):
 *   1) 8차 실제 글 · 괄호 종류 × 앞 빈칸 유무 × 뒤 글자(한글 · 숫자 · 영문) — 묶은 글에서 여는 괄호 뒤 · 닫는 괄호 앞 · ' ·' 앞에 줄바꿈 자리가 없다
 *   2) 보이는 글자는 그대로(묶음 글자를 빼면 원래 글) · 다시 넣어도 같다
 *   3) 쓰는 곳 — 대화 말풍선 · 연결 카드 뒤 말풍선 · 비교 카드(한 줄 · 이름 · 값 · 가격) · 모두 보기가 boundText(components/bound-text.tsx)로 그린다. 저장 · 복사 글(customerText)에는 묶음 글자가 없다
 *   4) 2026-12-10 점검 9차 2 · 6 · 14 · 17 · 20: WORD JOINER 를 넣고도 iOS WebKit 에서 '(' 가 줄 끝에 남았다 — 유니코드 줄바꿈 종류에 기대지 않는 묶음(lineBreakRuns):
 *      여는 괄호는 모두 keep 조각(nowrap) 안에 뒤 글자 하나 이상과 함께 · 닫는 괄호는 앞 글자와 함께 · keep 조각은 NOWRAP_MAX 자 이하(320px 넘침 없음) · 이어 붙이면 원래 글 ·
 *      boundText 는 keep 조각을 data-nobreak + white-space: nowrap 으로 그린다
 *   5) 10차 — 빈칸에서만 줄바꿈  6) 11차 — 숫자 묶음은 앞 짧은 말과 한 묶음 · 날짜는 통째로
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const WJ = "⁠", NBSP = " ";
const REAL = [
  "1. 어떤 형태로 하실 생각인가요? (혼자 운영하는 작은 샵 · 직원과 함께 하는 샵 · 집이나 방문 출장)",
  "울산 지역 보증 대출은 울산신용보증재단(052-289-2300)에서 알아볼 수 있어요.",
  "복합상표 총 226,400원(관납료 · 부가세 포함)",
  "최신 공고는 소상공인정책자금 사이트(1533-0100)에서 확인하세요.",
];
/** 9차 실제 글(iOS 앱에서 '(' 가 줄 끝에 남은 줄) */
const ROUND9 = [
  "1. 어떤 손님에게 팔고 싶으세요? (명품 좋아하는 20~30대 · 가성비 찾는 중고 구매자 · 선물용으로 찾는 직장인)",
  "1. 어떤 손님에게 팔고 싶으세요? (선물 찾는 20~30대 · 아이 간식 찾는 가족 · 카페나 가게 납품)",
  "문자상표 총 149,400원 · 복합상표 총 226,400원(관납료 · 부가세 포함)",
  "신용평점 839점 이하이고 신용관리 교육을 이수한 경우예요. 한도는 3천만 원(5년)이고 금리는 연 5.72%예요.",
  "네, 간이과세자도 세금계산서를 발행할 수 있는 경우가 있어요. 직전 연도 공급대가(매출) 합계가 4,800만 원 이상이면 발행해요.",
];

async function main() {
  const mod = await import("../lib/talk/line-breaks").catch(() => null);
  const bind = mod?.bindLineBreaks ?? ((text: string) => text);
  /** 묶은 글에 남은 나쁜 줄바꿈 자리 */
  const loose = (text: string) => {
    const out: string[] = [];
    for (let i = 0; i < text.length; i++) {
      const char = text[i]!, next = text[i + 1] ?? "", prev = text[i - 1] ?? "";
      if ("([（「『【".includes(char) && next && !/\s/.test(next) && next !== WJ) out.push(`'${char}' 뒤: ${text.slice(Math.max(0, i - 4), i + 4)}`);
      if (")]）」』】,".includes(char) && prev && !/\s/.test(prev) && prev !== WJ) out.push(`'${char}' 앞: ${text.slice(Math.max(0, i - 4), i + 2)}`);
      if ("·,".includes(char) && prev === " ") out.push(`'${char}' 앞 빈칸: ${text.slice(Math.max(0, i - 4), i + 2)}`);
    }
    return out;
  };
  const cells = [...REAL];
  for (const [open, close] of [["(", ")"], ["[", "]"], ["（", "）"], ["「", "」"]]) for (const space of ["", " "]) for (const inner of ["혼자 운영", "052-289-2300", "PDF 파일"])
    cells.push(`재단${space}${open}${inner} · 다른 것, 그 밖${close}에서 확인하세요.`);

  rule("1) 묶은 글에 여는 괄호 뒤 · 닫는 괄호 앞 · ' ·' 앞 줄바꿈 자리가 없다", () => {
    assert.ok(mod, "lib/talk/line-breaks.ts");
    for (const text of cells) assert.deepEqual(loose(bind(text)), [], text);
  });

  rule("2) 보이는 글자는 그대로 · 다시 넣어도 같다", () => {
    for (const text of cells) {
      const once = bind(text);
      assert.equal(once.split(WJ).join("").split(NBSP).join(" "), text, text);
      assert.equal(bind(once), once, `두 번: ${text}`);
    }
  });

  const { customerText } = await import("../lib/talk/customer-words");
  rule("3) 쓰는 곳 — 말풍선 · 연결 카드 뒤 말풍선 · 비교 카드 · 모두 보기, 저장 글에는 묶음 글자 없음", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /boldOnce\(bubble\)\.map\(\(piece, k\) => \(piece\.bold \? <strong key=\{k\}>\{boundText\(piece\.text\)\}<\/strong> : <Fragment key=\{k\}>\{boundText\(piece\.text\)\}<\/Fragment>\)\)/, "대화 말풍선");
    assert.match(read("app/plan/talk/TalkCards.tsx"), /boldOnce\(card\.then\)\.map\(\(piece, k\) => \(piece\.bold \? <strong key=\{k\}>\{boundText\(piece\.text\)\}<\/strong> : <Fragment key=\{k\}>\{boundText\(piece\.text\)\}<\/Fragment>\)\)/, "연결 카드 뒤 말풍선");
    for (const file of ["components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) {
      const source = read(file);
      for (const part of ["compare.line", "row.name", "row.value", "item.name", "item.sub"]) {
        assert.ok(source.includes(`boundText(${part})`), `${file}: ${part}`);
        assert.ok(!new RegExp(`\\{${part.replace(".", "\\.")}\\}`).test(source), `${file}: ${part} 를 묶지 않고 그리는 곳`);
      }
    }
    for (const text of REAL) assert.ok(!customerText(text).includes(WJ), "저장 · 복사 글에는 묶음 글자가 없다");
    for (const file of ["app/plan/talk/Talk.tsx", "app/plan/talk/TalkCards.tsx", "components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) assert.ok(!read(file).includes("bindLineBreaks("), `${file}: 글자 묶음만(bindLineBreaks)으로 그리는 곳 — boundText 로`);
  });

  rule("4) 여는 괄호는 nowrap 묶음 안에 뒤 글자와 함께 · 묶음은 폭 상한(NOWRAP_MAX_EM) 이하 · 이어 붙이면 원래 글", () => {
    assert.ok(mod?.lineBreakRuns && mod.NOWRAP_MAX_EM && mod.widthEm, "lineBreakRuns · NOWRAP_MAX_EM · widthEm");
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const long = "가나다라마바사아자차카타파하가나다(가나다라마바사아자차카타파하)입니다 · 재단(052-289-2300)에서";
    for (const text of [...cells, ...ROUND9, long]) {
      const runs = runsOf(text);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) {
        const plain = [...run.text.split(WJ).join("")];
        if (run.keep) assert.ok(width(run.text) <= max, `묶음 ${width(run.text)}em > ${max}: '${run.text}'`);
        plain.forEach((char, index) => {
          if ("([（「『【".includes(char)) {
            assert.ok(run.keep, `여는 괄호가 묶음 밖: '${run.text}' (${text})`);
            assert.ok(index + 1 < plain.length && !/\s/.test(plain[index + 1]!), `묶음이 여는 괄호로 끝남: '${run.text}' (${text})`);
          }
          if (")]）」』】".includes(char) && index > 0) assert.ok(run.keep, `닫는 괄호가 묶음 밖: '${run.text}'`);
        });
        if (/^[)\]）」』】]/.test(plain.join(""))) assert.fail(`닫는 괄호로 시작하는 조각(앞 글자와 떨어짐): '${run.text}' (${text})`);
      }
    }
    assert.deepEqual(runsOf("괄호 없는 글 · 그대로"), [{ text: mod!.bindLineBreaks("괄호 없는 글 · 그대로"), keep: false }], "괄호가 없으면 조각 하나");
    const view = read("components/bound-text.tsx");
    assert.match(view, /data-nobreak=""/, "묶음 표식");
    assert.match(view, /whiteSpace: "nowrap"/, "묶음은 white-space: nowrap");
    assert.match(view, /lineBreakRuns\(text\)/, "boundText 는 lineBreakRuns 로");
  });

  /*
   * 5) 2026-12-10 점검 10차 14 · 17 · 22(운영 3aa9e13f iOS 앱): 괄호 둘레 묶음 뒤에도 빈칸 없는 낱말 안에서 줄이 바뀌었다 —
   *    "복합상표 총 226," / "400원(관납료 …"(12자 상한이 숫자 가운데를 잘랐고 WebKit 은 ',' 뒤에서 바꾼다) · "연 4.72%" / "예요." · "7천만" / "원," · "기준으로는 '" / "어벤져스: …".
   *    규칙 하나: 줄은 빈칸에서만 바뀐다. 숫자 · 괄호 · 따옴표 · 기호가 든 낱말은 통째로 한 묶음(폭 상한 이하일 때), 숫자 낱말 + 단위 낱말(표 data/talk/line-breaks.json)은 U+00A0 으로 이은 한 묶음.
   *    상한보다 넓은 낱말은 조각으로 나누되 어느 조각도 상한을 넘지 않고, 조각 사이는 줄바꿈 자리(wbr)다. 말뭉치 = 10차 세 글 + 확인 화면(/dev/talk-cards)의 숫자 든 글 모두 + 가격 줄 모양
   */
  rule("5) 빈칸에서만 줄바꿈 — 기호 든 낱말은 한 묶음 · 숫자 + 단위는 한 묶음 · 이어 붙이면 원래 글 · 묶음은 폭 상한 이하", () => {
    assert.ok(mod?.lineBreakRuns && mod.NOWRAP_MAX_EM && mod.widthEm, "lineBreakRuns · NOWRAP_MAX_EM · widthEm");
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { maxRunEm: number; units: string[] };
    assert.equal(max, table.maxRunEm, "상한은 표 한 곳");
    const ROUND10 = [
      "문자상표 총 149,400원 · 복합상표 총 226,400원(관납료 · 부가세 포함)",
      "울산 카페는 소상공인 정책자금 중 아래 두 가지가 먼저 맞아요. 금리는 2026년 4분기 기준(10월 10일부터 적용)이에요.\n\n1. 일반경영안정자금: 업력과 상관없이 소상공인이 받을 수 있어요. 한도는 7천만 원, 5년(거치 2년), 금리는 연 4.72%예요. 은행에서 대출받는 방식이에요.\n2. 청년고용연계자금: 업력 3년 미만이고 대표가 만 39세 이하인 청년이면 받을 수 있어요. 한도는 7천만 원, 5년, 금리는 연 4.12%예요.",
      "이번 주말(12~13일)에 새로 개봉하는 영화는 검색에서 확실히 확인하지 못했어요. 12월 개봉작을 정리한 기사 기준으로는 '어벤져스: 둠스데이'와 '듄: 파트 3'가 12월 16일 개봉을 앞두고 있다고 해요. 이 두 편은 이번 주말이 아니라 다음 주 개봉이에요.",
    ];
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    for (const text of ROUND10) assert.ok(fixture.includes(JSON.stringify(text).slice(1, -1)), `확인 화면 ?wrap=1 에 10차 글: ${text.slice(0, 30)}`);
    const fromFixture = [...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /\d/.test(text) && /[가-힣]/.test(text));
    const ROWS = ["월 150,000원", "1년 1,200,000원(월 100,000원꼴)", "합계 90,000원(관납료 포함)", "최저 3만 원 수준 · 평균 12만 원 정도 · 최고 24만 원 이상", "1분류 출원 대리 수수료 150,000원(부가세 별도) · 등록 성공 보수 별도", "보증금 1,000만 원 / 월 55만 원(VAT 별도)", "1일 2시간 · 주 3회 · 3개월 과정 45만 원"];
    const corpus = [...ROUND10, ...fromFixture, ...ROWS, ...REAL, ...ROUND9, ...cells];
    assert.ok(fromFixture.length >= 10, `확인 화면 글 ${fromFixture.length}개`);
    /** 묶어야 할 낱말 — 숫자 · 괄호 · 따옴표 · 기호가 든 빈칸 없는 낱말(끝의 마침표 · 물음표 · 느낌표 · 쌍점은 빼고 본다 · 한 글자 낱말은 안에 줄바꿈 자리가 없다) */
    const special = (token: string) => [...token].length > 1 && /[^가-힣ㄱ-ㅎㅏ-ㅣA-Za-z]/.test(token.replace(/[.?!…:;]+$/, ""));
    const numberToken = /\d[\d,.]*[십백천만억조]*$/;
    let tokens = 0, pairs = 0;
    for (const text of corpus) {
      const runs = runsOf(text);
      const joined = runs.map((run) => run.text).join("");
      assert.equal(joined.split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text).toFixed(2)}em > ${max}: '${run.text}'`);
      // 원문 글자마다 어느 조각인지(묶음 글자는 원문에 없다)
      const owner: number[] = [];
      runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); });
      assert.equal(owner.length, [...text].length, `글자 수: ${text}`);
      const chars = [...text];
      // (가) 기호 든 낱말은 한 묶음 — 원문을 빈칸으로 나눈 낱말
      let at = 0;
      for (const piece of text.split(/([ \t\n]+)/)) {
        const length = [...piece].length;
        if (piece && !/^[ \t\n]+$/.test(piece) && special(piece) && width(piece) <= max) {
          tokens++;
          const ids = [...new Set(owner.slice(at, at + length))];
          // 하나만 예외(6 · 11차 '240,900원(공과금 155,000원'): 끝의 '(짧은 말'이 뒤 숫자와 묶이면 여는 괄호 앞에서 둘로 — 뒤 조각은 여는 괄호로 시작하고 줄바꿈 자리(wbr)다
          const split = ids.length === 2 && /^[([（「『【]/.test(runs[ids[1]!]!.text) && runs[ids[1]!]!.wbr === true && /[([（「『【][가-힣]{1,4}$/.test(piece);
          assert.ok(ids.length === 1 || split, `낱말이 조각 사이에서 갈림: '${piece}' (${text.slice(0, 40)})`);
          for (const id of ids) assert.ok(runs[id]!.keep || (split && id === ids[0] && !special(runs[id]!.text)), `낱말이 묶음 밖: '${piece}'`);
        }
        at += length;
      }
      // (나) 숫자 낱말 + 빈칸 하나 + 단위 낱말 → 한 묶음, 사이는 줄이 안 바뀌는 빈칸
      const words = text.split(" ");
      let offset = 0;
      for (let k = 0; k + 1 < words.length; k++) {
        const word = words[k]!.split(/[\t\n]/).at(-1)!, next = words[k + 1]!.split(/[\t\n]/)[0]!;
        const start = offset + [...words[k]!].length - [...word].length;
        offset += [...words[k]!].length + 1;
        if (!word || !numberToken.test(word) || !/\d/.test(word)) continue;
        const unit = table.units.find((name) => !name.includes(" ") && next.startsWith(name) && /^[^A-Za-z]{0,4}$/.test(next.slice(name.length)) && ([...next.slice(name.length)].filter((char) => /[가-힣]/.test(char)).length <= 3));
        if (!unit || width(`${word} ${next}`) > max) continue;
        pairs++;
        const space = start + [...word].length;
        assert.equal(chars[space], " ", `빈칸 자리: ${word} ${next}`);
        assert.equal(owner[space - 1], owner[space + 1], `숫자와 단위가 갈림: '${word} ${next}' (${text.slice(0, 40)})`);
        const run = runs[owner[space]!]!;
        assert.ok(run.keep && run.text.includes(`${NBSP}`), `숫자 + 단위 사이는 줄이 안 바뀌는 빈칸: '${run.text}'`);
      }
    }
    assert.ok(tokens >= 60 && pairs >= 8, `잰 낱말 ${tokens} · 숫자 + 단위 ${pairs}`);
    // 10차 그대로 — 갈렸던 자리
    const runOf = (text: string, part: string) => runsOf(text).find((run) => run.text.split(WJ).join("").includes(part));
    assert.ok(runOf(ROUND10[0]!, "226,400원(관납료")?.keep, "'226,400원(관납료' 한 묶음");
    assert.ok(runOf(ROUND10[1]!, "4.72%예요.")?.keep, "'4.72%예요.' 한 묶음");
    assert.ok(runOf(ROUND10[1]!, `7천만${NBSP}원,`)?.keep, "'7천만 원,' 한 묶음(줄이 안 바뀌는 빈칸)");
    assert.ok(runOf(ROUND10[2]!, "'어벤져스:")?.keep, "\"'어벤져스:\" 한 묶음");
    assert.ok(runOf(ROUND10[2]!, "둠스데이'와")?.keep, "\"둠스데이'와\" 한 묶음");
    // 상한보다 넓은 낱말 — 조각마다 상한 이하 · 여는 괄호는 조각 첫머리(뒤 글자와 함께) · 조각 사이는 줄바꿈 자리(wbr)
    for (const wide of ["울산신용보증재단(052-289-2300)에서", "가나다라마바사아자차카타파하가나다(가나다라마바사아자차카타파하)입니다", "https://www.example.com/very/long/path/1234567890", "1,234,567,890,123,456,789원"]) {
      const runs = runsOf(`안내는 ${wide} 확인`);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= max, `넓은 낱말 조각 ${width(run.text).toFixed(2)}em: '${run.text}'`);
      const inside = runs.filter((run) => !/^[ \t\n]|[ \t\n]$/.test(run.text) && run.text.trim());
      assert.ok(inside.slice(1).some((run) => run.wbr), `넓은 낱말 조각 사이 줄바꿈 자리: ${wide}`);
    }
    // 화면: wbr 조각 앞에 <wbr />
    assert.match(read("components/bound-text.tsx"), /run\.wbr \? <wbr \/> : null/, "boundText: 조각 사이 줄바꿈 자리");
  });

  /*
   * 6) 2026-12-10 점검 11차(iOS 앱): 숫자 묶음 앞의 짧은 말이 줄 끝에 홀로 남았다 — '월 결제' / '40,000원' · '복합상표 총' / '226,400원' · '최고' / '24만 원 이상' · '만' / '39세' ·
   *    '신용평점' / '839점' · '(공과금' / '155,000원 별도)', 날짜가 갈렸다 — '2027년 6월' / '30일(수)' · '5월 1일~5월' / '31일'.
   *    규칙 하나: 숫자로 시작하는 묶음(숫자 + 단위 포함)은 바로 앞 짧은 말 하나(여는 괄호 + 한글 1~4자, 숫자 없음)와 줄이 안 바뀌는 빈칸으로 한 묶음,
   *    빈칸 하나로 이어진 날짜 낱말(숫자 + 년 · 월 · 일로 시작)은 통째로 한 묶음 — 둘 다 폭 상한 이하일 때만(넘으면 따로 · 예전 규칙). 말뭉치 = 11차 글 + 확인 화면 글 모두
   */
  rule("6) 숫자 묶음은 앞 짧은 말과 한 묶음 · 날짜는 통째로 — 폭 상한 이하일 때, 아니면 그래서 따로", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const ROUND11: Array<[string, string]> = [
      ["월 결제 40,000원", `결제${NBSP}40,000원`],
      ["복합상표 총 226,400원", `총${NBSP}226,400원`],
      ["최고 24만 원 이상", `최고${NBSP}24만${NBSP}원`],
      ["만 39세", `만${NBSP}39세`],
      ["신용평점 839점", `신용평점${NBSP}839점`],
      ["(공과금 155,000원 별도)", `(공과금${NBSP}155,000원`],
      ["2027년 6월 30일(수)", `2027년${NBSP}6월${NBSP}30일(수)`],
      ["5월 1일~5월 31일", `5월${NBSP}1일~5월${NBSP}31일`],
    ];
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("");
    for (const [phrase, want] of ROUND11) {
      assert.ok(fixture.includes(phrase), `확인 화면 ?wrap=1 에 11차 글: ${phrase}`);
      for (const text of [phrase, `안내는 ${phrase} 기준이에요.`]) {
        const run = runsOf(text).find((item) => plainRun(item).includes(want));
        assert.ok(run?.keep, `한 묶음 '${want.replace(/\u00a0/g, "␣")}' — ${JSON.stringify(runsOf(text).map((item) => plainRun(item)))}`);
      }
    }
    // 말뭉치 전체 — 짧은 말 + 빈칸 + 숫자 묶음: 같은 묶음이거나, 붙이면 상한을 넘는다
    const LABEL = /^[([（「『【]?[가-힣]{1,4}$/, DATE = /^[([（]?\d{1,4}(?:년|월|일)/;
    const fromFixture = [...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /\d/.test(text) && /[가-힣]/.test(text));
    let labels = 0, dates = 0;
    for (const text of [...ROUND11.map(([phrase]) => phrase), ...fromFixture, ...REAL, ...ROUND9]) {
      const runs = runsOf(text);
      const owner: number[] = [];
      runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); });
      const words = text.split(/([ \t\n]+)/);
      let at = 0;
      const spans = words.map((word) => { const span = { word, at, end: at + [...word].length }; at = span.end; return span; });
      for (let k = 2; k < spans.length; k += 2) {
        const label = spans[k - 2]!, gap = spans[k - 1]!, num = spans[k]!;
        if (gap.word !== " " || !/^[([（]?\d/.test(num.word)) continue;
        if (k >= 4 ? !/^[ \t\n]+$/.test(spans[k - 3]!.word) : k !== 2) continue;
        const numRun = runs[owner[num.at]!]!;
        if (DATE.test(label.word) && DATE.test(num.word)) {
          dates++;
          const together = owner[label.end - 1] === owner[num.at];
          assert.ok(together || width(`${plainRun(runs[owner[label.end - 1]!]!)} ${plainRun(numRun)}`) > max, `날짜가 갈림: '${label.word} ${num.word}' (${text.slice(0, 40)})`);
          continue;
        }
        if (!LABEL.test(label.word)) continue;
        labels++;
        const together = owner[label.end - 1] === owner[num.at];
        assert.ok(together || width(`${label.word} ${plainRun(numRun)}`) > max, `짧은 말과 숫자가 갈림: '${label.word} ${num.word}' (${text.slice(0, 40)})`);
        if (together) assert.ok(numRun.keep && plainRun(numRun).includes(`${label.word}${NBSP}`), `사이는 줄이 안 바뀌는 빈칸: '${plainRun(numRun)}'`);
      }
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text)}em: '${run.text}'`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
    }
    assert.ok(labels >= 20 && dates >= 4, `잰 짧은 말 ${labels} · 날짜 ${dates}`);
    // 실제 줄 글 — '(공과금'이 앞 값에 붙어 있으면 여는 괄호 앞에서 나눠 '(공과금 155,000원'을 한 묶음(앞 조각과 사이는 줄바꿈 자리)
    const dues = runsOf("수수료 240,900원(공과금 155,000원 별도)").map((run) => ({ ...run, text: plainRun(run) }));
    const duesRun = dues.find((run) => run.text.startsWith("(공과금"));
    assert.ok(duesRun?.keep && duesRun.wbr && duesRun.text === `(공과금${NBSP}155,000원`, JSON.stringify(dues));
    assert.ok(dues.some((run) => run.keep && run.text.endsWith("240,900원")), JSON.stringify(dues));
    // 붙이지 않는 것 — 5자 넘는 말 · 숫자 든 말 · 줄 첫머리가 아닌 짧은 말 조각(앞에 빈칸 없이 붙은 말) · 상한을 넘는 묶음
    const apart = (text: string, left: string, right: string) => !runsOf(text).some((run) => plainRun(run).includes(`${left}${NBSP}${right}`));
    assert.ok(apart("신용평점이요 839점", "신용평점이요", "839점"), "5자 넘는 말");
    assert.ok(apart("2호선 3번 출구", "2호선", "3번"), "숫자 든 말은 짧은 말이 아니다");
    assert.ok(apart("수수료 1,234,567,890,123원", "수수료", "1,234,567,890,123원"), "붙이면 상한을 넘는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-line-break-binding: all rules passed");
}
void main();
