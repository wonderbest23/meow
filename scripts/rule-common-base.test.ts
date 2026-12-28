import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ArtifactDeps } from "../lib/artifacts/service";
import type { DocumentAsk, MiniappAsk } from "../lib/artifacts/author";
import type { DocSpec } from "../lib/artifacts/types";
import type { CommonBaseInput } from "../lib/talk/common-base";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 공통 기준 — 맡긴 일은 무엇이든 네 가지를 나란히 놓고 한다: ① 하려는 것 ② 우리 가게 ③ 어느 가게나 지킬 것 ④ 찾은 곳.
 * 2026-12-27 사장님: "리뷰답글도 매번 달라야하고 … 경쟁가게 가격조사도 어디서 찾았는지 … 근무표도 표준이랑 사업에맞는 커스텀도 별도 아닌가" →
 *   "애초에 맨 위에 공통 기준을 사업이라는 메커니즘으로 … 내가 세세하게 수정해 주는 게 아니라". 일감마다 고치면 47번째 일감에서 또 빠진다 — 그래서 규칙은 일감이 아니라 표와 길에 건다.
 *   1) 표    지금 되는 일감은 모두 한 일(job)에 꼭 한 번 · 일감의 첫 말과 이어지는 말이 그 일로 잡힌다 · 지킬 것은 확인된 줄만
 *   2) 재료  상태 덩어리에 네 가지가 있다 · 표에 없는 말에는 아무것도 붙지 않는다
 *   3) 맨 위  지침에서 역할 바로 다음
 *   4) 쓰는 쪽  문서 · 미니앱을 따로 쓰는 AI 도 같은 네 가지와 손님 말을 받는다(짐작은 짐작이라고) · 개인 식별 정보는 가린다
 *   5) 확인  다 쓴 문서에 빠진 ③ · ④ 를 코드가 붙인다 — 밖으로 보내는 글 · 고친 문서 · 다른 문서에는 붙이지 않는다
 *   6) 근거  지킬 것마다 공식 주소 · 확인한 날 · 끝나는 날 · 날마다 다시 읽기
 *   7) 초안  손님이 복사해 보내는 글을 거르기가 지우지 않는다(가게 이름 줄 · 글마다 같은 맺음말)
 *   9) 읽기  이번 말이 어느 일인지 뜻으로 — 편하게 친 말 70개 가운데 낱말은 1개만 맞혔다
 *   10) 못 읽은 차례  읽는 AI 가 늦거나 실패해도 지킬 것이 비지 않는다 — 확인한 줄을 모두 건네고 답하는 AI 가 뜻으로 고른다(2026-12-28 운영 첫 마디: 최저임금을 못 짚음)
 * 실제 AI · 네트워크 0
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 3).join(" ") : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const TODAY = "2026-12-27", LOOK = { today: TODAY };
const SHOP = { title: "퇴근길 반찬가게", about: "저녁 반찬 묶음을 파는 반찬가게를 해요" };

