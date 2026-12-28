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
      subject: fixed ? "[오늘창업] 홈페이지 수정이 완료됐어요" : "[오늘창업] 홈페이지 제작이 완료됐어요",
      text: [
        fixed ? "요청하신 수정이 완료됐어요. 확인하고 공개해 주세요." : "신청하신 홈페이지 제작이 완료됐어요. 확인하고 공개해 주세요.",
        homepageManageUrl(order.planId),
        "",
        SUPPORT_FOOTER,
      ].join("\n"),
    }, config), config.key, `homepage-work/${order.orderId}/${fixed}`, transport);
    return sent.ok;
  } catch { return false; }
}

const OPERATOR_NOTICES = {
  fix: { title: "홈페이지 수정 요청이 들어왔습니다", page: "makes" },
  address: { title: "홈페이지 제작 — 손님이 도메인을 신청했습니다", page: "domains" },
  published: { title: "홈페이지 제작 — 손님이 공개했습니다", page: "makes" },
} as const;
/** 운영자에게 — 할 일이 생겼을 때만. 손님 이름 · 번호 · 적은 글은 싣지 않는다(처리함에서 본다) */
export function tellOperator(kind: keyof typeof OPERATOR_NOTICES, orderId: string, domain?: string) {
  const { title, page } = OPERATOR_NOTICES[kind];
  return notifyOperator(title, [...(domain ? [`도메인: ${domain}`] : []), `주문번호: ${orderId}`, "", `처리하기: https://oneulstart.com/admin/${page}`]);
}
