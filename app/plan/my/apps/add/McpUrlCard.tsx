"use client";

import { useId, useState } from "react";
import { Link2 } from "lucide-react";
import { leavePhoneFrame } from "../../../../../lib/client/phone-frame";
import styles from "../../my.module.css";

/*
 * 주소로 연결(MCP 서버) — 운영자 계정 + 스위치(MCP_CUSTOM_URL=operator)일 때만 보인다(서버 문도 같은 조건 · lib/connect/service.ts).
 * 실측 없음 — 기존 부품 조합: 묶음 라벨(14 #949494) · 흰 카드 · 검색 알약 모양 입력(46 #EDEDED) · 검정 알약 48.
 * 주소 규칙(https · 공개 이름 · 443 …)은 서버가 본다. 여기서는 https 로 시작하는지만 보고 보낸다.
 */
const FAIL: Record<string, string> = { CONNECT_NO_DCR: "이 서버는 아직 연결할 수 없어요(앱 등록이 먼저 필요해요).", CONNECT_EXISTS: "이미 연결한 서버예요." };

export function McpUrlCard() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const submit = async () => {
    if (busy || !url.trim().startsWith("https://")) { setError("https 로 시작하는 주소를 넣어 주세요."); return; }
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/connect/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: url.trim() }) });
      const body = await res.json().catch(() => null) as { authorizeUrl?: string; error?: { code?: string; message?: string } } | null;
      if (res.ok && body?.authorizeUrl?.startsWith("https://")) { leavePhoneFrame(body.authorizeUrl); return; }
      setError(FAIL[body?.error?.code ?? ""] ?? (res.status === 400 && body?.error?.message ? `${body.error.message}.` : "지금은 연결을 시작하지 못했어요."));
    } catch { setError("지금은 연결을 시작하지 못했어요."); }
    setBusy(false);
  };
  return <section className={styles.group} aria-labelledby="my-mcp-url" data-my-mcp-url="">
    <h2 id="my-mcp-url" className={styles.groupLabel} data-my-group-label="">주소로 연결(운영자)</h2>
    <div className={`${styles.card} ${styles.mcpUrl}`}>
      <label className={styles.search} htmlFor={inputId}>
        <Link2 className={styles.searchIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
        <input id={inputId} type="url" inputMode="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https:// MCP 서버 주소" aria-label="MCP 서버 주소" autoComplete="off" spellCheck={false} />
      </label>
      <button type="button" className={styles.blackPill} onClick={() => void submit()} disabled={busy} aria-busy={busy} data-my-mcp-connect="">{busy ? "여는 중" : "연결하기"}</button>
      {error && <p className={styles.appFail} role="alert">{error}</p>}
    </div>
  </section>;
}