async function main() {
  const base = await import("../lib/talk/common-base");
  const { STANDARDS, standardsFor, standardWatch } = await import("../lib/facts/standards");
  const { EXPLORE_TASKS } = await import("../lib/explore/tasks");
  const { EXPLORE_TASK_DETAILS } = await import("../lib/explore/task-details");
  const { TALK_RULES } = await import("../lib/talk/prompt");
  const { makeDocument, makeMiniapp } = await import("../lib/artifacts/service");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const { documentUser, miniappUser, DOCUMENT_AUTHOR_RULES, MINIAPP_AUTHOR_RULES } = await import("../lib/artifacts/author");
  const ready = EXPLORE_TASKS.filter((task) => task.status === "ready");
  const owner = (id: string) => base.COMMON_JOBS.filter((job) => id in job.tasks);

  await rule("1-1) 지금 되는 일감은 모두 표에 꼭 한 번 — 새 일감을 더하면 표에도 넣어야 한다", () => {
    for (const task of ready) assert.equal(owner(task.id).length, 1, `${task.id}(${task.title}) — data/talk/common-base.json 의 한 일에 꼭 한 번`);
    for (const job of base.COMMON_JOBS) for (const id of Object.keys(job.tasks)) assert.ok(ready.some((task) => task.id === id), `${id} — 지금 되는 일감이 아니다`);
  });
  await rule("1-2) 일감이 대화에 보내는 첫 말이 그 일로 잡힌다", () => {
    for (const task of ready) {
      const [job] = owner(task.id), hit = base.jobOf(task.say);
      if (job.flow) assert.ok(!hit || hit.job.flow, `${task.id} — 자기 길이 있는 일에 다른 일의 재료가 붙는다(${hit?.job.id})`);
      else assert.equal(hit?.task, task.id, `${task.id} 「${task.say}」 → ${hit?.task ?? "없음"}`);
    }
  });
  await rule("1-3) 직접 친 말도 — 버튼을 누르지 않은 손님", () => {
    const typed: Array<[string, string]> = [
      ["별점 1점 후기에 답글 좀 달아 줘", "review-reply"], ["우리 동네 반찬집들 가격 얼마나 받는지 다른 가게 가격 좀", "rival-price"], ["알바 시간표 짜야 되는데", "work-schedule"],
      ["알바 뽑는 공고 하나", "hiring-post"], ["단골한테 보낼 문자 하나 써 줘", "regular-message"], ["이번 달 알바비 계산해 줘", "wage-calc"], ["배달앱 수수료 얼마야", "channel-compare"],
      ["제일 싼 곳 찾아 줘 용기 200개", "low-price"], ["부가세 말고 세금 언제 내", "tax-calendar"], ["메뉴판 하나 만들자", "menu-board"],
    ];
    for (const [said, want] of typed) assert.equal(base.jobOf(said)?.task, want, `「${said}」`);
  });
  await rule("1-4) 일마다 비어 있는 칸이 없다 · 지킬 것은 확인된 표의 줄만 · 표의 모든 줄이 어딘가에 쓰인다", () => {
    const ids = new Set(STANDARDS.map((row) => row.id)), used = new Set<string>();
    for (const job of base.COMMON_JOBS.filter((item) => !item.flow)) {
      assert.ok(job.reader && job.own?.length, `${job.id} — 누가 쓰는지(reader) · 우리 가게 값(own)`);
      assert.ok(job.out || job.form?.length || job.id === "labor", `${job.id} — 가게에서 쓰는 결과면 표준 칸(form)`);
      for (const id of job.must ?? []) { assert.ok(ids.has(id), `${job.id} — ${id} 는 data/facts/standards.json 에 없다`); used.add(id); }
    }
    assert.deepEqual([...ids].filter((id) => !used.has(id)), []);
  });

  await rule("2-1) 상태 덩어리 — 일마다 네 가지가 나란히", () => {
    for (const task of ready) {
      const [job] = owner(task.id), state = base.commonBaseState([task.say], LOOK);
      if (job.flow) { assert.equal(state, "", `${task.id} — 자기 길이 있는 일`); continue; }
      assert.ok(state.startsWith(base.COMMON_BASE_HEAD), task.id);
      for (const item of EXPLORE_TASK_DETAILS[task.id].get) assert.ok(state.includes(item), `${task.id} ① 받는 것`);
      assert.ok(state.includes(job.reader!), `${task.id} ① 누가 쓰나`);
      for (const item of job.own!) assert.ok(state.includes(item), `${task.id} ② ${item}`);
      if (job.each) assert.ok(state.includes(job.each), `${task.id} ② 하나하나 따로`);
      assert.match(state, /③ 어느 가게나 지킬 것/, task.id);
      for (const row of standardsFor(job.must ?? [], TODAY, undefined, [task.say])) assert.ok(state.includes(row.say) && state.includes(row.law), `${task.id} ③ ${row.id}`);
      if (job.found) assert.ok(state.includes("④ 찾은 곳") && state.includes(job.found), `${task.id} ④`);
      assert.equal(base.draftTurn(`[상태]\n${state}\n[오늘]`), Boolean(job.out), `${task.id} — 밖으로 보내는 글`);
    }
  });
  await rule("2-1b) 이번 부탁에 닿지 않는 지킬 것은 따라오지 않는다 — 휴무 안내문에 환불 규정 없음", () => {
    const refund = STANDARDS.find((row) => row.id === "online-refund")!;
    assert.ok(!base.commonBaseState(["설 연휴에 쉰다고 가게 문에 붙일 안내문 하나 써줘요"], { ...LOOK, read: { task: "notice-text" } }).includes(refund.say));
    for (const said of ["교환이랑 환불 안내 문구 써 줘", "택배로 보낸 건 어떻게 되는지 자주 묻는 질문에 넣어 줘"]) assert.ok(base.commonBaseState([said], { ...LOOK, read: { task: "notice-text" } }).includes(refund.say), said);
    assert.ok(base.commonBaseState(["스마트스토어 안내 문구 써 줘", "환불은 안 받는다고 적어 줘"], { ...LOOK, read: { task: "notice-text" } }).includes(refund.say), "이어진 말");
  });
  await rule("2-1c) 다가오는 공휴일 — 확인된 날짜를 놓아 준다 · 표가 끝나면 말하지 않는다 · 세금 마감 표와 같은 날", async () => {
    const { HOLIDAYS, holidayLine } = await import("../lib/facts/holidays"), { isClosedDay } = await import("../lib/facts/tax-basics");
    const ask = ["설 연휴에 쉰다고 가게 문에 붙일 안내문 하나 써줘요"];
    assert.ok(base.commonBaseState(ask, { ...LOOK, read: { task: "notice-text" } }).includes("설 연휴 2월 6일(토)~2월 9일(화)"), base.commonBaseState(ask, { ...LOOK, read: { task: "notice-text" } }));
    assert.ok(base.commonBaseAsk({ ...LOOK, said: ask, read: { task: "notice-text" } }).includes("설 연휴 2월 6일(토)~2월 9일(화)"), "문서를 쓰는 쪽도");
    assert.ok(!holidayLine("2027-02-10").includes("설 연휴") && holidayLine("2027-02-08").includes("설 연휴"), "지난 날은 빠진다");
    assert.equal(holidayLine("2028-01-01"), "");
    // 손님이 이름을 말한 날은 멀어도 놓아 준다
    for (const [said, want] of [["추석 휴무 안내 써 줘", "추석 연휴 9월 14일(화)~9월 16일(목)"], ["어린이날 행사 공지", "어린이날 5월 5일(수)"], ["크리스마스 이벤트 문구", "성탄절 12월 25일(토)"]] as const) { assert.ok(holidayLine(TODAY, said).includes(want), said); assert.ok(base.commonBaseState([said], { ...LOOK, read: { task: "notice-text" } }).includes(want), said); }
    assert.ok(!holidayLine(TODAY, "메뉴 설명 써 줘").includes("추석"));
    for (const item of HOLIDAYS) for (let at = new Date(`${item.from}T00:00:00Z`); at.toISOString().slice(0, 10) <= item.to; at.setUTCDate(at.getUTCDate() + 1)) assert.ok(isClosedDay(new Date(at)), `${item.name} ${at.toISOString().slice(0, 10)}`);
    assert.equal(base.commonBaseState(["안녕"], LOOK), "", "일이 아니면 달력도 없다");
  });
  await rule("1-5) 낱말로 볼 때 — 앞 낱말의 끝과 뒤 낱말의 처음이 이어진 것은 그 낱말이 아니다", () => {
    for (const said of ["병원 가야 해서 오늘은 쉬어요", "직원 가게 앞에서 만났어요", "이 사업도 지원 가능한가요"]) assert.notEqual(base.jobOf(said)?.task, "cost-sheet", said);
    for (const said of ["원가표 만들어 줘", "원 가 표 만들어 줘", "김밥 원가 계산해 줘"]) assert.equal(base.jobOf(said)?.task, "cost-sheet", said);
    assert.equal(base.jobOf("설 연휴 휴무 공지 써 줘")?.task, "notice-text");
  });
  await rule("2-2) 이어지는 말에도 — 값만 말한 둘째 말", () => {
    for (const task of ready.filter((item) => !owner(item.id)[0].flow)) assert.ok(base.commonBaseState([task.say, "네, 공덕역 근처고 15,000원이에요"], LOOK).includes(EXPLORE_TASK_DETAILS[task.id].get[0]), task.id);
    // 새 부탁이 오면 새 일로
    assert.match(base.commonBaseState(["직원 주간 근무표를 짜 줘", "이번엔 리뷰 답글 써 줘"], LOOK), /손님 글에 답하기/);
  });
  await rule("2-3) 표의 일이 아니면 아무것도 붙지 않는다(범용 대화는 예전 그대로)", () => {
    for (const said of ["안녕", "주말에 볼 만한 영화 추천해 줘", "부산 가는 기차 시간 알려 줘", "카페 창업하고 싶어요", ""]) assert.equal(base.commonBaseState([said], LOOK), "", said);
    assert.equal(base.commonBaseState([], LOOK), "");
  });

  await rule("3) 지침의 맨 위 — 역할 바로 다음 · 네 가지가 모두 · 손님에게 이 말을 꺼내지 않는다", () => {
    assert.deepEqual(TALK_RULES.slice(0, 2).map((item) => item.id), ["role", "base"]);
    const text = TALK_RULES[1].text;
    assert.equal(text, base.COMMON_BASE_RULE);
    for (const word of ["① 하려는 것", "② 우리 가게", "③ 어느 가게나 지킬 것", "④ 찾은 곳", "side by side", "never name these four things"]) assert.ok(text.includes(word), word);
  });

  /** 받은 부탁을 적어 두는 가짜 작성자 */
  const spy = (spec: DocSpec, input: CommonBaseInput) => {
    const asks: DocumentAsk[] = [], apps: MiniappAsk[] = [];
    const deps: ArtifactDeps = { store: new MemoryArtifactStore(), image: null, business: async () => "파는 것: 저녁 반찬 묶음", base: () => input, author: { document: async (ask) => { asks.push(ask); return spec; }, miniapp: async (ask) => { apps.push(ask); return "<!doctype html><html lang=\"ko\"><head><title>x</title></head><body><p>근무표</p></body></html>"; } } };
    return { deps, asks, apps };
  };
  const PAPER = (title: string, text: string): DocSpec => ({ title, sections: [{ title: "표", blocks: [{ type: "paragraph", text }] }] });
  const make = (deps: ArtifactDeps, title: string, brief: string, more: { format?: "pdf" | "pptx" | "docx"; artifactId?: string } = {}) => makeDocument(deps, { ownerHash: "o", planId: null, title, brief, format: more.format ?? "pdf", ...(more.artifactId ? { artifactId: more.artifactId } : {}) });
  const specOf = (made: Awaited<ReturnType<typeof make>>) => { assert.ok(made.ok, JSON.stringify(made)); const content = made.version.content; assert.ok(content.kind === "document"); return content.spec; };
  const names = (spec: DocSpec) => spec.sections.map((section) => section.title);
  const SCHEDULE = ["직원 주간 근무표를 짜 줘", "저는 14시부터 21시, 알바 A는 화요일이 안 되고 B는 금요일이 안 돼요. 제 번호는 900101-1234567"];

  await rule("4-1) 문서를 따로 쓰는 AI 도 손님 말 그대로 · 지킬 것 · 찾은 곳을 받는다(대화를 보지 못하므로)", async () => {
    const { deps, asks } = spy(PAPER("직원 주간 근무표", "표"), { ...LOOK, said: SCHEDULE });
    await make(deps, "직원 주간 근무표", "표로 만들기");
    const user = documentUser(asks[0]);
    assert.ok(user.includes("A는 화요일이 안 되고 B는 금요일이 안 돼요"), "손님 말");
    assert.ok(!user.includes("1234567"), "개인 식별 정보는 가린다");
    for (const row of standardsFor(["rest-break", "weekly-holiday"], TODAY, undefined, [])) assert.ok(user.includes(row.say), row.id);
    assert.ok(user.includes("[공통 기준]"));
    const found = spy(PAPER("근처 반찬값 비교표", "표"), { ...LOOK, said: ["근처 경쟁 가게의 가격을 조사해 줘"], found: [{ title: "마포구 반찬가게 메뉴", url: "https://www.example.com/shop?id=1", snippet: "달걀말이 4,500원" }] });
    await make(found.deps, "근처 반찬값 비교표", "표로");
    assert.match(documentUser(found.asks[0]), /④ 찾은 곳\(2026년 12월 27일에 본 것\)\n- 마포구 반찬가게 메뉴 \| example\.com \| 달걀말이 4,500원/);
  });
  await rule("4-2) 미니앱도 같은 재료 · 쓰는 쪽 지침이 네 가지를 함께 보라고 한다 · 표에 없는 일은 손님 말만", async () => {
    const { deps, apps } = spy(PAPER("x", "x"), { ...LOOK, said: SCHEDULE });
    await makeMiniapp(deps, { ownerHash: "o", planId: null, title: "근무표 앱", brief: "근무표를 고칠 수 있게" });
    assert.ok(miniappUser(apps[0]).includes("[공통 기준]"));
    for (const text of [DOCUMENT_AUTHOR_RULES, MINIAPP_AUTHOR_RULES]) assert.match(text, /\[공통 기준\]/);
    const other = base.commonBaseAsk({ ...LOOK, said: ["조카 생일 카드 만들어 줘"] });
    assert.ok(other.includes("조카 생일 카드") && !other.includes("③"), other);
  });
  await rule("4-3) 저장된 짐작은 '손님이 말한 것'으로 넘기지 않는다", async () => {
    const { businessNote } = await import("../lib/talk/documents");
    const note = businessNote({ known: [{ label: "파는 것", value: "저녁 반찬 묶음" }], guessed: [{ label: "파는 곳", value: "스마트스토어" }] }, [{ label: "상품 · 서비스", value: "저녁 반찬 묶음" }, { label: "파는 곳", value: "스마트스토어" }]);
    assert.match(note, /파는 것: 저녁 반찬 묶음/);
    assert.match(note, /스마트스토어/);
    for (const line of note.split("\n").filter((item) => item.includes("스마트스토어"))) assert.match(line, /짐작/, line);
  });

  await rule("5-4) 어떤 경우에만 맞는 지킬 것 — 가게 자리 계약 줄은 그 경우라고 적어 놓고, 다른 계약서 끝에 붙지 않는다", async () => {
    // 2026-12-27 독립 대조: '납품 계약서 좀 봐줘' · '프랜차이즈 계약서 읽어줘'의 결과 끝에 월세 · 권리금 줄 넷이 붙었다
    const lease = STANDARDS.filter((row) => row.id.startsWith("lease-"));
    assert.ok(lease.length >= 4 && lease.every((row) => row.only), "가게 자리 계약 줄은 모두 어떤 경우인지 적는다");
    for (const said of ["납품 계약서 좀 봐줘", "프랜차이즈 계약서 읽어줘"]) for (const read of [{ task: "contract-read" }, { task: null }, undefined]) {
      const state = base.commonBaseState([said], { ...LOOK, read });
      for (const row of lease) assert.ok(!state.includes(`- ${row.say}`) , `${said} — 어떤 경우인지 없이 실린 ${row.id}`);
      const { deps } = spy(PAPER("계약서 요약", "납품 대금은 다음 달 10일에 받아요"), { ...LOOK, said: [said], read });
      const text = JSON.stringify(specOf(await make(deps, "납품 계약서 요약", "계약서에서 볼 곳")));
      for (const row of lease) assert.ok(!text.includes(row.say), `${said} — 문서 끝에 ${row.id}`);
    }
    assert.ok(base.commonBaseState(["임대차 계약서 읽어줘"], { ...LOOK, read: { task: "contract-read" } }).includes(lease[0]!.say), "AI 는 가게 자리 계약이면 쓸 수 있다");
  });
  const remind = (title: string, brief: string, said: string[], read?: CommonBaseInput["read"], body = "내용") => base.mustReminder(PAPER(title, body), { title, brief, said, found: [], ...LOOK, read });
  await rule("5-5) 알려 드릴 지킬 것은 제목으로 — 긴 부탁 글에 스친 낱말로 정하지 않는다", () => {
    const rest = STANDARDS.find((row) => row.id === "rest-break")!.say;
    for (const [title, brief, said] of [["손님 응대 매뉴얼", "인사말, 주문 받는 법, 근무표 보는 법, 마감 정리", "새로 온 알바한테 줄 매뉴얼 만들어줘"], ["우리 가게 손익 정리", "월세, 재료비, 알바 급여 계산, 순이익", "한 달 손익 좀 정리해줘"]] as const) for (const read of [{ task: null }, undefined]) assert.equal(remind(title, brief, [said], read), "", title);
    assert.ok(remind("직원 주간 근무표", "표로", ["직원 주간 근무표를 짜 줘"]).includes(rest), "근무표에는 알린다");
    assert.ok(remind("직원 주간 근무표", "표로", ["직원 주간 근무표를 짜 줘", "표로 만들어 줘"], { task: null }).includes(rest), "이어진 짧은 말을 못 알아들었어도 제목이 근무표다");
  });
  await rule("5-6) 종이에는 코드가 지킬 것을 붙이지 않는다 — 사장님께 드리는 말은 사장님만 보는 답에만(모든 일 × 읽음 · 못 읽음)", async () => {
    // 2026-12-27 독립 대조 두 번: '영수증 리뷰 이벤트 안내' 끝에 장부 규정 · 직원에게 주는 '급여명세서'와 손님에게 주는 '간이영수증' 끝에 사장님용 안내
    const papers: Array<[string, string, string]> = [["영수증 리뷰 이벤트 안내", "event-notice", "tax-papers"], ["영수증 지참 시 할인 안내", "event-notice", "tax-papers"], ["김민지 12월 급여명세서", "wage-calc", "wage"], ["김민지 급여 지급 내역", "wage-calc", "wage"], ["간이영수증", "receipt-sort", "tax-papers"], ["직원 근무표 안내문", "notice-text", "schedule"], ["알바 근로계약서", "labor-contract", "labor"],
      ...ready.map((task): [string, string, string] => [task.title, task.id, ""])];
    for (const [title, task] of papers) for (const read of [{ task, shop: "mine" }, { task: null }, undefined] as CommonBaseInput["read"][]) {
      const { deps } = spy(PAPER(title, "내용"), { ...LOOK, said: [`${title} 만들어 줘`], read }), made = await make(deps, title, `${title} 만들어 줘`);
      assert.deepEqual(names(specOf(made)), ["표"], `${title} · ${JSON.stringify(read)}`);
    }
    // 밖으로 내보이는 글이면 대화로도 알리지 않는다(닿지 않는 이야기)
    for (const title of ["영수증 리뷰 이벤트 안내", "영수증 지참 시 할인 안내", "영수증 정리 이벤트 공지"]) for (const read of [{ task: "event-notice", shop: "mine" }, { task: null }, undefined] as CommonBaseInput["read"][]) assert.equal(remind(title, "만들어 줘", [`${title} 만들어 줘`], read), "", title);
    for (const said of ["영수증 리뷰 이벤트 안내 만들어 줘", "영수증 지참 시 할인 안내 써 줘"]) assert.equal(base.jobOf(said)?.job.out, true, `못 읽은 차례의 낱말 — ${said}`);
    // 처음 만든 문서에 빠졌으면 대화로 알린다 — 도구가 답 끝에 붙인다
    const w = spy(PAPER("직원 주간 근무표", "월 A"), { ...LOOK, said: SCHEDULE }), { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
    const turn = { say: [], question: "", cards: 0, tail: [] as string[] };
    await ARTIFACT_TOOLS.find((tool) => tool.name === "make_document")!.run!({ ownerHash: "o".repeat(64), planId: null, said: SCHEDULE, history: [], emit: () => {}, artifacts: w.deps, turn } as never, { title: "직원 주간 근무표", format: "pdf", request: "표로" }, "c1");
    assert.ok(turn.tail.join("\n").startsWith(`${base.MUST_TITLE}이에요.\n- `) && turn.tail.join("\n").includes("30분"), turn.tail.join("\n"));
  });
  await rule("7-4) 손님으로 가는 이야기는 다른 가게의 일이 아니다 — 내 가게로 읽은 일에 저장된 사업이 빠지지 않는다", async () => {
    const { aboutOtherShop, savedAsideState } = await import("../lib/talk/business-line");
    const shop = { title: "우리 꽃집", about: "동네에서 꽃집을 해요" };
    for (const chat of ["점심에 치킨 먹으려고요", "퇴근하고 헬스장 등록하려고요", "주말에 네일 받으려고요", "우리 가게 옆에 카페 새로 생겼던데 가보려고요", "가방 하나 사려고요", "카페에서 좀 쉬려고요"]) for (const [say, task] of [["리뷰 답글 써 줘", "review-reply"], ["설 연휴 휴무 안내 써 줘", "notice-text"], ["직원 근무표 짜 줘", "work-schedule"]] as const) for (const read of [{ task, shop: "mine" }, undefined] as CommonBaseInput["read"][])
      assert.deepEqual([aboutOtherShop(shop, [chat, say], read), savedAsideState(shop, [chat, say], read)], [false, ""], `${chat} → ${say} · ${JSON.stringify(read)}`);
    // 그 장사를 하겠다는 말은 그대로 다른 사업이다
    for (const plan of ["치킨집 해보려고요", "네일숍 차리려고요", "카페로 바꾸려고요", "카페 창업 준비 중이에요", "헬스장 하나 열고 싶어요", "치킨집을 할까 해요"]) assert.equal(aboutOtherShop(shop, [plan, "단골 문자 써 줘"], { task: "regular-message", shop: "new" }), true, plan);
  });
  await rule("7-5) 다른 가게 일 — 손님 자기 가게에 대해 한 말을 그 가게의 사실이라고 넘기지 않는다", () => {
    const said = ["우리 꽃집은 장미 한 다발 35000원에 팔고 일요일은 쉬어요", "친구 카페 메뉴판 만들어 줘. 아메리카노 3000원, 라떼 3500원"];
    const ask = base.commonBaseAsk({ ...LOOK, said, read: { task: "menu-board", shop: "other" }, otherShop: true });
    assert.match(ask, /손님 자기 가게 이야기도 섞여 있을 수 있다: 그 다른 가게에 대해 한 말만 그 가게의 사실로 쓰고[^\n]*\n- 우리 꽃집은/);
    assert.ok(!base.commonBaseAsk({ ...LOOK, said, read: { task: "menu-board", shop: "mine" } }).includes("섞여 있을 수 있다"));
    // 거꾸로도 — 친구 가게 이야기를 하다 우리 가게 일로 돌아온 차례
    const back = ["친구 카페 리뷰 답글 써 줘. 친구네는 월요일 휴무고 아메리카노 3000원이래", "우리 가게 휴무 안내문 써 줘"];
    assert.match(base.commonBaseAsk({ ...LOOK, said: back, read: { task: "notice-text", shop: "mine" } }), /② 우리 가게[^\n]*다른 가게에 대해 한 말은 우리 가게의 사실로 쓰지 않는다/);
  });
  await rule("7-3) 그림을 그리는 AI 에게도 다른 가게 일이면 저장된 사업의 값을 넘기지 않는다", () => {
    const source = readFileSync(new URL("../lib/artifacts/server.ts", import.meta.url), "utf8");
    assert.match(source, /const business = async \(\) => \(input\.base\?\.\(\)\?\.otherShop \? "" : input\.business\(\)\)/);
    assert.ok(!/business: input\.business[^(]/.test(source), "걸러지지 않은 값을 바로 넘기는 곳이 없다");
  });
  await rule("5-1) 가게에서 쓰는 문서 — 지킬 것이 빠졌으면 대화로 알리고, 이미 적혔으면 알리지 않는다", async () => {
    const bare = await make(spy(PAPER("직원 주간 근무표", "월 A, 화 B"), { ...LOOK, said: SCHEDULE }).deps, "직원 주간 근무표", "표로");
    assert.deepEqual(names(specOf(bare)), ["표"]); assert.ok(bare.ok); assert.match(bare.remind ?? "", /4시간 일하면 30분/);
    const full = await make(spy(PAPER("직원 주간 근무표", "4시간 일하면 쉬는 시간 30분 · 주휴수당은 주 15시간부터 · 근로계약서와 같은 시간"), { ...LOOK, said: SCHEDULE }).deps, "직원 주간 근무표", "표로");
    assert.ok(full.ok && !full.remind);
  });
  await rule("5-2) 찾은 값이 든 문서 — 찾은 곳이 하나도 없으면 붙는다", async () => {
    const found = [{ title: "검색에 나오기만 한 글", url: "https://other.example.org/x" }, { title: "마포구 반찬가게 메뉴", url: "https://www.example.com/a", snippet: "달걀말이 4,500원" }, { title: "마포구 반찬가게 메뉴", url: "https://www.example.com/b", snippet: "콩나물 3,000원" }];
    const input = { ...LOOK, said: ["근처 경쟁 가게의 가격을 조사해 줘", "표로 정리해 줘"], found };
    const spec = specOf(await make(spy(PAPER("근처 반찬값 비교표", "달걀말이 4,500원"), input).deps, "근처 반찬값 비교표", "표로"));
    assert.deepEqual(spec.sections.at(-1), { title: base.FOUND_TITLE, blocks: [{ type: "bullets", items: ["마포구 반찬가게 메뉴 (example.com)", "2026년 12월 27일에 본 것이에요."] }] });
    assert.deepEqual(names(specOf(await make(spy(PAPER("근처 반찬값 비교표", "달걀말이 4,500원, 찾은 곳 당근"), input).deps, "근처 반찬값 비교표", "표로"))), ["표"]);
    assert.deepEqual(names(specOf(await make(spy(PAPER("근처 반찬값 비교표", "값 없음"), { ...input, found: [] }).deps, "근처 반찬값 비교표", "표로"))), ["표"], "찾은 곳이 없으면 지어내지 않는다");
    assert.deepEqual(names(specOf(await make(spy(PAPER("근처 반찬값 비교표", "값 없음"), { ...input, found: found.slice(0, 1) }).deps, "근처 반찬값 비교표", "표로"))), ["표"], "검색에 나오기만 한 곳은 근거가 아니다");
  });
  await rule("5-3) 붙이지 않는 곳 — 밖으로 보내는 글 · 발표 자료 · 고친 문서 · 이야기하던 일과 다른 문서", async () => {
    const out = spy(PAPER("견적서", "20개 280,000원"), { ...LOOK, said: ["견적서 초안을 써 줘"] });
    assert.deepEqual(names(specOf(await make(out.deps, "견적서", "써 줘"))), ["표"], "밖으로 보내는 글");
    const ppt = spy(PAPER("직원 주간 근무표", "월 A"), { ...LOOK, said: SCHEDULE });
    assert.deepEqual(names(specOf(await make(ppt.deps, "직원 주간 근무표", "발표 자료로", { format: "pptx" }))), ["표"], "발표 자료");
    const menu = spy(PAPER("5월 행사 안내", "날짜와 자리"), { ...LOOK, said: [...SCHEDULE, "5월 행사 안내 한 장도 만들어 줘"] });
    assert.deepEqual(names(specOf(await make(menu.deps, "5월 행사 안내", "한 장"))), ["표"], "다른 문서");
    let text = "월 A";
    const edit = spy(PAPER("직원 주간 근무표", "월 A"), { ...LOOK, said: SCHEDULE });
    edit.deps.author.document = async () => PAPER("직원 주간 근무표", text);
    const first = await make(edit.deps, "직원 주간 근무표", "표로"); assert.ok(first.ok);
    text = "월 B";
    assert.deepEqual(names(specOf(await make(edit.deps, "직원 주간 근무표", "월요일은 B로", { artifactId: first.summary.id }))), ["표"], "고친 문서 — 부탁한 것만 바뀐다");
    const again = await make(edit.deps, "직원 주간 근무표", "화요일은 C로", { artifactId: first.summary.id }); assert.ok(!("remind" in again && again.remind), "고친 문서 — 처음에 알린 것을 되풀이하지 않는다");
  });

  await rule("6-1) 지킬 것마다 근거 조문 · 공식 주소 · 확인한 날 · 겹치지 않는 이름", () => {
    assert.equal(new Set(STANDARDS.map((row) => row.id)).size, STANDARDS.length);
    for (const row of STANDARDS) {
      assert.ok(row.law && row.say && row.covered.length, row.id);
      assert.match(row.checked, /^20\d\d-\d\d-\d\d$/, row.id);
      assert.ok(row.watch.length, `${row.id} — 다시 읽을 공식 주소`);
      for (const watch of row.watch) { assert.ok(watch.must.length, row.id); for (const url of watch.urls) assert.match(new URL(url).hostname, /(^|\.)(law|moel|nts|korea)\.go\.kr$|(^|\.)korea\.kr$/, `${row.id} ${url}`); }
      assert.ok(row.covered.some((word) => row.say.replace(/\s+/g, "").includes(word.replace(/\s+/g, ""))), `${row.id} — 이 줄 스스로는 '적힌 것'으로 보여야 한다`);
    }
  });
  await rule("6-1b) 예외가 있는 규정은 예외까지 적고, 적은 조문은 모두 날마다 다시 읽는다", () => {
    const row = (id: string) => STANDARDS.find((item) => item.id === id)!, urls = (id: string) => decodeURIComponent(row(id).watch.flatMap((watch) => watch.urls).join(" "));
    // 맞춤 케이크 · 주문 제작 — 미리 알리고 글로 동의받으면 무르기를 거절할 수 있다(시행령 제21조)
    assert.match(row("online-refund").say, /주문받아 따로 만드는 것은 미리 알리고 글로 동의받은 때만/); assert.match(urls("online-refund"), /시행령&joNo=002100/);
    // 약속한 시간을 넘긴 일에 더 주는 것은 시간제 직원 — 하루 종일 일하는 직원은 하루 8시간 · 한 주 40시간을 넘긴 때다
    assert.match(row("extra-pay").say, /하루 8시간이나 한 주 40시간을 넘긴 일\(시간제 직원은 약속한 시간을 넘긴 일\)/); for (const jo of ["joNo=005000", "joNo=005600", "joNo=000600"]) assert.ok(urls("extra-pay").includes(jo), jo);
  });
  await rule("6-2) 끝난 줄 · 공식 글이 바뀐 줄은 쓰지 않는다 · 날마다 확인이 이 표도 읽는다(운영 서버의 6시간 다시 읽기에는 싣지 않는다)", async () => {
    assert.deepEqual(standardsFor(["min-wage"], "2028-01-01", undefined, []), []);
    assert.deepEqual(standardsFor(["min-wage", "rest-break"], TODAY, new Set(["standard:rest-break"]), []).map((row) => row.id), ["min-wage"]);
    const { watchItems } = await import("../lib/facts/benefits");
    const daily = watchItems(TODAY, { standards: true }).map((item) => item.id), live = watchItems(TODAY).map((item) => item.id);
    for (const item of standardWatch(TODAY)) { assert.ok(daily.includes(item.id), item.id); assert.ok(!live.includes(item.id), item.id); }
    assert.match(read("scripts/facts-watch.mts"), /standards: true/);
  });

  await rule("7-1) 가게 일을 맡긴 말에는 저장된 가게가 지금 사업이다 — 글에 다른 업종 낱말이 섞여도(누구 가게인지는 읽는 AI 가 읽는다)", async () => {
    const { savedAsideState } = await import("../lib/talk/business-line");
    // 2026-12-27 예시를 만들며: 단골 문자에 '김치'가 들어가자 '지금 사업 아님'이 붙어 '(광고)퇴근길 반찬가게' 줄이 통째로 지워졌다
    for (const said of [["단골 손님께 보낼 문자 문구를 써 줘", "근처 카페 커피 쿠폰을 같이 드려요"], ["리뷰 답글을 써 줘. '꽃집 옆이라 찾기 쉬웠어요. 네일숍 들렀다 샀어요'"], ["우리 가게 소개 글 써 줘. 옆 빵집 손님도 와요"]]) assert.equal(savedAsideState(SHOP, said, { task: "review-reply", shop: "mine" }), "", said.join(" / "));
    // 다른 사업을 말했으면 예전 그대로
    assert.notEqual(savedAsideState(SHOP, ["동네에 작은 꽃집을 열고 싶어요", "가게 소개 글 써 줘"]), "", "앞서 다른 사업을 하겠다고 했다");
    assert.notEqual(savedAsideState(SHOP, ["우리 꽃집 리뷰 답글 써 줘"]), "", "이번 말이 다른 가게를 말한다");
  });
  await rule("7-1b) 남의 가게 · 새로 열 가게의 일은 저장된 가게의 일이 아니다 — 읽었을 때도 못 읽었을 때도", async () => {
    // 2026-12-27 독립 대조: 맡긴 일이면 모두 내 가게로 봤더니 저장된 꽃집에 아래 다섯이 모두 묶였다. 누구 가게인지는 낱말이 아니라 뜻이라 읽는 AI 가 함께 읽는다
    const { savedAsideState, aboutOtherShop } = await import("../lib/talk/business-line"), FLOWER = { title: "망원동 꽃집", about: "동네에서 작은 꽃집을 해요" };
    const others: Array<[string, string, "other" | "new"]> = [
      ["친구 카페 리뷰 답글 써줘", "review-reply", "other"], ["동생네 치킨집 알바 공고 써줘", "hiring-post", "other"], ["아는 언니 네일샵 단골 문자 써줘", "regular-message", "other"],
      ["치킨집 해보려고 하는데 원가 계산해줘", "cost-sheet", "new"], ["카페 열려고 하는데 영업신고 뭐부터 해", "permit-check", "new"],
    ];
    for (const [said, task, shop] of others) for (const read of [{ task, shop }, { task }, undefined]) {
      assert.notEqual(savedAsideState(FLOWER, [said], read), "", `「${said}」 ${JSON.stringify(read)}`);
      assert.equal(aboutOtherShop(FLOWER, [said], read), true, `「${said}」 ${JSON.stringify(read)} — 저장된 값을 싣지 않는다`);
    }
    // 업종 낱말이 없거나 업종이 같아도 읽었으면 안다 · 가게 이야기가 아닌 말은 다른 가게의 일도 아니다
    assert.equal(aboutOtherShop(FLOWER, ["친구 가게 리뷰 답글 좀 써 줘"], { task: "review-reply", shop: "other" }), true);
    assert.equal(aboutOtherShop({ title: "꽃집", about: "꽃집 하고 싶어요" }, ["친구 꽃집 리뷰 답글 써줘"], { task: "review-reply", shop: "other" }), true);
    assert.equal(aboutOtherShop(FLOWER, ["치킨 먹고 싶다"], { task: null, shop: "none" }), false);
    // 저장된 사업이 곧 새로 열 가게인 손님 · 남의 가게 일을 마치고 내 가게로 돌아온 말
    assert.equal(savedAsideState(FLOWER, ["꽃집 열려고 하는데 뭐부터 해"], { task: "todo-order", shop: "new" }), ""); assert.equal(savedAsideState(FLOWER, ["가게 자리 계약서 봐 줘"], { task: "contract-read", shop: "new" }), "");
    assert.equal(savedAsideState(FLOWER, ["친구 카페 리뷰 답글 써줘", "이제 우리 가게 알바 공고 써줘"], { task: "hiring-post", shop: "mine" }), "");
    // 내 가게 일이면 글에 섞인 다른 업종은 상관없다
    for (const said of ["네일숍 들렀다 샀다는 리뷰에 답글 써줘", "옆 카페랑 같이 하는 행사 안내문 써줘"]) for (const task of ["review-reply", "event-notice"]) assert.equal(savedAsideState(FLOWER, [said], { task, shop: "mine" }), "", said);
    // 재료 · 문서 — 저장된 가게의 값을 섞지 않는다
    const said = [others[0]![0]], look = { ...LOOK, read: { task: "review-reply", shop: "other" as const }, otherShop: true };
    assert.ok(base.commonBaseState(said, look).includes("② 그 가게(저장된 사업이 아니라") && !base.commonBaseState(said, look).includes("저장된 것은 그대로"));
    const { deps, asks } = spy(PAPER("친구 카페 메뉴판", "표"), { ...look, said }); await make(deps, "친구 카페 메뉴판", "메뉴판");
    assert.ok(!documentUser(asks[0]!).includes("저녁 반찬 묶음"), "저장된 사업 메모를 넘기지 않는다"); assert.ok(documentUser(asks[0]!).includes("② 그 가게("));
  });
  await rule("7-1c) 보낼 글을 쓰는 차례에는 누구 가게인지 못 읽었어도 손님 글의 줄을 지우지 않는다", async () => {
    const { savedAsideState } = await import("../lib/talk/business-line"), { runTalkTurn } = await import("../lib/talk/engine"), { TALK_TOOLS } = await import("../lib/talk/tools");
    const said = "단골 손님께 문자 써줘. 옆 카페 쿠폰도 같이 드려요", DRAFT = "(광고)퇴근길 반찬가게\n이번 주 새 반찬이 나왔어요. 옆 카페 쿠폰도 함께 드려요.";
    const aside = savedAsideState(SHOP, [said]); assert.notEqual(aside, "", "못 읽은 차례 — 다른 업종 낱말이 있어 표시가 붙는다");
    const run = async (state: string) => {
      const events: TalkEvent[] = [], context = { ownerHash: "rule-common-base", planId: null, said: [said], store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], emit: (event: TalkEvent) => { events.push(event); }, turn: {} } as unknown as TalkToolContext;
      const model: TalkModel = async (request) => { request.onText(DRAFT); return { ok: true, content: [], text: "", calls: [] } as unknown as Awaited<ReturnType<TalkModel>>; };
      await runTalkTurn({ message: said, history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
      return events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")!.text;
    };
    assert.ok((await run(`[지금 상태]\n${aside}\n${base.commonBaseState([said], LOOK)}`)).includes("(광고)퇴근길 반찬가게"));
  });
  await rule("7-2) 글마다 같은 맺음말은 다시 씀이 아니다 · 답을 통째로 다시 쓴 것은 여전히 한 번", async () => {
    const { uniqueBlocks } = await import("../lib/talk/repeat-blocks");
    const replies = ["답글 세 개를 써 봤어요.", "1. 달걀말이를 맛있게 드셨다니 기뻐요. 내일도 같은 시간에 부쳐 둘게요.", "다음에도 정성껏 준비하겠습니다. 감사합니다.", "2. 양이 적으셨다니 아쉬워요. 큰 통도 있으니 말씀해 주세요.", "다음에도 정성껏 준비하겠습니다. 감사합니다."];
    assert.deepEqual(uniqueBlocks(replies, { drafts: true }), replies);
    assert.deepEqual(uniqueBlocks([...replies, ...replies], { drafts: true }), replies, "통째로 다시 쓴 답");
    // 답글마다 인사 · 본문 · 맺음말을 빈 줄로 나눠 써도 인사가 저마다 남는다(2026-12-27 독립 대조: 아홉 덩어리가 다섯이 됐다)
    const hello = "안녕하세요, 동네 꽃집이에요. 소중한 리뷰 남겨 주셔서 정말 감사합니다.", bye = "다음에도 싱싱한 꽃으로 준비해 두겠습니다.";
    const parted = ["장미가 오래갔다니 기뻐요.", "배송이 늦어 속상하셨죠. 다음엔 한 시간 먼저 나설게요.", "포장을 예쁘게 봐 주셔서 힘이 나요."].flatMap((body) => [hello, body, bye]);
    assert.deepEqual(uniqueBlocks(parted, { drafts: true }), parted);
    assert.deepEqual(uniqueBlocks([...parted, ...parted], { drafts: true }), parted, "통째로 다시 쓴 답");
    assert.deepEqual(uniqueBlocks([hello, parted[1]!, bye, hello, parted[1]!, bye], { drafts: true }), [hello, parted[1]!, bye], "답글 하나를 다시 쓴 답");
    const { dropRepeatedBlocks } = await import("../lib/talk/repeat-blocks"), whole = parted.join("\n\n");
    assert.equal(dropRepeatedBlocks(`답글을 써 봤어요.\n\n${whole}\n\n${whole}`, { drafts: true }), `답글을 써 봤어요.\n\n${whole}`, "첫머리 한 줄은 빼고 다시 쓴 답");
    // 흐르는 동안 — 한 번 보인 글이 줄어들지 않는다
    for (let at = 1, shown = 0; at <= whole.length; at++) { const now = dropRepeatedBlocks(whole.slice(0, at), { drafts: true }).trimEnd().length; assert.ok(now >= shown, whole.slice(at - 20, at)); shown = now; }
    // 끝난 답을 화면이 자를 때도 엔진이 남긴 맺음말을 다시 지우지 않는다
    const { talkBubbles } = await import("../lib/talk/stream-events");
    assert.equal(talkBubbles(replies.join("\n\n"), undefined).join("\n").split("다음에도 정성껏").length, replies.join("\n").split("다음에도 정성껏").length);
  });
  await rule("7-2b) 보낼 글이 아니면 도구 뒤에 질문만 다시 써도 한 번", async () => {
    const { uniqueBlocks, dropRepeatedBlocks } = await import("../lib/talk/repeat-blocks");
    // 2026-12-27 독립 대조: 안내 문단 + 번호 질문 뒤에 같은 번호 질문만 다시 쓴 답이 두 번 보였다(전에는 한 번)
    const guide = "가게 자리를 볼 때는 유동 인구와 월세를 함께 보는 게 좋아요. 지금 생각하는 동네가 있으면 거기부터 볼게요.", ask = "1. 어느 동네를 생각하세요?\n2. 월세는 얼마까지 괜찮으세요?";
    assert.deepEqual(uniqueBlocks([guide, ask, ask]), [guide, ask]);
    assert.equal(dropRepeatedBlocks([guide, ask, "찾아봤어요.", ask].join("\n\n")), [guide, ask, "찾아봤어요."].join("\n\n"));
  });
  await rule("7-3) 엔진 — 보낼 글을 쓰는 차례에는 글마다 같은 문장이 남고, 도구 앞뒤로 다시 쓴 글은 한 번", async () => {
    const { runTalkTurn } = await import("../lib/talk/engine");
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const END = "다음에도 정성껏 준비하겠습니다.", DRAFT = `리뷰마다 답글을 써 봤어요.\n\n첫째 리뷰\n달걀말이를 맛있게 드셨다니 기뻐요. ${END}\n\n둘째 리뷰\n양이 적으셨다니 아쉬워요. 큰 통도 있어요. ${END}`;
    const said = "리뷰 답글을 써 줘";
    const turn = async (state: string, steps: Array<{ text: string; call?: string }>) => {
      const events: TalkEvent[] = []; let at = 0;
      const context = { ownerHash: "rule-common-base", planId: null, said: [said], store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-27T03:00:00Z"), emit: (event: TalkEvent) => { events.push(event); } } as unknown as TalkToolContext;
      const model: TalkModel = async (request) => { const step = steps[at++]; request.onText(step.text); return { ok: true, content: [], text: "", calls: step.call ? [{ id: `c${at}`, name: step.call, input: {} }] : [], stopReason: step.call ? "tool_use" : "end_turn", usage: null }; };
      await runTalkTurn({ message: said, history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 4 });
      return events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")!.text;
    };
    const count = (text: string) => text.split(END).length - 1, state = `[지금 상태]\n${base.commonBaseState([said], LOOK)}`;
    assert.equal(count(await turn(state, [{ text: DRAFT }])), 2, "글마다 같은 맺음말");
    assert.equal(count(await turn(state, [{ text: DRAFT, call: "list_tasks" }, { text: DRAFT }])), 2, "다시 쓴 글은 한 번(그 안의 맺음말 둘은 그대로)");
    assert.equal(count(await turn("[지금 상태]", [{ text: DRAFT }])), 1, "보낼 글이 아닌 차례는 예전 규칙 그대로");
  });

  await rule("8) 쓰는 곳 — 대화가 재료를 싣고, 문서를 쓰는 길에 손님 말과 찾은 곳을 넘긴다", () => {
    const route = read("app/api/talk/route.ts");
    assert.match(route, /report \? "" : commonBaseState\(context\.said, /);
    assert.match(route, /base: \(\) => \(\{ said: context\.said, found: context\.searched\?\.list\(\)/);
  });

  await rule("9-1) 이번 말은 뜻으로 읽는다 — 표에 없는 낱말로 말해도 그 일의 네 가지가 붙고, 읽은 것이 낱말보다 먼저다", () => {
    const natural: Array<[string, string, string]> = [
      ["손님이 별로였다고 써놨는데 뭐라고 답해야 돼", "review-reply", "reply"], ["김밥 한 줄 만드는 데 얼마 드는지 따져봐줘", "cost-sheet", "money"], ["알바 둘인데 누가 언제 나올지 정리해줘", "work-schedule", "schedule"],
      ["공덕역 근처 반찬가게들은 얼마에 파는지 알아봐서 표로 만들어줘요", "rival-price", "find-compare"], ["자주 오시는 분들께 새 메뉴 나왔다고 보내고 싶어", "regular-message", "send-message"],
    ];
    for (const [said, task, job] of natural) {
      const state = base.commonBaseState([said], { ...LOOK, read: { task } }), hit = base.jobInPlay([said], { task })!;
      assert.equal(hit.job.id, job, `「${said}」`); assert.equal(hit.now, true);
      assert.ok(state.includes(hit.job.name), `「${said}」 → 그 일의 재료`);
      const ask = base.commonBaseAsk({ title: "표", brief: "", said: [said], found: [], ...LOOK, read: { task } } as CommonBaseInput);
      assert.ok(ask.includes(said), "문서를 쓰는 AI 에게도 같은 일로");
    }
    assert.equal(base.commonBaseState(["직원 주간 근무표를 짜 줘", "근데 내일 서울 날씨 어때?"], { ...LOOK, read: { task: null } }), "", "표의 일이 아니라고 읽었으면 앞말의 일로 넘겨짚지 않는다");
    assert.match(base.commonBaseState(["직원 주간 근무표를 짜 줘", "민지는 화목 저녁이요"], LOOK), /근무표/, "못 읽었으면(늦음 · 실패) 앞말의 낱말로");
  });
  await rule("9-2) 읽는 AI — 가장 싼 모델에 표와 손님 말만(개인 정보는 가림) · 버튼 말이면 부르지 않음 · 실패해도 대화는 그대로", async () => {
    const { readTalkJob, readJobAnswer, needsReading, READ_JOB_RULES } = await import("../lib/talk/read-job");
    const { modelFor } = await import("../lib/llm/models");
    for (const task of ready) assert.ok(READ_JOB_RULES.includes(`- ${task.id}: ${task.title}`), `읽는 표에 ${task.id}`);
    const asked: Array<{ url: string; body: Record<string, any> }> = [], real = globalThis.fetch, beta = process.env.INTAKE_BETA_SAFETY; delete process.env.INTAKE_BETA_SAFETY;
    let reply: () => Response | Promise<Response> = () => new Response("{}", { status: 500 });
    globalThis.fetch = (async (url: unknown, init: RequestInit) => { asked.push({ url: String(url), body: JSON.parse(String(init.body)) }); return reply(); }) as typeof fetch;
    const says = (task: string, shop = "mine") => () => new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ task, shop }) }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
    const config = { provider: "anthropic" as const, apiKey: "k", model: modelFor("talk") };
    try {
      reply = says("review-reply");
      assert.deepEqual(await readTalkJob(config, ["리뷰 봐 줘", "손님 번호는 010-1234-5678이고 주민번호 900101-1234567, 별로였다고 써놨어 뭐라고 해"]), { task: "review-reply", shop: "mine" });
      assert.equal(asked.length, 1); const body = asked[0]!.body, sent = JSON.stringify(body);
      assert.equal(body.model, modelFor("reader")); assert.ok(!sent.includes("900101-1234567"), "주민등록번호 모양은 가린다");
      // 답 모양은 지침의 글로 간다(틀을 따로 보내면 하루의 첫 마디가 준비하다 끊긴다 — scripts/rule-llm-short-wait-no-schema.test.ts). 표에 없는 답은 아래처럼 코드가 버린다
      const shape = JSON.parse(String(typeof body.system === "string" ? body.system : body.system[0].text).split("출력 스키마: ")[1]!);
      assert.deepEqual(shape.properties.task.enum.toSorted(), [...ready.map((task) => task.id), "none"].toSorted(), "표에 있는 답만 고른다");
      assert.deepEqual(shape.properties.shop.enum.toSorted(), ["mine", "new", "none", "other"], "누구 가게 일인지도 함께");
      reply = says("review-reply", "other"); assert.deepEqual(await readTalkJob(config, ["친구 카페 리뷰에 답글 써줘"]), { task: "review-reply", shop: "other" });
      reply = says("none", "none"); assert.deepEqual(await readTalkJob(config, ["오늘은 비도 오고 좀 지치네요"]), { task: null, shop: "none" });
      asked.length = 0;
      for (const task of ready) assert.deepEqual(await readTalkJob(config, [task.say]), { task: task.id }, `버튼 말 ${task.id}`);
      assert.equal(await readTalkJob(config, ["안녕"]), undefined); assert.equal(asked.length, 0, "버튼 말 · 첫 인사에는 부르지 않는다");
      for (const bad of [() => new Response("x", { status: 500 }), () => { throw new TypeError("끊김"); }, says("없는-일감"), () => new Response(JSON.stringify({ content: [{ type: "text", text: "글쎄요" }], stop_reason: "end_turn" }), { status: 200 })]) { reply = bad; assert.equal(await readTalkJob(config, ["알바 둘인데 누가 언제 나올지 정리해줘"]), undefined, "못 읽으면 undefined — 낱말로 본다"); }
    } finally { globalThis.fetch = real; if (beta !== undefined) process.env.INTAKE_BETA_SAFETY = beta; }
    assert.deepEqual(readJobAnswer({ task: "none" }), { task: null }); assert.deepEqual(readJobAnswer({ task: "faq-answer", shop: "남의 가게" }), { task: "faq-answer" }, "모르는 답은 버린다"); assert.equal(readJobAnswer(null), undefined); assert.equal(needsReading(["리뷰 답글", "네"]), true, "이어지는 짧은 말은 앞말과 함께 읽는다");
  });
  await rule("9-3) 쓰는 곳 — 한 번 읽은 것이 재료 · 저장된 가게 · 문서 쓰는 AI 셋에 똑같이 간다 · 결과를 전하는 차례에는 읽지 않는다", () => {
    const route = read("app/api/talk/route.ts");
    assert.match(route, /const reading = report \? null : withUsageContext\(/);
    assert.match(route, /savedAsideState\(current\?\.business \?\? null, context\.said, job, missed\)/);
    assert.equal(route.match(/read: job, missed, otherShop: elsewhere/g)?.length, 2, "재료 · 문서");
    assert.match(route, /elsewhere = !report && aboutOtherShop\(current\?\.business \?\? null, context\.said, job\)/);
    assert.ok(route.indexOf("const reading =") < route.indexOf("await loadBusiness(") && route.indexOf("job = reading ? await reading : undefined") > route.indexOf("await loadBusiness("), "다른 준비와 나란히 — 기다리는 시간이 겹친다");
  });

  await rule("10-1) 못 읽은 차례 — 확인한 줄이 모두, 어느 일의 것인지와 함께 답하는 AI 에게 간다(문서 쓰는 AI 에게도) · 손님이 어떻게 말했든", () => {
    const all = base.COMMON_JOBS.flatMap((job) => (job.must ?? []).map((id) => ({ job, id })));
    assert.ok(all.length > 20);
    for (const said of ["1월부터 일할 평일 저녁 알바 구하는 글 써줘요. 5시부터 9시까지고 시급은 10500원이요", "별로였다는데 뭐라고 하지", "단골들한테 새 메뉴 나왔다고 쫙 돌리고 싶은데", "직원 주간 근무표를 짜 줘"]) {
      const state = base.commonBaseState([said], { ...LOOK, missed: true }), ask = base.commonBaseAsk({ ...LOOK, said: [said], missed: true });
      for (const { job, id } of all) for (const row of standardsFor([id], TODAY, undefined, [said])) for (const [where, text] of [["답하는 AI", state], ["문서 쓰는 AI", ask]] as const) {
        const line = text.split("\n").find((item) => item.includes(row.say));
        assert.ok(line, `${where} 「${said}」 ${id}`); assert.ok(line.includes(row.law), `${id} 근거`);
        if (where === "답하는 AI" && !base.jobOf(said)) assert.ok(line.includes(job.name), `${id} — ${job.name} 의 줄이라고 적는다`);
      }
      assert.ok(state.startsWith(base.COMMON_BASE_HEAD), said);
    }
    assert.match(base.commonBaseState(["1월부터 일할 평일 저녁 알바 구하는 글 써줘요. 시급은 10500원이요"], { ...LOOK, missed: true }), /2027년 1월 1일부터 10,700원/);
  });
  await rule("10-2) 못 읽은 차례가 아니면 그대로 — 표의 일이 아니라고 읽은 말 · 읽을 까닭이 없던 인사에는 아무것도 붙지 않는다 · 숨긴 줄(held)과 끝난 줄은 못 읽은 차례에도 없다", () => {
    for (const said of ["오늘은 비도 오고 좀 지치네요", "안녕"]) { assert.equal(base.commonBaseState([said], { ...LOOK, read: { task: null } }), ""); assert.equal(base.commonBaseState([said], LOOK), ""); }
    const one = STANDARDS.find((row) => row.id === "min-wage")!;
    assert.ok(!base.commonBaseState(["알바 구해요"], { ...LOOK, missed: true, held: new Set(["standard:min-wage"]) }).includes(one.say));
    assert.ok(!base.commonBaseState(["알바 구해요"], { today: "2028-01-01", missed: true }).includes(one.say));
    assert.match(read("app/api/talk/route.ts"), /missed = Boolean\(reading\) && !job && needsReading\(saidNow\)/, "읽으려다 못 읽은 차례만 — 버튼 말 · 첫 인사 · 결과 차례는 아니다");
  });

  await rule("10-3) 못 읽은 차례 — 저장된 가게 일인지 모르면 모른다고 적고 답하는 AI 가 대화로 정한다. '이 가게 아님'은 다른 가게라고 보일 수 있을 때만", async () => {
    const { savedAsideState, savedAsideIn, aboutOtherShop, SAVED_ASIDE_HEAD, SAVED_UNSURE_HEAD } = await import("../lib/talk/business-line");
    const { dropSavedBusinessTie } = await import("../lib/talk/customer-words");
    const HIRING = "1월부터 일할 평일 저녁 알바 구하는 글 써줘요. 시급은 11000원이요", unsure = (said: string[]) => savedAsideState(SHOP, said, undefined, true);
    // 2026-12-28 운영: 앞서 한 부탁(홈페이지 · 블로그)의 낱말이 다른 업종으로 잡혀 저장된 가게에 '아님'이 붙었고, 가게 위치를 "말씀하신 적이 없어서" 비웠다
    // 앞서 정말 다른 사업을 말한 대화도 같은 칸이다 — 코드는 둘을 가를 수 없고(낱말 표로 가르려던 세 번의 독립 대조가 모두 FAIL), 대화를 읽는 AI 는 가른다
    for (const before of ["홈페이지 초안부터 만들어 줘", "앱 하나 만들어 줘", "영어로 번역해 줘", "세무사 사무실을 새로 열었는데 홈페이지 만들어 줘", "네일숍 이야기를 읽었어요"]) {
      const said = [before, HIRING], state = unsure(said);
      assert.ok(savedAsideState(SHOP, said).startsWith(SAVED_ASIDE_HEAD), `${before} — 못 읽은 것이 아니면 예전 그대로`);
      assert.ok(state.startsWith(`${SAVED_UNSURE_HEAD} ${SHOP.title}`), `${before} — 모른다고 적는다`); assert.ok(!state.includes(SAVED_ASIDE_HEAD), before);
      assert.match(state, /use its saved facts/); assert.match(state, /different shop or a new business[^.]*do not use/); assert.match(state, /general question/);
      const draft = `${SHOP.title} 평일 저녁 알바 구해요.`; assert.deepEqual(savedAsideIn(state), []);
      assert.equal(dropSavedBusinessTie(draft, { names: savedAsideIn(state), message: HIRING }), draft, "가게 이름이 든 줄을 지우지 않는다");
    }
    // 이번 말이 다른 가게라고 말한 차례는 못 읽었어도 '아님' — 문서에도 저장된 값을 싣지 않는 것과 같은 판단(aboutOtherShop)
    for (const said of [["네일숍 차리려고요", "단골 문자 써 줘"], ["꽃집 하려는데 이름 지어 줘"], ["세무사인데 홈페이지 만들어 줘"], ["홈페이지 만들어 드려요"]]) {
      assert.ok(aboutOtherShop(SHOP, said), said.join(" / ")); assert.ok(unsure(said).startsWith(SAVED_ASIDE_HEAD), said.join(" / "));
    }
    for (const said of [["알바 구하는 글 써줘요"], ["우리 반찬가게 메뉴판 만들어 줘"]]) assert.equal(unsure(said), "", "저장된 가게 일이 분명하면 아무것도 붙지 않는다");
    assert.equal(savedAsideState(null, ["홈페이지 초안부터 만들어 줘", HIRING], undefined, true), "");
  });
  await rule("10-4) 못 읽었는데 앞말의 낱말로 일이 잡힌 차례 — 그 일이 아닐 수 있다고 적고, 확인한 줄은 그 일과 상관없이 쓰게 한다", () => {
    for (const state of [base.commonBaseState(["직원 주간 근무표를 짜 줘", "별로였다는데 뭐라고 하지"], { ...LOOK, missed: true })]) {
      assert.match(state.split("\n")[0]!, /근무표/); assert.ok(!state.split("\n")[0]!.includes("이 칸은 없는 것으로 본다"), "머리가 ③ 까지 버리게 하지 않는다");
      assert.match(state.split("\n")[0]!, /③ 만 본다/); assert.match(state, /\[손님 글에 답하기\]/);
    }
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; } else console.log("\nrule-common-base ok");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
