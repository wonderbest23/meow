import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 답을 '손님의 사업'에 잇는 것은 그 사업이 지금 이야기하는 사업일 때만. 저장된 사업이 지금 사업이 아니면(이 대화에서 다른 사업 종류를 말했고 · 이번 말에 그 사업을 말하지 않음)
 *   ① 상태 덩어리에 '지금 이야기하는 사업 아님' 표시(그 사업을 답에 꺼내지 말라 — 기억은 배경 #841 과 같은 자리 · 같은 모양의 줄) ② 손님 글이 되는 한 곳(lib/talk/engine.ts close)에서
 *   그 사업(저장된 이름 · 첫 사업 문장 · 세부 업종 사전의 종류 낱말)을 말하는 문장을 문장째 뺀다(말풍선의 나머지는 그대로, 남는 것이 없으면 말풍선째).
 *   판단은 한 곳 — lib/talk/business-line.ts businessIsCurrent(#864 · #866) + 이번 말에 그 사업을 말했는가.
 * 2026-12-11 손님 대화 점검 22차 20(iOS 앱): 꽃집 · 중고 명품 가방 · 네일숍 · 영어 스터디룸 · 쿠키 · 음식점 · 쇼핑몰 · 카페 … 를 말한 긴 대화 끝 지식 질문
 *   "부가세 간이과세자는 세금계산서를 발행할 수 있어요?" — 답은 맞았는데 한 말풍선이 "중고 명품 가방을 온라인으로 파실 때 손님이 세금계산서를 요청하면 이 기준을 먼저 보시면 돼요. …"
 *   까닭(짐작 — 모델 글): 상태 덩어리의 저장된 사업(lib/talk/business.ts businessState — 계정의 저장된 사업이 중고 명품 가방)이 지금 사업처럼 읽혔다.
 * 칸(실제 AI · 네트워크 0):
 *   1) 판단 — 저장된 사업만 말한 대화 · 사업을 말하지 않은 대화 → 지금 사업(표시 없음) / 다른 종류를 말함 → 아님(표시에 이름 · 첫 사업 문장) / 이번 말에 그 사업을 말함 → 지금 사업 / 저장된 사업 없음 → 표시 없음
 *   2) 거르기 함수 — 표시가 있으면 그 사업 문장만 빠짐(다른 문장 · 말풍선 그대로, 그 문장뿐인 말풍선은 말풍선째) · 이번 말에 그 사업을 말했거나 이름이 없으면 그대로
 *   3) 엔진 — 22차 대화(가짜 AI): '중고 명품 가방…' 문장 없음 · '과세 유형은 … 확인하세요.' 남음 / 저장된 사업이 지금 사업이면 그대로 / 다른 새 사업의 첫마디(꽃집)는 그대로
 *   4) 쓰는 곳 — /api/talk 이 손님이 한 말과 함께 표시 줄을 싣는다 · 엔진이 표시를 읽어 거른다
 */
async function rule(name: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`PASS ${name}`); } catch (error) { console.error(`FAIL ${name}`); throw error; }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const SAVED = { title: "중고 명품 가방 온라인 판매", about: "중고 명품 가방을 온라인으로 팔아보려고요" };
const Q20 = "부가세 간이과세자는 세금계산서를 발행할 수 있어요?";
/** 22차 대화 — 1 ~ 19번 손님 말 + 20번 */
const ROUND22 = [
  "동네에 작은 꽃집을 열고 싶어요", "중고 명품 가방을 온라인으로 팔아보려고요", "네일숍 창업을 준비 중이에요", "성인 대상 영어 회화 스터디룸을 하려고 해요",
  "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요", "직접 구운 쿠키를 온라인으로 팔고 싶어요", "대구 수성구에서 음식점을 하는데 근처 세무사 사무소 기장 비용을 비교해 주세요",
  "광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요", "춘천에서 카페를 하고 있어요. 세무사 상담을 신청하고 싶어요",
  "서울 성수동 근처 비상주 사무실 가격을 비교해 주세요", "청주에 미용실 간판을 달려고 하는데 견적이 어느 정도인지 근처 업체로 알려 주세요",
  "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요", Q20,
];
const TIE = "중고 명품 가방을 온라인으로 파실 때 손님이 세금계산서를 요청하면 이 기준을 먼저 보시면 돼요.";
const CHECK = "과세 유형은 세무서나 세무사에게 최종 확인하세요.";
const A20 = [
  "네, 간이과세자도 세금계산서를 발급할 수 있어요. 직전 연도 공급대가(매출) 합계가 4,800만 원 이상이면 발급해요. 국세청 안내 기준이에요.",
  "발급이 안 되는 경우: 직전 연도 공급대가가 4,800만 원 미만이거나, 새로 사업을 시작해 간이과세자가 된 첫 과세기간이면 영수증만 발급할 수 있어요.",
  `${TIE} ${CHECK}`,
  "세무사 기장료도 비교해 드릴까요?",
].join("\n\n");
const WANT = A20.replace(`${TIE} `, "");

