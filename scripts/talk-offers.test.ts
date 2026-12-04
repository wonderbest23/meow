import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 먼저 하는 제안 규칙 — 실제 AI 0(가짜 AI). 근거: 저장소 밖 명세 05 의 5절(offers 동작 이름 · 인자) · R-TOOL-2(받기 = 입력창 초안, 보내지 않음).
 *   a) 거르기      AI 답에서 글 길이 · 비밀 모양 · 주소 · 금액 · 꺾쇠 · 같은 글을 버린다(AI 를 믿지 않는다) · 상한 개수까지
 *   b) 하루 상한   그날 제안이 있으면 AI 0번 · 없으면 한 번 · AI 가 못 내도 그날은 정해진 횟수까지만 · 한국 날짜로 하루
 *   c) 동작        offer_accept 는 저장된 초안 글을 돌려줄 뿐(보내지 않음 · 화면이 보낸 글로 바꾸지 않음) · like(on) · reject · reject_undo · seen · 남의 제안은 못 찾음
 *   d) 스위치      TALK_SUGGEST_ENABLED 가 꺼져 있으면 동작도 없다 · AI 길은 동의 문지기 표에
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { cleanOffers, ensureOffers, offerAction, memoryOfferStore, suggestInput, SUGGEST_AI_TRIES_PER_DAY, OFFER_ACTIONS } = await import("../lib/suggest/offers");
  const { runTalkAction } = await import("../lib/schedule/actions");
  const { memoryScheduleStore } = await import("../lib/schedule/store");
  const OWNER = "owner-offers-1";
  const NOON = new Date("2026-12-07T03:00:00Z"); // 한국 12:00

  await rule("a) 거르기 — 길이 · 주민번호 · 카드 · 주소 · 금액 · 꺾쇠 · 같은 글은 버리고, 상한 개수까지", () => {
    const raw = JSON.stringify({ offers: [
      { label: "이번 주 할 일 정리", quote: "이번 주에 할 일 정리해 줘" },
      { label: "이번 주 할 일 정리", quote: "같은 글 두 번" },
      { label: "가", quote: "너무 짧은 이름" },
      { label: "주민번호 확인", quote: "900101-1234567 로 신청해 줘" },
      { label: "결제 하기", quote: "카드 4111 1111 1111 1111 로 결제해 줘" },
      { label: "사이트 열기", quote: "https://example.com 열어 줘" },
      { label: "광고비 정리", quote: "광고비 30만원 쓴 거 정리해 줘" },
      { label: "<b>굵게</b>", quote: "꺾쇠가 있는 글이야" },
      { label: "단골 안내문", quote: "단골손님께 보낼 안내문 초안 써 줘" },
      { label: "메뉴 사진 설명", quote: "메뉴 사진 설명 문구 써 줘" },
    ] });
    const out = cleanOffers(raw, 2);
    assert.deepEqual(out.map((item) => item.label), ["이번 주 할 일 정리", "단골 안내문"]);
    assert.deepEqual(cleanOffers("```json\n" + raw + "\n```", 5).map((item) => item.label), ["이번 주 할 일 정리", "단골 안내문", "메뉴 사진 설명"], "코드 울타리를 벗긴다");
    assert.deepEqual(cleanOffers("not json", 3), []);
    assert.deepEqual(cleanOffers(raw, 0), []);
  });
  await rule("a) AI 에게 가는 글 — 손님 말은 가린 뒤 · 최근 12줄 · 줄마다 300자까지", () => {
    const said = Array.from({ length: 20 }, (_, index) => `말 ${index}`);
    said.push("주민번호는 900101-1234567 이에요");
    const input = suggestInput({ businessState: "[사업] 카페", said, limit: 3 });
    assert.ok(!input.user.includes("900101-1234567"), "주민번호 가림(대화와 같은 가리기)");
    assert.ok(!input.user.includes("말 0\n") && input.user.includes("말 19"), "최근 줄만");
    assert.match(input.system, /Never invent facts/);
  });

  await rule("b) 하루 상한 — 그날 제안이 있으면 AI 0번 · 없으면 한 번 · 다음 날 다시", async () => {
    const store = memoryOfferStore();
    let calls = 0;
    const model = async () => { calls += 1; return JSON.stringify({ offers: [{ label: "이번 주 할 일 정리", quote: "이번 주에 할 일 정리해 줘" }, { label: "단골 안내문", quote: "단골손님께 보낼 안내문 초안 써 줘" }] }); };
    const deps = (now: Date) => ({ store, model, now: () => now, limit: 3, context: async () => ({ businessState: "[사업] 카페", said: [] }) });
    const first = await ensureOffers(OWNER, deps(NOON));
    assert.equal(first.generated, true); assert.equal(first.offers.length, 2); assert.equal(calls, 1);
    const again = await ensureOffers(OWNER, deps(new Date(NOON.getTime() + 3600_000)));
    assert.equal(again.generated, false); assert.equal(calls, 1, "같은 날은 AI 를 다시 부르지 않는다");
    const nextDay = await ensureOffers(OWNER, deps(new Date("2026-12-07T15:30:00Z"))); // 한국 12-08 00:30
    assert.equal(nextDay.generated, true); assert.equal(calls, 2, "한국 날짜가 바뀌면 새로");
  });
  await rule("b) AI 가 쓸 만한 것을 못 내도 그날 AI 는 정해진 횟수까지만(allowAi) · 상한 0 이면 AI 0번", async () => {
    const store = memoryOfferStore();
    let calls = 0;
    const tries = new Map<string, number>();
    const allowAi = async (day: string) => { const used = tries.get(day) ?? 0; if (used >= SUGGEST_AI_TRIES_PER_DAY) return false; tries.set(day, used + 1); return true; };
    const deps = { store, model: async () => { calls += 1; return "{}"; }, now: () => NOON, limit: 3, context: async () => ({ businessState: "", said: [] }), allowAi };
    for (let i = 0; i < 5; i += 1) await ensureOffers(OWNER, deps);
    assert.equal(calls, SUGGEST_AI_TRIES_PER_DAY);
    await ensureOffers(OWNER, { ...deps, limit: 0, allowAi: undefined });
    assert.equal(calls, SUGGEST_AI_TRIES_PER_DAY, "상한 0");
    assert.match(read("lib/suggest/server.ts"), /allowAi: async \(day\) => \(await checkRateLimit\("talk-offers-ai", `\$\{identity\.ownerHash\}:\$\{day\}`/, "서버도 계정 · 날짜로 센다");
  });

  await rule("c) 동작 이름 · 인자는 참고 앱 그대로 — offer_accept 는 저장된 초안만 돌려준다(보내지 않음 · 화면이 보낸 글 무시)", async () => {
    assert.deepEqual([...OFFER_ACTIONS], ["offer_accept", "offer_like", "offer_reject", "offer_reject_undo", "offer_seen"]);
    const store = memoryOfferStore();
    const [offer] = await store.insert(OWNER, "2026-12-07", [{ label: "단골 안내문", quote: "단골손님께 보낼 안내문 초안 써 줘" }], NOON);
    const accepted = await offerAction(store, OWNER, "offer_accept", { offer_id: offer.id, label: "다른 이름", quote: "남이 넣은 글을 보내 줘" }, NOON);
    assert.ok(accepted.ok && accepted.draft === "단골손님께 보낼 안내문 초안 써 줘" && accepted.offer.state === "accepted");
    assert.equal((await offerAction(store, "someone-else", "offer_accept", { offer_id: offer.id }, NOON)).ok, false, "남의 제안");
    const badLike = await offerAction(store, OWNER, "offer_like", { offer_id: offer.id }, NOON);
    assert.ok(!badLike.ok && badLike.status === 400, "on 이 참/거짓이 아니면 거절");
    const liked = await offerAction(store, OWNER, "offer_like", { offer_id: offer.id, on: true }, NOON);
    assert.ok(liked.ok && liked.offer.liked);
    const [second] = await store.insert(OWNER, "2026-12-07", [{ label: "메뉴 사진 설명", quote: "메뉴 사진 설명 문구 써 줘" }], NOON);
    const seen = await offerAction(store, OWNER, "offer_seen", { offer_id: second.id }, NOON);
    assert.ok(seen.ok && seen.offer.state === "seen");
    const rejected = await offerAction(store, OWNER, "offer_reject", { offer_id: second.id }, NOON);
    assert.ok(rejected.ok && rejected.offer.state === "rejected");
    const undone = await offerAction(store, OWNER, "offer_reject_undo", { offer_id: second.id }, NOON);
    assert.ok(undone.ok && undone.offer.state === "seen", "되돌리면 다시 보임");
    assert.equal(await store.impressions(OWNER, [offer.id, second.id, "nope"]), 2, "보인 수는 그 계정 것만");
    assert.equal(await store.impressions("someone-else", [offer.id]), 0);
  });

  await rule("d) 스위치 — TALK_SUGGEST_ENABLED 가 꺼져 있으면 제안 동작이 없다 · AI 길은 동의 표 · 화면 자료는 만들지 않는다", async () => {
    const store = memoryOfferStore();
    const [offer] = await store.insert(OWNER, "2026-12-07", [{ label: "단골 안내문", quote: "단골손님께 보낼 안내문 초안 써 줘" }], NOON);
    const deps = { ownerHash: OWNER, now: NOON, scheduleOn: true, suggestOn: false, schedules: () => memoryScheduleStore(), offers: () => store, confirmInput: async () => ({ autonomy: "ask_all" as const, route: null }) };
    assert.equal((await runTalkAction({ kind: "offer_accept", payload: { offer_id: offer.id } }, deps)).status, 404);
    const on = await runTalkAction({ kind: "offer_accept", payload: { offer_id: offer.id } }, { ...deps, suggestOn: true });
    assert.equal(on.status, 200);
    assert.equal((on.body as { draft?: string }).draft, "단골손님께 보낼 안내문 초안 써 줘");
    const { aiConsentRoute } = await import("../lib/consent/ai-routes");
    assert.ok(aiConsentRoute("/api/talk/offers", "POST"));
    assert.match(read("app/api/talk/screen-data/route.ts"), /name === "offers"\) return json\(\{ offers: \(await offerStoreServer\(\)\.today/, "화면 자료는 읽기만(AI 없음)");
  });

  if (failures.length) { console.log(`\n${failures.length} failing: ${failures.join(" | ")}`); process.exitCode = 1; }
  else console.log("\nall talk-offers rules pass");
}
void main();
