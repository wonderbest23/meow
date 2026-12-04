"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Unplug } from "lucide-react";
import { useConnectRun } from "../../../../../components/agent-connect";
import { leavePhoneFrame } from "../../../../../lib/client/phone-frame";
import { CONNECTION_KEEP_DAYS } from "../../../../../lib/agent/connections";
import { APPS_HREF, IDENTITY_LINE, appDay, type AddState, type AppGroupId } from "../../../../../lib/connect/apps";
import styles from "../../my.module.css";

/*
 * 연결 상세 — 참고 앱 화면을 못 봤다(설계 13 의 2-3 '연결 상세 [실측 없음 — 조합]'). 잰 부품만 잇는다:
 *   카드 ① 연결 방식 · 할 수 있는 일(내 설정 흰 카드 r20 · 안쪽 16 — 개인정보 안내 화면과 같은 칸)
 *   묶음 '사용 기록'(라벨 14 #949494 + 같은 카드) — 지금 우리에게 있는 기록(연결한 날 · 마지막으로 쓴 날)만. 날짜별 기록은 PR-A2 의 사용 기록 표가 채운다
 *   [연결 끊기] 줄 53 · 글 실측 빨강 #F96E6E(3-7 되돌리기 색) — 누르면 실제로 지운다(로그인 상태 암호문 줄 · 맡긴 정보)
 *   연결 전이면 검정 알약 48 [연결하기](2-4 상세 시트 아래 줄) — 누르면 기존 연결 팝업(components/agent-connect.tsx)에서 손님이 직접 로그인
 *   앱에 허락받은 연결(MCP — PR-A2): [연결하기] → 서버가 준 허락 화면 주소로 맨 위 창 이동(leavePhoneFrame) · 받은 도구 이름 · 열쇠 문구는 정직하게 · 끊기는 /api/connect/mcp/<연결 번호>
 */
export type DetailApp = {
  key: string; group: AppGroupId; name: string; summary: string; state: AddState; reason: string | null; connectedAt: string | null; lastUsedAt: string | null;
  /** 앱에 허락받은 연결(MCP — PR-A2). 연결 번호(끊기) · 목록 번호(연결하기) · 보이는 도구 이름(늘 묻기 표시) */
  mcp?: { connectionId: string | null; catalogId: string | null; tools: ReadonlyArray<{ name: string; ask: boolean }>; status: string | null };
};
/** 연결 열쇠 문구 — 정직하게(설계 13 의 3-10): 우리 서버 열쇠로 잠근다 · 우리도 못 본다는 말은 쓰지 않는다 */
export const MCP_KEY_LINE = "이 앱에서 허락한 범위만 써요. 연결 열쇠는 오늘창업 서버의 열쇠로 잠가 DB 에는 암호문만 있어요.";
const MCP_FAIL: Record<string, string> = {
  CONNECT_NO_DCR: "이 서비스는 아직 연결할 수 없어요(앱 등록이 먼저 필요해요).",
  CONNECT_EXISTS: "이미 연결했어요.",
};

const STATE_LINE: Record<AddState, string> = { connected: "연결돼 있어요", ready: "지금 연결할 수 있어요", soon: "준비 중이에요", "each-time": "쓸 때마다 직접 인증해요", blocked: "연결할 수 없어요" };

