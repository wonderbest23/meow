"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Unplug } from "lucide-react";
import { useConnectRun } from "../../../../../components/agent-connect";
import { CONNECTION_CATEGORIES, CONNECTION_KEEP_DAYS } from "../../../../../lib/agent/connections";
import { entrustedLine, LOGIN_METHOD_TEXT } from "../../../../../lib/agent/login-method";
import { APPS_HREF, appDay, appsLookVars, type AppItem, type AppState } from "../../../../../lib/connect/apps";
import { AppTile } from "../AppTile";
import styles from "../apps.module.css";
import { ScreenBackdrop } from "../../../../../components/screen-backdrop";
import { useBackLayer } from "../../../../../lib/client/back-stack";

/*
 * 연결 상세 — 참고 앱에서 못 본 화면(목록을 누를 수 없었다)이라 흐름은 03 사실, 값은 가장 가까운 실측 부품(lib/connect/apps-measured.json 의 detail · dialog 출처 줄):
 *   머리줄          목록과 같은 ← 원 44 + 가운데 제목(+ 없음)
 *   위              앱 칸 + 이름 19 굵게 + 분류 · 상태 한 줄(대입: 미니앱 시트 위 — 12-8-e)
 *   사실 줄         할 수 있는 일 · 연결한 날 · 마지막으로 쓴 날(대입: 앱 줄 59 · 이름 16 / 설명 15 회색)
 *   로그인 방법      금고 줄 종류만(lib/agent/login-method.ts) — '아이디 / 비밀번호'(값은 가림) · '직접 로그인'. 값은 화면에 오지 않는다
 *   [연결 끊기]     빨간 줄(대입: 미니앱 시트 '삭제' 줄 40) → 확인 창(실측: 열쇠 안내창 12-12 모양) '○○ 연결을 끊을까요?' → 한 번 더 누르면 지운다(03 사실)
 *   연결 전         검정 알약 [연결하기](대입: 안내창 검정 알약 48) — 누르면 기존 연결 팝업에서 손님이 직접 로그인. 지금 시작할 수 없으면 까닭 한 줄
 */
const STATE_LINE: Record<AppState, string> = { connected: "연결됨", ready: "연결할 수 있어요", soon: "준비 중", "each-time": "쓸 때마다 직접 인증", blocked: "연결할 수 없어요" };

export function AppDetail({ item }: { item: AppItem }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [cutting, setCutting] = useState(false);
  const [cutFailed, setCutFailed] = useState(false);
  // 안드로이드 뒤로 단추(lib/client/back-stack.ts)
  useBackLayer(asking, () => { if (!cutting) setAsking(false); });
  const run = useConnectRun(() => router.refresh());
  const connected = item.state === "connected";
  const category = CONNECTION_CATEGORIES.find((cat) => cat.id === item.category)?.label ?? "";

  const cut = async () => {
    if (cutting) return;
    setCutting(true); setCutFailed(false);
    try {
      const res = await fetch(`/api/agent/connections/${encodeURIComponent(item.key)}`, { method: "DELETE" });
      if (res.ok) { router.replace(APPS_HREF); router.refresh(); return; }
      setCutFailed(true);
    } catch { setCutFailed(true); }
    setCutting(false); setAsking(false);
  };

  return <main className={styles.screen} style={appsLookVars()} data-apps-detail={item.key} data-state={item.state} data-screen-bg="white">
    <ScreenBackdrop tone="white" />
    <header className={styles.head}>
      <Link href={APPS_HREF} className={styles.circle} aria-label="앱 · 서비스 연결로 돌아가기" data-apps-back=""><ArrowLeft className={styles.headIcon} strokeWidth={2} aria-hidden="true" /></Link>
      <h1 className={styles.title} data-apps-title="">{item.name}</h1>
      <span aria-hidden="true" />
    </header>

    <div className={styles.detailTop} data-apps-detail-top="">
      <AppTile name={item.name} kind="detail" />
      <div><b data-apps-detail-name="">{item.name}</b><span data-apps-detail-kind="">{category} · {STATE_LINE[item.state]}</span></div>
    </div>

    <dl className={styles.detailFacts} data-apps-detail-facts="">
      <div><dt>할 수 있는 일</dt><dd>{item.summary}</dd></div>
      {connected ? <>
        <div><dt>연결한 날</dt><dd>{appDay(item.connectedAt) || "기록이 없어요"}</dd></div>
        <div><dt>마지막으로 쓴 날</dt><dd>{appDay(item.lastUsedAt) || "아직 쓰지 않았어요"} · {CONNECTION_KEEP_DAYS}일 동안 쓰지 않으면 저절로 끊겨요</dd></div>
        {item.login && <div data-apps-login={item.login.kind}><dt>{LOGIN_METHOD_TEXT.label}</dt><dd>{LOGIN_METHOD_TEXT[item.login.kind].value} · {LOGIN_METHOD_TEXT[item.login.kind].note}</dd></div>}
        <div><dt>맡긴 것</dt><dd>{entrustedLine(item.login)}</dd></div>
      </> : item.reason ? <div><dt>{STATE_LINE[item.state]}</dt><dd>{item.reason}</dd></div>
        : <div><dt>연결하면</dt><dd>한 번만 직접 로그인하면 다음부터 로그인 없이 이어서 해요.</dd></div>}
    </dl>

    {connected ? <button type="button" className={styles.cut} onClick={() => setAsking(true)} data-apps-cut=""><Unplug strokeWidth={1.75} aria-hidden="true" />연결 끊기</button>
      : item.state === "ready" ? <div className={styles.detailAct}>
        {!run.activeId && <button type="button" className={styles.blackPill} onClick={() => void run.start({ connectionId: item.key, name: item.name })} disabled={Boolean(run.starting)} aria-busy={Boolean(run.starting)} data-apps-connect="">{run.starting ? "여는 중" : "연결하기"}</button>}
        {run.card}
        {run.error && <p className={styles.fail} role="alert">{run.error.message}</p>}
      </div> : null}
    {cutFailed && <p className={styles.fail} role="alert">지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요.</p>}

    {asking && <div className={styles.scrim} data-apps-cut-confirm="">
      <section className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="apps-cut-title" aria-describedby="apps-cut-body">
        <h2 id="apps-cut-title">{item.name} 연결을 끊을까요?</h2>
        <p id="apps-cut-body">잠가 둔 로그인 상태를 지워요. 다음에 쓰려면 다시 한 번 직접 로그인해야 해요.</p>
        <button type="button" className={styles.blackPill} onClick={() => void cut()} disabled={cutting} aria-busy={cutting} data-apps-cut-yes="">{cutting ? "끊는 중" : "연결 끊기"}</button>
        <button type="button" className={styles.textButton} onClick={() => setAsking(false)} disabled={cutting} data-apps-cut-no="">취소</button>
      </section>
    </div>}
  </main>;
}
