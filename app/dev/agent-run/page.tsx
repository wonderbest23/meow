import { notFound } from "next/navigation";
import theme from "../../../components/workspace-theme.module.css";
import AgentRunDemo from "./AgentRunDemo";
import styles from "./page.module.css";

/* 가상 브라우저 에이전트 시제품 확인 화면 — 개발 전용(운영에서는 열리지 않는다). 서버: node --import tsx scripts/agent-runner/server.ts */
export default function AgentRunPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <div className={`plan-ui ${theme.theme}`} data-agent-run-preview><style>{"body:has([data-agent-run-preview]) .support-chat-widget { display: none; }"}</style>
    <main className={styles.page}><AgentRunDemo server="http://127.0.0.1:60311" /></main>
  </div>;
}
