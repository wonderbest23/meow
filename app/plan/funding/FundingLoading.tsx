import { FUNDING_COPY } from "../../../lib/funding/copy";
import PlanLoading from "../PlanLoading";
import { SubScreen } from "../my/SubScreen";

/* 펀딩 화면 — 들어가는 동안에도 진짜 화면과 같은 틀(SubScreen · 회색 바탕 · 가운데 제목)을 먼저 그린다(route-loading 시험) */
export function FundingLoading({ id, title }: { id: string; title: string }) {
  return <SubScreen id={id} title={title} tone="gray"><PlanLoading fill variant="compact" /></SubScreen>;
}

export const FUNDING_LOADING = {
  campaign: { id: "funding", title: FUNDING_COPY.campaignTitle },
  mine: { id: "funding-mine", title: FUNDING_COPY.mineTitle },
  manage: { id: "funding-manage", title: FUNDING_COPY.manageTitle },
  new: { id: "funding-new", title: FUNDING_COPY.newTitle },
} as const;
