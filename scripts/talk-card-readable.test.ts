import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mv } from "../lib/measured/index.mjs";
import SAMPLE from "../lib/talk/result-table-samples.json";

/*
 * 카드에서 손님이 읽어야 할 것은 온전히 보인다 — 운영 앱 실제 AI 3건 시험(2026-12-06)에서 찾은 카드 문제 셋의 일반 규칙(캡처는 저장소 밖).
 *   G) 결과 표 카드 — 표 줄은 (이름, 값) 둘 다 있고, 값은 문장 조각이 아니다
 *      G1 엔진(show_table 입력 검증): 값은 숫자 낱말 덩어리(+ 괄호 묶음)로 끝난다. 뒤따르는 낱말('… 하락했고') · 끝 조사('…원으로')가 붙으면 표 줄이 아니다.
 *         결과 줄을 AI 에게 줄 때 표 줄이 아닌 줄을 알린다(그 번호를 고르면 표 없음 — 값은 글로 내려앉는다)
 *      G2 그리는 쪽: 긴 값이 이름 칸을 0 으로 밀지 못한다 — 값은 줄 폭의 일부(실측 표 compare/row.valueMaxShare)까지만 쓰고 줄을 바꾼다. 값은 자르지 않는다
 *   J) 손님에게 넘기는 카드(서버 브라우저 카드) — 손님이 할 일 문장은 잘리지 않는다.
 *      참고 앱 실측(명세 10 §4-3 · §2-9 보충): 카드 안내는 한 줄(doc10/4-3/hint.lines — 길면 … 로 자름), 할 일 안내는 카드 다음 말풍선(doc10/4-3/guide.where).
 *      그래서 카드 한 줄은 그대로 두고, 문장 전체를 카드 바로 다음 말풍선(대화의 AI 답 모양)으로 한 번 더 놓는다. 만료된 카드(할 일이 끝남)에는 없다
 *   J2) 넘겨받기 전체 화면의 ··· 판은 위 원(← · ? · ···)과 겹치지 않는다 — 원 아래끝에서 실측 표의 틈(handover/morePanel.gapBelowButton)만큼 아래
 * 브라우저에서 계산된 값은 scripts/ui-rules.d/card-readable.mjs 가 /dev/talk-cards 에서 잰다(375 · 1440).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
const css = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "");
const block = (source: string, selector: string) => {
  const at = source.search(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  assert.ok(at >= 0, `CSS 에 ${selector} 규칙이 있다`);
  const open = source.indexOf("{", at);
  return source.slice(open + 1, source.indexOf("}", open));
};
const prop = (body: string, name: string) => body.match(new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;]+);`))?.[1]?.trim() ?? null;
/** 글을 자르는 꼴 — 한 줄로 묶기 · … · 줄 수 묶기 · 높이 묶고 감추기 */
const cuts = (body: string) => [prop(body, "white-space") === "nowrap" && "white-space: nowrap", prop(body, "text-overflow") === "ellipsis" && "text-overflow: ellipsis", /line-clamp/.test(body) && "line-clamp", prop(body, "max-height") && /hidden|clip/.test(prop(body, "overflow") ?? "") && "max-height + overflow"].filter(Boolean);

