import { notFound } from "next/navigation";
import { applyRequestEnabled } from "../../../lib/apply/config";
import AdminApply from "./AdminApply";

export const dynamic = "force-dynamic";

/* 관리자 신청 목록(lib/apply) — 스위치(APPLY_REQUEST_ENABLED)가 꺼져 있으면 없는 화면(404). 관리자 메뉴 줄에는 켤 때 넣는다 */
export default function AdminApplyPage() {
  if (!applyRequestEnabled()) notFound();
  return <AdminApply />;
}
