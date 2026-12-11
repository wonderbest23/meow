import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 규칙: 대화 카드 글은 제목 · 칸 · 단추 · 새 사실만 — 카드의 제목 · 칸 · 단추가 이미 말하는 것을 되풀이하는 도움 문장이 없고, 상태 · 종류는 제목(줄 이름) 옆 작은 표.
 * 2026-12-11 사장님(가격 비교 카드를 보고): "믿을수있는픽 이게 옆에 그냥 카테고리 하나로 제목 옆에 표시되고 쓸데없는 문구는 없어졌으면" · 다른 카드도 "비슷하게 문제가 있을 것 같은데" · "가독성이 떨어지잖아"
 * 글 꼴은 data/talk/card-text.json 한 곳(lib/talk/card-text.ts cardHelperLine). 화면 쪽은 scripts/ui-rules.d/card-text-plain.mjs 가 /dev/talk-cards 의 모든 카드를 잰다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 글 꼴 표가 2026-12-11 까지 카드에 있던 되풀이 문장을 모두 잡고, 남겨야 할 안전 · 사실 문장은 잡지 않는다
 *   2) 가격 비교 카드(모든 서비스) — 설명 줄은 기준 · 곳 수 · 순서만(누르는 법 없음) · 작업 서버 · 옛 기록의 줄도 같은 문(cleanCompare)이 되풀이 마디를 뺀다
 *   3) 비교 카드 그림 — 'n개 항목' 줄 없음 · 픽 알약은 줄 이름 칸 안 이름 끝 낱말 뒤(한 묶음) · 이유 글은 카드에 없고 말풍선(pickSentence) · AI 자료(report.ts)에 있다
 *   4) 모두 보기 — 머리에 'n개 항목' 없음 · 카드와 같은 PickName 부품
 *   5) 신청 카드 — '대화에서 들은 내용을 채워 뒀어요. 확인만 해 주세요.' 줄 없음(자료 · 화면 글 · 다섯 말 모두) · 안전 약속('직접 보내기 전에는 아무 데도 가지 않아요')은 대화 글에 한 번 남는다
 *   6) 결과 카드 — 이미 있는 계획서 카드에 '만들어 둔 계획서가 있어요.' 없음(빈 줄은 그리지 않는다) · 다른 결과 카드의 사실 줄은 그대로
 *   7) 서명 요청 카드 — 상태는 제목 옆 작은 표(data-sign-tag) · 상태 문장 줄 없음 · 서명 끝이면 사실 한 줄('서명본을 모음함에 넣었어요.')만
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const plain = (html: string) => html.replace(/<[^>]*data-nobreak[^>]*>([^<]*)<\/span>/g, "$1").replace(/⁠/g, "").replace(/ /g, " ");