async function main() {
  const line = await import("../lib/talk/business-line") as Record<string, unknown>;
  const words = await import("../lib/talk/customer-words") as Record<string, unknown>;
  const asideState = line.savedAsideState as ((business: { title: string; about?: string } | null, said: readonly string[]) => string) | undefined;
  const asideIn = line.savedAsideIn as ((state: string) => string[]) | undefined;
  const drop = words.dropSavedBusinessTie as ((text: string, turn: { names: readonly string[]; message: string }) => string) | undefined;

  await rule("1) 판단 — 지금 사업이면 표시 없음 · 다른 종류를 말했으면 표시(이름 · 첫 사업 문장) · 이번 말에 말하면 표시 없음 · 저장된 사업 없음", () => {
    assert.ok(typeof asideState === "function" && typeof asideIn === "function", "lib/talk/business-line.ts savedAsideState · savedAsideIn");
    // 저장된 사업만 말한 대화 · 사업을 말하지 않은 대화
    assert.equal(asideState!(SAVED, ["중고 명품 가방을 온라인으로 팔아보려고요", Q20]), "");
    assert.equal(asideState!(SAVED, [Q20]), "");
    assert.equal(asideState!(SAVED, []), "");
    // 다른 종류를 말함(22차) — 표시 줄에 저장된 이름과 첫 사업 문장
    const state = asideState!(SAVED, ROUND22);
    assert.ok(state, "22차 대화 — 표시가 있다");
    assert.deepEqual(asideIn!(`[지금 상태]\n${state}\n[오늘] 2026-12-11`), [SAVED.title, SAVED.about]);
    assert.match(state, /not the current topic/i, "그 사업을 답에 꺼내지 말라는 줄(지시가 아니라 배경)");
    assert.match(state, /do not (?:tie|link)/i);
    // 저장된 사업이 아닌 한 사업만 말함 — 표시
    assert.ok(asideState!(SAVED, ["동네에 작은 꽃집을 열고 싶어요", Q20]));
    // 이번 말에 그 사업을 말함(이름 · 종류 낱말) — 표시 없음
    assert.equal(asideState!(SAVED, [...ROUND22.slice(0, -1), "중고 명품 가방 팔 때도 세금계산서를 발행해야 해요?"]), "");
    assert.equal(asideState!(SAVED, [...ROUND22.slice(0, -1), "가방 파는 일은 간이과세자로 해도 돼요?"]), "");
    // 저장된 사업 없음
    assert.equal(asideState!(null, ROUND22), "");
    assert.deepEqual(asideIn!("[지금 상태]\n[오늘] 2026-12-11"), []);
  });

  await rule("2) 거르기 함수 — 그 사업 문장만 빠짐 · 남는 것이 없으면 말풍선째 · 이번 말에 말했거나 이름이 없으면 그대로", () => {
    assert.ok(typeof drop === "function", "lib/talk/customer-words.ts dropSavedBusinessTie");
    const names = [SAVED.title, SAVED.about];
    assert.equal(drop!(A20, { names, message: Q20 }), WANT, "22차 20 답");
    // 그 문장뿐인 말풍선은 말풍선째(빈 줄이 겹치지 않는다)
    const alone = ["간이과세자도 발급할 수 있어요.", TIE, "더 궁금한 게 있으면 물어보세요."].join("\n\n");
    assert.equal(drop!(alone, { names, message: Q20 }), "간이과세자도 발급할 수 있어요.\n\n더 궁금한 게 있으면 물어보세요.");
    // 이름 그대로 · 종류 낱말(명품 · 가방 · 리셀 …)
    for (const tie of ["중고 명품 가방 온라인 판매에도 같은 기준이 적용돼요.", "명품 리셀을 하실 때도 같아요.", "가방을 파실 때는 영수증을 꼭 챙기세요."]) {
      assert.equal(drop!(`기준은 4,800만 원이에요. ${tie}\n\n${CHECK}`, { names, message: Q20 }), `기준은 4,800만 원이에요.\n\n${CHECK}`, tie);
    }
    // 그 사업을 말하지 않는 문장 · 세무사 · 세무서 같은 서비스 말은 그대로
    for (const keep of [CHECK, "꽃집이든 카페든 기준은 같아요.", "세무사에게 기장을 맡기면 신고도 같이 해 줘요."]) assert.equal(drop!(keep, { names, message: Q20 }), keep, keep);
    // 이번 말에 그 사업을 말함 · 이름이 없음(저장된 사업 없음 · 지금 사업) → 그대로
    assert.equal(drop!(A20, { names, message: "중고 명품 가방 팔 때 세금계산서 발행해야 해요?" }), A20);
    assert.equal(drop!(A20, { names: [], message: Q20 }), A20);
  });

  await rule("3) 엔진 — 22차 대화의 '중고 명품 가방…' 문장 없음 · '과세 유형은 … 확인하세요.' 남음 / 지금 사업이면 그대로 / 새 사업 첫마디 그대로", async () => {
    const { runTalkTurn } = await import("../lib/talk/engine");
    type Ctx = import("../lib/talk/tools").TalkToolContext;
    const step = () => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
    const turn = async (said: readonly string[], answer: string) => {
      const events: Array<{ type: string; text?: string }> = [];
      const message = said.at(-1)!;
      const history = said.slice(0, -1).flatMap((text) => [{ role: "user" as const, text }, { role: "assistant" as const, text: "네, 알겠어요." }]);
      const context = { ownerHash: "o".repeat(64), planId: null, said: [...said], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: never) => events.push(event) } as unknown as Ctx;
      const state = ["[지금 상태 — 서버가 붙인 자료]", asideState!(SAVED, said), "[대기 중인 승인 요청] 없어요"].filter(Boolean).join("\n");
      let at = 0;
      const model = async (request: { onText: (text: string) => void }) => { assert.equal(at++, 0, "한 번만 부른다"); request.onText(answer); return step(); };
      await runTalkTurn({ message, history, state }, { model: model as never, system: "s", tools: [] as never, context, maxSteps: 2 });
      return [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
    };
    const out = await turn(ROUND22, A20);
    assert.ok(!out.includes("중고 명품 가방"), `22차: ${out}`);
    assert.ok(out.includes(CHECK) && out.includes("4,800만 원 이상이면") && out.includes("비교해 드릴까요?"), out);
    // 저장된 사업만 말한 대화 — 그 사업에 잇는 문장은 그대로
    assert.ok((await turn(["중고 명품 가방을 온라인으로 팔아보려고요", Q20], A20)).includes(TIE), "지금 사업");
    // 다른 새 사업의 첫마디(꽃집) — 되짚기 · 질문은 그대로
    const opening = "동네에 작은 꽃집을 열고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 꽃집을 어디에 열고 싶으세요?\n2. 손님은 주로 누구일까요?";
    assert.equal(await turn([...ROUND22.slice(0, -1), "동네에 작은 꽃집을 열고 싶어요"], opening), opening, "새 사업 첫마디");
  });

  await rule("4) 쓰는 곳 — /api/talk 이 손님이 한 말과 함께 표시 줄을 싣는다 · 엔진이 표시를 읽어 거른다", () => {
    assert.match(read("app/api/talk/route.ts"), /savedAsideState\(current\?\.business \?\? null, context\.said, job, missed\)/);
    const engine = read("lib/talk/engine.ts");
    assert.match(engine, /dropSavedBusinessTie\(final, \{ names: savedAsideIn\(input\.state\), message: input\.message \}\)/);
  });
  console.log("rule-saved-business-not-current: all rules passed");
}
main().catch((error) => { console.error(error); process.exit(1); });
