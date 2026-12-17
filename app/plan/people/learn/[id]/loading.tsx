"use client";

import { useT } from "../../../../../lib/i18n/client";
import { LEARN_HREF } from "../../../../../lib/staff-learn/config";
import { SubScreen } from "../../../my/SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() {
  const t = useT();
  return <SubScreen id="staff-learn-item" title={t("learn.title")} tone="white" back={{ href: LEARN_HREF, label: t("learn.backToList") }} />;
}
