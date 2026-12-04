"use client";
import { useEffect } from "react";
import { workSlot } from "../lib/notify-work/content";
import { markThreadRead, onActivityToken, onVaultChanged, renewPhoneVault, saveActivityToken, syncAppPush } from "../lib/native-push";

/**
 * 로그인한 화면(/plan)에 하나 — 앱 안에서만 일한다(웹 브라우저에서는 아무것도 하지 않음). 그리는 것은 없다.
 * 앱을 열 때와 앞으로 올 때 기기 등록 · 연 작업 대화 읽음(다른 기기 알림 지우기) · 진행 표시 맞추기(명세 04 2-6) · 휴대폰 금고 갱신(03 3-4).
 */
export default function AppPushSync() {
  useEffect(() => {
    // 작업 대화(?run=)를 연 채로 앞에 오면 그 대화를 읽은 것 — 다른 기기 알림도 지운다
    const readOpenRun = () => { const id = new URLSearchParams(window.location.search).get("run"); if (id) void markThreadRead(workSlot(id)); };
    const run = () => { void syncAppPush().then(readOpenRun); void renewPhoneVault(); };
    run();
    const onVisible = () => { if (document.visibilityState === "visible") run(); };
    document.addEventListener("visibilitychange", onVisible);
    const stop = onActivityToken((data) => { void saveActivityToken(data.deviceId, data.displayId, data.token); });
    const stopVault = onVaultChanged(() => { void renewPhoneVault(); });
    return () => { document.removeEventListener("visibilitychange", onVisible); stop(); stopVault(); };
  }, []);
  return null;
}
