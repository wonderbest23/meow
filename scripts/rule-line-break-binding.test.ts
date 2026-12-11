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
    assert.match(talk, /boldOnce\(bubble\)\.map\(\(piece, k\) => \(piece\.bold \? <strong key=\{k\}>\{boundText\(piece\.text, "bubble"\)\}<\/strong> : <Fragment key=\{k\}>\{boundText\(piece\.text, "bubble"\)\}<\/Fragment>\)\)/, "대화 말풍선(말풍선 상한 — 17차 13)");
    assert.match(read("app/plan/talk/TalkCards.tsx"), /boldOnce\(card\.then\)\.map\(\(piece, k\) => \(piece\.bold \? <strong key=\{k\}>\{boundText\(piece\.text, "bubble"\)\}<\/strong> : <Fragment key=\{k\}>\{boundText\(piece\.text, "bubble"\)\}<\/Fragment>\)\)/, "연결 카드 뒤 말풍선");
    for (const file of ["components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) {
      const source = read(file);
      for (const part of ["compare.line", "row.name", "row.value", "item.sub"]) {
        // 집중 값 역할(boundText(item.sub, undefined, { kind: "compare", role: "price" }) — 2026-12-12 scripts/rule-key-values.test.ts)이 붙어도 같은 함수
        assert.ok(source.includes(`boundText(${part})`) || source.includes(`boundText(${part}, `), `${file}: ${part}`);
        assert.ok(!new RegExp(`\\{${part.replace(".", "\\.")}\\}`).test(source), `${file}: ${part} 를 묶지 않고 그리는 곳`);
      }
      // 줄 이름은 픽 알약과 함께 PickName(components/talk-pick-name.tsx)이 boundText · boundTextWithTag 로 그린다(2026-12-11)
      assert.ok(source.includes("name={item.name}") && !/[^=]\{item\.name\}/.test(source), `${file}: item.name 은 PickName 으로`);
    }
    const pickName = read("components/talk-pick-name.tsx");
    assert.ok(pickName.includes("{boundText(name)}") && pickName.includes("boundTextWithTag(name, tag)") && !/\{name\}/.test(pickName), "PickName: 줄 이름은 늘 묶어 그린다");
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
    assert.match(view, /lineBreakRuns\(text, place === "bubble" \? BUBBLE_MAX_EM : NOWRAP_MAX_EM\)/, "boundText 는 lineBreakRuns 로(말풍선만 말풍선 상한 — 17차 13)");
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
          //   7번(자) — 또는 뒤 조각이 짝 닫는 괄호까지 든 괄호 무리 통째('7천만 원' | '(5년, 거치 2년)이고'). 그 밖의 갈림은 그대로 잘못
          const tail = runs[ids[1] ?? -1]?.text.split(WJ).join("") ?? "";
          const wholeGroup = /^\(/.test(tail) && tail.includes(")") && piece.slice(piece.lastIndexOf("(")).length < [...tail].length;
          // 14차 17 (타) — 또는 단위 바로 뒤 괄호 무리('7천만 원' | '(5년)이에요.'): 앞 짧은 말 · 숫자 · 단위가 한 묶음이고 괄호 무리가 통째로 다음 줄로 갈 수 있다(앞 조각은 표의 단위로 끝난다)
          const head = piece.slice(0, piece.indexOf("("));
          const afterUnit = /^\(/.test(tail) && tail === piece.slice(head.length) && table.units.some((unit) => head.endsWith(unit.split(" ").at(-1)!));
          const split = ids.length === 2 && /^[([（「『【]/.test(runs[ids[1]!]!.text) && runs[ids[1]!]!.wbr === true && (/[([（「『【][가-힣]{1,4}$/.test(piece) || wholeGroup);
          const unitSplit = afterUnit && ids.length < 3 && runs[ids[1]!]!.wbr === true;
          assert.ok(ids.length === 1 || split || unitSplit, `낱말이 조각 사이에서 갈림: '${piece}' (${text.slice(0, 40)})`);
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
    // 10차 '226,' / '400원(' — 숫자 안에서 갈리지 않는다. 12 · 13차(7번 사) 뒤로는 '복합상표 총 226,400원'이 한 묶음이고 '(관납료'는 여는 괄호 앞(줄바꿈 자리 wbr)에서 나뉜 다음 묶음
    const price = runsOf(ROUND10[0]!), at226 = price.findIndex((run) => run.text.split(WJ).join("").endsWith(`총${NBSP}226,400원`));
    assert.ok(at226 >= 0 && price[at226]!.keep, `'복합상표 총 226,400원' 한 묶음 — ${JSON.stringify(price.map((run) => run.text))}`);
    assert.ok(price[at226 + 1]?.keep && price[at226 + 1]!.wbr && price[at226 + 1]!.text.startsWith("("), "'(관납료'는 여는 괄호 앞에서 나뉜 묶음");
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
        if (k >= 4 && !/^[ \t\n]+$/.test(spans[k - 3]!.word)) continue;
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
    // 7번(자) 뒤로 짧은 괄호 무리가 통째로 묶음 — 묶음은 "(공과금 155,000원 별도)" 전체(그 앞부분 "(공과금 155,000원" 을 품는다)
    assert.ok(duesRun?.keep && duesRun.wbr && duesRun.text === `(공과금${NBSP}155,000원${NBSP}별도)`, JSON.stringify(dues));
    assert.ok(dues.some((run) => run.keep && run.text.endsWith("240,900원")), JSON.stringify(dues));
    // 붙이지 않는 것 — 5자 넘는 말 · 숫자 든 말 · 줄 첫머리가 아닌 짧은 말 조각(앞에 빈칸 없이 붙은 말) · 상한을 넘는 묶음
    const apart = (text: string, left: string, right: string) => !runsOf(text).some((run) => plainRun(run).includes(`${left}${NBSP}${right}`));
    assert.ok(apart("신용평점이요 839점", "신용평점이요", "839점"), "5자 넘는 말");
    assert.ok(apart("2호선 3번 출구", "2호선", "3번"), "숫자 든 말은 짧은 말이 아니다");
    assert.ok(apart("수수료 1,234,567,890,123원", "수수료", "1,234,567,890,123원"), "붙이면 상한을 넘는다");
  });

  /*
   * 7) 2026-12-10 점검 12 · 13차(iOS 앱 WebKit): 아직 갈리는 자리 —
   *    '… · 월' / '결제 40,000원'(숫자 앞 짧은 말 둘) · '세' / '곳이 같아요.'(셈 말 + 세는 말) · '<프레디의' / '피자가게 2>'(꺾쇠 제목) ·
   *    '(관납료' / '포함)' · '(수도권' / '일부)' · '(신용평점 839점' / ' 이하)이'(짧은 괄호 안 · 빈칸으로 시작하는 줄) · 픽 이유 '…가장' / '많아요(9개)'(마지막 낱말 홀로).
   *    규칙(폭 상한 이하일 때만, 넘으면 예전 규칙 그대로):
   *      (사) 숫자로 시작하는 묶음은 바로 앞 짧은 말 둘까지(먼 쪽만 여는 괄호 허용) 한 묶음
   *      (아) 셈 말(표 numberWords — 한 · 두 · 세 …) + 빈칸 + 세는 말(표 counters — 곳 · 가지 · 개 …)로 시작하는 낱말은 한 묶음. 숫자 + 세는 말('4곳')은 원래 한 낱말
   *      (자) 꺾쇠 제목(<…> · 〈…〉 · 《…》)과 낱말 셋 이하의 괄호 무리는 통째로 한 묶음. 앞 낱말 끝에 붙은 여는 괄호는 앞에서 나눌 수 있다(사이는 <wbr>)
   *      (차) 묶음 바로 뒤의 빈칸 하나는 따로 '사이 빈칸' 조각(gap) — 화면은 white-space: normal 로 그린다. WebKit 은 묶음 경계를 줄바꿈 자리로 보고 pre-wrap 말풍선에서 빈칸이 다음 줄 첫머리에 남는다
   *      (카) 픽 알약은 줄 이름 끝 낱말과 한 묶음(알약만 홀로 다음 줄에 서지 않게 — 이유 글은 2026-12-11 사장님 결정으로 카드에 없다)
   *    말뭉치 = 12 · 13차 글 그대로(확인 화면 ?wrap=1 에도 있다) + 확인 화면 글 모두
   */
  rule("7) 짧은 말 둘 + 숫자 · 셈 말 + 세는 말 · 꺾쇠 제목 · 짧은 괄호 무리는 한 묶음 · 묶음 뒤 빈칸은 사이 빈칸 조각 · 픽 이유 끝 두 낱말 — 폭 상한 이하일 때", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { numberWords?: string[]; counters?: string[] };
    assert.ok(table.numberWords?.includes("세") && table.counters?.includes("곳"), "셈 말 · 세는 말은 표(data/talk/line-breaks.json) 한 곳");
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("");
    const ROUND13 = [
      "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원",
      "가장 저렴한 값은 월 88,000원이고, 세 곳이 같아요. 상담해 보고 맞는 곳으로 고르시면 돼요. 후기는 아직 거의 없어요.",
      "가장 저렴한 값은 1년 240,000원이고, 세 곳이 같아요. 사업자등록 주소로 쓰고 싶은 동네로 고르시면 돼요.",
      "박스오피스 기사에는 <주토피아 2>, <국보>, <세계의 주인>, <프레디의 피자가게 2>가 올라 있어요. 가족이나 친구와 보기엔 <주토피아 2>, 묵직한 드라마를 원하면 <국보>, 가볍게 긴장감을 즐기려면 <프레디의 피자가게 2>가 맞아요.",
      "가장 저렴한 곳은 합계 90,000원(관납료 포함)인 상표맨 기본형이에요.",
      "주의할 점: 등록면허세 같은 공과금은 대행 수수료와 따로예요. 자본금에 따라 공과금이 달라지고, 본점이 과밀억제권역(수도권 일부)에 있으면 등록면허세가 더 붙을 수 있어요. 부가세가 따로인지 확인하세요.",
      "- 신용취약소상공인자금: 신용관리 교육을 이수한 중·저신용 소상공인(신용평점 839점 이하)이 대상이에요.\n한도는 3천만 원(5년)이고\n금리는 연 5.72%예요.",
    ];
    for (const text of ROUND13) assert.ok(fixture.includes(JSON.stringify(text).slice(1, -1)), `확인 화면 ?wrap=1 에 12 · 13차 글: ${text.slice(0, 30)}`);
    assert.ok(fixture.includes("값이 같은 곳 중 후기가 가장 많아요(9개)"), "확인 화면 ?wrap=1 에 픽 이유");
    const together = (text: string, want: string) => {
      const run = runsOf(text).find((item) => plainRun(item).includes(want));
      assert.ok(run?.keep, `한 묶음 '${want.replace(/ /g, "␣")}' — ${JSON.stringify(runsOf(text).map((item) => plainRun(item)))}`);
      return run!;
    };
    // (사) 짧은 말 둘 + 숫자
    together(ROUND13[0]!, `월${NBSP}결제${NBSP}40,000원`);
    together("복합상표 총 226,400원", `복합상표${NBSP}총${NBSP}226,400원`);
    together("문자상표 총 149,400원 · 복합상표 총 226,400원", `복합상표${NBSP}총${NBSP}226,400원`);
    // (아) 셈 말 + 세는 말 — 표의 칸마다
    for (const word of table.numberWords!) for (const counter of table.counters!) together(`값이 같은 곳이 ${word} ${counter}이에요.`, `${word}${NBSP}${counter}이에요.`);
    together(ROUND13[1]!, `세${NBSP}곳이`);
    for (const text of ["4곳이 같아요.", "5가지를 모았어요."]) assert.ok(runsOf(text).some((run) => run.keep && /^\d/.test(plainRun(run))), `숫자 + 세는 말은 한 낱말: ${text}`);
    assert.ok(!runsOf("세 곳이 아니라 세무사예요.").some((run) => plainRun(run).includes(`곳이${NBSP}아니라`)), "세는 말 뒤 낱말은 붙이지 않는다");
    assert.ok(!runsOf("열 수 있어요.").some((run) => plainRun(run).includes(`열${NBSP}수`)), "세는 말 표에 없는 낱말은 붙이지 않는다");
    // (자) 꺾쇠 제목 · 짧은 괄호 무리
    together(ROUND13[3]!, `<프레디의${NBSP}피자가게${NBSP}2>가`);
    together(ROUND13[3]!, `<주토피아${NBSP}2>,`);
    together(ROUND13[4]!, `(관납료${NBSP}포함)인`);
    const metro = together(ROUND13[5]!, `(수도권${NBSP}일부)에`);
    assert.ok(metro.wbr && plainRun(metro).startsWith("("), `앞 낱말에 붙은 괄호는 여는 괄호 앞에서 나눈다(사이는 줄바꿈 자리): ${plainRun(metro)}`);
    const score = together(ROUND13[6]!, `(신용평점${NBSP}839점${NBSP}이하)이`);
    assert.ok(score.wbr, "소상공인 | (신용평점 839점 이하)이 — 사이는 줄바꿈 자리");
    assert.ok(!runsOf("(혼자 운영하는 작은 샵 · 직원과 함께 하는 샵)").some((run) => run.keep && plainRun(run).includes(`작은${NBSP}샵`)), "낱말이 넷 넘는 괄호는 통째로 묶지 않는다");
    // (차) 묶음 바로 뒤 빈칸은 따로 사이 빈칸 조각 — 묶음 바로 뒤 조각이 빈칸으로 시작하면 그 조각은 빈칸 하나뿐인 gap 조각
    const corpus = [...ROUND13, ...[...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /[가-힣]/.test(text) && text.length > 8), ...REAL, ...ROUND9];
    let groups = 0, pairs = 0, counters = 0;
    const LABEL = /^[가-힣]{1,4}$/, FAR = /^[([（「『【]?[가-힣]{1,4}$/;
    for (const text of corpus) {
      const runs = runsOf(text);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      runs.forEach((run, index) => {
        if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text)}em > ${max}: '${run.text}'`);
        const before = runs[index - 1];
        if (!run.keep && before?.keep && /^ /.test(run.text)) assert.ok(run.gap === true && run.text === " ", `묶음 뒤 빈칸이 다음 조각 첫머리: '${plainRun(before)}' | '${run.text.slice(0, 8)}'`);
        // 15차 18: 사이 빈칸 조각은 묶음 바로 뒤 또는 바로 앞의 빈칸 하나(묶음 앞 빈칸도 WebKit 에서 다음 줄 첫머리에 남았다 — 9번)
        if (run.gap) assert.ok(run.text === " " && (before?.keep || runs[index + 1]?.keep) && !run.keep, `사이 빈칸 조각은 묶음 바로 뒤 · 앞 빈칸 하나: '${run.text}'`);
      });
      // 원문 글자 → 조각 번호
      const owner: number[] = [];
      runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); });
      const spans: Array<{ word: string; at: number; end: number }> = [];
      let at = 0;
      for (const word of text.split(/([ \t\n]+)/)) { spans.push({ word, at, end: at + [...word].length }); at += [...word].length; }
      const same = (from: number, to: number) => new Set(owner.slice(from, to)).size === 1;
      for (let k = 0; k < spans.length; k += 2) {
        const word = spans[k]!.word;
        // 짧은 말 둘 + 숫자로 시작하는 낱말(먼 쪽 앞은 빈칸이나 글 첫머리)
        if (k >= 4 && spans[k - 1]!.word === " " && spans[k - 3]!.word === " " && /^[([（]?\d/.test(word) && LABEL.test(spans[k - 2]!.word) && FAR.test(spans[k - 4]!.word) && (k < 6 || /^[ \t\n]+$/.test(spans[k - 5]!.word))) {
          const numRun = runs[owner[spans[k]!.at]!]!;
          const whole = `${spans[k - 4]!.word} ${spans[k - 2]!.word} ${plainRun(numRun).replace(/ /g, " ").slice(plainRun(numRun).indexOf(word.slice(0, 1)))}`;
          pairs++;
          assert.ok(same(spans[k - 4]!.at, spans[k]!.at + 1) || width(whole) > max || !numRun.keep, `짧은 말 둘과 숫자가 갈림: '${spans[k - 4]!.word} ${spans[k - 2]!.word} ${word}' (${text.slice(0, 40)})`);
        }
        // 셈 말 + 세는 말
        if (k + 2 < spans.length && spans[k + 1]!.word === " " && table.numberWords!.includes(word) && (k === 0 || /^[ \t\n]+$/.test(spans[k - 1]!.word))) {
          const next = spans[k + 2]!.word;
          const counter = table.counters!.find((name) => next.startsWith(name) && [...next.slice(name.length)].filter((char) => /[가-힣]/.test(char)).length <= 3 && !/[A-Za-z0-9]/.test(next.slice(name.length)));
          if (counter) { counters++; assert.ok(same(spans[k]!.at, spans[k + 2]!.end), `셈 말과 세는 말이 갈림: '${word} ${next}' (${text.slice(0, 40)})`); }
        }
        // 꺾쇠 제목 · 낱말 셋 이하 괄호 무리 — 여는 쪽 낱말부터 닫는 쪽 낱말까지(여는 괄호 앞 글은 빼고)
        const open = word.search(/[<〈《(（‘“]/);
        if (open < 0) continue;
        const closer = ({ "<": ">", "〈": "〉", "《": "》", "(": ")", "（": "）", "‘": "’", "“": "”" } as Record<string, string>)[word[open]!]!;
        if (word.slice(open).includes(closer)) continue;
        let end = k;
        while (end + 2 < spans.length && spans[end + 1]!.word === " " && !spans[end]!.word.slice(end === k ? open : 0).includes(closer)) end += 2;
        if (!spans[end]!.word.includes(closer)) continue;
        const words = (end - k) / 2 + 1, limit = /[<〈《‘“]/.test(word[open]!) ? 5 : 3;
        const from = spans[k]!.at + [...word.slice(0, open)].length;
        const groupText = text.slice(0, 0) + [...text].slice(from, spans[end]!.end).join("");
        if (words > limit || width(groupText) > max) continue;
        groups++;
        assert.ok(same(from, spans[end]!.end) && runs[owner[from]!]!.keep, `무리가 갈림: '${groupText}' (${text.slice(0, 40)})`);
      }
    }
    assert.ok(groups >= 8 && pairs >= 3 && counters >= 2, `잰 무리 ${groups} · 짧은 말 둘 ${pairs} · 셈 말 ${counters}`);
    // (카) 픽 알약 — 2026-12-11 사장님 결정으로 이유 글은 카드 · 모두 보기에 없다(말풍선만). 알약은 줄 이름 끝 낱말과 한 묶음(알약만 홀로 다음 줄에 서지 않게) · 카드와 모두 보기가 같은 부품
    assert.ok(mod!.tagTailRuns, "tagTailRuns");
    const tagged = (text: string) => { const out = mod!.tagTailRuns!(text); return { head: out.runs.map((run) => run.text).join(""), tail: out.tail, gapBefore: out.runs.at(-1)?.gap ?? false }; };
    const strip = (text: string | null) => (text ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
    // 끝 묶음은 lineBreakRuns 의 묶음을 가르지 않는다 — 통째로 알약과 묶거나(폭 상한 이하), 넓으면 묶지 않는다(알약은 사이 빈칸 뒤)
    for (const name of ["가나세무회계(김가나 세무사)", "다라세무 (이다라 세무사)", "세무법인 아성 대구지점(강다영 세무사)", "가나오피스 서울 강남구청 직영점"]) {
      const out = mod!.tagTailRuns!(name), whole = mod!.lineBreakRuns!(name.trim());
      assert.equal(strip(out.runs.map((run) => run.text).join("") + (out.tail ?? "")).replace(/\s+/g, " "), strip(whole.map((run) => run.text).join("")).replace(/\s+/g, " "), `앞 묶음 + 끝 묶음 = 원래 글: ${name}`);
      // 2026-12-11 사장님 375 화면('…상수(김광택' / '세무사) [픽]')으로 일부러 바꿈 — 끝 괄호 무리(lineBreakRuns 의 한 묶음 통째)는 무리 + 알약이 한 줄 폭(TAG_LINE_EM) 이하면 끝 묶음이 된다.
      // 예전 단언은 모든 끝 묶음이 묶음 폭 상한(max) 이하여야 했다. 괄호 무리가 아닌 끝 묶음은 그대로 max 이하.
      const group = out.tail !== null && /^\(.*\)$/.test(strip(out.tail));
      if (out.tail !== null) assert.ok(width(out.tail) + mod!.PICK_BADGE_EM! <= (group ? mod!.TAG_LINE_EM! : max) && (whole.some((run) => run.keep && strip(run.text) === strip(out.tail)) || group || !/\s/.test(out.tail)), `끝 묶음은 한 묶음 · 한 낱말이고 폭 상한 이하: ${name} → ${out.tail}`);
    }
    const brand = tagged("코워크시티 · 지점 3곳");
    assert.ok(strip(brand.tail).endsWith("3곳") && brand.gapBefore, `끝 낱말 앞 빈칸은 사이 빈칸 조각: ${JSON.stringify(brand)}`);
    assert.deepEqual(tagged("짧아요"), { head: "", tail: "짧아요", gapBefore: false }, "낱말 하나면 그 낱말과 알약이 한 묶음");
    const wide = `가${"나".repeat(14)} ${"다".repeat(12)}`;
    assert.equal(tagged(wide).tail, null, "끝 낱말 + 알약이 폭 상한을 넘으면 묶지 않는다(옆으로 넘침 없음)");
    for (const file of ["components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) {
      const source = read(file);
      assert.ok(source.includes("<PickName lead={COMPARE_KEYCAPS[index]} name={item.name} pick={Boolean(item.pick)}"), `${file}: 줄 이름 + 알약은 PickName 한 부품`);
      assert.ok(!/\{(boundText\()?(keepLastWords\()?item\.pick\)?\)?\}/.test(source), `${file}: 픽 이유 글(item.pick)을 그리는 곳`);
    }
    const view = read("components/bound-text.tsx");
    assert.match(view, /run\.gap \? <span data-gap="" style=\{GAP_STYLE\}>/, "boundText: 사이 빈칸 조각은 data-gap");
    assert.match(view, /GAP_STYLE = \{ whiteSpace: "normal" \}/, "사이 빈칸은 white-space: normal(줄 첫머리 · 끝에서 사라진다)");
  });

  /*
   * 8) 2026-12-10 손님 대화 점검 14차 17 · 22 · 5(iOS 앱): '한도는 7천만' / '원(5년)이에요.' · '12월 16일에 ‘듄: 파트 3’와 ‘어벤져스:' / '둠스데이’가' · '3.3%를 떼고 받아요' / '/ 세금계산서를 발행해요 / 아직 잘 몰라요'.
   *    규칙:
   *      (타) 숫자 + 단위는 뒤에 괄호 무리가 붙어도 한 묶음 — 통째로 넓으면 괄호 앞에서 나눈다(괄호 쪽이 다음 줄로 · 사이는 <wbr>)
   *      (파) 따옴표 제목(‘…’ · “…” · '…' · "…")은 꺾쇠 제목처럼 통째로(표 groups — 폭 상한 이하일 때)
   *      (하) ' / ' · ' · ' 가름 글자로 시작하는 조각 경계가 없다 — 가름 글자 앞 빈칸은 줄이 안 바뀌는 빈칸
   *    말뭉치 = 14차 글 그대로(확인 화면 ?wrap=1 에도 있다) + 단위 표의 칸마다 '숫자 단위(괄호)조사'
   */
  rule("8) 숫자 + 단위는 괄호가 붙어도 한 묶음 · 따옴표 제목은 통째로 · '/' · '·'로 시작하는 줄 없음", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("");
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { units: string[]; groups: Array<{ open: string; close: string }> };
    const ROUND14 = [
      "울산에서 카페를 준비 중이시군요. 소상공인시장진흥공단 안내 기준으로, 받을 수 있는 자금은 아래 세 가지예요. 금리는 2026년 4분기 기준이에요.\n\n1. 일반경영안정자금: 업력과 상관없이 소상공인이 대상이고, 한도는 7천만 원(5년, 거치 2년)이에요. 금리는 연 4.72%예요.\n2. 청년고용연계자금: 업력 3년 미만의 만 39세 이하 대표가 대상이고, 한도는 7천만 원(5년)이에요. 금리는 연 4.12%예요.\n3. 신용취약소상공인자금: 신용평점 839점 이하이고 신용관리 교육을 이수한 분이 대상이에요. 한도는 3천만 원(5년, 거치 2년)이고, 금리는 연 5.72%예요.",
      "이번 주말(12월 12~13일)에는 새로 나온 대작이 없고, 대작은 다음 주에 나와요. 12월 16일에 ‘듄: 파트 3’와 ‘어벤져스: 둠스데이’가 개봉해요. 영화 기사와 12월 개봉작 목록을 보고 정리했어요.",
      "어떤 경우인지 알려 주시면 더 좁혀 드릴게요.\n\n1. 일감을 받는 곳: 한 곳 / 여러 곳\n2. 돈을 받는 방식: 3.3%를 떼고 받아요 / 세금계산서를 발행해요 / 아직 잘 몰라요",
    ];
    for (const text of ROUND14) assert.ok(fixture.includes(JSON.stringify(text).slice(1, -1)), `확인 화면 ?wrap=1 에 14차 글: ${text.slice(0, 30)}`);
    for (const pair of [["‘", "’"], ["“", "”"], ["'", "'"]]) assert.ok(table.groups.some((group) => group.open === pair[0] && group.close === pair[1]), `따옴표 ${pair[0]}…${pair[1]} 는 표 groups 한 곳`);
    /** 원문에서 want 가 든 자리의 글자들이 한 묶음 안인가 */
    const owners = (text: string) => { const runs = runsOf(text), owner: number[] = []; runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); }); return { runs, owner }; };
    const oneRun = (text: string, want: string) => {
      const { runs, owner } = owners(text), at = [...text].join("").indexOf(want);
      assert.ok(at >= 0, `글에 '${want}'`);
      const from = [...text.slice(0, at)].length, set = new Set(owner.slice(from, from + [...want].length));
      assert.ok(set.size === 1 && runs[[...set][0]!]!.keep, `한 묶음이 아님 '${want}' — ${JSON.stringify(runs.map((run) => plainRun(run)))}`);
    };
    // (타) 14차 17 그대로 + 단위 표의 칸마다
    // 짧은 말과 숫자 + 단위 + 괄호 무리가 통째로 넘치면 괄호 앞에서 — 짧은 말 · 숫자 · 단위가 한 묶음, 괄호 무리도 한 묶음(13차 '숫자 앞 짧은 말'과 함께, WebKit 화면에서 '한도는 / 7천만' 갈림 없음)
    oneRun(ROUND14[0]!, "한도는 7천만 원");
    oneRun(ROUND14[0]!, "(5년)이에요.");
    oneRun("7천만 원(5년)이에요.", "7천만 원(5년)이에요.");
    oneRun(ROUND14[0]!, "7천만 원");
    oneRun(ROUND14[0]!, "3천만 원");
    for (const unit of table.units) {
      for (const tail of ["(5년)이에요.", "(관납료 포함)이고", "(월 20,000원꼴)부터"]) {
        const text = `한도는 12 ${unit}${tail} 금리는 연 4%예요.`;
        oneRun(text, `12 ${unit}`);
        const { runs } = owners(text);
        for (const run of runs) if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text)}em > ${max}: '${plainRun(run)}'`);
      }
    }
    const longTail = runsOf("한도는 7천만 원(5년 거치 후 원리금 분할 상환 · 최대 10년까지)이에요.");
    assert.ok(longTail.some((run) => run.keep && plainRun(run).replace(/\u00a0/g, " ").endsWith("7천만 원")) || longTail.some((run) => run.keep && plainRun(run).replace(/\u00a0/g, " ").includes("7천만 원(")), `괄호가 넓으면 괄호 앞에서 나눠도 단위는 숫자와: ${JSON.stringify(longTail.map((run) => plainRun(run)))}`);
    // (파) 따옴표 제목 — 14차 22 그대로 + 따옴표 종류마다
    oneRun(ROUND14[1]!, "‘어벤져스: 둠스데이’가");
    oneRun(ROUND14[1]!, "‘듄: 파트 3’와");
    for (const [open, close] of [["‘", "’"], ["“", "”"], ["'", "'"], ["\"", "\""]]) {
      const text = `기사 기준으로는 ${open}어벤져스: 둠스데이${close}와 ${open}듄: 파트 3${close}가 다음 주 개봉이에요.`;
      oneRun(text, `${open}어벤져스: 둠스데이${close}와`);
      oneRun(text, `${open}듄: 파트 3${close}가`);
      assert.ok(!owners(text).runs.some((run) => run.keep && plainRun(run).includes(`${close}와${NBSP}${open}`)), `닫는 따옴표와 다음 여는 따옴표를 한 무리로 묶지 않는다: ${open}${close}`);
    }
    // (하) 가름 글자로 시작하는 조각 경계 없음 — 14차 5 그대로 + 확인 화면 글 모두, 카드 상한 · 말풍선 상한 둘 다
    //    2026-12-11 점검 20차 14(iOS 앱 말풍선): '가장 저렴한 곳은 합계 90,000원(관납료' / '· 부가세 포함)인 상표맨 기본형이에요.' — 말풍선 상한에서 쉼표 마디 묶음(카)이 '·'로 시작했다.
    //    '·'로 끝나는 줄은 괜찮고 '·'로 시작하는 줄은 안 된다
    const ROUND20 = ["가장 저렴한 곳은 합계 90,000원(관납료 · 부가세 포함)인 상표맨 기본형이에요."];
    const bubbleLimit = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const corpus = [...ROUND14, ...ROUND20, ...[...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /[가-힣]/.test(text) && text.length > 8), ...REAL, ...ROUND9];
    for (const text of corpus) for (const limit of [max, bubbleLimit]) {
      const runs = runsOf(text, limit);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}: '${plainRun(run)}'`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text.slice(0, 30)}`);
      // 줄바꿈 자리 = 빈칸(U+0020 · 줄바꿈) · 조각 경계. 그 자리 바로 뒤 글자가 '/' · '·'면 안 된다
      const flat = runs.map((run) => run.text.split(WJ).join("")).join("");
      for (const match of flat.matchAll(/[ \t]+([/·])/g)) assert.fail(`'${match[1]}' 앞이 줄바꿈 자리: '${flat.slice(Math.max(0, match.index! - 8), match.index! + 6)}'`);
      runs.forEach((run, index) => { if (index && /^[/·]/.test(plainRun(run))) assert.fail(`조각이 '${plainRun(run)[0]}'로 시작(상한 ${limit}): '${plainRun(run).slice(0, 10)}'`); });
    }
    const options = runsOf(ROUND14[2]!).map((run) => run.text.split(WJ).join("")).join("");
    assert.ok(options.includes(`받아요${NBSP}/ 세금계산서를`) && options.includes(`발행해요${NBSP}/ 아직`) && options.includes(`곳${NBSP}/ 여러`), "' / ' 앞 빈칸은 줄이 안 바뀌는 빈칸");
  });

  /*
   * 9) 2026-12-10 점검 15차 18(iOS 앱 WebKit): "주식회사 설립 값을 올린 곳은 헬프미 한 곳(수수료 240,900원, 부가세 포함, 공과금 155,000원 별도)이에요." 가
   *    "한 곳(수수료 240,900원, 부가세" / " 포함, 공과금 155,000원" / "별도)이에요." 로 — 빈칸으로 시작하는 줄 · '부가세 포함' 갈림.
   *      (차-2) 묶음 바로 앞의 빈칸 하나도 사이 빈칸 조각(gap — 화면은 white-space: normal) — 어느 말풍선이든 그냥 글 조각이 빈칸으로 끝나고 바로 뒤가 묶음인 자리가 없다
   *      (카) 긴 괄호 무리(낱말 수 · 폭이 넘어 통째로 못 묶은 것) 안의 쉼표 마디는 낱말 셋 이하 · 폭 상한 이하면 한 묶음('부가세 포함,' · '공과금 155,000원 별도)')
   *    말뭉치 = 15차 글 그대로 + 쉼표로 가른 긴 괄호 무리 + 확인 화면 글 모두(?wrap=1 에도 있다 — 화면 쪽은 scripts/ui-rules.d/line-break-binding.mjs 가 320 · 375 · 390 · 430px 에서 잰다)
   */
  rule("9) 빈칸으로 시작하는 줄 없음(묶음 앞 빈칸도 사이 빈칸 조각) · 긴 괄호 무리 안 짧은 쉼표 마디는 한 묶음", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm;
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("");
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const ROUND15 = [
      "주식회사 설립 값을 공개한 곳은 헬프미 한 곳(수수료 240,900원, 부가세 포함, 공과금 155,000원 별도)이에요.",
      "가장 저렴한 곳은 법무통(수수료 99,000원, 부가세 별도, 공과금 155,000원 별도, 등기 대행 포함)이에요.",
      "상표 출원은 마크인포(관납료 62,000원, 부가세 포함, 수수료 99,000원 별도)가 가장 저렴해요.",
      "월 임대료가 같은 곳은 공유오피스 두 곳(보증금 없음, 관리비 포함, 주차 별도)이에요.",
    ];
    for (const text of ROUND15) assert.ok(fixture.includes(text), `확인 화면(?wrap=1)에 15차 글: ${text.slice(0, 20)}`);
    const corpus = [...ROUND15, ...[...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /[가-힣]/.test(text) && text.length > 8), ...REAL, ...ROUND9];
    let before = 0;
    for (const text of corpus) {
      const runs = runsOf(text);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text.slice(0, 30)}`);
      runs.forEach((run, index) => {
        const next = runs[index + 1];
        // 그냥 글 조각이 빈칸으로 끝나고 바로 뒤가 묶음 — WebKit 에서 그 빈칸이 다음 줄 첫머리에 남는다(15차 18 ' 포함, …')
        if (!run.keep && !run.gap && next?.keep && !next.wbr && / $/.test(run.text)) assert.fail(`묶음 앞 빈칸이 사이 빈칸 조각이 아님: '${run.text.slice(-10)}' | '${plainRun(next).slice(0, 10)}' (${text.slice(0, 30)})`);
        if (run.gap) { before++; assert.equal(run.text, " "); }
        if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text)}em > ${max}: '${run.text}'`);
      });
    }
    assert.ok(before > 0);
    // (카) 15차 18 그대로 — '부가세 포함,' 한 묶음 · '공과금 155,000원' 한 묶음 · '한 곳(수수료 240,900원,' 한 묶음(셈 말 + 세는 말도 함께)
    //      '공과금 155,000원 별도)이에요.'는 통째로 상한(11.5em)을 넘고 '별도)이에요.'는 빈칸 없는 낱말이라 가르지 않는다(5번 (가)) — '별도)이에요.'가 따로 한 묶음
    const keeps = (text: string) => runsOf(text).filter((run) => run.keep).map((run) => plainRun(run).replace(/ /g, " "));
    const round15 = keeps(ROUND15[0]!);
    assert.ok(round15.includes("부가세 포함,"), `'부가세 포함' 한 묶음: ${JSON.stringify(round15)}`);
    assert.ok(round15.includes("공과금 155,000원") && round15.includes("별도)이에요."), `'공과금 155,000원' · '별도)이에요.' 한 묶음씩: ${JSON.stringify(round15)}`);
    assert.ok(round15.includes("한 곳(수수료 240,900원,"), `'한 곳(수수료 240,900원,' 한 묶음: ${JSON.stringify(round15)}`);
    // 쉼표 마디마다 — 낱말 셋 이하이고 (닫는 괄호 뒤 조사까지 넣어) 폭 상한 이하면 한 묶음
    for (const text of ROUND15) {
      const inside = text.slice(text.indexOf("(") + 1, text.indexOf(" ", text.lastIndexOf(")")) > 0 ? text.indexOf(" ", text.lastIndexOf(")")) : text.length);
      const all = keeps(text);
      for (const clause of inside.split(/,\s+/).slice(1)) {
        const words = clause.trim().split(" ");
        if (words.length < 2 || words.length > 3 || width(clause.trim().replace(/ /g, NBSP)) > max) continue;
        assert.ok(all.some((run) => run.includes(clause.trim())), `마디 '${clause.trim()}' 가 한 묶음이 아님: ${JSON.stringify(all)}`);
      }
    }
    assert.ok(keeps(ROUND15[3]!).includes("주차 별도)이에요."), JSON.stringify(keeps(ROUND15[3]!)));
  });

  /*
   * 10) 2026-12-10 점검 17차 19 · 13 · 14(iOS 앱 WebKit):
   *    비교 카드 가격 줄 '약 123,750원(부가세 포함 · 올린 값 11만' / '2,500원)' · '18만' / '7,500원)' — 한 금액이 조각 사이에서 갈렸다.
   *    말풍선 '…과밀억제권역' / '(수도권 일부)에 있으면…' · 모두 보기 '(관납료 · 부가세 포함)'으로 시작하는 둘째 줄 — 여는 괄호로 줄이 시작했다.
   *    규칙:
   *      (거) 나눠 쓴 한 금액('11만 2,500원' · '1억 2천만 원' · '3천 500원')은 한 묶음(폭 상한 이하일 때)
   *      (너) 짧은 괄호 무리(표 groups 의 괄호 — 낱말 maxWords 개 이하에서 닫힘)는 앞 낱말에 붙는다 — 여는 괄호 바로 앞이 줄바꿈 자리가 아니다.
   *           앞 낱말 + 괄호 무리(닫는 괄호 뒤 조사까지)가 그 자리 폭 상한을 넘을 때만 예외(넘침 없음이 먼저). 문장 첫머리의 괄호는 그대로
   *      (더) 말풍선은 말풍선 폭 상한(표 bubbleRunEm — 우리 앱 320px 화면의 말풍선 글 자리 14.2em 보다 좁게)으로 그린다(카드 · 모두 보기 · 문서 보기는 maxRunEm)
   *      (러) 부가세를 더한 줄의 '올린 값'은 더한 값과 같은 숫자 꼴('약 123,750원(부가세 포함 · 올린 값 112,500원)') — 한 가격 줄은 한 숫자 꼴
   *    말뭉치 = 17차 글 그대로 + 확인 화면 글 모두 + 만든 칸(짧은 말 × 금액 · 낱말 × 짧은 괄호 무리), 카드 상한 · 말풍선 상한 둘 다
   */
  const rank = await import("../lib/providers/rank");
  rule("10) 나눠 쓴 한 금액은 한 묶음 · 짧은 괄호 무리는 앞 낱말에 붙음(여는 괄호로 시작하는 줄 없음) · 말풍선 상한 · 올린 값은 같은 숫자 꼴", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm, bubbleMax = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { bubbleRunEm: number; maxRunEm: number; groups: Array<{ open: string; close: string; maxWords: number }> };
    assert.ok(bubbleMax === table.bubbleRunEm && bubbleMax > max && bubbleMax <= 13.8, `말풍선 상한 ${bubbleMax} — 표 한 곳 · 우리 앱 말풍선 글 자리 14.2em 에서 여유 0.4em`);
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("");
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const ROUND17 = [
      "주의할 점: 등록면허세 같은 공과금은 대행 수수료와 따로예요. 자본금에 따라 공과금이 달라지고, 본점이 과밀억제권역(수도권 일부)에 있으면 등록면허세가 더 붙을 수 있어요. 부가세가 따로인지 확인하세요.",
      "가장 저렴한 곳은 약 123,750원(부가세 포함 · 부가세 전 112,500원)인 플로우웍스 라이트(텍스트형)예요.",
      "한도는 1억 2천만 원이고, 첫 달은 3천 500원만 내면 돼요. 올린 값은 18만 7,500원이에요.",
    ];
    for (const text of ROUND17) assert.ok(fixture.includes(text), `확인 화면(?wrap=1)에 17차 글: ${text.slice(0, 20)}`);
    const owners = (text: string, limit: number) => { const runs = runsOf(text, limit), owner: number[] = []; runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); }); return { runs, owner }; };
    const oneRun = (text: string, want: string, limit = max) => {
      const { runs, owner } = owners(text, limit), at = text.indexOf(want);
      assert.ok(at >= 0, `글에 '${want}'`);
      const from = [...text.slice(0, at)].length, set = new Set(owner.slice(from, from + [...want].length));
      assert.ok(set.size === 1 && runs[[...set][0]!]!.keep, `한 묶음이 아님 '${want}' — ${JSON.stringify(runs.map((run) => plainRun(run)))}`);
    };
    // (거) 표처럼 — 운영 글 그대로 + 만든 칸
    const AMOUNTS = ["11만 2,500원", "18만 7,500원", "1억 2천만 원", "3천 500원", "2억 5천만 원", "7만 5천 원"];
    for (let a = 1; a <= 9; a++) for (const b of ["1,000원", "2,500원", "9,900원"]) AMOUNTS.push(`${a * 3}만 ${b}`);
    oneRun("약 123,750원(부가세 포함 · 올린 값 11만 2,500원)", "11만 2,500원)");
    oneRun("약 206,250원(부가세 포함 · 올린 값 18만 7,500원)", "18만 7,500원)");
    for (const amount of AMOUNTS) for (const text of [`올린 값 ${amount}`, `합계는 ${amount}이에요.`, `약 123,750원(부가세 포함 · 올린 값 ${amount})`]) {
      oneRun(text, amount);
      for (const run of runsOf(text)) if (run.keep) assert.ok(width(run.text) <= max, `묶음 폭 ${width(run.text)}em: '${plainRun(run)}'`);
      assert.equal(runsOf(text).map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
    }
    // (너) 여는 괄호 앞 줄바꿈 자리 없음 — 앞 낱말 + 짧은 무리가 상한 안이면
    const groups = table.groups.filter((group) => group.open === "(" || group.open === "（");
    let checked = 0, exempt = 0;
    const noParenStart = (text: string, limit: number) => {
      const { runs, owner } = owners(text, limit);
      const chars = [...text];
      chars.forEach((char, at) => {
        if (char !== "(" && char !== "（") return;
        const group = groups.find((item) => item.open === char)!;
        const before = chars.slice(0, at).join("");
        if (/(^|[.!?…:]\s*|\n\s*)$/.test(before)) return; // 문장 첫머리
        const spaced = / $/.test(before) && !/  $/.test(before);
        if (!spaced && /\s$/.test(before)) return;
        // 앞 낱말 — 숫자 + 단위('7천만 원')는 한 낱말로 본다(묶음 함수도 가르지 않는다)
        const words = (spaced ? before.slice(0, -1) : before).split(/\s/);
        const prevWord = words.length > 1 && /\d/.test(words.at(-2)!) && !/\d/.test(words.at(-1)!) ? `${words.at(-2)}${NBSP}${words.at(-1)}` : words.at(-1) ?? "";
        if (!prevWord) return;
        const after = chars.slice(at).join("");
        const close = after.indexOf(group.close);
        if (close < 0) return;
        const inside = after.slice(0, close + 1).split(/\s/);
        if (inside.length > group.maxWords) return; // 짧은 무리만
        const tail = after.slice(close + 1).match(/^[^\s]*/)![0];
        const piece = `${prevWord}${spaced ? NBSP : ""}${inside.join(NBSP)}${tail}`;
        if (width(piece) > limit) { exempt++; return; }
        checked++;
        const prevAt = spaced ? at - 2 : at - 1;
        assert.equal(owner[prevAt], owner[at], `여는 괄호로 줄이 시작할 수 있음(상한 ${limit}): '${text.slice(Math.max(0, at - 10), at + 10)}' — ${JSON.stringify(runs.map((run) => plainRun(run)).filter((part) => part.includes(char) || part.trim()).slice(0, 40))}`);
      });
    };
    const WORDS = ["과밀억제권역", "법인설립", "헬프미", "알파세무회계", "240,900원", "7천만 원", "소상공인", "라이트"];
    const INNERS = ["수도권 일부", "일반 업종", "권영은 세무사", "5년", "공과금 별도", "텍스트형"];
    const made: string[] = [];
    for (const word of WORDS) for (const inner of INNERS) for (const join of ["", " "]) made.push(`본점이 ${word}${join}(${inner})에 있으면 더 붙어요.`, `가장 저렴한 곳은 ${word}${join}(${inner})이에요.`);
    const corpus = [...ROUND17, ...made, ...[...fixture.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`) as string).filter((text) => /[가-힣]/.test(text) && text.length > 8), ...REAL, ...ROUND9];
    for (const text of corpus) for (const limit of [max, bubbleMax]) {
      noParenStart(text, limit);
      const runs = runsOf(text, limit);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}: '${plainRun(run)}'`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text.slice(0, 30)}`);
    }
    assert.ok(checked >= 100, `잰 괄호 ${checked} (상한을 넘어 예외 ${exempt})`);
    // 운영 17차 13 글 — 말풍선 상한에서 '과밀억제권역(수도권 일부)에'가 한 묶음
    oneRun(ROUND17[0]!, "과밀억제권역(수도권 일부)에", bubbleMax);
    // 숫자 + 단위는 괄호 무리로 옮길 때도 가르지 않는다
    for (const text of ["한도는 7천만 원(5년, 거치 2년)이에요.", "한도는 12 만 원(월 20,000원꼴)부터 금리는 연 4%예요."]) for (const limit of [max, bubbleMax]) {
      assert.ok(!runsOf(text, limit).some((run) => /^원/.test(plainRun(run))), `단위가 숫자와 갈림(상한 ${limit}): ${JSON.stringify(runsOf(text, limit).map((run) => plainRun(run)))}`);
    }
    // (러) 올린 값은 더한 값과 같은 숫자 꼴
    assert.equal(rank.includedPrice("약 11만 2,500원(부가세 별도)"), "약 123,750원(부가세 포함 · 부가세 전 112,500원)"); // 25차: 괄호 말 '올린 값' → '부가세 전'
    assert.equal(rank.includedPrice("약 18만 7,500원(부가세 별도)"), "약 206,250원(부가세 포함 · 부가세 전 187,500원)");
    assert.equal(rank.includedPrice("건당 300,000원(부가세 별도)"), "건당 330,000원(부가세 포함 · 부가세 전 300,000원)");
  });

  rule("11) 긴 괄호 무리의 여는 괄호 낱말은 혼자 줄 끝에 남지 않음(첫 ' · ' 마디째, 길면 다음 낱말과) · 글 끝 ' · ' 뒤 짧은 마디는 한 묶음", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm, bubbleMax = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("").split(NBSP).join(" ");
    const owners = (text: string, limit: number) => { const runs = runsOf(text, limit), owner: number[] = []; runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); }); return { runs, owner }; };
    // 2026-12-11 점검 21차 1 · 2 · 3 · 4 · 6(iOS 앱): '…어디쯤인가요? (집' / '근처 · 상가 밀집 지역 · …' · '(가방' / '위주 · …' · '(30~40대' / '여성 · …' · '(젤' / '네일 · …' · '(소그룹' / '수업 · …' · '(수제' / '쿠키 · …' · '(선물 사려는' / '사람 · …'
    const ROUND21 = [
      "1. 꽃집을 열 동네는 어디쯤인가요? (집 근처 · 상가 밀집 지역 · 아직 못 정함)",
      "2. 주로 누구에게 팔 건가요? (동네 주민 · 선물 사려는 직장인 · 행사나 가게 납품)",
      "1. 어떤 물건을 주로 팔 건가요? (가방 위주 · 가방과 지갑 · 여러 명품 잡화)",
      "2. 누구에게 팔 건가요? (30~40대 여성 · 선물 사려는 사람 · 명품 입문자)",
      "1. 어떤 일을 주로 하실 건가요? (젤 네일 · 네일아트 · 손발 관리 함께)",
      "1. 어떤 방식으로 운영하실 건가요? (소그룹 수업 · 자유롭게 말하는 모임 · 공간만 빌려주기)",
      "1. 어떤 쿠키를 주로 팔 건가요? (수제 쿠키 · 선물용 세트 · 건강한 쿠키)",
      "2. 누구에게 팔 건가요? (선물 사려는 사람 · 동네 주민 · 카페나 가게 납품)",
    ];
    // 만든 칸 — 첫 마디 낱말 2 · 3 · 4 · 5개 × 뒤 마디 수 2 · 3
    const FIRST = ["집 근처", "선물 사려는 사람", "혼자 운영하는 작은 샵", "아주 작게 혼자 시작하는 가게"];
    const made = FIRST.flatMap((first) => [`1. 어디서 하실 건가요? (${first} · 상가 밀집 지역)`, `1. 어디서 하실 건가요? (${first} · 상가 밀집 지역 · 아직 못 정함)`]);
    let checked = 0;
    for (const text of [...ROUND21, ...made, ...REAL, ...ROUND9]) for (const limit of [max, bubbleMax]) {
      const { runs, owner } = owners(text, limit);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}: '${plainRun(run)}'`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      // 여는 괄호 + 낱말 하나 뒤에 빈칸이 오는 자리(괄호 무리가 그 낱말에서 닫히지 않는다) — 그 낱말과 다음 낱말은 한 nowrap 묶음
      for (const match of text.matchAll(/\(([^\s()]+) (?=[^\s·,/)])/g)) {
        const at = match.index!, next = at + match[0].length;
        if (width(text.slice(at, text.indexOf(" ", next) < 0 ? undefined : text.indexOf(" ", next))) > limit) continue;
        checked++;
        assert.ok(runs[owner[at]!]!.keep && owner[at] === owner[next], `'(${match[1]}' 이 혼자 줄 끝에 남을 수 있음(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
      }
    }
    assert.ok(checked >= 20, `잰 여는 괄호 ${checked}`);
    // 첫 마디가 상한 안의 낱말 셋 이하면 마디째 한 묶음('·'는 그 묶음 끝에 붙는다) — 줄은 ' · ' 뒤에서 바뀐다
    for (const limit of [max, bubbleMax]) {
      assert.ok(runsOf(ROUND21[0]!, limit).some((run) => run.keep && plainRun(run).replace(/ ·$/, "") === "(집 근처"), JSON.stringify(runsOf(ROUND21[0]!, limit).map(plainRun)));
      assert.ok(runsOf(ROUND21[7]!, limit).some((run) => run.keep && plainRun(run).replace(/ ·$/, "") === "(선물 사려는 사람"), JSON.stringify(runsOf(ROUND21[7]!, limit).map(plainRun)));
    }
    // 글 끝 ' · ' 뒤 짧은 마디(이름 · 제목 줄) — 20차 16 · 21차 16 비교 카드 줄 '포스커넥트 안내 시세 · 카드 단말기' / '유선'
    for (const name of ["카드 단말기 유선", "카드 단말기 무선", "키오스크 탁상형", "키오스크 스탠드형"]) for (const limit of [max, bubbleMax]) {
      const text = `포스커넥트 안내 시세 · ${name}`;
      const runs = runsOf(text, limit);
      assert.ok(runs.some((run) => run.keep && plainRun(run) === name), `'${name}' 한 묶음(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text);
    }
    // 마침표 · 물음표로 끝나는 글(말풍선 문장) · 낱말 넷 이상 · 낱말 하나인 끝 마디는 예전 그대로
    for (const text of ["가격을 공개한 곳에서 카드 단말기 · 키오스크를 찾아봤어요.", "포스커넥트 안내 시세 · 아주 큰 매장용 키오스크 스탠드형", "카드 단말기 · 키오스크"]) {
      const tail = text.slice(text.lastIndexOf(" · ") + 3);
      assert.ok(!runsOf(text).some((run) => run.keep && plainRun(run) === tail), `${text}: ${JSON.stringify(runsOf(text).map(plainRun))}`);
    }
  });

  /*
   * 12) 2026-12-11 점검 22차 7 · 9 · 13(iOS 앱): 줄 끝 짧은 낱말이 마지막 줄에 홀로 — 신청 카드 한 줄 '대화에서 들은 내용을 채워 뒀어요. 확인만 해' / '주세요.' ·
   *     비교 카드 줄 이름 '코워크시티 법인설립지원센터 법인등기' / '단독'. 규칙 하나: 줄(글 끝 · 줄바꿈 앞)의 마지막 그냥 낱말이 4자 이하(문장 부호 포함 · 표 widowMax)면 바로 앞 낱말과 한 묶음.
   *     앞 낱말이 가름 글자('·' · ',' · '/')면 그대로(줄이 '·'로 시작하지 않게) · 폭 상한 이하일 때만(넘침 없음) · 이어 붙이면 원래 글. 신청 카드 한 줄도 boundText 로 그린다
   */
  rule("12) 줄 끝 짧은 낱말은 앞 낱말과 한 묶음(마지막 줄에 홀로 남지 않음) · 앞이 가름 글자면 그대로 · 폭 상한 이하 · 신청 카드 한 줄도 묶어 그림", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm, bubbleMax = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { widowMax?: number };
    assert.equal(table.widowMax, 4, "표 widowMax(4자)");
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("").split(NBSP).join(" ");
    const ROUND22: Array<[string, string]> = [
      // 23차부터 이 글은 '확인만 해 주세요.'까지 한 묶음(13번 — 둘째 줄이 '해 주세요.'뿐이면 아직 홀로 남은 줄)
      ["대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.", "확인만 해 주세요."],
      ["코워크시티 법인설립지원센터 법인등기 단독", "법인등기 단독"],
    ];
    for (const [text, pair] of ROUND22) for (const limit of [max, bubbleMax]) {
      const runs = runsOf(text, limit);
      assert.ok(runs.some((run) => run.keep && plainRun(run) === pair), `'${pair}' 한 묶음(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
    }
    // 말뭉치 — 줄마다 끝 낱말(그냥 낱말 · 4자 이하)과 앞 낱말이 같은 묶음, 아니면 그래서(가름 글자 · 상한 넘음 · 기호 든 끝 낱말)
    const corpus = [...ROUND22.map(([text]) => text), ...REAL, ...ROUND9, ...cells, "1. 꽃집을 어디에 열고 싶으세요?\n2. 손님은 주로 누구일까요?", "업체 줄을 누르면 그곳 페이지에서 바로 확인하실 수 있어요.", "헬프미 유한회사 법인설립", "카드 단말기 · 키오스크", "신용평점이요 839점"];
    let joined = 0;
    for (const text of corpus) for (const limit of [max, bubbleMax]) {
      const runs = runsOf(text, limit);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}: '${plainRun(run)}'`);
      const owner: number[] = [];
      runs.forEach((run, index) => { for (const char of run.text) if (char !== WJ) owner.push(index); });
      let offset = 0;
      for (const line of text.split("\n")) {
        const words = line.split(" ");
        const last = words.at(-1)!, prev = words.at(-2);
        const lastAt = offset + [...line].length - [...last].length;
        offset += [...line].length + 1;
        if (!prev || !last || [...last].length > 4 || /[^가-힣A-Za-z.?!…]/.test(last) || /^[·,，/]$/.test(prev)) continue;
        if (width(`${prev} ${last}`) > limit) continue;
        joined++;
        assert.equal(owner[lastAt - 1], owner[lastAt], `'${prev} ${last}' 끝 낱말이 앞 낱말과 갈림(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
        assert.ok(runs[owner[lastAt]!]!.keep, `'${last}' 묶음 밖`);
      }
    }
    assert.ok(joined >= 10, `잰 줄 끝 ${joined}`);
    // 그대로인 것 — 앞이 가름 글자('·')면 '·'로 시작하는 묶음을 만들지 않는다 · 숫자 든 끝 낱말은 예전 규칙(6번 '5자 넘는 말')
    assert.ok(!runsOf("카드 단말기 · 키오스크").some((run) => run.keep && plainRun(run).startsWith("·")), "가름 글자로 시작하는 묶음");
    assert.ok(!runsOf("신용평점이요 839점").some((run) => plainRun(run).includes(`신용평점이요${NBSP}839점`)), "숫자 든 끝 낱말은 그대로");
    // 쓰는 곳 — 신청 카드 한 줄은 2026-12-11 사장님 결정으로 없어졌다(칸을 되풀이하는 도움 문장 — scripts/rule-card-text-plain.test.ts 5). 글 묶기는 위 줄들로 잰다
    assert.doesNotMatch(read("app/plan/talk/TalkApply.tsx"), /apply\.card\.line/, "신청 카드 한 줄 없음");
  });

  /*
   * 13) 2026-12-11 점검 23차 7 · 8 · 9 · 10 · 12(iOS 앱, 07-d.png): 12번으로 묶어도 신청 카드 한 줄이 '대화에서 들은 내용을 채워 뒀어요. 확인만' / '해 주세요.' —
   *     두 낱말(6자 이하)뿐인 마지막 줄도 홀로 남은 줄이다. 규칙: 줄 끝 짧은 낱말 묶음은 폭이 표 widowMinEm(신청 카드 한 줄 글 자리 약 18em 의 ⅓쯤) 이상이 될 때까지 앞 낱말을 더 묶는다 —
   *     그 줄이 폭 상한보다 넓을 때만(한 줄에 드는 짧은 글은 그대로) · 문장 끝(. ? !)은 넘지 않음 · 묶음은 폭 상한 이하. 줄 끝 묶음은 마지막 줄로 낱말을 옮길 뿐이라
   *     줄 수가 늘거나 옆으로 넘치지 않는다(아래 줄 나누기 흉내로 글 자리 12 ~ 22em 모두 잰다)
   */
  rule("13) 두 줄 글의 마지막 줄은 글 자리의 ⅓쯤 이상('확인만 해 주세요.') · 한 줄 글 · 문장 끝은 그대로 · 줄 수가 늘지 않고 넘치지 않음", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm, bubbleMax = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { widowMinEm?: number };
    const least = table.widowMinEm ?? 0;
    assert.ok(least > 0, "표 widowMinEm");
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("").split(NBSP).join(" ");
    const APPLY = "대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.";
    // 줄 나누기 흉내 — 묶음은 통째로, 그냥 글은 빈칸에서. 줄 첫머리 빈칸은 버린다
    const layout = (runs: ReadonlyArray<{ text: string; keep: boolean }>, room: number) => {
      const pieces = runs.flatMap((run) => (run.keep ? [plainRun(run)] : plainRun(run).split(/( )/).filter(Boolean)));
      const lines: string[] = [""];
      for (const piece of pieces) {
        const line = lines.at(-1)!;
        if (piece === " ") { if (line) lines[lines.length - 1] = `${line} `; continue; }
        if (line && width(`${line}${piece}`) > room) lines.push(piece);
        else lines[lines.length - 1] = `${line}${piece}`;
      }
      return lines.map((line) => line.trim());
    };
    for (const limit of [max, bubbleMax]) {
      const runs = runsOf(APPLY, limit);
      assert.ok(runs.some((run) => run.keep && plainRun(run) === "확인만 해 주세요."), `'확인만 해 주세요.' 한 묶음(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
    }
    // 신청 카드 글 자리(07-d.png 약 18em) — 둘째 줄이 '확인만 해 주세요.'
    assert.deepEqual(layout(runsOf(APPLY, max), 18), ["대화에서 들은 내용을 채워 뒀어요.", "확인만 해 주세요."]);
    // 그대로인 것 — 한 줄에 드는 짧은 글 · 문장 끝을 넘지 않음
    assert.ok(!runsOf("열 수 있어요.").some((run) => plainRun(run).includes(`열 수`)), "한 줄 글은 예전 그대로");
    const two = runsOf("신청서는 대화에서 들은 내용으로 미리 채워 두었어요. 네 좋아요.", max);
    assert.ok(two.some((run) => run.keep && plainRun(run) === "네 좋아요."), `문장 끝을 넘지 않음: ${JSON.stringify(two.map(plainRun))}`);
    // 말뭉치 × 글 자리 12 ~ 22em — 묶음은 폭 상한 이하 · 원래 글 · 넘침 없음 · 묶기 전보다 줄 수가 늘지 않음 · 두 줄 이상이고 끝 낱말이 짧은 그냥 낱말이면 마지막 줄은 widowMinEm 이상(문장 끝 · 상한에 걸리면 그래서)
    const corpus = [APPLY, ...REAL, ...ROUND9, "상담을 받아 보고 싶으시면 아래 세무사 상담 신청서로 이어서 신청하실 수 있어요.", "가격이 공개된 곳 5곳을 월 기장료 기준으로 모았어요.", "어느 세무사가 맞는지는 상담에서 확인하셔야 해요."];
    let counted = 0;
    for (const text of corpus) for (const limit of [max, bubbleMax]) for (let room = Math.ceil(limit); room <= 22; room += 1) {
      const runs = runsOf(text, limit);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}`);
      for (const line of text.split("\n")) {
        const lineRuns = runsOf(line, limit), now = layout(lineRuns, room);
        for (const row of now) assert.ok(width(row) <= room || !row.includes(" "), `넘침(${room}em): '${row}'`);
        // 더 묶기 전(12번만 — 끝 두 낱말 묶음)과 견줘 줄 수가 늘지 않는다
        const end = lineRuns.at(-1), endWords = end ? plainRun(end).split(" ") : [];
        if (end?.keep && endWords.length >= 3) {
          const before = layout([...lineRuns.slice(0, -1), { text: `${endWords.slice(0, -2).join(" ")} `, keep: false }, { text: endWords.slice(-2).join(NBSP), keep: true }], room);
          assert.ok(now.length <= before.length, `줄 수가 늘었다(${room}em): ${JSON.stringify(now)} / 더 묶기 전 ${JSON.stringify(before)}`);
        }
        const words = line.split(" "), last = words.at(-1) ?? "";
        if (now.length < 2 || [...last].length > 4 || /[^가-힣A-Za-z.?!…]/.test(last)) continue;
        const tail = now.at(-1)!;
        if (width(tail) >= least) { counted++; continue; }
        // 그래서: 마지막 줄 앞 낱말이 문장 끝이거나, 더 묶으면 폭 상한을 넘거나, 앞이 가름 글자
        const before2 = now.at(-2)!.split(" ").at(-1) ?? "";
        assert.ok(/[.!?…。·,，/]$/.test(before2) || /^[·,，/]$/.test(before2) || width(`${before2} ${tail}`) > limit, `마지막 줄 '${tail}'(${width(tail)}em < ${least}) — 글 자리 ${room}em: ${JSON.stringify(now)}`);
      }
    }
    assert.ok(counted >= 10, `센 두 줄 글 ${counted}`);
  });

  /*
   * 14) 2026-12-11 점검 24차(iOS 앱): '가장 저렴한 값(월 77,000원)인 곳' / '중 후기가 가장 많은 곳은 …' — 한 글자 매인 말(표 boundBefore — 중 · 수 · 것 · 때 …)로 줄이 시작했다.
   *     규칙: 빈칸 하나 뒤 그 한 글자 낱말은 바로 앞 낱말과 한 묶음 — 그 줄이 폭 상한보다 넓을 때만 · 앞이 가름 글자면 그대로 · 묶음은 폭 상한 이하 · 이어 붙이면 원래 글
   */
  rule("14) 한 글자 매인 말(중 · 수 · 것 …)은 앞 낱말과 한 묶음 — 줄이 시작하지 않음 · 한 줄 글 · 가름 글자 뒤는 그대로", () => {
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX_EM, width = mod!.widthEm, bubbleMax = (mod as unknown as { BUBBLE_MAX_EM: number }).BUBBLE_MAX_EM;
    const table = JSON.parse(read("data/talk/line-breaks.json")) as { boundBefore?: string[] };
    const bound = table.boundBefore ?? [];
    assert.ok(bound.includes("중") && bound.every((word) => [...word].length === 1), "표 boundBefore(한 글자)");
    const plainRun = (run: { text: string }) => run.text.split(WJ).join("").split(NBSP).join(" ");
    const ROUND24 = "가장 저렴한 값(월 77,000원)인 곳 중 후기가 가장 많은 곳은 포스커넥트예요.";
    const cells: Array<[string, string]> = [
      [ROUND24, "곳 중"],
      ["사업자등록을 마친 뒤에 신청할 수 있고 예산이 다 나가면 마감해요.", "할 수"],
      ["가격을 공개한 곳만 모아서 비교할 때 가장 먼저 볼 것 중 하나예요.", "것 중"],
    ];
    for (const [text, pair] of cells) for (const limit of [max, bubbleMax]) {
      const runs = runsOf(text, limit);
      assert.ok(runs.some((run) => run.keep && plainRun(run).endsWith(pair)), `'${pair}' 한 묶음(상한 ${limit}): ${JSON.stringify(runs.map(plainRun))}`);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) if (run.keep) assert.ok(width(run.text) <= limit, `묶음 폭 ${width(run.text)}em > ${limit}`);
      // 어느 묶음 · 그냥 글 조각도 한 글자 매인 말로 시작하지 않는다(줄은 조각 경계 · 그냥 글의 빈칸에서 바뀐다)
      for (const run of runs) for (const word of bound) {
        assert.ok(!new RegExp(`(?:^|[ \\t])${word}(?=[ \\t]|$)`).test(run.keep ? run.text.split(WJ).join("") : run.text.split(WJ).join("")), `'${word}'로 시작할 수 있는 자리: '${plainRun(run)}'`);
      }
    }
    // 그대로인 것 — 한 줄에 드는 짧은 글 · 앞이 가름 글자 · 조사가 붙은 낱말('중에서')
    assert.ok(!runsOf("열 수 있어요.").some((run) => plainRun(run).includes("열 수")), "한 줄 글은 예전 그대로");
    assert.ok(!runsOf("카드 단말기 · 키오스크 · 포스 단말기를 함께 비교해 보면 그 · 중 한 곳이 가장 싸요.").some((run) => run.keep && plainRun(run).startsWith("·")), "가름 글자로 시작하는 묶음");
    assert.ok(!runsOf("가격을 공개한 곳만 모아서 비교해 보면 그중에서 가장 싼 곳은 포스커넥트예요.").some((run) => run.keep && /그중에서/.test(plainRun(run)) && plainRun(run).includes(" ")), "조사 붙은 낱말은 그대로");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-line-break-binding: all rules passed");
}
void main();
