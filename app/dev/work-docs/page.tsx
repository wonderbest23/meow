import { notFound } from "next/navigation";
import theme from "../../../components/workspace-theme.module.css";
import WorkDocsDemo from "./WorkDocsDemo";

/* 서류 준비 부품(lib/work) 시연 화면 — 개발 전용(운영에서는 열리지 않는다). 가짜 세무사 글 · 가짜 AI 로 브라우저 안에서만 돈다(서버 · 실제 AI 를 부르지 않는다) */
export default function WorkDocsPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light" data-work-docs-preview>
    <style>{"body:has([data-work-docs-preview]) .support-chat-widget { display: none; }"}</style>
    <WorkDocsDemo />
  </div>;
}
