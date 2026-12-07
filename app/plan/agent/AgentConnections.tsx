"use client";

import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useConnectRun, useConnections } from "../../../components/agent-connect";
import { AppButton } from "../../../components/app-button";
import { StatusBadge } from "../../../components/status-badge";
import { CONNECTION_CATEGORIES, CONNECTION_KEEP_DAYS, type ConnectionCategory } from "../../../lib/agent/connections";
import type { ConnectionRow } from "../../../lib/agent/connections-service";
import { agentBoardHref } from "../../../lib/agent/links";
import { talkReturnOf } from "../../../lib/connect/talk-return";
import { useTalkReturn } from "../../../components/use-talk-return";
import { AgentFrame, AgentLoading } from "./AgentFrame";
import styles from "./agent.module.css";
import { PhoneVaultLine } from "../../../components/phone-vault-sheet";
import { VaultAccessLine } from "../../../components/vault-access-line";

/*
 * 앱 · 서비스 연결 — 한 줄에 이름 + 한 줄 설명 + 오른쪽 상태 하나.
 *   연결됨      ✓ 연결됨 — 줄을 누르면 연결한 날 · 마지막으로 쓴 날과 [연결 끊기]
 *   연결 가능   [연결] — 누르면 화면 전체 팝업에서 직접 로그인(components/agent-connect.tsx). 닫아도 작은 카드가 줄 아래에 남는다
 *   그 밖       '준비 중'(아직 열지 않은 서비스 · 기능이 꺼져 있거나 운영자 계정이 아님) · '쓸 때마다 인증'(로그인 상태를 저장하지 않는 정부 사이트) · '연결 불가'(자동 브라우저를 막는 사이트 — 까닭 한 줄)
 * 그다음 줄: 서버 금고 접근(active · partial · none · off · 가장 이른 만료 — components/vault-access-line.tsx, 작업표 03-L159, 스위치 AGENT_VAULT_ACCESS_ENABLED)
 * 맨 위 줄: 휴대폰 금고(켜짐 · 꺼짐 · 서버 금고) — 누르면 설정 시트(components/phone-vault-sheet.tsx — 실행판 화면 규칙(agent-board)과 따로 쓰는 공용 시트, 스위치가 꺼져 있으면 없음)
 * 목록과 상태는 서버가 준다(/api/agent/connections — lib/agent/connections-service.ts). 화면은 주소 · 판별 규칙을 모른다.
 */
export const CONNECTIONS_TITLE = "앱 · 서비스 연결";
const day = (iso: string | null) => { if (!iso) return ""; const at = new Date(iso); return Number.isNaN(at.getTime()) ? "" : `${at.getMonth() + 1}월 ${at.getDate()}일`; };

/** 연결된 줄을 펼쳤을 때의 한 줄 — 연결한 날과 마지막으로 쓴 날 */
export function connectedLine(row: Pick<ConnectionRow, "connectedAt" | "lastUsedAt">): string {
  const made = day(row.connectedAt), used = day(row.lastUsedAt);
  return `${made ? `${made}에 연결했어요` : "연결돼 있어요"} · ${used ? `마지막으로 쓴 날 ${used}` : "아직 쓰지 않았어요"}`;
}

