import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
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
 * 2026-12-11 사장님 "비슷한 문제가 더 없을까?" — 같은 종류를 한 규칙으로:
 *   8) 대화가 그릴 수 있는 카드 종류(lib/talk/protocol.ts TalkCard) 모두가 /dev/talk-cards 장면을 가진다(표 data/talk/card-text.json kinds) — 장면 없는 종류는 아무도 본 적이 없었다
 *   9) 가격 비교 카드 설명 줄은 375 폭 한 줄 — '저렴한 순'까지(값이 같을 때 기준은 말풍선)
 *  10) 코드가 쓰는 카드 앞 · 뒤 한 줄(표 data/talk/card-text.json lead) — 한 문장 · 카드 제목 · 단추 · 누르는 법 없음 · 안전 약속은 남는다
 *  11) 후기 수가 있는 줄은 픽 줄도 같은 자리에 '후기 N개'
 *  12) 줄 이름 + 표 — 끝 괄호 무리 + 표가 한 줄에 서면 무리 앞에서 줄을 바꾼다
 * 3차(2026-12-11 사장님 결정 그대로 — 상태는 제목 옆 작은 표 · 제목 · 단추를 되풀이하는 문장 없음):
 *  13) 상태 표 한 곳(data/talk/card-text.json status) — 대화가 그릴 수 있는 모든 카드 종류(kinds 표의 가짜 카드 + 승인 · 사업계획서 만들기 카드)에 '상태' 이름 칸 · 상태 문장 · 되풀이 도움 문장이 없고,
 *      상태가 있는 카드는 제목 칸 안 작은 표(승인 · 전화 'OO 전' · 사업계획서 만들기 · 서류 '준비 n/m' · 끝난 일 '완료' · 끝난 브라우저 일). 빼는 것: 로그인 · 인증번호 · 결제 · 본인확인 카드의 안전 · 동의 문장
 *  14) 예약 카드 — 질문 한 문장 대신 제목 = 이름 · 작은 줄 = 언제(375 에서 두 줄이던 '‘매출 정리’ — 매주 월요일 오전 9시에 할까요?')
 *  15) 대화 밖 탭 — 모음함 · 사람 빈 상태는 제목 + 단추(설명 줄 없음) · 찾아보기 '준비 중'은 줄 끝 글자(따로 한 줄 없음)
 *  16) 사람 탭 묶음(친구 · 사람끼리 · 아이디어 · 업무 가르치기 · 일 지도)의 빈 상태 — 빈 줄은 짧은 사실 한 문장이고 단추(초대 · 연결 · 만들기)나 제목을 되풀이하는 도움 문장이 없다.
 *      빈 상태 제목(emptyTitle)이 있는 묶음은 설명 줄(emptyLine · empty.text)을 두지 않는다(빈 상태 = 제목 + 단추). 글 표를 모두 훑는다 — 새 묶음의 빈 줄도 같은 문
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 저장소 아래 폴더의 .ts 파일(시험 · 타입 선언 제외) */
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const path = `${dir}/${name}`;
    if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) yield* walk(path);
    else if (/\.ts$/.test(name) && !/\.(test|d)\.ts$/.test(name)) yield path;
  }
}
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
    for (const keep of ["로그인 정보는 이 기기에서 지우고, AI도 볼 수 없어요", "카드 정보는 결제 화면에서 직접 넣어요. AI는 볼 수 없어요", "인증번호는 보통 1분 안에 도착해요", "마음에 드는 곳이 있으면 아래 사무실 계약 신청서로 이어서 신청하실 수 있어요. 직접 보내기 전에는 아무 데도 가지 않아요.", "1년 이용료 · 5곳 · 저렴한 순", "서명본을 모음함에 넣었어요.", "가나다 카페", "후기 76개", "인증 · 제출만 직접 하시면 돼요.", "1~2분 걸려요.", "몇 분 걸려요. 여기서 계속 이야기해도 돼요.", "나머지 항목은 결제한 뒤에 만들어요.", "요청 글에서 서류를 찾지 못했어요.", "연결마다 읽기 · 쓰기와 지우기를 바로 하기 · 먼저 묻기 · 하지 않기 가운데 직접 골라 주세요."]) {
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
    // 이름 글(번호 글자 뒤) — 끝 괄호 무리 + 알약이 한 줄(TAG_LINE_EM)에 서면 무리 앞에서 줄바꿈 자리(<wbr>)를 두고 무리 통째와 알약이 한 묶음(2026-12-11 사장님이 본 375 화면 '…상수(김광택' / '세무사) [픽]' —
    // 예전 단언은 무리 안 마지막 빈칸에서 가른 모양('다라세무(이다라' / '세무사) [픽]')이었다. 무리 + 알약도 못 서는 긴 무리만 예전처럼 안에서 가른다 — 12)
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 사진 없는 줄은 이름 줄(.top) 다음이 큰 가격 줄(.priceRow) — 알약 묶음 규칙은 그대로
    assert.match(html, new RegExp(`data-talk-compare-name=""[^>]*>.*?다라세무<wbr/><span data-nobreak="" style="white-space:nowrap">\\(이다라 세무사\\) <b class="badge" data-talk-compare-pick="">${rank.PICK_TEXT.badge}</b></span></span></span><span class="priceRow"`), html.slice(html.indexOf("<ol"), html.indexOf("<ol") + 700));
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
    // 사실 줄은 되풀이 · 상태 문장 꼴이 아닐 때만(cardFactLine — 옛 기록 · 작업 서버가 만든 줄도 같은 문, 3차)
    assert.match(read("app/plan/talk/TalkCards.tsx"), /\{cardFactLine\(line\) \? <small>\{line\}<\/small> : null\}/);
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


  /*
   * 2026-12-11 사장님 "비슷한 문제가 더 없을까?" — 같은 종류의 문제를 한 규칙으로(8 ~ 12)
   */
  await rule("8) 카드 종류 표 — 대화가 그릴 수 있는 모든 종류(TalkCard kind)가 /dev/talk-cards 장면을 가진다(장면 없는 새 종류는 여기서 막힌다)", async () => {
    const { CARD_KIND_SCENES } = await import("../lib/talk/card-text");
    const protocol = read("lib/talk/protocol.ts");
    const union = protocol.slice(protocol.indexOf("export type TalkCard ="), protocol.indexOf("export type TalkCallCard"));
    const kinds = new Set([...union.matchAll(/kind: "([\w-]+)"/g)].map((match) => match[1]!));
    // 이름으로 넣은 종류(| TalkCallCard · | RestCard …) — 그 정의(같은 파일 또는 import 한 파일)의 kind 들
    const imports = new Map<string, string>();
    for (const match of protocol.matchAll(/import type \{([^}]+)\} from "([^"]+)"/g)) for (const name of match[1]!.split(",").map((part) => part.trim()).filter(Boolean)) imports.set(name, match[2]!);
    const refs = [...union.matchAll(/^\s*\|\s*([A-Z]\w+);?\s*$/gm)].map((match) => match[1]!);
    assert.ok(refs.length >= 6, `이름으로 넣은 종류 ${refs.join(", ")}`);
    for (const ref of refs) {
      const from = imports.get(ref), source = from ? read(`lib/talk/${from}.ts`) : protocol;
      const at = source.indexOf(`export type ${ref} =`);
      assert.ok(at >= 0, `${ref} 정의를 못 찾음`);
      const block = source.slice(at, source.indexOf("\nexport ", at + 1) < 0 ? undefined : source.indexOf("\nexport ", at + 1));
      const found = [...block.matchAll(/kind: "([\w-]+)"/g)].map((match) => match[1]!);
      assert.ok(found.length > 0, `${ref}: kind 없음`);
      for (const kind of found) kinds.add(kind);
    }
    assert.ok(kinds.size >= 20, `종류 ${kinds.size}`);
    const missing = [...kinds].filter((kind) => !CARD_KIND_SCENES[kind]?.length);
    assert.deepEqual(missing, [], `장면이 없는 카드 종류 — lib/talk/card-fixture-samples.json kinds 에 가짜 카드를 더하고 data/talk/card-text.json kinds 에 넣으세요: ${missing.join(", ")}`);
    assert.deepEqual(Object.keys(CARD_KIND_SCENES).filter((kind) => !kinds.has(kind)), [], "표에만 있는 종류(지운 종류)");
    const fixture = read("app/dev/talk-cards/TalkCardsFixture.tsx");
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: { key: string; card: { kind: string } }[] };
    for (const [kind, scenes] of Object.entries(CARD_KIND_SCENES)) for (const scene of scenes) {
      const [attr, value = ""] = scene.split(":");
      if (attr === "kind") { const sample = samples.kinds.find((item) => item.key === value); assert.ok(sample && sample.card.kind === kind, `${kind}: 가짜 카드 ${value}(종류 ${sample?.card.kind})`); continue; }
      assert.ok(["card", "rest", "pick", "compare", "table"].includes(attr!), `${kind}: 장면 이름 ${scene}`);
      assert.ok(value === "" ? fixture.includes(`data-${attr}-fixture=""`) : fixture.includes(`data-${attr}-fixture="${value}"`) || fixture.includes(`["${value}",`) || new RegExp(`\\b${value}: pickCase\\(`).test(fixture), `${kind}: /dev/talk-cards 에 장면 ${scene} 없음`);
    }
    assert.match(fixture, /KIND_SCENES\.map\(\(scene\) => <div key=\{scene\.key\} className=\{styles\.turn\} data-kind-fixture=\{scene\.key\}><TalkCardView /, "가짜 카드는 대화와 같은 TalkCardView 로");
    assert.match(read("scripts/ui-rules.d/card-text-plain.mjs"), /CARD_KIND_SCENES|"kinds"|TABLE\.kinds/, "화면 규칙이 표의 장면을 모두 잰다");
  });

  await rule("9) 가격 비교 카드 설명 줄은 375 폭 한 줄 — 모든 서비스 · 단위 · 곳 수 · 가지 수에서 기준 · 곳 수 · '저렴한 순'까지(값이 같을 때 기준은 말풍선)", async () => {
    const { widthEm } = await import("../lib/talk/line-breaks");
    // 375 폭 비교 카드 글 자리 288px(카드 320 − 안쪽 16 × 2) ÷ 설명 글 15px = 19.2em — 어림 폭(widthEm 은 한글을 조금 넓게 잰다)이 19em 이하
    const SUBTITLE_EM = 19;
    const units = new Set<string>();
    for (const service of PRICED_SERVICES as unknown as { unit: string; products?: { unit?: string }[] }[]) { units.add(service.unit); for (const product of service.products ?? []) if (product.unit) units.add(product.unit); }
    const max = compare.COMPARE_LIMITS.items;
    for (const unit of units) for (const [count, places, guide] of [[max, max, false], [max, 2, false], [max, 1, true], [max, 2, true]] as const) {
      const line = tools.PRICE_SAY.line(unit, count, places, guide, guide ? "" : rank.PICK_TEXT.order.price);
      assert.ok(widthEm(line) <= SUBTITLE_EM, `설명 줄이 375 폭에서 두 줄: '${line}' (${widthEm(line)}em)`);
    }
    // 후기 수가 있는 카드도 순서 말은 '저렴한 순'(예전 '저렴한 순 · 값이 같으면 후기 많은 순')
    assert.equal(rank.orderText({ ordered: true }), rank.PICK_TEXT.order.price);
    assert.doesNotMatch(read("data/providers/trusted-pick.json"), /값이 같으면 후기 많은 순/);
  });

  await rule("10) 코드가 쓰는 카드 앞 · 뒤 한 줄 — 많아야 짧은 한 문장 · 카드 제목 · 단추 · 누르는 법 없음 · 안전 약속은 한 문장으로 남는다 · 카드를 가리키는 줄은 표에서만", async () => {
    const { CARD_LEAD } = await import("../lib/talk/card-text");
    const table = JSON.parse(read("data/talk/card-text.json")) as { lead: Record<string, { text: string; cards: string[] }> };
    const code = [...walk("lib")].map((file) => read(file)).join("\n");
    for (const [key, row] of Object.entries(table.lead)) {
      const text = row.text;
      assert.equal(CARD_LEAD[key as keyof typeof CARD_LEAD], text, key);
      assert.ok(code.includes(`CARD_LEAD.${key}`), `${key}: 쓰는 곳 없음`);
      if (!text) continue;
      assert.ok((text.match(/[.?!](\s|$)/g) ?? []).length <= 1 && text.length <= 30, `${key}: 한 문장 · 30자 안 '${text}'`);
      assert.ok(!/\[|누르면|눌러|카드에서|신청서로/.test(text), `${key}: 단추 · 누르는 법 '${text}'`);
      assert.equal(cardHelperLine(text), "", `${key}: 되풀이 도움 문장 '${text}'`);
      for (const title of row.cards) assert.ok(!text.includes(title), `${key}: 카드 제목 · 단추 '${title}'를 되풀이 '${text}'`);
    }
    // 안전 약속은 그대로 한 문장(로그인 · 신청)
    assert.equal(CARD_LEAD.login, "비밀번호는 저에게 오지 않아요.");
    assert.equal(CARD_LEAD.apply, "직접 보내기 전에는 아무 데도 가지 않아요.");
    // 카드를 가리키거나 단추를 말하는 줄을 코드에 글로 바로 쓰지 않는다 — 표(data/talk/card-text.json lead)를 거친다
    for (const file of walk("lib")) {
      for (const match of read(file).matchAll(/say\.push\(\s*(["'`])((?:\\.|(?!\1).)*)\1/g)) {
        assert.ok(!/카드|\[|아래|누르면|눌러/.test(match[2]!), `${file}: 카드를 가리키는 줄은 표에서 — '${match[2]!.slice(0, 40)}'`);
      }
    }
    const applyCopy = await import("../lib/apply/copy");
    for (const line of [...Object.values(applyCopy.APPLY_SAY), ...Object.values(applyCopy.APPLY_AFTER_COMPARE)]) assert.equal(line, CARD_LEAD.apply);
  });

  await rule("11) 후기 수 — 후기 수가 있는 줄은 픽 줄도 같은 자리에 '후기 N개'(카드 · 모두 보기)", () => {
    const req = Module.createRequire(import.meta.url);
    const { TalkCompareCard } = req("../components/talk-compare-card") as typeof import("../components/talk-compare-card");
    const tax = PRICED_SERVICES.find((service) => service.id === "tax")!;
    const rows = [{ name: "가나세무회계(김가나 세무사)", price: "월 77,000원", url: at("a-tax.example.kr", "1"), reviews: 1204 }, { name: "다라세무(이다라 세무사)", price: "월 88,000원", url: at("b-tax.example.kr", "2"), reviews: 76 }, { name: "마바세무(박마바 세무사)", price: "월 99,000원", url: at("c-tax.example.kr", "3") }];
    const card = tools.priceCompareCard(tax, "세무 기장료", "서울 강남구", rows, "r")!;
    assert.ok(card.compare.items[0]!.pick && card.compare.items[0]!.reviews === 1204, "픽 줄에도 후기 수 자료");
    const html = renderToStaticMarkup(createElement(TalkCompareCard, { compare: card.compare }));
    const shown = [...html.matchAll(/data-talk-compare-reviews="">([^<]+)</g)].map((match) => match[1]);
    assert.deepEqual(shown, ["후기 1,204개", "후기 76개"], "후기 수가 있는 줄마다(픽 줄 포함) 같은 자리");
    for (const file of ["components/talk-compare-card.tsx", "components/talk-compare-all.tsx"]) assert.doesNotMatch(read(file), /item\.reviews !== undefined && !item\.pick/, `${file}: 픽 줄만 후기 수를 숨기지 않는다`);
  });

  await rule("12) 줄 이름 + 표 — 끝 괄호 무리 + 표가 한 줄에 서면 무리 앞에서 줄을 바꾼다(무리 안에서 가르지 않는다) · 못 서는 긴 무리만 안에서", async () => {
    const lines = await import("../lib/talk/line-breaks");
    const strip = (text: string) => text.replace(/⁠/g, "").replace(/ /g, " ");
    for (const [name, head, group] of [["세무회계 가나(김가나 세무사)", "세무회계 가나", "(김가나 세무사)"], ["다라세무 (이다라 세무사)", "다라세무 ", "(이다라 세무사)"], ["마바세무회계(이마바 세무사)", "마바세무회계", "(이마바 세무사)"]] as const) {
      const out = lines.tagTailRuns(name);
      assert.equal(strip(out.tail ?? ""), group, `${name}: 끝 묶음은 괄호 무리 통째`);
      assert.equal(strip(out.runs.map((run) => run.text).join("")), head, `${name}: 앞은 무리 앞까지`);
      const last = out.runs.at(-1)!;
      assert.ok(last.gap || last.wbr, `${name}: 무리 앞은 줄바꿈 자리(사이 빈칸 · wbr)`);
      assert.ok(lines.widthEm(out.tail!) + lines.PICK_BADGE_EM <= lines.TAG_LINE_EM, `${name}: 무리 + 표가 한 줄 폭 안`);
    }
    // 무리 + 표가 한 줄 폭을 넘는 긴 무리는 예전처럼 무리 안 마지막 빈칸에서(표만 홀로 서지 않게)
    const long = lines.tagTailRuns("가나세무회계(김가나 세무사 사무소 강남 본점)");
    assert.ok(long.tail !== null && !strip(long.tail).startsWith("("), `긴 무리는 안에서: ${long.tail}`);
    // 그린 모양 — 무리 앞 <wbr> + 무리 · 표 한 묶음
    const { boundTextWithTag } = await import("../components/bound-text");
    const html = renderToStaticMarkup(createElement("span", null, boundTextWithTag("마바세무회계(이마바 세무사)", createElement("b", { "data-talk-compare-pick": "" }, "픽"))));
    assert.match(html.replace(/⁠/g, ""), /마바세무회계<\/span><wbr\/><span data-nobreak="" style="white-space:nowrap">\(이마바 ?세무사\) <b data-talk-compare-pick="">픽<\/b><\/span>/, html);
  });

  /*
   * 3차(2026-12-11 사장님 결정 — 상태는 제목 옆 작은 표 · 제목 · 단추를 되풀이하는 문장 없음) — 13 ~ 15
   */
  await rule("13) 상태 표 한 곳 — 모든 카드 종류에 '상태' 이름 칸 · 상태 문장 · 되풀이 문장이 없고, 상태는 제목 칸 안 작은 표", async () => {
    const text = await import("../lib/talk/card-text");
    const { REQUIREMENT_LABEL } = await import("../lib/documents/card");
    const req = Module.createRequire(import.meta.url);
    const { TalkCardView } = req("../app/plan/talk/TalkCards") as typeof import("../app/plan/talk/TalkCards");
    const { AgentApprovalCard } = req("../components/agent-approval-card") as typeof import("../components/agent-approval-card");
    const noop = () => undefined;
    const tagsOf = (html: string) => [...html.matchAll(/data-card-tag="([^"]*)"[^>]*>([^<]+)</g)].map((match) => match[2]!);
    // 표 글은 짧은 말(문장 아님 · 10자 안)
    for (const [kind, rows] of Object.entries(text.CARD_STATUS)) for (const [state, tag] of Object.entries(rows as Record<string, string>)) {
      const shown = tag.replace(/\{verb\}/g, "보내기").replace(/\{\w+\}/g, "10");
      assert.ok(shown && shown.length <= 10 && !/[.。!?]$|요$/.test(shown), `${kind}.${state}: 표 글은 짧은 말 '${shown}'`);
    }
    assert.equal(text.DOCUMENT_OFFICIAL_LABEL, REQUIREMENT_LABEL.official, "서류 표의 '공무원 확인' 이름이 lib/documents/card.ts 와 같다");
    // 그린 카드 하나를 본다 — '상태' 이름 칸 없음 · 글 줄마다 되풀이 · 상태 문장 꼴 아님(로그인 · 인증번호 · 결제 · 본인확인 카드의 안전 · 동의 문장은 이 표에 없는 꼴이라 그대로)
    const plainCard = (html: string, where: string) => {
      assert.doesNotMatch(html, /<dt[^>]*>\s*상태\s*<\/dt>/, `${where}: '상태' 이름 칸`);
      // 표 안 글은 표(상태 그 자체)라 보지 않는다 — 표 밖의 글 줄만
      for (const line of plain(html).replace(/<(b|small)[^>]*data-card-tag[^>]*>[^<]*<\/(b|small)>/g, "").replace(/<[^>]+>/g, "\n").split("\n")) assert.equal(cardHelperLine(line), "", `${where}: 글 줄 '${line.trim()}'`);
    };
    // 승인 카드 — 답하기 전 'OO 전'(표의 동사) · '누르기 전'(사이트 단추 이름), 답한 뒤 표 없음(단추 ✓). 전화 카드도 같은 부품(lib/talk/call-card.ts — 동사 '걸기')
    const approvalHtml = (verb: string, chosen?: "approve" | "decline") => renderToStaticMarkup(createElement(AgentApprovalCard, { view: { title: "예약 문의 보내기", pairs: [{ name: "인원", value: "2명" }], verb, question: "보낼까요?" }, ...(chosen ? { chosen } : {}) }));
    for (const [verb, tag] of [["보내기", "보내기 전"], ["제출", "제출 전"], ["걸기", text.CARD_STATUS.call.waiting], ["카트에 넣기", text.CARD_STATUS.approval.button]] as const) {
      const html = approvalHtml(verb);
      plainCard(html, `승인 카드(${verb})`);
      assert.deepEqual(tagsOf(html), [tag], `승인 카드(${verb}) 표`);
      assert.match(html, /data-card-title=""[^>]*>[\s\S]*data-card-tag=/, `승인 카드(${verb}): 표는 제목 칸 안`);
    }
    for (const chosen of ["approve", "decline"] as const) { const html = approvalHtml("보내기", chosen); plainCard(html, `답한 승인 카드(${chosen})`); assert.deepEqual(tagsOf(html), [], `답한 승인 카드(${chosen}): 표 없음(단추 ✓)`); }
    const { callApprovalView } = await import("../lib/talk/call-card");
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: { key: string; card: Record<string, unknown>; live?: boolean }[] };
    const callSample = samples.kinds.find((item) => item.key === "call-ask")!.card;
    assert.equal(callApprovalView(callSample as never).verb, "걸기", "전화 카드 동사");
    // 종류 표의 가짜 카드 모두(대화와 같은 TalkCardView) — 상태가 있는 카드는 표, 모두 '상태' 칸 · 되풀이 줄 없음
    const want: Record<string, string[]> = { "documents-live": ["준비 1/3"], "task-done": [text.CARD_STATUS.task.done], "call-ask": [text.CARD_STATUS.call.waiting] };
    let drawn = 0;
    for (const item of samples.kinds) {
      const html = renderToStaticMarkup(createElement(TalkCardView, { card: item.card, live: item.live ?? true, hasPlan: false, onOpen: noop, onPlanReady: noop, onWork: noop, onSay: noop, onLine: noop, onApproved: noop, onKept: noop, onCall: noop } as never));
      if (!html) continue;
      drawn++;
      plainCard(html, item.key);
      if (want[item.key]) assert.deepEqual(tagsOf(html), want[item.key], `${item.key} 표`);
    }
    assert.ok(drawn >= 14, `그린 가짜 카드 ${drawn}`);
    // 사업계획서 만들기 카드 — '만들기 전' 표 · '상태' 칸 없음
    // (앱 라우터가 있어야 그려지는 카드라 소스로 — 화면은 scripts/ui-rules.d/card-text-plain.mjs 와 ui-rules-talk-card-parts.mjs 가 잰다)
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /<CardTitle title=\{`\$\{card\.title\} 만들기`\} tag=\{CARD_STATUS\["confirm-plan"\]\[state\.step\]\} state=\{state\.step\} \/>/, "사업계획서 만들기: 단계마다 제목 옆 표");
    for (const literal of cards.matchAll(/set\(\{ step: "\w+", line: "([^"]*)" \}\)|line: card\.optional \? PLAN_OFFER : "([^"]*)"/g)) assert.equal(cardHelperLine(literal[1] ?? literal[2] ?? ""), "", `사업계획서 만들기 사실 줄 '${literal[1] ?? literal[2]}'`);
    assert.deepEqual(Object.keys(text.CARD_STATUS["confirm-plan"]).sort(), ["declined", "direction", "failed", "idle", "limit", "login", "started", "starting"], "단계 모두 표가 있다(결제 단계는 없다 — 2026-12-27 무료)");
    // 서류 표 — 서류 표 체크리스트(task)면 있어요 수 / 공무원 확인을 뺀 수, 서류가 없으면 표 없음(수는 한 곳 documentsCount — scripts/rule-doc-card-count.test.ts)
    const { WORK_SOURCE_LABEL } = await import("../lib/work/types");
    assert.equal(text.documentsTag({ ready: 0, total: 3, task: "t", rows: [{ source: WORK_SOURCE_LABEL.make, status: "customer" }, { source: WORK_SOURCE_LABEL.issue, status: "customer", has: true }, { source: WORK_SOURCE_LABEL.check, status: "customer" }] }), "준비 1/2");
    assert.equal(text.documentsTag({ ready: 0, total: 0, rows: [] }), "");
    // 카드 그림에서 예전 상태 줄 길이 끊겼다 — 승인 카드가 상태 쌍을 그리지 않는다(lib/agent 의 approvalStatusPair 는 기록 · 시험용으로 남는다)
    for (const file of ["components/agent-approval-card.tsx", "app/plan/talk/TalkCards.tsx", "app/plan/talk/TalkCall.tsx", "app/plan/talk/TalkOutbound.tsx"]) assert.doesNotMatch(read(file), /approvalStatusPair|<dt>상태<\/dt>/, file);
  });

  await rule("14) 예약 카드 — 질문 한 문장 대신 제목 = 이름 · 작은 줄 = 언제 · 답한 카드 머리도 같은 두 마디", async () => {
    const req = Module.createRequire(import.meta.url);
    const { TalkScheduleCard, scheduleKeptLine } = req("../app/plan/talk/TalkScheduleCard") as typeof import("../app/plan/talk/TalkScheduleCard");
    const samples = JSON.parse(read("lib/talk/card-fixture-samples.json")) as { kinds: { key: string; card: { title: string; line: string; question: string } }[] };
    const card = samples.kinds.find((item) => item.key === "schedule-ask")!.card;
    const html = plain(renderToStaticMarkup(createElement(TalkScheduleCard, { card: card as never, onKept: () => undefined })));
    // 때는 집중 값 굵은 조각(<b data-key-value="when"> — 2026-12-12 scripts/rule-key-values.test.ts) 안의 같은 글
    assert.match(html.replace(/<b [^>]*data-key-value="when"[^>]*>([^<]*)<\/b>/g, "$1"), /data-choice-head=""><strong[^>]*>매출 정리<\/strong><small[^>]*>매주 월요일 오전 9시<\/small>/, html.slice(0, 300));
    assert.ok(!html.includes(card.question) && !html.includes("할까요?"), "질문 문장 없음");
    assert.equal(scheduleKeptLine(card), "매출 정리 · 매주 월요일 오전 9시");
    assert.match(read("app/plan/talk/TalkScheduleCard.tsx"), /question: scheduleKeptLine\(card\)/, "답한 카드 머리");
  });

  await rule("15) 대화 밖 탭 — 빈 상태는 제목 + 단추(설명 줄 없음) · 찾아보기 '준비 중'은 줄 끝 글자(배지 · 따로 한 줄 없음)", () => {
    const noComments = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const files = noComments(read("app/plan/files/Files.tsx")), people = read("app/plan/people/People.tsx"), explore = read("app/plan/explore/Explore.tsx");
    assert.doesNotMatch(files, /data-files-empty-text|여기에\s*모여요/, "모음함 빈 상태 설명 줄");
    assert.doesNotMatch(people.replace(/\{\/\*[\s\S]*?\*\/\}/g, ""), /className=\{styles\.emptyText\}|이어받을 수 있어요/, "사람 빈 상태 설명 줄");
    assert.doesNotMatch(explore, /data-explore-tools|styles\.meta|<StatusBadge/, "찾아보기 줄: 종류 · 준비 중이 따로 한 줄");
    // 2026-12-25 새 모양: 쓰는 도구(문서 · 브라우저)는 줄에서 빼고 시트에만. '준비 중'은 › 자리에 글자로 — 줄 수를 늘리지 않는다
    assert.match(explore, /data-explore-title="">\{task\.title\}<\/strong>/, "제목은 제목만"); assert.match(explore, /<\/div>\s*\{href \? <ChevronRight[^\n]*data-explore-soon=""/, "준비 중 = 글 칸 밖, 줄 끝");
    assert.match(read("app/plan/explore/ExploreSheet.tsx"), /EXPLORE_TOOLS\[tool\]\.label/, "쓰는 도구는 시트에서 읽는다");
    assert.ok(existsSync(new URL("./ui-rules.d/tab-text-plain.mjs", import.meta.url)), "화면 규칙(375 · 320) 파일");
  });

  await rule("16) 사람 탭 묶음 빈 상태 — 짧은 사실 한 문장 · 단추 · 제목을 되풀이하는 도움 문장 없음 · 제목이 있으면 설명 줄 없음", () => {
    // 사람 탭 묶음의 글 표(화면 .tsx 는 한국어를 적지 않고 이 표를 읽는다) — 폴더째 훑어 새 표 · 새 묶음도 같은 문을 지나게
    const sources = [...walk("lib/people"), ...walk("lib/staff-map"), ...walk("lib/staff-learn"), "lib/social/actions.ts"];
    const empties: { where: string; key: string; text: string }[] = [];
    for (const path of sources) for (const match of read(path).matchAll(/\b(empty\w*|none)\s*:\s*"([^"]+)"/g)) empties.push({ where: path, key: match[1]!, text: match[2]! });
    for (const match of read("lib/i18n/messages/ko.ts").matchAll(/"((?:learn|people|friends|staff)[\w.]*\.(?:empty|none)[\w.]*)"\s*:\s*"([^"]+)"/g)) empties.push({ where: "ko.ts", key: match[1]!, text: match[2]! });
    assert.ok(empties.length >= 6, `사람 탭 빈 글을 ${empties.length}개만 찾음`);
    const titled = new Set(empties.filter((row) => /emptyTitle$|empty\.title$/.test(row.key)).map((row) => row.where));
    for (const { where, key, text } of empties) {
      if (/[Tt]itle$/.test(key)) continue;
      assert.ok(!(/emptyLine$|emptyText$|empty\.text$/.test(key) && titled.has(where)), `${where} ${key}: 빈 상태 제목이 있는데 설명 줄 '${text}'`);
      assert.equal(cardHelperLine(text), "", `${where} ${key}: 되풀이 도움 문장 '${text}'`);
      assert.ok(text.split(/(?<=[.!?。])\s+/).filter(Boolean).length === 1, `${where} ${key}: 빈 줄은 한 문장 '${text}'`);
    }
    // 화면 쪽 — 사람 탭 화면이 빈 상태 설명 줄을 그리지 않는다(표에서 지운 열쇠를 다시 부르지 않게)
    const screens = ["app/plan/people/FriendsSection.tsx", "app/plan/people/work-map/WorkMap.tsx", "app/plan/people/learn/Learn.tsx", "app/plan/people/PeopleIdeas.tsx"];
    for (const path of screens) assert.doesNotMatch(read(path).replace(/\{\/\*[\s\S]*?\*\/\}/g, ""), /\.emptyLine\b|empty\.text"/, `${path}: 빈 상태 설명 줄`);
    assert.ok(cardHelperLine("초대 링크를 보내 보세요."), "단추를 되풀이하는 권유 문장은 표가 잡는다");
  });

  if (failed) { console.log(`\nrule-card-text-plain: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-card-text-plain: 카드 글 규칙 16개 통과");
}
void main();
