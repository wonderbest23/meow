import { KAKAO_EVENT_NAME, KAKAO_HEADER_NAME } from "./config";
import { KAKAO_CUSTOMER, KAKAO_UI, kakaoNoticeHead } from "./copy";
import type { KakaoConnectionState, KakaoThreadView } from "./server";

/*
 * 카카오톡 채널 확인 화면(/dev/kakao — 합성 미리보기 전용)의 장면. 값은 모두 가짜다.
 * 화면 규칙 scripts/ui-rules.d/kakao.mjs 가 375 · 320px 에서 넘침 · 단추 높이 · 말풍선 자리 · 키 없음 · 친구 아님 잠금을 잰다.
 */
export const KAKAO_FIXTURE_TITLE = "카카오 문의 확인 | 오늘창업";
const AT = "2026-12-20T03:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(AT) + minutes * 60_000).toISOString();
const NOTICE = kakaoNoticeHead("달빛 베이커리");
const DRAFT = "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다.\n주문 케이크는 3일 전까지 예약해 주시면 원하시는 날짜에 맞춰 준비해 드려요. 2호 크기 가격은 확인해서 바로 안내해 드릴게요.";

const thread = (id: string, over: Partial<KakaoThreadView["thread"]> = {}): KakaoThreadView["thread"] => ({
  id, projectId: "fixture-project", planId: "", businessName: "달빛 베이커리", label: "K1B2", lastText: "", lastAt: AT, answeredAt: null, choice: "consented", friend: true, ...over,
});
type Shown = KakaoThreadView["messages"][number];
const message = (id: string, dir: Shown["dir"], text: string, minutes: number, state: Shown["state"] = "done"): Shown => ({ id, dir, text, at: at(minutes), state });
const opened = (minutes = 0) => [message("m0", "in", "안녕하세요", minutes), message("m1", "notice", NOTICE, minutes), message("mc", "consent", KAKAO_CUSTOMER.consentSay, minutes + 1)];

/** note — 처음부터 보이는 한 줄(보낸 뒤 '접수' 한 줄 등) */
export const KAKAO_THREAD_SCENES: ReadonlyArray<{ id: string; view: KakaoThreadView; note?: string }> = [
  {
    id: "ready",
    view: {
      thread: thread("fixture-k1"),
      messages: [...opened(), message("m2", "in", "다음 주 토요일에 생일 케이크 하나 주문하고 싶어요. 2호 크기로 가능할까요?", 2), message("m3", "in", "가격도 알려 주세요.", 3)],
      reply: { kind: "ready", draft: DRAFT, need: "owner", reasons: ["booking", "price", "not_in_facts"], unknown: ["2호 케이크 가격", "받으실 시간 · 초 · 메시지 판이 필요한지와 아주 긴 확인 줄이 와도 줄바꿈"], regenLeft: 3, retryFailed: false },
      key: "ok",
    },
  },
  {
    id: "key-missing",
    view: {
      thread: thread("fixture-k2"),
      messages: [...opened(), message("m2", "in", "주차 되나요?", 3)],
      reply: { kind: "ready", draft: "안녕하세요. 가게 앞에 두 대까지 세울 수 있어요.", need: "none", reasons: [], unknown: [], regenLeft: 0, retryFailed: false },
      key: "none",
    },
  },
  {
    id: "key-invalid",
    view: { thread: thread("fixture-k3", { choice: "none" }), messages: [message("m1", "in", "몇 시까지 하세요?", 0), message("m2", "notice", NOTICE, 0)], reply: { kind: "skipped", why: "no_consent" }, key: "invalid" },
  },
  {
    id: "not-friend",
    view: {
      thread: thread("fixture-k4", { friend: false, choice: "none" }),
      messages: [message("m1", "in", "케이크 픽업 시간 바꿀 수 있나요?", 0), message("m2", "notice", NOTICE, 0)],
      reply: { kind: "skipped", why: "no_consent" },
      key: "ok",
    },
  },
  {
    id: "answered",
    view: {
      thread: thread("fixture-k5", { answeredAt: at(30), choice: "refused" }),
      messages: [
        message("m0", "in", "내일 오전에 픽업 가능할까요?", 0),
        message("m1", "notice", NOTICE, 0),
        message("m2", "in", KAKAO_CUSTOMER.refuseSay, 1),
        message("m3", "auto", KAKAO_CUSTOMER.refusedAck, 1),
        message("m4", "out", "네 가능해요. 오전 10시부터 문 열어요.", 30),
        // 갔는지 모름(Event API 시간 넘음) — 보낸 답 아래 한 줄
        message("m5", "out", "혹시 초도 필요하시면 말씀해 주세요.", 31, "unknown"),
      ],
      reply: { kind: "refused" },
      key: "ok",
    },
  },
  {
    // 카카오가 접수하고 손님 채팅방에 닿기를 기다리는 답 — '보내는 중' 줄 + 보낸 뒤 접수 한 줄(대조 #966 2차 b9)
    id: "sending",
    view: {
      thread: thread("fixture-k8"),
      messages: [...opened(), message("m2", "in", "내일 오후 3시에 찾으러 가도 될까요?", 2), message("m3", "out", "네 가능해요. 3시까지 포장해 둘게요.", 4, "sending")],
      reply: { kind: "none" },
      key: "ok",
    },
    note: KAKAO_UI.accepted,
  },
  {
    id: "failed",
    view: { thread: thread("fixture-k6"), messages: [...opened(), message("m2", "in", "단체 주문 30개도 되나요?", 5)], reply: { kind: "failed", regenLeft: 2 }, key: "ok" },
  },
  {
    id: "long",
    view: {
      thread: thread("fixture-k7"),
      messages: [...opened(), message("m2", "in", "https://smartstore.example.com/dalbit-bakery/products/1234567890?utm_source=kakao&utm_medium=chat 이 상품이랑같은거로아주길게띄어쓰기없이쓴문장이와도칸을넘지않아야해요", 2)],
      reply: { kind: "drafting" },
      key: "ok",
    },
  },
];

const URL = "https://oneulstart.com/api/inbound/kakao/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd";
const HEADER = { name: KAKAO_HEADER_NAME, value: "ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210-_ZyXw" };
export const KAKAO_CONNECT_SCENES: ReadonlyArray<{ id: string; state: KakaoConnectionState }> = [
  { id: "connect-off", state: { connected: false, aiOn: true } },
  { id: "connect-on", state: { connected: true, aiOn: false, url: URL, header: HEADER, eventName: KAKAO_EVENT_NAME, live: false, key: "none" } },
  { id: "connect-live", state: { connected: true, aiOn: true, url: URL, header: HEADER, eventName: KAKAO_EVENT_NAME, live: true, key: "ok" } },
];
