import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import raw from "../data/documents/requirements.json";
import { FACT_FILES, checkFacts, seoulToday } from "../lib/business-facts";
import { businessCheckEnabled, businessCheckFromEnv } from "../lib/business-check/config";
import { businessNumberValid, cleanBusinessNumber } from "../lib/business-check/number";
import { ODCLOUD_STATUS_URL, odcloudBusinessCheck, readStatusResponse } from "../lib/business-check/odcloud";
import type { BusinessCheckPort } from "../lib/business-check/port";
import { attachFile, markHave, requirementsCard } from "../lib/documents/card";
import { checkRequirements, findRequirement, isPublicSource, requirementIds, requirements } from "../lib/documents/requirements";
import { businessCheckTool, DOCUMENT_TOOLS, documentChecklistTool, NOT_IN_TABLE_SAY } from "../lib/documents/tool";
import { talkDocuments } from "../lib/talk/documents";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import { cleanTalkCard } from "../lib/talk/storage";
import { readyTools, TALK_TOOLS, type TalkToolContext } from "../lib/talk/tools";
import { memoryWorkStore, type WorkStore } from "../lib/work/checklist";
import { demoAi } from "../lib/work/demo";
import { bundleDocuments } from "../lib/work/tool";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 서류 표(data/documents/requirements.json · lib/documents) · 사업자 확인(lib/business-check) 규칙 — 실제 AI 0원 · 실제 업체 호출 0(가짜 fetch).
 *   1) 표의 모든 줄에 공식 출처 주소(https · 공공 도메인 목록 안)와 확인 날짜 · 서류마다 떼는 곳(가진 것 말고는 공식 주소)
 *   2) 가리킨 사실(data/business-facts)이 있고 확인된 항목이며, 그 항목에서 가져온 서류의 근거 말이 답 안에 있다 — 틀리면 그 줄을 쓰지 않는다
 *   3) 일 id 가 도구 설명 · 입력 목록과 표에서 같다(표에서 만든다)
 *   4) 표에 없는 일은 '표에 없는 일'로 답하고 카드를 내지 않는다
 *   5) 표에 있는 일 → 체크리스트 카드(지금 서류 카드 틀). '있어요' · 파일 올리기 · 묶음까지 한 저장소에서
 *   6) 저장한 대화의 카드도 칸이 남는다(공공 주소만)
 *   7) 사업자번호 — 10자리 + 검증 숫자, 손님이 말한 번호만 조회
 *   8) 열쇠(또는 스위치)가 없으면 사업자 확인 도구가 AI 에게 가지 않는다 · 스위치 표에 secret 줄
 *   9) 조회 요청 모양 · 응답 읽기(공식 Swagger 모양) · 결과 · 말 · 기록에 열쇠가 없다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const TODAY = seoulToday();
const FACTS = checkFacts(FACT_FILES, TODAY).facts.filter((fact) => fact.status === "verified");
const NOW = new Date("2026-12-08T03:00:00Z");
let ids = 0;

function context(said: string, over: { store?: WorkStore; documents?: boolean } = {}) {
  const events: TalkEvent[] = [], say: string[] = [];
  const store = over.store ?? memoryWorkStore();
  const documents = over.documents === false ? undefined : talkDocuments({ operator: true, deps: { ai: demoAi(), store, now: () => NOW, today: () => "2026-12-08", newId: () => `dreq${++ids}` }, message: said, business: async () => [] });
  const ctx: TalkToolContext = {
    ownerHash: "owner-docs", planId: null, said: [said], store: { loadPlan: async () => null, save: async () => { throw new Error("사업 저장은 하지 않는다"); } },
    remoteAvailable: false, now: () => NOW, emit: (event) => events.push(event), turn: { say, question: "", cards: 0 }, ...(documents ? { documents } : {}),
  };
  return { ctx, events, say, store };
}
const docCards = (events: TalkEvent[]) => events.flatMap((event) => (event.type === "card" && event.card.kind === "documents" ? [event.card] : []));

/** 검증 숫자가 맞는 번호를 만든다(앞 9자리 → 끝자리) */
function withCheck(nine: string) {
  for (let last = 0; last <= 9; last++) if (businessNumberValid(`${nine}${last}`)) return `${nine}${last}`;
  throw new Error("검증 숫자를 못 만듦");
}

