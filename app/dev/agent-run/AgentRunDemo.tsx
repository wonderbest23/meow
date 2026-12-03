"use client";

import { useEffect, useMemo, useState } from "react";
import { AgentRunCard } from "../../../components/agent-run-card";
import { AppButton } from "../../../components/app-button";
import { findRecipe } from "../../../lib/agent/recipes";
import { devSseLive } from "../../../lib/agent/remote/live";
import styles from "./page.module.css";

/* 채팅처럼 보이는 단순한 화면에 카드 하나. 작업 번호를 주소(?run=)에 적어 둬서 화면을 껐다 켜도 같은 작업에 다시 붙는다 */
export default function AgentRunDemo({ server }: { server: string }) {
  const [runId, setRunId] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState("");
  const connect = useMemo(() => (runId ? devSseLive(server, runId) : null), [server, runId]);
  const loadSaved = () => { fetch(`${server}/vault`).then((res) => res.json()).then((body: { items: unknown[] }) => setSaved(body.items.length)).catch(() => setSaved(0)); };
  useEffect(() => { setRunId(new URLSearchParams(window.location.search).get("run")); loadSaved(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function start(demo: "fake" | "hometax") {
    setError("");
    try {
      const res = await fetch(`${server}/runs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ demo }) });
      const { id } = await res.json() as { id: string };
      window.history.replaceState(null, "", `?run=${encodeURIComponent(id)}`);
      setRunId(id);
    } catch { setError("작업 서버가 꺼져 있어요"); }
  }
  async function forget() { await fetch(`${server}/vault`, { method: "DELETE" }).catch(() => undefined); loadSaved(); }

  return <div className={styles.thread}>
    <p className={styles.user}>사업자등록 해 줘</p>
    {runId && connect
      ? <><p className={styles.assistant}>서버에서 대신 진행할게요. 앱을 꺼도 이어져요.</p><AgentRunCard key={runId} connect={connect} title="사업자등록" recipe={findRecipe("biz-registration")} defaultOpen /></>
      : <><p className={styles.assistant}>{error || "어디에서 해 볼까요?"}</p><div className={styles.choices}><AppButton onClick={() => void start("fake")}>가짜 신청 사이트</AppButton><AppButton variant="secondary" onClick={() => void start("hometax")}>홈택스 첫 화면</AppButton></div></>}
    <div className={styles.foot}>
      {runId && <AppButton variant="text" size="small" onClick={() => { window.history.replaceState(null, "", window.location.pathname); setRunId(null); loadSaved(); }}>새 작업</AppButton>}
      {saved > 0 && <AppButton variant="text" size="small" onClick={() => void forget()}>저장한 로그인 지우기</AppButton>}
    </div>
  </div>;
}