export function AppDetail({ app }: { app: DetailApp }) {
  const router = useRouter();
  const [cutting, setCutting] = useState(false);
  const [cutFailed, setCutFailed] = useState(false);
  const run = useConnectRun(() => router.refresh());
  const [opening, setOpening] = useState(false);
  const [openFailed, setOpenFailed] = useState<string | null>(null);
  const vault = app.group === "vault";
  const mcp = app.mcp;
  const connected = app.state === "connected";
  const cutPath = vault ? "/api/agent/identity" : mcp?.connectionId ? `/api/connect/mcp/${encodeURIComponent(mcp.connectionId)}` : `/api/agent/connections/${encodeURIComponent(app.key)}`;

  // MCP 연결 시작 — 서버가 허락 화면 주소를 주면 휴대폰 틀을 깨고 맨 위 창에서 연다(바깥 서비스 로그인은 iframe 안에서 열리지 않는다)
  const openMcp = async () => {
    if (opening || !mcp?.catalogId) return;
    setOpening(true); setOpenFailed(null);
    try {
      const res = await fetch("/api/connect/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ catalogId: mcp.catalogId }) });
      const body = await res.json().catch(() => null) as { authorizeUrl?: string; error?: { code?: string } } | null;
      if (res.ok && body?.authorizeUrl?.startsWith("https://")) { leavePhoneFrame(body.authorizeUrl); return; }
      setOpenFailed(MCP_FAIL[body?.error?.code ?? ""] ?? "지금은 연결을 시작하지 못했어요. 잠시 후 다시 눌러 주세요.");
    } catch { setOpenFailed("지금은 연결을 시작하지 못했어요. 잠시 후 다시 눌러 주세요."); }
    setOpening(false);
  };

  const cut = async () => {
    if (cutting) return;
    setCutting(true); setCutFailed(false);
    try {
      const res = await fetch(cutPath, { method: "DELETE" });
      if (res.ok) { router.replace(APPS_HREF); router.refresh(); return; }
      setCutFailed(true);
    } catch { setCutFailed(true); }
    setCutting(false);
  };

  return <div className={styles.apps} data-my-app-detail={app.key} data-state={app.state}>
    <dl className={styles.facts} data-my-app-facts="">
      {vault ? <>
        <div><dt>맡긴 것</dt><dd>{IDENTITY_LINE}</dd></div>
        <div><dt>쓰는 곳</dt><dd>대신 하는 일의 간편인증 칸에만 넣어요. AI 에는 보내지 않아요.</dd></div>
      </> : mcp ? <>
        <div><dt>{connected && mcp.status && mcp.status !== "active" ? "다시 연결해 주세요" : STATE_LINE[app.state]}</dt><dd>{connected ? MCP_KEY_LINE : app.reason ?? "그 앱에서 직접 로그인하고 허락하면 연결돼요. 비밀번호는 받지 않아요."}</dd></div>
        <div><dt>할 수 있는 일</dt><dd>{app.summary}</dd></div>
        {connected && <div data-my-app-tools=""><dt>받은 도구</dt><dd>{mcp.tools.length ? `${mcp.tools.map((tool) => tool.name).join(" · ")}${mcp.tools.some((tool) => tool.ask) ? " — 쓸 때마다 먼저 물어봐요." : ""}` : "쓸 수 있는 도구가 없어요."}</dd></div>}
      </> : <>
        <div><dt>{STATE_LINE[app.state]}</dt><dd>{connected ? "서버 브라우저에 한 번 직접 로그인해 둔 상태만 잠가서 둬요. 비밀번호는 받지 않아요." : app.reason ?? "한 번만 직접 로그인하면 다음부터 로그인 없이 이어서 해요."}</dd></div>
        <div><dt>할 수 있는 일</dt><dd>{app.summary}</dd></div>
      </>}
    </dl>

    {connected && <section className={styles.group} aria-labelledby="my-app-log" data-my-app-log="">
      <h2 id="my-app-log" className={styles.groupLabel} data-my-group-label="">사용 기록</h2>
      <dl className={styles.facts}>
        {vault ? <div><dt>보관</dt><dd>{CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면 저절로 지워져요.</dd></div> : <>
          <div><dt>연결한 날</dt><dd>{appDay(app.connectedAt) || "기록이 없어요"}</dd></div>
          <div><dt>마지막으로 쓴 날</dt><dd>{appDay(app.lastUsedAt) || "아직 쓰지 않았어요"}{mcp ? "" : ` · ${CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면 저절로 끊겨요.`}</dd></div>
        </>}
      </dl>
    </section>}

    {connected ? <div className={`${styles.card} ${styles.rows} ${styles.appsAddCard}`}>
      <button type="button" className={`${styles.row} ${styles.appCut}`} onClick={() => void cut()} disabled={cutting} aria-busy={cutting} data-my-app-cut="">
        <Unplug className={styles.rowIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
        <span className={styles.rowLabel} data-my-row-label="">{vault ? "맡긴 정보 지우기" : "연결 끊기"}</span>
      </button>
    </div> : app.state === "ready" && mcp ? <div className={styles.appAct}>
      <button type="button" className={styles.blackPill} onClick={() => void openMcp()} disabled={opening || !mcp.catalogId} aria-busy={opening} data-my-app-connect="">{opening ? "여는 중" : "연결하기"}</button>
      {openFailed && <p className={styles.appFail} role="alert">{openFailed}</p>}
    </div> : app.state === "ready" ? <div className={styles.appAct}>
      {!run.activeId && <button type="button" className={styles.blackPill} onClick={() => void run.start({ connectionId: app.key, name: app.name })} disabled={Boolean(run.starting)} aria-busy={Boolean(run.starting)} data-my-app-connect="">{run.starting ? "여는 중" : "연결하기"}</button>}
      {run.card}
      {run.error && <p className={styles.appFail} role="alert">{run.error.message}</p>}
    </div> : null}
    {cutFailed && <p className={styles.appFail} role="alert">지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요.</p>}
  </div>;
}
