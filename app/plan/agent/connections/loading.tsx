"use client";

import { AgentLoading } from "../AgentFrame";
import { CONNECTIONS_TITLE } from "../AgentConnections";

/* 들어가는 동안에도 진짜 화면과 같은 머리(제목 · 뒤로)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <AgentLoading title={CONNECTIONS_TITLE} />; }
