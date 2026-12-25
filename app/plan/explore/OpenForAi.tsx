"use client";

import { useState } from "react";
import { OPEN_MCP_URL, OPEN_TEXT } from "../../../lib/open/open-config";
import styles from "./showcase.module.css";

/* 찾아보기 맨 아래 — 열린 자료(사업 구경 · 창업 정보)를 쓰던 AI 에서도 읽게 연결 주소를 복사한다. 읽기만 되는 주소라 열쇠 · 손님 자료가 없다(lib/open/mcp.ts) */
export default function OpenForAi() {
  const [status, setStatus] = useState("");
  const copy = async () => { try { await navigator.clipboard.writeText(OPEN_MCP_URL); setStatus(OPEN_TEXT.mcpCopied); } catch { setStatus(OPEN_TEXT.mcpFailed); } };
  return <div className={styles.forAi} data-open-for-ai=""><button type="button" className={styles.textButton} onClick={() => void copy()}>{OPEN_TEXT.mcp}</button><p className={styles.status} role="status">{status}</p></div>;
}