export default function AgentConnections() {
  const params = useSearchParams();
  const planId = params.get("planId");
  const transferId = params.get("vault") === "transfer" ? params.get("id") : null;
  const { list, failed, reload, disconnect: cut } = useConnections();
  // 대화 카드에서 열었으면(?from=talk — lib/connect/talk-return.ts) 뒤로 · 팝업 닫기 · 연결 끝남이 그 대화로
  const back = talkReturnOf(params);
  const toTalk = useTalkReturn(back);
  const run = useConnectRun((why) => { if (!(back && (why === "done" || why === "gone") && toTalk())) void reload(); }, { onClosed: () => void toTalk() });
  const [category, setCategory] = useState<ConnectionCategory | "all">("all");
  const [cutting, setCutting] = useState<string | null>(null);
  const [cutError, setCutError] = useState<string | null>(null);
  const backHref = back?.href ?? agentBoardHref(planId);

  if (!list && !failed) return <AgentLoading title={CONNECTIONS_TITLE} />;
  const items = list?.items ?? [];
  const chips = CONNECTION_CATEGORIES.filter((item) => items.some((row) => row.category === item.id));
  const shown = items.filter((row) => category === "all" || row.category === category);

  const disconnect = async (row: ConnectionRow) => {
    if (cutting) return;
    setCutting(row.id); setCutError(null);
    if (!(await cut(row.id))) setCutError(row.id);
    setCutting(null);
  };

  return <AgentFrame title={CONNECTIONS_TITLE} backHref={backHref}>
    <div className={styles.scroll}><div className={styles.content}>
      <PhoneVaultLine transferId={transferId} />
      <VaultAccessLine />
      <p className={styles.lead}>한 번만 직접 로그인하면 다음부터는 로그인 없이 이어서 해요. 비밀번호는 저장하지 않아요.</p>
      {failed && !list ? <p className={styles.note} role="alert">목록을 불러오지 못했어요. 잠시 후 다시 열어 주세요.</p> : <>
        <div className={styles.chips} role="group" aria-label="분류">
          {[{ id: "all" as const, label: "전체" }, ...chips].map((chip) => <AppButton key={chip.id} variant={category === chip.id ? "primary" : "secondary"} size="small" aria-pressed={category === chip.id} onClick={() => setCategory(chip.id)} data-connection-chip={chip.id}>{chip.label}</AppButton>)}
        </div>
        <ul className={styles.rows} data-agent-connections>{shown.map((row) => {
          const text = <span className={styles.rowText}><b>{row.name}</b><span>{row.summary}</span>{row.status !== "soon" && row.reason && <small>{row.reason}</small>}</span>;
          const active = run.activeId === row.id;
          const startable = row.status === "ready" && row.saves;
          if (row.connected) return <li key={row.id} data-connection={row.id} data-state="connected">
            <details className={styles.soon}>
              <summary className={styles.row}>{text}<span className={styles.rowSide}><StatusBadge tone="success" done>연결됨</StatusBadge><ChevronDown className={styles.fold} size={18} aria-hidden="true" /></span></summary>
              <div className={styles.outline}>
                <p className={styles.connectedLine}>{connectedLine(row)}. {CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면 저절로 끊겨요.</p>
                <AppButton variant="secondary" size="small" loading={cutting === row.id} onClick={() => void disconnect(row)} data-connection-cut="">연결 끊기</AppButton>
                {cutError === row.id && <p className={styles.note} role="alert">지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요.</p>}
              </div>
            </details>
            {/* 방금 연결을 마친 팝업('○○를 연결했어요' · [확인])은 손님이 닫을 때까지 둔다 */}
            {active && <div className={styles.rowCard}>{run.card}</div>}
          </li>;
          const side = row.status === "blocked" ? <StatusBadge tone="neutral">연결 불가</StatusBadge>
            : row.status === "ready" && !row.saves ? <StatusBadge tone="neutral">쓸 때마다 인증</StatusBadge>
            : startable && list?.canConnect && !active ? <AppButton variant="secondary" size="small" loading={run.starting === row.id} disabled={Boolean(run.activeId) || Boolean(run.starting && run.starting !== row.id)} onClick={() => void run.start({ connectionId: row.id, name: row.name })} data-connection-start="">연결</AppButton>
            : active ? null : <StatusBadge tone="neutral">준비 중</StatusBadge>;
          return <li key={row.id} data-connection={row.id} data-state={row.status === "blocked" ? "blocked" : startable && list?.canConnect ? "ready" : row.status === "ready" && !row.saves ? "each-time" : "soon"}>
            <div className={`${styles.row} ${styles.rowStatic}`}>{text}{side && <span className={styles.rowSide}>{side}</span>}</div>
            {active && <div className={styles.rowCard}>{run.card}</div>}
            {run.error?.connectionId === row.id && <p className={styles.note} role="alert">{run.error.message}</p>}
          </li>;
        })}</ul>
      </>}
    </div></div>
  </AgentFrame>;
}
