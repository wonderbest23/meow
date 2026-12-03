"use client";

import BusinessKeyed from "../../BusinessKeyed";
import { AgentLoading } from "../AgentFrame";
import AgentTask from "../AgentTask";

/* 준비 화면 — 일 한 장(/plan/agent/biz-registration). 주소의 사업(planId)이 바뀌면 새로 그린다 */
export default function AgentTaskPage() {
  return <BusinessKeyed fallback={<AgentLoading />}><AgentTask /></BusinessKeyed>;
}
