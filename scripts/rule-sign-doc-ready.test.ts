import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 서명할 문서는 다 채워진 문서다(2026-12-10 손님 대화 점검 16차 23 · 운영 rev 8e597963).
 *   a) '확인 필요'가 하나라도 남은 문서에는 서명 카드를 내지 않는다(자체 서명 링크 · 업체 서명 · 문서를 만든 차례 · 모음함 문서를 가리킨 차례 모두).
 *      칸은 셋 중 하나: 꼭 필요함(묻는다) · 코드가 정함(계약 체결일 = 오늘, 한국 시각) · 꼭 필요하지 않음(비면 그 줄을 뺀다).
 *   b) 법이 적으라고 한 칸은 첫 말의 묻는 목록에 모두(여섯 줄 안) — 빈 칸 검사가 물을 수 있는 칸 = 그 목록의 칸(#858 한 표 규칙 그대로).
 *      근거(국가법령정보센터 2026-12-10 확인): 근로기준법 제17조 ①② · 시행령 제8조 1호 · 기간제 및 단시간근로자 보호 등에 관한 법률 제17조 · 근로기준법 제43조 ②
 *   c) 법의 조건을 지어내지 않는다 — 주휴일 · 휴게시간 · 지급일을 손님이 말하지 않았으면 묻는다. '정하지 않았어요'는 기간의 정함이 없는 계약의 정해진 말
 *   d) 꼭 필요하지 않은 칸(업무 밖 4대 보험 · 연락처 · 생년월일 · 특약)이 비면 줄을 뺀다
 *   e) 꼭 필요한 칸이 남으면 문서 카드 + 그 칸만 묻는 글 하나(서명 카드 없음)
 *   ② 서명 칸('서명 또는 인')은 서명 전 늘 빈칸 · ③ 보기 시트 머리는 파일 종류 꼬리('.docx') 없이 · ④ 문서 글은 줄이 여는 괄호로 끝나지 않게(틀 글 '(' 앞 빈칸 없음 · 보기는 묶음 그리기)
 * 운영 모양(이 시험이 main 8e597963 에서 떨어진다): 4가지 목록에 답한 차례 → 문서 카드 + 서명 카드, 문서에 '확인 필요' 여덟 군데.
 * 칸(실제 AI 0 · 진짜 엔진 runTalkTurn + 가짜 AI 가 실제 도구를 부름 + 진짜 결과물 저장소 · 자체 서명 링크):
 *   {꼭 필요한 칸 열셋 하나씩 빠짐 · 다 줌} × {AI 길 셋: 바로 request_signature · make_document · make_document(fields)}
 *   + {새 칸 여섯 × 말씨 여섯 이상} × {AI 길 셋} — 서명 카드 ⇔ 문서에 '확인 필요' 0 · 묻는 글 = 빠진 칸만 · 서명 칸 빈칸 · 체결일 오늘
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T1 = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";
const T2_PROD = "알바생 이름은 김민지이고, 시급 11,000원에 월·수·금 오후 2시부터 6시까지 일해요. 12월 15일부터 시작해요. 가게 이름은 민지네커피, 대표자는 박서연, 가게 주소는 서울 마포구 월드컵로 10이에요.";
/** 꼭 필요한 칸마다 한 문장 — 하나씩 빼 본다 */
const PARTS: Record<string, string> = {
  worker_name: "알바생 이름은 김민지예요.",
  job: "하는 일은 음료 만들기와 계산이에요.",
  wage: "시급은 11,000원이에요.",
  pay_day: "월급날은 매달 10일이에요.",
  pay_method: "주는 방법은 계좌이체예요.",
  work_days: "월·수·금 오후 2시부터 6시까지 일해요.",
  break_time: "쉬는 시간은 없어요.",
  weekly_holiday: "주휴일은 일요일이에요.",
  start_date: "12월 15일부터 시작해요.",
  end_date: "끝나는 날은 정하지 않았어요.",
  shop_name: "가게 이름은 민지네커피예요.",
  owner_name: "대표자는 박서연이에요.",
  shop_address: "가게 주소는 서울 마포구 월드컵로 10이에요.",
};
/** 손님 말 한 줄 — 칸 문장을 빼거나 바꾼다(바꾼 말씨 끝에 마침표가 없으면 문장을 가른다) */
const said = (skip: string[] = [], swap: Record<string, string> = {}) => Object.entries(PARTS).filter(([id]) => !skip.includes(id)).map(([id, text]) => { const line = swap[id] ?? text; return /[.!?]$/.test(line) ? line : `${line}.`; }).join(" ");
/** 16차 23 운영 답(4가지 목록 뒤) 다음에 손님이 마저 주는 말 */
const T3_REST = "하는 일은 음료 만들기와 계산이에요. 매달 10일 계좌이체로 줘요. 쉬는 시간 없음. 주휴일은 일요일. 끝나는 날은 정하지 않았어요.";
/** 새 칸 말씨 — [손님 말, 기대 값] (말씨마다 여섯 이상) */
const WORDINGS: Record<string, Array<[string, string]>> = {
  job: [["하는 일은 음료 만들기와 계산이에요.", "음료 만들기와 계산"], ["업무는 서빙이에요.", "서빙"], ["업무 내용: 매장 청소와 재고 정리", "매장 청소와 재고 정리"], ["담당 업무는 커피 제조입니다.", "커피 제조"], ["맡을 일은 주방 보조예요.", "주방 보조"], ["홀 서빙 일을 해요.", "홀 서빙"]],
  pay_day: [["월급날은 10일", "10일"], ["매달 10일 계좌이체", "매달 10일"], ["급여일은 매월 25일이에요.", "매월 25일"], ["월급은 매달 말일에 줘요.", "매달 말일"], ["임금 지급일: 5일", "5일"], ["월급 주는 날은 15일이에요.", "15일"]],
  pay_method: [["매달 10일 계좌이체", "근로자 명의 계좌로 입금"], ["주는 방법은 통장 입금이에요.", "근로자 명의 계좌로 입금"], ["현금으로 줘요.", "근로자에게 현금으로 직접 지급"], ["지급 방법: 계좌로", "근로자 명의 계좌로 입금"], ["급여는 이체로 드려요.", "근로자 명의 계좌로 입금"], ["직접 지급해요.", "근로자에게 현금으로 직접 지급"]],
  break_time: [["쉬는 시간 없음", "없음"], ["쉬는 시간은 없어요.", "없음"], ["휴게시간 30분", "30분"], ["휴게 시간은 1시간이에요.", "1시간"], ["중간에 30분 쉬어요.", "30분"], ["휴게: 없음", "없음"]],
  weekly_holiday: [["주휴일은 일요일", "일요일"], ["주휴일: 일요일", "일요일"], ["일요일에 쉬어요.", "일요일"], ["쉬는 날은 토요일이에요.", "토요일"], ["유급 휴일은 매주 일요일입니다.", "매주 일요일"], ["주휴는 월요일이에요.", "월요일"]],
  end_date: [["끝나는 날은 정하지 않았어요.", "정하지 않음"], ["기간 없음", "정하지 않음"], ["계약 기간은 정하지 않았어요.", "정하지 않음"], ["끝나는 날은 2027년 2월 28일이에요.", "2027년 2월 28일"], ["12월 15일부터 2월 28일까지 일해요.", "2월 28일"], ["종료일: 3월 31일", "3월 31일"], ["끝나는 날은 없어요.", "정하지 않음"]],
};
/** 법이 적으라고 한 칸(표의 required 와 같아야 한다 — 근거는 data/talk/document-asks.json kinds[].asksAbout) */
const LAW_FIELDS = ["worker_name", "job", "wage", "pay_day", "pay_method", "work_days", "break_time", "weekly_holiday", "start_date", "end_date", "shop_name", "owner_name", "shop_address"];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const { docDisplayName } = await import("../lib/artifacts/doc-card");
  const asks = await import("../lib/integrations/document-asks");
  const follow = await import("../lib/integrations/sign-follow");
  const fields = await import("../lib/integrations/document-fields");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Spec = import("../lib/artifacts/types").DocSpec;
  const kind = asks.DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
  const table = fields.kindFields(kind);
  const byId = new Map(table.map((field) => [field.id, field]));
  const NOW = new Date("2026-12-10T03:00:00Z");
  const TODAY = "2026년 12월 10일";
  const DOC = follow.SIGN_NEEDS.doc;
  const flat = (text: string) => text.replace(/[\s,·]/g, "");
  const text = (spec: Spec | null) => (spec ? JSON.stringify(spec) : "");
  /** 빠진 칸만 묻는 글(표의 need — 목록 한 줄의 칸이 모두 빠지면 그 줄) */
  const needsFor = (ids: string[]) => {
    const lines: string[] = [], done = new Set<string>();
    for (const field of table.filter((item) => ids.includes(item.id))) {
      if (done.has(field.id)) continue;
      const group = table.filter((item) => item.required && item.ask === field.ask);
      if (group.length > 1 && group.every((item) => ids.includes(item.id))) { lines.push(kind.asks[field.ask! - 1]!); group.forEach((item) => done.add(item.id)); continue; }
      lines.push(field.need!); done.add(field.id);
    }
    return follow.SIGN_NEEDS.blanks.replace("{n}", String(lines.length)).replace("{list}", lines.map((line, index) => `${index + 1}. ${line}`).join("\n"));
  };
  // 엔진 칸은 새 함수 없이 본다(이 시험이 main 에서 운영 모양으로 떨어지게) — '확인 필요' 글 · '서명' 열
  const marked = (spec: Spec | null) => text(spec).includes("확인 필요");
  const signCells = (spec: Spec | null) => (spec?.sections ?? []).flatMap((section) => section.blocks).flatMap((block) => (block.type === "table" ? block.columns.flatMap((column, index) => (/서명|날인|\(인\)/.test(column) ? block.rows.map((row) => row[index] ?? "") : [])) : []));

  await rule("b) 표 — 법이 적으라고 한 칸은 모두 꼭 필요한 칸이고 첫 말의 목록(여섯 줄 안)에 · 칸마다 다시 물을 한 줄(need) · 표의 꼭 필요한 칸 = 법의 칸", () => {
    assert.ok(kind.asks.length <= 6, `목록 ${kind.asks.length}줄`);
    assert.deepEqual(table.filter((field) => field.required).map((field) => field.id).sort(), [...LAW_FIELDS].sort(), "꼭 필요한 칸 = 법의 칸");
    for (const id of LAW_FIELDS) { const field = byId.get(id)!; assert.ok(field.ask && field.ask >= 1 && field.ask <= kind.asks.length, `${id}: 목록 번호 ${field.ask}`); assert.ok(field.need, `${id}: need 없음`); }
    for (let index = 1; index <= kind.asks.length; index++) assert.ok(table.some((field) => field.required && field.ask === index), `목록 ${index}줄에 칸이 없다`);
    const about = (kind as unknown as { asksAbout: string }).asksAbout;
    for (const law of ["근로기준법 제17조", "시행령 제8조", "기간제 및 단시간근로자 보호 등에 관한 법률 제17조", "제43조"]) assert.ok(about.includes(law), `표의 근거에 '${law}' 없음`);
    const first = asks.documentAskText(kind, "link", "missing");
    for (const line of kind.asks) assert.ok(first.includes(line), `첫 말 목록에 '${line}' 없음`);
    // 문서 틀의 칸은 모두 표의 칸 · 꼭 필요한 칸은 모두 틀에 있다
    const template = JSON.stringify(fields.kindTemplate(kind));
    for (const id of template.match(/\{(\w+)\}/g)!.map((item) => item.slice(1, -1))) assert.ok(byId.has(id), `틀의 {${id}} 가 표에 없다`);
    for (const id of LAW_FIELDS) assert.ok(template.includes(`{${id}}`), `틀에 {${id}} 없음`);
    assert.ok(!/ \(/.test(template), "틀 글에 '(' 앞 빈칸");
  });

  await rule("말씨 — 새 칸 여섯 × 말씨 여섯 이상: 손님 글 → 칸 값(정해진 말 '없음' · '정하지 않음' · '근로자 명의 계좌로 입금') · 지어내지 않음", () => {
    for (const [id, list] of Object.entries(WORDINGS)) {
      assert.ok(list.length >= 6, `${id}: 말씨 ${list.length}`);
      for (const [line, want] of list) assert.equal(fields.givenFields(kind, [line])[id] ?? "", want, `${id}: '${line}' → ${JSON.stringify(fields.givenFields(kind, [line]))}`);
    }
    // 모른다는 말은 값이 아니다(다시 묻는다) · 조건을 지어내지 않는다
    for (const line of ["끝나는 날은 아직 몰라요", "월급날은 나중에 정할게요", "쉬는 시간은 모르겠어요"]) {
      const got = fields.givenFields(kind, [line]);
      assert.ok(!got.end_date && !got.pay_day && !got.break_time, `'${line}' → ${JSON.stringify(got)}`);
    }
    assert.deepEqual(fields.givenFields(kind, [T1]), {}, "서명 부탁 말에는 값이 없다");
    const prod = fields.givenFields(kind, [T2_PROD]);
    for (const id of ["job", "pay_day", "pay_method", "break_time", "weekly_holiday", "end_date"]) assert.ok(!prod[id], `운영 2차례 말에 없는 ${id} = '${prod[id]}'`);
    for (const id of ["worker_name", "wage", "work_days", "start_date", "shop_name", "owner_name", "shop_address"]) assert.ok(prod[id], `운영 2차례 말의 ${id} 비었다`);
  });

  await rule("a · c · d · ② 문서 틀 — 다 주면 '확인 필요' 0 · 서명 칸 빈칸 · 체결일 오늘(한국 시각) · 해 붙임 · 꼭 필요하지 않은 줄 뺌 · 빠진 꼭 필요한 칸은 그 자리만 '확인 필요' + 그 칸만 묻는다", () => {
    const all = fields.givenFields(kind, [said()]);
    for (const id of LAW_FIELDS) assert.ok(all[id], `다 준 말에서 ${id} 비었다 — ${JSON.stringify(all)}`);
    const spec = fields.templateDoc(kind, all, "김민지 근로계약서", NOW)!;
    assert.ok(!fields.hasBlank(spec), `다 주면 '확인 필요' 0 — ${text(spec)}`);
    assert.equal(fields.needsLine(kind, spec), null);
    assert.deepEqual(signCells(spec), ["", ""], "서명 칸은 둘 다 빈칸(이름은 성명 칸에만)");
    const doc = text(spec);
    assert.ok(doc.includes(`계약 체결일: ${TODAY}`), "체결일 = 오늘");
    assert.ok(doc.includes("2026년 12월 15일"), "시작일에 해");
    assert.ok(doc.includes("정하지 않음(기간의 정함이 없는 근로계약)"), "기간의 정함이 없는 계약의 정해진 말");
    assert.ok(doc.includes("매월 10일") || doc.includes("매달 10일"), "지급일");
    assert.ok(doc.includes("매주 일요일"), "주휴일");
    assert.ok(doc.includes("근로기준법에서 정하는 바에 따라"), "연차 유급휴가는 법이 정한 말");
    // 근로기준법 제17조 — 임금의 구성항목. 시급만 적힌 계약서는 주휴수당이 시급에 들었는지 다툼이 된다(2026-12-27 일감 예시 대조)
    assert.match(doc, /주휴수당[^\n]{0,80}÷ 40 × 8 × 시급/, "임금 칸에 주휴수당 — 셈하는 방법까지(근로기준법 제17조: 임금의 구성항목 · 계산방법)");
    for (const optional of ["연락처", "생년월일", "근로자 주소", "4대 보험", "그 밖의 약속"]) assert.ok(!doc.includes(optional), `말하지 않은 '${optional}' 줄은 뺀다`);
    for (const invented of ["30분", "1시간", "25일", "토요일"]) assert.ok(!doc.includes(invented), `지어낸 조건 '${invented}'`);
    assert.ok(!/ \(|\($/.test(doc.replace(/"/g, "\n")), "문서 글에 '(' 앞 빈칸 · 여는 괄호로 끝나는 글");
    // 한국 시각 — 12월 10일 16시(UTC)는 한국 12월 11일
    assert.ok(text(fields.templateDoc(kind, all, "t", new Date("2026-12-10T16:00:00Z"))).includes("계약 체결일: 2026년 12월 11일"), "체결일은 한국 시각의 오늘");
    // 손님이 준 체결일은 그대로
    assert.ok(text(fields.templateDoc(kind, { ...all, ...fields.givenFields(kind, ["계약일은 12월 12일이에요"]) }, "t", NOW)).includes("계약 체결일: 2026년 12월 12일"));
    // 꼭 필요하지 않은 칸은 값이 있으면 그 줄이 생긴다 — 약속 칸의 값은 AI 가 읽는다(코드는 손님 말에서 읽지 않는다: scripts/rule-doc-edit-changes.test.ts ⑤)
    assert.equal(fields.givenFields(kind, ["4대 보험은 가입해요"]).insurance, undefined);
    const extra = fields.templateDoc(kind, { ...all, insurance: "가입" }, "t", NOW)!;
    assert.ok(text(extra).includes("4대 보험: 가입") && !fields.hasBlank(extra));
    // 빠진 칸 하나씩 — 그 자리만 '확인 필요' · 묻는 글은 그 칸만
    for (const id of LAW_FIELDS) {
      const values = { ...all }; delete values[id];
      const one = fields.templateDoc(kind, values, "t", NOW)!;
      assert.ok(fields.hasBlank(one), `${id} 빠짐: '확인 필요'가 있어야`);
      assert.equal(fields.needsLine(kind, one), needsFor([id]), `${id} 빠짐: 묻는 글`);
      assert.deepEqual(signCells(one), ["", ""], `${id} 빠짐: 서명 칸`);
    }
    // 고칠 때 — 예전 판의 칸 값은 다시 읽힌다(이번 말에 없는 값을 잃지 않는다)
    const back = fields.readFields(kind, spec);
    for (const id of LAW_FIELDS) assert.ok(back[id], `예전 판에서 ${id} 를 읽지 못함 — ${JSON.stringify(back)}`);
    assert.ok(!fields.hasBlank(fields.templateDoc(kind, back, "t", NOW)), "다시 쓴 문서도 '확인 필요' 0");
  });

  await rule("② 칸 넣기(applyFields)는 서명 칸에 이름을 넣지 않는다", () => {
    const spec = { title: "근로계약서", sections: [{ title: "서명", blocks: [{ type: "table", columns: ["구분", "성명", "서명 또는 인"], rows: [["사용자(대표자)", "", ""], ["근로자", "", ""]] }] }] } as Spec;
    const filled = fields.applyFields(spec, kind, { worker_name: "김민지", owner_name: "박서연" });
    assert.deepEqual(signCells(filled), ["", ""], text(filled));
    assert.ok(text(filled).includes("\"근로자\",\"김민지\""), "이름은 성명 칸에");
  });

  await rule("③ · ④ 보기 시트 — 머리는 파일 종류 꼬리 없이 · 문서 글은 묶음 그리기(boundText)", () => {
    assert.equal(docDisplayName("근로계약서 (김민지).docx"), "근로계약서 (김민지)");
    assert.equal(docDisplayName("행사 안내.PDF"), "행사 안내");
    assert.equal(docDisplayName("v1.2 정리"), "v1.2 정리");
    const viewer = readFileSync(new URL("../components/talk-doc-viewer.tsx", import.meta.url), "utf8");
    assert.match(viewer, /const shown = docDisplayName\(name\)/);
    assert.match(viewer, /data-doc-viewer-title=""><span>\{shown\}<\/span><\/p>/, "머리 이름에 꼬리 조각이 없다");
    for (const part of ["boundText(spec.title)", "boundText(section.title)", "boundText(block.text)", "boundText(item)", "boundText(cell)"]) assert.ok(viewer.includes(part), `DocBody 가 ${part} 로 그리지 않는다`);
    const screen = readFileSync(new URL("./ui-rules.d/doc-card.mjs", import.meta.url), "utf8");
    assert.match(screen, /파일 종류 꼬리/, "화면 규칙이 보기 시트 머리의 꼬리를 본다");
  });

  // ── 진짜 엔진 ──
  type Card = { kind?: string; mode?: string; artifactId?: string; line?: string };
  type Step = { text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> };
  const step = (calls: Step["calls"] = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
  const OWNER = "o".repeat(64);
  const author = { async miniapp() { return null; }, async document(ask: { title: string }): Promise<Spec> {
    // 운영 작성자 모양 — 모르는 칸은 '확인 필요'(틀이 있는 종류에는 불리지 않아야 한다)
    return { title: ask.title, sections: [{ title: "근로시간과 휴게", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["휴게시간", "확인 필요"], ["주휴일", "확인 필요"]] }, { type: "paragraph", text: "업무 내용: 커피·음료 제조 및 판매 등 매장 업무 (세부 내용은 확인 필요)" }] }] } as Spec;
  } };
  async function world(older: Spec | null = null) {
    let n = 0, authored = 0;
    const store = new MemoryArtifactStore(() => new Date(Date.UTC(2026, 11, 10, 3, 0, n)), () => `doc${++n}`.padEnd(12, "0"));
    if (older) await store.create(OWNER, { kind: "document", title: older.title, planId: null, format: "docx", content: { kind: "document", format: "docx", spec: older }, note: "앞" });
    const tickets: Array<{ artifactId: string }> = [];
    const integrations = {
      ownSign: true, canText: false, texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x",
      document: async (ref: string) => { const rows = (await store.list(OWNER)).filter((row) => row.kind === "document"); const row = ref === "latest" ? rows[0] : rows.find((item) => item.id === ref); return row ? { artifactId: row.id, version: row.version, title: row.title } : null; },
      signTicket: async (spec: { artifactId: string }) => { tickets.push(spec); return `ticket-${tickets.length}`; },
    };
    const counting = { miniapp: author.miniapp, document: async (ask: { title: string }) => { authored++; return author.document(ask); } };
    const history: Array<{ role: "user" | "assistant"; text: string }> = [];
    const turn = async (message: string, script: Step[]) => {
      const events: Array<{ type: string; text?: string; card?: Card }> = [];
      const lines = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
      const context = { ownerHash: OWNER, planId: null, said: lines, history: [...history], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => NOW, emit: (event: never) => events.push(event),
        artifacts: { store, author: counting, image: null }, integrations } as unknown as Ctx;
      let at = 0;
      const model = async (request: { onText: (text: string) => void }) => { const next = script[at++] ?? {}; if (next.text) request.onText(next.text); return step(next.calls); };
      const before = tickets.length;
      await runTalkTurn({ message, history: [...history], state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 5 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      history.push({ role: "user", text: message }, { role: "assistant", text: final });
      const cards = events.filter((event) => event.type === "card").map((event) => event.card!);
      return { final, signCards: cards.filter((card) => card.kind === "outbound" && card.mode === "sign"), docCards: cards.filter((card) => card.kind === "artifact"), tickets: tickets.slice(before) };
    };
    return { store, turn, authored: () => authored };
  }
  const specOf = async (store: InstanceType<typeof MemoryArtifactStore>, id: string | undefined) => { if (!id) return null; const version = await store.version(OWNER, id); return version?.content.kind === "document" ? version.content.spec : null; };
  const ways: Record<string, Step[]> = {
    rush: [{ text: "서명 요청을 준비할게요.", calls: [{ id: "s1", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }] }, { text: "이대로 서명 링크를 만들까요?" }],
    make: [{ text: "계약서를 만들게요.", calls: [{ id: "m1", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "알바 근로계약서. 손님이 말한 대로." } }] }, { text: "카드에서 서명 링크 만들기를 눌러 주세요." }],
    fields: [{ text: "계약서를 만들게요.", calls: [{ id: "m2", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", fields: { worker_name: "김민지", wage: "11,000원", break_time: "45분", weekly_holiday: "수요일", pay_day: "27일", owner_name: "김사장" } } }] }, { text: "" }],
  };
  /** 한 차례를 본다 — 서명 카드 ⇔ 서명 문서에 '확인 필요' 0, 카드가 없으면 문서 카드 + 빠진 칸만 묻는 글 */
  async function check(label: string, store: InstanceType<typeof MemoryArtifactStore>, got: Awaited<ReturnType<Awaited<ReturnType<typeof world>>["turn"]>>, missing: string[]) {
    const docId = got.tickets[0]?.artifactId ?? got.docCards.at(-1)?.artifactId;
    const spec = await specOf(store, docId);
    assert.ok(spec, `${label}: 문서가 없다 — '${got.final}'`);
    assert.equal(got.signCards.length > 0, !marked(spec), `${label}: 서명 카드 ${got.signCards.length} · 문서 '확인 필요' ${marked(spec)} — ${text(spec).slice(0, 300)}`);
    assert.ok(got.docCards.some((card) => card.artifactId === docId && card.line === DOC), `${label}: 그 문서 카드('${DOC}')가 같은 차례에 없다`);
    assert.deepEqual(signCells(spec), ["", ""], `${label}: 서명 칸`);
    assert.ok(text(spec).includes(`계약 체결일: ${TODAY}`), `${label}: 체결일 오늘`);
    assert.ok(!text(spec).includes("김사장") && !text(spec).includes("45분") && !text(spec).includes("수요일") && !text(spec).includes("27일"), `${label}: 손님이 말하지 않은 값(AI fields)이 문서에`);
    if (!missing.length) {
      assert.equal(got.signCards.length, 1, `${label}: 다 주면 서명 카드 — '${got.final}'`);
      assert.equal(got.final, DOC, `${label}: 글 '${got.final}'`);
    } else {
      assert.equal(got.signCards.length, 0, `${label}: 빠진 칸이 있으면 서명 카드 없음`);
      assert.equal(got.final, `${DOC}\n\n${needsFor(missing)}`, `${label}: 묻는 글 '${got.final}'`);
    }
  }

  await rule("운영 모양 16차 23 — 4가지에 답한 차례: 서명 카드 없음 · 문서 카드 + 빠진 칸(하는 일 · 월급날 · 주는 방법 · 쉬는 시간 · 주휴일 · 끝나는 날)만 묻는다 → 마저 주면 문서 카드 + 서명 카드", async () => {
    for (const [way, script] of Object.entries(ways)) {
      const { store, turn, authored } = await world();
      const one = await turn(T1, []);
      assert.equal(one.final, asks.documentAskText(kind, "link", "missing"), `${way}: 1차례 목록`);
      const two = await turn(T2_PROD, script);
      await check(`${way} · 2차례`, store, two, ["job", "pay_day", "pay_method", "break_time", "weekly_holiday", "end_date"]);
      const three = await turn(T3_REST, script);
      await check(`${way} · 3차례`, store, three, []);
      const spec = await specOf(store, three.tickets[0]?.artifactId);
      for (const want of ["김민지", "11000원", "월수금", "2026년12월15일", "민지네커피", "박서연", "서울마포구월드컵로10", "음료만들기와계산", "매달10일", "근로자명의계좌로입금", "없음", "매주일요일", "정하지않음"]) assert.ok(flat(text(spec)).includes(want), `${way}: 서명 문서에 '${want}' 없음`);
      assert.equal(authored(), 0, `${way}: 틀이 있는 근로계약서에 작성자(AI)를 불렀다`);
    }
  });

  let cells = 0;
  await rule("매트릭스 — {꼭 필요한 칸 하나씩 빠짐 · 다 줌} × AI 길 셋: 서명 카드 ⇔ '확인 필요' 0 · 묻는 글 = 빠진 칸만", async () => {
    for (const missing of [null, ...LAW_FIELDS]) for (const [way, script] of Object.entries(ways)) {
      const { store, turn } = await world();
      await turn(T1, []);
      const got = await turn(said(missing ? [missing] : []), script);
      await check(`${missing ?? "다 줌"} × ${way}`, store, got, missing ? [missing] : []);
      cells++;
    }
    assert.equal(cells, (LAW_FIELDS.length + 1) * 3);
  });

  await rule("매트릭스 — 새 칸 여섯 × 말씨 여섯 이상 × AI 길 셋: 다 주면 늘 서명 카드 · '확인 필요' 0", async () => {
    let count = 0;
    for (const [id, list] of Object.entries(WORDINGS)) for (const [line] of list) for (const [way, script] of Object.entries(ways)) {
      const { store, turn } = await world();
      await turn(T1, []);
      await check(`${id} '${line}' × ${way}`, store, await turn(said([], { [id]: line }), script), []);
      count++;
    }
    assert.ok(count >= 6 * 6 * 3);
  });

  await rule("a) 모음함 문서를 가리킨 서명 — '확인 필요'가 남은 문서(예전 작성자 문서 · 틀이 없는 종류)에는 서명 카드 없음 · 그 문서 카드 + 묻는 글", async () => {
    // 예전 작성자가 쓴 근로계약서 — 네 칸은 담았고 연락처만 '확인 필요'(새 칸 줄은 아예 없다)
    const older = { title: "김민지 근로계약서", sections: [{ title: "근로 조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["근로자 성명", "김민지"], ["시급", "11,000원"], ["근무 요일 · 시간", "월·수·금 오후 2시~6시"], ["근로 시작일", "12월 15일"], ["상호", "민지네커피"], ["대표자 성명", "박서연"], ["사업장 주소", "서울 마포구 월드컵로 10"], ["연락처", "확인 필요"]] }] }] } as Spec;
    const { turn } = await world(older);
    const got = await turn("모음함에 있는 근로계약서로 김민지 씨 서명 받아 줘", ways.rush!);
    assert.equal(got.signCards.length, 0, `예전 문서: 서명 카드 — '${got.final}'`);
    assert.equal(got.final, `${DOC}\n\n${needsFor(["job", "pay_day", "pay_method", "break_time", "weekly_holiday", "end_date"])}`, `예전 문서: '${got.final}'`);
    // 틀이 없는 종류(임대차계약서)도 '확인 필요'가 남으면 서명 카드 없음
    const lease = { title: "가게 임대차계약서", sections: [{ title: "조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["보증금", "1,000만 원"], ["계약 기간", "확인 필요"]] }] }] } as Spec;
    const other = await world(lease);
    const two = await other.turn("모음함에 있는 임대차계약서로 박서연 님 서명 받아 줘", [{ text: "", calls: [{ id: "s2", name: "request_signature", input: { document: "latest", signer_name: "박서연" } }] }, { text: "" }]);
    assert.equal(two.signCards.length, 0, `틀 없는 종류: 서명 카드 — '${two.final}'`);
    assert.equal(two.final, `${DOC}\n\n${follow.SIGN_NEEDS.blanksAny.replace("{title}", lease.title)}`, `틀 없는 종류: '${two.final}'`);
    // 다 채워진 문서는 그대로 서명 카드
    const done = await world({ ...lease, sections: [{ title: "조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["보증금", "1,000만 원"], ["계약 기간", "2년"]] }] }] } as Spec);
    const three = await done.turn("모음함에 있는 임대차계약서로 박서연 님 서명 받아 줘", [{ text: "", calls: [{ id: "s3", name: "request_signature", input: { document: "latest", signer_name: "박서연" } }] }, { text: "" }]);
    assert.equal(three.signCards.length, 1, `다 채워진 문서: 서명 카드 — '${three.final}'`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-doc-ready: all rules passed");
}
void main();
