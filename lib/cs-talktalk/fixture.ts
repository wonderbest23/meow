import { talkNoticeHead } from "./copy";
import type { TalkConnectionState, TalkThreadView } from "./server";

/*
 * 네이버 톡톡 확인 화면(/dev/talktalk — 합성 미리보기 전용)의 장면. 값은 모두 가짜다.
 * 화면 규칙 scripts/ui-rules.d/talktalk.mjs 가 375 · 320px 에서 넘침 · 잘림 · 단추 높이 · 말풍선 자리 · 키 없음 잠금을 잰다.
 */
export const TALK_FIXTURE_TITLE = "톡톡 문의 확인 | 오늘창업";
const AT = "2026-12-20T03:00:00.000Z";
const at = (minutes: number) => new Date(Date.parse(AT) + minutes * 60_000).toISOString();
/** 손님에게 가는 안내의 머리 두 줄 — 안내와 같은 글(lib/cs-talktalk/copy.ts talkNoticeHead) */
const NOTICE = talkNoticeHead("달빛 베이커리");
const DRAFT = "안녕하세요, 달빛 베이커리입니다. 문의 주셔서 고맙습니다.\n주문 케이크는 3일 전까지 예약해 주시면 원하시는 날짜에 맞춰 준비해 드려요. 2호 크기 가격은 확인해서 바로 안내해 드릴게요.";

const thread = (id: string, over: Partial<TalkThreadView["thread"]> = {}): TalkThreadView["thread"] => ({
  id, projectId: "fixture-project", planId: "", businessName: "달빛 베이커리", label: "A1B2", lastText: "", lastAt: AT, answeredAt: null, age: "ok", refused: false, ...over,
});
type Shown = TalkThreadView["messages"][number];
const message = (id: string, dir: Shown["dir"], text: string, minutes: number, state: Shown["state"] = "done"): Shown => ({ id, dir, text, at: at(minutes), state });

export const TALK_THREAD_SCENES: ReadonlyArray<{ id: string; view: TalkThreadView }> = [
  {
    id: "ready",
    view: {
      thread: thread("fixture-t1"),
      messages: [message("m1", "notice", NOTICE, 0), message("m2", "in", "다음 주 토요일에 생일 케이크 하나 주문하고 싶어요. 2호 크기로 가능할까요?", 1), message("m3", "in", "가격도 알려 주세요.", 2)],
      reply: { kind: "ready", draft: DRAFT, need: "owner", reasons: ["booking", "price", "not_in_facts"], unknown: ["2호 케이크 가격", "받으실 시간 · 초 · 메시지 판이 필요한지와 아주 긴 확인 줄이 와도 줄바꿈"], regenLeft: 3, retryFailed: false },
      key: "ok",
    },
  },
  {
    id: "key-missing",
    view: {
      thread: thread("fixture-t2"),
      messages: [message("m1", "notice", NOTICE, 0), message("m2", "in", "주차 되나요?", 3)],
      reply: { kind: "ready", draft: "안녕하세요. 가게 앞에 두 대까지 세울 수 있어요.", need: "none", reasons: [], unknown: [], regenLeft: 0, retryFailed: false },
      key: "none",
    },
  },
  {
    id: "key-invalid",
    view: { thread: thread("fixture-t3"), messages: [message("m1", "in", "몇 시까지 하세요?", 0)], reply: { kind: "skipped", why: "before_notice" }, key: "invalid" },
  },
  {
    id: "answered",
    view: {
      thread: thread("fixture-t4", { answeredAt: at(30), refused: true }),
      messages: [
        message("m1", "in", "AI 빼고 답해 주세요. 내일 오전에 픽업 가능할까요?", 0),
        message("m2", "auto", "알겠어요. AI 없이 사장님이 직접 답해 드릴게요.", 0),
        message("m3", "partner", "네 가능해요. 오전 10시부터 문 열어요.", 20),
        message("m4", "out", "내일 뵐게요. 고맙습니다!", 30),
        // 갔는지 모름(보내기 API 시간 넘음) — 보낸 답 아래 한 줄
        message("m5", "out", "혹시 초도 필요하시면 말씀해 주세요.", 31, "unknown"),
      ],
      reply: { kind: "refused" },
      key: "ok",
    },
  },
  {
    id: "failed",
    view: { thread: thread("fixture-t5"), messages: [message("m1", "notice", NOTICE, 0), message("m2", "in", "단체 주문 30개도 되나요?", 5)], reply: { kind: "failed", regenLeft: 2 }, key: "ok" },
  },
  {
    id: "long",
    view: {
      thread: thread("fixture-t6"),
      messages: [message("m1", "notice", NOTICE, 0), message("m2", "in", "https://smartstore.example.com/dalbit-bakery/products/1234567890?utm_source=talktalk&utm_medium=chat 이 상품이랑같은거로아주길게띄어쓰기없이쓴문장이와도칸을넘지않아야해요", 1)],
      reply: { kind: "drafting" },
      key: "ok",
    },
  },
];

export const TALK_CONNECT_SCENES: ReadonlyArray<{ id: string; state: TalkConnectionState }> = [
  { id: "connect-off", state: { connected: false, aiOn: true } },
  { id: "connect-on", state: { connected: true, aiOn: false, url: "https://oneulstart.com/api/inbound/talktalk/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd", live: false, key: "none" } },
  { id: "connect-live", state: { connected: true, aiOn: true, url: "https://oneulstart.com/api/inbound/talktalk/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd", live: true, key: "ok" } },
];
