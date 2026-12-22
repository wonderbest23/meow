import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 동네에서 찾는 일은 찾기 전에 지역부터 고르게 한다 — 지역을 묻는 한 줄 + 지역 고르기 카드.
 * 2026-12-22 사장님(운영 캡처 '소호 오피스 찾아 줘'): "소호오피스를 찾을 때 지역을 고르게 해 줘야 하는 거 아니야?"
 *   고치기 전: 지역 없이 웹부터 찾고, 줄이 하나도 없을 때만 글로 '어느 동네에서 찾을까요? 동네를 말씀해 주시면 …'을 물었다(고르는 화면 없음).
 * 사례(소호 오피스)가 아니라 규칙을 본다 — 서비스 표(data/providers/services.json)의 모든 줄 × 종류, 카드가 보낼 수 있는 모든 글(시도 17 + 시군구 전부):
 *   1) 표 — 시도 → 시군구 나무(data/providers/region-tree.json)는 행정구역 원본(lib/korea-emd.json)에서 다시 뽑은 것과 같다(손으로 고친 이름 없음)
 *   2) 왕복 — 카드가 보낼 수 있는 모든 글은 손님이 친 말과 같은 길로 읽혀 바로 그 시도 · 시군구가 되고(읽기 lib/providers/region.ts · 풀기 lib/providers/place.ts), 그 차례에는 다시 묻지 않는다
 *   3) 지역 먼저 — 지역에 매인 모든 서비스 × 종류: 지역을 어디서도 모르면 찾기(가격 페이지 읽기 · 웹 검색) 없이 물음 한 줄 + 카드 한 장으로 차례가 끝난다
 *   4) 지역을 알거나(이번 말 · 같은 사업 앞 말) 지역에 매이지 않은 서비스(전국 줄 · 온라인)는 물음도 카드도 없다
 *   5) 한 번만 묻는다 — 바로 앞 차례에 물었는데 이번 말에도 지역이 없거나, 손님이 지역을 가리지 않겠다고 하면(표 anywhere) 다시 묻지 않고 지역 없이 찾는다. 못 찾아도 지역을 다시 묻지 않는다
 *   6) 물음과 카드는 늘 함께 — 어느 길(찾기 · 보여 주기 · 맡겨 둔 답)이든 지역을 묻는 줄이 나간 차례에는 지역 카드가 꼭 한 장, 묻지 않은 차례에는 0장
 *   7) 카드 — 저장 · 다시 열기 · 기록 한 줄 · 살아 있는 카드는 뒤에 손님 말이 없는 마지막 한 장
 *   8) 글 — 묻는 줄은 물음 한 문장(누르는 법 · 되풀이 설명 없음) · 화면 부품은 보내는 글을 한 곳(regionPickSaid)에서만 만든다
 * 실제 AI 0 · 네트워크 0.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const tools = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const { PRICED_SERVICES, scopedService } = await import("../lib/providers/services");
  const { regionInLine, anywhereSaid } = await import("../lib/providers/region");
  const { placeOf } = await import("../lib/providers/place");
  const card = await import("../lib/providers/region-card");
  const { talkHistory, cleanTalkMessages } = await import("../lib/talk/storage") as unknown as { talkHistory?: (messages: unknown[]) => Array<{ role: string; text: string }>; cleanTalkMessages?: (raw: unknown) => unknown[] };
  const { cardWaits } = await import("../lib/talk/next-say");
  const tree = (await import("../data/providers/region-tree.json")).default as { tree: Record<string, string[]> };
  const regions = (await import("../data/providers/regions.json")).default as unknown as { sido: string[]; sigungu: string[]; anywhere?: { words: string[] } };
  const emd = (await import("../lib/korea-emd.json")).default as Record<string, string>;
  const askRegion = tools.PRICE_SAY.askRegion;

  type Row = (typeof PRICED_SERVICES)[number];
  /** 서비스마다 물은 종류 상태 — 종류 없음(서비스 말) · 종류마다. 그 밖(other)은 표에 이름이 없는 서비스 말 */
  const asks = (row: Row) => {
    const kinds = row.kinds ?? [];
    const plain = row.id === "other" ? "꽃 배달" : row.names.find((name) => !kinds.some((kind) => kind.names.some((mark) => name.includes(mark) || mark.includes(name)))) ?? row.names[0]!;
    return [{ word: plain, kinds: [] as string[] }, ...kinds.map((kind) => ({ word: kind.names[0]!, kinds: [kind.label] }))];
  };
  const tied = PRICED_SERVICES.flatMap((row) => asks(row).filter(({ kinds }) => tools.needsRegion(scopedService(row, kinds))).map((ask) => ({ row, ...ask })));
  const free = PRICED_SERVICES.flatMap((row) => asks(row).filter(({ kinds }) => !tools.needsRegion(scopedService(row, kinds))).map((ask) => ({ row, ...ask })));

  type Event = { type: string; card?: { kind: string; id: string; title?: string; compare?: { items: unknown[] } } };
  /** 한 차례 — said: 손님 말(마지막이 이번 말) · before: 바로 앞 AI 말 · web: 웹 검색에 나온 줄(있으면 보여 주기 도구까지) · way: 찾기만 / 찾기 → 보여 주기 / 보여 주기만 / 찾기 뒤 맡겨 둔 답 */
  const turn = async (said: string[], input: Record<string, unknown>, opts: { before?: string; web?: Array<{ name: string; price: string; url: string }>; way?: "find" | "find+show" | "show" | "owed"; seedRows?: number } = {}) => {
    const events: Event[] = [], tail: string[] = [];
    const calls = { seed: 0, search: 0, seedRegion: "" };
    const pool = searchPool();
    for (const item of opts.web ?? []) pool.add({ url: item.url, title: "t", snippet: "s" });
    const seed = async (_row: unknown, region: string) => { calls.seed++; calls.seedRegion = region; const rows = Array.from({ length: opts.seedRows ?? 0 }, (_, i) => ({ name: `업체 ${i + 1}`, price: `${(i + 9) * 10_000}원`, unit: "값", region: "", url: `https://p${i}.example.kr/price`, place: null })); return { rows, scope: rows.length ? "unit" : "none", label: region, hosts: [], read: [], skipped: [] }; };
    const search = async () => { calls.search++; return { results: [] }; };
    const [find, show] = tools.pricedProviderTools({ apply: false, seed: seed as never, search: search as never });
    const history = [...said.slice(0, -1).map((text) => ({ role: "user", text })), ...(opts.before ? [{ role: "assistant", text: opts.before }] : [])];
    const turnState: { say: string[]; tail: string[]; cards: number; question: string; owed?: () => string } = { say: [], tail, cards: 0, question: "" };
    const ctx = { ownerHash: "o", planId: null, said, history, now: () => new Date("2026-12-22T03:00:00Z"), emit: (event: Event) => events.push(event), searched: pool, turn: turnState, store: {} } as never;
    const way = opts.way ?? "find+show";
    let found: { status?: string; seed?: string; asked?: string } = {};
    if (way !== "show") found = await find.run!(ctx, input, "call-find") as typeof found;
    if (way === "show" || (way === "find+show" && found.status !== "shown")) await show.run!(ctx, { ...input, rows: opts.web ?? [] }, "call-show");
    if (way === "owed") { const owed = turnState.owed?.() ?? ""; if (owed) tail.push(owed); }
    const text = tail.join("\n\n");
    return { text, found, calls, regionCards: events.filter((event) => event.card?.kind === "region"), compare: events.find((event) => event.card?.kind === "compare")?.card, owedLeft: Boolean(turnState.owed) };
  };

  await rule("1) 표 — 시도 → 시군구 나무는 행정구역 원본에서 다시 뽑은 것과 같다(시도 순서는 지역 표 · 시군구는 그 시도의 시 · 군 · 구)", () => {
    const want: Record<string, Set<string>> = Object.fromEntries(regions.sido.map((sido) => [sido, new Set<string>()]));
    for (const value of Object.values(emd)) for (const part of value.split(";")) {
      const [sido = "", unit = ""] = part.split("|");
      const first = unit.split(" ").filter(Boolean)[0];
      assert.ok(want[sido], `원본의 시도 '${sido}'가 지역 표에 없어요`);
      if (first) want[sido]!.add(first);
    }
    assert.deepEqual(Object.keys(tree.tree), regions.sido, "시도 순서 = data/providers/regions.json sido");
    for (const sido of regions.sido) assert.deepEqual(tree.tree[sido], [...want[sido]!].sort(), `${sido}의 시군구`);
    const flat = new Set(regions.sigungu);
    for (const [sido, units] of Object.entries(tree.tree)) for (const unit of units) assert.ok(flat.has(unit), `${sido} ${unit}: 지역 표(sigungu)에 없는 이름`);
    assert.deepEqual(card.REGION_TREE.map((item) => item.sido), regions.sido, "카드가 읽는 나무 = 표");
    assert.ok(card.REGION_TREE.length === 17 && card.regionPicks().length > 200, `시도 ${card.REGION_TREE.length} · 고를 것 ${card.regionPicks().length}`);
  });

  await rule("2) 왕복 — 카드가 보낼 수 있는 모든 글은 바로 그 시도 · 시군구로 읽히고, 그 차례에는 다시 묻지 않는다", async () => {
    const picks = card.regionPicks();
    assert.equal(new Set(picks.map((pick) => pick.said)).size, picks.length, "보내는 글은 서로 다르다");
    for (const pick of picks) {
      const want = pick.unit ? `${pick.sido} ${pick.unit}` : pick.sido;
      assert.equal(tools.regionFor(undefined, [pick.said]), want, `'${pick.said}' → 읽은 지역`);
      assert.equal(regionInLine(pick.said), want, `'${pick.said}' → regionInLine`);
      assert.deepEqual(placeOf(want), pick.unit ? { sido: pick.sido, unit: pick.unit } : { sido: pick.sido }, `'${pick.said}' → '${want}' → 행정구역`);
      assert.ok(!anywhereSaid(pick.said), `'${pick.said}': 지역인데 '어디든'으로 읽혔어요`);
    }
    // 고른 다음 차례 — 앞 차례가 물었고 이번 말이 카드가 보낸 글이면 그 지역으로 읽고(가격 페이지를 그 지역으로) 다시 묻지 않는다. 지역에 매인 모든 서비스 × 종류 × 시도마다 전체 하나 + 시군구 하나
    const sample = card.REGION_TREE.flatMap(({ sido, units }) => [{ sido, said: card.regionPickSaid(sido) }, ...(units.length ? [{ sido, unit: units[Math.floor(units.length / 2)]!, said: card.regionPickSaid(sido, units[Math.floor(units.length / 2)]!) }] : [])]);
    let cells = 0;
    for (const { row, word, kinds } of tied) for (const pick of sample as Array<{ sido: string; unit?: string; said: string }>) {
      const out = await turn([`${word} 찾아 줘`, pick.said], { service: word }, { before: askRegion });
      const label = `${row.id} '${word}' → '${pick.said}'`;
      assert.equal(out.regionCards.length, 0, `${label}: 고른 뒤에 또 지역 카드`);
      assert.ok(!out.text.includes(askRegion), `${label}: 고른 뒤에 또 물었어요 — ${out.text}`);
      if (scopedService(row, kinds).sources.length) assert.equal(out.calls.seedRegion, pick.unit ? `${pick.sido} ${pick.unit}` : pick.sido, `${label}: 가격 페이지를 고른 지역으로 읽지 않았어요`);
      cells++;
    }
    assert.ok(cells >= tied.length * 30, `칸 ${cells}`);
  });

  await rule("3) 지역 먼저 — 지역에 매인 모든 서비스 × 종류: 지역을 모르면 찾기 없이 물음 한 줄 + 카드 한 장으로 끝난다", async () => {
    assert.ok(tied.length >= 5, `지역에 매인 칸 ${tied.length} — 세무 · 사무실(종류 둘) · 간판 · 정책자금 · 그 밖`);
    assert.ok(tied.some(({ row, kinds }) => row.id === "office" && !scopedService(row, kinds).sources.length), "가격 페이지가 없는 종류(1인 소호 자리)도 칸에 든다 — 사장님이 본 '소호 오피스 찾아 줘'");
    for (const { row, word, kinds } of tied) for (const said of [`${word} 찾아 줘`, `${word} 가격 비교해 주세요`, `${word} 싼 곳으로 3곳만`]) {
      const out = await turn([said], { service: word }, { way: "find", web: [{ name: "가나 센터", price: "월 99,000원", url: "https://gana-web.example.kr/p" }] });
      const label = `${row.id} '${said}'`;
      assert.equal(out.found.status, "shown", `${label}: 차례가 끝나지 않았어요(status ${out.found.status})`);
      assert.equal(out.found.asked, "region", `${label}: 기록에 지역을 물었다고 남지 않았어요`);
      assert.equal(out.text, askRegion, `${label}: 물음 한 줄만 — ${out.text}`);
      assert.equal(out.regionCards.length, 1, `${label}: 지역 카드 ${out.regionCards.length}장`);
      assert.ok(card.cleanRegionCard(out.regionCards[0]!.card), `${label}: 카드 모양`);
      assert.equal(out.compare, undefined, `${label}: 지역을 고르기 전에 비교 카드`);
      assert.equal(out.calls.seed + out.calls.search, 0, `${label}: 지역을 고르기 전에 찾았어요(페이지 ${out.calls.seed} · 검색 ${out.calls.search})`);
      assert.equal(out.owedLeft, false, `${label}: 맡겨 둔 답이 남아 물음이 두 번 나가요`);
      if (scopedService(row, kinds).sources.length) assert.equal(out.found.seed, "no_region", `${label}: 기록 메모(seed)`);
    }
  });

  await rule("4) 지역을 알거나(이번 말 · 같은 사업 앞 말) 지역에 매이지 않은 서비스는 물음도 카드도 없다", async () => {
    for (const { row, word } of tied) for (const said of [[`서울 마포구에서 ${word} 찾아 줘`], ["서울 마포구에서 혼자 수제 도시락 가게를 열고 싶어요.", `${word} 찾아 줘`]]) {
      const out = await turn(said, { service: word });
      assert.equal(out.regionCards.length, 0, `${row.id} '${said.at(-1)}': 지역을 아는데 지역 카드`);
      assert.ok(!out.text.includes(askRegion), `${row.id} '${said.at(-1)}': 지역을 아는데 물었어요 — ${out.text}`);
    }
    assert.ok(free.length >= 5, `지역에 매이지 않은 칸 ${free.length} — 법인 설립(전국 줄) · 상표 · 단말기 · 통신판매업 · 로고`);
    for (const { row, word } of free) for (const way of ["find", "find+show", "show", "owed"] as const) {
      const out = await turn([`${word} 가격 비교해 주세요`], { service: word }, { way });
      assert.equal(out.regionCards.length, 0, `${row.id} '${word}' · ${way}: 지역에 매이지 않은 일인데 지역 카드`);
      assert.ok(!out.text.includes(askRegion), `${row.id} '${word}' · ${way}: 지역에 매이지 않은 일인데 물었어요 — ${out.text}`);
    }
  });

  await rule("5) 한 번만 묻는다 — 앞 차례에 물었거나 손님이 어디든 좋다고 하면 다시 묻지 않고 지역 없이 찾는다(못 찾아도 다시 묻지 않는다 · 웹 줄이 있으면 카드)", async () => {
    const words = regions.anywhere?.words ?? [];
    assert.ok(words.length >= 3 && words.includes("전국"), "data/providers/regions.json anywhere(지역을 가리지 않겠다는 말)");
    for (const word of words) for (const line of [word, `${word}에서 찾아 주세요`, `${word.replace(/\s+/g, "")} 괜찮아요`]) assert.ok(anywhereSaid(line), `'${line}': 어디든 좋다는 말로 읽히지 않아요`);
    for (const line of ["서울 마포구에서 찾아 줘", "소호 오피스 찾아 줘", "세무사 기장료 비교해 주세요", ""]) assert.ok(!anywhereSaid(line), `'${line}'은 어디든 좋다는 말이 아니에요`);
    const NONE = /가격을 공개한 곳은 없었어요|가격을 공개한 곳이 없었어요/;
    const web = [{ name: "가나 센터", price: "월 99,000원", url: "https://gana-web.example.kr/p" }];
    let cells = 0;
    for (const { row, word } of tied) for (const cell of [
      { name: "앞 차례에 물었고 이번 말에 지역 없음", said: [`${word} 찾아 줘`, "그냥 찾아 주세요"], before: askRegion },
      { name: "앞 차례에 물었고 손님이 딴 조건을 말함", said: [`${word} 찾아 줘`, "잘 모르겠어요. 싼 곳 위주로요"], before: `${askRegion}` },
      ...words.map((anywhere) => ({ name: `어디든('${anywhere}')`, said: [`${anywhere} ${word} 찾아 줘`], before: undefined as string | undefined })),
    ]) {
      const label = `${row.id} '${word}' · ${cell.name}`;
      assert.equal(tools.regionWaived({ said: cell.said, history: cell.before ? [{ role: "assistant", text: cell.before }] : [] }), true, `${label}: 묻지 않는 차례로 읽히지 않아요`);
      for (const way of ["find", "find+show", "show", "owed"] as const) {
        const zero = await turn(cell.said, { service: word }, { before: cell.before, way });
        assert.equal(zero.regionCards.length, 0, `${label} · ${way}: 또 지역 카드`);
        assert.ok(!zero.text.includes(askRegion), `${label} · ${way}: 또 물었어요 — ${zero.text}`);
        if (way === "find") assert.notEqual(zero.found.status, "shown", `${label}: 지역 없이 찾지 않고 끝냈어요`);
        // 찾아본 차례의 답은 못 찾았다는 말 + 다음 길(물음이 아니다)
        if (way === "find+show" || way === "show" || way === "owed") assert.match(zero.text, NONE, `${label} · ${way}: 못 찾은 답이 아니에요 — ${zero.text}`);
        cells++;
      }
      // 기대 옮김(2026-12-22): scripts/rule-price-region-now.test.ts 옛 8번 '지역을 몰라도 웹 줄이 있으면 카드' — 이제는 묻지 않는 차례(한 번 물은 뒤 · 어디든)에서만 지역 없이 찾는다. 그 차례에 웹 줄이 있으면 카드는 그대로
      const rows = await turn(cell.said, { service: word }, { before: cell.before, web });
      assert.ok(rows.compare, `${label}: 웹 줄이 있는데 비교 카드가 없어요 — ${rows.text}`);
      assert.equal(rows.regionCards.length, 0, `${label}: 비교 카드가 있는데 지역 카드`);
    }
    // 바로 앞이 아닌 예전 차례의 물음은 세지 않는다 — 새 부탁이면 다시 묻는다
    assert.equal(tools.regionWaived({ said: ["간판 가격 찾아 줘"], history: [{ role: "assistant", text: askRegion }, { role: "user", text: "됐어요" }, { role: "assistant", text: "네, 알겠어요." }] }), false, "예전 차례의 물음");
    assert.ok(cells >= tied.length * 8, `칸 ${cells}`);
  });

  await rule("6) 물음과 카드는 늘 함께 — 어느 길이든 지역을 묻는 줄이 나간 차례에는 지역 카드 한 장, 아니면 0장(모든 서비스 × 종류 × 지역 × 길)", async () => {
    let asked = 0, cells = 0;
    for (const row of PRICED_SERVICES) for (const { word } of asks(row)) for (const region of ["", "서울 마포구에서 "]) for (const before of [undefined, askRegion]) for (const way of ["find", "find+show", "show", "owed"] as const) {
      const out = await turn([`${region}${word} 가격 비교해 주세요`], { service: word }, { way, before });
      const says = out.text.split(askRegion).length - 1;
      const label = `${row.id} '${word}' · 지역 ${region ? "있음" : "없음"} · 앞 물음 ${before ? "있음" : "없음"} · ${way}`;
      assert.ok(says <= 1, `${label}: 물음이 ${says}번 — ${out.text}`);
      assert.equal(out.regionCards.length, says, `${label}: 물음 ${says}번인데 지역 카드 ${out.regionCards.length}장 — ${out.text}`);
      asked += says; cells++;
    }
    assert.ok(asked >= tied.length * 3, `물은 칸 ${asked}`);
    assert.ok(cells >= PRICED_SERVICES.length * 16, `칸 ${cells}`);
  });

  await rule("7) 카드 — 거른 모양만 저장 · 기록 한 줄 · 살아 있는 카드는 뒤에 손님 말이 없는 마지막 한 장", () => {
    const made = card.regionCard("call-find-rgn");
    assert.deepEqual(made, { kind: "region", id: "call-find-rgn", title: card.REGION_CARD_TITLE, line: "" });
    assert.deepEqual(card.cleanRegionCard({ ...made, title: "<b>딴 글</b>", extra: "x", options: ["가짜"] }), made, "저장소에서 온 딴 값은 버린다");
    for (const bad of [null, {}, { kind: "region" }, { kind: "region", id: "x" }, { kind: "region", id: "a b c d e f" }, { kind: "apply", id: "call-find-rgn" }]) assert.equal(card.cleanRegionCard(bad), null, JSON.stringify(bad));
    assert.match(card.regionHistory(), /지역 고르기 카드/);
    assert.doesNotMatch(card.regionHistory(), /https?:|\d{3,}/, "기록 줄에 주소 · 값 없음");
    const live = card.liveRegionCard;
    const ai = (id: string) => ({ role: "assistant", cards: [{ kind: "region", id }] });
    assert.equal(live([{ role: "user" }, ai("a-region-1")]), "a-region-1", "방금 나온 카드");
    assert.equal(live([{ role: "user" }, ai("a-region-1"), { role: "user" }]), null, "손님이 말한 뒤에는 닫힌다");
    assert.equal(live([{ role: "user" }, ai("a-region-1"), { role: "user" }, ai("a-region-2")]), "a-region-2", "마지막 한 장만");
    assert.equal(live([{ role: "user" }, ai("a-region-1"), { role: "assistant", cards: [{ kind: "compare", id: "c" }] }]), "a-region-1", "뒤에 AI 말만 있으면 그대로");
    assert.equal(live([]), null);
    // 지역 카드가 나온 차례에는 '다음 말 칩'을 붙이지 않는다(data/talk/next-say.json cards — 지역 칩 아래에 다른 말 칩이 겹치지 않게)
    assert.equal(cardWaits(made), true, "지역 카드 = 손님이 누를 것(다음 말 칩 없음)");
    // 대화 저장소 · AI 에게 보내는 기록이 이 카드를 아는가(공유 파일의 한 줄씩)
    const storage = readFileSync(new URL("../lib/talk/storage.ts", import.meta.url), "utf8");
    assert.match(storage, /card\.kind === "region"\) return cleanRegionCard\(card\)/, "lib/talk/storage.ts 저장 거름");
    assert.match(storage, /card\.kind === "region"\s*\?\s*regionHistory\(\)/, "lib/talk/storage.ts 기록 한 줄");
    void talkHistory; void cleanTalkMessages;
  });

  await rule("8) 글 · 화면 — 묻는 줄은 물음 한 문장 · 화면은 살아 있는 카드만 그리고 보내는 글은 한 곳에서만 만든다", () => {
    assert.match(askRegion, /^[^.?!]+\?$/, `묻는 줄은 물음 한 문장: ${askRegion}`);
    assert.ok(askRegion.length <= 20, `묻는 줄 ${askRegion.length}자`);
    assert.doesNotMatch(askRegion, /누르|눌러|고르|골라|아래|카드|칩/, "누르는 법 · 카드를 말하지 않는다(data/talk/card-text.json leadAbout)");
    const cards = readFileSync(new URL("../app/plan/talk/TalkCards.tsx", import.meta.url), "utf8");
    // 카드에 실린 혜택(주소지별 감면율 — 서버가 계산해 싣는다)은 그대로 넘긴다 · 없으면 넘기지 않는다
    assert.match(cards, /card\.kind === "region"\) return live \? <div[^>]*data-talk-card="region"><TalkRegionCard onSay=\{onSay\} \{\.\.\.\(card\.benefit \? \{ benefit: card\.benefit \} : \{\}\)\} \/><\/div> : null;/, "TalkCards — 살아 있는 카드만 · 고른 글은 onSay 길 · 혜택은 카드에 실린 것만");
    const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
    assert.match(talk, /card\.kind === "region" \? card\.id === regionLive/, "Talk — 살아 있는 지역 카드는 liveRegionCard 가 정한다");
    const view = readFileSync(new URL("../components/talk-region-card.tsx", import.meta.url), "utf8");
    const code = view.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    assert.doesNotMatch(code, /[가-힣]/, "화면 부품에 한글 글을 직접 적지 않는다(이름 · 끝말은 표와 lib/providers/region-card.ts 에서)");
    assert.equal((code.match(/\bonSay\((?!text:)/g) ?? []).length, 1, "보내는 곳은 한 곳");
    assert.match(code, /onSay\(regionPickSaid\(sido, unit\)\)/, "보내는 글 = regionPickSaid");
    assert.match(code, /data-region-pick=\{regionPickSaid\(open(?:, unit)?\)\}/, "줄마다 보낼 글이 화면에 적혀 있다(화면 규칙이 읽는다)");
    assert.doesNotMatch(code, /type="submit"|data-region-save/, "저장 단추 없음 — 누르면 곧바로");
    // AI 가 읽는 도구 설명 — 지역을 물은 다음 차례(손님 말이 지역뿐)에 같은 서비스로 다시 찾으라고 적혀 있다(카드가 보낸 글이 그 차례의 손님 말)
    const [find] = tools.pricedProviderTools({ apply: false });
    assert.match(find.description ?? "", /asks the founder which area and shows an area picker, and your turn ends/, "도구 설명: 지역을 묻고 차례가 끝난다");
    assert.match(find.description ?? "", /next message is an area[^.]*call this tool again with the same service/, "도구 설명: 지역 답이 오면 같은 서비스로 다시");
    assert.match(String((find as { when?: string }).when ?? ""), /answers the service's own question about which area/, "도구를 부를 때: 지역 물음의 답");
    // 미리보기 가짜 AI 가 '물은 다음 차례'를 알아보는 글 = 서비스 표의 묻는 줄(한 곳이 바뀌면 같이 바뀌게)
    const fake = readFileSync(new URL("./synthetic-e2e/fake-anthropic.mjs", import.meta.url), "utf8");
    assert.ok(fake.includes(`aiBefore.includes(${JSON.stringify(askRegion)})`), "scripts/synthetic-e2e/fake-anthropic.mjs 의 묻는 줄이 서비스 표(askRegion)와 같다");
  });

  console.log(failed ? `\n${failed}개 규칙이 깨졌어요` : "\n모든 규칙 통과");
  process.exit(failed ? 1 : 0);
}
void main();
