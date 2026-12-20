import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 모든 답에서 번호 목록 줄('1. ' · '2. ' …)이 다른 글 뒤에 같은 줄로 붙어 있으면 코드가 제 줄로 옮긴다(손님 글이 되는 한 곳 customerText — lib/talk/list-items.ts).
 *   옮기는 것: 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자가 아님) 뒤 빈칸 다음의 '1. ', 그리고 1부터 이어지는 번호(1 → 2 → 3)가 둘 이상인 목록만.
 *   옮기지 않는 것: 문장 안의 '제1. ' · 소수(3.5배) · 날짜(2026. 12. 10.) · '제36조 제1항' · 번호가 하나뿐인 글 · 1로 시작하지 않는 번호 · 이미 제 줄인 목록(같은 글을 다시 넣어도 같다).
 * 2026-12-10 점검 11차 2: "…하시는군요. 1. 어디에서 팔 생각이세요? (…) 2. 가방은 …" — 첫 질문이 되짚기 문장 뒤에 붙어 한 덩어리 말풍선이 됐고, 가벼운 질문 모양도 안 잡혔다.
 * 칸(실제 AI 0): 11차 2 글 그대로 · 붙은 자리(문장 끝 . ? ! : ) × 번호 수(2 · 3) · 부정 칸
 *
 * 규칙 2(2026-12-20 월 돌아보기 답 '3. 한 번에 큰 매출이 생겨요.' — 항목 머리('단체 주문 …: …')가 이름째 빠지고 조각이 남았다): 손님 글에서 문장을 덜 때 목록 항목은 걸린 문장만 덜고(머리여도),
 *   머리 앞의 항목 이름은 남은 첫 문장 앞에 남긴다 · 문장이 다 빠진 항목만 덜고 하위 항목이 그 자리를 잇는다 · 번호나 표시만 남기지 않는다 · 번호 줄을 덜면 뒤 번호를 당겨 번호가 비지 않는다 · 문장 나누기와 목록 꼴은 한 곳(lib/talk/sentences.ts).
 *   5) 거름 × 목록 표시(1. · 1) · - · • · 들여쓴 -) × 모양(제 줄 · 이름: 부제: 설명 · 한 줄에 붙은 목록) × 걸리는 문장 자리(항목 첫 · 가운데 · 끝 · 항목 전부 · 목록 앞 글) × 항목 수(2 · 3 · 5)
 *      — 성질로 본다(손으로 적은 기대값 없음): ① 남은 목록 줄 본문 = 들어간 항목 본문에서 걸린 문장만 뺀 것(머리여도 · 안의 사정 거름은 그 문장만 표의 사실 한 줄로) ①' 남은 문장이 있는 항목은 남는다 ② 표시만 남은 줄 없음 ③ 번호는 1부터 빈 데 없이
 *      (기대 바꿈 2026-12-20 PR #961 대조: 옛 ① '걸리면 항목째'는 멀쩡한 서류 이름 · 금액까지 지웠다 — 걸린 문장만으로 좁힘(1 · 5 · 6 · 7차), 표시만 남은 줄 · 빈 번호 검사는 그대로)
 *        ④ 목록 아닌 줄은 들어간 문장만 ⑤ 두 번 돌려도 같다 ⑥ 걸리는 문장이 없으면 같은 글
 *   6) 끝에서 끝까지 — 가짜 AI 엔진 확정 답과 말풍선(talkBubbles)도 ①~③
 *   7) 빠짐없음 — lib/talk · lib/integrations/sign-follow.ts · lib/facts 에 문장 끝 나누기 · 목록 꼴 정규식은 lib/talk/sentences.ts 한 곳에만
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const ROUND11 = "중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요. 1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송) 2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)";
const ROUND11_OUT = "중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요.\n1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송)\n2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)";
const NEGATIVE = [
  "법 제1. 조항을 보면 알 수 있어요.",
  "매출이 3.5배 늘었어요. 2. 5배가 아니라요.",
  "기준일은 2026. 12. 10. 이에요. 1. 일 단위로 셉니다.",
  "부가가치세법 제36조 제1항에 따라 발급해요.",
  "먼저 이것만 하세요. 1. 사업자등록부터 해요.",
  "총 세 곳이에요. 2. 다음 곳은 없어요. 3. 끝이에요.",
  "가격은 1. 5만 원이 아니라 15만 원이에요.",
  "순서는 이래요.\n1. 사업자등록\n2. 통장 개설",
  "",
];

