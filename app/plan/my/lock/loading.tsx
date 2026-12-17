import { APP_LOCK_TEXT } from "../../../../lib/app-lock";
import { SubScreen } from "../SubScreen";

/* 들어가는 동안 — 진짜 화면과 같은 머리(← · 제목)만 먼저(route-loading 시험) */
export default function Loading() {
  return <SubScreen id="lock" title={APP_LOCK_TEXT.title} tone="white" />;
}
