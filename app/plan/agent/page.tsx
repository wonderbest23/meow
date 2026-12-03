"use client";

import BusinessKeyed from "../BusinessKeyed";
import { AgentLoading } from "./AgentFrame";
import AgentBoard from "./AgentBoard";

/* 실행판 — 주소의 사업(planId)이 바뀌면 그 사업으로 새로 그린다(BusinessKeyed) */
export default function AgentBoardPage() {
  return <BusinessKeyed fallback={<AgentLoading />}><AgentBoard /></BusinessKeyed>;
}
