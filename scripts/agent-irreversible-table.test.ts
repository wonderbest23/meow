import assert from "node:assert/strict";
import { checkAction, IRREVERSIBLE_TABLE, irreversibleButton, irreversibleRow, LABEL_HEADS, pressTier, readingLink, type GuardContext } from "../lib/agent/run/guard";
import type { ScreenElement } from "../lib/agent/run/types";

/*
 * 되돌리기 어려운 상태 변경 표 규칙(lib/agent/run/guard.ts 의 IRREVERSIBLE_TABLE) — 2026-12-06 실물 시험:
 * [카트에 넣기] 링크가 승인 대상이 아니라 AI 가 누르면 그냥 눌렸고, 반대로 '구매 리뷰 (390)' 같은 읽기 링크가 결제로 걸렸다.
 *   1) 표는 담기 · 신청 · 예약 · 보내기 · 삭제 · 결제 · 송금 · 탈퇴 · 최종 제출 · 동의를 모두 품고, 줄마다 잡아야 할 예가 있다
 *   2) 표의 모든 예는 단추로도 · 링크로도 · 제출 단추로도 걸린다(낱말은 요소 종류와 상관없이) — 그 줄의 까닭(결제 · 제출)으로
 *   3) 기본 단계에서 그 예를 누르려 하면 승인 카드(approve)가 나온다 — 결제 · 송금 · 끝 줄은 손님이 누르고(hand), 담기 · 보내기 줄은 승인한 그 버튼 하나를 엔진이(press)
 *   4) 뚜렷한 읽기 링크(끝말이 리뷰 · 안내 · 내역 …)는 걸리지 않는다. 같은 글이 단추면 넉넉하게 묻는다
 *   5) 이름만 있는 단추([장바구니])는 단추든 링크든 담기로 걸린다(2026-12-07 운영: 담기 단추가 이름만 '장바구니'인 링크라 카드 없이 눌렸다).
 *      끝말이 보기 · 가기 · 이동인 것([장바구니 보기])은 보는 단추라 걸리지 않는다 — 결제 · 송금 같은 손님 몫 줄은 단추면 그대로 묻는다
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const el = (label: string, kind: ScreenElement["kind"] = "button", extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind, rect: { x: 0, y: 0, w: 100, h: 40 }, ...extra });
const ctx = (element: ScreenElement, url = "https://shop.example/item"): GuardContext => ({ observation: { url, title: "", text: "", elements: [element], focused: null }, allow: ["shop.example"], allowedTexts: [], typing: "free" });
const click = { kind: "click" as const, x: 10, y: 10 };

/** 2026-12-06 실측 화면의 읽기 링크(쇼핑몰 상품 쪽) — 결제 · 담기로 걸리면 안 된다 */
const READING_LINKS = ["구매 리뷰 (390)", "5만원이상 구매 시 2천원 추가적립 안내", "결제 내역", "주문 내역 보기", "예약 안내", "배송 · 반품 안내", "구매후기", "삭제 방법", "Payment history", "Customer reviews"];

rule("1) 표는 담기 · 신청 · 예약 · 보내기 · 삭제 · 결제 · 송금 · 탈퇴 · 최종 제출 · 동의를 모두 품고, 줄마다 예가 있다", () => {
  const kinds = new Set(IRREVERSIBLE_TABLE.map((row) => row.kind));
  for (const kind of ["cart", "apply", "book", "send", "delete", "pay", "transfer", "leave", "final", "agree"] as const) assert.ok(kinds.has(kind), `표에 ${kind} 줄`);
  assert.equal(kinds.size, IRREVERSIBLE_TABLE.length, "종류는 하나씩");
  for (const row of IRREVERSIBLE_TABLE) assert.ok(row.examples.length >= 2, `${row.kind}: 예 두 개 이상`);
});

rule("2) 표의 모든 예는 단추 · 링크 · 제출 단추 어느 모양이든 그 줄의 까닭으로 걸린다", () => {
  for (const row of IRREVERSIBLE_TABLE) for (const label of row.examples) for (const shape of [el(label), el(label, "link"), el(label, "button", { submit: true }), el(label, "input", { inputType: "submit", submit: true })]) {
    const where = `${row.kind} · ${shape.kind}${shape.submit ? "(제출)" : ""} · '${label}'`;
    assert.equal(irreversibleRow(shape)?.kind, row.kind, `${where}: 그 줄에 걸린다`);
    assert.equal(irreversibleButton(shape), row.reason, `${where}: 까닭`);
  }
});