async function main() {
  const mod = await import("../lib/talk/list-items").catch(() => null);
  const move = mod?.numberedItemsOnOwnLines ?? ((text: string) => text);
  await rule("1) 11차 2 글 — 번호 질문은 제 줄로", () => {
    assert.ok(mod, "lib/talk/list-items.ts");
    assert.equal(move(ROUND11), ROUND11_OUT);
    assert.equal(move(ROUND11.replace(") 2.", ")\n2.")), ROUND11_OUT, "둘째만 이미 제 줄");
    assert.equal(move(ROUND11_OUT), ROUND11_OUT, "다시 넣어도 같다");
  });
  await rule("2) 붙은 자리(. ? ! : )) × 번호 수 — 모두 제 줄", () => {
    for (const end of ["요.", "요?", "요!", "가지만요:", "(보기)"]) for (const count of [2, 3]) {
      const items = Array.from({ length: count }, (_, k) => `${k + 1}. 항목 ${["가", "나", "다"][k]}를 해요.`);
      const input = `앞 글이에${end} ${items.join(" ")}`;
      assert.equal(move(input), `앞 글이에${end}\n${items.join("\n")}`, input);
    }
  });
  await rule("3) 문장 안 번호 · 소수 · 날짜 · 조항 · 하나뿐 · 1로 시작하지 않는 번호 · 이미 제 줄 — 그대로", () => {
    for (const text of NEGATIVE) assert.equal(move(text), text, text);
  });
  const { customerText } = await import("../lib/talk/customer-words");
  await rule("4) 손님 글이 되는 한 곳(customerText)이 옮긴다 — 손님 말이 없어도(화면의 말풍선 다시 거르기)", () => {
    assert.ok(customerText(ROUND11).includes("\n1. 어디에서") && customerText(ROUND11).includes("\n2. 가방은"), customerText(ROUND11));
    for (const text of NEGATIVE.filter(Boolean)) assert.ok(!/\S\n\d\. /.test(customerText(text)) || text.includes("\n"), `부정 칸이 바뀜: ${text}`);
  });
  // ───── 규칙 2: 문장을 덜 때 목록 줄은 한 덩어리 ─────
  const cw = await import("../lib/talk/customer-words");
  const { dropFillerSentences } = await import("../lib/talk/light-questions");
  const { signPromiseKept } = await import("../lib/integrations/sign-follow");
  const { cardSaidWhere } = await import("../lib/talk/card-said-where");
  const customerRaw = JSON.parse(readFileSync(new URL("../data/talk/customer-words.json", import.meta.url), "utf8")) as { internal: { sentences: string[] } };
  const NOW = new Date("2026-12-10T03:00:00Z");
  const STATE_HIT = "단체 주문 기록은 검색이 막혀서 확인하지 못했어요.";
  type Filter = { name: string; run: (text: string) => string; hit: string; /** 걸린 항목을 표의 사실 한 줄로 바꿀 수 있다 */ facts?: string[]; /** 앞 글에 꼭 있어야 하는 문장 */ lead?: string; /** 한 줄에 붙은 목록도 보는 거름(손님 글 한 곳 — 목록을 먼저 제 줄로) */ inline?: boolean };
  const FILTERS: Filter[] = [
    { name: "dropIdentifierSentences", run: cw.dropIdentifierSentences, hit: "단체 주문은 show_card로 정리돼요." },
    { name: "dropStaleDayCounts", run: (text) => cw.dropStaleDayCounts(text, NOW), hit: "개봉 30일 만에 관객이 늘었어요.", lead: "12월 8일 개봉한 영화예요." },
    { name: "customerText(내부 자료 이름)", run: (text) => cw.customerText(text), hit: `${customerRaw.internal.sentences[0]} 기준으로 단체 주문이 몰렸어요.`, inline: true },
    { name: "customerText(내부 이름)", run: (text) => cw.customerText(text), hit: "단체 주문은 show_card로 정리돼요.", inline: true },
    { name: "dropInternalState", run: cw.dropInternalState, hit: STATE_HIT, facts: [cw.dropInternalState(STATE_HIT)] },
    { name: "dropUnaskedSelfConduct", run: (text) => cw.dropUnaskedSelfConduct(text, { acted: false, message: "이번 달 장사를 같이 돌아봐 줘" }), hit: "단체 주문 결제는 제가 대신 누르지 않아요." },
    { name: "dropSavedBusinessTie", run: (text) => cw.dropSavedBusinessTie(text, { names: ["중고 명품 가방"], message: "이번 달 장사를 같이 돌아봐 줘" }), hit: "중고 명품 가방을 파실 때도 같아요." },
    { name: "dropFillerSentences", run: dropFillerSentences, hit: "먼저 제가 이해한 내용을 짧게 정리할게요." },
    { name: "signPromiseKept(서명 카드 차례)", run: (text) => signPromiseKept(text, true, true), hit: "카드에서 서명 요청을 눌러 주세요." },
    { name: "cardSaidWhere", run: (text) => cardSaidWhere(text, { cards: [], say: [], history: [] } as never), hit: "아래 카드에서 확인해 주세요." },
  ];
  const MARKERS = ["1. ", "1) ", "- ", "• ", "  - "];
  const SHAPES = ["own", "titled", "inline"] as const;
  const SPOTS = ["first", "middle", "last", "all", "before"] as const;
  const MARK = /^([ \t]*)(?:(\d{1,2})[.)]|[-*•·])[ \t]+(?=\S)/;
  const markerOf = (marker: string, n: number) => (/\d/.test(marker) ? marker.replace("1", String(n)) : marker);
  /** 목록 글 하나 — items: 항목 본문(들어간 그대로) */
  const build = (filter: Filter, marker: string, shape: (typeof SHAPES)[number], spot: (typeof SPOTS)[number] | null, count: number) => {
    const hitAt = Math.min(1, count - 1);
    const kept: string[] = [], heads: (string | null)[] = [];
    const items = Array.from({ length: count }, (_, k) => {
      const base = [`항목 ${k + 1} 가게 일을 정리해요.`, `손님이 ${k + 2}명 늘었어요.`, `매출이 올라요.`];
      const title = shape === "titled" ? `이름 ${k + 1}: 부제 ${k + 1}: ` : "";
      if (spot && spot !== "before" && k === hitAt) {
        if (spot === "first") base.unshift(filter.hit); else if (spot === "middle") base.splice(1, 0, filter.hit); else if (spot === "last") base.push(filter.hit); else base.splice(0, base.length, filter.hit);
        // 걸린 칸은 걸린 문장만 빠진(또는 그 문장만 사실 한 줄로 바뀐) 본문 — 머리여도
        const at = base.indexOf(filter.hit);
        // 빼는 거름은 머리여도 그 문장만 — 뒷 문장이 남으면 그 항목(항목 이름은 남은 첫 문장 앞에). 사실 한 줄로 바꾸는 거름은 머리가 바뀌면 바꾼 문장뿐(이름은 그 앞에)
        if (at === 0 && base.length > 1 && !filter.facts) {
          kept.push(`${title}${base.slice(1).join(" ")}`);
          heads.push(`${title}${base[1]}`);
        } else if (at === 0 && filter.facts) {
          // 사실 한 줄로 바꾸는 거름은 그 문장만 바꾼다 — 머리여도 뒷 문장은 남는다(7차 대조). 고친 머리는 고친 글 그대로(이름을 다시 붙이지 않는다)
          for (const fact of filter.facts) { kept.push([fact, ...base.slice(1)].join(" ")); if (title) kept.push(`${title}${[fact, ...base.slice(1)].join(" ")}`); }
          heads.push(null);
        } else if (at > 0) {
          kept.push(`${title}${base.filter((one) => one !== filter.hit).join(" ")}`);
          for (const fact of filter.facts ?? []) kept.push(`${title}${base.map((one) => (one === filter.hit ? fact : one)).join(" ")}`);
          heads.push(`${title}${base[0]}`);
        } else heads.push(null);
      } else heads.push(`${title}${base[0]}`);
      return `${title}${base.join(" ")}`;
    });
    const lead = [filter.lead ?? "", "이번 달을 돌아보면 이래요.", spot === "before" ? filter.hit : ""].filter(Boolean).join(" ");
    const lines = items.map((item, k) => `${markerOf(marker, k + 1)}${item}`);
    const text = shape === "inline" ? `${lead} ${lines.join(" ")}\n\n다음 달도 같이 봐요.` : `${lead}\n${lines.join("\n")}\n\n다음 달도 같이 봐요.`;
    return { text, items, kept, heads };
  };
  const sentencesIn = (text: string) => text.split("\n").flatMap((line) => line.replace(MARK, "").trim().split(/(?<=[^\d\s][.!?])\s+/)).map((one) => one.trim()).filter(Boolean);
  /** ①~④ — 성질만 본다 */
  const listShape = (label: string, input: string, out: string, items: readonly string[], extra: readonly string[] = []) => {
    const bodies = new Set([...items, ...items.map((item) => (item.split(": ").length >= 3 ? item.slice(0, item.lastIndexOf(": ")) : item)), ...extra]);
    // 이름: 부제: 설명 항목은 이름 줄 · 설명 줄로 나뉠 수 있다(lib/talk/list-items.ts listTitleSeparator — 글자는 그대로)
    const known = new Set([...sentencesIn(input), ...sentencesIn(mod!.listTitleSeparator(input)), ...extra]);
    const numbers: number[] = [];
    for (const line of out.split("\n")) {
      assert.doesNotMatch(line, /^[ \t]*(?:\d{1,2}[.)]|[-*•·])[ \t]*$/, `${label}: 표시만 남은 줄 '${line}' — ${JSON.stringify(out)}`);
      const mark = MARK.exec(line);
      if (mark) {
        const body = line.slice(mark[0].length);
        assert.ok(bodies.has(body), `${label}: 목록 줄 조각 '${line}' — ${JSON.stringify(out)}`);
        if (mark[2]) numbers.push(Number(mark[2]));
      } else for (const sentence of sentencesIn(line)) assert.ok(known.has(sentence), `${label}: 들어가지 않은 문장 '${sentence}' — ${JSON.stringify(out)}`);
    }
    numbers.forEach((n, k) => assert.equal(n, k + 1, `${label}: 번호가 비었어요(${numbers.join(", ")}) — ${JSON.stringify(out)}`));
  };

  await rule("5) 거름 × 목록 표시 × 모양 × 걸리는 자리 × 항목 수 — 걸린 문장만 빠지고(머리여도 · 이름은 남음) 다 빠진 항목만 빠짐(표시만 · 빈 번호 없음) · 두 번 해도 같다 · 안 걸리면 같은 글", async () => {
    let cells = 0;
    for (const filter of FILTERS) {
      const probe = `${filter.lead ?? ""} 앞 글이에요. ${filter.hit}`.trim();
      assert.notEqual(filter.run(probe), probe, `${filter.name}: 시험 문장 '${filter.hit}'이 걸리지 않아요`);
      for (const marker of MARKERS) for (const shape of SHAPES) for (const count of [2, 3, 5]) {
        if (shape === "inline" && (!filter.inline || marker !== "1. ")) continue;
        const clean = build(filter, marker, shape, null, count);
        if (shape === "own") assert.equal(filter.run(clean.text), clean.text, `${filter.name} · ${JSON.stringify(marker)} · 걸리는 문장 없음: 같은 글이어야 해요`);
        for (const spot of SPOTS) {
          const { text, items, kept, heads } = build(filter, marker, shape, spot, count);
          const label = `${filter.name} · ${JSON.stringify(marker)} · ${shape} · ${spot} · ${count}개`;
          const out = filter.run(text);
          // 모든 거름이 같다(카드 자리 거름도 — 2026-12-20 PR #961 대조 4차: 목록 줄을 건너뛰어 항목 안의 틀린 카드 문장이 나갔다): 걸린 항목은 걸린 문장만 빠진 본문(머리가 걸리면 사실 한 줄 또는 항목째)
          listShape(label, text, out, [...items.filter((_item, k) => !(spot && spot !== "before" && k === Math.min(1, count - 1))), ...kept], filter.facts ?? []);
          // ①' 머리가 남은 항목은 남는다 — 이름: 부제: 항목은 이름 줄 · 설명 줄로 나뉠 수 있어 머리의 앞부분(이름)으로 찾는다
          for (const head of heads) if (head) {
            const name = head.split(": ").length >= 3 ? head.slice(0, head.lastIndexOf(": ")) : head;
            assert.ok(out.split("\n").some((line) => MARK.test(line) && line.replace(MARK, "").startsWith(name)), `${label}: 머리가 남은 항목 '${name}'이 빠졌어요 — ${JSON.stringify(out)}`);
          }
          assert.ok(!out.includes(filter.hit), `${label}: 걸린 문장이 남았어요 — ${JSON.stringify(out)}`);
          assert.equal(filter.run(out), out, `${label}: 두 번 돌리면 달라져요`);
          cells++;
        }
      }
    }
    assert.ok(cells >= 1000, `칸 ${cells}`);
  });

  await rule("6) 끝에서 끝까지 — 가짜 AI 엔진 확정 답 · 말풍선도 목록 줄은 통째로 · 번호가 비지 않는다", async () => {
    const { runTalkTurn } = await import("../lib/talk/engine");
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const { talkBubbles } = await import("../lib/talk/stream-events");
    const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
    const message = "이번 달 장사를 같이 돌아봐 줘";
    const close = async (text: string) => {
      const events: TalkEvent[] = [];
      const context = { ownerHash: "rule-list-lines", planId: null, said: [message], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => NOW, emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
      const model: TalkModel = async (request) => { request.onText(text); return done(); };
      await runTalkTurn({ message, history: [], state: "[지금 상태 — 서버가 붙인 자료]" }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
      const last = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
      return { text: last?.text ?? "", parts: last?.parts };
    };
    const items = ["매출은 지난달보다 12% 늘었어요. 주말 손님이 많았어요.", "재료비가 조금 올랐어요. 납품처를 한 번 견줘 보세요.", "", "다음 달엔 평일 손님을 늘려 봐요."];
    for (const hit of ["단체 주문은 show_card로 정리돼요.", `${customerRaw.internal.sentences[0]} 기준으로 단체 주문이 몰렸어요.`, "단체 주문 결제는 제가 대신 누르지 않아요."]) for (const inline of [false, true]) for (const title of ["", "단체 주문 받기: "]) {
      const body = items.map((item, k) => (k === 2 ? `${title}${hit} 한 번에 큰 매출이 생겨요.` : item));
      const list = body.map((item, k) => `${k + 1}. ${item}`);
      const text = `이번 달을 돌아보면 이래요.${inline ? " " : "\n"}${list.join(inline ? " " : "\n")}\n\n궁금한 것이 있으면 말씀해 주세요.`;
      const out = await close(text);
      const label = `${hit.slice(0, 12)} · ${inline ? "한 줄" : "제 줄"} · ${title ? "이름 있음" : "이름 없음"}`;
      // 머리가 걸리면 그 문장만 빠지고 뒷 문장이 그 항목 — 항목 이름은 남는다(실제 답의 꼴: '3. 단체 주문 받기: …. 한 번에 큰 매출이 생겨요.' → '3. 단체 주문 받기: 한 번에 큰 매출이 생겨요.')
      const left = `${title}한 번에 큰 매출이 생겨요.`;
      listShape(`확정 답 · ${label}`, text, out.text, [...body, left]);
      assert.ok(out.text.split("\n").includes(`3. ${left}`), `확정 답 · ${label}: '3. ${left}' 이어야 — ${JSON.stringify(out.text)}`);
      const bubbles = talkBubbles(out.text, out.parts).join("\n\n");
      listShape(`말풍선 · ${label}`, text, bubbles, [...body, left]);
    }
  });

  await rule("7) 빠짐없음 — 문장 끝 나누기 · 목록 꼴 정규식은 lib/talk/sentences.ts 한 곳에만", async () => {
    const one = await import("../lib/talk/sentences" as string).catch(() => null) as Record<string, unknown> | null;
    assert.ok(one && typeof one.sentencesOf === "function" && one.LIST_MARK instanceof RegExp, "lib/talk/sentences.ts — sentencesOf · LIST_MARK");
    const files = [...readdirSync(new URL("../lib/talk/", import.meta.url)).filter((name) => name.endsWith(".ts") && name !== "sentences.ts").map((name) => `lib/talk/${name}`),
      "lib/integrations/sign-follow.ts", ...readdirSync(new URL("../lib/facts/", import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => `lib/facts/${name}`)];
    // 문장 끝 뒤 빈칸에서 끊는 꼴 — 끝 부호 묶음(. ! ?)을 닫는 lookbehind 바로 뒤 빈칸(\s+ · [ \t]+)
    const SPLIT = /\.!\?[^\]]*\]\)(?:\\s\+|\[ \\t\]\+)/;
    const MARKER = /\\d(?:\{1,2\}|\+)\[\.\)\]|\[-\*?•/;
    const copies: string[] = [];
    for (const file of files) readFileSync(new URL(`../${file}`, import.meta.url), "utf8").split("\n").forEach((line, row) => {
      const code = line.replace(/^\s*(?:\/\/|\*|\/\*).*$/, "");
      if (SPLIT.test(code) || MARKER.test(code)) copies.push(`${file}:${row + 1}`);
    });
    assert.deepEqual(copies, [], `한 곳 밖의 문장 나누기 · 목록 꼴: ${copies.join(" · ")}`);
    const repeatTable = JSON.parse(readFileSync(new URL("../data/talk/repeat-blocks.json", import.meta.url), "utf8")) as { sentences: Record<string, unknown> };
    assert.ok(!("list" in repeatTable.sentences), "data/talk/repeat-blocks.json sentences.list — 목록 꼴의 셋째 정의(lib/talk/sentences.ts LIST_MARK 하나로)");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-numbered-items-own-line: all rules passed");
}
void main();
