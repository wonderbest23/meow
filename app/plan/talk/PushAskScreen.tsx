"use client";

import { Bell } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { openAppSettings } from "../../../lib/native-device";
import theme from "../../../components/workspace-theme.module.css";
import styles from "./push-ask.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 앱 알림 묻기 전 화면 — 앱(아이폰 · 안드로이드)에서 일이 끝난 뒤 한 번(뜨는 때는 한 표 lib/push/ask-moment.ts — 도는 중 · 키보드가 떠 있으면 안 뜬다). 웹은 같은 자리에 선택지 카드(TalkPushAsk).
 * 구현(앱 코드 틀 대입): 23 문서 C-11 '알림 묻기 전 화면' = 같은 묶음의 평문 권한 묻기 화면 틀 — 아이콘 46(위 99) · 제목 22 medium 자간 −0.24 가운데
 *   최대 320(위 169) · 설명 16 자간 −0.3 textSecondary 폭 278(위 243) · 거절 뒤 '설정 › …' 13 medium #6B6B6B · 바닥 단추 328×62 '허용하기' / '설정 열기' 18 medium.
 *   그림(244×285)은 참고 앱 그림이라 가져오지 않는다.
 */
export function PushAskScreen({ onAllow, onLater }: { onAllow(): Promise<{ ok: true } | { ok: false; why: string }>; onLater(): void }) {
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  // 안드로이드 뒤로 단추(lib/client/back-stack.ts)
  useBackLayer(true, () => { if (!busy) onLater(); }); // 뒤로 = [나중에]
  if (typeof document === "undefined") return null;
  return createPortal(<div className={`${theme.tokens} ${styles.screen}`} role="dialog" aria-modal="true" aria-labelledby="push-ask-title" data-push-ask-screen="">
    <Bell className={styles.icon} aria-hidden="true" />
    <h2 id="push-ask-title" className={styles.title}>끝나거나 확인이 필요할 때 알려 드릴까요?</h2>
    <p className={styles.body}>맡긴 일이 끝나거나 손님 확인이 필요할 때만 알려 드려요. 메일로도 계속 받아요.</p>
    {denied ? <p className={styles.denied} role="status">설정 › 오늘창업 › 알림에서 켤 수 있어요</p> : null}
    <div className={styles.foot}>
      <button type="button" className={styles.cta} disabled={busy} data-push-ask-allow="" onClick={async () => {
        if (denied) { await openAppSettings(); onLater(); return; }
        setBusy(true);
        const result = await onAllow();
        setBusy(false);
        if (result.ok) onLater(); else setDenied(true);
      }}>{denied ? "설정 열기" : "허용하기"}</button>
      <button type="button" className={styles.later} data-push-ask-later="" onClick={onLater}>나중에</button>
    </div>
  </div>, document.body);
}
