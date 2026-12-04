"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Unplug } from "lucide-react";
import { useConnectRun } from "../../../../../components/agent-connect";
import { CONNECTION_KEEP_DAYS } from "../../../../../lib/agent/connections";
import { APPS_HREF, IDENTITY_LINE, appDay, type AddState, type AppGroupId } from "../../../../../lib/connect/apps";
import styles from "../../my.module.css";

/*
 * 연결 상세 — 참고 앱 화면을 못 봤다(설계 13 의 2-3 '연결 상세 [실측 없음 — 조합]'). 잰 부품만 잇는다:
 *   카드 ① 연결 방식 · 할 수 있는 일(내 설정 흰 카드 r20 · 안쪽 16 — 개인정보 안내 화면과 같은 칸)
 *   묶음 '사용 기록'(라벨 14 #949494 + 같은 카드) — 지금 우리에게 있는 기록(연결한 날 · 마지막으로 쓴 날)만. 날짜별 기록은 PR-A2 의 사용 기록 표가 채운다
 *   [연결 끊기] 줄 53 · 글 실측 빨강 #F96E6E(3-7 되돌리기 색) — 누르면 실제로 지운다(로그인 상태 암호문 줄 · 맡긴 정보)
 *   연결 전이면 검정 알약 48 [연결하기](2-4 상세 시트 아래 줄) — 누르면 기존 연결 팝업(components/agent-connect.tsx)에서 손님이 직접 로그인
 */
export type DetailApp = { key: string; group: AppGroupId; name: string; summary: string; state: AddState; reason: string | null; connectedAt: string | null; lastUsedAt: string | null };

const STATE_LINE: Record<AddState, string> = { connected: "연결돼 있어요", ready: "지금 연결할 수 있어요", soon: "준비 중이에요", "each-time": "쓸 때마다 직접 인증해요", blocked: "연결할 수 없어요" };

export function AppDetail({ app }: { app: DetailApp }) {
  const router = useRouter();
  const [cutting, setCutting] = useState(false);
  const [cutFailed, setCutFailed] = useState(false);
  const run = useConnectRun(() => router.refresh());
  const vault = app.group === "vault";
  const connected = app.state === "connected";

  const cut = async () => {
    if (cutting) return;
    setCutting(true); setCutFailed(false);
    try {
      const res = await fetch(vault ? "/api/agent/identity" : `/api/agent/connections/${encodeURIComponent(app.key)}`, { method: "DELETE" });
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
          <div><dt>마지막으로 쓴 날</dt><dd>{appDay(app.lastUsedAt) || "아직 쓰지 않았어요"} · {CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면 저절로 끊겨요.</dd></div>
        </>}
      </dl>
    </section>}

    {connected ? <div className={`${styles.card} ${styles.rows} ${styles.appsAddCard}`}>
      <button type="button" className={`${styles.row} ${styles.appCut}`} onClick={() => void cut()} disabled={cutting} aria-busy={cutting} data-my-app-cut="">
        <Unplug className={styles.rowIcon} size={20} strokeWidth={1.75} aria-hidden="true" />
        <span className={styles.rowLabel} data-my-row-label="">{vault ? "맡긴 정보 지우기" : "연결 끊기"}</span>
      </button>
    </div> : app.state === "ready" ? <div className={styles.appAct}>
      {!run.activeId && <button type="button" className={styles.blackPill} onClick={() => void run.start({ connectionId: app.key, name: app.name })} disabled={Boolean(run.starting)} aria-busy={Boolean(run.starting)} data-my-app-connect="">{run.starting ? "여는 중" : "연결하기"}</button>}
      {run.card}
      {run.error && <p className={styles.appFail} role="alert">{run.error.message}</p>}
    </div> : null}
    {cutFailed && <p className={styles.appFail} role="alert">지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요.</p>}
  </div>;
}
