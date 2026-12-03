"use client";

import { Suspense } from "react";
import { AgentLoading } from "../AgentFrame";
import AgentConnections, { CONNECTIONS_TITLE } from "../AgentConnections";

/* 앱 · 서비스 연결 — 연결은 계정에 붙는다(사업마다 따로가 아니다). 주소의 planId 는 뒤로 가기가 그 사업의 실행판으로 가는 데만 쓴다 */
export default function AgentConnectionsPage() {
  return <Suspense fallback={<AgentLoading title={CONNECTIONS_TITLE} />}><AgentConnections /></Suspense>;
}
