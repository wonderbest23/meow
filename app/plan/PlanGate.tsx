"use client";

import { usePathname } from "next/navigation";
import { SIDE_LOGIN_LINE, TalkLoginGate } from "../../components/talk-side-screen";

export interface PlanGateProps { reason: "login_required" }

/**
 * 로그인이 필요할 때 보여주는 안내. 실제 차단은 서버가 하고, 여기서는 이유와 다음 행동만 알린다.
 * 결제 갈래('여기부터는 유료예요')는 뺐다 — 사업계획서는 누구에게나 무료다(2026-12-27 사장님).
 */
export default function PlanGate({ reason }: PlanGateProps) {
  /*
   * 로그인 후 지금 보던 자리로 돌아오게 한다.
   *
   * pathname 만 쓰면 물음표 뒤가 잘린다 — /plan/start?consult=... 로 온 손님이
   * 로그인하고 오면 상담 내용이 사라진 빈 화면을 만났다. 주소창의 질의까지
   * 통째로 들고 간다(서버 렌더에서는 window 가 없으므로 pathname 만).
   */
  const pathname = usePathname();
  const search = typeof window === "undefined" ? "" : window.location.search;
  const backTo = (pathname || "/plan") + search;

  /*
   * 로그인 전 — 대화 · 옆 화면 · 내 계정과 같은 한 벌(TalkLoginGate: 가운데 한 줄 17 + 검정 알약 45 × 158, 참고 앱 빈 상태 실측 12-2-a).
   * '완성 예시 보기'(/plan)는 뺐다 — /plan 이 로그인 화면으로 되돌려 보내 막다른 길이었다(2026-11-02)
   */
  if (reason === "login_required") return <TalkLoginGate line={SIDE_LOGIN_LINE} next={backTo} />;
  return null;
}
