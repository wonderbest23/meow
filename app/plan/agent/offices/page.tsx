"use client";

import BusinessKeyed from "../../BusinessKeyed";
import { AgentLoading } from "../AgentFrame";
import AgentOffices from "./AgentOffices";

/* 사무실 주소 찾기 · 비교(/plan/agent/offices). 주소의 사업(planId)이 바뀌면 새로 그린다 */
export default function AgentOfficesPage() {
  return <BusinessKeyed fallback={<AgentLoading />}><AgentOffices /></BusinessKeyed>;
}