async function main() {
  const { cardHelperLine, CARD_HELPERS } = await import("../lib/talk/card-text");
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const rank = await import("../lib/providers/rank");
  const compare = await import("../lib/talk/compare");
  const at = (host: string, path = "") => `https://${host}/${path}`;

  await rule("1) 글 꼴 표 — 예전 되풀이 문장은 모두 잡고, 안전 · 사실 문장은 잡지 않는다", () => {
    assert.ok(CARD_HELPERS.length >= 5);
    for (const helper of CARD_HELPERS) for (const example of helper.examples) assert.ok(cardHelperLine(example), `잡아야 함: ${example}`);
    for (const keep of ["로그인 정보는 이 기기에서 지우고, AI도 볼 수 없어요", "카드 정보는 결제 화면에서 직접 넣어요. AI는 볼 수 없어요", "인증번호는 보통 1분 안에 도착해요", "보내기 전 대기 중 (아직 보내지 않았어요)",
      "마음에 드는 곳이 있으면 아래 사무실 계약 신청서로 이어서 신청하실 수 있어요. 직접 보내기 전에는 아무 데도 가지 않아요.", "1년 이용료 · 5곳 · 저렴한 순", "서명본을 모음함에 넣었어요.", "디자인까지 바꿀 수 있어요.", "후기 76개"]) {
      assert.equal(cardHelperLine(keep), "", `남겨야 함: ${keep}`);
    }
  });

  await rule("2) 가격 비교 카드 설명 줄 — 기준 · 곳 수 · 순서만, 되풀이 마디는 cleanCompare 가 뺀다", () => {
    for (const service of PRICED_SERVICES) {
      const card = tools.priceCompareCard(service, service.label, "", [{ name: "가", price: "30,000원", url: at("a.kr") }, { name: "나", price: "40,000원", url: at("b.kr") }], "c")!;
      for (const part of card.compare.line.split(" · ")) assert.equal(cardHelperLine(part), "", `${service.id}: 설명 줄 마디 '${part}'`);
      assert.ok(card.compare.line.length > 0, service.id);
    }
    const old = compare.cleanCompare({ title: "t", line: "1년 이용료 · 5곳 · 저렴한 순 · 누르면 출처 페이지로 가요", items: [{ name: "a", url: at("a.kr"), sub: "1원" }] })!;
    assert.equal(old.line, "1년 이용료 · 5곳 · 저렴한 순", "옛 기록 · 작업 서버의 줄도 같은 문");
  });

  await rule("3) 비교 카드 그림 — 'n개 항목' 없음 · 픽 알약은 이름 끝 낱말과 한 묶음 · 이유는 말풍선과 AI 자료에만", () => {
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const req = Module.createRequire(import.meta.url);
    const { TalkCompareCard } = req("../components/talk-compare-card") as typeof import("../components/talk-compare-card");
    const rows = [{ name: "가나세무회계(김가나 세무사)", price: "월 99,000원", url: at("a-tax.example.kr", "1"), reviews: 3 }, { name: "다라세무(이다라 세무사)", price: "월 77,000원", url: at("b-tax.example.kr", "2"), reviews: 12 }];
    const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
    const card = tools.priceCompareCard(tax, "세무 기장료", "서울 강남구", rows, "t")!;
    const reason = card.compare.items[0]!.pick!;
    assert.ok(reason, "픽이 있는 줄");
    const html = plain(renderToStaticMarkup(createElement(TalkCompareCard, { compare: card.compare })));
    assert.ok(!/개 항목/.test(html), "'n개 항목' 줄 없음");
    assert.ok(!html.includes(reason), `카드에 픽 이유 글 없음: ${reason}`);
    // 알약은 줄 이름 칸 안, 이름 글 다음(이름 칸이 알약으로 끝난다) — 따로 한 줄(span)이 아니다
    // 이름 글(번호 글자 뒤) — 끝 괄호 무리 + 알약이 넓으면 무리의 마지막 빈칸에서 갈라 끝 낱말과 알약이 한 묶음(알약만 홀로 줄을 차지하지 않게)
    assert.match(html, new RegExp(`data-talk-compare-name=""[^>]*>.*?다라세무\\(이다라(?:<[^>]+>|\\s)*<span data-nobreak="" style="white-space:nowrap">세무사\\) <b class="badge" data-talk-compare-pick="">${rank.PICK_TEXT.badge}</b></span></span><span class="sub"`), html.slice(html.indexOf("<ol"), html.indexOf("<ol") + 700));
    const raw = renderToStaticMarkup(createElement(TalkCompareCard, { compare: card.compare }));
    // 끝 묶음이 짧으면 알약과 줄이 안 바뀌는 한 묶음(브랜드 줄 '… · 지점 3곳'), 넓으면 무리의 마지막 빈칸에서 갈라 끝 낱말과 — 어느 쪽이든 알약은 이름 칸의 마지막
    const brandHtml = renderToStaticMarkup(createElement(TalkCompareCard, { compare: { ...card.compare, items: [{ ...card.compare.items[0]!, name: "코워크시티 · 지점 3곳" }, ...card.compare.items.slice(1)] } }));
    assert.match(brandHtml, /<span data-nobreak="" style="white-space:nowrap">[^<]*3곳 <b class="badge" data-talk-compare-pick="">/, "알약은 이름 끝 낱말과 줄이 안 바뀌는 한 묶음");
    assert.doesNotMatch(raw, /<span data-gap="" style="white-space:normal"> <\/span><b class="badge"/, "알약은 사이 빈칸 뒤 홀로 서지 않는다(끝 낱말과 한 묶음)");
    for (const text of raw.replace(/<[^>]+>/g, "\n").split("\n")) assert.equal(cardHelperLine(text), "", `카드 글 '${text}'`);
    // 까닭은 카드 다음 말풍선 · AI 에게 주는 자료에 남는다
    const ranked = rank.rankRows(rows.map((row) => ({ ...row, unit: "월 기장료", count: "places" as const })), "월 기장료");
    assert.match(rank.pickSentence(ranked), /가장 저렴한 곳은 월 77,000원인 다라세무/);
    assert.match(read("lib/talk/report.ts"), /and why \(\$\{card\.compare\.items\[0\]\.pick\}\)/, "AI 자료에 이유");
  });

  await rule("4) 모두 보기 — 머리에 'n개 항목' 없음 · 카드와 같은 PickName", () => {
    const all = read("components/talk-compare-all.tsx");
    assert.doesNotMatch(all, /data-talk-compare-all-count|COMPARE_ALL_TEXT\.count|\}개 항목/);
    assert.match(all, /<PickName lead=\{COMPARE_KEYCAPS\[index\]\} name=\{item\.name\} pick=\{Boolean\(item\.pick\)\} badge=\{styles\.badge\} \/>/);
    assert.equal("count" in compare.COMPARE_ALL_TEXT, false);
  });

  await rule("5) 신청 카드 — 되풀이 줄 없음 · 안전 약속은 대화 글에 한 번", async () => {
    const { applyCard } = await import("../lib/apply/card");
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    const card = applyCard("fixture-apply-1", "office", { region: "서울 성수동" });
    assert.equal(card.line, "", "카드 자료의 한 줄 글은 빈 글(저장 모양만 — 화면에 그리지 않는다)");
    assert.equal(cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: 1, cards: [card] }])[0]?.cards?.[0]?.kind, "apply", "빈 한 줄 글 카드도 저장 · 불러오기를 지난다");
    assert.doesNotMatch(read("app/plan/talk/TalkApply.tsx"), /apply\.card\.line|data-apply-line/);
    for (const lang of ["ko", "en", "ja", "vi", "zh"]) assert.doesNotMatch(read(`lib/i18n/messages/${lang}.ts`), /"apply\.card\.line"/, lang);
    const { APPLY_AFTER_COMPARE } = await import("../lib/apply/copy");
    for (const line of Object.values(APPLY_AFTER_COMPARE)) assert.equal(line.match(/직접 보내기 전에는 아무 데도 가지 않아요/g)?.length, 1, `안전 약속 한 번: ${line}`);
  });

  await rule("6) 결과 카드 — 이미 있는 계획서 카드의 되풀이 줄 없음 · 빈 줄은 그리지 않는다", () => {
    for (const file of ["lib/talk/tools.ts", "lib/talk/plan-optional.ts", "app/plan/talk/TalkCards.tsx"]) assert.doesNotMatch(read(file).replace(/\/\*[\s\S]*?\*\//g, ""), /"만들어 둔 계획서가 있어요\."/, file);
    assert.match(read("app/plan/talk/TalkCards.tsx"), /\{line \? <small>\{line\}<\/small> : null\}/);
    for (const literal of read("lib/talk/plan-optional.ts").matchAll(/resultCard\("\w+", [^,]+, "([^"]*)"/g)) assert.equal(cardHelperLine(literal[1]!), "", literal[1]);
  });

  await rule("7) 서명 요청 카드 — 상태는 제목 옆 작은 표 · 상태 문장 줄 없음", async () => {
    const view = read("app/plan/talk/TalkOwnSign.tsx");
    assert.match(view, /<span className=\{approval\.title\}>\{tag \? boundTextWithTag\(card\.title, <b className=\{own\.tag\} data-sign-tag=\{state \?\? ""\}>\{tag\}<\/b>\) : card\.title\}<\/span>/, "표는 제목 칸 안, 제목 뒤(픽 알약과 같은 부품)");
    // 같은 부품의 그림 — 표는 제목 끝 낱말과 줄이 안 바뀌는 한 묶음(표만 홀로 다음 줄에 서지 않는다)
    const { boundTextWithTag } = await import("../components/bound-text");
    const html = renderToStaticMarkup(createElement("span", null, boundTextWithTag("서명 요청", createElement("b", { "data-sign-tag": "waiting" }, "서명 기다리는 중"))));
    assert.match(html, /<span data-nobreak="" style="white-space:nowrap">서명\u00a0요청 <b data-sign-tag="waiting">서명 기다리는 중<\/b><\/span>/, html);
    assert.match(view, /const status = state === "signed" \? tr\("integ\.linkSignedLine"\) : "";/, "문장 줄은 서명 끝의 사실 한 줄만");
    const ko: Record<string, string> = (await import("../lib/i18n/messages/ko")).ko;
    for (const key of ["integ.linkWaiting", "integ.linkOpened", "integ.linkSigned", "integ.linkDeclinedLine", "integ.linkCanceledTag"]) {
      const text = ko[key] ?? "";
      assert.ok(text && !/[.。]$/.test(text) && text.length <= 16, `표 글은 짧은 말(문장 아님): ${key} '${text}'`);
    }
    assert.equal(ko["integ.linkSignedLine"], "서명본을 모음함에 넣었어요.");
  });

  if (failed) { console.log(`\nrule-card-text-plain: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-card-text-plain: 카드 글 규칙 7개 통과");
}
void main();