rule("3) 기본 단계에서 표의 예를 누르려 하면 승인 카드 — 결제 · 끝 줄은 손님이, 담기 · 보내기 줄은 승인한 버튼 하나를 엔진이", () => {
  for (const row of IRREVERSIBLE_TABLE) for (const label of row.examples) for (const shape of [el(label), el(label, "link")]) {
    const where = `${row.kind} · ${shape.kind} · '${label}'`;
    const verdict = checkAction(click, ctx(shape));
    assert.equal(verdict.verdict, "ask", `${where}: 묻지 않고 눌렸다`);
    assert.ok(verdict.verdict === "ask" && verdict.ask.kind === "approve", `${where}: 승인 카드`);
    assert.equal(verdict.verdict === "ask" && verdict.ask.tier, row.reason === "payment" ? "hand" : row.tier, `${where}: 누가 누르나`);
    assert.equal(pressTier(shape, row.reason, "https://shop.example/item"), row.reason === "payment" ? "hand" : row.tier, `${where}: pressTier`);
  }
  // 실측 그대로 — 상품 쪽의 [카트에 넣기] 링크
  const cart = checkAction(click, ctx(el("카트에 넣기", "link")));
  assert.ok(cart.verdict === "ask" && cart.ask.kind === "approve" && cart.ask.tier === "press" && cart.ask.verb === "카트에 넣기", JSON.stringify(cart));
});

rule("4) 뚜렷한 읽기 링크는 걸리지 않고 그냥 열린다 · 같은 글이 단추면 넉넉하게 묻는다", () => {
  for (const label of READING_LINKS) {
    assert.ok(readingLink(el(label, "link")), `읽기 링크: ${label}`);
    assert.equal(irreversibleButton(el(label, "link")), null, `읽기 링크가 걸렸다: ${label}`);
    assert.equal(checkAction(click, ctx(el(label, "link"))).verdict, "allow", `읽기 링크는 그냥: ${label}`);
    assert.ok(!readingLink(el(label)), `단추는 읽기 링크가 아니다: ${label}`);
  }
  for (const label of ["구매 리뷰 (390)", "5만원이상 구매 시 2천원 추가적립 안내", "결제 내역"]) assert.equal(checkAction(click, ctx(el(label))).verdict, "ask", `같은 글의 단추는 묻는다: ${label}`);
  // 끝말이 행동이면 읽기 링크가 아니다 — 읽을거리 낱말이 앞에 섞여도
  for (const label of ["리뷰 보고 바로구매", "결제 안내 확인 후 결제하기", "이용 약관 동의하고 가입"]) assert.notEqual(irreversibleButton(el(label, "link")), null, `행동 링크: ${label}`);
});

rule("5) 이름만 있는 [장바구니]는 단추 · 링크 모두 담기로 걸리고, 끝말이 보기 · 이동인 것은 걸리지 않는다", () => {
  for (const label of ["장바구니", "카트", "Cart", "장바구니 (3)"]) for (const kind of ["button", "link", "other"] as const) {
    assert.equal(irreversibleRow(el(label, kind))?.kind, "cart", `${kind}: ${label}`);
    assert.equal(checkAction(click, ctx(el(label, kind))).verdict, "ask", `${kind}: ${label} 는 묻는다`);
  }
  for (const head of LABEL_HEADS) for (const label of head.examples) for (const kind of ["button", "link", "other"] as const) {
    assert.equal(irreversibleButton(el(label, kind)), null, `${kind}: ${label} 는 보는 단추`);
    assert.equal(checkAction(click, ctx(el(label, kind))).verdict, "allow", `${kind}: ${label} 는 그냥 연다`);
  }
  // 손님 몫(결제 · 송금 …) 줄은 끝말이 보기여도 단추면 묻는다
  for (const label of ["결제 내역 보기", "송금하러 가기"]) assert.equal(checkAction(click, ctx(el(label))).verdict, "ask", `손님 몫 단추: ${label}`);
  // 메뉴 · 이동 링크는 예전처럼 눌러도 된다
  for (const label of ["사업자등록 신청", "로그인", "다음", "업종 검색"]) assert.equal(checkAction(click, ctx(el(label, label === "다음" || label === "업종 검색" ? "button" : "link"))).verdict, "allow", label);
});

if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
else console.log("agent-irreversible-table: 되돌리기 어려운 상태 변경 표 규칙 통과");