/** 값의 몸 — 괄호 묶음을 뺀 낱말들(시험이 따로 세운 기준: 엔진의 가르기를 다시 쓰지 않는다) */
const valueCore = (value: string) => value.replace(/\([^()]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
const NUMBER_START = /^[-−+]?\p{Nd}/u;
/** 숫자 낱말 끝에 붙어 문장을 잇는 조사 · 어미(값이 아니라 문장의 일부라는 표시) */
const SENTENCE_TAIL = /(?:으로|에서|에게|이나|했고|하고|이고|이며|이|가|을|를|은|는|에|와|과)$/u;

async function main() {
  const { resultLines, tableCard, tableRow, resultCardState, RESULT_NOT_ROW } = await import("../lib/talk/result-cards");
  const { COMPARE_LIMITS } = await import("../lib/talk/compare");

  await rule("G1) 표 줄은 (이름, 값) 둘 다 — 값은 숫자 덩어리(+ 괄호)로 끝나고 문장 조각('… 하락했고' · '…원으로')이 아니다 · AI 자료에 표 줄이 아닌 줄을 알린다", () => {
    const lines = resultLines(SAMPLE.facts);
    assert.equal(lines.length, SAMPLE.lineCount, `실제 시험 결과 글의 줄 수 — ${JSON.stringify(lines)}`);
    // 실제 시험에서 문제였던 두 줄
    assert.deepEqual(tableRow(lines[1]!), { name: "오늘 달러 환율은", value: "1달러당 1,320.60원(하나은행 매매기준율)" }, "첫 줄 — 이름이 있고, 값은 괄호 묶음까지");
    assert.equal(tableRow(lines[SAMPLE.fragment - 1]!), null, `'${lines[SAMPLE.fragment - 1]}' — 값 뒤에 문장('하락했고')이 이어지면 표 줄이 아니다`);
    for (const n of SAMPLE.picked) { const row = tableRow(lines[n - 1]!); assert.ok(row && row.name && row.value, `[${n}] 표 줄: ${lines[n - 1]}`); }
    assert.equal(tableRow(lines[0]!), null, "숫자 없는 줄은 표 줄이 아니다");
    // 표 — 문장 조각 줄을 골랐으면 표 없음(값은 글로 내려앉는다) · 표 줄만 고르면 그 줄들
    assert.equal(tableCard({ lines: [2, SAMPLE.fragment, 4] }, SAMPLE.facts, "t"), null, "문장 조각 줄을 고르면 표 없음");
    const card = tableCard({ lines: SAMPLE.picked }, SAMPLE.facts, "t");
    assert.ok(card, "표 줄만 고르면 표");
    assert.deepEqual(card!.compare.rows.map((row) => row.name), ["오늘 달러 환율은", "현찰 살 때", "팔 때", "송금 보낼 때", "받을 때"]);
    // AI 자료 — 번호는 그대로(고르는 번호가 바뀌지 않는다), 표 줄이 아닌 줄에는 표시
    const state = resultCardState({ facts: SAMPLE.facts, table: false }).join("\n");
    assert.ok(state.includes(`[${SAMPLE.fragment}] ${lines[SAMPLE.fragment - 1]} ${RESULT_NOT_ROW}`), "문장 조각 줄에 '표 줄 아님' 표시");
    assert.ok(state.includes(`[1] ${lines[0]} ${RESULT_NOT_ROW}`), "숫자 없는 줄에도 표시");
    for (const n of SAMPLE.picked) assert.ok(state.includes(`[${n}] ${lines[n - 1]}\n`) || state.endsWith(`[${n}] ${lines[n - 1]}`), `표 줄 [${n}] 에는 표시가 없다`);
    // 문장 조각 꼴 — 하나도 표 줄이 되지 않는다
    for (const line of ["물가 2.1% 올랐어요", "가격은 2,510원으로", "배송비 3,000원에", "할인 10%가", "전일 대비 28.9원 하락", "주문 2건을 했고", "A마트 1,000원 무료배송", "환율은 1,320원이며 어제보다", "재고 3개는"]) {
      assert.equal(tableRow(line), null, `문장 조각: ${line}`);
    }
    // 값다운 꼴 — 표 줄이 된다(괄호 묶음 · 잇단 숫자 낱말 · 부호 · 전각 숫자 · 맺음말 뗌)
    for (const [line, value] of [["서울 -3도", "-3도"], ["서울: 3시간 20분", "3시간 20분"], ["영업 09:00부터 18:00까지", "09:00부터 18:00까지"], ["가격 2,510원 (할인가)", "2,510원 (할인가)"], ["평점 4.5점(리뷰 1,203개)", "4.5점(리뷰 1,203개)"], ["A마트 ２,５１０원", "２,５１０원"], ["가격은 2,510원입니다", "2,510원"]] as const) {
      assert.equal(tableRow(line)?.value, value, `값: ${line}`);
    }
    // 성질 — 여러 결과 글의 모든 줄에서, 표 줄이 되면 이름 · 값 둘 다 있고 값의 몸은 숫자 낱말뿐 · 문장 잇는 끝이 없다
    const CORPUS = [SAMPLE.facts, "가격비교 결과 가람 2,510원, 나래 16,000원이에요.", "서울 -3도, 부산 −1도, 제주 +5도", "환율 1,350.5원. 금리 3.5%. 물가 2.1% 올랐어요", "가격은 2,510원입니다. 배송비는 3,000원이에요; 합계 5,510원",
      "어제보다 28.9원 내렸고, 오늘은 1,320원이에요", "택배 2개를 보냈고, 3개는 내일 보내요", "평점 4.5점(리뷰 1,203개), 배송 2일", `A마트 1,000원 ${"나".repeat(40)}, B마트 3,000원`, "1위 가람 WD7201 2,510원! 2위 나래 YC913 16,000원?"];
    let rows = 0;
    for (const facts of CORPUS) for (const line of resultLines(facts)) {
      const row = tableRow(line);
      if (!row) continue;
      rows += 1;
      assert.ok(/\p{L}/u.test(row.name) && row.value, `이름 · 값 둘 다: ${line}`);
      assert.ok(row.name.length <= COMPARE_LIMITS.name && row.value.length <= COMPARE_LIMITS.value, `길이 안: ${line}`);
      const core = valueCore(row.value);
      assert.ok(core.length > 0 && core.every((word) => NUMBER_START.test(word)), `값의 몸은 숫자 낱말뿐: '${row.value}' ← ${line}`);
      assert.ok(!SENTENCE_TAIL.test(core.at(-1)!), `값이 문장 잇는 끝으로 끝나지 않는다: '${row.value}'`);
      assert.equal((row.value.match(/\(/g) ?? []).length, (row.value.match(/\)/g) ?? []).length, `괄호가 닫힌다: '${row.value}'`);
    }
    assert.ok(rows >= 12, `표 줄이 실제로 여럿 나왔다(${rows})`);
  });

  await rule("G2) 그리는 쪽 — 긴 값이 이름 칸을 0 으로 밀지 못한다(값은 줄 폭의 실측 표 비율까지 · 넘치면 줄바꿈 · 값은 자르지 않는다) · 확인 화면에 실제 시험 꼴 표", () => {
    const compare = css("components/talk-compare-card.module.css");
    const share = mv("compare/row.valueMaxShare") as number;
    assert.ok(share > 0 && share < 1, "값 칸 비율은 0 과 1 사이");
    const value = block(compare, ".row .value"), key = block(compare, ".row .key"), row = block(compare, ".row");
    assert.equal(prop(value, "max-width"), `${share * 100}%`, "값 칸은 줄 폭의 실측 표 비율까지");
    assert.deepEqual(cuts(value), [], "값은 자르지 않는다(줄바꿈)");
    assert.notEqual(prop(value, "flex"), "none", "값 칸은 줄어들 수 있다(flex: none 이면 이름을 밀어낸다)");
    assert.match(prop(key, "flex") ?? "", /^1\b/, "이름 칸이 나머지를 가진다");
    assert.equal(prop(key, "min-width"), "0", "이름 칸은 … 로 줄어든다(값 칸 비율 덕에 0 까지 가지 않는다)");
    assert.equal(prop(row, "height"), null, "줄 높이를 묶지 않는다(값이 두 줄이 되면 줄이 커진다)");
    assert.ok(prop(row, "min-height"), "한 줄일 때 높이는 그대로(min-height)");
    assert.match(prop(row, "align-items") ?? "", /^(flex-start|start|baseline)$/, "줄이 커지면 이름은 첫 줄에 붙는다");
    // 확인 화면 — 실제 시험 꼴 결과 글로 엔진이 만든 표를 그린다(화면 규칙 card-readable 이 잰다)
    const fixture = code(read("app/dev/talk-cards/TalkCardsFixture.tsx"));
    assert.match(fixture, /tableCard\(\{ lines: TABLE_SAMPLE\.picked \}, TABLE_SAMPLE\.facts, "[^"]+"\)/, "확인 화면 표는 엔진(tableCard)이 본보기 결과 글로 만든 것");
    assert.match(fixture, /data-table-fixture="result"/, "확인 화면에 결과 표 자리");
  });

  await rule("J) 손님에게 넘기는 카드 — 할 일 문장은 잘리지 않는다: 카드 안내는 실측대로 한 줄, 문장 전체는 카드 다음 말풍선 · 만료되면 없음", () => {
    assert.equal(mv("doc10/4-3/hint.lines"), 1, "참고 앱 카드 안내는 한 줄(실측 표)");
    assert.equal(mv("doc10/4-3/guide.where"), "다음 말풍선", "참고 앱 할 일 안내 자리는 카드 다음 말풍선(실측 표)");
    const browserCss = css("components/agent-browser-card.module.css");
    assert.equal(prop(block(browserCss, ".line"), "white-space"), "nowrap", "카드 안내는 실측대로 한 줄(바꾸지 않는다)");
    // 다음 말풍선 — 대화의 AI 답 모양(자르는 꼴이 없다)
    const ai = block(css("app/plan/talk/talk.module.css"), ".ai");
    assert.deepEqual(cuts(ai), [], "AI 답 말풍선은 글을 자르지 않는다");
    // 부품을 실제로 그려 본다(CSS 모듈은 이름 그대로)
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const { AgentBrowserCard } = Module.createRequire(import.meta.url)("../components/agent-browser-card") as typeof import("../components/agent-browser-card");
    const LONG = "이름, 전화번호, 피자 크기(중간)를 모두 채웠어요. 화면 아래의 'Submit order' 버튼을 눌러 제출해 주세요.";
    const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(AgentBrowserCard, { title: "주문 폼 입력", emoji: "📝", line: LONG, since: Date.now() - 37_000, onOpen: () => undefined, ...props } as never));
    const live = html({ questionClassName: "ai" });
    const says = [...live.matchAll(/<p class="ai" data-agent-browser-say="">([^<]*)<\/p>/g)].map((hit) => hit[1]!.replace(/&#x27;/g, "'"));
    assert.deepEqual(says, [LONG], "할 일 문장 전체가 말풍선 하나로 — 자르지 않은 그대로");
    assert.ok(live.indexOf("data-agent-browser-say") > live.indexOf("</section>"), "말풍선은 카드 다음(카드 안이 아니다)");
    assert.ok(live.includes("data-agent-browser-line"), "카드 안 한 줄은 그대로");
    assert.ok(!html({ questionClassName: "ai", expired: true, onReopen: () => undefined }).includes("data-agent-browser-say"), "만료된 카드(할 일이 끝남)에는 말풍선이 없다");
    assert.ok(!html({}).includes("data-agent-browser-say"), "말풍선 모양을 받지 않는 곳(옛 팝업)은 그대로");
    // 대화 안 카드는 말풍선 모양을 넘긴다(승인 카드와 같은 길)
    const runCard = code(read("components/agent-run-card.tsx"));
    assert.match(runCard, /<AgentBrowserCard [^\n]*questionClassName=\{questionClassName\}/, "대화 안 브라우저 카드는 대화의 AI 답 모양을 받는다");
    const fixture = code(read("app/dev/talk-cards/TalkCardsFixture.tsx"));
    assert.match(fixture, /data-card-fixture="browser-live"><AgentBrowserCard [^\n]*questionClassName=\{styles\.ai\}/, "확인 화면의 넘겨받는 카드도 말풍선과 함께");
  });

  await rule("J2) 넘겨받기 ··· 판은 위 원(← · ? · ···)과 겹치지 않는다 — 원 아래끝 + 실측 표 틈 · 375 · 412 에서 판이 원을 가리지 않는다", () => {
    const handover = css("components/agent-handover-screen.module.css");
    const gap = mv("handover/morePanel.gapBelowButton") as number, size = mv("doc10/2-9/headButton.size") as number, side = mv("doc10/2-9/headButton.side") as number;
    const top = prop(block(handover, ".top"), "top"), menuTop = prop(block(handover, ".menu"), "top");
    const circleTop = top?.match(/^calc\(env\(safe-area-inset-top, 0px\) \+ ([\d.]+)px\)$/);
    assert.ok(circleTop, `원 줄 위끝 = 안전 영역 + n — ${top}`);
    const panel = menuTop?.match(/^calc\(env\(safe-area-inset-top, 0px\) \+ ([\d.]+)px \+ ([\d.]+)px \+ ([\d.]+)px\)$/);
    assert.ok(panel, `판 위끝 = 안전 영역 + 원 위끝 + 원 크기 + 틈 — ${menuTop}`);
    assert.equal(Number(panel![1]), Number(circleTop![1]), "판은 원 줄 위끝에서 잰다");
    assert.equal(Number(panel![2]), size, "원 크기(실측 표)만큼 내려가");
    assert.equal(Number(panel![3]), gap, "틈(실측 표)만큼 더 아래");
    const round = block(handover, ".round");
    assert.equal(prop(round, "height"), `${size}px`, "위 원 크기 = 실측 표");
    // 375 · 412 폭 — 판 상자와 세 원 상자가 하나도 겹치지 않는다(가리는 양 0)
    const menuRight = Number(prop(block(handover, ".menu"), "right")!.replace("px", "")), menuWidth = Number(prop(block(handover, ".menu"), "width")!.replace("px", ""));
    const between = Number(prop(block(handover, ".topRight"), "gap")!.replace("px", ""));
    for (const W of [375, 412]) {
      const panelBox: { left: number; right: number; top: number } = { left: W - menuRight - menuWidth, right: W - menuRight, top: Number(circleTop![1]) + size + gap };
      const circles = [{ left: side, right: side + size }, { left: W - side - size - between - size, right: W - side - size - between }, { left: W - side - size, right: W - side }];
      for (const circle of circles) {
        const across = panelBox.left < circle.right && circle.left < panelBox.right;
        assert.ok(!across || panelBox.top >= Number(circleTop![1]) + size, `${W}: 판이 원(${circle.left}..${circle.right})을 가린다`);
      }
      assert.ok(panelBox.left >= 0 && panelBox.right <= W, `${W}: 판이 화면 안`);
    }
  });

  if (failures.length) { console.log(`\ntalk-card-readable: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-card-readable: 결과 표 줄 · 넘겨받는 카드 할 일 문장 · 넘겨받기 ··· 판 규칙 4개 통과");
}
void main();
