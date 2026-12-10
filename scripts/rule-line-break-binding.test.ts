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

  rule("4) 여는 괄호는 nowrap 묶음 안에 뒤 글자와 함께 · 묶음은 NOWRAP_MAX 자 이하 · 이어 붙이면 원래 글", () => {
    assert.ok(mod?.lineBreakRuns && mod.NOWRAP_MAX, "lineBreakRuns · NOWRAP_MAX");
    const runsOf = mod!.lineBreakRuns, max = mod!.NOWRAP_MAX;
    const long = "가나다라마바사아자차카타파하가나다(가나다라마바사아자차카타파하)입니다 · 재단(052-289-2300)에서";
    for (const text of [...cells, ...ROUND9, long]) {
      const runs = runsOf(text);
      assert.equal(runs.map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" "), text, `이어 붙이면 원래 글: ${text}`);
      for (const run of runs) {
        const plain = [...run.text.split(WJ).join("")];
        if (run.keep) assert.ok(plain.length <= max, `묶음 ${plain.length}자 > ${max}: '${run.text}'`);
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

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-line-break-binding: all rules passed");
}
void main();
