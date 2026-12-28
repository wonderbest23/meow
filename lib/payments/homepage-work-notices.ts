import { homepageManageUrl, landingEmailConfiguration, sendLandingLeadEmail, SUPPORT_FOOTER, withSupportReplyTo } from "../landing/lead-email";
import { notifyOperator } from "../ops-alerts";
import type { HomepageWorkOrder } from "./homepage-work-orders";

/**
 * 손님에게 '다 만들었어요 · 다 고쳤어요' 메일 — 던지지 않는다. 보냈으면 true(운영자 화면이 '메일도 보냈어요 / 문자로 알려 주세요'를 고른다).
 * 같은 완성은 한 번만 간다(주문 번호 + 끝낸 횟수).
 */
export async function mailHomepageReady(order: HomepageWorkOrder, transport?: typeof fetch): Promise<boolean> {
  const config = landingEmailConfiguration();
  if (!config || !order.email) return false;
  const fixed = order.work.fixes.length;
  try {
    const sent = await sendLandingLeadEmail(withSupportReplyTo({
      from: config.from, to: order.email,
      subject: fixed ? "[오늘창업] 부탁하신 곳을 고쳤어요" : "[오늘창업] 홈페이지를 다 만들었어요",
      text: [
        fixed ? "부탁하신 곳을 고쳤어요. 확인하고 공개해 주세요." : "맡기신 홈페이지를 다 만들었어요. 확인하고 공개해 주세요.",
        homepageManageUrl(order.planId),
        "",
        SUPPORT_FOOTER,
      ].join("\n"),
    }, config), config.key, `homepage-work/${order.orderId}/${fixed}`, transport);
    return sent.ok;
  } catch { return false; }
}

const OPERATOR_NOTICES = {
  fix: { title: "홈페이지 고쳐 주세요 — 손님 요청", page: "makes" },
  address: { title: "홈페이지 대신 만들기 — 손님이 주소를 정했습니다", page: "domains" },
  published: { title: "홈페이지 대신 만들기 — 손님이 공개했습니다", page: "makes" },
} as const;
/** 운영자에게 — 할 일이 생겼을 때만. 손님 이름 · 번호 · 적은 글은 싣지 않는다(처리함에서 본다) */
export function tellOperator(kind: keyof typeof OPERATOR_NOTICES, orderId: string, domain?: string) {
  const { title, page } = OPERATOR_NOTICES[kind];
  return notifyOperator(title, [...(domain ? [`주소: ${domain}`] : []), `주문번호: ${orderId}`, "", `처리하기: https://oneulstart.com/admin/${page}`]);
}