async function main() {
  await rule("1) 모든 줄에 공식 출처(https · 공공 도메인)와 확인 날짜, 서류마다 떼는 곳 — 가진 것이 아니면 공식 주소", () => {
    const { rows, issues } = checkRequirements(raw, TODAY, FACTS);
    assert.deepEqual(issues, [], "표 검사 문제");
    assert.equal(rows.length, (raw as unknown[]).length, "모든 줄이 검사를 지난다");
    assert.ok(rows.length >= 8, "일이 8개 이상");
    for (const row of rows) {
      assert.ok(row.sources.length > 0 && row.sources.every((source) => source.url.startsWith("https://") && isPublicSource(source.url)), `${row.id}: 출처`);
      assert.match(row.checkedAt, /^\d{4}-\d{2}-\d{2}$/, `${row.id}: 확인 날짜`);
      assert.ok(row.checkedAt <= TODAY && row.recheckBy >= TODAY, `${row.id}: 확인 날짜가 미래가 아니고 다시 확인 날이 안 지났다`);
      for (const doc of row.documents) {
        assert.ok(doc.where.name.trim().length >= 2, `${row.id}/${doc.id}: 떼는 곳 이름`);
        if (doc.who !== "own") assert.ok(doc.where.url && isPublicSource(doc.where.url), `${row.id}/${doc.id}: 떼는 곳 공식 주소`);
      }
    }
    for (const bad of ["http://www.gov.kr/x", "https://blog.naver.com/x", "https://www.gov.kr.evil.com/x", "https://namu.wiki/w/x"]) assert.equal(isPublicSource(bad), false, `${bad} 는 공식 주소가 아니다`);
    // 상가 임대차 메모 두 가지(설계 6-5) — 전자계약시스템은 공인중개사 거래만 · 확정일자는 관할 세무서장(제5조), 전자서명본은 세무서에 먼저 확인
    const lease = findRequirement("lease.commercial")!, fixed = findRequirement("lease.fixed-date")!;
    assert.ok(lease.notes.some((note) => /전자계약시스템/.test(note) && /공인중개사/.test(note)), "전자계약시스템 메모");
    assert.ok(fixed.notes.some((note) => /관할 세무서장/.test(note) && /제5조/.test(note)) && fixed.notes.some((note) => /전자서명/.test(note) && /세무서에 먼저 확인/.test(note)), "확정일자 메모");
    assert.ok(lease.documents.some((doc) => doc.name.startsWith("등기사항증명서")) && lease.documents.some((doc) => doc.name === "건축물대장"), "계약 때 확인할 등기 · 건축물대장");
  });

  await rule("2) 가리킨 사실이 없거나 · 근거 말이 답에 없거나 · 블로그 출처면 그 줄을 쓰지 않는다", () => {
    const base = JSON.parse(JSON.stringify(raw)) as Array<Record<string, unknown>>;
    const mail = base.find((row) => row.id === "mail-order")!;
    (mail.documents as Array<Record<string, unknown>>)[0].evidence = "지어낸 서류 이름";
    const lease = base.find((row) => row.id === "lease.commercial")!;
    (lease.sources as Array<Record<string, unknown>>).push({ url: "https://blog.naver.com/someone/1", title: "블로그" });
    const food = base.find((row) => row.id === "food.report")!;
    food.facts = ["permit.food.없는항목"];
    const hire = base.find((row) => row.id === "hire.employee")!;
    (hire.documents as Array<Record<string, unknown>>)[0].where = { name: "직접 써요" };
    const { rows, issues } = checkRequirements(base, TODAY, FACTS);
    for (const id of ["mail-order", "lease.commercial", "food.report", "hire.employee"]) {
      assert.ok(issues.some((issue) => issue.id === id), `${id} 문제를 찾는다`);
      assert.ok(!rows.some((row) => row.id === id), `${id} 는 쓰지 않는다`);
    }
  });

  await rule("3) 일 id 가 도구 설명 · 입력 목록과 표에서 같다(표에서 만든다 — 손으로 두 번 적지 않는다)", () => {
    const ids = requirements().map((row) => row.id);
    assert.deepEqual(requirementIds(), ids);
    const schema = documentChecklistTool.input_schema as { properties: { task: { enum: string[] } } };
    assert.deepEqual(schema.properties.task.enum, [...ids, "other"], "입력 목록 = 표 + other");
    const described = [...documentChecklistTool.description.matchAll(/([a-z0-9.-]+) = /g)].map((hit) => hit[1]);
    assert.deepEqual(described, ids, "설명의 일 목록 = 표");
    // 도구 표에는 한 줄 등록만(여럿이 같이 고치는 파일)
    const tools = read("lib/talk/tools.ts");
    assert.equal(tools.match(/\.\.\.DOCUMENT_TOOLS/g)?.length, 1, "lib/talk/tools.ts 에 ...DOCUMENT_TOOLS 한 줄");
    assert.ok(!/document_checklist|check_business_number/.test(tools), "도구 내용은 lib/documents/tool.ts 에만");
  });

  await rule("4) 표에 없는 일은 '표에 없는 일'로 답하고 카드를 내지 않는다(서류를 지어내지 않는다)", async () => {
    for (const task of ["other", "주류 수입업 신고", "", undefined]) {
      const { ctx, events, say } = context("주류 수입업 하려면 뭐가 필요해?");
      const out = await documentChecklistTool.run!(ctx, { task, asked: "주류 수입업" }, "call-x") as Record<string, unknown>;
      assert.equal(out.found, false); assert.equal(out.status, "not_in_table");
      assert.match(String(out.note), /not in 오늘창업's documents table/); assert.match(String(out.note), /Do not list documents/);
      assert.equal(docCards(events).length, 0, "카드 없음");
      assert.deepEqual(say, [NOT_IN_TABLE_SAY]);
    }
  });

  await rule("5) 상가 임대차 → 체크리스트 카드 · 있어요 · 파일 올리기 · 묶음이 한 저장소에서", async () => {
    const { ctx, events, store } = context("상가 임대차 계약하려면 뭐가 필요해?");
    const out = await documentChecklistTool.run!(ctx, { task: "lease.commercial" }, "call-lease") as Record<string, unknown>;
    assert.equal(out.found, true);
    const [card] = docCards(events);
    assert.ok(card, "서류 카드(지금 카드 종류 그대로)");
    const row = findRequirement("lease.commercial")!;
    assert.equal(card.card.task, "lease.commercial");
    assert.deepEqual(card.card.rows.map((entry) => entry.name), row.documents.map((doc) => doc.name), "줄 = 표의 서류");
    assert.ok(card.card.rows.every((entry) => entry.statusLabel === "아직"), "처음엔 모두 아직");
    for (const entry of card.card.rows) { const doc = row.documents.find((item) => item.id === entry.id)!; assert.equal(entry.link, doc.where.url, `${doc.name}: [떼러 가기] 주소 = 표`); }
    assert.equal(card.card.have, 0); assert.match(card.card.line, /있어요 0개/);
    const boardId = card.card.boardId;
    const had = await markHave(store, "owner-docs", boardId, "registry", NOW);
    assert.ok(had.ok && had.card.rows.find((entry) => entry.id === "registry")?.statusLabel === "있어요" && had.card.have === 1, "있어요 표시");
    const undo = await markHave(store, "owner-docs", boardId, "registry", NOW);
    assert.ok(undo.ok && undo.card.rows.find((entry) => entry.id === "registry")?.statusLabel === "아직", "다시 누르면 지운다");
    assert.equal((await markHave(store, "someone-else", boardId, "registry", NOW)).ok, false, "남의 판은 없는 판");
    const up = await attachFile(store, "owner-docs", boardId, "building", { id: "f1", name: "건축물대장.pdf", mime: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) }, NOW);
    assert.ok(up.ok && up.card.rows.find((entry) => entry.id === "building")?.statusLabel === "올렸어요" && up.card.ready === 1, "파일 올리면 올렸어요");
    const again = await attachFile(store, "owner-docs", boardId, "building", { id: "f2", name: "건축물대장2.pdf", mime: "application/pdf", bytes: new Uint8Array([1]) }, NOW);
    assert.ok(again.ok && again.card.rows.find((entry) => entry.id === "building")?.files.join() === "건축물대장2.pdf", "다시 올리면 새 파일로");
    const packed = await bundleDocuments({ store, today: () => "2026-12-08" }, { ownerHash: "owner-docs", board: boardId });
    assert.ok(packed.ok && packed.bundle.files.length === 1, "올린 파일이 묶음(→ 보관함)에 들어간다");
    // 세무사 글 판(task 없음)에는 이 손이 닿지 않는다
    assert.equal((await markHave(store, "owner-docs", "no-such-board", "x", NOW)).ok, false);
    // 서류 연결이 없으면(로그인 문을 못 지남) 도구도 없다
    const none = context("뭐가 필요해?", { documents: false });
    assert.ok(!readyTools(TALK_TOOLS, none.ctx).some((tool) => tool.name === "document_checklist"), "서류 연결 없으면 도구 없음");
    assert.ok(readyTools(TALK_TOOLS, ctx).some((tool) => tool.name === "document_checklist"), "로그인한 계정은 도구가 있다");
  });

  await rule("6) 저장한 대화의 카드도 칸이 남는다 — [떼러 가기]는 공공 주소만", async () => {
    const { ctx, events } = context("확정일자 받으려면?");
    await documentChecklistTool.run!(ctx, { task: "lease.fixed-date" }, "call-fixed");
    const [card] = docCards(events);
    const tampered = JSON.parse(JSON.stringify(card)) as Extract<TalkCard, { kind: "documents" }>;
    tampered.card.rows[0].link = "https://evil.example.com/phish";
    const kept = cleanTalkCard(JSON.parse(JSON.stringify(card))) as Extract<TalkCard, { kind: "documents" }>;
    assert.equal(kept.card.task, "lease.fixed-date"); assert.deepEqual(kept.card.notes, card.card.notes); assert.deepEqual(kept.card.sources, card.card.sources);
    assert.deepEqual(kept.card.rows.map((row) => row.link ?? null), card.card.rows.map((row) => row.link ?? null));
    const cleaned = cleanTalkCard(tampered) as Extract<TalkCard, { kind: "documents" }>;
    assert.equal(cleaned.card.rows[0].link, undefined, "공공 주소가 아니면 버린다");
    // 다시 그린 카드도 표와 같다
    assert.deepEqual(requirementsCard({ id: "b", revision: 1, updatedAt: NOW.toISOString(), unread: [], transcribed: false, task: "lease.fixed-date", rows: [] }).sources, findRequirement("lease.fixed-date")!.sources);
  });

  await rule("7) 사업자번호 — 10자리 + 검증 숫자, 손님이 이 대화에서 말한 번호만 조회한다", async () => {
    const good = withCheck("123456789");
    assert.ok(businessNumberValid(good));
    assert.ok(businessNumberValid(`${good.slice(0, 3)}-${good.slice(3, 5)}-${good.slice(5)}`), "줄표 모양도 받는다");
    assert.equal(businessNumberValid(`${good.slice(0, 9)}${(Number(good[9]) + 1) % 10}`), false, "검증 숫자가 틀리면 아니다");
    for (const bad of ["12345678", "12345678901", "abcdefghij", "", null]) assert.equal(cleanBusinessNumber(bad), null);
    let calls = 0;
    const port: BusinessCheckPort = { async status(numbers) { calls++; return { ok: true, items: numbers.map((number) => ({ number, state: "active" as const, taxType: "부가가치세 일반과세자", closedOn: null })) }; } };
    const tool = businessCheckTool(() => port);
    const said = context(`우리 거래처 사업자번호 ${good} 맞는지 봐 줘`);
    const ok = await tool.run!(said.ctx, { number: good }, "c1") as Record<string, unknown>;
    assert.equal(ok.status, "active"); assert.match(String(ok.line), /계속 사업 중 · 부가가치세 일반과세자/); assert.equal(said.say.at(-1), ok.line, "한 줄로 답한다");
    const notSaid = context("사업자 확인해 줘");
    assert.equal((await tool.run!(notSaid.ctx, { number: good }, "c2") as Record<string, unknown>).status, "refused", "손님이 말하지 않은 번호");
    const typo = `${good.slice(0, 9)}${(Number(good[9]) + 1) % 10}`;
    const wrong = context(`번호는 ${typo}`);
    assert.equal((await tool.run!(wrong.ctx, { number: typo }, "c3") as Record<string, unknown>).status, "invalid", "검증 숫자가 틀린 번호");
    assert.equal(calls, 1, "조회는 맞는 번호 한 번뿐");
  });

  await rule("8) 열쇠(또는 스위치)가 없으면 사업자 확인 도구가 AI 에게 가지 않는다 · 스위치 표에 on 줄(비밀값 이름 적힘)", () => {
    assert.equal(businessCheckEnabled({}), false);
    assert.equal(businessCheckEnabled({ BUSINESS_CHECK_ENABLED: "1" }), false, "스위치만 — 열쇠 없음");
    assert.equal(businessCheckEnabled({ BUSINESS_CHECK_ENABLED: "1", DATA_GO_KR_SERVICE_KEY: "  " }), false, "빈 열쇠");
    assert.equal(businessCheckEnabled({ DATA_GO_KR_SERVICE_KEY: "k" }), false, "열쇠만 — 스위치 꺼짐");
    assert.equal(businessCheckEnabled({ BUSINESS_CHECK_ENABLED: "1", DATA_GO_KR_SERVICE_KEY: "k" }), true);
    assert.equal(businessCheckFromEnv({}), null);
    const { ctx } = context("사업자번호 확인");
    const hasKey = Boolean(process.env.DATA_GO_KR_SERVICE_KEY && process.env.BUSINESS_CHECK_ENABLED);
    if (!hasKey) assert.ok(!readyTools(TALK_TOOLS, ctx).some((tool) => tool.name === "check_business_number"), "열쇠 없으면 도구 목록에 없다");
    assert.ok(DOCUMENT_TOOLS.some((tool) => tool.name === "check_business_number"), "도구 표에는 있다(열쇠가 들어오면 켜진다)");
    assert.ok(!readyTools([businessCheckTool(() => null)], ctx).length, "포트가 없으면 AI 에게 안 간다");
    const row = FEATURE_SWITCHES.find((item) => item.env === "BUSINESS_CHECK_ENABLED");
    // 2026-12-19 켬(열쇠가 운영 비밀값에 들어옴) — 줄은 on, 필요한 비밀값 이름은 그대로 적혀 있어야 한다
    assert.ok(row && row.state === "on" && row.secrets?.some((name) => name.startsWith("DATA_GO_KR_SERVICE_KEY")), "ops/feature-switches.ts 에 on 줄 + 필요한 비밀값 이름");
  });

  await rule("9) 조회 요청 · 응답 모양(공식 Swagger) — 결과 · 말 · 기록에 열쇠가 없다", async () => {
    const KEY = "SECRET-KEY-should-never-leak/+=";
    const sent: Array<{ url: string; init: RequestInit }> = [];
    const good = withCheck("220816251"), closed = withCheck("101010101"), ghost = withCheck("555555555");
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ status_code: "OK", request_cnt: 1, match_cnt: 1, data: [
        { b_no: good, b_stt: "계속사업자", b_stt_cd: "01", tax_type: "부가가치세 일반과세자", tax_type_cd: "01", end_dt: "" },
        { b_no: closed, b_stt: "폐업자", b_stt_cd: "03", tax_type: "부가가치세 간이과세자", tax_type_cd: "02", end_dt: "20240301" },
        { b_no: ghost, b_stt: "", b_stt_cd: "", tax_type: "국세청에 등록되지 않은 사업자등록번호입니다.", tax_type_cd: "", end_dt: "" },
      ] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const logs: string[] = [];
    const keep = { log: console.log, error: console.error, warn: console.warn };
    console.log = (...args: unknown[]) => logs.push(args.join(" ")); console.error = console.log; console.warn = console.log;
    try {
      const port = businessCheckFromEnv({ BUSINESS_CHECK_ENABLED: "1", DATA_GO_KR_SERVICE_KEY: KEY }, fakeFetch)!;
      const tool = businessCheckTool(() => port);
      const { ctx, say } = context(`${good} 이랑 ${closed} 확인`);
      const one = await tool.run!(ctx, { number: good }, "k1");
      const two = await tool.run!(ctx, { number: closed }, "k2") as Record<string, unknown>;
      assert.equal(sent.length, 2);
      assert.ok(sent[0].url.startsWith(`${ODCLOUD_STATUS_URL}?serviceKey=`), "끝점 · 열쇠는 serviceKey 쿼리");
      assert.equal(sent[0].init.method, "POST"); assert.deepEqual(JSON.parse(String(sent[0].init.body)), { b_no: [good] });
      assert.match(String(two.line), /폐업\(2024-03-01\)/);
      const thrown = odcloudBusinessCheck({ key: KEY, fetch: (async () => { throw new Error(`fetch failed ${ODCLOUD_STATUS_URL}?serviceKey=${KEY}`); }) as typeof fetch });
      const failed = await thrown.status([good]);
      const denied = await odcloudBusinessCheck({ key: KEY, fetch: (async () => new Response("no", { status: 401 })) as typeof fetch }).status([good]);
      const everything = JSON.stringify([one, two, say, failed, denied, logs]);
      assert.ok(!everything.includes(KEY) && !everything.includes(encodeURIComponent(KEY)), "결과 · 말 · 오류 · 기록에 열쇠가 없다");
      assert.deepEqual(failed, { ok: false, error: "unavailable" }); assert.deepEqual(denied, { ok: false, error: "rejected" });
    } finally { Object.assign(console, keep); }
    const parsed = readStatusResponse({ status_code: "OK", data: [{ b_no: ghost, b_stt_cd: "", tax_type: "국세청에 등록되지 않은 사업자등록번호입니다." }, { b_no: good, b_stt_cd: "02", tax_type: "면세사업자" }, { b_no: "x" }] });
    assert.ok(parsed.ok && parsed.items.length === 2 && parsed.items[0].state === "unregistered" && parsed.items[0].taxType === null && parsed.items[1].state === "suspended", "등록 안 됨 · 휴업 · 모양 틀린 줄은 버림");
    assert.deepEqual(readStatusResponse({ status_code: "ERROR" }), { ok: false, error: "bad_response" });
    // 소스에 열쇠 값이 없다 — 이름만
    for (const path of ["lib/business-check/config.ts", "lib/business-check/odcloud.ts", "lib/documents/tool.ts"]) assert.ok(!/serviceKey=[A-Za-z0-9%]{10,}/.test(read(path)), `${path}: 열쇠 값 없음`);
  });

  await rule("10) 펼친 줄의 손은 셋까지 — 새 창 링크는 noopener, 손마다 data-work-* 이름, 칩은 토큰 색 · 움직임 없음 · 카드 단추(TalkPill)는 쓰지 않는다", () => {
    const view = read("components/work-requirement-detail.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    const detail = view.slice(view.indexOf("export function RequirementDetail"), view.indexOf("export function RequirementNotes"));
    const hands = (detail.match(/<(a|button) [\s\S]*?<\/(a|button)>/g) ?? []).filter((hand) => hand.includes("className={styles.act}"));
    assert.equal(hands.length, 3, "떼러 가기 · 있어요 · 파일 올리기 — 셋");
    for (const hand of hands) assert.match(hand, /data-work-(go|have|upload)=""/, `손마다 이름: ${hand.slice(0, 40)}`);
    for (const link of view.match(/<a [^>]*>/g) ?? []) assert.match(link, /target="_blank" rel="noopener noreferrer"/, "새 창 링크는 noopener");
    assert.ok(!/TalkPill|AppButton/.test(view), "카드 단추 부품은 카드 틀에만(카드마다 단추 하나)");
    assert.match(detail, /hands && !official/, "공무원이 확인하는 서류(확인 필요)에는 있어요 · 올리기가 없다");
    const css = read("components/work-checklist-card.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const act = /\n\.act \{([^}]*)\}/.exec(css)?.[1] ?? "";
    assert.ok(act && !/#[0-9a-f]{3,8}\b|rgba?\(|transition|animation|transform/i.test(act), "칩은 토큰 색 · 움직임 없음");
    assert.match(read("components/work-checklist-card.tsx"), /card\.task \? <RequirementDetail row=\{row\} hands=\{hands\} \/>/, "서류 표 카드만 펼친 줄에 손이 생긴다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n서류 표 · 사업자 확인 규칙 통과");
}
void main();
